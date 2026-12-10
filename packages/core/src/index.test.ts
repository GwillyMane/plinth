import { describe, it, expect, vi } from "vitest";
import {
  Document,
  EventBus,
  computeLogHash,
  computeGeoHash,
  computeVertexHash,
  type Entity,
  type Command,
} from "./index.js";
import { newEntityId, newCommandId, canonicalJson as _canonicalJson } from "@plinth/schema";

describe("@plinth/core", () => {
  describe("EventBus", () => {
    it("emits events to listeners", () => {
      const bus = new EventBus();
      const callback = vi.fn();

      bus.on("command:applied", callback);
      bus.emit({ type: "command:applied", timestamp: Date.now() });

      expect(callback).toHaveBeenCalledTimes(1);
    });

    it("returns unsubscribe function", () => {
      const bus = new EventBus();
      const callback = vi.fn();

      const unsubscribe = bus.on("command:applied", callback);
      unsubscribe();
      bus.emit({ type: "command:applied", timestamp: Date.now() });

      expect(callback).not.toHaveBeenCalled();
    });

    it("handles multiple listeners", () => {
      const bus = new EventBus();
      const cb1 = vi.fn();
      const cb2 = vi.fn();

      bus.on("command:applied", cb1);
      bus.on("command:applied", cb2);
      bus.emit({ type: "command:applied", timestamp: Date.now() });

      expect(cb1).toHaveBeenCalledTimes(1);
      expect(cb2).toHaveBeenCalledTimes(1);
    });

    it("clears all listeners", () => {
      const bus = new EventBus();
      const callback = vi.fn();

      bus.on("command:applied", callback);
      bus.clear();
      bus.emit({ type: "command:applied", timestamp: Date.now() });

      expect(callback).not.toHaveBeenCalled();
    });
  });

  describe("Document", () => {
    function makeCommand(
      type: string,
      overrides: Partial<Command> = {}
    ): Command {
      const base = {
        id: newCommandId(),
        seq: 0,
        ts: Date.now(),
        source: "agent" as const,
      };

      switch (type) {
        case "create_box":
          return {
            ...base,
            type: "create_box",
            entityId: newEntityId(),
            size: [1, 1, 1] as [number, number, number],
            ...overrides,
          } as Command;
        case "create_sphere":
          return {
            ...base,
            type: "create_sphere",
            entityId: newEntityId(),
            radius: 0.5,
            ...overrides,
          } as Command;
        case "translate":
          return {
            ...base,
            type: "translate",
            entityId: newEntityId(),
            delta: [1, 0, 0] as [number, number, number],
            ...overrides,
          } as Command;
        case "delete":
          return {
            ...base,
            type: "delete",
            entityIds: [newEntityId()],
            ...overrides,
          } as Command;
        default:
          throw new Error(`Unknown command type: ${type}`);
      }
    }

    it("applies commands and updates entity count", () => {
      const doc = new Document();
      const cmd = makeCommand("create_box");

      doc.apply(cmd);

      expect(doc.entityCount).toBe(1);
    });

    it("creates entities with correct properties", () => {
      const doc = new Document();
      const entityId = newEntityId();
      const cmd = makeCommand("create_box", {
        entityId,
        size: [2, 3, 4] as [number, number, number],
        center: [1, 2, 3] as [number, number, number],
      });

      doc.apply(cmd);

      const entity = doc.getEntity(entityId);
      expect(entity).toBeDefined();
      expect(entity!.type).toBe("box");
      expect(entity!.transform.position).toEqual([1, 2, 3]);
      expect(entity!.primitiveParams).toEqual({ size: [2, 3, 4] });
    });

    it("computes bounds for box", () => {
      const doc = new Document();
      const entityId = newEntityId();
      const cmd = makeCommand("create_box", {
        entityId,
        size: [2, 2, 2] as [number, number, number],
        center: [0, 0, 0] as [number, number, number],
      });

      doc.apply(cmd);

      const entity = doc.getEntity(entityId);
      expect(entity!.bounds).toEqual({
        min: [-1, -1, -1],
        max: [1, 1, 1],
      });
    });

    it("applies translate command", () => {
      const doc = new Document();
      const entityId = newEntityId();
      const createCmd = makeCommand("create_box", {
        entityId,
        seq: 0,
      });
      const translateCmd = makeCommand("translate", {
        entityId,
        seq: 1,
        delta: [5, 0, 0] as [number, number, number],
      });

      doc.apply(createCmd);
      doc.apply(translateCmd);

      const entity = doc.getEntity(entityId);
      expect(entity!.transform.position[0]).toBe(5);
    });

    it("applies delete command", () => {
      const doc = new Document();
      const entityId = newEntityId();
      const createCmd = makeCommand("create_box", { entityId, seq: 0 });
      const deleteCmd = makeCommand("delete", {
        entityIds: [entityId],
        seq: 1,
      });

      doc.apply(createCmd);
      expect(doc.entityCount).toBe(1);

      doc.apply(deleteCmd);
      expect(doc.entityCount).toBe(0);
    });

    it("applies batch commands atomically", () => {
      const doc = new Document();
      const commands = [
        makeCommand("create_box", { seq: 0 }),
        makeCommand("create_sphere", { seq: 1 }),
        makeCommand("create_box", { seq: 2 }),
      ];

      doc.applyBatch(commands);

      expect(doc.entityCount).toBe(3);
      expect(doc.seq).toBe(3);
    });

    it("emits command:applied event", () => {
      const doc = new Document();
      const callback = vi.fn();
      doc.bus.on("command:applied", callback);

      doc.apply(makeCommand("create_box"));

      expect(callback).toHaveBeenCalledTimes(1);
    });

    describe("undo/redo", () => {
      it("undoes the last command", () => {
        const doc = new Document();
        const entityId = newEntityId();
        const cmd = makeCommand("create_box", { entityId });

        doc.apply(cmd);
        expect(doc.entityCount).toBe(1);

        const undone = doc.undo();
        expect(undone).toBe(true);
        expect(doc.entityCount).toBe(0);
      });

      it("redoes an undone command", () => {
        const doc = new Document();
        const entityId = newEntityId();
        const cmd = makeCommand("create_box", { entityId });

        doc.apply(cmd);
        doc.undo();
        expect(doc.entityCount).toBe(0);

        const redone = doc.redo();
        expect(redone).toBe(true);
        expect(doc.entityCount).toBe(1);
      });

      it("returns false when nothing to undo", () => {
        const doc = new Document();
        expect(doc.undo()).toBe(false);
      });

      it("returns false when nothing to redo", () => {
        const doc = new Document();
        expect(doc.redo()).toBe(false);
      });

      it("clears redo stack on new command", () => {
        const doc = new Document();
        const cmd1 = makeCommand("create_box", { seq: 0 });
        const cmd2 = makeCommand("create_box", { seq: 1 });

        doc.apply(cmd1);
        doc.undo();
        expect(doc.canRedo()).toBe(true);

        doc.apply(cmd2);
        expect(doc.canRedo()).toBe(false);
      });

      it("canUndo and canRedo report correct state", () => {
        const doc = new Document();
        expect(doc.canUndo()).toBe(false);
        expect(doc.canRedo()).toBe(false);

        doc.apply(makeCommand("create_box"));
        expect(doc.canUndo()).toBe(true);
        expect(doc.canRedo()).toBe(false);

        doc.undo();
        expect(doc.canUndo()).toBe(false);
        expect(doc.canRedo()).toBe(true);
      });

      it("handles multiple undo/redo correctly", () => {
        const doc = new Document();
        const e1 = newEntityId();
        const e2 = newEntityId();
        const e3 = newEntityId();

        doc.apply(makeCommand("create_box", { entityId: e1, seq: 0 }));
        doc.apply(makeCommand("create_box", { entityId: e2, seq: 1 }));
        doc.apply(makeCommand("create_box", { entityId: e3, seq: 2 }));

        expect(doc.entityCount).toBe(3);

        doc.undo();
        expect(doc.entityCount).toBe(2);

        doc.undo();
        expect(doc.entityCount).toBe(1);

        doc.redo();
        expect(doc.entityCount).toBe(2);

        doc.redo();
        expect(doc.entityCount).toBe(3);
      });

      it("emits undo/redo events", () => {
        const doc = new Document();
        const undoCallback = vi.fn();
        const redoCallback = vi.fn();
        doc.bus.on("command:undone", undoCallback);
        doc.bus.on("command:redone", redoCallback);

        doc.apply(makeCommand("create_box"));
        doc.undo();
        doc.redo();

        expect(undoCallback).toHaveBeenCalledTimes(1);
        expect(redoCallback).toHaveBeenCalledTimes(1);
      });
    });

    describe("checkpoints", () => {
      it("creates checkpoints with current hashes", () => {
        const doc = new Document();
        doc.apply(makeCommand("create_box", { seq: 0 }));

        const checkpoint = doc.createCheckpoint("Before changes");

        expect(checkpoint.name).toBe("Before changes");
        expect(checkpoint.logHash).toBe(doc.logHash);
        expect(checkpoint.geoHash).toBe(doc.geoHash);
        expect(checkpoint.seq).toBe(doc.seq);
      });

      it("stores checkpoints", () => {
        const doc = new Document();
        doc.createCheckpoint("CP1");
        doc.apply(makeCommand("create_box", { seq: 0 }));
        doc.createCheckpoint("CP2");

        const checkpoints = doc.getCheckpoints();
        expect(checkpoints).toHaveLength(2);
        expect(checkpoints[0]!.name).toBe("CP1");
        expect(checkpoints[1]!.name).toBe("CP2");
      });

      it("restores to checkpoint", () => {
        const doc = new Document();
        const e1 = newEntityId();
        doc.apply(makeCommand("create_box", { entityId: e1, seq: 0 }));
        const cp = doc.createCheckpoint("After first box");
        const originalHash = doc.geoHash;

        doc.apply(makeCommand("create_box", { seq: 1 }));
        doc.apply(makeCommand("create_box", { seq: 2 }));
        expect(doc.entityCount).toBe(3);

        const restored = doc.restoreCheckpoint(cp.id);
        expect(restored).toBe(true);
        expect(doc.entityCount).toBe(1);
        expect(doc.geoHash).toBe(originalHash);
      });

      it("returns false for unknown checkpoint", () => {
        const doc = new Document();
        expect(doc.restoreCheckpoint("unknown-id")).toBe(false);
      });

      it("emits checkpoint event", () => {
        const doc = new Document();
        const callback = vi.fn();
        doc.bus.on("checkpoint:created", callback);

        doc.createCheckpoint("Test");

        expect(callback).toHaveBeenCalledTimes(1);
      });
    });

    describe("hashes", () => {
      it("computes logHash from command log", () => {
        const doc = new Document();
        expect(doc.logHash).toBe("00000000");

        doc.apply(makeCommand("create_box", { seq: 0 }));
        expect(doc.logHash).not.toBe("00000000");
      });

      it("computes geoHash from entities", () => {
        const doc = new Document();
        expect(doc.geoHash).toBe("00000000");

        doc.apply(makeCommand("create_box", { seq: 0 }));
        expect(doc.geoHash).not.toBe("00000000");
      });

      it("produces different hashes for different states", () => {
        const doc1 = new Document();
        const doc2 = new Document();

        doc1.apply(
          makeCommand("create_box", {
            entityId: "11111111-1111-1111-1111-111111111111",
            seq: 0,
          })
        );
        doc2.apply(
          makeCommand("create_sphere", {
            entityId: "22222222-2222-2222-2222-222222222222",
            seq: 0,
          })
        );

        expect(doc1.geoHash).not.toBe(doc2.geoHash);
      });

      it("updates hashes on undo", () => {
        const doc = new Document();
        const _initialLogHash = doc.logHash;
        const initialGeoHash = doc.geoHash;

        doc.apply(makeCommand("create_box", { seq: 0 }));
        const afterApplyLogHash = doc.logHash;
        const _afterApplyGeoHash = doc.geoHash;

        doc.undo();

        expect(doc.logHash).not.toBe(afterApplyLogHash);
        expect(doc.geoHash).toBe(initialGeoHash);
      });
    });

    describe("reset", () => {
      it("clears all state", () => {
        const doc = new Document();
        doc.apply(makeCommand("create_box", { seq: 0 }));
        doc.createCheckpoint("Test");

        doc.reset();

        expect(doc.entityCount).toBe(0);
        expect(doc.getCheckpoints()).toHaveLength(0);
        expect(doc.logHash).toBe("00000000");
        expect(doc.geoHash).toBe("00000000");
        expect(doc.seq).toBe(0);
      });

      it("emits reset event", () => {
        const doc = new Document();
        const callback = vi.fn();
        doc.bus.on("document:reset", callback);

        doc.reset();

        expect(callback).toHaveBeenCalledTimes(1);
      });
    });

    describe("snapshot", () => {
      it("creates immutable snapshot", () => {
        const doc = new Document();
        const entityId = newEntityId();
        doc.apply(makeCommand("create_box", { entityId, seq: 0 }));

        const snapshot = doc.snapshot();

        doc.apply(makeCommand("create_box", { seq: 1 }));

        expect(snapshot.entities.size).toBe(1);
        expect(doc.entityCount).toBe(2);
      });
    });

    describe("static replay", () => {
      it("replays command log and returns hashes", () => {
        const doc = new Document();
        const commands = [
          makeCommand("create_box", {
            entityId: "11111111-1111-1111-1111-111111111111",
            seq: 0,
          }),
          makeCommand("create_sphere", {
            entityId: "22222222-2222-2222-2222-222222222222",
            seq: 1,
          }),
        ];

        for (const cmd of commands) {
          doc.apply(cmd);
        }

        const replay = Document.replay(commands);

        expect(replay.logHash).toBe(doc.logHash);
        expect(replay.geoHash).toBe(doc.geoHash);
      });
    });
  });

  describe("Hash Functions", () => {
    describe("computeLogHash", () => {
      it("returns zero hash for empty log", () => {
        expect(computeLogHash([])).toBe("00000000");
      });

      it("produces consistent hash for same commands", () => {
        const commands = [
          {
            id: "11111111-1111-1111-1111-111111111111",
            seq: 0,
            ts: 1000,
            source: "agent" as const,
            type: "create_box" as const,
            entityId: "22222222-2222-2222-2222-222222222222",
            size: [1, 1, 1] as [number, number, number],
          },
        ];

        const hash1 = computeLogHash(commands);
        const hash2 = computeLogHash(commands);

        expect(hash1).toBe(hash2);
      });

      it("produces different hash for different commands", () => {
        const cmd1 = [
          {
            id: "11111111-1111-1111-1111-111111111111",
            seq: 0,
            ts: 1000,
            source: "agent" as const,
            type: "create_box" as const,
            entityId: "22222222-2222-2222-2222-222222222222",
            size: [1, 1, 1] as [number, number, number],
          },
        ];

        const cmd2 = [
          {
            id: "11111111-1111-1111-1111-111111111111",
            seq: 0,
            ts: 1000,
            source: "agent" as const,
            type: "create_box" as const,
            entityId: "22222222-2222-2222-2222-222222222222",
            size: [2, 2, 2] as [number, number, number],
          },
        ];

        expect(computeLogHash(cmd1)).not.toBe(computeLogHash(cmd2));
      });
    });

    describe("computeGeoHash", () => {
      it("returns zero hash for empty entities", () => {
        expect(computeGeoHash(new Map())).toBe("00000000");
      });

      it("produces consistent hash for same entities", () => {
        const entities = new Map<string, Entity>([
          [
            "entity1",
            {
              id: "entity1",
              type: "box",
              transform: {
                position: [1, 2, 3],
                rotation: [0, 0, 0, 1],
                scale: [1, 1, 1],
              },
            },
          ],
        ]);

        const hash1 = computeGeoHash(entities);
        const hash2 = computeGeoHash(entities);

        expect(hash1).toBe(hash2);
      });

      it("quantizes to 1 µm precision", () => {
        const entities1 = new Map<string, Entity>([
          [
            "entity1",
            {
              id: "entity1",
              type: "box",
              transform: {
                position: [1.0000001, 2, 3],
                rotation: [0, 0, 0, 1],
                scale: [1, 1, 1],
              },
            },
          ],
        ]);

        const entities2 = new Map<string, Entity>([
          [
            "entity1",
            {
              id: "entity1",
              type: "box",
              transform: {
                position: [1.0000002, 2, 3],
                rotation: [0, 0, 0, 1],
                scale: [1, 1, 1],
              },
            },
          ],
        ]);

        expect(computeGeoHash(entities1)).toBe(computeGeoHash(entities2));
      });

      it("detects differences above 1 µm", () => {
        const entities1 = new Map<string, Entity>([
          [
            "entity1",
            {
              id: "entity1",
              type: "box",
              transform: {
                position: [1.000001, 2, 3],
                rotation: [0, 0, 0, 1],
                scale: [1, 1, 1],
              },
            },
          ],
        ]);

        const entities2 = new Map<string, Entity>([
          [
            "entity1",
            {
              id: "entity1",
              type: "box",
              transform: {
                position: [1.000003, 2, 3],
                rotation: [0, 0, 0, 1],
                scale: [1, 1, 1],
              },
            },
          ],
        ]);

        expect(computeGeoHash(entities1)).not.toBe(computeGeoHash(entities2));
      });
    });

    describe("computeVertexHash", () => {
      it("produces consistent hash for same vertices", () => {
        const vertices = new Float32Array([1, 2, 3, 4, 5, 6]);

        const hash1 = computeVertexHash(vertices);
        const hash2 = computeVertexHash(vertices);

        expect(hash1).toBe(hash2);
      });

      it("quantizes to 1 µm", () => {
        const v1 = new Float32Array([1.0000001, 2, 3]);
        const v2 = new Float32Array([1.0000002, 2, 3]);

        expect(computeVertexHash(v1)).toBe(computeVertexHash(v2));
      });
    });
  });

  describe("Determinism", () => {
    it("replay produces identical hashes", () => {
      const entityId1 = "11111111-1111-1111-1111-111111111111";
      const entityId2 = "22222222-2222-2222-2222-222222222222";
      const entityId3 = "33333333-3333-3333-3333-333333333333";

      const commands: Command[] = [
        {
          id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
          seq: 0,
          ts: 1000,
          source: "agent",
          type: "create_box",
          entityId: entityId1,
          size: [1, 2, 3],
          center: [0, 0, 0],
        },
        {
          id: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
          seq: 1,
          ts: 1001,
          source: "human",
          type: "create_sphere",
          entityId: entityId2,
          radius: 0.5,
          center: [5, 0, 0],
        },
        {
          id: "cccccccc-cccc-cccc-cccc-cccccccccccc",
          seq: 2,
          ts: 1002,
          source: "agent",
          type: "translate",
          entityId: entityId1,
          delta: [10, 0, 0],
        },
        {
          id: "dddddddd-dddd-dddd-dddd-dddddddddddd",
          seq: 3,
          ts: 1003,
          source: "agent",
          type: "clone",
          sourceId: entityId1,
          entityId: entityId3,
          offset: [0, 5, 0],
        },
      ];

      const doc1 = new Document();
      const doc2 = new Document();

      for (const cmd of commands) {
        doc1.apply(cmd);
      }

      for (const cmd of commands) {
        doc2.apply(cmd);
      }

      expect(doc1.logHash).toBe(doc2.logHash);
      expect(doc1.geoHash).toBe(doc2.geoHash);
    });

    it("static replay matches live document", () => {
      const commands: Command[] = [
        {
          id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
          seq: 0,
          ts: 1000,
          source: "agent",
          type: "create_box",
          entityId: "11111111-1111-1111-1111-111111111111",
          size: [2, 2, 2],
        },
        {
          id: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
          seq: 1,
          ts: 1001,
          source: "agent",
          type: "translate",
          entityId: "11111111-1111-1111-1111-111111111111",
          delta: [1, 2, 3],
        },
      ];

      const doc = new Document();
      for (const cmd of commands) {
        doc.apply(cmd);
      }

      const replay = Document.replay(commands);

      expect(replay.logHash).toBe(doc.logHash);
      expect(replay.geoHash).toBe(doc.geoHash);
    });

    it("undo/redo preserves determinism", () => {
      const commands: Command[] = [
        {
          id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
          seq: 0,
          ts: 1000,
          source: "agent",
          type: "create_box",
          entityId: "11111111-1111-1111-1111-111111111111",
          size: [1, 1, 1],
        },
        {
          id: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
          seq: 1,
          ts: 1001,
          source: "agent",
          type: "create_box",
          entityId: "22222222-2222-2222-2222-222222222222",
          size: [2, 2, 2],
        },
      ];

      const doc = new Document();
      for (const cmd of commands) {
        doc.apply(cmd);
      }

      const afterBothHash = doc.geoHash;

      doc.undo();
      doc.undo();

      for (const _cmd of commands) {
        doc.redo();
      }

      expect(doc.geoHash).toBe(afterBothHash);
    });
  });
});
