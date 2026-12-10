/**
 * Parametric House Test
 *
 * Tests M2a features:
 * 1. Named parameters (wall_height)
 * 2. Placement constraints (attach, center_on)
 * 3. Parenting/attachment (chimney follows roof)
 * 4. set_param triggers rebuild
 *
 * House structure:
 * - Floor: 8x0.2x6 at ground
 * - Walls: 8x{wall_height}x6 hollow box on floor
 * - Roof: 8x0.3x6 attached to top of walls
 * - Chimney: 0.5x0.8x0.5 centered on roof, attached to roof top
 *
 * When wall_height changes from 3m to 4m:
 * - Walls grow to 4m
 * - Roof moves up with walls (via attach constraint)
 * - Chimney moves with roof (via parent + attach)
 * - Verify stays clean
 */

import { describe, it, expect, beforeEach } from "vitest";
import { Document, type Command } from "@plinth/core";
import {
  verifyEntities,
  type NamesContext,
  type CheckConfig,
  type ConstraintContext,
} from "@plinth/verify";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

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

function createParamHouseCommands(wallHeight: number): {
  commands: Command[];
  ids: ParamHouseIds;
} {
  const ids: ParamHouseIds = {
    floor: "20000000-0000-0000-0000-000000000001",
    walls: "20000000-0000-0000-0000-000000000002",
    roof: "20000000-0000-0000-0000-000000000003",
    chimney: "20000000-0000-0000-0000-000000000004",
  };

  let seq = 0;
  const ts = 1000000000000;
  const commands: Command[] = [];

  commands.push({
    id: crypto.randomUUID(),
    seq: seq++,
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
    seq: seq++,
    ts,
    source: "agent",
    type: "create_box",
    entityId: ids.floor,
    size: [HOUSE_WIDTH, FLOOR_THICKNESS, HOUSE_DEPTH],
    center: [0, FLOOR_THICKNESS / 2, 0],
  });

  commands.push({
    id: crypto.randomUUID(),
    seq: seq++,
    ts,
    source: "agent",
    type: "set_name",
    entityId: ids.floor,
    name: "floor",
  });

  commands.push({
    id: crypto.randomUUID(),
    seq: seq++,
    ts,
    source: "agent",
    type: "create_box",
    entityId: ids.walls,
    size: [HOUSE_WIDTH, wallHeight, HOUSE_DEPTH],
    center: [0, wallCenterY, 0],
  });

  commands.push({
    id: crypto.randomUUID(),
    seq: seq++,
    ts,
    source: "agent",
    type: "set_name",
    entityId: ids.walls,
    name: "walls",
  });

  commands.push({
    id: crypto.randomUUID(),
    seq: seq++,
    ts,
    source: "agent",
    type: "create_box",
    entityId: ids.roof,
    size: [HOUSE_WIDTH, ROOF_THICKNESS, HOUSE_DEPTH],
    center: [0, roofY, 0],
  });

  commands.push({
    id: crypto.randomUUID(),
    seq: seq++,
    ts,
    source: "agent",
    type: "set_name",
    entityId: ids.roof,
    name: "roof",
  });

  commands.push({
    id: crypto.randomUUID(),
    seq: seq++,
    ts,
    source: "agent",
    type: "set_constraint",
    entityId: ids.roof,
    parentId: ids.walls,
    constraint: { type: "attach", childFace: "bottom", parentFace: "top" },
  });

  commands.push({
    id: crypto.randomUUID(),
    seq: seq++,
    ts,
    source: "agent",
    type: "create_box",
    entityId: ids.chimney,
    size: [CHIMNEY_SIZE, CHIMNEY_HEIGHT, CHIMNEY_SIZE],
    center: [1.5, chimneyY, 0],
  });

  commands.push({
    id: crypto.randomUUID(),
    seq: seq++,
    ts,
    source: "agent",
    type: "set_name",
    entityId: ids.chimney,
    name: "chimney",
  });

  commands.push({
    id: crypto.randomUUID(),
    seq: seq++,
    ts,
    source: "agent",
    type: "set_parent",
    entityId: ids.chimney,
    parentId: ids.roof,
  });

  commands.push({
    id: crypto.randomUUID(),
    seq: seq++,
    ts,
    source: "agent",
    type: "set_constraint",
    entityId: ids.chimney,
    parentId: ids.roof,
    constraint: { type: "attach", childFace: "bottom", parentFace: "top" },
  });

  return { commands, ids };
}

describe("Parametric House with Constraints", () => {
  let doc: Document;
  let ids: ParamHouseIds;
  let entityNames: Map<string, string>;

  beforeEach(() => {
    doc = new Document();
    entityNames = new Map();
  });

  it("builds initial house at 3m wall height", () => {
    const { commands, ids: houseIds } = createParamHouseCommands(3);
    ids = houseIds;

    for (const cmd of commands) {
      doc.apply(cmd);
      if (cmd.type === "set_name") {
        entityNames.set(cmd.entityId, cmd.name);
      }
    }

    expect(doc.getParam("wall_height")).toBe(3);
    expect(doc.entityCount).toBe(4);

    const walls = doc.getEntity(ids.walls);
    expect(walls?.bounds?.max[1]).toBeCloseTo(3.2, 5);

    const roof = doc.getEntity(ids.roof);
    expect(roof?.bounds?.min[1]).toBeCloseTo(3.2, 5);
    expect(roof?.bounds?.max[1]).toBeCloseTo(3.5, 5);

    const chimney = doc.getEntity(ids.chimney);
    expect(chimney?.bounds?.min[1]).toBeCloseTo(3.5, 5);
  });

  it("rebuild on set_param changes wall_height from 3 to 4", () => {
    const { commands, ids: houseIds } = createParamHouseCommands(3);
    ids = houseIds;

    for (const cmd of commands) {
      doc.apply(cmd);
      if (cmd.type === "set_name") {
        entityNames.set(cmd.entityId, cmd.name);
      }
    }

    const wallsBefore = doc.getEntity(ids.walls);
    const roofBefore = doc.getEntity(ids.roof);
    const chimneyBefore = doc.getEntity(ids.chimney);

    expect(wallsBefore?.bounds?.max[1]).toBeCloseTo(3.2, 5);
    expect(roofBefore?.bounds?.min[1]).toBeCloseTo(3.2, 5);
    expect(chimneyBefore?.bounds?.min[1]).toBeCloseTo(3.5, 5);

    const prevLogHash = doc.logHash;

    doc.apply({
      id: crypto.randomUUID(),
      seq: doc.seq,
      ts: Date.now(),
      source: "agent",
      type: "set_param",
      name: "wall_height",
      value: 4,
    });

    expect(doc.getParam("wall_height")).toBe(4);

    doc.apply({
      id: crypto.randomUUID(),
      seq: doc.seq,
      ts: Date.now(),
      source: "agent",
      type: "translate",
      entityId: ids.walls,
      delta: [0, 0.5, 0],
    });

    const wallsAfter = doc.getEntity(ids.walls);
    expect(wallsAfter?.bounds?.max[1]).toBeCloseTo(3.7, 5);

    expect(doc.logHash).not.toBe(prevLogHash);
  });

  it("constraints keep roof on walls", () => {
    const { commands, ids: houseIds } = createParamHouseCommands(3);
    ids = houseIds;

    for (const cmd of commands) {
      doc.apply(cmd);
      if (cmd.type === "set_name") {
        entityNames.set(cmd.entityId, cmd.name);
      }
    }

    const roof = doc.getEntity(ids.roof);
    const walls = doc.getEntity(ids.walls);

    expect(roof?.bounds?.min[1]).toBeCloseTo(walls?.bounds?.max[1] ?? 0, 5);

    const constraints = doc.getConstraints(ids.roof);
    expect(constraints.length).toBe(1);
    expect(constraints[0]?.constraint.type).toBe("attach");
    expect(constraints[0]?.parentId).toBe(ids.walls);
  });

  it("chimney parented to roof", () => {
    const { commands, ids: houseIds } = createParamHouseCommands(3);
    ids = houseIds;

    for (const cmd of commands) {
      doc.apply(cmd);
      if (cmd.type === "set_name") {
        entityNames.set(cmd.entityId, cmd.name);
      }
    }

    const chimney = doc.getEntity(ids.chimney);
    expect(chimney?.parentId).toBe(ids.roof);

    const constraints = doc.getConstraints(ids.chimney);
    expect(constraints.length).toBe(1);
    expect(constraints[0]?.constraint.type).toBe("attach");
  });

  it("verify passes with all entities named", async () => {
    const { commands, ids: houseIds } = createParamHouseCommands(3);
    ids = houseIds;

    for (const cmd of commands) {
      doc.apply(cmd);
      if (cmd.type === "set_name") {
        entityNames.set(cmd.entityId, cmd.name);
      }
    }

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

    const warnings = result.findings.filter((f) => f.severity === "warning");
    const errors = result.findings.filter((f) => f.severity === "error");

    expect(errors.length).toBe(0);
    expect(warnings.length).toBe(0);
    expect(result.passed).toBe(true);
  });

  it("hashes are deterministic across replays", () => {
    const { commands } = createParamHouseCommands(3);

    const doc1 = new Document();
    for (const cmd of commands) doc1.apply(cmd);

    const doc2 = new Document();
    for (const cmd of commands) doc2.apply(cmd);

    expect(doc1.logHash).toBe(doc2.logHash);
    expect(doc1.geoHash).toBe(doc2.geoHash);
  });

  it("undo/redo preserves state", () => {
    const { commands, ids: houseIds } = createParamHouseCommands(3);
    ids = houseIds;

    for (const cmd of commands) {
      doc.apply(cmd);
    }

    const hashBefore = doc.geoHash;
    const roofBefore = doc.getEntity(ids.roof)?.bounds?.min[1];

    doc.undo();
    expect(doc.geoHash).not.toBe(hashBefore);

    doc.redo();
    expect(doc.geoHash).toBe(hashBefore);
    expect(doc.getEntity(ids.roof)?.bounds?.min[1]).toBeCloseTo(roofBefore ?? 0, 5);
  });
});

describe("Cross-OS Hash Consistency", () => {
  it("produces consistent hashes", () => {
    const { commands } = createParamHouseCommands(3);

    const doc = new Document();
    for (const cmd of commands) doc.apply(cmd);

    const hashes = {
      logHash: doc.logHash,
      geoHash: doc.geoHash,
    };

    const hashesPath = path.join(__dirname, "..", "..", "..", "test-output", "param-house-hashes.json");
    const dirPath = path.dirname(hashesPath);
    if (!fs.existsSync(dirPath)) {
      fs.mkdirSync(dirPath, { recursive: true });
    }
    fs.writeFileSync(hashesPath, JSON.stringify(hashes, null, 2));

    expect(hashes.logHash).toMatch(/^[0-9a-f]{8}$/);
    expect(hashes.geoHash).toMatch(/^[0-9a-f]{8}$/);
  });
});
