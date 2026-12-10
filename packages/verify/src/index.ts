/**
 * @plinth/verify - Verification checks for geometry and document integrity
 *
 * Browser/worker compatible (no Node-only APIs)
 *
 * Checks:
 * - manifold: mesh is manifold/watertight
 * - degenerate: no degenerate triangles (zero area)
 * - floating: no disconnected/floating entities
 * - contact_gap: entities that should touch have proper contact
 * - interpenetration: no unintended intersections (uses real mesh intersection volume)
 * - scale: entities are at realistic scales
 * - ground: entities are not below ground plane
 * - boolean_noop: boolean operations actually affect the target (uses real volume delta)
 * - names: entities have valid, unique names
 * - real_geometry: entities have real mesh data (CI guard)
 */

import type { Entity, Document } from "@plinth/core";
import type { EntityId, Vec3, Command } from "@plinth/schema";
import {
  computeIntersectionVolumeFromMeshes,
  computeMinDistanceFromMeshes,
} from "@plinth/kernel";

/** Track whether AABB fallback was used (for CI guard) */
let aabbFallbackUsed = false;
let aabbFallbackReason = "";

/** Reset AABB fallback tracking */
export function resetAabbFallbackTracking(): void {
  aabbFallbackUsed = false;
  aabbFallbackReason = "";
}

/** Check if AABB fallback was used */
export function wasAabbFallbackUsed(): { used: boolean; reason: string } {
  return { used: aabbFallbackUsed, reason: aabbFallbackReason };
}

/** Mark that AABB fallback was used */
function markAabbFallback(reason: string): void {
  aabbFallbackUsed = true;
  aabbFallbackReason = reason;
}

// =============================================================================
// Types
// =============================================================================

/** Severity levels for findings */
export type Severity = "error" | "warning" | "info";

/** Check types */
export type CheckType =
  | "manifold"
  | "degenerate"
  | "floating"
  | "contact_gap"
  | "interpenetration"
  | "scale"
  | "ground"
  | "boolean_noop"
  | "names"
  | "constraint_violated"
  | "real_geometry";

/** A verification finding */
export interface Finding {
  check: CheckType;
  entityId: EntityId;
  severity: Severity;
  message: string;
  suggestedFix?: Command;
}

/** Verification result */
export interface VerifyResult {
  passed: boolean;
  findings: Finding[];
  checksRun: CheckType[];
}

/** Check configuration */
export interface CheckConfig {
  /** Ground plane Y coordinate (default: 0) */
  groundY?: number;
  /** Minimum entity size in meters (default: 0.001 = 1mm) */
  minScale?: number;
  /** Maximum entity size in meters (default: 1000 = 1km) */
  maxScale?: number;
  /** Contact gap tolerance in meters (default: 0.001 = 1mm) */
  contactTolerance?: number;
  /** Checks to run (default: all) */
  checks?: CheckType[];
}

/** 3D bounding box */
export interface BoundingBox {
  min: Vec3;
  max: Vec3;
}

// =============================================================================
// Helper Functions
// =============================================================================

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
    a.min[0] <= b.max[0] &&
    a.max[0] >= b.min[0] &&
    a.min[1] <= b.max[1] &&
    a.max[1] >= b.min[1] &&
    a.min[2] <= b.max[2] &&
    a.max[2] >= b.min[2]
  );
}

/** Compute bounding box size */
function bboxSize(bbox: BoundingBox): Vec3 {
  return [
    bbox.max[0] - bbox.min[0],
    bbox.max[1] - bbox.min[1],
    bbox.max[2] - bbox.min[2],
  ];
}

/** Compute bounding box center */
function bboxCenter(bbox: BoundingBox): Vec3 {
  return [
    (bbox.min[0] + bbox.max[0]) / 2,
    (bbox.min[1] + bbox.max[1]) / 2,
    (bbox.min[2] + bbox.max[2]) / 2,
  ];
}

/** Distance between two points */
function distance(a: Vec3, b: Vec3): number {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  const dz = a[2] - b[2];
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/** Check if a point is inside a bounding box */
function _pointInBbox(point: Vec3, bbox: BoundingBox, tolerance = 0): boolean {
  return (
    point[0] >= bbox.min[0] - tolerance &&
    point[0] <= bbox.max[0] + tolerance &&
    point[1] >= bbox.min[1] - tolerance &&
    point[1] <= bbox.max[1] + tolerance &&
    point[2] >= bbox.min[2] - tolerance &&
    point[2] <= bbox.max[2] + tolerance
  );
}

/** Create a translate command to fix position */
function createTranslateFixCommand(
  entityId: EntityId,
  delta: Vec3,
  seq: number
): Command {
  return {
    id: crypto.randomUUID(),
    seq,
    ts: Date.now(),
    source: "agent",
    type: "translate",
    entityId,
    delta,
  };
}

/** Create a delete command */
function _createDeleteFixCommand(
  entityIds: EntityId[],
  seq: number
): Command {
  return {
    id: crypto.randomUUID(),
    seq,
    ts: Date.now(),
    source: "agent",
    type: "delete",
    entityIds,
  };
}

// =============================================================================
// Individual Checks
// =============================================================================

/** Check for manifold/watertight meshes */
function checkManifold(entity: Entity): Finding | null {
  if (!entity.meshData) return null;

  const { vertices: _vertices, indices } = entity.meshData;
  if (indices.length % 3 !== 0) {
    return {
      check: "manifold",
      entityId: entity.id,
      severity: "error",
      message: "Mesh has non-triangular faces",
    };
  }

  const edgeCount = new Map<string, number>();
  for (let i = 0; i < indices.length; i += 3) {
    const i0 = indices[i]!;
    const i1 = indices[i + 1]!;
    const i2 = indices[i + 2]!;

    const edges = [
      [Math.min(i0, i1), Math.max(i0, i1)],
      [Math.min(i1, i2), Math.max(i1, i2)],
      [Math.min(i2, i0), Math.max(i2, i0)],
    ];

    for (const [a, b] of edges) {
      const key = `${a}-${b}`;
      edgeCount.set(key, (edgeCount.get(key) ?? 0) + 1);
    }
  }

  for (const [edge, count] of edgeCount) {
    if (count !== 2) {
      return {
        check: "manifold",
        entityId: entity.id,
        severity: "error",
        message: `Non-manifold edge (${count} faces share edge ${edge})`,
      };
    }
  }

  return null;
}

/** Check for degenerate triangles */
function checkDegenerate(entity: Entity): Finding | null {
  if (!entity.meshData) return null;

  const { vertices, indices } = entity.meshData;
  const EPSILON = 1e-10;

  for (let i = 0; i < indices.length; i += 3) {
    const i0 = indices[i]! * 3;
    const i1 = indices[i + 1]! * 3;
    const i2 = indices[i + 2]! * 3;

    const v0: Vec3 = [vertices[i0]!, vertices[i0 + 1]!, vertices[i0 + 2]!];
    const v1: Vec3 = [vertices[i1]!, vertices[i1 + 1]!, vertices[i1 + 2]!];
    const v2: Vec3 = [vertices[i2]!, vertices[i2 + 1]!, vertices[i2 + 2]!];

    const e1: Vec3 = [v1[0] - v0[0], v1[1] - v0[1], v1[2] - v0[2]];
    const e2: Vec3 = [v2[0] - v0[0], v2[1] - v0[1], v2[2] - v0[2]];
    const cross: Vec3 = [
      e1[1] * e2[2] - e1[2] * e2[1],
      e1[2] * e2[0] - e1[0] * e2[2],
      e1[0] * e2[1] - e1[1] * e2[0],
    ];
    const area = Math.sqrt(cross[0] ** 2 + cross[1] ** 2 + cross[2] ** 2) / 2;

    if (area < EPSILON) {
      return {
        check: "degenerate",
        entityId: entity.id,
        severity: "warning",
        message: `Degenerate triangle at face ${i / 3} (area: ${area.toExponential(2)})`,
      };
    }
  }

  return null;
}

/** Check for floating/disconnected entities using real mesh distance when available */
async function checkFloating(
  entity: Entity,
  allEntities: Map<EntityId, Entity>,
  config: CheckConfig,
  skipContactGapEntities = false
): Promise<Finding | null> {
  if (!entity.bounds) return null;
  if (entity.type === "group") return null;

  const groundY = config.groundY ?? 0;
  const tolerance = config.contactTolerance ?? 0.001;

  if (entity.bounds.min[1] > groundY + tolerance) {
    let hasSupport = false;
    let nearestSupportY = groundY;

    for (const [otherId, other] of allEntities) {
      if (otherId === entity.id) continue;
      if (!other.bounds) continue;

      const xOverlap =
        entity.bounds.min[0] < other.bounds.max[0] &&
        entity.bounds.max[0] > other.bounds.min[0];
      const zOverlap =
        entity.bounds.min[2] < other.bounds.max[2] &&
        entity.bounds.max[2] > other.bounds.min[2];

      if (xOverlap && zOverlap) {
        // Check for support using real mesh distance when available
        if (entity.evaluated && other.evaluated && entity.meshData && other.meshData) {
          const meshDist = await computeMeshMinDistance(entity, other);
          if (meshDist !== null && meshDist <= tolerance) {
            hasSupport = true;
            break;
          }
        } else {
          // AABB fallback
          if (
            other.bounds.max[1] >= entity.bounds.min[1] - tolerance &&
            other.bounds.max[1] <= entity.bounds.min[1] + tolerance
          ) {
            markAabbFallback(`floating check for ${entity.id} vs ${otherId}`);
            hasSupport = true;
            break;
          }
        }

        if (other.bounds.max[1] < entity.bounds.min[1] &&
            other.bounds.max[1] > nearestSupportY) {
          nearestSupportY = other.bounds.max[1];
        }
      }
    }

    if (!hasSupport) {
      if (skipContactGapEntities) {
        const contactGapFinding = await checkContactGap(entity, allEntities, config);
        if (contactGapFinding) {
          return null;
        }
      }

      const deltaY = nearestSupportY - entity.bounds.min[1];
      const supportDesc = nearestSupportY === groundY
        ? "ground"
        : `nearest support at Y=${nearestSupportY.toFixed(3)}m`;
      return {
        check: "floating",
        entityId: entity.id,
        severity: "warning",
        message: `Entity is floating ${(entity.bounds.min[1] - nearestSupportY).toFixed(3)}m above ${supportDesc} with no support`,
        suggestedFix: createTranslateFixCommand(entity.id, [0, deltaY, 0], 0),
      };
    }
  }

  return null;
}

/** Contact gap configuration */
const CONTACT_GAP_MIN = 0.01;  // 1cm minimum gap to trigger
const CONTACT_GAP_MAX = 0.25;  // 25cm maximum gap to trigger (avoid false positives for stacked elements)

/** Check for contact gaps using real mesh distance when available */
async function checkContactGap(
  entity: Entity,
  allEntities: Map<EntityId, Entity>,
  config: CheckConfig
): Promise<Finding | null> {
  if (!entity.bounds) return null;

  const tolerance = config.contactTolerance ?? 0.001;

  for (const [otherId, other] of allEntities) {
    if (otherId === entity.id) continue;
    if (!other.bounds) continue;

    const entityCenter = bboxCenter(entity.bounds);
    const otherCenter = bboxCenter(other.bounds);
    const dist = distance(entityCenter, otherCenter);

    const entitySize = bboxSize(entity.bounds);
    const otherSize = bboxSize(other.bounds);
    const maxDim = Math.max(...entitySize, ...otherSize);

    if (dist < maxDim * 2 && !boundingBoxesIntersect(entity.bounds, other.bounds)) {
      let gap: number;

      // Use real mesh distance when available
      if (entity.evaluated && other.evaluated && entity.meshData && other.meshData) {
        const meshGap = await computeMeshMinDistance(entity, other);
        if (meshGap !== null) {
          gap = meshGap;
        } else {
          markAabbFallback(`contact_gap check for ${entity.id} vs ${otherId} - mesh distance failed`);
          gap = computeAabbGap(entity.bounds, other.bounds);
        }
      } else {
        markAabbFallback(`contact_gap check for ${entity.id} vs ${otherId}`);
        gap = computeAabbGap(entity.bounds, other.bounds);
      }

      if (gap > tolerance && gap >= CONTACT_GAP_MIN && gap <= CONTACT_GAP_MAX) {
        const deltaToClose = computeDeltaToClose(entity.bounds, other.bounds);
        return {
          check: "contact_gap",
          entityId: entity.id,
          severity: "warning",
          message: `Gap of ${(gap * 1000).toFixed(1)}mm to nearest surface (${otherId})`,
          suggestedFix: createTranslateFixCommand(entity.id, deltaToClose, 0),
        };
      }
    }
  }

  return null;
}

/** Compute AABB gap between two bounding boxes */
function computeAabbGap(a: BoundingBox, b: BoundingBox): number {
  return Math.min(
    Math.abs(a.min[0] - b.max[0]),
    Math.abs(a.max[0] - b.min[0]),
    Math.abs(a.min[1] - b.max[1]),
    Math.abs(a.max[1] - b.min[1]),
    Math.abs(a.min[2] - b.max[2]),
    Math.abs(a.max[2] - b.min[2])
  );
}

/** Compute delta to close gap between two bounding boxes */
function computeDeltaToClose(entityBbox: BoundingBox, otherBbox: BoundingBox): Vec3 {
  const gaps = [
    { axis: 0 as const, dir: -1, gap: entityBbox.min[0] - otherBbox.max[0] },
    { axis: 0 as const, dir: 1, gap: otherBbox.min[0] - entityBbox.max[0] },
    { axis: 1 as const, dir: -1, gap: entityBbox.min[1] - otherBbox.max[1] },
    { axis: 1 as const, dir: 1, gap: otherBbox.min[1] - entityBbox.max[1] },
    { axis: 2 as const, dir: -1, gap: entityBbox.min[2] - otherBbox.max[2] },
    { axis: 2 as const, dir: 1, gap: otherBbox.min[2] - entityBbox.max[2] },
  ].filter(g => g.gap > 0);

  if (gaps.length === 0) return [0, 0, 0];

  const smallest = gaps.reduce((a, b) => a.gap < b.gap ? a : b);
  const delta: Vec3 = [0, 0, 0];
  delta[smallest.axis] = smallest.dir * smallest.gap;
  return delta;
}

/** Check if entity has a contact_gap finding (for precedence) - async version */
async function hasContactGapFinding(
  entity: Entity,
  allEntities: Map<EntityId, Entity>,
  config: CheckConfig
): Promise<boolean> {
  const finding = await checkContactGap(entity, allEntities, config);
  return finding !== null;
}

/** Compute real mesh intersection volume between two entities using manifold-3d */
async function computeMeshIntersectionVolume(a: Entity, b: Entity): Promise<number | null> {
  if (!a.meshData || !b.meshData || !a.evaluated || !b.evaluated) {
    return null;
  }

  // Quick AABB check to avoid expensive mesh operations
  if (a.bounds && b.bounds && !boundingBoxesIntersect(a.bounds, b.bounds)) {
    return 0;
  }

  // Use real manifold-3d intersection
  const volume = await computeIntersectionVolumeFromMeshes(
    a.meshData.vertices,
    a.meshData.indices,
    b.meshData.vertices,
    b.meshData.indices
  );

  return volume;
}

/** Compute real mesh-to-mesh minimum distance between two entities */
async function computeMeshMinDistance(a: Entity, b: Entity): Promise<number | null> {
  if (!a.meshData || !b.meshData || !a.evaluated || !b.evaluated) {
    return null;
  }

  const dist = await computeMinDistanceFromMeshes(
    a.meshData.vertices,
    a.meshData.indices,
    b.meshData.vertices,
    b.meshData.indices
  );

  return dist;
}

/** Check for interpenetration using real mesh data when available */
async function checkInterpenetration(
  entity: Entity,
  allEntities: Map<EntityId, Entity>,
  config: CheckConfig
): Promise<Finding | null> {
  if (!entity.bounds) return null;
  if (entity.type === "group") return null;

  const tolerance = config.contactTolerance ?? 0.001;
  const volumeTolerance = tolerance * tolerance * tolerance; // 1mm³

  for (const [otherId, other] of allEntities) {
    if (otherId === entity.id) continue;
    if (!other.bounds) continue;
    if (other.type === "group") continue;
    if (entity.parentId === otherId || other.parentId === entity.id) continue;

    // First check AABB intersection
    if (!boundingBoxesIntersect(entity.bounds, other.bounds)) {
      continue;
    }

    // Try to use real mesh intersection volume
    if (entity.evaluated && other.evaluated && entity.meshData && other.meshData) {
      const intersectionVolume = await computeMeshIntersectionVolume(entity, other);
      if (intersectionVolume !== null && intersectionVolume > volumeTolerance) {
        return {
          check: "interpenetration",
          entityId: entity.id,
          severity: "warning",
          message: `Entity interpenetrates with ${otherId} (intersection volume: ${(intersectionVolume * 1e9).toFixed(0)}mm³)`,
        };
      }
    } else {
      // Fall back to AABB overlap check
      markAabbFallback(`interpenetration check for ${entity.id} vs ${otherId}`);

      const overlapX = Math.min(entity.bounds.max[0], other.bounds.max[0]) -
                       Math.max(entity.bounds.min[0], other.bounds.min[0]);
      const overlapY = Math.min(entity.bounds.max[1], other.bounds.max[1]) -
                       Math.max(entity.bounds.min[1], other.bounds.min[1]);
      const overlapZ = Math.min(entity.bounds.max[2], other.bounds.max[2]) -
                       Math.max(entity.bounds.min[2], other.bounds.min[2]);

      if (overlapX > tolerance && overlapY > tolerance && overlapZ > tolerance) {
        return {
          check: "interpenetration",
          entityId: entity.id,
          severity: "warning",
          message: `Entity interpenetrates with ${otherId} (overlap: ${overlapX.toFixed(3)}m x ${overlapY.toFixed(3)}m x ${overlapZ.toFixed(3)}m)`,
        };
      }
    }
  }

  return null;
}

/** Check for unrealistic scales */
function checkScale(entity: Entity, config: CheckConfig): Finding | null {
  if (!entity.bounds) return null;

  const minScale = config.minScale ?? 0.001;
  const maxScale = config.maxScale ?? 1000;

  const size = bboxSize(entity.bounds);
  const maxDim = Math.max(...size);
  const minDim = Math.min(...size.filter(d => d > 0));

  if (maxDim > maxScale) {
    return {
      check: "scale",
      entityId: entity.id,
      severity: "warning",
      message: `Entity is too large (${maxDim.toFixed(1)}m exceeds ${maxScale}m limit)`,
    };
  }

  if (minDim < minScale && minDim > 0) {
    return {
      check: "scale",
      entityId: entity.id,
      severity: "warning",
      message: `Entity dimension is too small (${(minDim * 1000).toFixed(2)}mm below ${minScale * 1000}mm limit)`,
    };
  }

  return null;
}

/** Check for entities below ground plane */
function checkGround(entity: Entity, config: CheckConfig): Finding | null {
  if (!entity.bounds) return null;

  const groundY = config.groundY ?? 0;
  const tolerance = 0.001;

  if (entity.bounds.min[1] < groundY - tolerance) {
    const penetration = groundY - entity.bounds.min[1];
    return {
      check: "ground",
      entityId: entity.id,
      severity: "error",
      message: `Entity penetrates ground plane by ${(penetration * 1000).toFixed(1)}mm`,
      suggestedFix: createTranslateFixCommand(entity.id, [0, penetration, 0], 0),
    };
  }

  return null;
}

/** Context for boolean_noop check */
export interface BooleanContext {
  targetId: EntityId;
  toolIds: EntityId[];
  resultId: EntityId;
  operation: "union" | "subtract" | "intersect";
}

/** Check for boolean operations that don't affect the target using real mesh operations */
async function checkBooleanNoop(
  context: BooleanContext,
  allEntities: Map<EntityId, Entity>,
  config: CheckConfig
): Promise<Finding | null> {
  const target = allEntities.get(context.targetId);
  if (!target?.bounds) return null;

  const tolerance = config.contactTolerance ?? 0.001;
  const volumeTolerance = tolerance * tolerance * tolerance; // 1mm³

  // Check if we have a result entity with real volume
  const result = allEntities.get(context.resultId);
  const hasRealVolumes = target.evaluated && target.volume !== undefined &&
                         result?.evaluated && result.volume !== undefined;

  for (const toolId of context.toolIds) {
    const tool = allEntities.get(toolId);
    if (!tool?.bounds) continue;

    // Try to use real volume delta if available
    if (hasRealVolumes && tool.evaluated && tool.volume !== undefined && tool.meshData && target.meshData) {
      // Compute real intersection volume using manifold-3d
      const intersectionVolume = await computeMeshIntersectionVolume(target, tool) ?? 0;

      if (context.operation === "subtract") {
        // For subtract: intersection volume should be significant
        if (intersectionVolume < volumeTolerance) {
          const targetCenter = bboxCenter(target.bounds);
          const toolCenter = bboxCenter(tool.bounds);
          const dist = distance(targetCenter, toolCenter);

          return {
            check: "boolean_noop",
            entityId: toolId,
            severity: "error",
            message: `Boolean subtract tool has no effect (intersection volume: ${(intersectionVolume * 1e9).toFixed(0)}mm³, tool is ${dist.toFixed(2)}m from target)`,
          };
        }
      }
    } else {
      // Fall back to AABB check
      markAabbFallback(`boolean_noop check for tool ${toolId}`);

      const intersects = boundingBoxesIntersect(target.bounds, tool.bounds);

      if (context.operation === "subtract" && !intersects) {
        const targetCenter = bboxCenter(target.bounds);
        const toolCenter = bboxCenter(tool.bounds);
        const dist = distance(targetCenter, toolCenter);

        const delta: Vec3 = [
          targetCenter[0] - toolCenter[0],
          targetCenter[1] - toolCenter[1],
          targetCenter[2] - toolCenter[2],
        ];

        return {
          check: "boolean_noop",
          entityId: toolId,
          severity: "error",
          message: `Boolean subtract tool is ${dist.toFixed(2)}m away from target and has no effect`,
          suggestedFix: createTranslateFixCommand(toolId, delta, 0),
        };
      }

      if (context.operation === "intersect" && !intersects) {
        return {
          check: "boolean_noop",
          entityId: toolId,
          severity: "error",
          message: `Boolean intersect operand does not overlap with target`,
        };
      }
    }
  }

  return null;
}

/** Names context for name checking */
export interface NamesContext {
  entityNames: Map<EntityId, string>;
}

/** Check for missing or duplicate names */
function checkNames(
  entity: Entity,
  context: NamesContext,
  _config: CheckConfig
): Finding | null {
  const name = context.entityNames.get(entity.id);

  if (!name || name.trim() === "") {
    return {
      check: "names",
      entityId: entity.id,
      severity: "info",
      message: "Entity has no name",
    };
  }

  for (const [otherId, otherName] of context.entityNames) {
    if (otherId !== entity.id && otherName === name) {
      return {
        check: "names",
        entityId: entity.id,
        severity: "warning",
        message: `Duplicate name "${name}" (also used by ${otherId})`,
      };
    }
  }

  return null;
}

/** Constraint context for constraint checking */
export interface ConstraintContext {
  getConstraints: (entityId: EntityId) => Array<{ parentId: EntityId; constraint: { type: string } }>;
}

/** Check for violated constraints */
function checkConstraintViolated(
  entity: Entity,
  allEntities: Map<EntityId, Entity>,
  constraintCtx: ConstraintContext,
  config: CheckConfig
): Finding | null {
  const constraints = constraintCtx.getConstraints(entity.id);
  if (constraints.length === 0) return null;
  if (!entity.bounds) return null;

  const tolerance = config.contactTolerance ?? 0.001;

  for (const { parentId, constraint } of constraints) {
    const parent = allEntities.get(parentId);
    if (!parent?.bounds) continue;

    switch (constraint.type) {
      case "attach": {
        const entityBottom = entity.bounds.min[1];
        const parentTop = parent.bounds.max[1];
        const gap = Math.abs(entityBottom - parentTop);
        if (gap > tolerance) {
          return {
            check: "constraint_violated",
            entityId: entity.id,
            severity: "warning",
            message: `Attach constraint violated: gap of ${(gap * 1000).toFixed(1)}mm to parent ${parentId}`,
          };
        }
        break;
      }

      case "center_on": {
        const entityCenterX = (entity.bounds.min[0] + entity.bounds.max[0]) / 2;
        const entityCenterZ = (entity.bounds.min[2] + entity.bounds.max[2]) / 2;
        const parentCenterX = (parent.bounds.min[0] + parent.bounds.max[0]) / 2;
        const parentCenterZ = (parent.bounds.min[2] + parent.bounds.max[2]) / 2;

        const offsetX = Math.abs(entityCenterX - parentCenterX);
        const offsetZ = Math.abs(entityCenterZ - parentCenterZ);

        if (offsetX > tolerance || offsetZ > tolerance) {
          return {
            check: "constraint_violated",
            entityId: entity.id,
            severity: "warning",
            message: `Center constraint violated: offset of (${offsetX.toFixed(3)}m, ${offsetZ.toFixed(3)}m) from parent ${parentId}`,
          };
        }
        break;
      }
    }
  }

  return null;
}

/** Check that entity has real geometry (CI guard) */
function checkRealGeometry(entity: Entity): Finding | null {
  // Skip types that don't need real geometry
  if (entity.type === "group" || entity.type === "profile") {
    return null;
  }

  if (!entity.evaluated) {
    return {
      check: "real_geometry",
      entityId: entity.id,
      severity: "error",
      message: `Entity lacks real geometry evaluation (evaluated=${entity.evaluated})`,
    };
  }

  if (!entity.meshData || entity.meshData.vertices.length === 0) {
    return {
      check: "real_geometry",
      entityId: entity.id,
      severity: "error",
      message: `Entity has no mesh data after evaluation`,
    };
  }

  if (entity.volume === undefined) {
    return {
      check: "real_geometry",
      entityId: entity.id,
      severity: "error",
      message: `Entity has no computed volume`,
    };
  }

  return null;
}

// =============================================================================
// Main Verify Function
// =============================================================================

/** Default checks to run */
const DEFAULT_CHECKS: CheckType[] = [
  "manifold",
  "degenerate",
  "floating",
  "contact_gap",
  "interpenetration",
  "scale",
  "ground",
  "boolean_noop",
  "names",
  "constraint_violated",
];

/** Verify a document (async for real mesh operations) */
export async function verifyDocument(
  doc: Document,
  config: CheckConfig = {},
  booleanContexts: BooleanContext[] = [],
  namesContext?: NamesContext,
  constraintContext?: ConstraintContext
): Promise<VerifyResult> {
  const checks = config.checks ?? DEFAULT_CHECKS;
  const findings: Finding[] = [];
  const entities = doc.getAllEntities();

  const bothContactGapAndFloating = checks.includes("contact_gap") && checks.includes("floating");

  // Build set of consumed boolean entity IDs - tools and intermediate targets
  // These are consumed by booleans and not visible in render, so skip spatial checks
  const consumedBooleanIds = new Set<string>();
  for (const ctx of booleanContexts) {
    // Tools are always consumed
    for (const toolId of ctx.toolIds) {
      consumedBooleanIds.add(toolId);
    }
    // Targets are consumed when they're not the result (intermediate booleans)
    if (ctx.targetId !== ctx.resultId) {
      consumedBooleanIds.add(ctx.targetId);
    }
  }

  for (const [_id, entity] of entities) {
    // Skip consumed boolean entities for spatial relationship checks
    const isConsumedEntity = consumedBooleanIds.has(entity.id);

    if (checks.includes("manifold")) {
      const finding = checkManifold(entity);
      if (finding) findings.push(finding);
    }

    if (checks.includes("degenerate")) {
      const finding = checkDegenerate(entity);
      if (finding) findings.push(finding);
    }

    // Skip contact_gap for consumed boolean entities
    if (checks.includes("contact_gap") && !isConsumedEntity) {
      const finding = await checkContactGap(entity, entities, config);
      if (finding) findings.push(finding);
    }

    // Skip floating for consumed boolean entities
    if (checks.includes("floating") && !isConsumedEntity) {
      const finding = await checkFloating(entity, entities, config, bothContactGapAndFloating);
      if (finding) findings.push(finding);
    }

    // Skip interpenetration for consumed boolean entities
    if (checks.includes("interpenetration") && !isConsumedEntity) {
      const finding = await checkInterpenetration(entity, entities, config);
      if (finding) findings.push(finding);
    }

    if (checks.includes("scale")) {
      const finding = checkScale(entity, config);
      if (finding) findings.push(finding);
    }

    if (checks.includes("ground")) {
      const finding = checkGround(entity, config);
      if (finding) findings.push(finding);
    }

    if (checks.includes("names") && namesContext) {
      const finding = checkNames(entity, namesContext, config);
      if (finding) findings.push(finding);
    }

    if (checks.includes("constraint_violated") && constraintContext) {
      const finding = checkConstraintViolated(entity, entities, constraintContext, config);
      if (finding) findings.push(finding);
    }

    if (checks.includes("real_geometry")) {
      const finding = checkRealGeometry(entity);
      if (finding) findings.push(finding);
    }
  }

  if (checks.includes("boolean_noop")) {
    for (const context of booleanContexts) {
      const finding = await checkBooleanNoop(context, entities, config);
      if (finding) findings.push(finding);
    }
  }

  const hasErrors = findings.some(f => f.severity === "error");

  return {
    passed: !hasErrors,
    findings,
    checksRun: checks,
  };
}

/** Verify entities directly (without Document) - async for real mesh operations */
export async function verifyEntities(
  entities: Map<EntityId, Entity>,
  config: CheckConfig = {},
  booleanContexts: BooleanContext[] = [],
  namesContext?: NamesContext,
  constraintContext?: ConstraintContext
): Promise<VerifyResult> {
  const checks = config.checks ?? DEFAULT_CHECKS;
  const findings: Finding[] = [];
  const bothContactGapAndFloating = checks.includes("contact_gap") && checks.includes("floating");

  // Build set of consumed boolean entity IDs - tools and intermediate targets
  // These are consumed by booleans and not visible in render, so skip spatial checks
  const consumedBooleanIds = new Set<string>();
  for (const ctx of booleanContexts) {
    // Tools are always consumed
    for (const toolId of ctx.toolIds) {
      consumedBooleanIds.add(toolId);
    }
    // Targets are consumed when they're not the result (intermediate booleans)
    if (ctx.targetId !== ctx.resultId) {
      consumedBooleanIds.add(ctx.targetId);
    }
  }

  for (const [_id, entity] of entities) {
    // Skip consumed boolean entities for spatial relationship checks
    const isConsumedEntity = consumedBooleanIds.has(entity.id);

    if (checks.includes("manifold")) {
      const finding = checkManifold(entity);
      if (finding) findings.push(finding);
    }

    if (checks.includes("degenerate")) {
      const finding = checkDegenerate(entity);
      if (finding) findings.push(finding);
    }

    // Skip contact_gap for consumed boolean entities
    if (checks.includes("contact_gap") && !isConsumedEntity) {
      const finding = await checkContactGap(entity, entities, config);
      if (finding) findings.push(finding);
    }

    // Skip floating for consumed boolean entities
    if (checks.includes("floating") && !isConsumedEntity) {
      const finding = await checkFloating(entity, entities, config, bothContactGapAndFloating);
      if (finding) findings.push(finding);
    }

    // Skip interpenetration for consumed boolean entities
    if (checks.includes("interpenetration") && !isConsumedEntity) {
      const finding = await checkInterpenetration(entity, entities, config);
      if (finding) findings.push(finding);
    }

    if (checks.includes("scale")) {
      const finding = checkScale(entity, config);
      if (finding) findings.push(finding);
    }

    if (checks.includes("ground")) {
      const finding = checkGround(entity, config);
      if (finding) findings.push(finding);
    }

    if (checks.includes("names") && namesContext) {
      const finding = checkNames(entity, namesContext, config);
      if (finding) findings.push(finding);
    }

    if (checks.includes("constraint_violated") && constraintContext) {
      const finding = checkConstraintViolated(entity, entities, constraintContext, config);
      if (finding) findings.push(finding);
    }

    if (checks.includes("real_geometry")) {
      const finding = checkRealGeometry(entity);
      if (finding) findings.push(finding);
    }
  }

  if (checks.includes("boolean_noop")) {
    for (const context of booleanContexts) {
      const finding = await checkBooleanNoop(context, entities, config);
      if (finding) findings.push(finding);
    }
  }

  const hasErrors = findings.some(f => f.severity === "error");

  return {
    passed: !hasErrors,
    findings,
    checksRun: checks,
  };
}

/** Extract suggested fix commands from findings */
export function extractFixCommands(findings: Finding[], startSeq: number): Command[] {
  const commands: Command[] = [];
  let seq = startSeq;

  for (const finding of findings) {
    if (finding.suggestedFix) {
      const fix = { ...finding.suggestedFix, seq };
      commands.push(fix);
      seq++;
    }
  }

  return commands;
}
