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
 * 7. Verify volume against analytic tessellated cylinder (not ideal circle)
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
  // For cross-OS vertex comparison
  vertexSample: number[];
}

interface SpikeResults {
  os: string;
  nodeVersion: string;
  runs: ManifoldResult[];
  geometryHash: string;
  hashesMatch: boolean;
  avgInitTimeMs: number;
  avgOpTimeMs: number;
  // Volume verification
  cylinderSegments: number;
  analyticTessellatedVolume: number;
  measuredVolume: number;
  volumeError: number;
  volumeCheckPassed: boolean;
  // For cross-OS comparison
  vertexSample: number[];
}

// Compute the analytic volume of box minus tessellated cylinder
function computeAnalyticVolume(
  boxSize: number,
  cylinderRadius: number,
  cylinderHeightInBox: number,
  segments: number
): number {
  // Box volume
  const boxVolume = boxSize * boxSize * boxSize;
  
  // Tessellated cylinder: regular polygon inscribed in circle
  // Area of regular n-gon inscribed in circle of radius r:
  // A = (n/2) * r² * sin(2π/n)
  const polygonArea = (segments / 2) * cylinderRadius * cylinderRadius * Math.sin((2 * Math.PI) / segments);
  
  // Volume of tessellated cylinder (polygon prism)
  const tessellatedCylinderVolume = polygonArea * cylinderHeightInBox;
  
  return boxVolume - tessellatedCylinderVolume;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ManifoldModule = any;

const CYLINDER_SEGMENTS = 32;
const BOX_SIZE = 2; // 2m cube centered at origin
const CYLINDER_RADIUS = 0.5;
const CYLINDER_HEIGHT_IN_BOX = 2; // The portion inside the box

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
  const box = wasm.Manifold.cube([BOX_SIZE, BOX_SIZE, BOX_SIZE], true);
  
  // Create a cylinder: radius 0.5m, height 3m (to fully penetrate)
  // cylinder(height, radiusLow, radiusHigh, circularSegments, center)
  const cylinder = wasm.Manifold.cylinder(3, CYLINDER_RADIUS, CYLINDER_RADIUS, CYLINDER_SEGMENTS, true);
  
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
  
  // Sample first 30 vertex coordinates for cross-OS comparison (10 vertices * 3 coords)
  const vertexSample: number[] = [];
  for (let i = 0; i < Math.min(30, vertices.length); i++) {
    vertexSample.push(vertices[i] ?? 0);
  }
  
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
    vertexSample,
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
  
  // Volume verification against analytic tessellated cylinder
  const analyticVolume = computeAnalyticVolume(BOX_SIZE, CYLINDER_RADIUS, CYLINDER_HEIGHT_IN_BOX, CYLINDER_SEGMENTS);
  const measuredVolume = firstRun.volume;
  const volumeError = Math.abs(measuredVolume - analyticVolume);
  // Tolerance: 1e-9 m³ (sub-nanoliter precision, accounts for floating-point)
  const volumeCheckPassed = volumeError < 1e-9;
  
  const results: SpikeResults = {
    os: process.platform,
    nodeVersion: process.version,
    runs,
    geometryHash: hashes[0] ?? "",
    hashesMatch,
    avgInitTimeMs,
    avgOpTimeMs,
    cylinderSegments: CYLINDER_SEGMENTS,
    analyticTessellatedVolume: analyticVolume,
    measuredVolume,
    volumeError,
    volumeCheckPassed,
    vertexSample: firstRun.vertexSample,
  };
  
  console.log("\n=== Results ===");
  console.log(`Determinism check: ${hashesMatch ? "✅ PASS - All hashes match" : "❌ FAIL - Hashes differ"}`);
  console.log(`Geometry hash: ${results.geometryHash}`);
  console.log(`Avg init time (warm): ${avgInitTimeMs.toFixed(2)}ms`);
  console.log(`Avg op time: ${avgOpTimeMs.toFixed(2)}ms`);
  
  console.log("\n=== Volume Verification ===");
  console.log(`Cylinder segments: ${CYLINDER_SEGMENTS}`);
  console.log(`Analytic tessellated volume: ${analyticVolume.toFixed(12)} m³`);
  console.log(`Measured volume:             ${measuredVolume.toFixed(12)} m³`);
  console.log(`Volume error:                ${volumeError.toExponential(6)} m³`);
  console.log(`Volume check: ${volumeCheckPassed ? "✅ PASS" : "❌ FAIL"} (tolerance: 1e-9 m³)`);
  
  // Also show ideal circle comparison for reference
  const idealCylinderVolume = Math.PI * CYLINDER_RADIUS * CYLINDER_RADIUS * CYLINDER_HEIGHT_IN_BOX;
  const idealVolume = BOX_SIZE * BOX_SIZE * BOX_SIZE - idealCylinderVolume;
  const tessellationGap = measuredVolume - idealVolume;
  console.log(`\nIdeal (circle) volume:       ${idealVolume.toFixed(12)} m³`);
  console.log(`Tessellation gap:            ${tessellationGap.toFixed(6)} m³ (expected due to inscribed polygon)`);
  
  console.log(`\nTriangles: ${firstRun.triangleCount}`);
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

export { runManifoldOperation, runSpike, computeAnalyticVolume, type ManifoldResult, type SpikeResults };
