/**
 * @plinth/core/evaluator - Real geometry evaluation using manifold-3d
 *
 * Features:
 * - Evaluates entities to real manifold meshes
 * - Dependency-based caching for incremental updates
 * - Volume, bounds, and mesh data extraction
 * - Explicit memory management
 */

import type { EntityId, Vec3, Quaternion } from "@plinth/schema";
import {
  initManifold,
  createBox,
  createSphere,
  createCylinder,
  createCone,
  createTorus,
  translate,
  rotate,
  scale,
  booleanUnion,
  booleanSubtract,
  booleanIntersect,
  clone,
  getGeometryInfo,
  getMeshData,
  deleteManifold,
  createCrossSection,
  extrude,
  revolve,
  deleteCrossSection,
  mirror,
  type ManifoldHandle,
  type MeshData,
  type GeometryInfo,
} from "@plinth/kernel";

export interface EvaluatedEntity {
  handle: ManifoldHandle | null;
  meshData: MeshData | null;
  info: GeometryInfo | null;
  dependsOn: Set<EntityId>;
  version: number;
}

export interface EntitySpec {
  id: EntityId;
  type:
    | "box"
    | "sphere"
    | "cylinder"
    | "cone"
    | "torus"
    | "group"
    | "mesh"
    | "profile"
    | "extrusion"
    | "revolution";
  transform: {
    position: Vec3;
    rotation: Quaternion;
    scale: Vec3;
  };
  primitiveParams?: Record<string, unknown>;
  booleanOp?: {
    type: "union" | "subtract" | "intersect";
    operands?: EntityId[];
    target?: EntityId;
    tools?: EntityId[];
  };
  sourceProfileId?: EntityId;
  extrudeParams?: {
    height: number;
    taper?: number;
    twist?: number;
  };
  revolveParams?: {
    angle: number;
    segments?: number;
  };
  profileDef?: {
    start: [number, number];
    segments: Array<{
      type: "line" | "arc";
      to: [number, number];
      center?: [number, number];
    }>;
    closed?: boolean;
  };
  modifiers?: Array<{
    type: "array" | "mirror" | "bevel";
    count?: number;
    offset?: Vec3;
    plane?: "xy" | "xz" | "yz";
    merge?: boolean;
    width?: number;
    segments?: number;
  }>;
}

export class GeometryEvaluator {
  private cache = new Map<EntityId, EvaluatedEntity>();
  private globalVersion = 0;
  private initPromise: Promise<void> | null = null;

  /**
   * Initialize the evaluator (loads manifold-3d WASM)
   */
  async init(): Promise<void> {
    if (this.initPromise) {
      return this.initPromise;
    }
    this.initPromise = initManifold().then(() => {});
    return this.initPromise;
  }

  /**
   * Evaluate an entity to real geometry
   */
  async evaluate(spec: EntitySpec): Promise<EvaluatedEntity> {
    await this.init();

    const cached = this.cache.get(spec.id);
    if (cached && cached.version === this.globalVersion) {
      return cached;
    }

    // Clean up old cache entry
    if (cached?.handle) {
      deleteManifold(cached.handle);
    }

    const result = await this.evaluateEntity(spec);
    this.cache.set(spec.id, result);
    return result;
  }

  /**
   * Evaluate an entity and all its dependencies
   */
  async evaluateWithDeps(
    spec: EntitySpec,
    allSpecs: Map<EntityId, EntitySpec>
  ): Promise<EvaluatedEntity> {
    await this.init();

    // Build dependency order
    const order = this.topologicalSort(spec.id, allSpecs);

    for (const id of order) {
      const entitySpec = allSpecs.get(id);
      if (entitySpec) {
        await this.evaluate(entitySpec);
      }
    }

    return this.cache.get(spec.id)!;
  }

  /**
   * Invalidate an entity and its dependents
   */
  invalidate(entityId: EntityId): void {
    const entry = this.cache.get(entityId);
    if (entry?.handle) {
      deleteManifold(entry.handle);
    }
    this.cache.delete(entityId);
    this.globalVersion++;
  }

  /**
   * Clear all cached geometry
   */
  clear(): void {
    for (const entry of this.cache.values()) {
      if (entry.handle) {
        deleteManifold(entry.handle);
      }
    }
    this.cache.clear();
    this.globalVersion++;
  }

  /**
   * Get cached evaluation result
   */
  getCached(entityId: EntityId): EvaluatedEntity | undefined {
    return this.cache.get(entityId);
  }

  private async evaluateEntity(spec: EntitySpec): Promise<EvaluatedEntity> {
    const dependsOn = new Set<EntityId>();

    // Handle groups and profiles - no geometry
    if (spec.type === "group") {
      return {
        handle: null,
        meshData: null,
        info: null,
        dependsOn,
        version: this.globalVersion,
      };
    }

    if (spec.type === "profile") {
      return {
        handle: null,
        meshData: null,
        info: null,
        dependsOn,
        version: this.globalVersion,
      };
    }

    let handle: ManifoldHandle;

    // Create base geometry
    switch (spec.type) {
      case "box": {
        const size = (spec.primitiveParams?.size as Vec3) ?? [1, 1, 1];
        handle = await createBox(size[0], size[1], size[2], true);
        break;
      }

      case "sphere": {
        const radius = (spec.primitiveParams?.radius as number) ?? 0.5;
        const segments = (spec.primitiveParams?.segments as number) ?? 32;
        handle = await createSphere(radius, segments);
        break;
      }

      case "cylinder": {
        const radius = (spec.primitiveParams?.radius as number) ?? 0.5;
        const height = (spec.primitiveParams?.height as number) ?? 1;
        const segments = (spec.primitiveParams?.segments as number) ?? 32;
        handle = await createCylinder(height, radius, radius, segments, true);
        break;
      }

      case "cone": {
        const radiusBottom =
          (spec.primitiveParams?.radiusBottom as number) ?? 0.5;
        const radiusTop = (spec.primitiveParams?.radiusTop as number) ?? 0;
        const height = (spec.primitiveParams?.height as number) ?? 1;
        const segments = (spec.primitiveParams?.segments as number) ?? 32;
        handle = await createCone(
          height,
          radiusBottom,
          radiusTop,
          segments,
          true
        );
        break;
      }

      case "torus": {
        const majorRadius =
          (spec.primitiveParams?.majorRadius as number) ?? 1;
        const minorRadius =
          (spec.primitiveParams?.minorRadius as number) ?? 0.25;
        const majorSegments =
          (spec.primitiveParams?.majorSegments as number) ?? 32;
        const minorSegments =
          (spec.primitiveParams?.minorSegments as number) ?? 16;
        handle = await createTorus(
          majorRadius,
          minorRadius,
          majorSegments,
          minorSegments
        );
        break;
      }

      case "mesh": {
        // Boolean result or imported mesh
        if (spec.booleanOp) {
          handle = await this.evaluateBoolean(spec, dependsOn);
        } else {
          // Empty mesh placeholder
          handle = await createBox(0.001, 0.001, 0.001, true);
        }
        break;
      }

      case "extrusion": {
        handle = await this.evaluateExtrusion(spec, dependsOn);
        break;
      }

      case "revolution": {
        handle = await this.evaluateRevolution(spec, dependsOn);
        break;
      }

      default:
        handle = await createBox(1, 1, 1, true);
    }

    // Apply transform
    handle = this.applyTransform(handle, spec.transform);

    // Apply modifiers
    if (spec.modifiers && spec.modifiers.length > 0) {
      handle = await this.applyModifiers(handle, spec.modifiers);
    }

    const meshData = getMeshData(handle);
    const info = getGeometryInfo(handle);

    return {
      handle,
      meshData,
      info,
      dependsOn,
      version: this.globalVersion,
    };
  }

  private async evaluateBoolean(
    spec: EntitySpec,
    dependsOn: Set<EntityId>
  ): Promise<ManifoldHandle> {
    const op = spec.booleanOp!;

    if (op.type === "subtract") {
      const targetId = op.target!;
      const toolIds = op.tools ?? [];

      dependsOn.add(targetId);
      for (const toolId of toolIds) {
        dependsOn.add(toolId);
      }

      const targetEntry = this.cache.get(targetId);
      if (!targetEntry?.handle) {
        return createBox(0.001, 0.001, 0.001, true);
      }

      let result = clone(targetEntry.handle);

      for (const toolId of toolIds) {
        const toolEntry = this.cache.get(toolId);
        if (toolEntry?.handle) {
          const newResult = booleanSubtract(result, toolEntry.handle);
          deleteManifold(result);
          result = newResult;
        }
      }

      return result;
    } else {
      const operandIds = op.operands ?? [];
      for (const id of operandIds) {
        dependsOn.add(id);
      }

      if (operandIds.length === 0) {
        return createBox(0.001, 0.001, 0.001, true);
      }

      const firstEntry = this.cache.get(operandIds[0]!);
      if (!firstEntry?.handle) {
        return createBox(0.001, 0.001, 0.001, true);
      }

      let result = clone(firstEntry.handle);

      for (let i = 1; i < operandIds.length; i++) {
        const entry = this.cache.get(operandIds[i]!);
        if (entry?.handle) {
          let newResult: ManifoldHandle;
          if (op.type === "union") {
            newResult = booleanUnion(result, entry.handle);
          } else {
            newResult = booleanIntersect(result, entry.handle);
          }
          deleteManifold(result);
          result = newResult;
        }
      }

      return result;
    }
  }

  private async evaluateExtrusion(
    spec: EntitySpec,
    dependsOn: Set<EntityId>
  ): Promise<ManifoldHandle> {
    const sourceId = spec.sourceProfileId;
    if (!sourceId) {
      return createBox(0.001, 0.001, 0.001, true);
    }

    dependsOn.add(sourceId);

    // Get profile from cache or spec
    const sourceEntry = this.cache.get(sourceId);
    const profileSpec = sourceEntry
      ? undefined
      : (spec.primitiveParams?.profileDef as EntitySpec["profileDef"]);
    const profileDef = spec.profileDef ?? profileSpec;

    if (!profileDef) {
      return createBox(0.001, 0.001, 0.001, true);
    }

    const params = spec.extrudeParams ?? { height: 1 };
    const points = this.profileToPoints(profileDef);

    const crossSection = await createCrossSection(points);
    const twistDegrees = params.twist ?? 0;
    const scaleTop: [number, number] = params.taper
      ? [1 - params.taper, 1 - params.taper]
      : [1, 1];

    const result = await extrude(
      crossSection,
      params.height,
      twistDegrees > 0 ? Math.ceil(Math.abs(twistDegrees) / 10) : 0,
      twistDegrees,
      scaleTop
    );

    deleteCrossSection(crossSection);
    return result;
  }

  private async evaluateRevolution(
    spec: EntitySpec,
    dependsOn: Set<EntityId>
  ): Promise<ManifoldHandle> {
    const sourceId = spec.sourceProfileId;
    if (!sourceId) {
      return createBox(0.001, 0.001, 0.001, true);
    }

    dependsOn.add(sourceId);

    const profileDef = spec.profileDef;
    if (!profileDef) {
      return createBox(0.001, 0.001, 0.001, true);
    }

    const params = spec.revolveParams ?? { angle: 360, segments: 32 };
    const points = this.profileToPoints(profileDef);

    const crossSection = await createCrossSection(points);
    const result = await revolve(
      crossSection,
      params.segments ?? 32,
      params.angle
    );

    deleteCrossSection(crossSection);
    return result;
  }

  private profileToPoints(
    profileDef: NonNullable<EntitySpec["profileDef"]>
  ): Array<[number, number]> {
    const points: Array<[number, number]> = [[profileDef.start[0], profileDef.start[1]]];

    for (const seg of profileDef.segments) {
      if (seg.type === "line") {
        points.push([seg.to[0], seg.to[1]]);
      } else if (seg.type === "arc" && seg.center) {
        // Approximate arc with line segments
        const start = points[points.length - 1]!;
        const end = seg.to;
        const center = seg.center;

        const startAngle = Math.atan2(start[1] - center[1], start[0] - center[0]);
        const endAngle = Math.atan2(end[1] - center[1], end[0] - center[0]);
        const radius = Math.sqrt(
          (start[0] - center[0]) ** 2 + (start[1] - center[1]) ** 2
        );

        let deltaAngle = endAngle - startAngle;
        if (deltaAngle > Math.PI) deltaAngle -= 2 * Math.PI;
        if (deltaAngle < -Math.PI) deltaAngle += 2 * Math.PI;

        const arcSegments = Math.max(4, Math.ceil(Math.abs(deltaAngle) * 8));
        for (let i = 1; i <= arcSegments; i++) {
          const t = i / arcSegments;
          const angle = startAngle + t * deltaAngle;
          points.push([
            center[0] + radius * Math.cos(angle),
            center[1] + radius * Math.sin(angle),
          ]);
        }
      }
    }

    return points;
  }

  private applyTransform(
    handle: ManifoldHandle,
    transform: EntitySpec["transform"]
  ): ManifoldHandle {
    let result = handle;

    // Apply scale
    if (
      transform.scale[0] !== 1 ||
      transform.scale[1] !== 1 ||
      transform.scale[2] !== 1
    ) {
      const scaled = scale(
        result,
        transform.scale[0],
        transform.scale[1],
        transform.scale[2]
      );
      if (result !== handle) deleteManifold(result);
      result = scaled;
    }

    // Apply rotation (convert quaternion to Euler)
    const euler = this.quaternionToEuler(transform.rotation);
    if (euler[0] !== 0 || euler[1] !== 0 || euler[2] !== 0) {
      const rotated = rotate(result, euler[0], euler[1], euler[2]);
      if (result !== handle) deleteManifold(result);
      result = rotated;
    }

    // Apply translation
    if (
      transform.position[0] !== 0 ||
      transform.position[1] !== 0 ||
      transform.position[2] !== 0
    ) {
      const translated = translate(
        result,
        transform.position[0],
        transform.position[1],
        transform.position[2]
      );
      if (result !== handle) deleteManifold(result);
      result = translated;
    }

    return result;
  }

  private async applyModifiers(
    handle: ManifoldHandle,
    modifiers: NonNullable<EntitySpec["modifiers"]>
  ): Promise<ManifoldHandle> {
    let result = handle;

    for (const mod of modifiers) {
      switch (mod.type) {
        case "array": {
          const count = mod.count ?? 2;
          const offset = mod.offset ?? [1, 0, 0];
          let combined = clone(result);

          for (let i = 1; i < count; i++) {
            const copy = translate(
              result,
              offset[0] * i,
              offset[1] * i,
              offset[2] * i
            );
            const newCombined = booleanUnion(combined, copy);
            deleteManifold(copy);
            deleteManifold(combined);
            combined = newCombined;
          }

          deleteManifold(result);
          result = combined;
          break;
        }

        case "mirror": {
          const plane = mod.plane ?? "xy";
          let nx = 0,
            ny = 0,
            nz = 0;
          if (plane === "xy") nz = 1;
          else if (plane === "xz") ny = 1;
          else if (plane === "yz") nx = 1;

          const mirrored = mirror(result, nx, ny, nz);

          if (mod.merge !== false) {
            const combined = booleanUnion(result, mirrored);
            deleteManifold(mirrored);
            deleteManifold(result);
            result = combined;
          } else {
            deleteManifold(result);
            result = mirrored;
          }
          break;
        }

        case "bevel": {
          // Real chamfer not fully implemented - would need offset operations
          // For now, return not_implemented marker
          console.warn("Bevel modifier: real chamfer not implemented");
          break;
        }
      }
    }

    return result;
  }

  private quaternionToEuler(q: Quaternion): [number, number, number] {
    const [x, y, z, w] = q;

    // Roll (x-axis rotation)
    const sinr_cosp = 2 * (w * x + y * z);
    const cosr_cosp = 1 - 2 * (x * x + y * y);
    const roll = Math.atan2(sinr_cosp, cosr_cosp);

    // Pitch (y-axis rotation)
    const sinp = 2 * (w * y - z * x);
    let pitch: number;
    if (Math.abs(sinp) >= 1) {
      pitch = (Math.sign(sinp) * Math.PI) / 2;
    } else {
      pitch = Math.asin(sinp);
    }

    // Yaw (z-axis rotation)
    const siny_cosp = 2 * (w * z + x * y);
    const cosy_cosp = 1 - 2 * (y * y + z * z);
    const yaw = Math.atan2(siny_cosp, cosy_cosp);

    // Convert to degrees
    return [
      (roll * 180) / Math.PI,
      (pitch * 180) / Math.PI,
      (yaw * 180) / Math.PI,
    ];
  }

  private topologicalSort(
    rootId: EntityId,
    allSpecs: Map<EntityId, EntitySpec>
  ): EntityId[] {
    const visited = new Set<EntityId>();
    const result: EntityId[] = [];

    const visit = (id: EntityId) => {
      if (visited.has(id)) return;
      visited.add(id);

      const spec = allSpecs.get(id);
      if (!spec) return;

      // Visit dependencies first
      if (spec.booleanOp) {
        if (spec.booleanOp.target) visit(spec.booleanOp.target);
        for (const toolId of spec.booleanOp.tools ?? []) visit(toolId);
        for (const opId of spec.booleanOp.operands ?? []) visit(opId);
      }
      if (spec.sourceProfileId) visit(spec.sourceProfileId);

      result.push(id);
    };

    visit(rootId);
    return result;
  }
}
