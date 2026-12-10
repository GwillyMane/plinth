/**
 * Spike: manifold-3d in a Node worker
 * 
 * Goals:
 * 1. Load manifold-3d WASM inside a worker_thread
 * 2. Build a box minus a cylinder
 * 3. Return volume, triangle count, bounding box
 * 4. Explicitly delete() the WASM objects
 * 5. Measure init time and op time
 * 6. Check bit-identical vertex output across repeated runs
 */

import { isMainThread, parentPort } from "node:worker_threads";
import { fileURLToPath } from "node:url";
import * as fs from "node:fs";
import * as path from "node:path";
import { hashMeshVertices } from "./index.js";

interface ManifoldResult {
  volume: number;
  triangleCount: number;
  boundingBox: {
    min: [number, number, number];
    max: [number, number, number];
  };
  vertexHash: string;
  initTimeMs: number;
  opTimeMs: number;
}

interface SpikeResults {
  os: string;
  nodeVersion: string;
  runs: ManifoldResult[];
  geometryHash: string;
  hashesMatch: boolean;
  avgInitTimeMs: number;
  avgOpTimeMs: number;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ManifoldModule = any;

async function runManifoldOperation(): Promise<ManifoldResult> {
  const initStart = performance.now();
  
  const Module = await import("manifold-3d") as { default: () => Promise<ManifoldModule> };
  const wasm = await Module.default();
  
  // IMPORTANT: Must call setup() to initialize the wrapper functions
  wasm.setup();
  
  const initTimeMs = performance.now() - initStart;
  
  // Operation: box minus cylinder
  const opStart = performance.now();
  
  // Create a box: 2m x 2m x 2m centered at origin
  const box = wasm.Manifold.cube([2, 2, 2], true);
  
  // Create a cylinder: radius 0.5m, height 3m (to fully penetrate)
  // cylinder(height, radiusLow, radiusHigh, circularSegments, center)
  const cylinder = wasm.Manifold.cylinder(3, 0.5, 0.5, 32, true);
  
  // Boolean difference: box - cylinder
  const result = box.subtract(cylinder);
  
  const opTimeMs = performance.now() - opStart;
  
  // Get mesh data
  const mesh = result.getMesh();
  
  // Extract results
  const volume: number = result.volume();
  const bbox: { min: number[]; max: number[] } = result.boundingBox();
  
  // Triangle count
  const triangleCount: number = mesh.numTri;
  
  // Get vertices for hashing
  const numVerts: number = mesh.numVert;
  const numProp: number = mesh.numProp;
  const vertProps: Float32Array = mesh.vertProperties;
  
  // Extract just position data (first 3 floats per vertex)
  const vertices = new Float32Array(numVerts * 3);
  for (let i = 0; i < numVerts; i++) {
    vertices[i * 3] = vertProps[i * numProp] ?? 0;
    vertices[i * 3 + 1] = vertProps[i * numProp + 1] ?? 0;
    vertices[i * 3 + 2] = vertProps[i * numProp + 2] ?? 0;
  }
  
  const vertexHash = hashMeshVertices(vertices);
  
  const resultData: ManifoldResult = {
    volume,
    triangleCount,
    boundingBox: {
      min: [bbox.min[0] ?? 0, bbox.min[1] ?? 0, bbox.min[2] ?? 0],
      max: [bbox.max[0] ?? 0, bbox.max[1] ?? 0, bbox.max[2] ?? 0],
    },
    vertexHash,
    initTimeMs,
    opTimeMs,
  };
  
  // Explicitly delete WASM objects to free memory
  result.delete();
  cylinder.delete();
  box.delete();
  
  return resultData;
}

async function runSpike(): Promise<SpikeResults> {
  console.log("=== Manifold-3D Spike ===\n");
  console.log(`OS: ${process.platform}`);
  console.log(`Node: ${process.version}\n`);
  
  const runs: ManifoldResult[] = [];
  const numRuns = 5;
  
  console.log(`Running ${numRuns} iterations to check determinism...\n`);
  
  for (let i = 0; i < numRuns; i++) {
    console.log(`Run ${i + 1}/${numRuns}...`);
    const result = await runManifoldOperation();
    runs.push(result);
    console.log(`  Init: ${result.initTimeMs.toFixed(2)}ms, Op: ${result.opTimeMs.toFixed(2)}ms`);
    console.log(`  Volume: ${result.volume.toFixed(6)} m³`);
    console.log(`  Triangles: ${result.triangleCount}`);
    console.log(`  Hash: ${result.vertexHash}`);
  }
  
  // Check if all hashes match
  const hashes = runs.map(r => r.vertexHash);
  const hashesMatch = hashes.every(h => h === hashes[0]);
  
  // Calculate averages (excluding first run for init, as it includes WASM compilation)
  const avgInitTimeMs = runs.slice(1).reduce((a, r) => a + r.initTimeMs, 0) / (numRuns - 1);
  const avgOpTimeMs = runs.reduce((a, r) => a + r.opTimeMs, 0) / numRuns;
  
  const firstRun = runs[0];
  if (!firstRun) {
    throw new Error("No runs completed");
  }
  
  const results: SpikeResults = {
    os: process.platform,
    nodeVersion: process.version,
    runs,
    geometryHash: hashes[0] ?? "",
    hashesMatch,
    avgInitTimeMs,
    avgOpTimeMs,
  };
  
  console.log("\n=== Results ===");
  console.log(`Determinism check: ${hashesMatch ? "✅ PASS - All hashes match" : "❌ FAIL - Hashes differ"}`);
  console.log(`Geometry hash: ${results.geometryHash}`);
  console.log(`Avg init time (warm): ${avgInitTimeMs.toFixed(2)}ms`);
  console.log(`Avg op time: ${avgOpTimeMs.toFixed(2)}ms`);
  console.log(`Volume: ${firstRun.volume.toFixed(6)} m³`);
  console.log(`Expected volume (2³ - π×0.5²×2): ~${(8 - Math.PI * 0.25 * 2).toFixed(6)} m³`);
  console.log(`Triangles: ${firstRun.triangleCount}`);
  console.log(`Bounding box: [${firstRun.boundingBox.min}] to [${firstRun.boundingBox.max}]`);
  
  // Write results to file for CI
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const resultsPath = path.join(__dirname, "..", "spike-results.json");
  fs.writeFileSync(resultsPath, JSON.stringify(results, null, 2));
  console.log(`\nResults written to: ${resultsPath}`);
  
  return results;
}

// Worker thread entry point
if (!isMainThread && parentPort) {
  runManifoldOperation().then(result => {
    parentPort!.postMessage(result);
  }).catch(err => {
    parentPort!.postMessage({ error: String(err) });
  });
}

// Main entry point
if (isMainThread) {
  runSpike().catch(err => {
    console.error("Spike failed:", err);
    process.exit(1);
  });
}

export { runManifoldOperation, runSpike, type ManifoldResult, type SpikeResults };
