type FontReadiness = object & { ready: PromiseLike<unknown> };
type FrameScheduler = (callback: FrameRequestCallback) => number;

const stabilizers = new WeakMap<object, Promise<void>>();

/**
 * Run the font-dependent layout pass once, after the complete FontFaceSet is stable.
 *
 * Unicode-range faces can finish in many small batches. Listening to `loadingdone`
 * makes every shard trigger another measurement pass and causes visible text jumps.
 * The FontFaceSet `ready` promise represents the stable point for the current page;
 * the following animation frame keeps measurement out of the font completion task.
 */
export function stabilizeFontLayout(
  fonts: FontReadiness,
  schedule: FrameScheduler,
  refresh: () => void,
): Promise<void> {
  const active = stabilizers.get(fonts);
  if (active) return active;

  const task = Promise.resolve(fonts.ready)
    .catch(() => undefined)
    .then(
      () =>
        new Promise<void>((resolve) => {
          schedule(() => {
            refresh();
            resolve();
          });
        }),
    );
  stabilizers.set(fonts, task);
  return task;
}
