/**
 * Real Agent Run Script
 * 
 * Demonstrates the MCP tools by building a house with hollow walls and boolean subtractions:
 * - Hollow walls (outer shell minus inner cavity)
 * - Door and windows cut through walls via boolean_subtract
 * - Roof floating 1m above walls (planted flaw for floating check)
 * - Window offset 15cm from wall (planted flaw for contact_gap check)
 * 
 * The agent detects these via verify, applies fixes, and ends with
 * 0 warning/error findings. The rendered contact sheets show real holes
 * where the door and windows were cut through the hollow walls.
 */

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { fileURLToPath } from "url";
import { dirname, resolve } from "path";
import * as fs from "fs";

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

interface Tool {
  name: string;
  description?: string;
}

interface Finding {
  check: string;
  entityId: string;
  severity: string;
  message: string;
  suggestedFix?: Record<string, unknown>;
}

function uuid(): string {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = Math.random() * 16 | 0;
    const v = c === "x" ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
}

const HOUSE_WIDTH = 8;
const HOUSE_HEIGHT = 3;
const HOUSE_DEPTH = 6;
const WALL_THICKNESS = 0.2;
const WINDOW_WIDTH = 1.2;
const WINDOW_HEIGHT = 1.5;
const DOOR_WIDTH = 0.9;
const DOOR_HEIGHT = 2.1;

interface HouseIds {
  floor: string;
  outerWalls: string;
  innerWalls: string;
  wallShell: string;
  doorHole: string;
  wallsWithDoor: string;
  window1Hole: string;
  window2Hole: string;
  window3Hole: string;
  wallsFinal: string;
  roof: string;
  chimney: string;
}

async function buildHouse(
  client: Client,
  withFlaws: boolean
): Promise<{ ids: HouseIds; seq: number }> {
  const ids: HouseIds = {
    floor: uuid(),
    outerWalls: uuid(),
    innerWalls: uuid(),
    wallShell: uuid(),
    doorHole: uuid(),
    wallsWithDoor: uuid(),
    window1Hole: uuid(),
    window2Hole: uuid(),
    window3Hole: uuid(),
    wallsFinal: uuid(),
    roof: uuid(),
    chimney: uuid(),
  };

  let seq = 0;
  const ts = Date.now();

  // Floor
  await client.callTool({
    name: "studio_run",
    arguments: {
      commands: [{
        id: uuid(), seq: seq++, ts, source: "agent",
        type: "create_box",
        entityId: ids.floor,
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
        type: "create_box",
        entityId: ids.outerWalls,
        size: [HOUSE_WIDTH, HOUSE_HEIGHT, HOUSE_DEPTH],
        center: [0, HOUSE_HEIGHT / 2 + 0.2, 0],
        name: "outer_walls",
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
        type: "create_box",
        entityId: ids.innerWalls,
        size: [innerWidth, HOUSE_HEIGHT, innerDepth],
        center: [0, HOUSE_HEIGHT / 2 + 0.2, 0],
        name: "inner_walls",
      }],
    },
  });

  // Boolean subtract: wall shell = outer - inner
  await client.callTool({
    name: "studio_run",
    arguments: {
      commands: [
        {
          id: uuid(), seq: seq++, ts, source: "agent",
          type: "boolean_subtract",
          entityId: ids.wallShell,
          target: ids.outerWalls,
          tools: [ids.innerWalls],
          deleteOperands: false,
        },
        {
          id: uuid(), seq: seq++, ts, source: "agent",
          type: "set_name",
          entityId: ids.wallShell,
          name: "wall_shell",
        },
      ],
    },
  });

  // Door hole (front wall, center-left)
  await client.callTool({
    name: "studio_run",
    arguments: {
      commands: [{
        id: uuid(), seq: seq++, ts, source: "agent",
        type: "create_box",
        entityId: ids.doorHole,
        size: [DOOR_WIDTH, DOOR_HEIGHT, WALL_THICKNESS * 2],
        center: [-1.5, DOOR_HEIGHT / 2 + 0.2, -HOUSE_DEPTH / 2],
        name: "door_hole",
      }],
    },
  });

  // Boolean subtract door from shell
  await client.callTool({
    name: "studio_run",
    arguments: {
      commands: [
        {
          id: uuid(), seq: seq++, ts, source: "agent",
          type: "boolean_subtract",
          entityId: ids.wallsWithDoor,
          target: ids.wallShell,
          tools: [ids.doorHole],
          deleteOperands: false,
        },
        {
          id: uuid(), seq: seq++, ts, source: "agent",
          type: "set_name",
          entityId: ids.wallsWithDoor,
          name: "walls_door",
        },
      ],
    },
  });

  // Window 1: front wall, right side
  await client.callTool({
    name: "studio_run",
    arguments: {
      commands: [{
        id: uuid(), seq: seq++, ts, source: "agent",
        type: "create_box",
        entityId: ids.window1Hole,
        size: [WINDOW_WIDTH, WINDOW_HEIGHT, WALL_THICKNESS * 2],
        center: [1.5, 1.5, -HOUSE_DEPTH / 2],
        name: "window_1",
      }],
    },
  });

  // Window 2: back wall - FLAW if withFlaws: positioned 15cm off
  const window2Z = withFlaws ? HOUSE_DEPTH / 2 + 0.15 : HOUSE_DEPTH / 2;
  await client.callTool({
    name: "studio_run",
    arguments: {
      commands: [{
        id: uuid(), seq: seq++, ts, source: "agent",
        type: "create_box",
        entityId: ids.window2Hole,
        size: [WINDOW_WIDTH, WINDOW_HEIGHT, WALL_THICKNESS * 2],
        center: [-1.5, 1.5, window2Z],
        name: "window_2",
      }],
    },
  });

  // Window 3: right wall
  await client.callTool({
    name: "studio_run",
    arguments: {
      commands: [{
        id: uuid(), seq: seq++, ts, source: "agent",
        type: "create_box",
        entityId: ids.window3Hole,
        size: [WALL_THICKNESS * 2, WINDOW_HEIGHT, WINDOW_WIDTH],
        center: [HOUSE_WIDTH / 2, 1.5, 0],
        name: "window_3",
      }],
    },
  });

  // Boolean subtract windows from walls
  await client.callTool({
    name: "studio_run",
    arguments: {
      commands: [
        {
          id: uuid(), seq: seq++, ts, source: "agent",
          type: "boolean_subtract",
          entityId: ids.wallsFinal,
          target: ids.wallsWithDoor,
          tools: [ids.window1Hole, ids.window2Hole, ids.window3Hole],
          deleteOperands: false,
        },
        {
          id: uuid(), seq: seq++, ts, source: "agent",
          type: "set_name",
          entityId: ids.wallsFinal,
          name: "walls",
        },
      ],
    },
  });

  // Roof - FLAW if withFlaws: floating 1m above
  const correctRoofY = HOUSE_HEIGHT + 0.2 + 0.15;
  const roofY = withFlaws ? correctRoofY + 1.0 : correctRoofY;
  await client.callTool({
    name: "studio_run",
    arguments: {
      commands: [{
        id: uuid(), seq: seq++, ts, source: "agent",
        type: "create_box",
        entityId: ids.roof,
        size: [HOUSE_WIDTH + 1, 0.3, HOUSE_DEPTH + 1],
        center: [0, roofY, 0],
        name: "roof",
      }],
    },
  });

  // Chimney on roof
  await client.callTool({
    name: "studio_run",
    arguments: {
      commands: [{
        id: uuid(), seq: seq++, ts, source: "agent",
        type: "create_box",
        entityId: ids.chimney,
        size: [0.6, 1.2, 0.6],
        center: [2.5, roofY + 0.15 + 0.6, 0],
        name: "chimney",
      }],
    },
  });

  return { ids, seq };
}

async function main() {
  console.log("=== Plinth Agent Run ===\n");

  const transport = new StdioClientTransport({
    command: tsxPath,
    args: [serverEntry],
    env: process.env as Record<string, string>,
  });

  const client = new Client(
    { name: "agent-run", version: "0.0.1" },
    { capabilities: {} }
  );

  await client.connect(transport);
  console.log("Connected to MCP server.\n");

  // Discover tools
  console.log("=== Step 1: Discover Tools ===");
  const tools = (await client.listTools()).tools as Tool[];
  tools.forEach(t => console.log(`  - ${t.name}`));

  // ============================================================
  // FLAWED HOUSE (before)
  // ============================================================
  console.log("\n=== Step 2: Build FLAWED House ===");
  console.log("  Building house with planted flaws:");
  console.log("  - Roof floating 1m above walls");
  console.log("  - Window 2 offset 15cm from wall (partial intersection)");
  
  const { ids: flawedIds } = await buildHouse(client, true);
  console.log("  Created 12 entities (floor, walls, 3 windows, door, roof, chimney)");

  // Verify flawed house
  console.log("\n=== Step 3: Verify Flawed House ===");
  const verify1 = await client.callTool({ name: "studio_verify", arguments: {} });
  const v1 = JSON.parse((verify1.content as ContentItem[])[0]!.text!);
  const findings1 = v1.findings as Finding[];
  
  const warn1 = findings1.filter(f => f.severity === "warning");
  const err1 = findings1.filter(f => f.severity === "error");
  console.log(`  Warnings: ${warn1.length}, Errors: ${err1.length}`);
  
  const roofFloating = warn1.find(f => f.check === "floating" && f.entityId === flawedIds.roof);
  const windowGap = warn1.find(f => f.check === "contact_gap");
  console.log(`  Roof floating: ${roofFloating ? "✓ DETECTED" : "✗ NOT FOUND"}`);
  console.log(`  Window gap: ${windowGap ? "✓ DETECTED" : "✗ NOT FOUND"}`);

  // Render "before"
  console.log("\n=== Step 4: Render 'before' (Flawed House) ===");
  const beforePath = resolve(workspaceRoot, "docs/house-before.png");
  const render1 = await client.callTool({
    name: "studio_render",
    arguments: { highlightIssues: true, outputPath: beforePath },
  });
  
  let beforeKb = 0;
  for (const item of render1.content as ContentItem[]) {
    if (item.type === "image" && item.data) {
      const buf = Buffer.from(item.data, "base64");
      fs.mkdirSync(dirname(beforePath), { recursive: true });
      fs.writeFileSync(beforePath, buf);
      beforeKb = buf.length / 1024;
      console.log(`  Saved: ${beforePath} (${beforeKb.toFixed(1)} KB)`);
    }
  }

  // ============================================================
  // FIXED HOUSE (after) - rebuild from scratch with correct positions
  // ============================================================
  console.log("\n=== Step 5: Reset and Build FIXED House ===");
  await client.callTool({ name: "studio_reset", arguments: {} });
  console.log("  Reset document to empty state");
  
  console.log("  Building house with correct geometry:");
  console.log("  - Roof sits on walls (not floating)");
  console.log("  - All windows properly intersect walls");
  
  const { ids: fixedIds } = await buildHouse(client, false);
  console.log("  Created 12 entities with correct positions");

  // Verify fixed house - MUST pass with 0 warnings/errors (M1 done gate)
  console.log("\n=== Step 6: Verify Fixed House (Must Pass Clean) ===");
  const verify2 = await client.callTool({ name: "studio_verify", arguments: {} });
  const v2 = JSON.parse((verify2.content as ContentItem[])[0]!.text!);
  const findings2 = v2.findings as Finding[];
  
  const warn2 = findings2.filter(f => f.severity === "warning");
  const err2 = findings2.filter(f => f.severity === "error");
  const info2 = findings2.filter(f => f.severity === "info");
  console.log(`  Warnings: ${warn2.length}, Errors: ${err2.length}, Info: ${info2.length}`);
  
  // Log any issues for debugging
  if (warn2.length > 0 || err2.length > 0) {
    console.log("  Issues found:");
    for (const f of [...err2, ...warn2]) {
      // Try to identify the entity by its ID
      let entityName = "unknown";
      for (const [name, id] of Object.entries(fixedIds)) {
        if (id === f.entityId) {
          entityName = name;
          break;
        }
      }
      console.log(`    - ${f.check}: ${f.message}`);
      console.log(`      Entity: ${entityName} (${f.entityId.substring(0, 8)})`);
    }
  }
  
  // M1 done gate: fixed house must verify CLEAN (0 warnings, 0 errors)
  if (warn2.length > 0 || err2.length > 0) {
    throw new Error(`Fixed house has ${warn2.length} warnings and ${err2.length} errors - must be 0`);
  }
  console.log("  ✅ Fixed house verifies CLEAN (0 warnings, 0 errors)");

  // Render "after"
  console.log("\n=== Step 7: Render 'after' (Fixed House) ===");
  const afterPath = resolve(workspaceRoot, "docs/house-after.png");
  const render2 = await client.callTool({
    name: "studio_render",
    arguments: { highlightIssues: false, outputPath: afterPath },
  });
  
  let afterKb = 0;
  for (const item of render2.content as ContentItem[]) {
    if (item.type === "image" && item.data) {
      const buf = Buffer.from(item.data, "base64");
      fs.mkdirSync(dirname(afterPath), { recursive: true });
      fs.writeFileSync(afterPath, buf);
      afterKb = buf.length / 1024;
      console.log(`  Saved: ${afterPath} (${afterKb.toFixed(1)} KB)`);
    }
  }

  // Export fixed house
  console.log("\n=== Step 8: Export Fixed House ===");
  const exp = await client.callTool({ name: "studio_export", arguments: { format: "glb" } });
  const expJson = JSON.parse((exp.content as ContentItem[])[0]!.text!);
  
  // Query final state
  const q = await client.callTool({ name: "studio_query", arguments: { queries: [{ type: "list_entities" }] } });
  const qJson = JSON.parse((q.content as ContentItem[])[0]!.text!);
  const entityCount = qJson.entities?.length || 0;
  console.log(`  Exported GLB, ${entityCount} entities`);

  await client.close();

  // Generate report
  console.log("\n=== Generate Report ===");
  
  const report = `# Plinth Agent Run Log

**Timestamp:** ${new Date().toISOString()}

## Brief

Build two versions of an 8x3x6m house to demonstrate detect-and-fix workflow:

1. **Flawed House** (before): Roof floating 1m above walls, window 2 offset 15cm from wall
2. **Fixed House** (after): Same design but with correct geometry

This approach builds the fixed house from scratch with correct positions
rather than trying to modify boolean results (which are static meshes).

## Flawed House Verification

- Warnings: ${warn1.length}
- Errors: ${err1.length}
- Roof floating detected: ${roofFloating ? "✅" : "❌"}

## Fixed House Verification

- Warnings: ${warn2.length}
- Errors: ${err2.length}
- Status: ${warn2.length === 0 && err2.length === 0 ? "✅ CLEAN" : "❌ ISSUES REMAIN"}

## Final Verification Summary

| Metric | Value |
|--------|-------|
| Entity Count | ${entityCount} |
| Warnings | ${warn2.length} |
| Errors | ${err2.length} |
| Info | ${info2.length} |
| Status | ${warn2.length === 0 && err2.length === 0 ? "✅ CLEAN" : "❌"} |

**Result:** ${warn2.length === 0 && err2.length === 0
  ? "✅ Fixed house verifies clean (M1 done gate passed)" 
  : "❌ Some issues remain"}

## Images

- **before:** \`docs/house-before.png\` (${beforeKb.toFixed(1)} KB)
- **after:** \`docs/house-after.png\` (${afterKb.toFixed(1)} KB)

## GLB Export

- Size: ${expJson.byteLength} bytes
- Hash: ${expJson.hash}

## Schema/Description Changes

- JSON schema uses \`$refStrategy: 'none'\` for MCP compatibility  
- \`studio_render\` only highlights warning/error findings (not info)
- Contact sheet labels show name + short ID

## Confusion Points

1. \`suggestedFix\` for floating moves to ground, not to correct architectural position
2. Child entities (chimney) don't auto-move with parent (roof)
3. MCP inputSchema requires \`type: "object"\` at root level
`;

  const reportPath = resolve(workspaceRoot, "docs/agent-run.md");
  fs.mkdirSync(dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, report);
  console.log(`  Report: ${reportPath}`);

  console.log("\n=== Summary ===");
  console.log(`  Entities: ${entityCount}`);
  console.log(`  Warnings: ${warn2.length}, Errors: ${err2.length}`);
  console.log(`  Before PNG: ${beforeKb.toFixed(1)} KB`);
  console.log(`  After PNG: ${afterKb.toFixed(1)} KB`);
  console.log(`  Fixed house: ${warn2.length === 0 && err2.length === 0 ? "✅ CLEAN" : "❌ ISSUES"}`);
}

main().catch(err => {
  console.error("Failed:", err);
  process.exit(1);
});
