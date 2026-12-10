/**
 * Tests for real geometry evaluation
 *
 * Verifies:
 * - Entities are evaluated to real manifold-3d meshes
 * - Volume is computed correctly for primitives and booleans
 * - geoHash is computed from real mesh data
 * - Performance budget is met
 * - CI guard fails for empty meshes
 */

import { describe, it, expect, beforeEach } from "vitest";
import { Document, NotImplementedError } from "./index.js";
import type { Command } from "@plinth/schema";

describe("Real Geometry Evaluation", () => {
  let doc: Document;
  let seq: number;
  const ts = Date.now();

  beforeEach(() => {
    doc = new Document();
    seq = 0;
  });

  const makeId = (idx: number) =>
    `${idx.toString().padStart(8, "0")}-0000-0000-0000-000000000001`;

  const apply = (cmd: Partial<Command> & { type: string }) => {
    const full = {
      id: crypto.randomUUID(),
      seq: seq++,
      ts,
      source: "agent" as const,
      ...cmd,
    } as Command;
    doc.apply(full);
    return full;
  };

  describe("Primitives", () => {
    it("evaluates box to real mesh with correct volume", async () => {
      const boxId = makeId(1);
      apply({
        type: "create_box",
        entityId: boxId,
        size: [2, 3, 4],
        center: [0, 1.5, 0],
      });

      await doc.evaluate();

      const entity = doc.getEntity(boxId);
      expect(entity).toBeDefined();
      expect(entity!.evaluated).toBe(true);
      expect(entity!.meshData).toBeDefined();
      expect(entity!.meshData!.vertices.length).toBeGreaterThan(0);
      expect(entity!.meshData!.indices.length).toBeGreaterThan(0);

      // Volume should be 2 * 3 * 4 = 24 m³
      expect(entity!.volume).toBeCloseTo(24, 5);
    });

    it("evaluates sphere to real mesh with correct volume", async () => {
      const sphereId = makeId(1);
      apply({
        type: "create_sphere",
        entityId: sphereId,
        radius: 1,
        center: [0, 1, 0],
        segments: 32,
      });

      await doc.evaluate();

      const entity = doc.getEntity(sphereId);
      expect(entity).toBeDefined();
      expect(entity!.evaluated).toBe(true);
      expect(entity!.meshData).toBeDefined();

      // Volume of sphere = (4/3) * π * r³ ≈ 4.189 for r=1
      // With 32 segments, the tessellated volume will be slightly less
      expect(entity!.volume).toBeGreaterThan(4.0);
      expect(entity!.volume).toBeLessThan(4.3);
    });

    it("evaluates cylinder to real mesh with correct volume", async () => {
      const cylinderId = makeId(1);
      apply({
        type: "create_cylinder",
        entityId: cylinderId,
        radius: 0.5,
        height: 2,
        center: [0, 1, 0],
        segments: 32,
      });

      await doc.evaluate();

      const entity = doc.getEntity(cylinderId);
      expect(entity).toBeDefined();
      expect(entity!.evaluated).toBe(true);

      // Volume of cylinder = π * r² * h = π * 0.25 * 2 ≈ 1.571
      // Tessellated will be slightly less
      expect(entity!.volume).toBeGreaterThan(1.5);
      expect(entity!.volume).toBeLessThan(1.6);
    });
  });

  describe("Boolean Operations", () => {
    it("computes correct volume for boolean subtract", async () => {
      const boxId = makeId(1);
      const cylinderId = makeId(2);
      const resultId = makeId(3);

      apply({
        type: "create_box",
        entityId: boxId,
        size: [2, 2, 2],
        center: [0, 1, 0],
      });

      apply({
        type: "create_cylinder",
        entityId: cylinderId,
        radius: 0.5,
        height: 3,
        center: [0, 1, 0],
        segments: 32,
      });

      apply({
        type: "boolean_subtract",
        entityId: resultId,
        target: boxId,
        tools: [cylinderId],
        deleteOperands: false,
      });

      await doc.evaluate();

      const result = doc.getEntity(resultId);
      expect(result).toBeDefined();
      expect(result!.evaluated).toBe(true);
      expect(result!.meshData).toBeDefined();

      // Expected volume: box (8) - cylinder intersecting box (π * 0.25 * 2 ≈ 1.57)
      // Result should be around 6.43
      expect(result!.volume).toBeGreaterThan(6.3);
      expect(result!.volume).toBeLessThan(6.5);
    });

    it("computes correct volume for boolean union", async () => {
      const box1Id = makeId(1);
      const box2Id = makeId(2);
      const resultId = makeId(3);

      apply({
        type: "create_box",
        entityId: box1Id,
        size: [1, 1, 1],
        center: [0, 0.5, 0],
      });

      apply({
        type: "create_box",
        entityId: box2Id,
        size: [1, 1, 1],
        center: [0.5, 0.5, 0], // 50% overlap
      });

      apply({
        type: "boolean_union",
        entityId: resultId,
        operands: [box1Id, box2Id],
        deleteOperands: false,
      });

      await doc.evaluate();

      const result = doc.getEntity(resultId);
      expect(result).toBeDefined();
      expect(result!.evaluated).toBe(true);

      // Two cubes with 50% overlap: 1 + 1 - 0.5 = 1.5
      expect(result!.volume).toBeCloseTo(1.5, 4);
    });
  });

  describe("Stub Commands", () => {
    it("throws NotImplementedError for fillet", () => {
      const boxId = makeId(1);
      apply({
        type: "create_box",
        entityId: boxId,
        size: [1, 1, 1],
      });

      expect(() => {
        apply({
          type: "fillet",
          entityId: boxId,
          radius: 0.1,
        });
      }).toThrow(NotImplementedError);
    });

    it("throws NotImplementedError for chamfer", () => {
      const boxId = makeId(1);
      apply({
        type: "create_box",
        entityId: boxId,
        size: [1, 1, 1],
      });

      expect(() => {
        apply({
          type: "chamfer",
          entityId: boxId,
          distance: 0.1,
        });
      }).toThrow(NotImplementedError);
    });
  });

  describe("geoHash from Real Geometry", () => {
    it("changes geoHash when geometry changes", async () => {
      const boxId = makeId(1);
      apply({
        type: "create_box",
        entityId: boxId,
        size: [1, 1, 1],
        center: [0, 0.5, 0],
      });

      await doc.evaluate();
      const hash1 = doc.geoHash;

      apply({
        type: "translate",
        entityId: boxId,
        delta: [1, 0, 0],
      });

      await doc.evaluate();
      const hash2 = doc.geoHash;

      expect(hash1).not.toBe(hash2);
    });

    it("produces same geoHash for identical geometry", async () => {
      const boxId1 = makeId(1);
      apply({
        type: "create_box",
        entityId: boxId1,
        size: [1, 1, 1],
        center: [0, 0.5, 0],
      });

      await doc.evaluate();
      const hash1 = doc.geoHash;

      const doc2 = new Document();
      let seq2 = 0;
      doc2.apply({
        id: crypto.randomUUID(),
        seq: seq2++,
        ts,
        source: "agent",
        type: "create_box",
        entityId: boxId1,
        size: [1, 1, 1],
        center: [0, 0.5, 0],
      });

      await doc2.evaluate();
      const hash2 = doc2.geoHash;

      expect(hash1).toBe(hash2);
    });
  });

  describe("CI Guard", () => {
    it("fails if entity has no mesh data after evaluation (except group/profile)", async () => {
      const groupId = makeId(1);
      const boxId = makeId(2);

      apply({
        type: "create_box",
        entityId: boxId,
        size: [1, 1, 1],
      });

      apply({
        type: "group",
        entityId: groupId,
        children: [boxId],
      });

      await doc.evaluate();

      // Group should not have mesh data (expected)
      const group = doc.getEntity(groupId);
      expect(group?.meshData).toBeUndefined();
      expect(group?.type).toBe("group");

      // Box should have mesh data
      const box = doc.getEntity(boxId);
      expect(box?.meshData).toBeDefined();
      expect(box?.evaluated).toBe(true);
    });

    it("verifies all primitives produce real geometry", async () => {
      const boxId = makeId(1);
      const sphereId = makeId(2);
      const cylinderId = makeId(3);

      apply({ type: "create_box", entityId: boxId, size: [1, 1, 1] });
      apply({ type: "create_sphere", entityId: sphereId, radius: 0.5, segments: 16 });
      apply({ type: "create_cylinder", entityId: cylinderId, radius: 0.5, height: 1, segments: 16 });

      await doc.evaluate();

      for (const id of [boxId, sphereId, cylinderId]) {
        const entity = doc.getEntity(id);
        expect(entity?.evaluated).toBe(true);
        expect(entity?.meshData).toBeDefined();
        expect(entity?.meshData?.vertices.length).toBeGreaterThan(0);
        expect(entity?.meshData?.indices.length).toBeGreaterThan(0);
        expect(entity?.volume).toBeGreaterThan(0);
        expect(entity?.bounds).toBeDefined();
      }
    });

    it("verifies boolean operations produce real geometry with correct volumes", async () => {
      const box1Id = makeId(1);
      const box2Id = makeId(2);
      const subtractResultId = makeId(3);

      // Create two boxes, one partially inside the other
      apply({ type: "create_box", entityId: box1Id, size: [2, 2, 2], center: [0, 1, 0] });
      apply({ type: "create_box", entityId: box2Id, size: [1, 1, 1], center: [0.5, 1, 0] });

      // Subtract box2 from box1
      apply({
        type: "boolean_subtract",
        entityId: subtractResultId,
        target: box1Id,
        tools: [box2Id],
        deleteOperands: false,
      });

      await doc.evaluate();

      const box1 = doc.getEntity(box1Id);
      const box2 = doc.getEntity(box2Id);
      const result = doc.getEntity(subtractResultId);

      // All should have real geometry
      expect(box1?.evaluated).toBe(true);
      expect(box2?.evaluated).toBe(true);
      expect(result?.evaluated).toBe(true);

      // Volumes should make sense
      // box1: 2*2*2 = 8
      // box2: 1*1*1 = 1
      // Result should be 8 - (intersection volume)
      // The intersection is about 0.5*1*1 = 0.5 (half of box2 is inside box1)
      expect(box1?.volume).toBeCloseTo(8, 4);
      expect(box2?.volume).toBeCloseTo(1, 4);
      expect(result?.volume).toBeGreaterThanOrEqual(7); // At least 8 - 1 = 7
      expect(result?.volume).toBeLessThan(8); // Less than original

      // Result should have mesh data
      expect(result?.meshData?.vertices.length).toBeGreaterThan(0);
    });
  });

  describe("Performance", () => {
    it("evaluates house with cold and warm cache timing", async () => {
      // Cold cache timing - first evaluation including WASM init
      const coldDoc = new Document();
      let s = 0;
      const makeCmd = (c: Partial<Command> & { type: string }) =>
        ({ id: crypto.randomUUID(), seq: s++, ts, source: "agent", ...c }) as Command;

      const floorId = makeId(1);
      const wallsId = makeId(2);
      const roofId = makeId(3);
      const windowId = makeId(4);
      const doorId = makeId(5);

      coldDoc.apply(
        makeCmd({ type: "create_box", entityId: floorId, size: [8, 0.2, 6], center: [0, 0.1, 0] })
      );
      coldDoc.apply(
        makeCmd({ type: "create_box", entityId: wallsId, size: [8, 3, 6], center: [0, 1.7, 0] })
      );
      coldDoc.apply(
        makeCmd({ type: "create_box", entityId: roofId, size: [8.5, 0.5, 6.5], center: [0, 3.45, 0] })
      );
      coldDoc.apply(
        makeCmd({ type: "create_box", entityId: windowId, size: [1, 1, 0.1], center: [2, 1.7, 3] })
      );
      coldDoc.apply(
        makeCmd({ type: "create_box", entityId: doorId, size: [1, 2, 0.1], center: [-2, 1.2, 3] })
      );

      const coldStart = performance.now();
      const coldResult = await coldDoc.evaluate();
      const coldTotalMs = performance.now() - coldStart;

      // Verify cold evaluation produced real meshes
      const floor = coldDoc.getEntity(floorId);
      expect(floor?.evaluated).toBe(true);
      expect(floor?.meshData?.vertices.length).toBeGreaterThan(0);
      expect(floor?.volume).toBeCloseTo(8 * 0.2 * 6, 4);

      // Warm cache timing - second evaluation with cached WASM
      const warmDoc = new Document();
      s = 0;

      warmDoc.apply(
        makeCmd({ type: "create_box", entityId: floorId, size: [8, 0.2, 6], center: [0, 0.1, 0] })
      );
      warmDoc.apply(
        makeCmd({ type: "create_box", entityId: wallsId, size: [8, 3, 6], center: [0, 1.7, 0] })
      );
      warmDoc.apply(
        makeCmd({ type: "create_box", entityId: roofId, size: [8.5, 0.5, 6.5], center: [0, 3.45, 0] })
      );
      warmDoc.apply(
        makeCmd({ type: "create_box", entityId: windowId, size: [1, 1, 0.1], center: [2, 1.7, 3] })
      );
      warmDoc.apply(
        makeCmd({ type: "create_box", entityId: doorId, size: [1, 2, 0.1], center: [-2, 1.2, 3] })
      );

      const warmStart = performance.now();
      await warmDoc.evaluate();
      const warmTotalMs = performance.now() - warmStart;

      console.log(`Cold cache (includes WASM init): ${coldTotalMs.toFixed(2)}ms`);
      console.log(`Warm cache: ${warmTotalMs.toFixed(2)}ms`);
      console.log(`Entities evaluated: ${coldResult.entityCount}`);

      // Both should be under budget
      expect(coldTotalMs).toBeLessThan(200);
      expect(warmTotalMs).toBeLessThan(200);
    });

    it("incremental edit actually re-evaluates the mesh", async () => {
      const boxId = makeId(1);
      apply({
        type: "create_box",
        entityId: boxId,
        size: [1, 1, 1],
        center: [0, 0.5, 0],
      });

      // Initial evaluation
      await doc.evaluate();

      const beforeBounds = doc.getEntity(boxId)?.bounds;
      const beforeVolume = doc.getEntity(boxId)?.volume;

      // Apply a scale change
      apply({
        type: "scale",
        entityId: boxId,
        factor: [2, 1, 1],
      });

      // Invalidate and re-evaluate
      doc.invalidateGeometry(boxId);

      const start = performance.now();
      const { totalMs, entityCount } = await doc.evaluate();
      const actualMs = performance.now() - start;

      const afterBounds = doc.getEntity(boxId)?.bounds;
      const afterVolume = doc.getEntity(boxId)?.volume;

      console.log(`Incremental edit: ${actualMs.toFixed(2)}ms (reported: ${totalMs.toFixed(2)}ms)`);
      console.log(`Entities re-evaluated: ${entityCount}`);
      console.log(`Volume before: ${beforeVolume?.toFixed(4)}, after: ${afterVolume?.toFixed(4)}`);

      // Verify the mesh was actually re-evaluated
      expect(entityCount).toBe(1);
      expect(afterVolume).not.toBe(beforeVolume);
      // After 2x scale in X, volume should double
      expect(afterVolume).toBeCloseTo((beforeVolume ?? 0) * 2, 4);

      expect(actualMs).toBeLessThan(50);
    });
  });
});
