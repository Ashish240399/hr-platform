import type { CollectionName } from "../domain/types";

export interface ChangeEvent {
  collection: CollectionName | "*";
  type: "create" | "update" | "delete" | "reset";
  id?: string;
}

type Listener = (e: ChangeEvent) => void;

/** Tiny observer used to refresh live queries after any mutation. */
export class EventBus {
  private listeners = new Set<Listener>();

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit(event: ChangeEvent): void {
    for (const l of this.listeners) l(event);
  }
}
