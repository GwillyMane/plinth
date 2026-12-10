/**
 * @plinth/verify - Verification utilities for geometry and documents
 * 
 * Browser/worker compatible
 */

/** 3D bounding box */
export interface BoundingBox {
  min: [number, number, number];
  max: [number, number, number];
}

/** Verify bounding box is valid (min <= max for all axes) */
export function isValidBoundingBox(bbox: BoundingBox): boolean {
  return (
    bbox.min[0] <= bbox.max[0] &&
    bbox.min[1] <= bbox.max[1] &&
    bbox.min[2] <= bbox.max[2]
  );
}

/** Check if two bounding boxes intersect */
export function boundingBoxesIntersect(a: BoundingBox, b: BoundingBox): boolean {
  return (
    a.min[0] <= b.max[0] && a.max[0] >= b.min[0] &&
    a.min[1] <= b.max[1] && a.max[1] >= b.min[1] &&
    a.min[2] <= b.max[2] && a.max[2] >= b.min[2]
  );
}

/** Verification result */
export interface VerifyResult {
  valid: boolean;
  errors: string[];
}

/** Verify mesh integrity (placeholder) */
export function verifyMesh(_vertices: Float32Array, _indices: Uint32Array): VerifyResult {
  return { valid: true, errors: [] };
}
