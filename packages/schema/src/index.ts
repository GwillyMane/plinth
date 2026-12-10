/**
 * @plinth/schema - Zod command/result schemas, ids, canonical JSON
 * 
 * Units: meters, Y-up, right-handed coordinate system
 * Browser/worker compatible (no Node-only APIs)
 */

import { z } from "zod";

/** Unique identifier for entities in the document */
export const EntityId = z.string().uuid();
export type EntityId = z.infer<typeof EntityId>;

/** 3D vector in meters, Y-up right-handed */
export const Vec3 = z.tuple([z.number(), z.number(), z.number()]);
export type Vec3 = z.infer<typeof Vec3>;

/** Bounding box */
export const BoundingBox = z.object({
  min: Vec3,
  max: Vec3,
});
export type BoundingBox = z.infer<typeof BoundingBox>;

/** Canonical JSON serialization (sorted keys, no extra whitespace) */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, Object.keys(value as object).sort());
}

/** Create a new entity ID */
export function newEntityId(): EntityId {
  return crypto.randomUUID();
}
