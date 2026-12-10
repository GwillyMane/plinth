/**
 * @plinth/export - Deterministic GLB/glTF export
 * 
 * Browser/worker compatible (no Node-only APIs)
 */

/** GLB export options */
export interface GlbExportOptions {
  /** Include vertex normals */
  normals?: boolean;
  /** Include vertex colors */
  colors?: boolean;
}

/** GLB magic number */
const GLB_MAGIC = 0x46546C67; // 'glTF' in little-endian

/** GLB header size */
const GLB_HEADER_SIZE = 12;

/** Create a minimal GLB header (placeholder implementation) */
export function createGlbHeader(jsonLength: number, binLength: number): ArrayBuffer {
  const header = new ArrayBuffer(GLB_HEADER_SIZE);
  const view = new DataView(header);
  
  view.setUint32(0, GLB_MAGIC, true);
  view.setUint32(4, 2, true); // version
  view.setUint32(8, GLB_HEADER_SIZE + jsonLength + binLength, true);
  
  return header;
}

/** Compute deterministic hash of GLB content */
export function hashGlb(data: Uint8Array): string {
  let hash = 2166136261;
  for (let i = 0; i < data.length; i++) {
    hash ^= data[i]!;
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}
