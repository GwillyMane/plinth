import { describe, it, expect } from "vitest";
import { isValidBoundingBox, boundingBoxesIntersect, verifyMesh, type BoundingBox } from "./index.js";

describe("@plinth/verify", () => {
  it("validates bounding boxes", () => {
    expect(isValidBoundingBox({ min: [0, 0, 0], max: [1, 1, 1] })).toBe(true);
    expect(isValidBoundingBox({ min: [1, 1, 1], max: [0, 0, 0] })).toBe(false);
  });

  it("detects bounding box intersection", () => {
    const a: BoundingBox = { min: [0, 0, 0], max: [2, 2, 2] };
    const b: BoundingBox = { min: [1, 1, 1], max: [3, 3, 3] };
    const c: BoundingBox = { min: [5, 5, 5], max: [6, 6, 6] };
    
    expect(boundingBoxesIntersect(a, b)).toBe(true);
    expect(boundingBoxesIntersect(a, c)).toBe(false);
  });

  it("verifies mesh (placeholder returns valid)", () => {
    const vertices = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    const indices = new Uint32Array([0, 1, 2]);
    expect(verifyMesh(vertices, indices).valid).toBe(true);
  });
});
