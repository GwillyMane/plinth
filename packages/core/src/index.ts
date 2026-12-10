/**
 * @plinth/core - Event-sourced document model with undo/redo and deterministic replay
 *
 * Browser/worker compatible (no Node-only APIs)
 *
 * Features:
 * - Single serialized command queue shared by agent and human edits
 * - Undo/redo via command log
 * - Named checkpoints
 * - logHash: hash of command log for replay verification
 * - geoHash: hash of geometry state quantized to 1 µm
 * - Real geometry evaluation via manifold-3d
 */

import {
  type Command,
  type EntityId,
  type Vec3,
  type Quaternion,
  type Material,
  type BoundingBox,
  type Constraint,
  type BoxFace,
  canonicalJson,
  IDENTITY_QUATERNION,
  ORIGIN,
  UNIT_SCALE,
} from "@plinth/schema";

import { GeometryEvaluator, type EntitySpec } from "./evaluator.js";

export { GeometryEvaluator } from "./evaluator.js";

/** Error thrown when a command is not implemented */
export class NotImplementedError extends Error {
  constructor(commandType: string) {
    super(`Command '${commandType}' is not implemented`);
    this.name = "NotImplementedError";
  }
}

// =============================================================================
// Types
// =============================================================================

/** Entity transform */
export interface Transform {
  position: Vec3;
  rotation: Quaternion;
  scale: Vec3;
}

/** Constraint instance stored on entity */
export interface EntityConstraint {
  parentId: EntityId;
  constraint: Constraint;
}

/** Entity in the document */
export interface Entity {
  id: EntityId;
  type: "box" | "sphere" | "cylinder" | "cone" | "torus" | "group" | "mesh" | "profile" | "extrusion" | "revolution";
  transform: Transform;
  material?: Material;
  bounds?: BoundingBox;
  parentId?: EntityId;
  children?: EntityId[];
  primitiveParams?: Record<string, unknown>;
  meshData?: {
    vertices: Float32Array;
    indices: Uint32Array;
    normals?: Float32Array;
  };
  name?: string;
  constraints?: EntityConstraint[];
  /** Volume in m³ (computed from real geometry) */
  volume?: number;
  /** Surface area in m² (computed from real geometry) */
  surfaceArea?: number;
  /** Whether entity has been evaluated to real geometry */
  evaluated?: boolean;
  /** Boolean operation that created this entity */
  booleanOp?: {
    type: "union" | "subtract" | "intersect";
    operands?: EntityId[];
    target?: EntityId;
    tools?: EntityId[];
  };
  /** Profile definition for 2D shapes */
  profileDef?: {
    start: [number, number];
    segments: Array<{ type: "line" | "arc"; to: [number, number]; center?: [number, number] }>;
    closed?: boolean;
  };
  /** Source profile for extrusions/revolutions */
  sourceProfileId?: EntityId;
  /** Extrusion parameters */
  extrudeParams?: { height: number; taper?: number; twist?: number };
  /** Revolution parameters */
  revolveParams?: { angle: number; segments?: number };
  /** Modifier stack */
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

/** Checkpoint for undo/redo navigation */
export interface Checkpoint {
  id: EntityId;
  name: string;
  description?: string;
  seq: number;
  timestamp: number;
  logHash: string;
  geoHash: string;
}

/** Event types for the document event bus */
export type DocumentEventType =
  | "command:applied"
  | "command:undone"
  | "command:redone"
  | "checkpoint:created"
  | "document:reset";

/** Event payload for document changes */
export interface DocumentEvent {
  type: DocumentEventType;
  command?: Command;
  checkpoint?: Checkpoint;
  timestamp: number;
}

/** Document state snapshot */
export interface DocumentSnapshot {
  version: number;
  seq: number;
  entities: Map<EntityId, Entity>;
  logHash: string;
  geoHash: string;
}

// =============================================================================
// Hash Functions
// =============================================================================

/**
 * FNV-1a hash of bytes, returning 8-char hex string
 */
function fnv1aHash(bytes: Uint8Array): string {
  let hash = 2166136261;
  for (let i = 0; i < bytes.length; i++) {
    hash ^= bytes[i]!;
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/**
 * Hash a string using FNV-1a
 */
function hashString(str: string): string {
  const encoder = new TextEncoder();
  return fnv1aHash(encoder.encode(str));
}

/**
 * Compute log hash from command sequence.
 * Uses canonical JSON serialization for determinism.
 */
export function computeLogHash(commands: readonly Command[]): string {
  if (commands.length === 0) {
    return "00000000";
  }
  const json = commands.map((cmd) => canonicalJson(cmd)).join("\n");
  return hashString(json);
}

/**
 * Hash geometry state quantized to 1 µm (1e-6 meters).
 * Produces identical hashes across platforms for identical geometry.
 * Includes entity type, primitive parameters, transform, bounds, and mesh data.
 */
export function computeGeoHash(entities: Map<EntityId, Entity>): string {
  if (entities.size === 0) {
    return "00000000";
  }

  const sortedIds = [...entities.keys()].sort();
  const stringParts: string[] = [];
  const numericParts: number[] = [];

  for (const id of sortedIds) {
    const entity = entities.get(id)!;
    const { position, rotation, scale } = entity.transform;

    stringParts.push(id);
    stringParts.push(entity.type);

    if (entity.primitiveParams) {
      stringParts.push(JSON.stringify(entity.primitiveParams));
    }

    for (const v of position) numericParts.push(Math.round(v * 1_000_000));
    for (const v of rotation) numericParts.push(Math.round(v * 1_000_000));
    for (const v of scale) numericParts.push(Math.round(v * 1_000_000));

    if (entity.meshData?.vertices) {
      for (let i = 0; i < entity.meshData.vertices.length; i++) {
        numericParts.push(Math.round(entity.meshData.vertices[i]! * 1_000_000));
      }
    }

    if (entity.bounds) {
      for (const v of entity.bounds.min) numericParts.push(Math.round(v * 1_000_000));
      for (const v of entity.bounds.max) numericParts.push(Math.round(v * 1_000_000));
    }
  }

  const stringHash = hashString(stringParts.join("|"));
  const int32Array = new Int32Array(numericParts);
  const numericHash = fnv1aHash(new Uint8Array(int32Array.buffer));

  return hashString(stringHash + numericHash);
}

/**
 * Compute vertex sample hash for cross-OS comparison.
 * Quantized to 1 µm.
 */
export function computeVertexHash(vertices: Float32Array): string {
  const quantized = new Int32Array(vertices.length);
  for (let i = 0; i < vertices.length; i++) {
    quantized[i] = Math.round(vertices[i]! * 1_000_000);
  }
  return fnv1aHash(new Uint8Array(quantized.buffer));
}

// =============================================================================
// Event Bus
// =============================================================================

type EventCallback = (event: DocumentEvent) => void;

export class EventBus {
  private listeners = new Map<DocumentEventType, Set<EventCallback>>();

  on(type: DocumentEventType, callback: EventCallback): () => void {
    if (!this.listeners.has(type)) {
      this.listeners.set(type, new Set());
    }
    this.listeners.get(type)!.add(callback);
    return () => this.listeners.get(type)?.delete(callback);
  }

  emit(event: DocumentEvent): void {
    this.listeners.get(event.type)?.forEach((cb) => cb(event));
  }

  clear(): void {
    this.listeners.clear();
  }
}

// =============================================================================
// Document
// =============================================================================

export class Document {
  readonly bus = new EventBus();
  readonly evaluator = new GeometryEvaluator();

  private commandLog: Command[] = [];
  private undoStack: Command[] = [];
  private redoStack: Command[] = [];
  private entities = new Map<EntityId, Entity>();
  private params = new Map<string, number>();
  private checkpoints: Checkpoint[] = [];
  private nextSeq = 0;
  private pendingEvaluation = new Set<EntityId>();
  private evaluationPromise: Promise<void> | null = null;

  private _logHash = "00000000";
  private _geoHash = "00000000";

  /** Reverse dependency map: operand -> set of boolean results that depend on it */
  private booleanDependents = new Map<EntityId, Set<EntityId>>();

  get logHash(): string {
    return this._logHash;
  }

  get geoHash(): string {
    return this._geoHash;
  }

  get seq(): number {
    return this.nextSeq;
  }

  get entityCount(): number {
    return this.entities.size;
  }

  /**
   * Check if all entities have been evaluated to real geometry
   */
  get isFullyEvaluated(): boolean {
    return this.pendingEvaluation.size === 0;
  }

  /**
   * Get a parameter value.
   */
  getParam(name: string): number | undefined {
    return this.params.get(name);
  }

  /**
   * Get all parameters.
   */
  getAllParams(): Map<string, number> {
    return new Map(this.params);
  }

  /**
   * Get constraints for an entity.
   */
  getConstraints(entityId: EntityId): EntityConstraint[] {
    return this.entities.get(entityId)?.constraints ?? [];
  }

  /**
   * Apply a command to the document.
   * Updates the command log, entities, and hashes.
   */
  apply(command: Command): void {
    this.commandLog.push(command);
    this.undoStack.push(command);
    this.redoStack = [];
    this.nextSeq = command.seq + 1;

    this.applyCommandToState(command);
    this.updateHashes();

    this.bus.emit({
      type: "command:applied",
      command,
      timestamp: Date.now(),
    });
  }

  /**
   * Apply multiple commands atomically.
   */
  applyBatch(commands: Command[]): void {
    for (const command of commands) {
      this.commandLog.push(command);
      this.undoStack.push(command);
      this.applyCommandToState(command);
    }
    this.redoStack = [];
    if (commands.length > 0) {
      this.nextSeq = commands[commands.length - 1]!.seq + 1;
    }
    this.updateHashes();

    for (const command of commands) {
      this.bus.emit({
        type: "command:applied",
        command,
        timestamp: Date.now(),
      });
    }
  }

  /**
   * Evaluate all pending entities to real geometry.
   * Returns timing info for performance monitoring.
   */
  async evaluate(): Promise<{ totalMs: number; entityCount: number }> {
    const startTime = performance.now();
    const entitiesToEvaluate = [...this.pendingEvaluation];

    // Build entity specs for ALL entities (not just pending ones)
    // This ensures boolean dependencies can be resolved even if the
    // operand wasn't explicitly invalidated
    const specs = new Map<EntityId, EntitySpec>();
    for (const [id, entity] of this.entities) {
      const spec: EntitySpec = {
        id: entity.id,
        type: entity.type as EntitySpec["type"],
        transform: entity.transform,
        primitiveParams: entity.primitiveParams,
        booleanOp: entity.booleanOp,
        sourceProfileId: entity.sourceProfileId,
        extrudeParams: entity.extrudeParams,
        revolveParams: entity.revolveParams,
        profileDef: entity.profileDef,
        modifiers: entity.modifiers,
      };
      specs.set(id, spec);
    }

    // Evaluate pending entities in dependency order
    for (const id of entitiesToEvaluate) {
      const spec = specs.get(id);
      if (!spec) continue;

      try {
        const result = await this.evaluator.evaluateWithDeps(spec, specs);

        const entity = this.entities.get(id);
        if (entity && result.meshData && result.info) {
          entity.meshData = result.meshData;
          entity.volume = result.info.volume;
          entity.surfaceArea = result.info.surfaceArea;
          entity.bounds = {
            min: [result.info.bounds.min.x, result.info.bounds.min.y, result.info.bounds.min.z],
            max: [result.info.bounds.max.x, result.info.bounds.max.y, result.info.bounds.max.z],
          };
          entity.evaluated = true;
        }

        this.pendingEvaluation.delete(id);
      } catch (err) {
        console.error(`Failed to evaluate entity ${id}:`, err);
      }
    }

    // Update geo hash with real mesh data
    this._geoHash = computeGeoHash(this.entities);

    const totalMs = performance.now() - startTime;
    return { totalMs, entityCount: entitiesToEvaluate.length };
  }

  /**
   * Invalidate an entity's geometry (mark for re-evaluation)
   */
  invalidateGeometry(entityId: EntityId): void {
    this.evaluator.invalidate(entityId);
    this.pendingEvaluation.add(entityId);
  }

  /**
   * Invalidate an entity and all boolean results that depend on it (transitively).
   * Called when translate/rotate/scale modifies an entity.
   */
  private invalidateWithDependents(entityId: EntityId): void {
    // Invalidate the entity itself
    this.invalidateGeometry(entityId);

    // Find all boolean results that depend on this entity (transitively)
    const visited = new Set<EntityId>();
    const toProcess = [entityId];

    while (toProcess.length > 0) {
      const current = toProcess.pop()!;
      const dependents = this.booleanDependents.get(current);
      if (dependents) {
        for (const depId of dependents) {
          if (!visited.has(depId)) {
            visited.add(depId);
            this.invalidateGeometry(depId);
            // Also process this dependent's dependents (transitive)
            toProcess.push(depId);
          }
        }
      }
    }
  }

  /**
   * Undo the last command.
   * Returns true if an undo was performed.
   */
  undo(): boolean {
    const command = this.undoStack.pop();
    if (!command) return false;

    this.redoStack.push(command);
    this.replayFromStart(this.undoStack.length);
    this.updateHashes();

    this.bus.emit({
      type: "command:undone",
      command,
      timestamp: Date.now(),
    });

    return true;
  }

  /**
   * Redo the last undone command.
   * Returns true if a redo was performed.
   */
  redo(): boolean {
    const command = this.redoStack.pop();
    if (!command) return false;

    this.undoStack.push(command);
    this.applyCommandToState(command);
    this.updateHashes();

    this.bus.emit({
      type: "command:redone",
      command,
      timestamp: Date.now(),
    });

    return true;
  }

  /**
   * Check if undo is available.
   */
  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  /**
   * Check if redo is available.
   */
  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  /**
   * Create a named checkpoint at the current state.
   */
  createCheckpoint(name: string, description?: string): Checkpoint {
    const checkpoint: Checkpoint = {
      id: crypto.randomUUID(),
      name,
      description,
      seq: this.nextSeq,
      timestamp: Date.now(),
      logHash: this._logHash,
      geoHash: this._geoHash,
    };

    this.checkpoints.push(checkpoint);

    this.bus.emit({
      type: "checkpoint:created",
      checkpoint,
      timestamp: Date.now(),
    });

    return checkpoint;
  }

  /**
   * Get all checkpoints.
   */
  getCheckpoints(): readonly Checkpoint[] {
    return this.checkpoints;
  }

  /**
   * Restore to a checkpoint by ID.
   * Returns true if the checkpoint was found and restored.
   */
  restoreCheckpoint(checkpointId: EntityId): boolean {
    const checkpoint = this.checkpoints.find((cp) => cp.id === checkpointId);
    if (!checkpoint) return false;

    this.replayFromStart(checkpoint.seq);
    this.undoStack = this.commandLog.slice(0, checkpoint.seq);
    this.redoStack = [];
    this.updateHashes();

    return true;
  }

  /**
   * Get an entity by ID.
   */
  getEntity(id: EntityId): Entity | undefined {
    return this.entities.get(id);
  }

  /**
   * Get all entities.
   */
  getAllEntities(): Map<EntityId, Entity> {
    return new Map(this.entities);
  }

  /**
   * Get the full command log.
   */
  getCommandLog(): readonly Command[] {
    return this.commandLog;
  }

  /**
   * Replay the command log from the start up to `count` commands.
   * Used for undo and checkpoint restore.
   */
  private replayFromStart(count: number): void {
    this.entities.clear();
    this.params.clear();
    for (let i = 0; i < count && i < this.commandLog.length; i++) {
      this.applyCommandToState(this.commandLog[i]!);
    }
  }

  /**
   * Reset the document to empty state.
   */
  reset(): void {
    this.commandLog = [];
    this.undoStack = [];
    this.redoStack = [];
    this.entities.clear();
    this.params.clear();
    this.checkpoints = [];
    this.nextSeq = 0;
    this._logHash = "00000000";
    this._geoHash = "00000000";
    this.booleanDependents.clear();
    this.pendingEvaluation.clear();

    this.bus.emit({
      type: "document:reset",
      timestamp: Date.now(),
    });
  }

  /**
   * Create a snapshot of the current document state.
   */
  snapshot(): DocumentSnapshot {
    return {
      version: 1,
      seq: this.nextSeq,
      entities: new Map(this.entities),
      logHash: this._logHash,
      geoHash: this._geoHash,
    };
  }

  /**
   * Replay a command log and verify hashes match.
   * Returns the final logHash and geoHash.
   */
  static replay(commands: readonly Command[]): { logHash: string; geoHash: string } {
    const doc = new Document();
    for (const cmd of commands) {
      doc.applyCommandToState(cmd);
      doc.commandLog.push(cmd);
      doc.undoStack.push(cmd);
    }
    doc.updateHashes();
    return {
      logHash: doc.logHash,
      geoHash: doc.geoHash,
    };
  }

  /**
   * Update logHash and geoHash after state changes.
   * logHash reflects the currently-applied commands (undoStack).
   * geoHash reflects the current entity state.
   */
  private updateHashes(): void {
    this._logHash = computeLogHash(this.undoStack);
    this._geoHash = computeGeoHash(this.entities);
  }

  /**
   * Apply a command to the entity state.
   * This is the core command interpreter.
   */
  private applyCommandToState(command: Command): void {
    switch (command.type) {
      case "create_box":
        this.entities.set(command.entityId, {
          id: command.entityId,
          type: "box",
          transform: {
            position: command.center ?? [...ORIGIN],
            rotation: [...IDENTITY_QUATERNION],
            scale: [...UNIT_SCALE],
          },
          primitiveParams: { size: command.size },
          bounds: this.computeBoxBounds(command.size, command.center),
        });
        this.pendingEvaluation.add(command.entityId);
        break;

      case "create_sphere":
        this.entities.set(command.entityId, {
          id: command.entityId,
          type: "sphere",
          transform: {
            position: command.center ?? [...ORIGIN],
            rotation: [...IDENTITY_QUATERNION],
            scale: [...UNIT_SCALE],
          },
          primitiveParams: { radius: command.radius, segments: command.segments },
          bounds: this.computeSphereBounds(command.radius, command.center),
        });
        this.pendingEvaluation.add(command.entityId);
        break;

      case "create_cylinder":
        this.entities.set(command.entityId, {
          id: command.entityId,
          type: "cylinder",
          transform: {
            position: command.center ?? [...ORIGIN],
            rotation: [...IDENTITY_QUATERNION],
            scale: [...UNIT_SCALE],
          },
          primitiveParams: {
            radius: command.radius,
            height: command.height,
            segments: command.segments,
          },
          bounds: this.computeCylinderBounds(
            command.radius,
            command.height,
            command.center
          ),
        });
        this.pendingEvaluation.add(command.entityId);
        break;

      case "create_cone":
        this.entities.set(command.entityId, {
          id: command.entityId,
          type: "cone",
          transform: {
            position: command.center ?? [...ORIGIN],
            rotation: [...IDENTITY_QUATERNION],
            scale: [...UNIT_SCALE],
          },
          primitiveParams: {
            radiusBottom: command.radiusBottom,
            radiusTop: command.radiusTop,
            height: command.height,
            segments: command.segments,
          },
          bounds: this.computeConeBounds(
            command.radiusBottom,
            command.radiusTop,
            command.height,
            command.center
          ),
        });
        this.pendingEvaluation.add(command.entityId);
        break;

      case "create_torus":
        this.entities.set(command.entityId, {
          id: command.entityId,
          type: "torus",
          transform: {
            position: command.center ?? [...ORIGIN],
            rotation: [...IDENTITY_QUATERNION],
            scale: [...UNIT_SCALE],
          },
          primitiveParams: {
            majorRadius: command.majorRadius,
            minorRadius: command.minorRadius,
            majorSegments: command.majorSegments,
            minorSegments: command.minorSegments,
          },
          bounds: this.computeTorusBounds(
            command.majorRadius,
            command.minorRadius,
            command.center
          ),
        });
        this.pendingEvaluation.add(command.entityId);
        break;

      case "translate": {
        const entity = this.entities.get(command.entityId);
        if (entity) {
          this.translateEntity(entity, command.delta);
          // Invalidate dependent booleans and re-evaluate this entity
          this.invalidateWithDependents(command.entityId);
        }
        break;
      }

      case "rotate": {
        const entity = this.entities.get(command.entityId);
        if (entity) {
          entity.transform.rotation = this.multiplyQuaternions(
            command.rotation,
            entity.transform.rotation
          );
          // Invalidate dependent booleans and re-evaluate this entity
          this.invalidateWithDependents(command.entityId);
        }
        break;
      }

      case "scale": {
        const entity = this.entities.get(command.entityId);
        if (entity) {
          entity.transform.scale = [
            entity.transform.scale[0] * command.factor[0],
            entity.transform.scale[1] * command.factor[1],
            entity.transform.scale[2] * command.factor[2],
          ];
          // Invalidate dependent booleans and re-evaluate this entity
          this.invalidateWithDependents(command.entityId);
        }
        break;
      }

      case "delete":
        for (const entityId of command.entityIds) {
          this.entities.delete(entityId);
        }
        break;

      case "clone": {
        const source = this.entities.get(command.sourceId);
        if (source) {
          const offset = command.offset ?? [0, 0, 0];
          this.entities.set(command.entityId, {
            ...structuredClone(source),
            id: command.entityId,
            transform: {
              ...source.transform,
              position: [
                source.transform.position[0] + offset[0],
                source.transform.position[1] + offset[1],
                source.transform.position[2] + offset[2],
              ],
            },
          });
        }
        break;
      }

      case "group": {
        this.entities.set(command.entityId, {
          id: command.entityId,
          type: "group",
          transform: {
            position: [...ORIGIN],
            rotation: [...IDENTITY_QUATERNION],
            scale: [...UNIT_SCALE],
          },
          children: [...command.children],
        });
        for (const childId of command.children) {
          const child = this.entities.get(childId);
          if (child) {
            child.parentId = command.entityId;
          }
        }
        break;
      }

      case "ungroup": {
        const group = this.entities.get(command.groupId);
        if (group?.children) {
          for (const childId of group.children) {
            const child = this.entities.get(childId);
            if (child) {
              delete child.parentId;
            }
          }
        }
        this.entities.delete(command.groupId);
        break;
      }

      case "set_material": {
        const entity = this.entities.get(command.entityId);
        if (entity) {
          entity.material = command.material;
        }
        break;
      }

      case "boolean_union":
      case "boolean_subtract":
      case "boolean_intersect": {
        const booleanOp: Entity["booleanOp"] = {
          type: command.type === "boolean_union" ? "union" :
                command.type === "boolean_subtract" ? "subtract" : "intersect",
        };

        // Collect all operand IDs for dependency tracking
        const operandIds: EntityId[] = [];

        if (command.type === "boolean_subtract") {
          booleanOp.target = command.target;
          booleanOp.tools = [...command.tools];
          operandIds.push(command.target, ...command.tools);
        } else {
          booleanOp.operands = [...command.operands];
          operandIds.push(...command.operands);
        }

        this.entities.set(command.entityId, {
          id: command.entityId,
          type: "mesh",
          transform: {
            position: [...ORIGIN],
            rotation: [...IDENTITY_QUATERNION],
            scale: [...UNIT_SCALE],
          },
          booleanOp,
        });

        this.pendingEvaluation.add(command.entityId);

        // Track reverse dependencies: operand -> results that depend on it
        for (const operandId of operandIds) {
          if (!this.booleanDependents.has(operandId)) {
            this.booleanDependents.set(operandId, new Set());
          }
          this.booleanDependents.get(operandId)!.add(command.entityId);
        }

        if (command.deleteOperands) {
          if (command.type === "boolean_subtract") {
            this.entities.delete(command.target);
            for (const toolId of command.tools) {
              this.entities.delete(toolId);
            }
          } else {
            for (const operandId of command.operands) {
              this.entities.delete(operandId);
            }
          }
        }
        break;
      }

      case "extrude": {
        // direction encodes both direction and magnitude (height)
        const dir = command.direction;
        const height = Math.sqrt(dir[0] * dir[0] + dir[1] * dir[1] + dir[2] * dir[2]);

        this.entities.set(command.entityId, {
          id: command.entityId,
          type: "extrusion",
          transform: {
            position: [...ORIGIN],
            rotation: [...IDENTITY_QUATERNION],
            scale: [...UNIT_SCALE],
          },
          sourceProfileId: command.sourceId,
          extrudeParams: {
            height,
          },
        });
        this.pendingEvaluation.add(command.entityId);
        break;
      }

      case "revolve": {
        this.entities.set(command.entityId, {
          id: command.entityId,
          type: "revolution",
          transform: {
            position: [...ORIGIN],
            rotation: [...IDENTITY_QUATERNION],
            scale: [...UNIT_SCALE],
          },
          sourceProfileId: command.sourceId,
          revolveParams: {
            angle: command.angle,
            segments: command.segments,
          },
        });
        this.pendingEvaluation.add(command.entityId);
        break;
      }

      case "fillet":
        throw new NotImplementedError("fillet");

      case "chamfer":
        throw new NotImplementedError("chamfer");

      case "checkpoint":
        break;

      case "set_param": {
        this.params.set(command.name, command.value);
        this.solveConstraints();
        break;
      }

      case "delete_param": {
        this.params.delete(command.name);
        break;
      }

      case "set_constraint": {
        const entity = this.entities.get(command.entityId);
        if (entity) {
          if (!entity.constraints) {
            entity.constraints = [];
          }
          const existingIdx = entity.constraints.findIndex(
            (c) => c.constraint.type === command.constraint.type
          );
          if (existingIdx >= 0) {
            entity.constraints[existingIdx] = {
              parentId: command.parentId,
              constraint: command.constraint,
            };
          } else {
            entity.constraints.push({
              parentId: command.parentId,
              constraint: command.constraint,
            });
          }
          entity.parentId = command.parentId;
          this.solveConstraints();
        }
        break;
      }

      case "remove_constraint": {
        const entity = this.entities.get(command.entityId);
        if (entity?.constraints) {
          if (command.constraintType) {
            entity.constraints = entity.constraints.filter(
              (c) => c.constraint.type !== command.constraintType
            );
          } else {
            entity.constraints = [];
          }
          if (entity.constraints.length === 0) {
            delete entity.parentId;
          }
          this.solveConstraints();
        }
        break;
      }

      case "set_parent": {
        const entity = this.entities.get(command.entityId);
        const parent = this.entities.get(command.parentId);
        if (entity && parent) {
          if (entity.parentId) {
            const oldParent = this.entities.get(entity.parentId);
            if (oldParent?.children) {
              oldParent.children = oldParent.children.filter((id) => id !== command.entityId);
            }
          }
          entity.parentId = command.parentId;
          if (!parent.children) {
            parent.children = [];
          }
          if (!parent.children.includes(command.entityId)) {
            parent.children.push(command.entityId);
          }
        }
        break;
      }

      case "clear_parent": {
        const entity = this.entities.get(command.entityId);
        if (entity?.parentId) {
          const parent = this.entities.get(entity.parentId);
          if (parent?.children) {
            parent.children = parent.children.filter((id) => id !== command.entityId);
          }
          delete entity.parentId;
        }
        break;
      }

      case "set_name": {
        const entity = this.entities.get(command.entityId);
        if (entity) {
          entity.name = command.name;
        }
        break;
      }
    }
  }

  /**
   * Solve all constraints in topological order.
   * Parents are solved before children.
   */
  private solveConstraints(): void {
    const visited = new Set<EntityId>();
    const ordered: EntityId[] = [];

    const visit = (id: EntityId) => {
      if (visited.has(id)) return;
      visited.add(id);
      const entity = this.entities.get(id);
      if (entity?.parentId) {
        visit(entity.parentId);
      }
      ordered.push(id);
    };

    for (const id of this.entities.keys()) {
      visit(id);
    }

    for (const id of ordered) {
      const entity = this.entities.get(id);
      if (!entity?.constraints) continue;

      for (const { parentId, constraint } of entity.constraints) {
        const parent = this.entities.get(parentId);
        if (!parent?.bounds || !entity.bounds) continue;

        this.applyConstraint(entity, parent, constraint);
      }
    }
  }

  /**
   * Apply a single constraint to position an entity relative to its parent.
   */
  private applyConstraint(entity: Entity, parent: Entity, constraint: Constraint): void {
    if (!entity.bounds || !parent.bounds) return;

    switch (constraint.type) {
      case "attach": {
        const childFacePos = this.getFacePosition(entity.bounds, constraint.childFace);
        const parentFacePos = this.getFacePosition(parent.bounds, constraint.parentFace);
        const normal = this.getFaceNormal(constraint.parentFace);
        const offset = constraint.offset ?? 0;

        const delta: Vec3 = [
          parentFacePos[0] - childFacePos[0] + normal[0] * offset,
          parentFacePos[1] - childFacePos[1] + normal[1] * offset,
          parentFacePos[2] - childFacePos[2] + normal[2] * offset,
        ];

        this.translateEntity(entity, delta);
        break;
      }

      case "align": {
        const axis = constraint.axis === "x" ? 0 : constraint.axis === "y" ? 1 : 2;
        const parentCenter = this.getBoundsCenter(parent.bounds);
        const entityCenter = this.getBoundsCenter(entity.bounds);
        const offset = constraint.offset ?? 0;

        const delta: Vec3 = [0, 0, 0];
        delta[axis] = parentCenter[axis] - entityCenter[axis] + offset;
        this.translateEntity(entity, delta);
        break;
      }

      case "center_on": {
        const axes = constraint.axes ?? ["x", "z"];
        const parentCenter = this.getBoundsCenter(parent.bounds);
        const entityCenter = this.getBoundsCenter(entity.bounds);

        const delta: Vec3 = [0, 0, 0];
        for (const a of axes) {
          const idx = a === "x" ? 0 : a === "y" ? 1 : 2;
          delta[idx] = parentCenter[idx] - entityCenter[idx];
        }
        this.translateEntity(entity, delta);
        break;
      }

      case "distance": {
        const axis = constraint.axis === "x" ? 0 : constraint.axis === "y" ? 1 : 2;
        const value = typeof constraint.value === "number"
          ? constraint.value
          : this.evaluateExpression(constraint.value);

        const parentCenter = this.getBoundsCenter(parent.bounds);
        const entityCenter = this.getBoundsCenter(entity.bounds);
        const currentDist = entityCenter[axis] - parentCenter[axis];

        const delta: Vec3 = [0, 0, 0];
        delta[axis] = value - currentDist;
        this.translateEntity(entity, delta);
        break;
      }
    }
  }

  /**
   * Get the center position of a box face.
   */
  private getFacePosition(bounds: BoundingBox, face: BoxFace): Vec3 {
    const center = this.getBoundsCenter(bounds);
    switch (face) {
      case "top":
        return [center[0], bounds.max[1], center[2]];
      case "bottom":
        return [center[0], bounds.min[1], center[2]];
      case "pos_x":
        return [bounds.max[0], center[1], center[2]];
      case "neg_x":
        return [bounds.min[0], center[1], center[2]];
      case "pos_z":
        return [center[0], center[1], bounds.max[2]];
      case "neg_z":
        return [center[0], center[1], bounds.min[2]];
    }
  }

  /**
   * Get the outward normal of a box face.
   */
  private getFaceNormal(face: BoxFace): Vec3 {
    switch (face) {
      case "top": return [0, 1, 0];
      case "bottom": return [0, -1, 0];
      case "pos_x": return [1, 0, 0];
      case "neg_x": return [-1, 0, 0];
      case "pos_z": return [0, 0, 1];
      case "neg_z": return [0, 0, -1];
    }
  }

  /**
   * Get the center of a bounding box.
   */
  private getBoundsCenter(bounds: BoundingBox): Vec3 {
    return [
      (bounds.min[0] + bounds.max[0]) / 2,
      (bounds.min[1] + bounds.max[1]) / 2,
      (bounds.min[2] + bounds.max[2]) / 2,
    ];
  }

  /**
   * Translate an entity and update its bounds.
   */
  private translateEntity(entity: Entity, delta: Vec3): void {
    entity.transform.position = [
      entity.transform.position[0] + delta[0],
      entity.transform.position[1] + delta[1],
      entity.transform.position[2] + delta[2],
    ];
    if (entity.bounds) {
      entity.bounds = {
        min: [
          entity.bounds.min[0] + delta[0],
          entity.bounds.min[1] + delta[1],
          entity.bounds.min[2] + delta[2],
        ],
        max: [
          entity.bounds.max[0] + delta[0],
          entity.bounds.max[1] + delta[1],
          entity.bounds.max[2] + delta[2],
        ],
      };
    }

    if (entity.children) {
      for (const childId of entity.children) {
        const child = this.entities.get(childId);
        if (child) {
          this.translateEntity(child, delta);
        }
      }
    }
  }

  /**
   * Evaluate a simple expression with param references.
   * Supports: param_name, +, -, *, /, parentheses, numbers
   */
  private evaluateExpression(expr: string): number {
    const tokens = expr.match(/[a-zA-Z_][a-zA-Z0-9_]*|[\d.]+|[+\-*/()]/g) ?? [];
    let result = expr;

    for (const token of tokens) {
      if (/^[a-zA-Z_]/.test(token)) {
        const value = this.params.get(token);
        if (value !== undefined) {
          result = result.replace(new RegExp(`\\b${token}\\b`, 'g'), String(value));
        }
      }
    }

    try {
      const fn = new Function(`return (${result})`);
      return fn() as number;
    } catch {
      return 0;
    }
  }

  private computeBoxBounds(size: Vec3, center?: Vec3): BoundingBox {
    const c = center ?? ORIGIN;
    const halfX = size[0] / 2;
    const halfY = size[1] / 2;
    const halfZ = size[2] / 2;
    return {
      min: [c[0] - halfX, c[1] - halfY, c[2] - halfZ],
      max: [c[0] + halfX, c[1] + halfY, c[2] + halfZ],
    };
  }

  private computeSphereBounds(radius: number, center?: Vec3): BoundingBox {
    const c = center ?? ORIGIN;
    return {
      min: [c[0] - radius, c[1] - radius, c[2] - radius],
      max: [c[0] + radius, c[1] + radius, c[2] + radius],
    };
  }

  private computeCylinderBounds(
    radius: number,
    height: number,
    center?: Vec3
  ): BoundingBox {
    const c = center ?? ORIGIN;
    const halfH = height / 2;
    return {
      min: [c[0] - radius, c[1] - halfH, c[2] - radius],
      max: [c[0] + radius, c[1] + halfH, c[2] + radius],
    };
  }

  private computeConeBounds(
    radiusBottom: number,
    radiusTop: number,
    height: number,
    center?: Vec3
  ): BoundingBox {
    const c = center ?? ORIGIN;
    const maxRadius = Math.max(radiusBottom, radiusTop);
    const halfH = height / 2;
    return {
      min: [c[0] - maxRadius, c[1] - halfH, c[2] - maxRadius],
      max: [c[0] + maxRadius, c[1] + halfH, c[2] + maxRadius],
    };
  }

  private computeTorusBounds(
    majorRadius: number,
    minorRadius: number,
    center?: Vec3
  ): BoundingBox {
    const c = center ?? ORIGIN;
    const r = majorRadius + minorRadius;
    return {
      min: [c[0] - r, c[1] - minorRadius, c[2] - r],
      max: [c[0] + r, c[1] + minorRadius, c[2] + r],
    };
  }

  private multiplyQuaternions(a: Quaternion, b: Quaternion): Quaternion {
    return [
      a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
      a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
      a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
      a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
    ];
  }
}

// Re-export useful types from schema
export type { Command, EntityId, Vec3, Quaternion, Material, BoundingBox, Constraint, BoxFace };
