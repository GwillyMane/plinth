/**
 * Cross-OS Replay Hash Test
 *
 * This spike test runs a deterministic command sequence and verifies that:
 * 1. Replay produces identical hashes on all OSes
 * 2. The 1 µm quantization produces consistent results
 * 3. Undo/redo round-trips preserve hashes
 *
 * Run with: pnpm vitest run --config vitest.spike.config.ts packages/core/src/spike-replay.test.ts
 */

import { describe, it, expect } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import {
  Document,
  computeLogHash as _computeLogHash,
  computeGeoHash as _computeGeoHash,
  computeVertexHash,
  type Command,
} from "./index.js";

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

describe("Cross-OS Replay Hash", () => {
  it("produces deterministic hashes from command replay", () => {
    const doc = new Document();

    for (const cmd of DETERMINISTIC_COMMANDS) {
      doc.apply(cmd);
    }

    expect(doc.entityCount).toBe(6);
    expect(doc.logHash).not.toBe("00000000");
    expect(doc.geoHash).not.toBe("00000000");

    const replay1 = Document.replay(DETERMINISTIC_COMMANDS);
    const replay2 = Document.replay(DETERMINISTIC_COMMANDS);

    expect(replay1.logHash).toBe(replay2.logHash);
    expect(replay1.geoHash).toBe(replay2.geoHash);
    expect(replay1.logHash).toBe(doc.logHash);
    expect(replay1.geoHash).toBe(doc.geoHash);
  });

  it("undo/redo round-trip preserves hashes", () => {
    const doc = new Document();

    for (const cmd of DETERMINISTIC_COMMANDS) {
      doc.apply(cmd);
    }

    const _originalLogHash = doc.logHash;
    const originalGeoHash = doc.geoHash;

    for (let i = 0; i < DETERMINISTIC_COMMANDS.length; i++) {
      doc.undo();
    }

    expect(doc.geoHash).toBe("00000000");

    for (let i = 0; i < DETERMINISTIC_COMMANDS.length; i++) {
      doc.redo();
    }

    expect(doc.geoHash).toBe(originalGeoHash);
  });

  it("generates cross-OS results file", () => {
    const doc = new Document();

    for (const cmd of DETERMINISTIC_COMMANDS) {
      doc.apply(cmd);
    }

    const replay = Document.replay(DETERMINISTIC_COMMANDS);
    const multipleReplayMatch = replay.logHash === doc.logHash && replay.geoHash === doc.geoHash;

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

    const entity1 = doc.getEntity("10000000-0000-0000-0000-000000000001");
    const positionSample = entity1 ? [...entity1.transform.position] : [0, 0, 0];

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

    console.log("\n=== Cross-OS Replay Results ===");
    console.log(`OS: ${results.os}`);
    console.log(`Node: ${results.nodeVersion}`);
    console.log(`Commands: ${results.commandCount}`);
    console.log(`Entities: ${results.entityCount}`);
    console.log(`Log Hash: ${results.logHash}`);
    console.log(`Geo Hash: ${results.geoHash}`);
    console.log(`Undo/Redo Match: ${results.undoRedoMatch ? "✅ PASS" : "❌ FAIL"}`);
    console.log(`Multiple Replay Match: ${results.multipleReplayMatch ? "✅ PASS" : "❌ FAIL"}`);
    console.log(`Position Sample: [${results.positionSample.join(", ")}]`);

    const resultsPath = path.join(__dirname, "..", "replay-results.json");
    fs.writeFileSync(resultsPath, JSON.stringify(results, null, 2));
    console.log(`\nResults written to: ${resultsPath}`);

    expect(results.undoRedoMatch).toBe(true);
    expect(results.multipleReplayMatch).toBe(true);
  });

  it("quantization produces consistent hashes within 1 µm", () => {
    const v1 = new Float32Array([1.0000001, 2.0000002, 3.0000003]);
    const v2 = new Float32Array([1.0000002, 2.0000001, 3.0000002]);

    expect(computeVertexHash(v1)).toBe(computeVertexHash(v2));
  });

  it("detects differences above 1 µm", () => {
    const v1 = new Float32Array([1.000001, 2.0, 3.0]);
    const v2 = new Float32Array([1.000003, 2.0, 3.0]);

    expect(computeVertexHash(v1)).not.toBe(computeVertexHash(v2));
  });
});
