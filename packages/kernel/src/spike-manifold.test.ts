import { describe, it, expect } from "vitest";
import { hashMeshVertices } from "./index.js";
import { computeAnalyticVolume } from "./spike-manifold.js";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ManifoldModule = any;

const CYLINDER_SEGMENTS = 32;
const BOX_SIZE = 2;
const CYLINDER_RADIUS = 0.5;
const CYLINDER_HEIGHT_IN_BOX = 2;

describe("manifold-3d spike", () => {
  it("loads manifold-3d and performs boolean operation", async () => {
    const Module = await import("manifold-3d") as { default: () => Promise<ManifoldModule> };
    const wasm = await Module.default();
    wasm.setup();
    
    // Create a box and cylinder
    const box = wasm.Manifold.cube([BOX_SIZE, BOX_SIZE, BOX_SIZE], true);
    const cylinder = wasm.Manifold.cylinder(3, CYLINDER_RADIUS, CYLINDER_RADIUS, CYLINDER_SEGMENTS, true);
    
    // Boolean difference
    const result = box.subtract(cylinder);
    
    // Verify volume against analytic tessellated volume (not ideal circle)
    const volume: number = result.volume();
    const analyticVolume = computeAnalyticVolume(BOX_SIZE, CYLINDER_RADIUS, CYLINDER_HEIGHT_IN_BOX, CYLINDER_SEGMENTS);
    
    // Tight tolerance: 1e-9 m³ (sub-nanoliter)
    expect(Math.abs(volume - analyticVolume)).toBeLessThan(1e-9);
    
    // Verify we have triangles
    const mesh = result.getMesh();
    expect(mesh.numTri).toBeGreaterThan(0);
    
    // Clean up
    result.delete();
    cylinder.delete();
    box.delete();
  });

  it("produces deterministic output across runs", async () => {
    const Module = await import("manifold-3d") as { default: () => Promise<ManifoldModule> };
    const wasm = await Module.default();
    wasm.setup();
    
    const hashes: string[] = [];
    
    for (let i = 0; i < 3; i++) {
      const box = wasm.Manifold.cube([BOX_SIZE, BOX_SIZE, BOX_SIZE], true);
      const cylinder = wasm.Manifold.cylinder(3, CYLINDER_RADIUS, CYLINDER_RADIUS, CYLINDER_SEGMENTS, true);
      const result = box.subtract(cylinder);
      
      const mesh = result.getMesh();
      const numVerts: number = mesh.numVert;
      const numProp: number = mesh.numProp;
      const vertProps: Float32Array = mesh.vertProperties;
      
      // Extract position data
      const vertices = new Float32Array(numVerts * 3);
      for (let j = 0; j < numVerts; j++) {
        vertices[j * 3] = vertProps[j * numProp] ?? 0;
        vertices[j * 3 + 1] = vertProps[j * numProp + 1] ?? 0;
        vertices[j * 3 + 2] = vertProps[j * numProp + 2] ?? 0;
      }
      
      hashes.push(hashMeshVertices(vertices));
      
      result.delete();
      cylinder.delete();
      box.delete();
    }
    
    // All hashes should be identical
    expect(hashes[0]).toBe(hashes[1]);
    expect(hashes[1]).toBe(hashes[2]);
  });

  it("computes correct analytic tessellated volume", () => {
    // For a 32-segment cylinder inscribed in a circle of radius 0.5m:
    // Polygon area = (n/2) * r² * sin(2π/n) = 16 * 0.25 * sin(π/16)
    const expectedPolygonArea = 16 * 0.25 * Math.sin(Math.PI / 16);
    const expectedCylinderVolume = expectedPolygonArea * CYLINDER_HEIGHT_IN_BOX;
    const expectedResultVolume = BOX_SIZE ** 3 - expectedCylinderVolume;
    
    const computed = computeAnalyticVolume(BOX_SIZE, CYLINDER_RADIUS, CYLINDER_HEIGHT_IN_BOX, CYLINDER_SEGMENTS);
    
    expect(computed).toBeCloseTo(expectedResultVolume, 12);
    // Should be approximately 6.4393 m³
    expect(computed).toBeCloseTo(6.4392774238709736, 10);
  });
});
