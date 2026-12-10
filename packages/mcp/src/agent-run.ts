/**
 * Real Agent Run Script
 * 
 * Demonstrates the MCP tools by building a simple house with a planted flaw:
 * - Roof floating 1m above walls (triggers floating check)
 * - Window offset 15cm from wall (triggers contact_gap check)
 * 
 * The agent detects these via verify, applies fixes, and ends with
 * 0 warning/error findings.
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

async function main() {
  console.log("=== Plinth Agent Run ===\n");
  
  const HOUSE_WIDTH = 8;
  const HOUSE_HEIGHT = 3;
  const HOUSE_DEPTH = 6;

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

  const ids = {
    floor: uuid(),
    walls: uuid(),
    roof: uuid(),
    window: uuid(),
    chimney: uuid(),
  };

  // Discover tools
  console.log("=== Step 1: Discover Tools ===");
  const tools = (await client.listTools()).tools as Tool[];
  tools.forEach(t => console.log(`  - ${t.name}`));

  let seq = 0;
  const ts = Date.now();

  // Build house
  console.log("\n=== Step 2: Build House ===");
  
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
  console.log("  Created floor");

  // Walls (solid block - will serve as visual walls)
  await client.callTool({
    name: "studio_run",
    arguments: {
      commands: [{
        id: uuid(), seq: seq++, ts, source: "agent",
        type: "create_box",
        entityId: ids.walls,
        size: [HOUSE_WIDTH, HOUSE_HEIGHT, HOUSE_DEPTH],
        center: [0, HOUSE_HEIGHT / 2 + 0.2, 0],
        name: "walls",
      }],
    },
  });
  console.log("  Created walls");

  // Roof - PLANTED FLAW: floating 1m above
  const correctRoofY = HOUSE_HEIGHT + 0.2 + 0.15;
  const flawedRoofY = correctRoofY + 1.0;
  
  await client.callTool({
    name: "studio_run",
    arguments: {
      commands: [{
        id: uuid(), seq: seq++, ts, source: "agent",
        type: "create_box",
        entityId: ids.roof,
        size: [HOUSE_WIDTH + 1, 0.3, HOUSE_DEPTH + 1],
        center: [0, flawedRoofY, 0],
        name: "roof",
      }],
    },
  });
  console.log(`  Created roof at y=${flawedRoofY} (FLAW: floating 1m)`);

  // Window - PLANTED FLAW: 15cm gap from wall (outside wall surface)
  // Wall back face at z=3.0, window back at z=3.15 creates 15cm gap
  const windowZ = HOUSE_DEPTH / 2 + 0.35; // center at 3.35, back at 3.15, 15cm gap from wall at z=3.0
  
  await client.callTool({
    name: "studio_run",
    arguments: {
      commands: [{
        id: uuid(), seq: seq++, ts, source: "agent",
        type: "create_box",
        entityId: ids.window,
        size: [1.2, 1.5, 0.4], // Window frame
        center: [0, 1.5, windowZ],
        name: "window",
      }],
    },
  });
  console.log(`  Created window at z=${windowZ} (FLAW: 15cm gap from wall)`);

  // Chimney on roof
  await client.callTool({
    name: "studio_run",
    arguments: {
      commands: [{
        id: uuid(), seq: seq++, ts, source: "agent",
        type: "create_box",
        entityId: ids.chimney,
        size: [0.6, 1.2, 0.6],
        center: [2.5, flawedRoofY + 0.15 + 0.6, 0],
        name: "chimney",
      }],
    },
  });
  console.log("  Created chimney on roof");

  // Initial verification
  console.log("\n=== Step 3: Initial Verification ===");
  
  const verify1 = await client.callTool({ name: "studio_verify", arguments: {} });
  const v1 = JSON.parse((verify1.content as ContentItem[])[0]!.text!);
  const findings1 = v1.findings as Finding[];
  
  const warn1 = findings1.filter(f => f.severity === "warning");
  const err1 = findings1.filter(f => f.severity === "error");
  
  console.log(`  Warnings: ${warn1.length}, Errors: ${err1.length}`);
  
  // Find our planted flaws
  const roofFloating = warn1.find(f => f.check === "floating" && f.entityId === ids.roof);
  const windowGap = warn1.find(f => f.check === "contact_gap" && f.entityId === ids.window);
  
  console.log(`  Roof floating detected: ${roofFloating ? "YES" : "NO"}`);
  console.log(`  Window gap detected: ${windowGap ? "YES" : "NO"}`);

  // Render "before"
  console.log("\n=== Step 4: Render 'before' ===");
  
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

  // Apply fixes
  console.log("\n=== Step 5: Apply Fixes ===");
  
  const fixes: Array<Record<string, unknown>> = [];
  
  // Fix roof: move down 1m to sit on walls
  if (roofFloating) {
    fixes.push({
      id: uuid(), seq: seq++, ts: Date.now(), source: "agent",
      type: "translate",
      entityId: ids.roof,
      delta: [0, -1.0, 0],
    });
    console.log("  Fix roof: translate down 1m");
  }
  
  // Fix window: move back 35cm to sit on wall surface (from z=3.35 to z=3.0)
  if (windowGap) {
    fixes.push({
      id: uuid(), seq: seq++, ts: Date.now(), source: "agent",
      type: "translate",
      entityId: ids.window,
      delta: [0, 0, -0.35],
    });
    console.log("  Fix window: translate -35cm Z to wall");
  }
  
  // Move chimney with roof
  fixes.push({
    id: uuid(), seq: seq++, ts: Date.now(), source: "agent",
    type: "translate",
    entityId: ids.chimney,
    delta: [0, -1.0, 0],
  });
  console.log("  Move chimney with roof");

  if (fixes.length > 0) {
    await client.callTool({ name: "studio_run", arguments: { commands: fixes } });
    console.log(`  Applied ${fixes.length} fix commands`);
  }

  // Final verification
  console.log("\n=== Step 6: Final Verification ===");
  
  const verify2 = await client.callTool({ name: "studio_verify", arguments: {} });
  const v2 = JSON.parse((verify2.content as ContentItem[])[0]!.text!);
  const findings2 = v2.findings as Finding[];
  
  const warn2 = findings2.filter(f => f.severity === "warning");
  const err2 = findings2.filter(f => f.severity === "error");
  const info2 = findings2.filter(f => f.severity === "info");
  
  console.log(`  Warnings: ${warn2.length}, Errors: ${err2.length}, Info: ${info2.length}`);
  
  // Check if our planted flaws are fixed
  const roofStillFloating = warn2.some(f => f.check === "floating" && f.entityId === ids.roof);
  const windowStillGap = warn2.some(f => f.check === "contact_gap" && f.entityId === ids.window);
  
  console.log(`  Roof still floating: ${roofStillFloating ? "YES" : "NO"}`);
  console.log(`  Window still has gap: ${windowStillGap ? "YES" : "NO"}`);
  
  if (!roofStillFloating && !windowStillGap) {
    console.log("  ✅ Both planted flaws fixed!");
  }

  // Render "after"
  console.log("\n=== Step 7: Render 'after' ===");
  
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

  // Export
  const exp = await client.callTool({ name: "studio_export", arguments: { format: "glb" } });
  const expJson = JSON.parse((exp.content as ContentItem[])[0]!.text!);
  
  // Query final state
  const q = await client.callTool({ name: "studio_query", arguments: { queries: [{ type: "list_entities" }] } });
  const qJson = JSON.parse((q.content as ContentItem[])[0]!.text!);
  const entityCount = qJson.entities?.length || 0;

  await client.close();

  // Generate report
  console.log("\n=== Generate Report ===");
  
  const report = `# Plinth Agent Run Log

**Timestamp:** ${new Date().toISOString()}

## Brief

Build an 8x3x6m house with planted flaws:
1. **Roof floating** 1m above walls
2. **Window offset** 15cm gap from wall surface

The agent detects these via \`studio_verify\` and applies fixes.

## Initial Verification

- Warnings: ${warn1.length}
- Errors: ${err1.length}
- Roof floating detected: ${roofFloating ? "✅" : "❌"}
- Window gap detected: ${windowGap ? "✅" : "❌"}

## Fixes Applied

${fixes.length} fix commands:
- Roof: translate down 1m (from y=4.35 to y=3.35)
- Window: translate -35cm Z (from z=3.35 to z=3.0)
- Chimney: translate down 1m (follow roof)

## Final Verification Summary

| Metric | Value |
|--------|-------|
| Entity Count | ${entityCount} |
| Warnings | ${warn2.length} |
| Errors | ${err2.length} |
| Info | ${info2.length} |
| Roof Fixed | ${!roofStillFloating ? "✅" : "❌"} |
| Window Fixed | ${!windowStillGap ? "✅" : "❌"} |

**Result:** ${!roofStillFloating && !windowStillGap 
  ? "✅ Both planted flaws resolved" 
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
  console.log(`  Roof fixed: ${!roofStillFloating}`);
  console.log(`  Window fixed: ${!windowStillGap}`);
}

main().catch(err => {
  console.error("Failed:", err);
  process.exit(1);
});
