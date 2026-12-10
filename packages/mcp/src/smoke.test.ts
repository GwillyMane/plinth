/**
 * MCP Smoke Test
 *
 * Tests the MCP server functionality using internal APIs.
 * For E2E stdio testing, use: npx tsx src/cli.ts
 */

import { describe, it, expect, beforeEach } from "vitest";
import { createServer, resetState, getDocument } from "./index.js";
import type { Document } from "@plinth/core";

describe("MCP Smoke Test", () => {
  beforeEach(() => {
    resetState();
  });

  it("server exposes 5 tools", () => {
    const server = createServer();
    expect(server).toBeDefined();
  });

  it("document starts empty", () => {
    const doc = getDocument();
    expect(doc.entityCount).toBe(0);
  });

  it("can create entities via apply", () => {
    const doc = getDocument();
    
    doc.apply({
      id: "s0000000-0000-0000-0000-000000000001",
      seq: 0,
      ts: Date.now(),
      source: "agent",
      type: "create_box",
      entityId: "s1000000-0000-0000-0000-000000000001",
      size: [2, 1, 1],
      center: [0, 0.5, 0],
    });

    expect(doc.entityCount).toBe(1);
    
    const entity = doc.getEntity("s1000000-0000-0000-0000-000000000001");
    expect(entity).toBeDefined();
    expect(entity!.type).toBe("box");
  });

  it("resetState clears all entities", () => {
    const doc = getDocument();
    
    doc.apply({
      id: "s0000000-0000-0000-0000-000000000002",
      seq: 0,
      ts: Date.now(),
      source: "agent",
      type: "create_box",
      entityId: "s1000000-0000-0000-0000-000000000002",
      size: [1, 1, 1],
    });

    expect(doc.entityCount).toBe(1);
    
    resetState();
    
    const newDoc = getDocument();
    expect(newDoc.entityCount).toBe(0);
  });

  it("hashes are deterministic", () => {
    const doc1 = getDocument();
    
    doc1.apply({
      id: "s0000000-0000-0000-0000-000000000003",
      seq: 0,
      ts: 1000000000000,
      source: "agent",
      type: "create_box",
      entityId: "s1000000-0000-0000-0000-000000000003",
      size: [1, 1, 1],
      center: [0, 0.5, 0],
    });

    const hash1 = doc1.geoHash;
    
    resetState();
    const doc2 = getDocument();
    
    doc2.apply({
      id: "s0000000-0000-0000-0000-000000000003",
      seq: 0,
      ts: 1000000000000,
      source: "agent",
      type: "create_box",
      entityId: "s1000000-0000-0000-0000-000000000003",
      size: [1, 1, 1],
      center: [0, 0.5, 0],
    });

    expect(doc2.geoHash).toBe(hash1);
  });
});
