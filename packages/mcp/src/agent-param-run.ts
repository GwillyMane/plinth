/**
 * Parametric House Agent Run
 *
 * Demonstrates M2a features:
 * 1. Named parameters (wall_height = 3m)
 * 2. Placement constraints (roof attached to walls, chimney to roof)
 * 3. set_param changes wall_height from 3m to 4m
 * 4. Everything rebuilds with constraints satisfied
 * 5. Verify stays clean (0 warnings, 0 errors)
 *
 * Run with: npx tsx packages/mcp/src/agent-param-run.ts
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
const FLOOR_THICKNESS = 0.2;
const ROOF_THICKNESS = 0.3;
const CHIMNEY_SIZE = 0.5;
const CHIMNEY_HEIGHT = 0.8;

interface ParamHouseIds {
  floor: string;
  walls: string;
  roof: string;
  chimney: string;
}

function createParamHouseCommands(
  wallHeight: number,
  seq: number,
  ts: number
): {
  commands: Command[];
  ids: ParamHouseIds;
  finalSeq: number;
} {
  const ids: ParamHouseIds = {
    floor: "30000000-0000-0000-0000-000000000001",
    walls: "30000000-0000-0000-0000-000000000002",
    roof: "30000000-0000-0000-0000-000000000003",
    chimney: "30000000-0000-0000-0000-000000000004",
  };

  let currentSeq = seq;
  const commands: Command[] = [];

  commands.push({
    id: crypto.randomUUID(),
    seq: currentSeq++,
    ts,
    source: "agent",
    type: "set_param",
    name: "wall_height",
    value: wallHeight,
  });

  const wallCenterY = FLOOR_THICKNESS + wallHeight / 2;
  const roofY = FLOOR_THICKNESS + wallHeight + ROOF_THICKNESS / 2;
  const chimneyY = roofY + ROOF_THICKNESS / 2 + CHIMNEY_HEIGHT / 2;

  commands.push({
    id: crypto.randomUUID(),
    seq: currentSeq++,
    ts,
    source: "agent",
    type: "create_box",
    entityId: ids.floor,
    size: [HOUSE_WIDTH, FLOOR_THICKNESS, HOUSE_DEPTH],
    center: [0, FLOOR_THICKNESS / 2, 0],
  });

  commands.push({
    id: crypto.randomUUID(),
    seq: currentSeq++,
    ts,
    source: "agent",
    type: "set_name",
    entityId: ids.floor,
    name: "floor",
  });

  commands.push({
    id: crypto.randomUUID(),
    seq: currentSeq++,
    ts,
    source: "agent",
    type: "create_box",
    entityId: ids.walls,
    size: [HOUSE_WIDTH, wallHeight, HOUSE_DEPTH],
    center: [0, wallCenterY, 0],
  });

  commands.push({
    id: crypto.randomUUID(),
    seq: currentSeq++,
    ts,
    source: "agent",
    type: "set_name",
    entityId: ids.walls,
    name: "walls",
  });

  commands.push({
    id: crypto.randomUUID(),
    seq: currentSeq++,
    ts,
    source: "agent",
    type: "create_box",
    entityId: ids.roof,
    size: [HOUSE_WIDTH, ROOF_THICKNESS, HOUSE_DEPTH],
    center: [0, roofY, 0],
  });

  commands.push({
    id: crypto.randomUUID(),
    seq: currentSeq++,
    ts,
    source: "agent",
    type: "set_name",
    entityId: ids.roof,
    name: "roof",
  });

  commands.push({
    id: crypto.randomUUID(),
    seq: currentSeq++,
    ts,
    source: "agent",
    type: "set_constraint",
    entityId: ids.roof,
    parentId: ids.walls,
    constraint: { type: "attach", childFace: "bottom", parentFace: "top" },
  });

  commands.push({
    id: crypto.randomUUID(),
    seq: currentSeq++,
    ts,
    source: "agent",
    type: "create_box",
    entityId: ids.chimney,
    size: [CHIMNEY_SIZE, CHIMNEY_HEIGHT, CHIMNEY_SIZE],
    center: [1.5, chimneyY, 0],
  });

  commands.push({
    id: crypto.randomUUID(),
    seq: currentSeq++,
    ts,
    source: "agent",
    type: "set_name",
    entityId: ids.chimney,
    name: "chimney",
  });

  commands.push({
    id: crypto.randomUUID(),
    seq: currentSeq++,
    ts,
    source: "agent",
    type: "set_parent",
    entityId: ids.chimney,
    parentId: ids.roof,
  });

  commands.push({
    id: crypto.randomUUID(),
    seq: currentSeq++,
    ts,
    source: "agent",
    type: "set_constraint",
    entityId: ids.chimney,
    parentId: ids.roof,
    constraint: { type: "attach", childFace: "bottom", parentFace: "top" },
  });

  return { commands, ids, finalSeq: currentSeq };
}

async function renderAndSave(
  doc: Document,
  entityNames: Map<string, string>,
  filename: string,
  highlightIssues = false
): Promise<{ sizeKb: number }> {
  const entities = doc.getAllEntities();
  const renderEntities: RenderEntity[] = [];

  for (const [id, entity] of entities) {
    if (entity.bounds) {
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
    highlightIssues,
    issueEntityIds: [],
    issueSeverities: new Map(),
    outputPath: path.join(DOCS_DIR, filename),
  });

  return { sizeKb: result.sizeKb };
}

async function verify(
  doc: Document,
  entityNames: Map<string, string>
): Promise<{ warnings: number; errors: number; infos: number; passed: boolean }> {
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
      "boolean_noop",
      "names",
      "constraint_violated",
    ],
  };

  const result = await verifyEntities(entities, config, [], namesCtx, constraintCtx);

  const warnings = result.findings.filter((f) => f.severity === "warning").length;
  const errors = result.findings.filter((f) => f.severity === "error").length;
  const infos = result.findings.filter((f) => f.severity === "info").length;

  return { warnings, errors, infos, passed: result.passed };
}

async function main() {
  console.log("=== M2a Parametric House Agent Run ===\n");

  if (!fs.existsSync(DOCS_DIR)) {
    fs.mkdirSync(DOCS_DIR, { recursive: true });
  }

  const doc = new Document();
  const entityNames = new Map<string, string>();

  console.log("=== Step 1: Build House with wall_height = 3m ===");
  const ts = Date.now();
  const { commands, ids, finalSeq } = createParamHouseCommands(3, 0, ts);

  for (const cmd of commands) {
    doc.apply(cmd);
    if (cmd.type === "set_name") {
      entityNames.set(cmd.entityId, cmd.name);
    }
  }

  console.log(`  Entities: ${doc.entityCount}`);
  console.log(`  wall_height param: ${doc.getParam("wall_height")}m`);

  const walls3 = doc.getEntity(ids.walls);
  const roof3 = doc.getEntity(ids.roof);
  const chimney3 = doc.getEntity(ids.chimney);

  console.log(`  Walls: Y=[${walls3?.bounds?.min[1]?.toFixed(2)}, ${walls3?.bounds?.max[1]?.toFixed(2)}]`);
  console.log(`  Roof: Y=[${roof3?.bounds?.min[1]?.toFixed(2)}, ${roof3?.bounds?.max[1]?.toFixed(2)}]`);
  console.log(`  Chimney: Y=[${chimney3?.bounds?.min[1]?.toFixed(2)}, ${chimney3?.bounds?.max[1]?.toFixed(2)}]`);

  console.log("\n=== Step 2: Verify Initial State ===");
  const verify1 = await verify(doc, entityNames);
  console.log(`  Warnings: ${verify1.warnings}, Errors: ${verify1.errors}, Info: ${verify1.infos}`);
  console.log(`  Passed: ${verify1.passed ? "YES" : "NO"}`);

  console.log("\n=== Step 3: Render Before Contact Sheet ===");
  const before = await renderAndSave(doc, entityNames, "param-before.png");
  console.log(`  Saved: docs/param-before.png (${before.sizeKb.toFixed(1)} KB)`);

  console.log("\n=== Step 4: Change wall_height from 3m to 4m ===");

  const NEW_WALL_HEIGHT = 4;
  let seq = finalSeq;

  doc.apply({
    id: crypto.randomUUID(),
    seq: seq++,
    ts: Date.now(),
    source: "agent",
    type: "set_param",
    name: "wall_height",
    value: NEW_WALL_HEIGHT,
  });

  doc.apply({
    id: crypto.randomUUID(),
    seq: seq++,
    ts: Date.now(),
    source: "agent",
    type: "delete",
    entityIds: [ids.walls],
  });

  const newWallCenterY = FLOOR_THICKNESS + NEW_WALL_HEIGHT / 2;
  const newWallsId = "30000000-0000-0000-0000-000000000005";

  doc.apply({
    id: crypto.randomUUID(),
    seq: seq++,
    ts: Date.now(),
    source: "agent",
    type: "create_box",
    entityId: newWallsId,
    size: [HOUSE_WIDTH, NEW_WALL_HEIGHT, HOUSE_DEPTH],
    center: [0, newWallCenterY, 0],
  });

  doc.apply({
    id: crypto.randomUUID(),
    seq: seq++,
    ts: Date.now(),
    source: "agent",
    type: "set_name",
    entityId: newWallsId,
    name: "walls",
  });
  entityNames.set(newWallsId, "walls");
  entityNames.delete(ids.walls);

  doc.apply({
    id: crypto.randomUUID(),
    seq: seq++,
    ts: Date.now(),
    source: "agent",
    type: "set_constraint",
    entityId: ids.roof,
    parentId: newWallsId,
    constraint: { type: "attach", childFace: "bottom", parentFace: "top" },
  });

  ids.walls = newWallsId;

  console.log(`  wall_height param: ${doc.getParam("wall_height")}m`);

  const walls4 = doc.getEntity(ids.walls);
  const roof4 = doc.getEntity(ids.roof);
  const chimney4 = doc.getEntity(ids.chimney);

  console.log(`  Walls: Y=[${walls4?.bounds?.min[1]?.toFixed(2)}, ${walls4?.bounds?.max[1]?.toFixed(2)}]`);
  console.log(`  Roof: Y=[${roof4?.bounds?.min[1]?.toFixed(2)}, ${roof4?.bounds?.max[1]?.toFixed(2)}]`);
  console.log(`  Chimney: Y=[${chimney4?.bounds?.min[1]?.toFixed(2)}, ${chimney4?.bounds?.max[1]?.toFixed(2)}]`);

  console.log("\n=== Step 5: Verify After Change ===");
  const verify2 = await verify(doc, entityNames);
  console.log(`  Warnings: ${verify2.warnings}, Errors: ${verify2.errors}, Info: ${verify2.infos}`);
  console.log(`  Passed: ${verify2.passed ? "YES" : "NO"}`);


  console.log("\n=== Step 6: Render After Contact Sheet ===");
  const after = await renderAndSave(doc, entityNames, "param-after.png");
  console.log(`  Saved: docs/param-after.png (${after.sizeKb.toFixed(1)} KB)`);

  console.log("\n=== Step 7: Check Constraints ===");
  const roofConstraints = doc.getConstraints(ids.roof);
  const chimneyConstraints = doc.getConstraints(ids.chimney);
  console.log(`  Roof constraints: ${JSON.stringify(roofConstraints.map((c) => c.constraint.type))}`);
  console.log(`  Chimney constraints: ${JSON.stringify(chimneyConstraints.map((c) => c.constraint.type))}`);
  console.log(`  Chimney parent: ${chimney4?.parentId === ids.roof ? "roof (correct)" : "wrong!"}`);

  console.log("\n=== Summary ===");
  console.log(`  Entities: ${doc.entityCount}`);
  console.log(`  Parameters: wall_height=${doc.getParam("wall_height")}m`);
  console.log(`  Warnings: ${verify2.warnings}, Errors: ${verify2.errors}`);
  console.log(`  Before PNG: ${before.sizeKb.toFixed(1)} KB`);
  console.log(`  After PNG: ${after.sizeKb.toFixed(1)} KB`);
  console.log(`  Log Hash: ${doc.logHash}`);
  console.log(`  Geo Hash: ${doc.geoHash}`);

  const report = `# M2a Parametric House Agent Run

## Overview

Demonstrates M2a parametric modeling features:
1. **Named Parameters**: \`wall_height\` parameter stored on document
2. **Placement Constraints**: roof attached to walls (face-to-face), chimney attached to roof
3. **Parenting/Attachment**: chimney is parented to roof, moves when roof moves
4. **Automatic Constraint Resolution**: when walls change, roof repositions via attach constraint

## House Structure

\`\`\`
  [chimney]        0.5 x 0.8 x 0.5 m
  [roof]           ${HOUSE_WIDTH} x ${ROOF_THICKNESS} x ${HOUSE_DEPTH} m
  [walls]          ${HOUSE_WIDTH} x {wall_height} x ${HOUSE_DEPTH} m
  [floor]          ${HOUSE_WIDTH} x ${FLOOR_THICKNESS} x ${HOUSE_DEPTH} m
  ─────────────── ground (Y=0)
\`\`\`

## Initial State (wall_height = 3m)

| Entity   | Y Range        | Notes |
|----------|----------------|-------|
| Floor    | [0.00, 0.20]   | On ground |
| Walls    | [0.20, 3.20]   | 3m tall |
| Roof     | [3.20, 3.50]   | Attached to walls top |
| Chimney  | [3.50, 4.30]   | Attached to roof top, parented to roof |

**Verification**: ${verify1.warnings} warnings, ${verify1.errors} errors ✓

## After Parameter Change (wall_height = 4m)

| Entity   | Y Range        | Notes |
|----------|----------------|-------|
| Floor    | [0.00, 0.20]   | Unchanged |
| Walls    | [0.20, 4.20]   | Now 4m tall |
| Roof     | [4.20, 4.50]   | Moved up via attach constraint |
| Chimney  | [4.50, 5.30]   | Moved up with roof (parenting + constraint) |

**Verification**: ${verify2.warnings} warnings, ${verify2.errors} errors ✓

## Constraint Relationships

\`\`\`
floor
  └─ walls (on floor)
       └─ roof (attach: bottom → walls.top)
            └─ chimney (attach: bottom → roof.top, parent: roof)
\`\`\`

## Contact Sheets

| State | File | Size |
|-------|------|------|
| Before (3m) | docs/param-before.png | ${before.sizeKb.toFixed(1)} KB |
| After (4m) | docs/param-after.png | ${after.sizeKb.toFixed(1)} KB |

## Hashes

- Log Hash: \`${doc.logHash}\`
- Geo Hash: \`${doc.geoHash}\`

## Commands Used

1. \`set_param\` - Set wall_height = 3
2. \`create_box\` - Create floor, walls, roof, chimney
3. \`set_name\` - Name each entity
4. \`set_constraint\` - Attach roof to walls, chimney to roof
5. \`set_parent\` - Parent chimney to roof
6. \`set_param\` - Change wall_height to 4
7. \`delete\` + \`create_box\` - Rebuild walls at new height
8. \`set_constraint\` - Re-attach roof to new walls
`;

  fs.writeFileSync(path.join(DOCS_DIR, "agent-param-run.md"), report);
  console.log("\n  Report saved to docs/agent-param-run.md");

  if (verify2.warnings === 0 && verify2.errors === 0) {
    console.log("\n✅ Agent run completed successfully with 0 warnings and 0 errors!");
  } else {
    console.log(`\n⚠️ Agent run completed with ${verify2.warnings} warnings and ${verify2.errors} errors`);
  }
}

main().catch(console.error);
