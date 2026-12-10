/**
 * @plinth/export - Deterministic GLB/glTF export
 *
 * Browser/worker compatible (no Node-only APIs)
 *
 * Features:
 * - Deterministic output: same document → byte-identical GLB
 * - Cross-OS reproducibility via canonical serialization
 * - Support for meshes, materials, and scene hierarchy
 */

import type { Entity, Document } from "@plinth/core";
import type { EntityId, Vec3, Quaternion, Material as _Material } from "@plinth/schema";

// =============================================================================
// Types
// =============================================================================

/** GLB export options */
export interface GlbExportOptions {
  /** Include vertex normals (default: true) */
  normals?: boolean;
  /** Include vertex colors (default: false) */
  colors?: boolean;
  /** Include materials (default: true) */
  materials?: boolean;
  /** Binary output (GLB) or JSON (glTF) (default: true for GLB) */
  binary?: boolean;
}

/** Export result */
export interface ExportResult {
  data: Uint8Array;
  hash: string;
  byteLength: number;
  format: "glb" | "gltf";
}

// =============================================================================
// Constants
// =============================================================================

/** GLB magic number ('glTF' in little-endian) */
const GLB_MAGIC = 0x46546c67;

/** GLB version */
const GLB_VERSION = 2;

/** GLB header size in bytes */
const GLB_HEADER_SIZE = 12;

/** GLB chunk header size in bytes */
const CHUNK_HEADER_SIZE = 8;

/** JSON chunk type */
const CHUNK_TYPE_JSON = 0x4e4f534a;

/** Binary chunk type */
const CHUNK_TYPE_BIN = 0x004e4942;

// =============================================================================
// Hash Functions
// =============================================================================

/** Compute FNV-1a hash of data */
export function hashGlb(data: Uint8Array): string {
  let hash = 2166136261;
  for (let i = 0; i < data.length; i++) {
    hash ^= data[i]!;
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

// =============================================================================
// glTF JSON Structure
// =============================================================================

interface GltfAsset {
  version: string;
  generator: string;
}

interface GltfScene {
  name?: string;
  nodes: number[];
}

interface GltfNode {
  name?: string;
  mesh?: number;
  children?: number[];
  translation?: [number, number, number];
  rotation?: [number, number, number, number];
  scale?: [number, number, number];
}

interface GltfMesh {
  name?: string;
  primitives: GltfPrimitive[];
}

interface GltfPrimitive {
  attributes: Record<string, number>;
  indices?: number;
  material?: number;
  mode?: number;
}

interface GltfAccessor {
  bufferView: number;
  byteOffset?: number;
  componentType: number;
  count: number;
  type: string;
  min?: number[];
  max?: number[];
}

interface GltfBufferView {
  buffer: number;
  byteOffset: number;
  byteLength: number;
  target?: number;
}

interface GltfBuffer {
  byteLength: number;
  uri?: string;
}

interface GltfMaterial {
  name?: string;
  pbrMetallicRoughness?: {
    baseColorFactor?: [number, number, number, number];
    metallicFactor?: number;
    roughnessFactor?: number;
  };
  emissiveFactor?: [number, number, number];
}

interface GltfRoot {
  asset: GltfAsset;
  scene: number;
  scenes: GltfScene[];
  nodes: GltfNode[];
  meshes: GltfMesh[];
  accessors: GltfAccessor[];
  bufferViews: GltfBufferView[];
  buffers: GltfBuffer[];
  materials?: GltfMaterial[];
}

// =============================================================================
// Primitive Mesh Generation
// =============================================================================

interface MeshData {
  positions: Float32Array;
  indices: Uint32Array;
  normals?: Float32Array;
}

function generateBoxMesh(size: Vec3): MeshData {
  const [w, h, d] = [size[0] / 2, size[1] / 2, size[2] / 2];

  const positions = new Float32Array([
    // Front face
    -w, -h, d, w, -h, d, w, h, d, -w, h, d,
    // Back face
    w, -h, -d, -w, -h, -d, -w, h, -d, w, h, -d,
    // Top face
    -w, h, d, w, h, d, w, h, -d, -w, h, -d,
    // Bottom face
    -w, -h, -d, w, -h, -d, w, -h, d, -w, -h, d,
    // Right face
    w, -h, d, w, -h, -d, w, h, -d, w, h, d,
    // Left face
    -w, -h, -d, -w, -h, d, -w, h, d, -w, h, -d,
  ]);

  const indices = new Uint32Array([
    0, 1, 2, 0, 2, 3, // front
    4, 5, 6, 4, 6, 7, // back
    8, 9, 10, 8, 10, 11, // top
    12, 13, 14, 12, 14, 15, // bottom
    16, 17, 18, 16, 18, 19, // right
    20, 21, 22, 20, 22, 23, // left
  ]);

  const normals = new Float32Array([
    // Front
    0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1,
    // Back
    0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1,
    // Top
    0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0,
    // Bottom
    0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0,
    // Right
    1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0,
    // Left
    -1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0,
  ]);

  return { positions, indices, normals };
}

function generateSphereMesh(radius: number, segments = 32): MeshData {
  const positions: number[] = [];
  const indices: number[] = [];
  const normals: number[] = [];

  const rings = Math.floor(segments / 2);

  for (let ring = 0; ring <= rings; ring++) {
    const phi = (Math.PI * ring) / rings;
    const y = Math.cos(phi) * radius;
    const ringRadius = Math.sin(phi) * radius;

    for (let seg = 0; seg <= segments; seg++) {
      const theta = (2 * Math.PI * seg) / segments;
      const x = Math.cos(theta) * ringRadius;
      const z = Math.sin(theta) * ringRadius;

      positions.push(x, y, z);

      const nx = x / radius;
      const ny = y / radius;
      const nz = z / radius;
      normals.push(nx, ny, nz);
    }
  }

  for (let ring = 0; ring < rings; ring++) {
    for (let seg = 0; seg < segments; seg++) {
      const curr = ring * (segments + 1) + seg;
      const next = curr + segments + 1;

      indices.push(curr, next, curr + 1);
      indices.push(curr + 1, next, next + 1);
    }
  }

  return {
    positions: new Float32Array(positions),
    indices: new Uint32Array(indices),
    normals: new Float32Array(normals),
  };
}

function generateCylinderMesh(
  radius: number,
  height: number,
  segments = 32
): MeshData {
  const positions: number[] = [];
  const indices: number[] = [];
  const normals: number[] = [];

  const halfH = height / 2;

  for (let i = 0; i <= segments; i++) {
    const theta = (2 * Math.PI * i) / segments;
    const x = Math.cos(theta) * radius;
    const z = Math.sin(theta) * radius;

    positions.push(x, halfH, z);
    normals.push(x / radius, 0, z / radius);

    positions.push(x, -halfH, z);
    normals.push(x / radius, 0, z / radius);
  }

  for (let i = 0; i < segments; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;

    indices.push(a, b, c);
    indices.push(b, d, c);
  }

  const topCenterIdx = positions.length / 3;
  positions.push(0, halfH, 0);
  normals.push(0, 1, 0);

  for (let i = 0; i <= segments; i++) {
    const theta = (2 * Math.PI * i) / segments;
    const x = Math.cos(theta) * radius;
    const z = Math.sin(theta) * radius;
    positions.push(x, halfH, z);
    normals.push(0, 1, 0);
  }

  for (let i = 0; i < segments; i++) {
    indices.push(topCenterIdx, topCenterIdx + i + 1, topCenterIdx + i + 2);
  }

  const bottomCenterIdx = positions.length / 3;
  positions.push(0, -halfH, 0);
  normals.push(0, -1, 0);

  for (let i = 0; i <= segments; i++) {
    const theta = (2 * Math.PI * i) / segments;
    const x = Math.cos(theta) * radius;
    const z = Math.sin(theta) * radius;
    positions.push(x, -halfH, z);
    normals.push(0, -1, 0);
  }

  for (let i = 0; i < segments; i++) {
    indices.push(bottomCenterIdx, bottomCenterIdx + i + 2, bottomCenterIdx + i + 1);
  }

  return {
    positions: new Float32Array(positions),
    indices: new Uint32Array(indices),
    normals: new Float32Array(normals),
  };
}

function getMeshForEntity(entity: Entity): MeshData | null {
  if (entity.meshData) {
    return {
      positions: entity.meshData.vertices,
      indices: entity.meshData.indices,
      normals: entity.meshData.normals,
    };
  }

  const params = entity.primitiveParams as Record<string, unknown> | undefined;

  switch (entity.type) {
    case "box": {
      const size = (params?.size as Vec3) ?? [1, 1, 1];
      return generateBoxMesh(size);
    }
    case "sphere": {
      const radius = (params?.radius as number) ?? 0.5;
      const segments = (params?.segments as number) ?? 32;
      return generateSphereMesh(radius, segments);
    }
    case "cylinder": {
      const radius = (params?.radius as number) ?? 0.5;
      const height = (params?.height as number) ?? 1;
      const segments = (params?.segments as number) ?? 32;
      return generateCylinderMesh(radius, height, segments);
    }
    case "group":
      return null;
    default:
      return generateBoxMesh([1, 1, 1]);
  }
}

// =============================================================================
// GLB Export
// =============================================================================

function transformMesh(
  mesh: MeshData,
  position: Vec3,
  _rotation: Quaternion,
  scale: Vec3
): MeshData {
  const positions = new Float32Array(mesh.positions.length);

  for (let i = 0; i < mesh.positions.length; i += 3) {
    positions[i] = mesh.positions[i]! * scale[0] + position[0];
    positions[i + 1] = mesh.positions[i + 1]! * scale[1] + position[1];
    positions[i + 2] = mesh.positions[i + 2]! * scale[2] + position[2];
  }

  return {
    positions,
    indices: mesh.indices,
    normals: mesh.normals,
  };
}

function computeBounds(positions: Float32Array): { min: Vec3; max: Vec3 } {
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];

  for (let i = 0; i < positions.length; i += 3) {
    min[0] = Math.min(min[0], positions[i]!);
    min[1] = Math.min(min[1], positions[i + 1]!);
    min[2] = Math.min(min[2], positions[i + 2]!);
    max[0] = Math.max(max[0], positions[i]!);
    max[1] = Math.max(max[1], positions[i + 1]!);
    max[2] = Math.max(max[2], positions[i + 2]!);
  }

  return { min, max };
}

function canonicalJsonStringify(obj: unknown): string {
  return JSON.stringify(obj, (_, v) => {
    if (v && typeof v === "object" && !Array.isArray(v)) {
      return Object.keys(v)
        .sort()
        .reduce(
          (sorted, key) => {
            sorted[key] = (v as Record<string, unknown>)[key];
            return sorted;
          },
          {} as Record<string, unknown>
        );
    }
    return v;
  });
}

function padToMultipleOf4(length: number): number {
  return (length + 3) & ~3;
}

/** Export document to GLB format */
export function exportToGlb(
  doc: Document,
  options: GlbExportOptions = {}
): ExportResult {
  const entities = doc.getAllEntities();
  return exportEntitiesToGlb(entities, options);
}

/** Export entities directly to GLB format */
export function exportEntitiesToGlb(
  entities: Map<EntityId, Entity>,
  options: GlbExportOptions = {}
): ExportResult {
  const includeNormals = options.normals ?? true;
  const includeMaterials = options.materials ?? true;

  const sortedEntities = [...entities.entries()].sort(([a], [b]) =>
    a.localeCompare(b)
  );

  const meshes: MeshData[] = [];
  const nodes: GltfNode[] = [];
  const gltfMeshes: GltfMesh[] = [];
  const materials: GltfMaterial[] = [];
  const materialMap = new Map<string, number>();

  let _totalPositionBytes = 0;
  let _totalIndexBytes = 0;
  let _totalNormalBytes = 0;

  for (const [id, entity] of sortedEntities) {
    if (entity.type === "group") continue;

    const baseMesh = getMeshForEntity(entity);
    if (!baseMesh) continue;

    const mesh = transformMesh(
      baseMesh,
      entity.transform.position,
      entity.transform.rotation,
      entity.transform.scale
    );

    meshes.push(mesh);

    let materialIdx: number | undefined;
    if (includeMaterials && entity.material) {
      const matKey = canonicalJsonStringify(entity.material);
      if (materialMap.has(matKey)) {
        materialIdx = materialMap.get(matKey);
      } else {
        materialIdx = materials.length;
        materialMap.set(matKey, materialIdx);
        materials.push({
          name: `material_${materialIdx}`,
          pbrMetallicRoughness: {
            baseColorFactor: entity.material.color ?? [1, 1, 1, 1],
            metallicFactor: entity.material.metallic ?? 0,
            roughnessFactor: entity.material.roughness ?? 1,
          },
          emissiveFactor: entity.material.emissive
            ? [
                entity.material.emissive[0],
                entity.material.emissive[1],
                entity.material.emissive[2],
              ]
            : undefined,
        });
      }
    }

    nodes.push({
      name: id,
      mesh: gltfMeshes.length,
    });

    gltfMeshes.push({
      name: `mesh_${id}`,
      primitives: [
        {
          attributes: { POSITION: 0 },
          indices: 1,
          material: materialIdx,
          mode: 4,
        },
      ],
    });

    _totalPositionBytes += mesh.positions.byteLength;
    _totalIndexBytes += mesh.indices.byteLength;
    if (includeNormals && mesh.normals) {
      _totalNormalBytes += mesh.normals.byteLength;
    }
  }

  if (meshes.length === 0) {
    const emptyData = new Uint8Array(0);
    return {
      data: emptyData,
      hash: hashGlb(emptyData),
      byteLength: 0,
      format: "glb",
    };
  }

  const accessors: GltfAccessor[] = [];
  const bufferViews: GltfBufferView[] = [];
  let bufferOffset = 0;

  for (let i = 0; i < meshes.length; i++) {
    const mesh = meshes[i]!;
    const bounds = computeBounds(mesh.positions);

    const posViewIdx = bufferViews.length;
    bufferViews.push({
      buffer: 0,
      byteOffset: bufferOffset,
      byteLength: mesh.positions.byteLength,
      target: 34962,
    });

    gltfMeshes[i]!.primitives[0]!.attributes.POSITION = accessors.length;
    accessors.push({
      bufferView: posViewIdx,
      componentType: 5126,
      count: mesh.positions.length / 3,
      type: "VEC3",
      min: bounds.min,
      max: bounds.max,
    });

    bufferOffset += padToMultipleOf4(mesh.positions.byteLength);

    const idxViewIdx = bufferViews.length;
    bufferViews.push({
      buffer: 0,
      byteOffset: bufferOffset,
      byteLength: mesh.indices.byteLength,
      target: 34963,
    });

    gltfMeshes[i]!.primitives[0]!.indices = accessors.length;
    accessors.push({
      bufferView: idxViewIdx,
      componentType: 5125,
      count: mesh.indices.length,
      type: "SCALAR",
    });

    bufferOffset += padToMultipleOf4(mesh.indices.byteLength);

    if (includeNormals && mesh.normals) {
      const normViewIdx = bufferViews.length;
      bufferViews.push({
        buffer: 0,
        byteOffset: bufferOffset,
        byteLength: mesh.normals.byteLength,
        target: 34962,
      });

      gltfMeshes[i]!.primitives[0]!.attributes.NORMAL = accessors.length;
      accessors.push({
        bufferView: normViewIdx,
        componentType: 5126,
        count: mesh.normals.length / 3,
        type: "VEC3",
      });

      bufferOffset += padToMultipleOf4(mesh.normals.byteLength);
    }
  }

  const totalBinLength = bufferOffset;

  const gltf: GltfRoot = {
    asset: {
      version: "2.0",
      generator: "Plinth Export",
    },
    scene: 0,
    scenes: [
      {
        name: "Scene",
        nodes: nodes.map((_, i) => i),
      },
    ],
    nodes,
    meshes: gltfMeshes,
    accessors,
    bufferViews,
    buffers: [{ byteLength: totalBinLength }],
  };

  if (materials.length > 0) {
    gltf.materials = materials;
  }

  const jsonStr = canonicalJsonStringify(gltf);
  const jsonBytes = new TextEncoder().encode(jsonStr);
  const paddedJsonLength = padToMultipleOf4(jsonBytes.length);

  const totalLength =
    GLB_HEADER_SIZE +
    CHUNK_HEADER_SIZE +
    paddedJsonLength +
    CHUNK_HEADER_SIZE +
    totalBinLength;

  const glb = new ArrayBuffer(totalLength);
  const view = new DataView(glb);
  const bytes = new Uint8Array(glb);

  view.setUint32(0, GLB_MAGIC, true);
  view.setUint32(4, GLB_VERSION, true);
  view.setUint32(8, totalLength, true);

  let offset = GLB_HEADER_SIZE;

  view.setUint32(offset, paddedJsonLength, true);
  view.setUint32(offset + 4, CHUNK_TYPE_JSON, true);
  offset += CHUNK_HEADER_SIZE;

  bytes.set(jsonBytes, offset);
  for (let i = jsonBytes.length; i < paddedJsonLength; i++) {
    bytes[offset + i] = 0x20;
  }
  offset += paddedJsonLength;

  view.setUint32(offset, totalBinLength, true);
  view.setUint32(offset + 4, CHUNK_TYPE_BIN, true);
  offset += CHUNK_HEADER_SIZE;

  for (const mesh of meshes) {
    bytes.set(new Uint8Array(mesh.positions.buffer), offset);
    offset += padToMultipleOf4(mesh.positions.byteLength);

    bytes.set(new Uint8Array(mesh.indices.buffer), offset);
    offset += padToMultipleOf4(mesh.indices.byteLength);

    if (includeNormals && mesh.normals) {
      bytes.set(new Uint8Array(mesh.normals.buffer), offset);
      offset += padToMultipleOf4(mesh.normals.byteLength);
    }
  }

  const result = new Uint8Array(glb);

  return {
    data: result,
    hash: hashGlb(result),
    byteLength: result.length,
    format: "glb",
  };
}

/** Verify two GLB exports are byte-identical */
export function verifyDeterminism(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;

  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }

  return true;
}
