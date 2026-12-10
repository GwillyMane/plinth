import { describe, it, expect } from "vitest";
import { hashGlb, exportEntitiesToGlb, verifyDeterminism } from "./index.js";
import type { Entity } from "@plinth/core";

describe("@plinth/export", () => {
  describe("hashGlb", () => {
    it("produces deterministic hash", () => {
      const data = new Uint8Array([1, 2, 3, 4, 5]);
      const hash1 = hashGlb(data);
      const hash2 = hashGlb(data);

      expect(hash1).toBe(hash2);
      expect(hash1).toMatch(/^[0-9a-f]{8}$/);
    });

    it("produces different hash for different data", () => {
      const data1 = new Uint8Array([1, 2, 3]);
      const data2 = new Uint8Array([1, 2, 4]);

      expect(hashGlb(data1)).not.toBe(hashGlb(data2));
    });
  });

  describe("exportEntitiesToGlb", () => {
    it("exports empty document", () => {
      const entities = new Map<string, Entity>();
      const result = exportEntitiesToGlb(entities);

      expect(result.format).toBe("glb");
      expect(result.byteLength).toBe(0);
    });

    it("exports single box", () => {
      const entities = new Map<string, Entity>([
        [
          "test-entity",
          {
            id: "test-entity",
            type: "box",
            transform: {
              position: [0, 0, 0],
              rotation: [0, 0, 0, 1],
              scale: [1, 1, 1],
            },
            primitiveParams: { size: [1, 1, 1] },
          },
        ],
      ]);

      const result = exportEntitiesToGlb(entities);

      expect(result.format).toBe("glb");
      expect(result.byteLength).toBeGreaterThan(0);
      expect(result.hash).toMatch(/^[0-9a-f]{8}$/);
    });

    it("produces deterministic output", () => {
      const entities = new Map<string, Entity>([
        [
          "box1",
          {
            id: "box1",
            type: "box",
            transform: {
              position: [0, 0, 0],
              rotation: [0, 0, 0, 1],
              scale: [1, 1, 1],
            },
            primitiveParams: { size: [2, 1, 1] },
          },
        ],
        [
          "sphere1",
          {
            id: "sphere1",
            type: "sphere",
            transform: {
              position: [3, 0, 0],
              rotation: [0, 0, 0, 1],
              scale: [1, 1, 1],
            },
            primitiveParams: { radius: 0.5, segments: 16 },
          },
        ],
      ]);

      const result1 = exportEntitiesToGlb(entities);
      const result2 = exportEntitiesToGlb(entities);

      expect(result1.hash).toBe(result2.hash);
      expect(result1.byteLength).toBe(result2.byteLength);
      expect(verifyDeterminism(result1.data, result2.data)).toBe(true);
    });

    it("includes materials when specified", () => {
      const entities = new Map<string, Entity>([
        [
          "box-with-material",
          {
            id: "box-with-material",
            type: "box",
            transform: {
              position: [0, 0, 0],
              rotation: [0, 0, 0, 1],
              scale: [1, 1, 1],
            },
            primitiveParams: { size: [1, 1, 1] },
            material: {
              color: [1, 0, 0, 1],
              metallic: 0.5,
              roughness: 0.5,
            },
          },
        ],
      ]);

      const withMaterials = exportEntitiesToGlb(entities, { materials: true });
      const withoutMaterials = exportEntitiesToGlb(entities, {
        materials: false,
      });

      expect(withMaterials.byteLength).toBeGreaterThan(
        withoutMaterials.byteLength
      );
    });
  });

  describe("verifyDeterminism", () => {
    it("returns true for identical arrays", () => {
      const a = new Uint8Array([1, 2, 3, 4, 5]);
      const b = new Uint8Array([1, 2, 3, 4, 5]);

      expect(verifyDeterminism(a, b)).toBe(true);
    });

    it("returns false for different arrays", () => {
      const a = new Uint8Array([1, 2, 3, 4, 5]);
      const b = new Uint8Array([1, 2, 3, 4, 6]);

      expect(verifyDeterminism(a, b)).toBe(false);
    });

    it("returns false for different lengths", () => {
      const a = new Uint8Array([1, 2, 3]);
      const b = new Uint8Array([1, 2, 3, 4]);

      expect(verifyDeterminism(a, b)).toBe(false);
    });
  });
});
