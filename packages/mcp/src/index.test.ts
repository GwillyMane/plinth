import { describe, it, expect, beforeEach } from "vitest";
import { createServer, resetState, getDocument } from "./index.js";

describe("@plinth/mcp", () => {
  beforeEach(() => {
    resetState();
  });

  it("creates a server", () => {
    const server = createServer();
    expect(server).toBeDefined();
  });

  it("document starts empty", () => {
    const doc = getDocument();
    expect(doc.entityCount).toBe(0);
  });

  it("resetState clears the document", () => {
    const doc = getDocument();
    doc.apply({
      id: "11111111-1111-1111-1111-111111111111",
      seq: 0,
      ts: Date.now(),
      source: "agent",
      type: "create_box",
      entityId: "22222222-2222-2222-2222-222222222222",
      size: [1, 1, 1],
    });

    expect(doc.entityCount).toBe(1);

    resetState();
    const newDoc = getDocument();
    expect(newDoc.entityCount).toBe(0);
  });

  it("document can apply commands", () => {
    const doc = getDocument();

    doc.apply({
      id: "11111111-1111-1111-1111-111111111111",
      seq: 0,
      ts: Date.now(),
      source: "agent",
      type: "create_box",
      entityId: "22222222-2222-2222-2222-222222222222",
      size: [2, 1, 1],
      center: [0, 0.5, 0],
    });

    expect(doc.entityCount).toBe(1);
    
    const entity = doc.getEntity("22222222-2222-2222-2222-222222222222");
    expect(entity).toBeDefined();
    expect(entity!.type).toBe("box");
  });
});
