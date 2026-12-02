export type CloseDecision = "save" | "discard" | "cancel";

export interface DirtySessionSnapshot<T> {
  current: T | null;
  saved: T | null;
  dirty: boolean;
}

/**
 * Small, UI-independent state machine for an editable session.
 *
 * The session owns the distinction between the last persisted snapshot and the current working
 * snapshot. Consumers decide how a snapshot is serialized/restored; this class only guarantees that
 * save/discard/cancel have one consistent meaning across viewer, rail and editor surfaces.
 */
export class DirtySession<T> {
  private savedValue: T | null = null;
  private currentValue: T | null = null;

  private readonly equals: (left: T | null, right: T | null) => boolean;

  constructor(equals: (left: T | null, right: T | null) => boolean = Object.is) {
    this.equals = equals;
  }

  begin(value: T | null) {
    this.savedValue = value;
    this.currentValue = value;
  }

  update(value: T | null) {
    this.currentValue = value;
  }

  commit(value: T | null = this.currentValue) {
    this.savedValue = value;
    this.currentValue = value;
  }

  clear() {
    this.savedValue = null;
    this.currentValue = null;
  }

  get current() { return this.currentValue; }
  get saved() { return this.savedValue; }
  get dirty() { return !this.equals(this.currentValue, this.savedValue); }

  snapshot(): DirtySessionSnapshot<T> {
    return {
      current: this.currentValue,
      saved: this.savedValue,
      dirty: this.dirty,
    };
  }

  /** Return whether the requested close can proceed, and commit/discard when appropriate. */
  resolve(decision: CloseDecision): boolean {
    if (decision === "cancel") return false;
    if (decision === "save") this.commit();
    else this.currentValue = this.savedValue;
    return true;
  }
}
