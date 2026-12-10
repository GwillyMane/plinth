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
  type ProfileDef,
  type Modifier,
  canonicalJson,
  IDENTITY_QUATERNION,
  ORIGIN,
  UNIT_SCALE,
} from "@plinth/schema";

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
  type: "box" | "sphere" | "cylinder" | "cone" | "torus" | "group" | "mesh" | "profile";
  transform: Transform;
  material?: Material;
  bounds?: BoundingBox;
  parentId?: EntityId;
  children?: EntityId[];
  primitiveParams?: Record<string, unknown>;
  meshData?: {
    vertices: Float32Array;
    indices: Uint32Array;
  };
  name?: string;
  constraints?: EntityConstraint[];
  profileDef?: ProfileDef;
  profilePlane?: "xy" | "xz" | "yz";
  sourceProfileId?: EntityId;
  extrudeParams?: {
    height: number;
    taper?: number;
    twist?: number;
  };
  revolveParams?: {
    angle: number;
    segments?: number;
    axis?: Vec3;
    axisOrigin?: Vec3;
  };
  modifiers?: Modifier[];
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

  private commandLog: Command[] = [];
  private undoStack: Command[] = [];
  private redoStack: Command[] = [];
  private entities = new Map<EntityId, Entity>();
  private params = new Map<string, number>();
  private checkpoints: Checkpoint[] = [];
  private nextSeq = 0;

  private _logHash = "00000000";
  private _geoHash = "00000000";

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
        break;

      case "translate": {
        const entity = this.entities.get(command.entityId);
        if (entity) {
          this.translateEntity(entity, command.delta);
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
      case "boolean_intersect":
        this.entities.set(command.entityId, {
          id: command.entityId,
          type: "mesh",
          transform: {
            position: [...ORIGIN],
            rotation: [...IDENTITY_QUATERNION],
            scale: [...UNIT_SCALE],
          },
        });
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

      case "extrude":
      case "revolve":
        this.entities.set(command.entityId, {
          id: command.entityId,
          type: "mesh",
          transform: {
            position: [...ORIGIN],
            rotation: [...IDENTITY_QUATERNION],
            scale: [...UNIT_SCALE],
          },
        });
        break;

      case "fillet":
      case "chamfer":
        break;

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

      case "create_profile": {
        this.entities.set(command.entityId, {
          id: command.entityId,
          type: "profile",
          transform: {
            position: [...ORIGIN],
            rotation: [...IDENTITY_QUATERNION],
            scale: [...UNIT_SCALE],
          },
          profileDef: command.profile,
          profilePlane: command.plane ?? "xy",
          bounds: this.computeProfileBounds(command.profile),
        });
        break;
      }

      case "edit_profile": {
        const entity = this.entities.get(command.entityId);
        if (entity?.type === "profile") {
          entity.profileDef = command.profile;
          entity.bounds = this.computeProfileBounds(command.profile);
          this.rebuildDependents(command.entityId);
        }
        break;
      }

      case "extrude_profile": {
        const profile = this.entities.get(command.profileId);
        if (profile?.profileDef) {
          const bounds = this.computeExtrudeBounds(profile, command.height, command.taper);
          this.entities.set(command.entityId, {
            id: command.entityId,
            type: "mesh",
            transform: {
              position: [...ORIGIN],
              rotation: [...IDENTITY_QUATERNION],
              scale: [...UNIT_SCALE],
            },
            sourceProfileId: command.profileId,
            extrudeParams: {
              height: command.height,
              taper: command.taper,
              twist: command.twist,
            },
            bounds,
          });
        }
        break;
      }

      case "revolve_profile": {
        const profile = this.entities.get(command.profileId);
        if (profile?.profileDef) {
          const bounds = this.computeRevolveBounds(profile, command.angle);
          this.entities.set(command.entityId, {
            id: command.entityId,
            type: "mesh",
            transform: {
              position: [...ORIGIN],
              rotation: [...IDENTITY_QUATERNION],
              scale: [...UNIT_SCALE],
            },
            sourceProfileId: command.profileId,
            revolveParams: {
              angle: command.angle,
              segments: command.segments,
              axis: command.axis,
              axisOrigin: command.axisOrigin,
            },
            bounds,
          });
        }
        break;
      }

      case "add_modifier": {
        const entity = this.entities.get(command.entityId);
        if (entity) {
          if (!entity.modifiers) {
            entity.modifiers = [];
          }
          const idx = command.index ?? entity.modifiers.length;
          entity.modifiers.splice(idx, 0, command.modifier);
          this.rebuildWithModifiers(entity);
        }
        break;
      }

      case "remove_modifier": {
        const entity = this.entities.get(command.entityId);
        if (entity?.modifiers && command.index < entity.modifiers.length) {
          entity.modifiers.splice(command.index, 1);
          this.rebuildWithModifiers(entity);
        }
        break;
      }

      case "reorder_modifier": {
        const entity = this.entities.get(command.entityId);
        if (entity?.modifiers) {
          const [mod] = entity.modifiers.splice(command.fromIndex, 1);
          if (mod) {
            entity.modifiers.splice(command.toIndex, 0, mod);
            this.rebuildWithModifiers(entity);
          }
        }
        break;
      }

      case "set_modifier_params": {
        const entity = this.entities.get(command.entityId);
        if (entity?.modifiers && command.index < entity.modifiers.length) {
          entity.modifiers[command.index] = command.modifier;
          this.rebuildWithModifiers(entity);
        }
        break;
      }
    }
  }

  /**
   * Compute bounds for a 2D profile.
   */
  private computeProfileBounds(profile: ProfileDef): BoundingBox {
    let minX = profile.start[0], maxX = profile.start[0];
    let minY = profile.start[1], maxY = profile.start[1];

    for (const seg of profile.segments) {
      if (seg.type === "line") {
        minX = Math.min(minX, seg.to[0]);
        maxX = Math.max(maxX, seg.to[0]);
        minY = Math.min(minY, seg.to[1]);
        maxY = Math.max(maxY, seg.to[1]);
      } else if (seg.type === "arc") {
        minX = Math.min(minX, seg.to[0], seg.center[0] - Math.abs(seg.to[0] - seg.center[0]));
        maxX = Math.max(maxX, seg.to[0], seg.center[0] + Math.abs(seg.to[0] - seg.center[0]));
        minY = Math.min(minY, seg.to[1], seg.center[1] - Math.abs(seg.to[1] - seg.center[1]));
        maxY = Math.max(maxY, seg.to[1], seg.center[1] + Math.abs(seg.to[1] - seg.center[1]));
      }
    }

    return {
      min: [minX, 0, minY],
      max: [maxX, 0.001, maxY],
    };
  }

  /**
   * Compute bounds for an extruded profile.
   */
  private computeExtrudeBounds(profile: Entity, height: number, taper?: number): BoundingBox {
    if (!profile.bounds) {
      return { min: [0, 0, 0], max: [1, height, 1] };
    }

    const scale = taper ?? 1;
    const halfW = Math.max(
      Math.abs(profile.bounds.max[0]),
      Math.abs(profile.bounds.min[0]),
      Math.abs(profile.bounds.max[0] * scale),
      Math.abs(profile.bounds.min[0] * scale)
    );
    const halfD = Math.max(
      Math.abs(profile.bounds.max[2]),
      Math.abs(profile.bounds.min[2]),
      Math.abs(profile.bounds.max[2] * scale),
      Math.abs(profile.bounds.min[2] * scale)
    );

    return {
      min: [-halfW, 0, -halfD],
      max: [halfW, height, halfD],
    };
  }

  /**
   * Compute bounds for a revolved profile.
   */
  private computeRevolveBounds(profile: Entity, _angle: number): BoundingBox {
    if (!profile.bounds) {
      return { min: [-1, 0, -1], max: [1, 1, 1] };
    }

    const maxR = Math.max(
      Math.abs(profile.bounds.max[0]),
      Math.abs(profile.bounds.min[0])
    );
    const maxH = Math.max(
      Math.abs(profile.bounds.max[2]),
      Math.abs(profile.bounds.min[2])
    );

    return {
      min: [-maxR, 0, -maxR],
      max: [maxR, maxH, maxR],
    };
  }

  /**
   * Rebuild entities that depend on a source profile.
   */
  private rebuildDependents(profileId: EntityId): void {
    for (const [_id, entity] of this.entities) {
      if (entity.sourceProfileId === profileId) {
        if (entity.extrudeParams) {
          const profile = this.entities.get(profileId);
          if (profile) {
            entity.bounds = this.computeExtrudeBounds(
              profile,
              entity.extrudeParams.height,
              entity.extrudeParams.taper
            );
          }
        } else if (entity.revolveParams) {
          const profile = this.entities.get(profileId);
          if (profile) {
            entity.bounds = this.computeRevolveBounds(profile, entity.revolveParams.angle);
          }
        }
      }
    }
  }

  /**
   * Rebuild an entity with its modifier stack applied.
   */
  private rebuildWithModifiers(entity: Entity): void {
    if (!entity.bounds || !entity.modifiers) return;

    let baseBounds = { ...entity.bounds };

    for (const mod of entity.modifiers) {
      switch (mod.type) {
        case "array": {
          const offset = mod.offset;
          const count = mod.count;
          baseBounds = {
            min: [
              Math.min(baseBounds.min[0], baseBounds.min[0] + offset[0] * (count - 1)),
              Math.min(baseBounds.min[1], baseBounds.min[1] + offset[1] * (count - 1)),
              Math.min(baseBounds.min[2], baseBounds.min[2] + offset[2] * (count - 1)),
            ],
            max: [
              Math.max(baseBounds.max[0], baseBounds.max[0] + offset[0] * (count - 1)),
              Math.max(baseBounds.max[1], baseBounds.max[1] + offset[1] * (count - 1)),
              Math.max(baseBounds.max[2], baseBounds.max[2] + offset[2] * (count - 1)),
            ],
          };
          break;
        }

        case "mirror": {
          const plane = mod.plane;
          if (plane === "yz") {
            baseBounds = {
              min: [Math.min(baseBounds.min[0], -baseBounds.max[0]), baseBounds.min[1], baseBounds.min[2]],
              max: [Math.max(baseBounds.max[0], -baseBounds.min[0]), baseBounds.max[1], baseBounds.max[2]],
            };
          } else if (plane === "xz") {
            baseBounds = {
              min: [baseBounds.min[0], Math.min(baseBounds.min[1], -baseBounds.max[1]), baseBounds.min[2]],
              max: [baseBounds.max[0], Math.max(baseBounds.max[1], -baseBounds.min[1]), baseBounds.max[2]],
            };
          } else {
            baseBounds = {
              min: [baseBounds.min[0], baseBounds.min[1], Math.min(baseBounds.min[2], -baseBounds.max[2])],
              max: [baseBounds.max[0], baseBounds.max[1], Math.max(baseBounds.max[2], -baseBounds.min[2])],
            };
          }
          break;
        }

        case "bevel": {
          const w = mod.width;
          baseBounds = {
            min: [baseBounds.min[0] - w, baseBounds.min[1] - w, baseBounds.min[2] - w],
            max: [baseBounds.max[0] + w, baseBounds.max[1] + w, baseBounds.max[2] + w],
          };
          break;
        }
      }
    }

    entity.bounds = baseBounds;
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
export type { Command, EntityId, Vec3, Quaternion, Material, BoundingBox, Constraint, BoxFace, ProfileDef, Modifier };
