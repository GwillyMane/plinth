import { describe, it, expect } from "vitest";
import { hashMeshVertices } from "./index.js";

describe("@plinth/kernel", () => {
  it("produces consistent hash for identical vertex data", () => {
    const vertices = new Float32Array([1.0, 2.0, 3.0, 4.0, 5.0, 6.0]);
    const hash1 = hashMeshVertices(vertices);
    const hash2 = hashMeshVertices(vertices);
    expect(hash1).toBe(hash2);
    expect(hash1).toMatch(/^[0-9a-f]{8}$/);
  });

  it("produces different hash for different vertex data", () => {
    const vertices1 = new Float32Array([1.0, 2.0, 3.0]);
    const vertices2 = new Float32Array([1.0, 2.0, 3.001]);
    expect(hashMeshVertices(vertices1)).not.toBe(hashMeshVertices(vertices2));
  });

  it("quantizes to 1 micrometer precision", () => {
    // Values differing by less than 1 µm should hash the same
    const vertices1 = new Float32Array([1.0000001]);
    const vertices2 = new Float32Array([1.0000002]);
    expect(hashMeshVertices(vertices1)).toBe(hashMeshVertices(vertices2));
    
    // Values differing by more than 1 µm should hash differently
    const vertices3 = new Float32Array([1.000001]);
    const vertices4 = new Float32Array([1.000003]);
    expect(hashMeshVertices(vertices3)).not.toBe(hashMeshVertices(vertices4));
  });
});
