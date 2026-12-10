import { describe, it, expect, vi } from "vitest";
import { EventBus, Document } from "./index.js";

describe("@plinth/core", () => {
  describe("EventBus", () => {
    it("emits events to listeners", () => {
      const bus = new EventBus();
      const callback = vi.fn();
      
      bus.on("entity:add", callback);
      bus.emit({ type: "entity:add", timestamp: Date.now() });
      
      expect(callback).toHaveBeenCalledTimes(1);
    });

    it("returns unsubscribe function", () => {
      const bus = new EventBus();
      const callback = vi.fn();
      
      const unsubscribe = bus.on("entity:add", callback);
      unsubscribe();
      bus.emit({ type: "entity:add", timestamp: Date.now() });
      
      expect(callback).not.toHaveBeenCalled();
    });
  });

  describe("Document", () => {
    it("creates checkpoints with hash", () => {
      const doc = new Document();
      const checkpoint = doc.createCheckpoint("abc123");
      
      expect(checkpoint.hash).toBe("abc123");
      expect(doc.getCheckpoints()).toHaveLength(1);
    });

    it("emits checkpoint event", () => {
      const doc = new Document();
      const callback = vi.fn();
      
      doc.bus.on("checkpoint", callback);
      doc.createCheckpoint("test");
      
      expect(callback).toHaveBeenCalledTimes(1);
    });
  });
});
