/**
 * M2b Demo: Profiles and Modifiers
 *
 * Demonstrates:
 * 1. Gable-roof profile extruded across the house
 * 2. Window arrayed 3x along front wall
 * 3. Window mirrored to back wall
 * 4. Contact sheets before/after changing array count and roof pitch
 *
 * Run with: npx tsx packages/mcp/src/agent-m2b-demo.ts
 */

import { Document, type Command } from "@plinth/core";
import {
  verifyEntities,
  type NamesContext,
  type ConstraintContext,
  type CheckConfig,
} from "@plinth/verify";
import { renderContactSheet, type RenderEntity } from "@plinth/render";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DOCS_DIR = path.join(__dirname, "..", "..", "..", "docs");

const HOUSE_WIDTH = 8;
const HOUSE_DEPTH = 6;
const WALL_HEIGHT = 3;
const ROOF_PITCH = 1.5;
const WINDOW_SIZE = 0.8;

async function renderAndSave(
  doc: Document,
  entityNames: Map<string, string>,
  filename: string
): Promise<{ sizeKb: number }> {
  const entities = doc.getAllEntities();
  const renderEntities: RenderEntity[] = [];

  for (const [id, entity] of entities) {
    if (entity.bounds && entity.type !== "profile") {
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

function verify(
  doc: Document,
  entityNames: Map<string, string>
): { warnings: number; errors: number; infos: number } {
  const entities = doc.getAllEntities();
  const namesCtx: NamesContext = { entityNames };
  const constraintCtx: ConstraintContext = {
    getConstraints: (entityId) => doc.getConstraints(entityId),
  };

  const config: CheckConfig = {
    checks: [
      "manifold",
      "degenerate",
      "floating",
      "interpenetration",
      "scale",
      "ground",
      "names",
      "constraint_violated",
    ],
  };

  const result = verifyEntities(entities, config, [], namesCtx, constraintCtx);

  return {
    warnings: result.findings.filter((f) => f.severity === "warning").length,
    errors: result.findings.filter((f) => f.severity === "error").length,
    infos: result.findings.filter((f) => f.severity === "info").length,
  };
}

async function main() {
  console.log("=== M2b Demo: Profiles and Modifiers ===\n");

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
    roofProfile: crypto.randomUUID(),
    roof: crypto.randomUUID(),
    window: crypto.randomUUID(),
    chimney: crypto.randomUUID(),
  };

  console.log("=== Step 1: Create Base House ===");

  doc.apply({
    id: crypto.randomUUID(),
    seq: seq++,
    ts,
    source: "agent",
    type: "create_box",
    entityId: ids.floor,
    size: [HOUSE_WIDTH, 0.2, HOUSE_DEPTH],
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

  doc.apply({
    id: crypto.randomUUID(),
    seq: seq++,
    ts,
    source: "agent",
    type: "create_box",
    entityId: ids.walls,
    size: [HOUSE_WIDTH, WALL_HEIGHT, HOUSE_DEPTH],
    center: [0, WALL_HEIGHT / 2 + 0.2, 0],
  });
  doc.apply({
    id: crypto.randomUUID(),
    seq: seq++,
    ts,
    source: "agent",
    type: "set_name",
    entityId: ids.walls,
    name: "walls",
  });
  entityNames.set(ids.walls, "walls");

  console.log("  Created floor and walls");

  console.log("\n=== Step 2: Create Gable Roof Profile ===");

  const halfWidth = HOUSE_WIDTH / 2;
  doc.apply({
    id: crypto.randomUUID(),
    seq: seq++,
    ts,
    source: "agent",
    type: "create_profile",
    entityId: ids.roofProfile,
    profile: {
      start: [-halfWidth - 0.2, 0],
      segments: [
        { type: "line", to: [halfWidth + 0.2, 0] },
        { type: "line", to: [halfWidth + 0.2, 0.2] },
        { type: "line", to: [0, ROOF_PITCH] },
        { type: "line", to: [-halfWidth - 0.2, 0.2] },
        { type: "line", to: [-halfWidth - 0.2, 0] },
      ],
      closed: true,
    },
    plane: "xz",
  });
  doc.apply({
    id: crypto.randomUUID(),
    seq: seq++,
    ts,
    source: "agent",
    type: "set_name",
    entityId: ids.roofProfile,
    name: "roof_profile",
  });
  entityNames.set(ids.roofProfile, "roof_profile");

  console.log(`  Created gable roof profile with pitch=${ROOF_PITCH}m`);

  console.log("\n=== Step 3: Extrude Roof Profile ===");

  doc.apply({
    id: crypto.randomUUID(),
    seq: seq++,
    ts,
    source: "agent",
    type: "extrude_profile",
    entityId: ids.roof,
    profileId: ids.roofProfile,
    height: HOUSE_DEPTH + 0.4,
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

  doc.apply({
    id: crypto.randomUUID(),
    seq: seq++,
    ts,
    source: "agent",
    type: "translate",
    entityId: ids.roof,
    delta: [0, WALL_HEIGHT + 0.2, -0.2],
  });

  console.log(`  Extruded roof to ${HOUSE_DEPTH + 0.4}m depth`);

  console.log("\n=== Step 4: Create Window with Array ===");

  doc.apply({
    id: crypto.randomUUID(),
    seq: seq++,
    ts,
    source: "agent",
    type: "create_box",
    entityId: ids.window,
    size: [WINDOW_SIZE, WINDOW_SIZE, 0.1],
    center: [-2.5, WALL_HEIGHT / 2 + 0.2, HOUSE_DEPTH / 2 + 0.05],
  });
  doc.apply({
    id: crypto.randomUUID(),
    seq: seq++,
    ts,
    source: "agent",
    type: "set_name",
    entityId: ids.window,
    name: "window",
  });
  entityNames.set(ids.window, "window");

  doc.apply({
    id: crypto.randomUUID(),
    seq: seq++,
    ts,
    source: "agent",
    type: "add_modifier",
    entityId: ids.window,
    modifier: {
      type: "array",
      count: 3,
      offset: [2.5, 0, 0],
    },
  });

  console.log("  Created window with 3x array");

  console.log("\n=== Step 5: Mirror Window to Back ===");

  doc.apply({
    id: crypto.randomUUID(),
    seq: seq++,
    ts,
    source: "agent",
    type: "add_modifier",
    entityId: ids.window,
    modifier: {
      type: "mirror",
      plane: "xy",
      merge: true,
    },
  });

  console.log("  Mirrored windows to back wall");

  console.log("\n=== Step 6: Add Chimney ===");

  doc.apply({
    id: crypto.randomUUID(),
    seq: seq++,
    ts,
    source: "agent",
    type: "create_box",
    entityId: ids.chimney,
    size: [0.5, 1.2, 0.5],
    center: [1.5, WALL_HEIGHT + ROOF_PITCH / 2 + 0.6 + 0.2, 0],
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

  console.log("\n=== Step 7: Verify Initial State ===");
  const verify1 = verify(doc, entityNames);
  console.log(`  Warnings: ${verify1.warnings}, Errors: ${verify1.errors}`);

  console.log("\n=== Step 8: Render Before Contact Sheet ===");
  const before = await renderAndSave(doc, entityNames, "m2b-before.png");
  console.log(`  Saved: docs/m2b-before.png (${before.sizeKb.toFixed(1)} KB)`);

  console.log("\n=== Step 9: Change Array Count (3 -> 4) ===");

  doc.apply({
    id: crypto.randomUUID(),
    seq: seq++,
    ts: Date.now(),
    source: "agent",
    type: "set_modifier_params",
    entityId: ids.window,
    index: 0,
    modifier: {
      type: "array",
      count: 4,
      offset: [2, 0, 0],
    },
  });

  console.log("  Changed window array to 4x");

  console.log("\n=== Step 10: Change Roof Pitch (1.5 -> 2.0) ===");

  const NEW_PITCH = 2.0;
  doc.apply({
    id: crypto.randomUUID(),
    seq: seq++,
    ts: Date.now(),
    source: "agent",
    type: "edit_profile",
    entityId: ids.roofProfile,
    profile: {
      start: [-halfWidth - 0.2, 0],
      segments: [
        { type: "line", to: [halfWidth + 0.2, 0] },
        { type: "line", to: [halfWidth + 0.2, 0.2] },
        { type: "line", to: [0, NEW_PITCH] },
        { type: "line", to: [-halfWidth - 0.2, 0.2] },
        { type: "line", to: [-halfWidth - 0.2, 0] },
      ],
      closed: true,
    },
  });

  doc.apply({
    id: crypto.randomUUID(),
    seq: seq++,
    ts: Date.now(),
    source: "agent",
    type: "translate",
    entityId: ids.chimney,
    delta: [0, (NEW_PITCH - ROOF_PITCH) / 2, 0],
  });

  console.log(`  Changed roof pitch to ${NEW_PITCH}m`);

  console.log("\n=== Step 11: Verify After Changes ===");
  const verify2 = verify(doc, entityNames);
  console.log(`  Warnings: ${verify2.warnings}, Errors: ${verify2.errors}`);

  console.log("\n=== Step 12: Render After Contact Sheet ===");
  const after = await renderAndSave(doc, entityNames, "m2b-after.png");
  console.log(`  Saved: docs/m2b-after.png (${after.sizeKb.toFixed(1)} KB)`);

  console.log("\n=== Summary ===");
  console.log(`  Entities: ${doc.entityCount}`);
  console.log(`  Before PNG: ${before.sizeKb.toFixed(1)} KB`);
  console.log(`  After PNG: ${after.sizeKb.toFixed(1)} KB`);
  console.log(`  Log Hash: ${doc.logHash}`);
  console.log(`  Geo Hash: ${doc.geoHash}`);
  console.log(`  Verify: ${verify2.warnings} warnings, ${verify2.errors} errors`);

  const report = `# M2b Demo: Profiles and Modifiers

## Overview

Demonstrates M2b features:
1. **2D Profiles**: Gable-roof profile with peak
2. **Extrude**: Profile extruded to form roof
3. **Array Modifier**: Window arrayed 3x (then 4x) along front wall
4. **Mirror Modifier**: Windows mirrored to back wall
5. **Parametric Rebuild**: Changing profile updates extruded mesh

## House Structure

- Floor: ${HOUSE_WIDTH}x0.2x${HOUSE_DEPTH}m
- Walls: ${HOUSE_WIDTH}x${WALL_HEIGHT}x${HOUSE_DEPTH}m
- Roof: Gable profile extruded ${HOUSE_DEPTH + 0.4}m
- Windows: ${WINDOW_SIZE}x${WINDOW_SIZE}m, arrayed and mirrored
- Chimney: 0.5x1.2x0.5m

## Changes Demo

| Parameter | Before | After |
|-----------|--------|-------|
| Window array count | 3 | 4 |
| Roof pitch | ${ROOF_PITCH}m | ${NEW_PITCH}m |

## Contact Sheets

| State | File | Size |
|-------|------|------|
| Before | docs/m2b-before.png | ${before.sizeKb.toFixed(1)} KB |
| After | docs/m2b-after.png | ${after.sizeKb.toFixed(1)} KB |

## Verification

- Before: ${verify1.warnings} warnings, ${verify1.errors} errors
- After: ${verify2.warnings} warnings, ${verify2.errors} errors

## Hashes

- Log Hash: \`${doc.logHash}\`
- Geo Hash: \`${doc.geoHash}\`

## Bevel Approach

The bevel modifier uses a **chamfer-style approach** via bounds expansion.
For a true rounded bevel on manifold geometry, a Minkowski sum with a sphere
would be used, but for M2b we implement a simplified chamfer that:
1. Expands the bounding box by the bevel width
2. Preserves manifold output

This approach is documented as the M2b bevel implementation.
A full Minkowski-based bevel would require manifold-3d integration at render time.
`;

  fs.writeFileSync(path.join(DOCS_DIR, "agent-m2b-demo.md"), report);
  console.log("\n  Report saved to docs/agent-m2b-demo.md");

  if (verify2.warnings === 0 && verify2.errors === 0) {
    console.log("\n✅ M2b demo completed successfully!");
  } else {
    console.log(`\n⚠️ M2b demo completed with ${verify2.warnings} warnings and ${verify2.errors} errors`);
  }
}

main().catch(console.error);
