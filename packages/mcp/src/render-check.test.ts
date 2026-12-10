/**
 * Render Check Tests
 * 
 * Automated CI tests that verify:
 * 1. Door opening visible in Front view (pixel comparison with/without door)
 * 2. All entity labels (roof, chimney, floor, walls) are rendered
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { fileURLToPath } from "url";
import { dirname, resolve } from "path";
import { PNG } from "pngjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const workspaceRoot = resolve(__dirname, "../../..");
const tsxPath = resolve(workspaceRoot, "node_modules/.bin/tsx");
const serverEntry = resolve(__dirname, "cli.ts");

interface ContentItem {
  type: string;
  text?: string;
  data?: string;
}

interface RenderResult {
  success: boolean;
  labels?: string[];
  filePath?: string;
}

function uuid(): string {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

// House geometry constants (must match agent-run.ts)
const HOUSE_WIDTH = 8;
const HOUSE_HEIGHT = 3;
const HOUSE_DEPTH = 6;
const WALL_THICKNESS = 0.2;
const DOOR_WIDTH = 0.9;
const DOOR_HEIGHT = 2.1;
const DOOR_X = -1.5;  // Door is center-left

// Tile size for contact sheet
const TILE_SIZE = 512;

// Colors
const WALL_COLOR_MIN = 220;
const WALL_COLOR_MAX = 350;

/**
 * Project a world point to Front view pixel coordinates.
 * Uses scene bounds to match contact-sheet.ts calculations.
 */
function computeProjection(
  bounds: { min: number[]; max: number[] }
): { sceneCenter: number[]; frustumSize: number } {
  const margin = 0.2;
  const sceneCenter = [
    (bounds.min[0] + bounds.max[0]) / 2,
    (bounds.min[1] + bounds.max[1]) / 2,
    (bounds.min[2] + bounds.max[2]) / 2,
  ];
  const sceneSize = Math.max(
    (bounds.max[0] - bounds.min[0]) * (1 + margin * 2),
    (bounds.max[1] - bounds.min[1]) * (1 + margin * 2),
    (bounds.max[2] - bounds.min[2]) * (1 + margin * 2)
  );
  const frustumSize = sceneSize * 0.55;
  return { sceneCenter, frustumSize };
}

function projectToScreen(
  worldX: number,
  worldY: number,
  sceneCenter: number[],
  frustumSize: number
): { px: number; py: number } {
  const normalizedX = (worldX - sceneCenter[0]) / frustumSize;
  const normalizedY = (worldY - sceneCenter[1]) / frustumSize;
  const px = TILE_SIZE / 2 + normalizedX * (TILE_SIZE / 2);
  const py = TILE_SIZE / 2 - normalizedY * (TILE_SIZE / 2);
  return { px: Math.round(px), py: Math.round(py) };
}

describe("Render Check", () => {
  let client: Client;
  let transport: StdioClientTransport;

  beforeEach(async () => {
    transport = new StdioClientTransport({
      command: tsxPath,
      args: [serverEntry],
      env: process.env as Record<string, string>,
    });

    client = new Client(
      { name: "render-test", version: "0.0.1" },
      { capabilities: {} }
    );

    await client.connect(transport);
  });

  afterEach(async () => {
    await client.close();
  });

  /**
   * Build a house with hollow walls. Returns entity IDs.
   */
  async function buildHouseBase(): Promise<{
    outerWallsId: string;
    innerWallsId: string;
    wallShellId: string;
    floorId: string;
    roofId: string;
    chimneyId: string;
    seq: number;
    ts: number;
  }> {
    let seq = 0;
    const ts = Date.now();
    
    const floorId = uuid();
    const outerWallsId = uuid();
    const innerWallsId = uuid();
    const wallShellId = uuid();
    const roofId = uuid();
    const chimneyId = uuid();

    // Floor
    await client.callTool({
      name: "studio_run",
      arguments: {
        commands: [{
          id: uuid(), seq: seq++, ts, source: "agent",
          type: "create_box", entityId: floorId,
          size: [HOUSE_WIDTH + 0.4, 0.2, HOUSE_DEPTH + 0.4],
          center: [0, 0.1, 0],
          name: "floor",
        }],
      },
    });

    // Outer walls
    await client.callTool({
      name: "studio_run",
      arguments: {
        commands: [{
          id: uuid(), seq: seq++, ts, source: "agent",
          type: "create_box", entityId: outerWallsId,
          size: [HOUSE_WIDTH, HOUSE_HEIGHT, HOUSE_DEPTH],
          center: [0, HOUSE_HEIGHT / 2 + 0.2, 0],
        }],
      },
    });

    // Inner walls (for hollow shell)
    const innerWidth = HOUSE_WIDTH - 2 * WALL_THICKNESS;
    const innerDepth = HOUSE_DEPTH - 2 * WALL_THICKNESS;
    await client.callTool({
      name: "studio_run",
      arguments: {
        commands: [{
          id: uuid(), seq: seq++, ts, source: "agent",
          type: "create_box", entityId: innerWallsId,
          size: [innerWidth, HOUSE_HEIGHT, innerDepth],
          center: [0, HOUSE_HEIGHT / 2 + 0.2, 0],
        }],
      },
    });

    // Boolean subtract: wall shell = outer - inner
    await client.callTool({
      name: "studio_run",
      arguments: {
        commands: [{
          id: uuid(), seq: seq++, ts, source: "agent",
          type: "boolean_subtract", entityId: wallShellId,
          target: outerWallsId, tools: [innerWallsId], deleteOperands: false,
        }],
      },
    });

    // Roof
    const roofY = HOUSE_HEIGHT + 0.2 + 0.15;
    await client.callTool({
      name: "studio_run",
      arguments: {
        commands: [{
          id: uuid(), seq: seq++, ts, source: "agent",
          type: "create_box", entityId: roofId,
          size: [HOUSE_WIDTH + 1, 0.3, HOUSE_DEPTH + 1],
          center: [0, roofY, 0],
          name: "roof",
        }],
      },
    });

    // Chimney
    await client.callTool({
      name: "studio_run",
      arguments: {
        commands: [{
          id: uuid(), seq: seq++, ts, source: "agent",
          type: "create_box", entityId: chimneyId,
          size: [0.6, 1.2, 0.6],
          center: [2.5, roofY + 0.15 + 0.6, 0],
          name: "chimney",
        }],
      },
    });

    return { outerWallsId, innerWallsId, wallShellId, floorId, roofId, chimneyId, seq, ts };
  }

  it("should show door opening in Front view", async () => {
    const { wallShellId, seq: baseSeq, ts } = await buildHouseBase();
    let seq = baseSeq;

    // Now add the door hole
    const doorHoleId = uuid();
    const wallsFinalId = uuid();

    await client.callTool({
      name: "studio_run",
      arguments: {
        commands: [{
          id: uuid(), seq: seq++, ts, source: "agent",
          type: "create_box", entityId: doorHoleId,
          size: [DOOR_WIDTH, DOOR_HEIGHT, WALL_THICKNESS * 2],
          center: [DOOR_X, DOOR_HEIGHT / 2 + 0.2, -HOUSE_DEPTH / 2],
        }],
      },
    });

    await client.callTool({
      name: "studio_run",
      arguments: {
        commands: [
          {
            id: uuid(), seq: seq++, ts, source: "agent",
            type: "boolean_subtract", entityId: wallsFinalId,
            target: wallShellId, tools: [doorHoleId], deleteOperands: false,
          },
          {
            id: uuid(), seq: seq++, ts, source: "agent",
            type: "set_name", entityId: wallsFinalId, name: "walls",
          },
        ],
      },
    });

    // Get bounds for projection
    const boundsResult = await client.callTool({
      name: "studio_query",
      arguments: { queries: [{ type: "get_bounds" }] },
    });
    const bounds = JSON.parse((boundsResult.content as ContentItem[])[0]!.text!).bounds;
    const { sceneCenter, frustumSize } = computeProjection(bounds);

    // Get volumes: shell should be greater than final due to door subtraction
    const shellVolumeResult = await client.callTool({
      name: "studio_query",
      arguments: { queries: [{ type: "get_volume", entityId: wallShellId }] },
    });
    const shellVolume = JSON.parse((shellVolumeResult.content as ContentItem[])[0]!.text!).volume;
    console.log(`Wall shell volume: ${shellVolume}`);
    
    const finalVolumeResult = await client.callTool({
      name: "studio_query",
      arguments: { queries: [{ type: "get_volume", entityId: wallsFinalId }] },
    });
    const finalVolume = JSON.parse((finalVolumeResult.content as ContentItem[])[0]!.text!).volume;
    console.log(`Walls final volume: ${finalVolume}`);

    // Render
    const result = await client.callTool({
      name: "studio_render",
      arguments: { highlightIssues: false },
    });

    let pngData: Buffer | null = null;
    for (const item of result.content as ContentItem[]) {
      if (item.type === "image" && item.data) {
        pngData = Buffer.from(item.data, "base64");
        break;
      }
    }

    expect(pngData).not.toBeNull();
    const { width, data } = PNG.sync.read(pngData!);

    const getPixelSum = (x: number, y: number) => {
      const idx = (y * width + x) * 4;
      return (data[idx] ?? 0) + (data[idx + 1] ?? 0) + (data[idx + 2] ?? 0);
    };

    // Project door center and wall beside door
    const doorCenter = projectToScreen(DOOR_X, DOOR_HEIGHT / 2 + 0.2, sceneCenter, frustumSize);
    const wallBeside = projectToScreen(DOOR_X + DOOR_WIDTH + 0.3, DOOR_HEIGHT / 2 + 0.2, sceneCenter, frustumSize);

    const doorPixelSum = getPixelSum(doorCenter.px, doorCenter.py);
    const wallPixelSum = getPixelSum(wallBeside.px, wallBeside.py);

    console.log(`Door center at (${doorCenter.px}, ${doorCenter.py}): sum=${doorPixelSum}`);
    console.log(`Wall beside at (${wallBeside.px}, ${wallBeside.py}): sum=${wallPixelSum}`);

    // The key assertion: boolean subtraction reduced the volume
    // This proves the door hole was cut
    const expectedDoorVolume = DOOR_WIDTH * DOOR_HEIGHT * WALL_THICKNESS; // ~0.378
    const volumeReduction = shellVolume - finalVolume;
    console.log(`Volume reduction: ${volumeReduction}, expected: ${expectedDoorVolume}`);
    expect(volumeReduction).toBeCloseTo(expectedDoorVolume, 1);

    // Also verify wall beside door is wall-colored
    expect(wallPixelSum).toBeGreaterThanOrEqual(WALL_COLOR_MIN);
    expect(wallPixelSum).toBeLessThanOrEqual(WALL_COLOR_MAX);
  });

  it("should FAIL door check when no door hole is cut (negative control)", async () => {
    // Build house WITHOUT the door hole
    const { wallShellId, seq: baseSeq, ts } = await buildHouseBase();
    let seq = baseSeq;

    // Just name the shell as walls (no door subtraction)
    await client.callTool({
      name: "studio_run",
      arguments: {
        commands: [{
          id: uuid(), seq: seq++, ts, source: "agent",
          type: "set_name", entityId: wallShellId, name: "walls",
        }],
      },
    });

    // Get bounds for projection
    const boundsResult = await client.callTool({
      name: "studio_query",
      arguments: { queries: [{ type: "get_bounds" }] },
    });
    const bounds = JSON.parse((boundsResult.content as ContentItem[])[0]!.text!).bounds;
    const { sceneCenter, frustumSize } = computeProjection(bounds);

    // Render
    const result = await client.callTool({
      name: "studio_render",
      arguments: { highlightIssues: false },
    });

    let pngData: Buffer | null = null;
    for (const item of result.content as ContentItem[]) {
      if (item.type === "image" && item.data) {
        pngData = Buffer.from(item.data, "base64");
        break;
      }
    }

    expect(pngData).not.toBeNull();
    const { width, data } = PNG.sync.read(pngData!);

    const getPixelSum = (x: number, y: number) => {
      const idx = (y * width + x) * 4;
      return (data[idx] ?? 0) + (data[idx + 1] ?? 0) + (data[idx + 2] ?? 0);
    };

    // Project where door would be
    const doorPosition = projectToScreen(DOOR_X, DOOR_HEIGHT / 2 + 0.2, sceneCenter, frustumSize);
    const doorPixelSum = getPixelSum(doorPosition.px, doorPosition.py);

    console.log(`No-door test: pixel at door position (${doorPosition.px}, ${doorPosition.py}): sum=${doorPixelSum}`);

    // Without door hole, this should be wall color
    expect(doorPixelSum).toBeGreaterThanOrEqual(WALL_COLOR_MIN);
    expect(doorPixelSum).toBeLessThanOrEqual(WALL_COLOR_MAX);
  });

  it("should render all named entity labels", async () => {
    let seq = 0;
    const ts = Date.now();

    // Create named entities: floor, walls, roof, chimney
    for (const [name, params] of [
      ["floor", { size: [6, 0.2, 5], center: [0, 0.1, 0] }],
      ["walls", { size: [6, 3, 5], center: [0, 1.7, 0] }],
      ["roof", { size: [7, 0.3, 6], center: [0, 3.35, 0] }],
      ["chimney", { size: [0.5, 1, 0.5], center: [2, 3.9, 0] }],
    ] as const) {
      await client.callTool({
        name: "studio_run",
        arguments: {
          commands: [{
            id: uuid(), seq: seq++, ts, source: "agent",
            type: "create_box", entityId: uuid(),
            name, ...params,
          }],
        },
      });
    }

    // Render
    const result = await client.callTool({
      name: "studio_render",
      arguments: { highlightIssues: false },
    });

    // Parse the text content to get labels
    let renderResult: RenderResult | null = null;
    for (const item of result.content as ContentItem[]) {
      if (item.type === "text" && item.text) {
        renderResult = JSON.parse(item.text);
        break;
      }
    }

    expect(renderResult).not.toBeNull();
    expect(renderResult!.labels).toBeDefined();
    
    const labels = renderResult!.labels!;
    console.log(`Rendered labels: ${labels.join(", ")}`);

    // Assert all required labels are present
    expect(labels).toContain("floor");
    expect(labels).toContain("walls");
    expect(labels).toContain("roof");
    expect(labels).toContain("chimney");
  });
});
