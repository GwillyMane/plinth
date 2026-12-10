/**
 * Boolean Invalidation Tests
 * 
 * Tests that boolean operations re-evaluate when their operands change.
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { fileURLToPath } from "url";
import { dirname, resolve } from "path";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const workspaceRoot = resolve(__dirname, "../../..");
const tsxPath = resolve(workspaceRoot, "node_modules/.bin/tsx");
const serverEntry = resolve(__dirname, "cli.ts");

interface ContentItem {
  type: string;
  text?: string;
}

function uuid(): string {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

describe("Boolean Invalidation", () => {
  let client: Client;
  let transport: StdioClientTransport;

  beforeEach(async () => {
    transport = new StdioClientTransport({
      command: tsxPath,
      args: [serverEntry],
      env: process.env as Record<string, string>,
    });
    client = new Client({ name: "test", version: "0.0.1" }, { capabilities: {} });
    await client.connect(transport);
  });

  afterEach(async () => {
    await client.close();
  });

  it("re-evaluates boolean when tool entity is translated", async () => {
    const ts = Date.now();
    let seq = 0;
    const targetId = uuid(), toolId = uuid(), resultId = uuid();

    // Target: 5x5x5 box
    await client.callTool({
      name: "studio_run",
      arguments: {
        commands: [{
          id: uuid(), seq: seq++, ts, source: "agent",
          type: "create_box", entityId: targetId,
          size: [5, 5, 5], center: [0, 2.5, 0],
        }],
      },
    });

    // Tool: 2x2x2 box inside target
    await client.callTool({
      name: "studio_run",
      arguments: {
        commands: [{
          id: uuid(), seq: seq++, ts, source: "agent",
          type: "create_box", entityId: toolId,
          size: [2, 2, 2], center: [0, 2.5, 0],
        }],
      },
    });

    // Boolean subtract
    await client.callTool({
      name: "studio_run",
      arguments: {
        commands: [{
          id: uuid(), seq: seq++, ts, source: "agent",
          type: "boolean_subtract", entityId: resultId,
          target: targetId, tools: [toolId], deleteOperands: false,
        }],
      },
    });

    // Get initial volume (5³-2³ = 117) and geoHash
    const q1 = await client.callTool({
      name: "studio_query",
      arguments: { queries: [{ type: "get_volume", entityId: resultId }] },
    });
    const v1 = JSON.parse((q1.content as ContentItem[])[0]!.text!).volume;

    const e1 = await client.callTool({ name: "studio_export", arguments: { format: "glb" } });
    const h1 = JSON.parse((e1.content as ContentItem[])[0]!.text!).hash;

    // Move tool up by 2m (partially exits target)
    await client.callTool({
      name: "studio_run",
      arguments: {
        commands: [{
          id: uuid(), seq: seq++, ts, source: "agent",
          type: "translate", entityId: toolId, delta: [0, 2, 0],
        }],
      },
    });

    // Get new volume and hash - should differ
    const q2 = await client.callTool({
      name: "studio_query",
      arguments: { queries: [{ type: "get_volume", entityId: resultId }] },
    });
    const v2 = JSON.parse((q2.content as ContentItem[])[0]!.text!).volume;

    const e2 = await client.callTool({ name: "studio_export", arguments: { format: "glb" } });
    const h2 = JSON.parse((e2.content as ContentItem[])[0]!.text!).hash;

    expect(v2).not.toBe(v1);
    expect(h2).not.toBe(h1);
    expect(v2).toBeGreaterThan(v1); // Less cutout = more volume
  });

  it("propagates invalidation transitively through boolean chain", async () => {
    const ts = Date.now();
    let seq = 0;
    const baseId = uuid(), tool1Id = uuid(), midId = uuid();
    const tool2Id = uuid(), finalId = uuid();

    // Base box
    await client.callTool({
      name: "studio_run",
      arguments: {
        commands: [{
          id: uuid(), seq: seq++, ts, source: "agent",
          type: "create_box", entityId: baseId,
          size: [10, 10, 10], center: [0, 5, 0],
        }],
      },
    });

    // Tool1
    await client.callTool({
      name: "studio_run",
      arguments: {
        commands: [{
          id: uuid(), seq: seq++, ts, source: "agent",
          type: "create_box", entityId: tool1Id,
          size: [2, 10, 2], center: [2, 5, 0],
        }],
      },
    });

    // mid = base - tool1
    await client.callTool({
      name: "studio_run",
      arguments: {
        commands: [{
          id: uuid(), seq: seq++, ts, source: "agent",
          type: "boolean_subtract", entityId: midId,
          target: baseId, tools: [tool1Id], deleteOperands: false,
        }],
      },
    });

    // Tool2
    await client.callTool({
      name: "studio_run",
      arguments: {
        commands: [{
          id: uuid(), seq: seq++, ts, source: "agent",
          type: "create_box", entityId: tool2Id,
          size: [2, 10, 2], center: [-2, 5, 0],
        }],
      },
    });

    // final = mid - tool2
    await client.callTool({
      name: "studio_run",
      arguments: {
        commands: [{
          id: uuid(), seq: seq++, ts, source: "agent",
          type: "boolean_subtract", entityId: finalId,
          target: midId, tools: [tool2Id], deleteOperands: false,
        }],
      },
    });

    // Initial hash
    const e1 = await client.callTool({ name: "studio_export", arguments: { format: "glb" } });
    const h1 = JSON.parse((e1.content as ContentItem[])[0]!.text!).hash;

    // Move tool1 (affects mid, which affects final)
    await client.callTool({
      name: "studio_run",
      arguments: {
        commands: [{
          id: uuid(), seq: seq++, ts, source: "agent",
          type: "translate", entityId: tool1Id, delta: [1, 0, 0],
        }],
      },
    });

    // Final hash should change (transitive invalidation)
    const e2 = await client.callTool({ name: "studio_export", arguments: { format: "glb" } });
    const h2 = JSON.parse((e2.content as ContentItem[])[0]!.text!).hash;

    expect(h2).not.toBe(h1);
  });
});
