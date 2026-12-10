/**
 * @plinth/kernel/geometry - Real manifold-3d geometry operations
 *
 * Provides a typed wrapper around manifold-3d with:
 * - Explicit memory management (delete() calls)
 * - Deterministic mesh output
 * - Volume and bounds computation
 * - Boolean operations
 * - Transforms
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ManifoldModule = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ManifoldInstance = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type CrossSectionInstance = any;

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface BoundingBox {
  min: Vec3;
  max: Vec3;
}

export interface MeshData {
  vertices: Float32Array;
  indices: Uint32Array;
  normals?: Float32Array;
}

export interface GeometryInfo {
  volume: number;
  surfaceArea: number;
  bounds: BoundingBox;
  triangleCount: number;
  vertexCount: number;
  isManifold: boolean;
}

export interface ManifoldHandle {
  _manifold: ManifoldInstance;
  _module: ManifoldModule;
}

let cachedModule: ManifoldModule | null = null;
let moduleInitPromise: Promise<ManifoldModule> | null = null;

/**
 * Initialize the manifold-3d module (cached singleton)
 */
export async function initManifold(): Promise<ManifoldModule> {
  if (cachedModule) {
    return cachedModule;
  }

  if (moduleInitPromise) {
    return moduleInitPromise;
  }

  moduleInitPromise = (async () => {
    const Module = (await import("manifold-3d")) as {
      default: () => Promise<ManifoldModule>;
    };
    const wasm = await Module.default();
    wasm.setup();
    cachedModule = wasm;
    return wasm;
  })();

  return moduleInitPromise;
}

/**
 * Create a box primitive
 */
export async function createBox(
  sizeX: number,
  sizeY: number,
  sizeZ: number,
  centered = true
): Promise<ManifoldHandle> {
  const wasm = await initManifold();
  const manifold = wasm.Manifold.cube([sizeX, sizeY, sizeZ], centered);
  return { _manifold: manifold, _module: wasm };
}

/**
 * Create a sphere primitive
 */
export async function createSphere(
  radius: number,
  segments = 32
): Promise<ManifoldHandle> {
  const wasm = await initManifold();
  const manifold = wasm.Manifold.sphere(radius, segments);
  return { _manifold: manifold, _module: wasm };
}

/**
 * Create a cylinder primitive
 */
export async function createCylinder(
  height: number,
  radiusBottom: number,
  radiusTop: number,
  segments = 32,
  centered = true
): Promise<ManifoldHandle> {
  const wasm = await initManifold();
  const manifold = wasm.Manifold.cylinder(
    height,
    radiusBottom,
    radiusTop,
    segments,
    centered
  );
  return { _manifold: manifold, _module: wasm };
}

/**
 * Create a cone (cylinder with different radii)
 */
export async function createCone(
  height: number,
  radiusBottom: number,
  radiusTop: number,
  segments = 32,
  centered = true
): Promise<ManifoldHandle> {
  return createCylinder(height, radiusBottom, radiusTop, segments, centered);
}

/**
 * Create a torus
 */
export async function createTorus(
  majorRadius: number,
  minorRadius: number,
  majorSegments = 32,
  minorSegments = 16
): Promise<ManifoldHandle> {
  const wasm = await initManifold();

  // Create torus by revolving a circle
  // First create a circle cross-section
  const circlePoints: Array<[number, number]> = [];
  for (let i = 0; i < minorSegments; i++) {
    const angle = (2 * Math.PI * i) / minorSegments;
    const x = majorRadius + minorRadius * Math.cos(angle);
    const y = minorRadius * Math.sin(angle);
    circlePoints.push([x, y]);
  }

  const crossSection = new wasm.CrossSection([circlePoints], "Positive");
  const manifold = crossSection.revolve(majorSegments);
  crossSection.delete();

  return { _manifold: manifold, _module: wasm };
}

/**
 * Translate a manifold
 */
export function translate(
  handle: ManifoldHandle,
  x: number,
  y: number,
  z: number
): ManifoldHandle {
  const translated = handle._manifold.translate([x, y, z]);
  return { _manifold: translated, _module: handle._module };
}

/**
 * Rotate a manifold (Euler angles in degrees)
 */
export function rotate(
  handle: ManifoldHandle,
  xDeg: number,
  yDeg: number,
  zDeg: number
): ManifoldHandle {
  const rotated = handle._manifold.rotate([xDeg, yDeg, zDeg]);
  return { _manifold: rotated, _module: handle._module };
}

/**
 * Scale a manifold
 */
export function scale(
  handle: ManifoldHandle,
  x: number,
  y: number,
  z: number
): ManifoldHandle {
  const scaled = handle._manifold.scale([x, y, z]);
  return { _manifold: scaled, _module: handle._module };
}

/**
 * Mirror a manifold across a plane through origin
 */
export function mirror(
  handle: ManifoldHandle,
  normalX: number,
  normalY: number,
  normalZ: number
): ManifoldHandle {
  const mirrored = handle._manifold.mirror([normalX, normalY, normalZ]);
  return { _manifold: mirrored, _module: handle._module };
}

/**
 * Boolean union of manifolds
 */
export function booleanUnion(
  a: ManifoldHandle,
  b: ManifoldHandle
): ManifoldHandle {
  const result = a._manifold.add(b._manifold);
  return { _manifold: result, _module: a._module };
}

/**
 * Boolean subtraction (a - b)
 */
export function booleanSubtract(
  a: ManifoldHandle,
  b: ManifoldHandle
): ManifoldHandle {
  const result = a._manifold.subtract(b._manifold);
  return { _manifold: result, _module: a._module };
}

/**
 * Boolean intersection
 */
export function booleanIntersect(
  a: ManifoldHandle,
  b: ManifoldHandle
): ManifoldHandle {
  const result = a._manifold.intersect(b._manifold);
  return { _manifold: result, _module: a._module };
}

/**
 * Clone a manifold (creates independent copy)
 */
export function clone(handle: ManifoldHandle): ManifoldHandle {
  // manifold-3d creates copies on operations, so we do an identity transform
  const cloned = handle._manifold.translate([0, 0, 0]);
  return { _manifold: cloned, _module: handle._module };
}

/**
 * Get geometry info (volume, bounds, etc.)
 */
export function getGeometryInfo(handle: ManifoldHandle): GeometryInfo {
  const manifold = handle._manifold;
  const volume: number = manifold.volume();
  const surfaceArea: number = manifold.surfaceArea();
  const bbox = manifold.boundingBox();
  const mesh = manifold.getMesh();

  const info: GeometryInfo = {
    volume,
    surfaceArea,
    bounds: {
      min: { x: bbox.min[0], y: bbox.min[1], z: bbox.min[2] },
      max: { x: bbox.max[0], y: bbox.max[1], z: bbox.max[2] },
    },
    triangleCount: mesh.numTri,
    vertexCount: mesh.numVert,
    isManifold: manifold.status() === 0,
  };

  return info;
}

/**
 * Get mesh data (vertices and indices)
 */
export function getMeshData(handle: ManifoldHandle): MeshData {
  const mesh = handle._manifold.getMesh();

  const numVerts: number = mesh.numVert;
  const numTri: number = mesh.numTri;
  const numProp: number = mesh.numProp;
  const vertProps: Float32Array = mesh.vertProperties;
  const triVerts: Uint32Array = mesh.triVerts;

  // Extract position data
  const vertices = new Float32Array(numVerts * 3);
  for (let i = 0; i < numVerts; i++) {
    vertices[i * 3] = vertProps[i * numProp]!;
    vertices[i * 3 + 1] = vertProps[i * numProp + 1]!;
    vertices[i * 3 + 2] = vertProps[i * numProp + 2]!;
  }

  // Indices
  const indices = new Uint32Array(numTri * 3);
  for (let i = 0; i < numTri * 3; i++) {
    indices[i] = triVerts[i]!;
  }

  // Compute normals
  const normals = new Float32Array(numVerts * 3);
  const vertexCounts = new Uint32Array(numVerts);

  for (let i = 0; i < numTri; i++) {
    const i0 = indices[i * 3]!;
    const i1 = indices[i * 3 + 1]!;
    const i2 = indices[i * 3 + 2]!;

    const v0x = vertices[i0 * 3]!;
    const v0y = vertices[i0 * 3 + 1]!;
    const v0z = vertices[i0 * 3 + 2]!;
    const v1x = vertices[i1 * 3]!;
    const v1y = vertices[i1 * 3 + 1]!;
    const v1z = vertices[i1 * 3 + 2]!;
    const v2x = vertices[i2 * 3]!;
    const v2y = vertices[i2 * 3 + 1]!;
    const v2z = vertices[i2 * 3 + 2]!;

    const e1x = v1x - v0x;
    const e1y = v1y - v0y;
    const e1z = v1z - v0z;
    const e2x = v2x - v0x;
    const e2y = v2y - v0y;
    const e2z = v2z - v0z;

    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;

    // Update normals for each vertex
    const updateNormal = (idx: number) => {
      const base = idx * 3;
      normals[base] = (normals[base] ?? 0) + nx;
      normals[base + 1] = (normals[base + 1] ?? 0) + ny;
      normals[base + 2] = (normals[base + 2] ?? 0) + nz;
      vertexCounts[idx] = (vertexCounts[idx] ?? 0) + 1;
    };

    updateNormal(i0);
    updateNormal(i1);
    updateNormal(i2);
  }

  // Normalize
  for (let i = 0; i < numVerts; i++) {
    const count = vertexCounts[i] || 1;
    let nx = normals[i * 3]! / count;
    let ny = normals[i * 3 + 1]! / count;
    let nz = normals[i * 3 + 2]! / count;

    const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (len > 0) {
      nx /= len;
      ny /= len;
      nz /= len;
    }

    normals[i * 3] = nx;
    normals[i * 3 + 1] = ny;
    normals[i * 3 + 2] = nz;
  }

  return { vertices, indices, normals };
}

/**
 * Delete a manifold (free WASM memory)
 */
export function deleteManifold(handle: ManifoldHandle): void {
  handle._manifold.delete();
}

/**
 * Create a 2D cross-section from polygon points
 */
export async function createCrossSection(
  points: Array<[number, number]>
): Promise<CrossSectionInstance> {
  const wasm = await initManifold();
  return new wasm.CrossSection([points], "Positive");
}

/**
 * Extrude a cross-section
 */
export async function extrude(
  crossSection: CrossSectionInstance,
  height: number,
  nDivisions = 0,
  twistDegrees = 0,
  scaleTop: [number, number] = [1, 1]
): Promise<ManifoldHandle> {
  const wasm = await initManifold();
  const manifold = crossSection.extrude(
    height,
    nDivisions,
    twistDegrees,
    scaleTop
  );
  return { _manifold: manifold, _module: wasm };
}

/**
 * Revolve a cross-section around Y axis
 */
export async function revolve(
  crossSection: CrossSectionInstance,
  circularSegments = 32,
  revolveDegrees = 360
): Promise<ManifoldHandle> {
  const wasm = await initManifold();
  const manifold = crossSection.revolve(circularSegments, revolveDegrees);
  return { _manifold: manifold, _module: wasm };
}

/**
 * Delete a cross-section
 */
export function deleteCrossSection(crossSection: CrossSectionInstance): void {
  crossSection.delete();
}

/**
 * Compute intersection volume between two manifolds (for interpenetration check)
 */
export function computeIntersectionVolume(
  a: ManifoldHandle,
  b: ManifoldHandle
): number {
  const intersection = booleanIntersect(a, b);
  const volume = intersection._manifold.volume();
  deleteManifold(intersection);
  return volume;
}

/**
 * Compute minimum distance between two manifolds' surfaces
 */
export function computeMinDistance(
  a: ManifoldHandle,
  b: ManifoldHandle
): number {
  const meshA = getMeshData(a);
  const meshB = getMeshData(b);

  let minDist = Infinity;

  // Check vertex to triangle distances
  for (let i = 0; i < meshA.vertices.length; i += 3) {
    const px = meshA.vertices[i]!;
    const py = meshA.vertices[i + 1]!;
    const pz = meshA.vertices[i + 2]!;

    for (let j = 0; j < meshB.indices.length; j += 3) {
      const i0 = meshB.indices[j]! * 3;
      const i1 = meshB.indices[j + 1]! * 3;
      const i2 = meshB.indices[j + 2]! * 3;

      const dist = pointToTriangleDistance(
        px,
        py,
        pz,
        meshB.vertices[i0]!,
        meshB.vertices[i0 + 1]!,
        meshB.vertices[i0 + 2]!,
        meshB.vertices[i1]!,
        meshB.vertices[i1 + 1]!,
        meshB.vertices[i1 + 2]!,
        meshB.vertices[i2]!,
        meshB.vertices[i2 + 1]!,
        meshB.vertices[i2 + 2]!
      );

      minDist = Math.min(minDist, dist);
    }
  }

  // Also check B vertices to A triangles
  for (let i = 0; i < meshB.vertices.length; i += 3) {
    const px = meshB.vertices[i]!;
    const py = meshB.vertices[i + 1]!;
    const pz = meshB.vertices[i + 2]!;

    for (let j = 0; j < meshA.indices.length; j += 3) {
      const i0 = meshA.indices[j]! * 3;
      const i1 = meshA.indices[j + 1]! * 3;
      const i2 = meshA.indices[j + 2]! * 3;

      const dist = pointToTriangleDistance(
        px,
        py,
        pz,
        meshA.vertices[i0]!,
        meshA.vertices[i0 + 1]!,
        meshA.vertices[i0 + 2]!,
        meshA.vertices[i1]!,
        meshA.vertices[i1 + 1]!,
        meshA.vertices[i1 + 2]!,
        meshA.vertices[i2]!,
        meshA.vertices[i2 + 1]!,
        meshA.vertices[i2 + 2]!
      );

      minDist = Math.min(minDist, dist);
    }
  }

  return minDist;
}

/**
 * Point to triangle distance helper
 */
function pointToTriangleDistance(
  px: number,
  py: number,
  pz: number,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  cx: number,
  cy: number,
  cz: number
): number {
  // Vector from A to point
  const pax = px - ax;
  const pay = py - ay;
  const paz = pz - az;

  // Triangle edges
  const abx = bx - ax;
  const aby = by - ay;
  const abz = bz - az;
  const acx = cx - ax;
  const acy = cy - ay;
  const acz = cz - az;

  // Dot products
  const d1 = abx * pax + aby * pay + abz * paz;
  const d2 = acx * pax + acy * pay + acz * paz;
  const d3 = abx * abx + aby * aby + abz * abz;
  const d4 = abx * acx + aby * acy + abz * acz;
  const d5 = acx * acx + acy * acy + acz * acz;

  const denom = d3 * d5 - d4 * d4;
  if (Math.abs(denom) < 1e-12) {
    // Degenerate triangle
    return Math.sqrt(pax * pax + pay * pay + paz * paz);
  }

  let u = (d5 * d1 - d4 * d2) / denom;
  let v = (d3 * d2 - d4 * d1) / denom;

  // Clamp to triangle
  if (u < 0) u = 0;
  if (v < 0) v = 0;
  if (u + v > 1) {
    const t = u + v;
    u /= t;
    v /= t;
  }

  // Closest point on triangle
  const cpx = ax + u * abx + v * acx;
  const cpy = ay + u * aby + v * acy;
  const cpz = az + u * abz + v * acz;

  const dx = px - cpx;
  const dy = py - cpy;
  const dz = pz - cpz;

  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/**
 * Create a manifold from raw mesh data (vertices and indices)
 */
export async function createManifoldFromMesh(
  vertices: Float32Array,
  indices: Uint32Array
): Promise<ManifoldHandle> {
  const wasm = await initManifold();

  const numVert = vertices.length / 3;
  const numTri = indices.length / 3;

  const mesh = new wasm.Mesh({
    numProp: 3,
    vertProperties: vertices,
    triVerts: indices,
  });

  const manifold = new wasm.Manifold(mesh);
  mesh.delete();

  return { _manifold: manifold, _module: wasm };
}

/**
 * Compute intersection volume from raw mesh data
 * Returns the volume of the boolean intersection of two meshes
 */
export async function computeIntersectionVolumeFromMeshes(
  verticesA: Float32Array,
  indicesA: Uint32Array,
  verticesB: Float32Array,
  indicesB: Uint32Array
): Promise<number> {
  const handleA = await createManifoldFromMesh(verticesA, indicesA);
  const handleB = await createManifoldFromMesh(verticesB, indicesB);

  const volume = computeIntersectionVolume(handleA, handleB);

  deleteManifold(handleA);
  deleteManifold(handleB);

  return volume;
}

/**
 * Compute minimum distance between two meshes from raw mesh data
 */
export async function computeMinDistanceFromMeshes(
  verticesA: Float32Array,
  indicesA: Uint32Array,
  verticesB: Float32Array,
  indicesB: Uint32Array
): Promise<number> {
  const handleA = await createManifoldFromMesh(verticesA, indicesA);
  const handleB = await createManifoldFromMesh(verticesB, indicesB);

  const dist = computeMinDistance(handleA, handleB);

  deleteManifold(handleA);
  deleteManifold(handleB);

  return dist;
}

/**
 * Check if mesh is just an AABB box (8 vertices, 12 triangles at AABB corners)
 */
export function isMeshJustAABB(
  meshData: MeshData,
  bounds: BoundingBox
): boolean {
  if (meshData.vertices.length !== 24) return false; // 8 vertices * 3
  if (meshData.indices.length !== 36) return false; // 12 triangles * 3

  const eps = 1e-6;
  const corners = [
    [bounds.min.x, bounds.min.y, bounds.min.z],
    [bounds.min.x, bounds.min.y, bounds.max.z],
    [bounds.min.x, bounds.max.y, bounds.min.z],
    [bounds.min.x, bounds.max.y, bounds.max.z],
    [bounds.max.x, bounds.min.y, bounds.min.z],
    [bounds.max.x, bounds.min.y, bounds.max.z],
    [bounds.max.x, bounds.max.y, bounds.min.z],
    [bounds.max.x, bounds.max.y, bounds.max.z],
  ];

  // Check that all vertices are at AABB corners
  for (let i = 0; i < 8; i++) {
    const vx = meshData.vertices[i * 3]!;
    const vy = meshData.vertices[i * 3 + 1]!;
    const vz = meshData.vertices[i * 3 + 2]!;

    let matchesCorner = false;
    for (const corner of corners) {
      if (
        Math.abs(vx - corner[0]!) < eps &&
        Math.abs(vy - corner[1]!) < eps &&
        Math.abs(vz - corner[2]!) < eps
      ) {
        matchesCorner = true;
        break;
      }
    }

    if (!matchesCorner) return false;
  }

  return true;
}
