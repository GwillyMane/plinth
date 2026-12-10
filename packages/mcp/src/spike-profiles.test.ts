/**
 * M2b Profile and Modifier Test
 *
 * Tests:
 * 1. Profile creation and editing
 * 2. Extrude with height, taper, twist
 * 3. Revolve with angle and segments
 * 4. Modifier stack: array, mirror, bevel
 * 5. Parametric rebuilds when profile/params change
 * 6. Cross-OS hash determinism
 */

import { describe, it, expect, beforeEach } from "vitest";
import { Document, type Command } from "@plinth/core";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

describe("M2b Profiles and Modifiers", () => {
  let doc: Document;

  beforeEach(() => {
    doc = new Document();
  });

  describe("Profile Creation", () => {
    it("creates a simple rectangular profile", () => {
      const profileId = crypto.randomUUID();

      doc.apply({
        id: crypto.randomUUID(),
        seq: 0,
        ts: Date.now(),
        source: "agent",
        type: "create_profile",
        entityId: profileId,
        profile: {
          start: [0, 0],
          segments: [
            { type: "line", to: [4, 0] },
            { type: "line", to: [4, 2] },
            { type: "line", to: [0, 2] },
            { type: "line", to: [0, 0] },
          ],
          closed: true,
        },
      });

      const profile = doc.getEntity(profileId);
      expect(profile).toBeDefined();
      expect(profile?.type).toBe("profile");
      expect(profile?.profileDef).toBeDefined();
      expect(profile?.bounds).toBeDefined();
    });

    it("creates a gable roof profile with peak", () => {
      const profileId = crypto.randomUUID();

      doc.apply({
        id: crypto.randomUUID(),
        seq: 0,
        ts: Date.now(),
        source: "agent",
        type: "create_profile",
        entityId: profileId,
        profile: {
          start: [0, 0],
          segments: [
            { type: "line", to: [4, 0] },
            { type: "line", to: [4, 1.5] },
            { type: "line", to: [2, 2.5] },
            { type: "line", to: [0, 1.5] },
            { type: "line", to: [0, 0] },
          ],
          closed: true,
        },
      });

      const profile = doc.getEntity(profileId);
      expect(profile?.bounds?.max[2]).toBeCloseTo(2.5, 5);
    });

    it("edits a profile and updates bounds", () => {
      const profileId = crypto.randomUUID();

      doc.apply({
        id: crypto.randomUUID(),
        seq: 0,
        ts: Date.now(),
        source: "agent",
        type: "create_profile",
        entityId: profileId,
        profile: {
          start: [0, 0],
          segments: [
            { type: "line", to: [2, 0] },
            { type: "line", to: [2, 2] },
            { type: "line", to: [0, 2] },
            { type: "line", to: [0, 0] },
          ],
        },
      });

      const before = doc.getEntity(profileId);
      expect(before?.bounds?.max[0]).toBeCloseTo(2, 5);

      doc.apply({
        id: crypto.randomUUID(),
        seq: 1,
        ts: Date.now(),
        source: "agent",
        type: "edit_profile",
        entityId: profileId,
        profile: {
          start: [0, 0],
          segments: [
            { type: "line", to: [4, 0] },
            { type: "line", to: [4, 3] },
            { type: "line", to: [0, 3] },
            { type: "line", to: [0, 0] },
          ],
        },
      });

      const after = doc.getEntity(profileId);
      expect(after?.bounds?.max[0]).toBeCloseTo(4, 5);
      expect(after?.bounds?.max[2]).toBeCloseTo(3, 5);
    });
  });

  describe("Extrude Profile", () => {
    it("extrudes a profile to create a mesh", () => {
      const profileId = crypto.randomUUID();
      const meshId = crypto.randomUUID();

      doc.apply({
        id: crypto.randomUUID(),
        seq: 0,
        ts: Date.now(),
        source: "agent",
        type: "create_profile",
        entityId: profileId,
        profile: {
          start: [0, 0],
          segments: [
            { type: "line", to: [2, 0] },
            { type: "line", to: [2, 1] },
            { type: "line", to: [0, 1] },
            { type: "line", to: [0, 0] },
          ],
        },
      });

      doc.apply({
        id: crypto.randomUUID(),
        seq: 1,
        ts: Date.now(),
        source: "agent",
        type: "extrude_profile",
        entityId: meshId,
        profileId,
        height: 3,
      });

      const mesh = doc.getEntity(meshId);
      expect(mesh).toBeDefined();
      expect(mesh?.type).toBe("mesh");
      expect(mesh?.sourceProfileId).toBe(profileId);
      expect(mesh?.extrudeParams?.height).toBe(3);
      expect(mesh?.bounds?.max[1]).toBe(3);
    });

    it("extrudes with taper", () => {
      const profileId = crypto.randomUUID();
      const meshId = crypto.randomUUID();

      doc.apply({
        id: crypto.randomUUID(),
        seq: 0,
        ts: Date.now(),
        source: "agent",
        type: "create_profile",
        entityId: profileId,
        profile: {
          start: [-1, -1],
          segments: [
            { type: "line", to: [1, -1] },
            { type: "line", to: [1, 1] },
            { type: "line", to: [-1, 1] },
            { type: "line", to: [-1, -1] },
          ],
        },
      });

      doc.apply({
        id: crypto.randomUUID(),
        seq: 1,
        ts: Date.now(),
        source: "agent",
        type: "extrude_profile",
        entityId: meshId,
        profileId,
        height: 2,
        taper: 0.5,
      });

      const mesh = doc.getEntity(meshId);
      expect(mesh?.extrudeParams?.taper).toBe(0.5);
    });

    it("rebuilds when source profile changes", () => {
      const profileId = crypto.randomUUID();
      const meshId = crypto.randomUUID();

      doc.apply({
        id: crypto.randomUUID(),
        seq: 0,
        ts: Date.now(),
        source: "agent",
        type: "create_profile",
        entityId: profileId,
        profile: {
          start: [0, 0],
          segments: [
            { type: "line", to: [2, 0] },
            { type: "line", to: [2, 2] },
            { type: "line", to: [0, 2] },
            { type: "line", to: [0, 0] },
          ],
        },
      });

      doc.apply({
        id: crypto.randomUUID(),
        seq: 1,
        ts: Date.now(),
        source: "agent",
        type: "extrude_profile",
        entityId: meshId,
        profileId,
        height: 3,
      });

      doc.apply({
        id: crypto.randomUUID(),
        seq: 2,
        ts: Date.now(),
        source: "agent",
        type: "edit_profile",
        entityId: profileId,
        profile: {
          start: [0, 0],
          segments: [
            { type: "line", to: [4, 0] },
            { type: "line", to: [4, 4] },
            { type: "line", to: [0, 4] },
            { type: "line", to: [0, 0] },
          ],
        },
      });

      const mesh = doc.getEntity(meshId);
      expect(mesh?.bounds?.max[0]).toBeCloseTo(4, 5);
    });
  });

  describe("Revolve Profile", () => {
    it("revolves a profile around Y axis", () => {
      const profileId = crypto.randomUUID();
      const meshId = crypto.randomUUID();

      doc.apply({
        id: crypto.randomUUID(),
        seq: 0,
        ts: Date.now(),
        source: "agent",
        type: "create_profile",
        entityId: profileId,
        profile: {
          start: [1, 0],
          segments: [
            { type: "line", to: [2, 0] },
            { type: "line", to: [2, 3] },
            { type: "line", to: [1, 3] },
            { type: "line", to: [1, 0] },
          ],
        },
      });

      doc.apply({
        id: crypto.randomUUID(),
        seq: 1,
        ts: Date.now(),
        source: "agent",
        type: "revolve_profile",
        entityId: meshId,
        profileId,
        angle: Math.PI * 2,
        segments: 32,
      });

      const mesh = doc.getEntity(meshId);
      expect(mesh?.type).toBe("mesh");
      expect(mesh?.revolveParams?.angle).toBe(Math.PI * 2);
    });
  });

  describe("Modifier Stack", () => {
    it("adds an array modifier", () => {
      const boxId = crypto.randomUUID();

      doc.apply({
        id: crypto.randomUUID(),
        seq: 0,
        ts: Date.now(),
        source: "agent",
        type: "create_box",
        entityId: boxId,
        size: [1, 1, 1],
        center: [0.5, 0.5, 0.5],
      });

      doc.apply({
        id: crypto.randomUUID(),
        seq: 1,
        ts: Date.now(),
        source: "agent",
        type: "add_modifier",
        entityId: boxId,
        modifier: {
          type: "array",
          count: 3,
          offset: [1.5, 0, 0],
        },
      });

      const box = doc.getEntity(boxId);
      expect(box?.modifiers).toHaveLength(1);
      expect(box?.modifiers?.[0]?.type).toBe("array");
      expect(box?.bounds?.max[0]).toBeCloseTo(4, 5);
    });

    it("adds a mirror modifier", () => {
      const boxId = crypto.randomUUID();

      doc.apply({
        id: crypto.randomUUID(),
        seq: 0,
        ts: Date.now(),
        source: "agent",
        type: "create_box",
        entityId: boxId,
        size: [1, 1, 1],
        center: [1, 0.5, 0.5],
      });

      doc.apply({
        id: crypto.randomUUID(),
        seq: 1,
        ts: Date.now(),
        source: "agent",
        type: "add_modifier",
        entityId: boxId,
        modifier: {
          type: "mirror",
          plane: "yz",
          merge: true,
        },
      });

      const box = doc.getEntity(boxId);
      expect(box?.modifiers?.[0]?.type).toBe("mirror");
      expect(box?.bounds?.min[0]).toBeCloseTo(-1.5, 5);
      expect(box?.bounds?.max[0]).toBeCloseTo(1.5, 5);
    });

    it("stacks multiple modifiers", () => {
      const boxId = crypto.randomUUID();

      doc.apply({
        id: crypto.randomUUID(),
        seq: 0,
        ts: Date.now(),
        source: "agent",
        type: "create_box",
        entityId: boxId,
        size: [1, 1, 1],
        center: [0.5, 0.5, 2],
      });

      doc.apply({
        id: crypto.randomUUID(),
        seq: 1,
        ts: Date.now(),
        source: "agent",
        type: "add_modifier",
        entityId: boxId,
        modifier: {
          type: "array",
          count: 3,
          offset: [2, 0, 0],
        },
      });

      doc.apply({
        id: crypto.randomUUID(),
        seq: 2,
        ts: Date.now(),
        source: "agent",
        type: "add_modifier",
        entityId: boxId,
        modifier: {
          type: "mirror",
          plane: "xy",
        },
      });

      const box = doc.getEntity(boxId);
      expect(box?.modifiers).toHaveLength(2);
      expect(box?.bounds?.min[2]).toBeLessThan(0);
    });

    it("removes a modifier", () => {
      const boxId = crypto.randomUUID();

      doc.apply({
        id: crypto.randomUUID(),
        seq: 0,
        ts: Date.now(),
        source: "agent",
        type: "create_box",
        entityId: boxId,
        size: [1, 1, 1],
      });

      doc.apply({
        id: crypto.randomUUID(),
        seq: 1,
        ts: Date.now(),
        source: "agent",
        type: "add_modifier",
        entityId: boxId,
        modifier: {
          type: "array",
          count: 3,
          offset: [2, 0, 0],
        },
      });

      doc.apply({
        id: crypto.randomUUID(),
        seq: 2,
        ts: Date.now(),
        source: "agent",
        type: "remove_modifier",
        entityId: boxId,
        index: 0,
      });

      const box = doc.getEntity(boxId);
      expect(box?.modifiers).toHaveLength(0);
    });

    it("updates modifier params", () => {
      const boxId = crypto.randomUUID();

      doc.apply({
        id: crypto.randomUUID(),
        seq: 0,
        ts: Date.now(),
        source: "agent",
        type: "create_box",
        entityId: boxId,
        size: [1, 1, 1],
        center: [0.5, 0.5, 0.5],
      });

      doc.apply({
        id: crypto.randomUUID(),
        seq: 1,
        ts: Date.now(),
        source: "agent",
        type: "add_modifier",
        entityId: boxId,
        modifier: {
          type: "array",
          count: 3,
          offset: [2, 0, 0],
        },
      });

      const before = doc.getEntity(boxId);
      expect(before?.bounds?.max[0]).toBeCloseTo(5, 5);

      doc.apply({
        id: crypto.randomUUID(),
        seq: 2,
        ts: Date.now(),
        source: "agent",
        type: "set_modifier_params",
        entityId: boxId,
        index: 0,
        modifier: {
          type: "array",
          count: 5,
          offset: [1.5, 0, 0],
        },
      });

      const after = doc.getEntity(boxId);
      expect(after?.modifiers?.[0]?.type).toBe("array");
      const arrayMod = after?.modifiers?.[0] as { type: "array"; count: number };
      expect(arrayMod?.count).toBe(5);
    });

    it("adds bevel modifier", () => {
      const boxId = crypto.randomUUID();

      doc.apply({
        id: crypto.randomUUID(),
        seq: 0,
        ts: Date.now(),
        source: "agent",
        type: "create_box",
        entityId: boxId,
        size: [2, 2, 2],
        center: [0, 1, 0],
      });

      doc.apply({
        id: crypto.randomUUID(),
        seq: 1,
        ts: Date.now(),
        source: "agent",
        type: "add_modifier",
        entityId: boxId,
        modifier: {
          type: "bevel",
          width: 0.1,
          segments: 2,
        },
      });

      const box = doc.getEntity(boxId);
      expect(box?.modifiers?.[0]?.type).toBe("bevel");
      expect(box?.bounds?.max[0]).toBeCloseTo(1.1, 5);
    });
  });

  describe("Cross-OS Hash Determinism", () => {
    it("produces consistent hashes", () => {
      const profileId = crypto.randomUUID();
      const meshId = crypto.randomUUID();

      const doc1 = new Document();
      const doc2 = new Document();

      const commands: Command[] = [
        {
          id: "11111111-1111-1111-1111-111111111111",
          seq: 0,
          ts: 1000000000000,
          source: "agent",
          type: "create_profile",
          entityId: profileId,
          profile: {
            start: [0, 0],
            segments: [
              { type: "line", to: [2, 0] },
              { type: "line", to: [2, 2] },
              { type: "line", to: [0, 2] },
              { type: "line", to: [0, 0] },
            ],
          },
        },
        {
          id: "22222222-2222-2222-2222-222222222222",
          seq: 1,
          ts: 1000000000001,
          source: "agent",
          type: "extrude_profile",
          entityId: meshId,
          profileId,
          height: 3,
        },
        {
          id: "33333333-3333-3333-3333-333333333333",
          seq: 2,
          ts: 1000000000002,
          source: "agent",
          type: "add_modifier",
          entityId: meshId,
          modifier: {
            type: "array",
            count: 3,
            offset: [3, 0, 0],
          },
        },
      ];

      for (const cmd of commands) doc1.apply(cmd);
      for (const cmd of commands) doc2.apply(cmd);

      expect(doc1.logHash).toBe(doc2.logHash);
      expect(doc1.geoHash).toBe(doc2.geoHash);

      const hashes = {
        logHash: doc1.logHash,
        geoHash: doc1.geoHash,
      };

      const hashesPath = path.join(__dirname, "..", "..", "..", "test-output", "profiles-hashes.json");
      const dirPath = path.dirname(hashesPath);
      if (!fs.existsSync(dirPath)) {
        fs.mkdirSync(dirPath, { recursive: true });
      }
      fs.writeFileSync(hashesPath, JSON.stringify(hashes, null, 2));

      console.log("Profile hashes:", hashes);
    });
  });
});
