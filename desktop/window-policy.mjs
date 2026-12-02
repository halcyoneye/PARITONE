// Policies the desktop shell applies when a window is slow, blocked or broken. They are
// pure functions so the reasoning can be tested without starting Electron: on a slow or
// driver-troubled machine these paths are the difference between "the application opened"
// and "double-clicking the launcher did nothing".

// A window that never reports its first paint — a GPU reset, a driver that takes seconds to
// come up, software rendering on a weak machine — would otherwise stay hidden forever, so
// the launch looks like it did nothing at all. Show it anyway once the grace period is over.
// The window already has a page-coloured background, so the fallback reveals the shell
// instead of a white flash, which is the only reason the first paint was waited for.
export const FIRST_PAINT_GRACE_MS = 4000;

export function shouldForceShow({ shown, waitingMs, hasWindow }) {
  if (!hasWindow || shown) return false;
  return waitingMs >= FIRST_PAINT_GRACE_MS;
}

// A failed main-frame load is usually transient: the file was being replaced by a rebuild
// while the shell started, or the disk was still busy. Retry it a couple of times before
// leaving the reader with an empty window and no explanation.
export const LOAD_RETRY_LIMIT = 2;
export const LOAD_RETRY_DELAY_MS = 400;

export function shouldRetryLoad({ failures, isMainFrame, code }) {
  if (!isMainFrame) return false;
  if (failures >= LOAD_RETRY_LIMIT) return false;
  // ERR_ABORTED (-3) means the navigation was superseded on purpose (a reload, a redirect
  // to app://), so retrying it would fight the navigation the reader asked for.
  return code !== -3;
}

// A renderer that dies — out of memory on a weak machine, a driver crash — leaves a blank
// window the reader has to reload by hand. Reload it for them, but only for the reasons a
// reload can actually repair, and only a bounded number of times: a renderer that keeps
// dying must not turn into an endless reload loop.
export const RENDERER_RELOAD_LIMIT = 2;

export function shouldReloadRenderer({ reason, attempts }) {
  if (attempts >= RENDERER_RELOAD_LIMIT) return false;
  return reason === "crashed" || reason === "oom" || reason === "launch-failed";
}

// The single-instance lock belongs to whichever copy of the shell started first. If that
// copy has no window to hand over to — it never managed to show one, or it was closed while
// the process stayed alive — a new launch must open a window itself. Handing over to a
// window that does not exist is why a double-click can appear to do nothing.
export function secondInstanceAction(hasWindow) {
  return hasWindow ? "focus" : "open";
}
