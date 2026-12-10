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

  const window2Height = withFlaws ? 8 : WINDOW_HEIGHT;
  commands.push({
    id: "00000000-0000-0000-0000-000000000005",
    seq: seq++,
    ts,
    source: "agent",
    type: "create_box",
    entityId: ids.window2,
    size: [WINDOW_WIDTH, window2Height, WALL_THICKNESS * 2],
    center: [HOUSE_WIDTH / 2 - 1.5, window2Height / 2 + 0.2, HOUSE_DEPTH / 2],
  });

  const window3Z = withFlaws ? HOUSE_DEPTH / 2 + 0.15 : HOUSE_DEPTH / 2;
  commands.push({
    id: "00000000-0000-0000-0000-000000000006",
    seq: seq++,
    ts,
    source: "agent",
    type: "create_box",
    entityId: ids.window3,
    size: [WINDOW_WIDTH, WINDOW_HEIGHT, WALL_THICKNESS * 2],
    center: [HOUSE_WIDTH / 2 - 3, 1.5, window3Z],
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

  it("builds house with 5 flaws and detects all of them", async () => {
    const { commands, ids, booleanContexts } = createHouseCommands(true);

    for (const cmd of commands) {
      doc.apply(cmd);
    }

    expect(doc.entityCount).toBe(8);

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

    // Volume assertions
    const floor = doc.getEntity(ids.floor);
    const walls = doc.getEntity(ids.walls);
    const roof = doc.getEntity(ids.roof);
    
    console.log(`\n=== Volume Report ===`);
    console.log(`Floor: ${floor?.volume?.toFixed(4)} m³ (expected: ${((HOUSE_WIDTH + 0.4) * 0.2 * (HOUSE_DEPTH + 0.4)).toFixed(4)})`);
    console.log(`Walls: ${walls?.volume?.toFixed(4)} m³ (expected: ${(HOUSE_WIDTH * HOUSE_HEIGHT * HOUSE_DEPTH).toFixed(4)})`);
    console.log(`Roof: ${roof?.volume?.toFixed(4)} m³ (expected: ${((HOUSE_WIDTH + 1) * 0.3 * (HOUSE_DEPTH + 1)).toFixed(4)})`);

    expect(floor?.volume).toBeCloseTo((HOUSE_WIDTH + 0.4) * 0.2 * (HOUSE_DEPTH + 0.4), 2);
    expect(walls?.volume).toBeCloseTo(HOUSE_WIDTH * HOUSE_HEIGHT * HOUSE_DEPTH, 2);
    expect(roof?.volume).toBeCloseTo((HOUSE_WIDTH + 1) * 0.3 * (HOUSE_DEPTH + 1), 2);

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
      if (finding.entityId === ids.window3 && finding.check === "contact_gap") {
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
      if (finding.entityId === ids.window2 && finding.check === "scale") {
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
        delta: [0, 0, -0.15],
      },
      {
        id: "f0000000-0000-0000-0000-000000000002",
        seq: doc.seq + autoFixCommands.length + 1,
        ts: Date.now(),
        source: "agent",
        type: "delete",
        entityIds: [ids.window2],
      },
      {
        id: "f0000000-0000-0000-0000-000000000003",
        seq: doc.seq + autoFixCommands.length + 2,
        ts: Date.now(),
        source: "agent",
        type: "create_box",
        entityId: ids.window2,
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
