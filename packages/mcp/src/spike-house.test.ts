/**
 * Seeded-Flaw House Test
 *
 * Builds an 8x3x6 m house with 5 intentional flaws:
 * 1. window_3 off the wall
 * 2. roof floating
 * 3. door cut tool 5 m away (boolean_noop)
 * 4. window_2 at 8 m height
 * 5. chimney sunk into the roof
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
  walls: string;
  roof: string;
  window1: string;
  window2: string;
  window3: string;
  doorHole: string;
  chimney: string;
}

function createHouseCommands(withFlaws: boolean): {
  commands: Command[];
  ids: HouseIds;
  booleanContexts: BooleanContext[];
} {
  const ids: HouseIds = {
    floor: "10000000-0000-0000-0000-000000000001",
    walls: "10000000-0000-0000-0000-000000000002",
    roof: "10000000-0000-0000-0000-000000000003",
    window1: "10000000-0000-0000-0000-000000000004",
    window2: "10000000-0000-0000-0000-000000000005",
    window3: "10000000-0000-0000-0000-000000000006",
    doorHole: "10000000-0000-0000-0000-000000000007",
    chimney: "10000000-0000-0000-0000-000000000008",
  };

  let seq = 0;
  const ts = 1000000000000;
  const commands: Command[] = [];
  const booleanContexts: BooleanContext[] = [];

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

  commands.push({
    id: "00000000-0000-0000-0000-000000000002",
    seq: seq++,
    ts,
    source: "agent",
    type: "create_box",
    entityId: ids.walls,
    size: [HOUSE_WIDTH, HOUSE_HEIGHT, HOUSE_DEPTH],
    center: [0, HOUSE_HEIGHT / 2 + 0.2, 0],
  });

  const roofY = withFlaws ? HOUSE_HEIGHT + 2 : HOUSE_HEIGHT + 0.2;
  commands.push({
    id: "00000000-0000-0000-0000-000000000003",
    seq: seq++,
    ts,
    source: "agent",
    type: "create_box",
    entityId: ids.roof,
    size: [HOUSE_WIDTH + 1, 0.3, HOUSE_DEPTH + 1],
    center: [0, roofY + 0.15, 0],
  });

  commands.push({
    id: "00000000-0000-0000-0000-000000000004",
    seq: seq++,
    ts,
    source: "agent",
    type: "create_box",
    entityId: ids.window1,
    size: [WINDOW_WIDTH, WINDOW_HEIGHT, WALL_THICKNESS * 2],
    center: [-HOUSE_WIDTH / 2 + 1.5, 1.5, HOUSE_DEPTH / 2],
  });

  const window2Y = withFlaws ? 8 : 1.5;
  commands.push({
    id: "00000000-0000-0000-0000-000000000005",
    seq: seq++,
    ts,
    source: "agent",
    type: "create_box",
    entityId: ids.window2,
    size: [WINDOW_WIDTH, WINDOW_HEIGHT, WALL_THICKNESS * 2],
    center: [HOUSE_WIDTH / 2 - 1.5, window2Y, HOUSE_DEPTH / 2],
  });

  const window3X = withFlaws ? HOUSE_WIDTH / 2 + 2 : HOUSE_WIDTH / 2 - 3;
  commands.push({
    id: "00000000-0000-0000-0000-000000000006",
    seq: seq++,
    ts,
    source: "agent",
    type: "create_box",
    entityId: ids.window3,
    size: [WINDOW_WIDTH, WINDOW_HEIGHT, WALL_THICKNESS * 2],
    center: [window3X, 1.5, HOUSE_DEPTH / 2],
  });

  const doorToolX = withFlaws ? -5 : 0;
  commands.push({
    id: "00000000-0000-0000-0000-000000000007",
    seq: seq++,
    ts,
    source: "agent",
    type: "create_box",
    entityId: ids.doorHole,
    size: [DOOR_WIDTH, DOOR_HEIGHT, WALL_THICKNESS * 2],
    center: [doorToolX, DOOR_HEIGHT / 2 + 0.2, -HOUSE_DEPTH / 2],
  });

  booleanContexts.push({
    targetId: ids.walls,
    toolIds: [ids.doorHole],
    resultId: ids.walls,
    operation: "subtract",
  });

  const chimneyY = withFlaws
    ? HOUSE_HEIGHT + 0.2 - 0.5
    : HOUSE_HEIGHT + 0.2 + 0.5;
  commands.push({
    id: "00000000-0000-0000-0000-000000000008",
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

  it("builds house with 5 flaws and detects all of them", () => {
    const { commands, ids, booleanContexts } = createHouseCommands(true);

    for (const cmd of commands) {
      doc.apply(cmd);
    }

    expect(doc.entityCount).toBe(8);

    const entities = doc.getAllEntities();
    const namesContext: NamesContext = {
      entityNames: new Map([
        [ids.floor, "floor"],
        [ids.walls, "walls"],
        [ids.roof, "roof"],
        [ids.window1, "window_1"],
        [ids.window2, "window_2"],
        [ids.window3, "window_3"],
        [ids.doorHole, "door_hole"],
        [ids.chimney, "chimney"],
      ]),
    };

    const config: CheckConfig = {
      groundY: 0,
      contactTolerance: 0.01,
      checks: [
        "floating",
        "ground",
        "boolean_noop",
        "interpenetration",
        "scale",
      ],
    };

    const result = verifyEntities(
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
      window3OffWall: false,
      roofFloating: false,
      doorBooleanNoop: false,
      window2TooHigh: false,
      chimneySunk: false,
    };

    for (const finding of result.findings) {
      if (finding.entityId === ids.window3) {
        if (finding.check === "floating") {
          flawsDetected.window3OffWall = true;
        }
      }
      if (finding.entityId === ids.roof && finding.check === "floating") {
        flawsDetected.roofFloating = true;
      }
      if (
        finding.entityId === ids.doorHole &&
        finding.check === "boolean_noop"
      ) {
        flawsDetected.doorBooleanNoop = true;
      }
      if (finding.entityId === ids.window2 && finding.check === "floating") {
        flawsDetected.window2TooHigh = true;
      }
      if (
        finding.entityId === ids.chimney &&
        finding.check === "interpenetration"
      ) {
        flawsDetected.chimneySunk = true;
      }
    }

    console.log("\n=== Flaw Detection Summary ===");
    console.log(
      `window_3 off wall:     ${flawsDetected.window3OffWall ? "✅ DETECTED" : "❌ MISSED"}`
    );
    console.log(
      `roof floating:         ${flawsDetected.roofFloating ? "✅ DETECTED" : "❌ MISSED"}`
    );
    console.log(
      `door boolean_noop:     ${flawsDetected.doorBooleanNoop ? "✅ DETECTED" : "❌ MISSED"}`
    );
    console.log(
      `window_2 at 8m height: ${flawsDetected.window2TooHigh ? "✅ DETECTED" : "❌ MISSED"}`
    );
    console.log(
      `chimney sunk:          ${flawsDetected.chimneySunk ? "✅ DETECTED" : "❌ MISSED"}`
    );

    expect(flawsDetected.window3OffWall).toBe(true);
    expect(flawsDetected.roofFloating).toBe(true);
    expect(flawsDetected.doorBooleanNoop).toBe(true);
    expect(flawsDetected.window2TooHigh).toBe(true);
    expect(flawsDetected.chimneySunk).toBe(true);

    expect(result.passed).toBe(false);
  });

  it("fix commands resolve all flaws", () => {
    const { commands: flawedCommands, ids, booleanContexts } =
      createHouseCommands(true);

    for (const cmd of flawedCommands) {
      doc.apply(cmd);
    }

    const entities = doc.getAllEntities();
    const namesContext: NamesContext = {
      entityNames: new Map([
        [ids.floor, "floor"],
        [ids.walls, "walls"],
        [ids.roof, "roof"],
        [ids.window1, "window_1"],
        [ids.window2, "window_2"],
        [ids.window3, "window_3"],
        [ids.doorHole, "door_hole"],
        [ids.chimney, "chimney"],
      ]),
    };

    const config: CheckConfig = {
      groundY: 0,
      contactTolerance: 0.01,
      checks: [
        "floating",
        "ground",
        "boolean_noop",
        "interpenetration",
        "scale",
      ],
    };

    const result = verifyEntities(
      entities,
      config,
      booleanContexts,
      namesContext
    );

    const flawIds = new Set([
      ids.window3,
      ids.roof,
      ids.doorHole,
      ids.window2,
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
        entityId: ids.window3,
        delta: [-(HOUSE_WIDTH / 2 + 2) + (HOUSE_WIDTH / 2 - 3), 0, 0],
      },
      {
        id: "f0000000-0000-0000-0000-000000000002",
        seq: doc.seq + autoFixCommands.length + 1,
        ts: Date.now(),
        source: "agent",
        type: "translate",
        entityId: ids.window2,
        delta: [0, 1.5 - 8, 0],
      },
      {
        id: "f0000000-0000-0000-0000-000000000003",
        seq: doc.seq + autoFixCommands.length + 2,
        ts: Date.now(),
        source: "agent",
        type: "translate",
        entityId: ids.chimney,
        delta: [0, 1, 0],
      },
      {
        id: "f0000000-0000-0000-0000-000000000004",
        seq: doc.seq + autoFixCommands.length + 3,
        ts: Date.now(),
        source: "agent",
        type: "translate",
        entityId: ids.roof,
        delta: [0, -(HOUSE_HEIGHT + 2 - HOUSE_HEIGHT - 0.2), 0],
      },
      {
        id: "f0000000-0000-0000-0000-000000000005",
        seq: doc.seq + autoFixCommands.length + 4,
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
    const fixedResult = verifyEntities(
      fixedEntities,
      config,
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
});
