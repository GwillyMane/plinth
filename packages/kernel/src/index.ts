/**
 * @plinth/kernel - Manifold-3d wrapper for geometry operations
 *
 * Units: meters, Y-up, right-handed coordinate system
 * Browser/worker compatible (no Node-only APIs in core exports)
 */

export interface GeometryResult {
  volume: number;
  triangleCount: number;
  boundingBox: {
    min: [number, number, number];
    max: [number, number, number];
  };
}

export interface MeshData {
  vertices: Float32Array;
  indices: Uint32Array;
}

export * from "./geometry.js";

/** Hash mesh vertices for determinism checking (quantized to 1 µm) */
export function hashMeshVertices(vertices: Float32Array): string {
  const quantized = new Int32Array(vertices.length);
  for (let i = 0; i < vertices.length; i++) {
    // Quantize to 1 micrometer (1e-6 meters)
    quantized[i] = Math.round(vertices[i]! * 1_000_000);
  }
  
  // Simple hash using FNV-1a
  let hash = 2166136261;
  const bytes = new Uint8Array(quantized.buffer);
  for (let i = 0; i < bytes.length; i++) {
    hash ^= bytes[i]!;
    hash = Math.imul(hash, 16777619);
  }
  
  return (hash >>> 0).toString(16).padStart(8, "0");
}
