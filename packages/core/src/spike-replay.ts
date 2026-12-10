/**
 * Cross-OS Replay Hash Spike
 *
 * Runs a deterministic command sequence and outputs replay hashes.
 * Used by CI to verify cross-OS determinism.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { Document, type Command } from "./index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const DETERMINISTIC_COMMANDS: Command[] = [
  {
    id: "00000000-0000-0000-0000-000000000001",
    seq: 0,
    ts: 1000000000000,
    source: "agent",
    type: "create_box",
    entityId: "10000000-0000-0000-0000-000000000001",
    size: [2.0, 1.5, 0.75],
    center: [0, 0, 0],
  },
  {
    id: "00000000-0000-0000-0000-000000000002",
    seq: 1,
    ts: 1000000000001,
    source: "agent",
    type: "create_sphere",
    entityId: "10000000-0000-0000-0000-000000000002",
    radius: 0.5,
    segments: 32,
    center: [3.0, 0, 0],
  },
  {
    id: "00000000-0000-0000-0000-000000000003",
    seq: 2,
    ts: 1000000000002,
    source: "human",
    type: "create_cylinder",
    entityId: "10000000-0000-0000-0000-000000000003",
    radius: 0.25,
    height: 2.0,
    segments: 32,
    center: [-2.0, 0, 0],
  },
  {
    id: "00000000-0000-0000-0000-000000000004",
    seq: 3,
    ts: 1000000000003,
    source: "agent",
    type: "translate",
    entityId: "10000000-0000-0000-0000-000000000001",
    delta: [0.123456, 0.654321, -0.111111],
  },
  {
    id: "00000000-0000-0000-0000-000000000005",
    seq: 4,
    ts: 1000000000004,
    source: "agent",
    type: "rotate",
    entityId: "10000000-0000-0000-0000-000000000002",
    rotation: [0, 0.3826834, 0, 0.9238795],
  },
  {
    id: "00000000-0000-0000-0000-000000000006",
    seq: 5,
    ts: 1000000000005,
    source: "agent",
    type: "scale",
    entityId: "10000000-0000-0000-0000-000000000003",
    factor: [1.5, 2.0, 0.5],
  },
  {
    id: "00000000-0000-0000-0000-000000000007",
    seq: 6,
    ts: 1000000000006,
    source: "human",
    type: "clone",
    sourceId: "10000000-0000-0000-0000-000000000001",
    entityId: "10000000-0000-0000-0000-000000000004",
    offset: [0, 3.0, 0],
  },
  {
    id: "00000000-0000-0000-0000-000000000008",
    seq: 7,
    ts: 1000000000007,
    source: "agent",
    type: "create_torus",
    entityId: "10000000-0000-0000-0000-000000000005",
    majorRadius: 1.0,
    minorRadius: 0.3,
    majorSegments: 32,
    minorSegments: 16,
    center: [0, 5.0, 0],
  },
  {
    id: "00000000-0000-0000-0000-000000000009",
    seq: 8,
    ts: 1000000000008,
    source: "agent",
    type: "set_material",
    entityId: "10000000-0000-0000-0000-000000000001",
    material: {
      color: [1.0, 0.5, 0.25, 1.0],
      metallic: 0.8,
      roughness: 0.2,
    },
  },
  {
    id: "00000000-0000-0000-0000-000000000010",
    seq: 9,
    ts: 1000000000009,
    source: "agent",
    type: "group",
    entityId: "10000000-0000-0000-0000-000000000006",
    children: [
      "10000000-0000-0000-0000-000000000001",
      "10000000-0000-0000-0000-000000000002",
    ],
    name: "Test Group",
  },
];

interface ReplayResults {
  os: string;
  nodeVersion: string;
  commandCount: number;
  entityCount: number;
  logHash: string;
  geoHash: string;
  undoRedoMatch: boolean;
  multipleReplayMatch: boolean;
  positionSample: number[];
}

function runReplaySpike(): ReplayResults {
  console.log("=== Cross-OS Replay Spike ===\n");
  console.log(`OS: ${process.platform}`);
  console.log(`Node: ${process.version}\n`);

  const doc = new Document();

  console.log(`Applying ${DETERMINISTIC_COMMANDS.length} commands...`);
  for (const cmd of DETERMINISTIC_COMMANDS) {
    doc.apply(cmd);
  }

  console.log(`Entities created: ${doc.entityCount}`);
  console.log(`Log Hash: ${doc.logHash}`);
  console.log(`Geo Hash: ${doc.geoHash}`);

  console.log("\nVerifying replay consistency...");
  const replay = Document.replay(DETERMINISTIC_COMMANDS);
  const multipleReplayMatch =
    replay.logHash === doc.logHash && replay.geoHash === doc.geoHash;
  console.log(
    `Multiple replay match: ${multipleReplayMatch ? "✅ PASS" : "❌ FAIL"}`
  );

  console.log("\nVerifying undo/redo round-trip...");
  const doc2 = new Document();
  for (const cmd of DETERMINISTIC_COMMANDS) {
    doc2.apply(cmd);
  }
  for (let i = 0; i < DETERMINISTIC_COMMANDS.length; i++) {
    doc2.undo();
  }
  for (let i = 0; i < DETERMINISTIC_COMMANDS.length; i++) {
    doc2.redo();
  }
  const undoRedoMatch = doc2.geoHash === doc.geoHash;
  console.log(`Undo/redo match: ${undoRedoMatch ? "✅ PASS" : "❌ FAIL"}`);

  const entity1 = doc.getEntity("10000000-0000-0000-0000-000000000001");
  const positionSample = entity1 ? [...entity1.transform.position] : [0, 0, 0];
  console.log(`\nPosition sample: [${positionSample.join(", ")}]`);

  const results: ReplayResults = {
    os: process.platform,
    nodeVersion: process.version,
    commandCount: DETERMINISTIC_COMMANDS.length,
    entityCount: doc.entityCount,
    logHash: doc.logHash,
    geoHash: doc.geoHash,
    undoRedoMatch,
    multipleReplayMatch,
    positionSample,
  };

  const resultsPath = path.join(__dirname, "..", "replay-results.json");
  fs.writeFileSync(resultsPath, JSON.stringify(results, null, 2));
  console.log(`\nResults written to: ${resultsPath}`);

  return results;
}

const results = runReplaySpike();

if (!results.undoRedoMatch || !results.multipleReplayMatch) {
  console.error("\n❌ Replay spike FAILED");
  process.exit(1);
}

console.log("\n✅ Replay spike PASSED");
