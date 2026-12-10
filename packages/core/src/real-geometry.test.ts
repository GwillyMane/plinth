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
          entityId: makeId(2),
          sourceId: boxId,
          edges: [],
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
          entityId: makeId(2),
          sourceId: boxId,
          edges: [],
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
  });

  describe("Performance", () => {
    it("evaluates house under 200ms warm", async () => {
      // Create a simple house structure
      const floorId = makeId(1);
      const wallsId = makeId(2);
      const roofId = makeId(3);
      const windowId = makeId(4);
      const doorId = makeId(5);

      apply({
        type: "create_box",
        entityId: floorId,
        size: [8, 0.2, 6],
        center: [0, 0.1, 0],
      });

      apply({
        type: "create_box",
        entityId: wallsId,
        size: [8, 3, 6],
        center: [0, 1.7, 0],
      });

      apply({
        type: "create_box",
        entityId: roofId,
        size: [8.5, 0.5, 6.5],
        center: [0, 3.45, 0],
      });

      apply({
        type: "create_box",
        entityId: windowId,
        size: [1, 1, 0.1],
        center: [2, 1.7, 3],
      });

      apply({
        type: "create_box",
        entityId: doorId,
        size: [1, 2, 0.1],
        center: [-2, 1.2, 3],
      });

      // Warm up
      await doc.evaluate();

      // Create new doc for timing
      const doc2 = new Document();
      let s = 0;
      const makeCmd = (c: Partial<Command> & { type: string }) =>
        ({ id: crypto.randomUUID(), seq: s++, ts, source: "agent", ...c }) as Command;

      doc2.apply(
        makeCmd({ type: "create_box", entityId: floorId, size: [8, 0.2, 6], center: [0, 0.1, 0] })
      );
      doc2.apply(
        makeCmd({ type: "create_box", entityId: wallsId, size: [8, 3, 6], center: [0, 1.7, 0] })
      );
      doc2.apply(
        makeCmd({ type: "create_box", entityId: roofId, size: [8.5, 0.5, 6.5], center: [0, 3.45, 0] })
      );
      doc2.apply(
        makeCmd({ type: "create_box", entityId: windowId, size: [1, 1, 0.1], center: [2, 1.7, 3] })
      );
      doc2.apply(
        makeCmd({ type: "create_box", entityId: doorId, size: [1, 2, 0.1], center: [-2, 1.2, 3] })
      );

      const { totalMs } = await doc2.evaluate();

      console.log(`Full house evaluation: ${totalMs.toFixed(2)}ms`);
      expect(totalMs).toBeLessThan(200);
    });

    it("incremental edit under 50ms using cache", async () => {
      const boxId = makeId(1);
      apply({
        type: "create_box",
        entityId: boxId,
        size: [1, 1, 1],
        center: [0, 0.5, 0],
      });

      // Initial evaluation
      await doc.evaluate();

      // Apply a parameter change (translate)
      apply({
        type: "translate",
        entityId: boxId,
        delta: [0.1, 0, 0],
      });

      // Should only need to re-evaluate the changed entity
      doc.invalidateGeometry(boxId);
      const { totalMs } = await doc.evaluate();

      console.log(`Incremental edit: ${totalMs.toFixed(2)}ms`);
      expect(totalMs).toBeLessThan(50);
    });
  });
});
