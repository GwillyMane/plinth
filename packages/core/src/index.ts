/**
 * @plinth/core - Document model, event bus, atomic batches, undo/redo, checkpoints
 * 
 * Browser/worker compatible (no Node-only APIs)
 */

/** Entity ID type (UUID string) */
export type EntityId = string;

/** Event types for the document event bus */
export type DocumentEventType = "entity:add" | "entity:remove" | "entity:update" | "checkpoint";

/** Event payload for document changes */
export interface DocumentEvent {
  type: DocumentEventType;
  entityId?: EntityId;
  timestamp: number;
}

/** Simple event bus for document changes */
export class EventBus {
  private listeners = new Map<DocumentEventType, Set<(event: DocumentEvent) => void>>();

  on(type: DocumentEventType, callback: (event: DocumentEvent) => void): () => void {
    if (!this.listeners.has(type)) {
      this.listeners.set(type, new Set());
    }
    this.listeners.get(type)!.add(callback);
    return () => this.listeners.get(type)?.delete(callback);
  }

  emit(event: DocumentEvent): void {
    this.listeners.get(event.type)?.forEach(cb => cb(event));
  }
}

/** Checkpoint for undo/redo */
export interface Checkpoint {
  id: string;
  timestamp: number;
  hash: string;
}

/** Placeholder document class - will be expanded */
export class Document {
  readonly bus = new EventBus();
  private checkpoints: Checkpoint[] = [];

  createCheckpoint(hash: string): Checkpoint {
    const checkpoint: Checkpoint = {
      id: crypto.randomUUID(),
      timestamp: Date.now(),
      hash,
    };
    this.checkpoints.push(checkpoint);
    this.bus.emit({ type: "checkpoint", timestamp: checkpoint.timestamp });
    return checkpoint;
  }

  getCheckpoints(): readonly Checkpoint[] {
    return this.checkpoints;
  }
}
