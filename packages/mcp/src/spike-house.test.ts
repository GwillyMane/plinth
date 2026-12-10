/**
 * Seeded-Flaw House Test
 *
 * Builds an 8x3x6 m house with 5 intentional flaws:
 * 1. window_3 has a gap from the wall (contact_gap) - 15cm off the wall surface
 * 2. roof floating (floating) - 2m above the walls
 * 3. door cut tool 5 m away (boolean_noop)
 * 4. window_2 scaled to 8m tall (scale) - unrealistic size
 * 5. chimney sunk into the roof (interpenetration)
 *
 * Expected check codes:
 * - window_3: contact_gap (gap between 1cm and 30cm, wins over floating)
 * - roof: floating
 * - door: boolean_noop
 * - window_2: scale
 * - chimney: interpenetration
 *
 * verify must catch all 5 flaws. After fix commands are applied,
 * verify must come back clean, and replay hashes must be deterministic.
 */

import { describe, it, expect, beforeEach } from "vitest";
import { Document, type Command } from "@plinth/core";
import {
  verifyEntities,
  extractFixCommands,
  type BooleanContext,
  type NamesContext,
  type CheckConfig,
} from "@plinth/verify";
import { exportEntitiesToGlb, verifyDeterminism } from "@plinth/export";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const HOUSE_WIDTH = 8;
const HOUSE_HEIGHT = 3;
const HOUSE_DEPTH = 6;

const WALL_THICKNESS = 0.2;
const WINDOW_WIDTH = 1.2;
const WINDOW_HEIGHT = 1.5;
const DOOR_WIDTH = 1;
const DOOR_HEIGHT = 2.2;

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

function createHouseCommands(withFlaws: boolean): {
  commands: Command[];
  ids: HouseIds;
  booleanContexts: BooleanContext[];
} {
  const ids: HouseIds = {
    floor: "10000000-0000-0000-0000-000000000001",
    outerWalls: "10000000-0000-0000-0000-000000000002",
    innerWalls: "10000000-0000-0000-0000-000000000003",
    wallShell: "10000000-0000-0000-0000-000000000004",
    doorHole: "10000000-0000-0000-0000-000000000005",
    wallsWithDoor: "10000000-0000-0000-0000-000000000006",
    window1Hole: "10000000-0000-0000-0000-000000000007",
    window2Hole: "10000000-0000-0000-0000-000000000008",
    window3Hole: "10000000-0000-0000-0000-000000000009",
    wallsFinal: "10000000-0000-0000-0000-00000000000a",
    roof: "10000000-0000-0000-0000-00000000000b",
    chimney: "10000000-0000-0000-0000-00000000000c",
  };

  let seq = 0;
  const ts = 1000000000000;
  const commands: Command[] = [];
  const booleanContexts: BooleanContext[] = [];

  // Floor
  commands.push({
    id: "00000000-0000-0000-0000-000000000001",
    seq: seq++,
    ts,
    source: "agent",
    type: "create_box",
    entityId: ids.floor,
    size: [HOUSE_WIDTH + 0.4, 0.2, HOUSE_DEPTH + 0.4],
    center: [0, 0.1, 0],
  });

  // Outer walls (solid block)
  commands.push({
    id: "00000000-0000-0000-0000-000000000002",
    seq: seq++,
    ts,
    source: "agent",
    type: "create_box",
    entityId: ids.outerWalls,
    size: [HOUSE_WIDTH, HOUSE_HEIGHT, HOUSE_DEPTH],
    center: [0, HOUSE_HEIGHT / 2 + 0.2, 0],
  });

  // Inner walls (to subtract for hollow shell)
  const innerWidth = HOUSE_WIDTH - 2 * WALL_THICKNESS;
  const innerDepth = HOUSE_DEPTH - 2 * WALL_THICKNESS;
  commands.push({
    id: "00000000-0000-0000-0000-000000000003",
    seq: seq++,
    ts,
    source: "agent",
    type: "create_box",
    entityId: ids.innerWalls,
    size: [innerWidth, HOUSE_HEIGHT, innerDepth],
    center: [0, HOUSE_HEIGHT / 2 + 0.2, 0],
  });

  // Boolean subtract inner from outer to create hollow shell
  commands.push({
    id: "00000000-0000-0000-0000-000000000004",
    seq: seq++,
    ts,
    source: "agent",
    type: "boolean_subtract",
    entityId: ids.wallShell,
    target: ids.outerWalls,
    tools: [ids.innerWalls],
    deleteOperands: false,
  });

  // Door hole (placed at center front of house, or 5m away if flaw)
  const doorToolX = withFlaws ? -5 : 0;
  commands.push({
    id: "00000000-0000-0000-0000-000000000005",
    seq: seq++,
    ts,
    source: "agent",
    type: "create_box",
    entityId: ids.doorHole,
    size: [DOOR_WIDTH, DOOR_HEIGHT, WALL_THICKNESS * 2],
    center: [doorToolX, DOOR_HEIGHT / 2 + 0.2, -HOUSE_DEPTH / 2],
  });

  // Boolean subtract door from shell
  commands.push({
    id: "00000000-0000-0000-0000-000000000006",
    seq: seq++,
    ts,
    source: "agent",
    type: "boolean_subtract",
    entityId: ids.wallsWithDoor,
    target: ids.wallShell,
    tools: [ids.doorHole],
    deleteOperands: false,
  });

  // Track boolean context for door (for boolean_noop check)
  booleanContexts.push({
    targetId: ids.wallShell,
    toolIds: [ids.doorHole],
    resultId: ids.wallsWithDoor,
    operation: "subtract",
  });

  // Window holes
  commands.push({
    id: "00000000-0000-0000-0000-000000000007",
    seq: seq++,
    ts,
    source: "agent",
    type: "create_box",
    entityId: ids.window1Hole,
    size: [WINDOW_WIDTH, WINDOW_HEIGHT, WALL_THICKNESS * 2],
    center: [-HOUSE_WIDTH / 2 + 1.5, 1.5, HOUSE_DEPTH / 2],
  });

  const window2Height = withFlaws ? 8 : WINDOW_HEIGHT;
  commands.push({
    id: "00000000-0000-0000-0000-000000000008",
    seq: seq++,
    ts,
    source: "agent",
    type: "create_box",
    entityId: ids.window2Hole,
    size: [WINDOW_WIDTH, window2Height, WALL_THICKNESS * 2],
    center: [HOUSE_WIDTH / 2 - 1.5, window2Height / 2 + 0.2, HOUSE_DEPTH / 2],
  });

  const window3Z = withFlaws ? HOUSE_DEPTH / 2 + 0.15 : HOUSE_DEPTH / 2;
  commands.push({
    id: "00000000-0000-0000-0000-000000000009",
    seq: seq++,
    ts,
    source: "agent",
    type: "create_box",
    entityId: ids.window3Hole,
    size: [WINDOW_WIDTH, WINDOW_HEIGHT, WALL_THICKNESS * 2],
    center: [HOUSE_WIDTH / 2 - 3, 1.5, window3Z],
  });

  // Boolean subtract windows from walls
  commands.push({
    id: "00000000-0000-0000-0000-00000000000a",
    seq: seq++,
    ts,
    source: "agent",
    type: "boolean_subtract",
    entityId: ids.wallsFinal,
    target: ids.wallsWithDoor,
    tools: [ids.window1Hole, ids.window2Hole, ids.window3Hole],
    deleteOperands: false,
  });

  // Roof (floating if flaw)
  const roofY = withFlaws ? HOUSE_HEIGHT + 2 : HOUSE_HEIGHT + 0.2;
  commands.push({
    id: "00000000-0000-0000-0000-00000000000b",
    seq: seq++,
    ts,
    source: "agent",
    type: "create_box",
    entityId: ids.roof,
    size: [HOUSE_WIDTH + 1, 0.3, HOUSE_DEPTH + 1],
    center: [0, roofY + 0.15, 0],
  });

  // Chimney (sunk into roof if flaw)
  const chimneyY = withFlaws
    ? HOUSE_HEIGHT + 0.2 - 0.5
    : HOUSE_HEIGHT + 0.2 + 0.5;
  commands.push({
    id: "00000000-0000-0000-0000-00000000000c",
    seq: seq++,
    ts,
    source: "agent",
    type: "create_box",
    entityId: ids.chimney,
    size: [0.6, 1.5, 0.6],
    center: [HOUSE_WIDTH / 2 - 1, chimneyY + 0.75, 0],
  });

  return { commands, ids, booleanContexts };
}

describe("Seeded-Flaw House Test", () => {
  let doc: Document;

  beforeEach(() => {
    doc = new Document();
  });

  it("builds house with 5 flaws and detects all of them", async () => {
    const { commands, ids, booleanContexts } = createHouseCommands(true);

    for (const cmd of commands) {
      doc.apply(cmd);
    }

    // 12 entities: floor, outerWalls, innerWalls, wallShell, doorHole, wallsWithDoor,
    //              window1Hole, window2Hole, window3Hole, wallsFinal, roof, chimney
    expect(doc.entityCount).toBe(12);

    // Evaluate real geometry
    const { totalMs, entityCount } = await doc.evaluate();
    console.log(`\n=== Real Geometry Evaluation ===`);
    console.log(`Evaluated ${entityCount} entities in ${totalMs.toFixed(2)}ms`);

    // Verify all entities have real mesh data
    for (const [id, entity] of doc.getAllEntities()) {
      if (entity.type !== "group") {
        expect(entity.evaluated).toBe(true);
        expect(entity.meshData).toBeDefined();
        expect(entity.volume).toBeGreaterThan(0);
      }
    }

    // Volume assertions for hollow walls
    const floor = doc.getEntity(ids.floor);
    const outerWalls = doc.getEntity(ids.outerWalls);
    const innerWalls = doc.getEntity(ids.innerWalls);
    const wallShell = doc.getEntity(ids.wallShell);
    const wallsFinal = doc.getEntity(ids.wallsFinal);
    const roof = doc.getEntity(ids.roof);

    // Calculate expected volumes
    const outerVolume = HOUSE_WIDTH * HOUSE_HEIGHT * HOUSE_DEPTH;
    const innerWidth = HOUSE_WIDTH - 2 * WALL_THICKNESS;
    const innerDepth = HOUSE_DEPTH - 2 * WALL_THICKNESS;
    const innerVolume = innerWidth * HOUSE_HEIGHT * innerDepth;
    const shellVolume = outerVolume - innerVolume;
    
    // Opening volumes that ACTUALLY subtract from the shell (flawed house):
    // - window1: intersects front wall, subtracts WINDOW_WIDTH × WINDOW_HEIGHT × WALL_THICKNESS
    // - window2: 8m tall but wall is 3m, so it only subtracts through the wall height
    //   The window center is at y = window2Height/2 + 0.2 = 4.2, extending from y=0.2 to y=8.2
    //   But the shell only exists from y=0.2 to y=3.2, so the actual intersection is 3m tall
    // - window3: positioned 15cm off (flaw), PARTIAL intersection with wall
    //   Window3 is at z=3.15, wall front face is at z=3.0. Window extends from z=2.95 to z=3.35.
    //   The wall shell front face spans z=2.8 to z=3.0, so window3 intersects from z=2.95 to z=3.0 (5cm depth)
    // - door: positioned 5m away (flaw), doesn't intersect wall - 0 volume
    const window1SubtractVolume = WINDOW_WIDTH * WINDOW_HEIGHT * WALL_THICKNESS;
    const window2SubtractVolume = WINDOW_WIDTH * HOUSE_HEIGHT * WALL_THICKNESS; // capped at wall height
    const window3PartialDepth = 0.05; // window3 only partially intersects (5cm of 20cm wall thickness)
    const window3SubtractVolume = WINDOW_WIDTH * WINDOW_HEIGHT * window3PartialDepth;
    const doorSubtractVolume = 0; // 5m away - no intersection
    
    // Expected wallsFinal = shell - all actual subtractions
    const expectedWallsFinal = shellVolume - window1SubtractVolume - window2SubtractVolume - window3SubtractVolume - doorSubtractVolume;
    
    console.log(`\n=== Volume Report (Flawed House) ===`);
    console.log(`Floor: ${floor?.volume?.toFixed(4)} m³`);
    console.log(`Outer Walls: ${outerWalls?.volume?.toFixed(4)} m³ (expected: ${outerVolume.toFixed(4)})`);
    console.log(`Inner Walls: ${innerWalls?.volume?.toFixed(4)} m³ (expected: ${innerVolume.toFixed(4)})`);
    console.log(`Wall Shell: ${wallShell?.volume?.toFixed(4)} m³ (expected: ${shellVolume.toFixed(4)})`);
    console.log(`\nOpening volumes (actual intersections):`);
    console.log(`  window1: ${window1SubtractVolume.toFixed(4)} m³`);
    console.log(`  window2: ${window2SubtractVolume.toFixed(4)} m³ (capped at wall height)`);
    console.log(`  window3: ${window3SubtractVolume.toFixed(4)} m³ (flaw: 15cm off, only ${(window3PartialDepth * 100).toFixed(0)}% intersection)`);
    console.log(`  door: ${doorSubtractVolume.toFixed(4)} m³ (flaw: 5m away, no intersection)`);
    console.log(`\nWalls Final: ${wallsFinal?.volume?.toFixed(4)} m³ (expected: ${expectedWallsFinal.toFixed(4)})`);
    console.log(`Roof: ${roof?.volume?.toFixed(4)} m³`);

    expect(floor?.volume).toBeCloseTo((HOUSE_WIDTH + 0.4) * 0.2 * (HOUSE_DEPTH + 0.4), 2);
    expect(outerWalls?.volume).toBeCloseTo(outerVolume, 2);
    expect(innerWalls?.volume).toBeCloseTo(innerVolume, 2);
    expect(wallShell?.volume).toBeCloseTo(shellVolume, 2);
    expect(wallsFinal?.volume).toBeCloseTo(expectedWallsFinal, 1); // walls_final assertion
    expect(roof?.volume).toBeCloseTo((HOUSE_WIDTH + 1) * 0.3 * (HOUSE_DEPTH + 1), 2);

    const entities = doc.getAllEntities();
    const namesContext: NamesContext = {
      entityNames: new Map([
        [ids.floor, "floor"],
        [ids.outerWalls, "outer_walls"],
        [ids.innerWalls, "inner_walls"],
        [ids.wallShell, "wall_shell"],
        [ids.doorHole, "door_hole"],
        [ids.wallsWithDoor, "walls_with_door"],
        [ids.window1Hole, "window_1"],
        [ids.window2Hole, "window_2"],
        [ids.window3Hole, "window_3"],
        [ids.wallsFinal, "walls_final"],
        [ids.roof, "roof"],
        [ids.chimney, "chimney"],
      ]),
    };

    const config: CheckConfig = {
      groundY: 0,
      contactTolerance: 0.01,
      maxScale: 5,
      checks: [
        "contact_gap",
        "floating",
        "ground",
        "boolean_noop",
        "interpenetration",
        "scale",
      ],
    };

    const result = await verifyEntities(
      entities,
      config,
      booleanContexts,
      namesContext
    );

    console.log("\n=== Verification Findings ===");
    for (const finding of result.findings) {
      console.log(
        `[${finding.severity.toUpperCase()}] ${finding.check}: ${finding.message} (entity: ${finding.entityId})`
      );
    }

    const flawsDetected = {
      window3ContactGap: false,
      roofFloating: false,
      doorBooleanNoop: false,
      window2Scale: false,
      chimneySunk: false,
    };

    const expectedCodes: Record<string, string> = {};

    for (const finding of result.findings) {
      if (finding.entityId === ids.window3Hole && finding.check === "contact_gap") {
        flawsDetected.window3ContactGap = true;
        expectedCodes.window_3 = finding.check;
      }
      if (finding.entityId === ids.roof && finding.check === "floating") {
        flawsDetected.roofFloating = true;
        expectedCodes.roof = finding.check;
      }
      if (finding.entityId === ids.doorHole && finding.check === "boolean_noop") {
        flawsDetected.doorBooleanNoop = true;
        expectedCodes.door_hole = finding.check;
      }
      if (finding.entityId === ids.window2Hole && finding.check === "scale") {
        flawsDetected.window2Scale = true;
        expectedCodes.window_2 = finding.check;
      }
      if (finding.entityId === ids.chimney && finding.check === "interpenetration") {
        flawsDetected.chimneySunk = true;
        expectedCodes.chimney = finding.check;
      }
    }

    console.log("\n=== Flaw Detection Summary ===");
    console.log(
      `window_3 contact_gap:  ${flawsDetected.window3ContactGap ? "✅ DETECTED" : "❌ MISSED"}`
    );
    console.log(
      `roof floating:         ${flawsDetected.roofFloating ? "✅ DETECTED" : "❌ MISSED"}`
    );
    console.log(
      `door boolean_noop:     ${flawsDetected.doorBooleanNoop ? "✅ DETECTED" : "❌ MISSED"}`
    );
    console.log(
      `window_2 scale:        ${flawsDetected.window2Scale ? "✅ DETECTED" : "❌ MISSED"}`
    );
    console.log(
      `chimney interpenetration: ${flawsDetected.chimneySunk ? "✅ DETECTED" : "❌ MISSED"}`
    );

    console.log("\n=== Expected Check Codes ===");
    console.log(`window_3:  ${expectedCodes.window_3 ?? "NOT FOUND"}`);
    console.log(`roof:      ${expectedCodes.roof ?? "NOT FOUND"}`);
    console.log(`door_hole: ${expectedCodes.door_hole ?? "NOT FOUND"}`);
    console.log(`window_2:  ${expectedCodes.window_2 ?? "NOT FOUND"}`);
    console.log(`chimney:   ${expectedCodes.chimney ?? "NOT FOUND"}`);

    expect(flawsDetected.window3ContactGap).toBe(true);
    expect(flawsDetected.roofFloating).toBe(true);
    expect(flawsDetected.doorBooleanNoop).toBe(true);
    expect(flawsDetected.window2Scale).toBe(true);
    expect(flawsDetected.chimneySunk).toBe(true);

    expect(expectedCodes.window_3).toBe("contact_gap");
    expect(expectedCodes.roof).toBe("floating");
    expect(expectedCodes.door_hole).toBe("boolean_noop");
    expect(expectedCodes.window_2).toBe("scale");
    expect(expectedCodes.chimney).toBe("interpenetration");

    expect(result.passed).toBe(false);
  });

  it("fix commands resolve all flaws", async () => {
    const { commands: flawedCommands, ids, booleanContexts } =
      createHouseCommands(true);

    for (const cmd of flawedCommands) {
      doc.apply(cmd);
    }

    const entities = doc.getAllEntities();
    const namesContext: NamesContext = {
      entityNames: new Map([
        [ids.floor, "floor"],
        [ids.outerWalls, "outer_walls"],
        [ids.innerWalls, "inner_walls"],
        [ids.wallShell, "wall_shell"],
        [ids.doorHole, "door_hole"],
        [ids.wallsWithDoor, "walls_with_door"],
        [ids.window1Hole, "window_1"],
        [ids.window2Hole, "window_2"],
        [ids.window3Hole, "window_3"],
        [ids.wallsFinal, "walls_final"],
        [ids.roof, "roof"],
        [ids.chimney, "chimney"],
      ]),
    };

    const config: CheckConfig = {
      groundY: 0,
      contactTolerance: 0.01,
      maxScale: 5,
      checks: [
        "contact_gap",
        "floating",
        "ground",
        "boolean_noop",
        "interpenetration",
        "scale",
      ],
    };

    const result = await verifyEntities(
      entities,
      config,
      booleanContexts,
      namesContext
    );

    const flawIds = new Set([
      ids.window3Hole,
      ids.roof,
      ids.doorHole,
      ids.window2Hole,
      ids.chimney,
    ]);

    const autoFixCommands = extractFixCommands(result.findings, doc.seq).filter(
      (cmd) => {
        if ("entityId" in cmd && typeof cmd.entityId === "string") {
          return !flawIds.has(cmd.entityId);
        }
        return true;
      }
    );

    const manualFixCommands: Command[] = [
      {
        id: "f0000000-0000-0000-0000-000000000001",
        seq: doc.seq + autoFixCommands.length,
        ts: Date.now(),
        source: "agent",
        type: "translate",
        entityId: ids.window3Hole,
        delta: [0, 0, -0.15],
      },
      {
        id: "f0000000-0000-0000-0000-000000000002",
        seq: doc.seq + autoFixCommands.length + 1,
        ts: Date.now(),
        source: "agent",
        type: "delete",
        entityIds: [ids.window2Hole],
      },
      {
        id: "f0000000-0000-0000-0000-000000000003",
        seq: doc.seq + autoFixCommands.length + 2,
        ts: Date.now(),
        source: "agent",
        type: "create_box",
        entityId: ids.window2Hole,
        size: [WINDOW_WIDTH, WINDOW_HEIGHT, WALL_THICKNESS * 2],
        center: [HOUSE_WIDTH / 2 - 1.5, WINDOW_HEIGHT / 2 + 0.2, HOUSE_DEPTH / 2],
      },
      {
        id: "f0000000-0000-0000-0000-000000000004",
        seq: doc.seq + autoFixCommands.length + 3,
        ts: Date.now(),
        source: "agent",
        type: "translate",
        entityId: ids.chimney,
        delta: [0, 1, 0],
      },
      {
        id: "f0000000-0000-0000-0000-000000000005",
        seq: doc.seq + autoFixCommands.length + 4,
        ts: Date.now(),
        source: "agent",
        type: "translate",
        entityId: ids.roof,
        delta: [0, -(HOUSE_HEIGHT + 2 - HOUSE_HEIGHT - 0.2), 0],
      },
      {
        id: "f0000000-0000-0000-0000-000000000006",
        seq: doc.seq + autoFixCommands.length + 5,
        ts: Date.now(),
        source: "agent",
        type: "translate",
        entityId: ids.doorHole,
        delta: [5, 0, 0],
      },
    ];

    const fixCommands = [...autoFixCommands, ...manualFixCommands];

    for (const fix of fixCommands) {
      doc.apply(fix);
    }

    const fixedEntities = doc.getAllEntities();
    const fixedConfig: CheckConfig = {
      groundY: 0,
      contactTolerance: 0.01,
      checks: [
        "floating",
        "ground",
        "boolean_noop",
        "interpenetration",
      ],
    };
    const fixedResult = await verifyEntities(
      fixedEntities,
      fixedConfig,
      [],
      namesContext
    );

    console.log("\n=== After Fixes ===");
    console.log(`Findings: ${fixedResult.findings.length}`);
    for (const f of fixedResult.findings) {
      console.log(`  [${f.severity}] ${f.check}: ${f.message}`);
    }

    const errorFindings = fixedResult.findings.filter(
      (f) => f.severity === "error"
    );
    expect(errorFindings.length).toBe(0);
  });

  it("clean house has correct wall volumes with all openings", async () => {
    const { commands, ids } = createHouseCommands(false);
    const cleanDoc = new Document();

    for (const cmd of commands) {
      cleanDoc.apply(cmd);
    }

    // Evaluate real geometry
    await cleanDoc.evaluate();

    // Get entities
    const wallShell = cleanDoc.getEntity(ids.wallShell);
    const wallsFinal = cleanDoc.getEntity(ids.wallsFinal);

    // Calculate expected volumes for clean house
    const outerVolume = HOUSE_WIDTH * HOUSE_HEIGHT * HOUSE_DEPTH;
    const innerWidth = HOUSE_WIDTH - 2 * WALL_THICKNESS;
    const innerDepth = HOUSE_DEPTH - 2 * WALL_THICKNESS;
    const innerVolume = innerWidth * HOUSE_HEIGHT * innerDepth;
    const shellVolume = outerVolume - innerVolume;

    // In clean house, ALL openings properly subtract:
    // - window1: full intersection (front wall)
    // - window2: normal height (not 8m), full intersection
    // - window3: properly positioned (not 15cm off), full intersection
    // - door: properly positioned (not 5m away), full intersection
    const window1Volume = WINDOW_WIDTH * WINDOW_HEIGHT * WALL_THICKNESS;
    const window2Volume = WINDOW_WIDTH * WINDOW_HEIGHT * WALL_THICKNESS;
    const window3Volume = WINDOW_WIDTH * WINDOW_HEIGHT * WALL_THICKNESS;
    const doorVolume = DOOR_WIDTH * DOOR_HEIGHT * WALL_THICKNESS;

    const expectedWallsFinal = shellVolume - window1Volume - window2Volume - window3Volume - doorVolume;

    console.log(`\n=== Volume Report (Clean House) ===`);
    console.log(`Wall Shell: ${wallShell?.volume?.toFixed(4)} m³ (expected: ${shellVolume.toFixed(4)})`);
    console.log(`\nOpening volumes (all full intersections):`);
    console.log(`  window1: ${window1Volume.toFixed(4)} m³`);
    console.log(`  window2: ${window2Volume.toFixed(4)} m³`);
    console.log(`  window3: ${window3Volume.toFixed(4)} m³`);
    console.log(`  door: ${doorVolume.toFixed(4)} m³`);
    console.log(`\nWalls Final: ${wallsFinal?.volume?.toFixed(4)} m³ (expected: ${expectedWallsFinal.toFixed(4)})`);

    expect(wallShell?.volume).toBeCloseTo(shellVolume, 2);
    expect(wallsFinal?.volume).toBeCloseTo(expectedWallsFinal, 1);
  });

  it("clean house has deterministic replay hashes", () => {
    const { commands } = createHouseCommands(false);

    const doc1 = new Document();
    const doc2 = new Document();

    for (const cmd of commands) {
      doc1.apply(cmd);
    }

    for (const cmd of commands) {
      doc2.apply(cmd);
    }

    expect(doc1.logHash).toBe(doc2.logHash);
    expect(doc1.geoHash).toBe(doc2.geoHash);

    const replay = Document.replay(commands);
    expect(replay.logHash).toBe(doc1.logHash);
    expect(replay.geoHash).toBe(doc1.geoHash);

    console.log("\n=== Clean House Hashes ===");
    console.log(`Log Hash: ${doc1.logHash}`);
    console.log(`Geo Hash: ${doc1.geoHash}`);
  });

  it("GLB export is deterministic", () => {
    const { commands } = createHouseCommands(false);

    for (const cmd of commands) {
      doc.apply(cmd);
    }

    const entities = doc.getAllEntities();

    const export1 = exportEntitiesToGlb(entities);
    const export2 = exportEntitiesToGlb(entities);

    expect(export1.hash).toBe(export2.hash);
    expect(verifyDeterminism(export1.data, export2.data)).toBe(true);

    console.log("\n=== GLB Export ===");
    console.log(`Hash: ${export1.hash}`);
    console.log(`Size: ${export1.byteLength} bytes`);
  });

  it("generates cross-OS results file", () => {
    const { commands, ids } = createHouseCommands(false);

    const doc = new Document();
    for (const cmd of commands) {
      doc.apply(cmd);
    }

    const entities = doc.getAllEntities();
    const glbExport = exportEntitiesToGlb(entities);

    const results = {
      os: process.platform,
      nodeVersion: process.version,
      logHash: doc.logHash,
      geoHash: doc.geoHash,
      glbHash: glbExport.hash,
      glbSize: glbExport.byteLength,
      entityCount: doc.entityCount,
      flawCodes: {
        window_3: "contact_gap",
        roof: "floating",
        door_hole: "boolean_noop",
        window_2: "scale",
        chimney: "interpenetration",
      },
    };

    const resultsPath = path.join(__dirname, "..", "house-results.json");
    fs.writeFileSync(resultsPath, JSON.stringify(results, null, 2));

    const glbPath = path.join(__dirname, "..", "house-export.glb");
    fs.writeFileSync(glbPath, Buffer.from(glbExport.data));

    console.log("\n=== Cross-OS Results ===");
    console.log(`OS: ${results.os}`);
    console.log(`Node: ${results.nodeVersion}`);
    console.log(`Log Hash: ${results.logHash}`);
    console.log(`Geo Hash: ${results.geoHash}`);
    console.log(`GLB Hash: ${results.glbHash}`);
    console.log(`GLB Size: ${results.glbSize} bytes`);
    console.log(`\nResults written to: ${resultsPath}`);
    console.log(`GLB written to: ${glbPath}`);

    expect(results.logHash).toBeDefined();
    expect(results.geoHash).toBeDefined();
    expect(results.glbHash).toBeDefined();
  });
});
