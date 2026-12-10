import { describe, it, expect } from "vitest";
import { EntityId, Vec3, BoundingBox, canonicalJson, newEntityId } from "./index.js";

describe("@plinth/schema", () => {
  it("validates EntityId as UUID", () => {
    const validId = "550e8400-e29b-41d4-a716-446655440000";
    expect(EntityId.safeParse(validId).success).toBe(true);
    expect(EntityId.safeParse("not-a-uuid").success).toBe(false);
  });

  it("validates Vec3 as 3-tuple of numbers", () => {
    expect(Vec3.safeParse([1, 2, 3]).success).toBe(true);
    expect(Vec3.safeParse([1, 2]).success).toBe(false);
    expect(Vec3.safeParse([1, 2, "3"]).success).toBe(false);
  });

  it("validates BoundingBox", () => {
    const bbox = { min: [0, 0, 0], max: [1, 1, 1] };
    expect(BoundingBox.safeParse(bbox).success).toBe(true);
  });

  it("produces canonical JSON with sorted keys", () => {
    const obj = { z: 1, a: 2, m: 3 };
    expect(canonicalJson(obj)).toBe('{"a":2,"m":3,"z":1}');
  });

  it("generates valid entity IDs", () => {
    const id = newEntityId();
    expect(EntityId.safeParse(id).success).toBe(true);
  });
});
