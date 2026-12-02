export type AppMode =
  | "intro"
  | "archiveHome"
  | "referenceArchive"
  | "projectLibrary"
  | "newMatch"
  | "matchWorkspace"
  | "psGuideAssessment"
  | "psGuideSteps"
  | "projectViewer"
  | "settings"
  | "batchTasks";

export type NavigationContext = {
  selectedArchiveId?: string;
  selectedProjectId?: string;
};

export type NavigationState = NavigationContext & {
  mode: AppMode;
  /** The complete return path. The last item is exposed as `previous` for compatibility. */
  history: AppMode[];
  previous: AppMode | null;
  /** Changes whenever an active route or its selection context changes. */
  transitionId: number;
};

type NavigationListener = (state: Readonly<NavigationState>) => void;

const hasOwn = <Key extends keyof NavigationContext>(
  context: NavigationContext,
  key: Key,
) => Object.prototype.hasOwnProperty.call(context, key);

/**
 * A small, synchronous navigation state machine for Paritone's mutually-exclusive surfaces.
 *
 * `open` records a user-visible forward navigation, `replace` synchronises the route to an
 * already-changed surface without adding another back step, and `back` consumes the full history
 * stack. Async UI work can retain `transitionId` and refuse to publish after it has gone stale.
 */
export class ParitoneNavigation {
  private state: NavigationState = {
    mode: "intro",
    history: [],
    previous: null,
    transitionId: 0,
  };
  private listeners = new Set<NavigationListener>();

  snapshot(): Readonly<NavigationState> {
    return Object.freeze({
      ...this.state,
      history: Object.freeze([...this.state.history]) as unknown as AppMode[],
    });
  }

  subscribe(listener: NavigationListener) {
    this.listeners.add(listener);
    listener(this.snapshot());
    return () => this.listeners.delete(listener);
  }

  open(mode: AppMode, context: NavigationContext = {}) {
    // Re-opening the active route is still a new user intent. It does not add a history entry,
    // but it must invalidate async work started by the earlier intent.
    if (mode === this.state.mode) return this.updateContext(context, true);
    const history = [...this.state.history, this.state.mode];
    this.state = this.nextState(mode, history, context);
    this.emit();
    return this.snapshot();
  }

  replace(mode: AppMode, context: NavigationContext = {}) {
    if (mode === this.state.mode) return this.updateContext(context);
    const history = [...this.state.history];
    while (history.at(-1) === mode) history.pop();
    this.state = this.nextState(mode, history, context);
    this.emit();
    return this.snapshot();
  }

  back(fallback: AppMode = "archiveHome") {
    const history = [...this.state.history];
    let target = history.pop() ?? fallback;
    while (target === this.state.mode && history.length)
      target = history.pop()!;
    if (target === this.state.mode) return this.snapshot();
    this.state = this.nextState(target, history, {});
    this.emit();
    return this.snapshot();
  }

  token() {
    return this.state.transitionId;
  }

  isCurrent(token: number) {
    return token === this.state.transitionId;
  }

  private nextState(
    mode: AppMode,
    history: AppMode[],
    context: NavigationContext,
  ): NavigationState {
    const next = {
      ...this.state,
      ...context,
      mode,
      history,
      previous: history.at(-1) ?? null,
      transitionId: this.state.transitionId + 1,
    };
    return next;
  }

  private updateContext(context: NavigationContext, force = false) {
    const archiveChanged =
      hasOwn(context, "selectedArchiveId") &&
      context.selectedArchiveId !== this.state.selectedArchiveId;
    const projectChanged =
      hasOwn(context, "selectedProjectId") &&
      context.selectedProjectId !== this.state.selectedProjectId;
    if (!force && !archiveChanged && !projectChanged) return this.snapshot();
    this.state = {
      ...this.state,
      ...context,
      transitionId: this.state.transitionId + 1,
    };
    this.emit();
    return this.snapshot();
  }

  private emit() {
    const state = this.snapshot();
    this.listeners.forEach((listener) => listener(state));
  }
}
