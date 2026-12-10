import { describe, it, expect } from "vitest";
import { createGlbHeader, hashGlb } from "./index.js";

describe("@plinth/export", () => {
  it("creates valid GLB header", () => {
    const header = createGlbHeader(100, 200);
    const view = new DataView(header);
    
    expect(view.getUint32(0, true)).toBe(0x46546C67); // 'glTF'
    expect(view.getUint32(4, true)).toBe(2); // version
    expect(view.getUint32(8, true)).toBe(12 + 100 + 200); // total length
  });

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
