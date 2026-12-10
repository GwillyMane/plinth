/**
 * Real Geometry Demo
 *
 * Demonstrates:
 * 1. Real manifold-3d geometry evaluation
 * 2. Boolean subtractions for door and window openings
 * 3. Volume verification
 * 4. Contact sheet rendering with real geometry
 *
 * Run with: npx tsx packages/mcp/src/real-geometry-demo.ts
 */

import { Document, type Command } from "@plinth/core";
import { verifyDocument, type NamesContext, type ConstraintContext, type CheckConfig } from "@plinth/verify";
import { renderContactSheet, type RenderEntity } from "@plinth/render";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DOCS_DIR = path.join(__dirname, "..", "..", "..", "docs");

async function renderAndSave(
  doc: Document,
  entityNames: Map<string, string>,
  filename: string
): Promise<{ sizeKb: number }> {
  const entities = doc.getAllEntities();
  const renderEntities: RenderEntity[] = [];

  for (const [id, entity] of entities) {
    if (entity.bounds && entity.type !== "group") {
      renderEntities.push({
        id,
        name: entityNames.get(id),
        type: entity.type as "box" | "sphere" | "cylinder" | "group",
        bounds: {
          min: [entity.bounds.min[0], entity.bounds.min[1], entity.bounds.min[2]],
          max: [entity.bounds.max[0], entity.bounds.max[1], entity.bounds.max[2]],
        },
      });
    }
  }

  const result = await renderContactSheet({
    entities: renderEntities,
    highlightIssues: false,
    issueEntityIds: [],
    issueSeverities: new Map(),
    outputPath: path.join(DOCS_DIR, filename),
  });

  return { sizeKb: result.sizeKb };
}

async function main() {
  console.log("=== Real Geometry Demo ===\n");

  if (!fs.existsSync(DOCS_DIR)) {
    fs.mkdirSync(DOCS_DIR, { recursive: true });
  }

  const doc = new Document();
  const entityNames = new Map<string, string>();
  let seq = 0;
  const ts = Date.now();

  const ids = {
    floor: crypto.randomUUID(),
    walls: crypto.randomUUID(),
    roof: crypto.randomUUID(),
    doorHole: crypto.randomUUID(),
    wallsWithDoor: crypto.randomUUID(),
    window1Hole: crypto.randomUUID(),
    window2Hole: crypto.randomUUID(),
    window3Hole: crypto.randomUUID(),
    wallsFinal: crypto.randomUUID(),
    chimney: crypto.randomUUID(),
  };

  console.log("=== Step 1: Create Base House ===");

  // Floor
  doc.apply({
    id: crypto.randomUUID(),
    seq: seq++,
    ts,
    source: "agent",
    type: "create_box",
    entityId: ids.floor,
    size: [8, 0.2, 6],
    center: [0, 0.1, 0],
  });
  doc.apply({
    id: crypto.randomUUID(),
    seq: seq++,
    ts,
    source: "agent",
    type: "set_name",
    entityId: ids.floor,
    name: "floor",
  });
  entityNames.set(ids.floor, "floor");

  // Walls (solid block)
  doc.apply({
    id: crypto.randomUUID(),
    seq: seq++,
    ts,
    source: "agent",
    type: "create_box",
    entityId: ids.walls,
    size: [8, 3, 6],
    center: [0, 1.7, 0],
  });
  doc.apply({
    id: crypto.randomUUID(),
    seq: seq++,
    ts,
    source: "agent",
    type: "set_name",
    entityId: ids.walls,
    name: "walls_solid",
  });
  entityNames.set(ids.walls, "walls_solid");

  // Roof
  doc.apply({
    id: crypto.randomUUID(),
    seq: seq++,
    ts,
    source: "agent",
    type: "create_box",
    entityId: ids.roof,
    size: [8.5, 0.5, 6.5],
    center: [0, 3.45, 0],
  });
  doc.apply({
    id: crypto.randomUUID(),
    seq: seq++,
    ts,
    source: "agent",
    type: "set_name",
    entityId: ids.roof,
    name: "roof",
  });
  entityNames.set(ids.roof, "roof");

  console.log("  Created floor, walls, roof");

  console.log("\n=== Step 2: Create Door Opening ===");

  // Door hole (to be subtracted)
  doc.apply({
    id: crypto.randomUUID(),
    seq: seq++,
    ts,
    source: "agent",
    type: "create_box",
    entityId: ids.doorHole,
    size: [1.2, 2.2, 0.5],
    center: [-2, 1.3, 3],
  });
  doc.apply({
    id: crypto.randomUUID(),
    seq: seq++,
    ts,
    source: "agent",
    type: "set_name",
    entityId: ids.doorHole,
    name: "door_hole",
  });
  entityNames.set(ids.doorHole, "door_hole");

  // Boolean subtract door from walls
  doc.apply({
    id: crypto.randomUUID(),
    seq: seq++,
    ts,
    source: "agent",
    type: "boolean_subtract",
    entityId: ids.wallsWithDoor,
    target: ids.walls,
    tools: [ids.doorHole],
    deleteOperands: false,
  });
  doc.apply({
    id: crypto.randomUUID(),
    seq: seq++,
    ts,
    source: "agent",
    type: "set_name",
    entityId: ids.wallsWithDoor,
    name: "walls_with_door",
  });
  entityNames.set(ids.wallsWithDoor, "walls_with_door");

  console.log("  Created door opening via boolean subtract");

  console.log("\n=== Step 3: Create Window Openings ===");

  // Window 1
  doc.apply({
    id: crypto.randomUUID(),
    seq: seq++,
    ts,
    source: "agent",
    type: "create_box",
    entityId: ids.window1Hole,
    size: [0.8, 0.8, 0.5],
    center: [0, 1.8, 3],
  });
  entityNames.set(ids.window1Hole, "window1_hole");

  // Window 2
  doc.apply({
    id: crypto.randomUUID(),
    seq: seq++,
    ts,
    source: "agent",
    type: "create_box",
    entityId: ids.window2Hole,
    size: [0.8, 0.8, 0.5],
    center: [2, 1.8, 3],
  });
  entityNames.set(ids.window2Hole, "window2_hole");

  // Window 3
  doc.apply({
    id: crypto.randomUUID(),
    seq: seq++,
    ts,
    source: "agent",
    type: "create_box",
    entityId: ids.window3Hole,
    size: [0.8, 0.8, 0.5],
    center: [0, 1.8, -3],
  });
  entityNames.set(ids.window3Hole, "window3_hole");

  // Final walls with all openings
  doc.apply({
    id: crypto.randomUUID(),
    seq: seq++,
    ts,
    source: "agent",
    type: "boolean_subtract",
    entityId: ids.wallsFinal,
    target: ids.wallsWithDoor,
    tools: [ids.window1Hole, ids.window2Hole, ids.window3Hole],
    deleteOperands: false,
  });
  doc.apply({
    id: crypto.randomUUID(),
    seq: seq++,
    ts,
    source: "agent",
    type: "set_name",
    entityId: ids.wallsFinal,
    name: "walls_final",
  });
  entityNames.set(ids.wallsFinal, "walls_final");

  console.log("  Created 3 window openings via boolean subtract");

  console.log("\n=== Step 4: Add Chimney ===");

  doc.apply({
    id: crypto.randomUUID(),
    seq: seq++,
    ts,
    source: "agent",
    type: "create_box",
    entityId: ids.chimney,
    size: [0.5, 1.2, 0.5],
    center: [1.5, 4.0, 0],
  });
  doc.apply({
    id: crypto.randomUUID(),
    seq: seq++,
    ts,
    source: "agent",
    type: "set_name",
    entityId: ids.chimney,
    name: "chimney",
  });
  entityNames.set(ids.chimney, "chimney");

  console.log("  Added chimney");

  console.log("\n=== Step 5: Evaluate Real Geometry ===");

  const startEval = performance.now();
  const { totalMs, entityCount } = await doc.evaluate();
  console.log(`  Evaluated ${entityCount} entities in ${totalMs.toFixed(2)}ms`);

  // Print volume info
  console.log("\n=== Volume Report ===");
  for (const [id, entity] of doc.getAllEntities()) {
    if (entity.volume !== undefined) {
      const name = entityNames.get(id) || id.slice(0, 8);
      console.log(`  ${name}: ${entity.volume.toFixed(4)} m³`);
    }
  }

  // Calculate expected volumes
  const wallVolume = 8 * 3 * 6; // 144 m³
  const doorVolume = 1.2 * 2.2 * 0.3; // 0.792 m³ (only part inside wall thickness)
  const windowVolume = 0.8 * 0.8 * 0.3; // 0.192 m³ each

  const finalWalls = doc.getEntity(ids.wallsFinal);
  if (finalWalls?.volume) {
    console.log(`\n  Expected wall volume (approx): ${(wallVolume - doorVolume - 3 * windowVolume).toFixed(2)} m³`);
    console.log(`  Actual walls_final volume: ${finalWalls.volume.toFixed(4)} m³`);
  }

  console.log("\n=== Step 6: Verify ===");

  const entities = doc.getAllEntities();
  const namesCtx: NamesContext = { entityNames };
  const constraintCtx: ConstraintContext = {
    getConstraints: (entityId) => doc.getConstraints(entityId),
  };

  const config: CheckConfig = {
    checks: ["manifold", "degenerate", "floating", "interpenetration", "scale", "ground", "names"],
    maxScale: 20,
  };

  const result = await verifyDocument(doc, config, [], namesCtx, constraintCtx);
  console.log(`  Findings: ${result.findings.length}`);
  console.log(`  Errors: ${result.findings.filter(f => f.severity === "error").length}`);
  console.log(`  Warnings: ${result.findings.filter(f => f.severity === "warning").length}`);

  console.log("\n=== Step 7: Render Contact Sheet ===");

  // Delete intermediate entities to show only final result
  doc.apply({
    id: crypto.randomUUID(),
    seq: seq++,
    ts: Date.now(),
    source: "agent",
    type: "delete",
    entityIds: [ids.walls, ids.wallsWithDoor, ids.doorHole, ids.window1Hole, ids.window2Hole, ids.window3Hole],
  });

  const renderResult = await renderAndSave(doc, entityNames, "real-geometry.png");
  console.log(`  Saved: docs/real-geometry.png (${renderResult.sizeKb.toFixed(1)} KB)`);

  console.log("\n=== Summary ===");
  console.log(`  Entities: ${doc.entityCount}`);
  console.log(`  Log Hash: ${doc.logHash}`);
  console.log(`  Geo Hash: ${doc.geoHash}`);
  console.log(`  Evaluation Time: ${totalMs.toFixed(2)}ms`);

  // Write report
  const report = `# Real Geometry Demo

## Overview

This demo shows real manifold-3d geometry evaluation with:
- Boolean subtractions for door and window openings
- Volume computation from real meshes
- Performance metrics

## House Structure

| Entity | Dimensions | Volume |
|--------|------------|--------|
| Floor | 8×0.2×6m | ${doc.getEntity(ids.floor)?.volume?.toFixed(4) ?? 'N/A'} m³ |
| Walls (final) | 8×3×6m with openings | ${finalWalls?.volume?.toFixed(4) ?? 'N/A'} m³ |
| Roof | 8.5×0.5×6.5m | ${doc.getEntity(ids.roof)?.volume?.toFixed(4) ?? 'N/A'} m³ |
| Chimney | 0.5×1.2×0.5m | ${doc.getEntity(ids.chimney)?.volume?.toFixed(4) ?? 'N/A'} m³ |

## Boolean Operations

- Door opening: 1.2×2.2×0.5m subtracted from front wall
- Window 1: 0.8×0.8×0.5m subtracted from front wall
- Window 2: 0.8×0.8×0.5m subtracted from front wall
- Window 3: 0.8×0.8×0.5m subtracted from back wall

## Performance

- Evaluation time: ${totalMs.toFixed(2)}ms
- Entities evaluated: ${entityCount}

## Hashes

- Log Hash: \`${doc.logHash}\`
- Geo Hash: \`${doc.geoHash}\`

## Verification

- Total findings: ${result.findings.length}
- Errors: ${result.findings.filter(f => f.severity === "error").length}
- Warnings: ${result.findings.filter(f => f.severity === "warning").length}

## Contact Sheet

![Real Geometry](real-geometry.png)
`;

  fs.writeFileSync(path.join(DOCS_DIR, "real-geometry.md"), report);
  console.log("\n  Report saved to docs/real-geometry.md");

  console.log("\n✅ Real geometry demo completed!");
}

main().catch(console.error);
