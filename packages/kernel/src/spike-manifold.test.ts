import { describe, it, expect } from "vitest";
import { hashMeshVertices } from "./index.js";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ManifoldModule = any;

describe("manifold-3d spike", () => {
  it("loads manifold-3d and performs boolean operation", async () => {
    const Module = await import("manifold-3d") as { default: () => Promise<ManifoldModule> };
    const wasm = await Module.default();
    wasm.setup();
    
    // Create a box and cylinder
    const box = wasm.Manifold.cube([2, 2, 2], true);
    const cylinder = wasm.Manifold.cylinder(3, 0.5, 0.5, 32, true);
    
    // Boolean difference
    const result = box.subtract(cylinder);
    
    // Verify volume is in expected range
    // Expected: 8 - π×0.25×2 ≈ 6.43
    const volume: number = result.volume();
    const expectedVolume = 8 - Math.PI * 0.25 * 2;
    // Using 1 decimal place because cylinder is approximated with 32 segments
    expect(volume).toBeCloseTo(expectedVolume, 1);
    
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
      const box = wasm.Manifold.cube([2, 2, 2], true);
      const cylinder = wasm.Manifold.cylinder(3, 0.5, 0.5, 32, true);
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
});
