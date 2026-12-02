import type * as THREE from "three";

/**
 * One frame in flight.
 *
 * Measured 2026-09-28 on the reference machine (the reader's own, whose discrete GPU is lost, so it
 * runs the Intel UHD fallback): the viewer submitted a render on essentially every animation frame —
 * up to 240 Hz on this panel — while the same GPU needed 24 ms or more to draw one 3.08 Mpx frame.
 * The queue therefore never drained: presents came back late and unevenly (p90 gap 67.5-77 ms, max
 * 80.7), and a single present call blocked for 64-101 ms, which is the judder the reader sees while
 * they turn the model. The app's own JavaScript is idle through all of it (the frame profiler puts
 * the whole render submission at 1.3-1.7 ms), so no amount of trimming the scene fixes this: what
 * has to change is how far ahead of the GPU the app is allowed to run.
 *
 * This keeps one frame in flight by default. After a draw is submitted the GPU is handed a fence
 * (`fenceSync(SYNC_GPU_COMMANDS_COMPLETE)`), and the next draw is only submitted once that fence
 * signals — a non-blocking poll, so a frame that arrives while the GPU is still busy is skipped
 * rather than queued. On a fast GPU the fence has always signalled by the next tick and nothing is
 * held back; on a slow one the picture is drawn as fast as the GPU can draw it, evenly, instead of
 * piling up stale frames behind the display.
 *
 * How far ahead the loop may run is a policy the caller sets, not a constant of this class
 * (`setFramesInFlight`), because the fence is not always the GPU's own drawing. Measured
 * 2026-10-01 on the same machine (probe450, docs/TECHNICAL-PLAN.md 第三十一节 ㉝): the entry's
 * camera flight lasts about 1.4 s, and through all of it this GPU thread is also presenting a
 * full-screen moving picture at the reader's 2385x1311 with every present carrying a changed
 * rectangle. With one frame in flight the archive drew 19 of those pictures a second — the picture
 * stepping while the page around it glided — because the fence had queued behind those presents
 * rather than behind the archive's own work. Two frames in flight drew 33, three drew 46, four drew
 * 54, with the compositor's present cadence staying inside one run's noise (p50 13.5 / 15.3 / 16.6 /
 * 17.3 ms). The hold was mostly frames the pipeline could have absorbed, so the entry — and only the
 * entry, which is the one stretch with a moving camera and nobody's pointer on it — asks for three.
 *
 * Nothing is thrown away by skipping: the caller keeps its "what is drawn changed" state pending, so
 * the frame that is finally submitted is the current one, not an old one. Camera and animation keep
 * advancing on the clock they already use, so motion stays wall-clock correct.
 *
 * The safety window is the one concession: a fence that never signals (a lost context, a driver that
 * does not implement it) holds a draw back for at most `maxHoldMs` and is then let through, so the
 * worst case is one hitch instead of a frozen session. Frames let through that way are counted
 * separately, so a check can tell the two apart.
 */
/** How much of each finished draw the average takes: about five frames of memory. */
const FRAME_WEIGHT = 0.2;
/** Longer than this is not a draw: it is a tab that was away, and it is not averaged in. */
const MAX_MEASURED_MS = 5000;
/**
 * How many frames in a row `settle` will wait for.
 *
 * The frame in flight when it is asked to wait is not usually the last one: a session that is still
 * settling its own entry submits another frame while this waits, and the reader's picture is the sum
 * of them (measured 2026-10-01: 81.8 ms for the viewer's first frame, then one more allocation of the
 * glass target at 50 ms and a third at 32 ms). The loop stops on its own as soon as the frame loop
 * has nothing more to hand over, so this is only the ceiling for a session that never stops drawing.
 */
const SETTLE_ROUNDS = 4;
/** How long `settle` gives the frame loop to hand over its next frame before it stops waiting. */
const SETTLE_TURN_MS = 40;

/**
 * The most fences the pace will hold at once, forced frames included.
 *
 * A frame the safety window let through arrives with the queue already full; keeping a couple more
 * than the policy above lets that frame's own fence be measured rather than dropped, and caps what a
 * runaway context can accumulate.
 */
const MAX_QUEUED_FRAMES = 4;

export class GpuPace {
  /** Fences handed over and not yet answered, oldest first; a null is a context that cannot answer. */
  private readonly syncs: (WebGLSync | null)[] = [];
  /** How many frames may be in flight; the reader's rule is one, see setFramesInFlight. */
  private inFlightLimit = 1;
  private waitingSince = 0;
  private cachedContext: WebGL2RenderingContext | null = null;
  private contextLooked = false;
  private heldFrames = 0;
  private forcedFrames = 0;
  private longestHoldMs = 0;
  private gpuMs = 0;
  private gpuSamples = 0;
  /** Frames the caller has handed over, so `settle` can tell "nothing left to draw" from "later". */
  private submissions = 0;
  private readonly maxHoldMs: number;

  constructor(maxHoldMs = 100) {
    this.maxHoldMs = maxHoldMs;
  }

  /** Frames held back so the GPU could finish the frame before them. */
  get held() {
    return this.heldFrames;
  }

  /** Frames let through anyway because a fence did not signal inside the safety window. */
  get forced() {
    return this.forcedFrames;
  }

  /** The longest a draw was held back, in milliseconds. */
  get longestHold() {
    return this.longestHoldMs;
  }

  /**
   * How long the GPU took to finish a draw, averaged over the last few: the wait between the frame
   * `submitted` handed over and the poll that found its fence signalled.
   *
   * Measured 2026-09-28 (docs/TECHNICAL-PLAN.md 第三十一节): the Intel UHD fallback spent about
   * 100 ms on each draw of the reader's own 3.08 Mpx archive while the loop's own frame intervals
   * stayed at 3.6 ms. WebGL submission is asynchronous, so the loop looked healthy at 280 Hz while
   * the screen got ten new pictures a second, and the quality ladder - which judged the loop - never
   * noticed. This is the number that tells those two apart.
   *
   * It is an upper bound on the GPU's own time: the poll only runs when the caller asks again (once
   * a frame while the camera moves, once per state step while it does not). That is the question
   * that matters here - could the picture have been redrawn any sooner - and it keeps the measure
   * honest about what the reader waits for. `frameSamples` counts the draws behind it, so a reader
   * of this value can tell "0 ms" from "never measured".
   */
  get frameMs() {
    return this.gpuMs;
  }

  /** The draws `frameMs` averages, or 0 if no fence has been answered yet. */
  get frameSamples() {
    return this.gpuSamples;
  }

  /**
   * True when another frame may be submitted now. Never blocks: the GPU is polled, not waited on.
   */
  ready(renderer: THREE.WebGLRenderer, now: number) {
    const gl = this.context(renderer);
    if (!gl) return true;
    this.retire(gl, now);
    if (this.syncs.length < this.inFlightLimit) return true;
    this.heldFrames++;
    const waited = now - this.waitingSince;
    if (waited > this.longestHoldMs) this.longestHoldMs = waited;
    if (waited < this.maxHoldMs) return false;
    this.forcedFrames++;
    this.measured(now);
    return true;
  }

  /**
   * Drops the fences the GPU has answered, oldest first, so the queue holds only work still running.
   *
   * The wait between the frame `submitted` handed over and the poll that found its fence signalled is
   * folded in here, which is where `frameMs` comes from. A context that will not answer a fence is
   * treated as one that has finished with all of them: holding the draw would cost the reader a frame
   * and the safety window would let it through a tick later anyway.
   */
  private retire(gl: WebGL2RenderingContext, now: number) {
    while (this.syncs.length) {
      const sync = this.syncs[0];
      if (!sync) {
        this.syncs.shift();
        this.measured(now);
        continue;
      }
      let status: number;
      try {
        status = gl.clientWaitSync(sync, 0, 0);
      } catch {
        this.release(gl);
        this.measured(now);
        return;
      }
      if (
        status !== gl.ALREADY_SIGNALED &&
        status !== gl.CONDITION_SATISFIED &&
        status !== gl.WAIT_FAILED
      ) {
        return;
      }
      this.syncs.shift();
      try {
        gl.deleteSync(sync);
      } catch {
        /* the context is gone; the fence went with it */
      }
      this.measured(now);
    }
  }

  /** How many frames the pace is letting the loop run ahead by, for a check to read back. */
  get framesInFlight() {
    return this.inFlightLimit;
  }

  /**
   * How many frames the pace may keep in flight at once.
   *
   * The reader's rule is one — that is what this class is for (see the class comment) — except
   * through the entry, which asks for three and says why there. This is set from the frame loop on
   * every frame, so it returns early when the number has not changed rather than allocating or
   * touching the queue: a policy that walks back down to one leaves the fences already handed over
   * alone and only stops adding new ones.
   */
  setFramesInFlight(frames: number) {
    const next = Math.max(1, Math.min(MAX_QUEUED_FRAMES, Math.round(frames)));
    if (next === this.inFlightLimit) return this.inFlightLimit;
    this.inFlightLimit = next;
    return this.inFlightLimit;
  }

  /** Records that a frame was handed to the GPU just now. */
  submitted(renderer: THREE.WebGLRenderer, now: number) {
    const gl = this.context(renderer);
    if (!gl) return;
    let sync: WebGLSync | null = null;
    try {
      sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      // The fence only measures the frame if it is submitted with it, rather than waiting for the
      // browser's own flush at the end of this task.
      gl.flush();
    } catch {
      sync = null;
    }
    this.syncs.push(sync);
    while (this.syncs.length > MAX_QUEUED_FRAMES) {
      const oldest = this.syncs.shift();
      if (!oldest) continue;
      try {
        gl.deleteSync(oldest);
      } catch {
        /* the context is gone; the fence went with it */
      }
    }
    this.waitingSince = now;
    this.submissions++;
  }

  /**
   * Time one draw all the way to the GPU finishing it.
   *
   * `ready`/`submitted` above answer "may I draw now", which is the poll a frame loop asks anyway
   * and therefore only ever reports the distance between two polls. This answers the other question,
   * once: what does one frame of the reader's own quality cost this machine. The draw is issued with
   * its fence and waited on here, so the number is that frame's own time. The wait yields the main
   * thread between polls, so a screen that is still painting keeps painting while this waits.
   *
   * It deliberately does not fold the sample into `frameMs`: this frame is a warm-up's, drawn on a
   * screen nobody is reading, and the average next to it is the reader's own.
   *
   * Measured 2026-09-28 (docs/TECHNICAL-PLAN.md 第三十一节): the archive's first drawn frame at the
   * reader's own quality on the Intel UHD took 190, 119 and 179 ms, and the screen dropped to twelve
   * presents a second while the opening was still moving. This is the number that keeps the ladder
   * from finding that out in front of the reader.
   */
  async price(renderer: THREE.WebGLRenderer, draw: () => void, limitMs = 2000): Promise<number> {
    const gl = this.context(renderer);
    const started = performance.now();
    draw();
    if (!gl) return performance.now() - started;
    let sync: WebGLSync | null = null;
    try {
      sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      // A fence only measures the frame if it is submitted with it rather than at the end of the
      // task, which is the same reason `submitted` flushes.
      gl.flush();
    } catch {
      sync = null;
    }
    if (!sync) return performance.now() - started;
    const deadline = started + limitMs;
    try {
      for (;;) {
        let status: number;
        try {
          status = gl.clientWaitSync(sync, 0, 0);
        } catch {
          break;
        }
        if (
          status === gl.ALREADY_SIGNALED ||
          status === gl.CONDITION_SATISFIED ||
          status === gl.WAIT_FAILED
        ) {
          break;
        }
        // A fence that never signals must not hold startup: report what has elapsed rather than
        // waiting on a driver that has stopped answering.
        if (performance.now() >= deadline) break;
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    } finally {
      try {
        gl.deleteSync(sync);
      } catch {
        /* the context is gone; the fence went with it */
      }
    }
    return performance.now() - started;
  }

  /**
   * Wait for the frame that has *already* been handed to the GPU, yielding the thread while it
   * draws.
   *
   * `price` above answers "what does one frame cost" and pays for that answer by drawing one.
   * This answers the other half of the same question for a caller that has just drawn: the frame is
   * already submitted, and what the caller needs is the driver to be done with it before the
   * picture changes. Measured 2026-10-01 (docs/TECHNICAL-PLAN.md 第三十一节 ㉛): the viewer's first
   * frame of a session — a second WebGL context, 8 bufferData uploads, two multisampled
   * renderbuffers, a texImage2D and four generateMipmaps over 57 draw calls — was submitted 18 ms
   * before the crossfade started and finished 80 ms *into* it, and the reader saw that as one
   * 71.3 ms frame of a 420 ms transition. The same work done while the archive is still holding its
   * own still picture is invisible.
   *
   * The wait yields the main thread between polls (`setTimeout(0)`), so a screen that is still
   * painting keeps painting. The fence it waits on is the one `submitted` already handed over, and
   * it is released here, which is what lets the frame loop draw again. A fence that never signals
   * must not hold the picture: after `limitMs` this returns what has elapsed.
   *
   * It waits for the frames after that one too, up to `SETTLE_ROUNDS`, because the first frame of a
   * session is followed by the allocations the session's own entry causes: measured 2026-10-01 with
   * only the first frame waited for, the picture was clean for 25 ms and then took 50 ms and 32 ms
   * while the crossfade was already running (probe435, the glass target being reallocated as the
   * camera settled). Waiting for the newest submission instead moves all three into the archive's
   * still picture, where nothing is looking.
   */
  async settle(renderer: THREE.WebGLRenderer, limitMs = 2000): Promise<number> {
    const gl = this.context(renderer);
    const started = performance.now();
    if (!gl) return 0;
    const deadline = started + limitMs;
    try {
      // One round per frame the session has submitted: the fence is re-read every round, so a frame
      // handed over while this waited is waited for as well — that is the point. A frame that comes
      // back already finished means the queue is empty, and the picture may change.
      for (let round = 0; round < SETTLE_ROUNDS; round++) {
        const sync = this.syncs[0];
        if (!sync) break;
        for (;;) {
          // The frame loop or a renderer reset may retire this fence while the async wait yields.
          // Never ask WebGL about that deleted object when this continuation resumes.
          if (this.syncs[0] !== sync) break;
          let status: number;
          try {
            status = gl.clientWaitSync(sync, 0, 0);
          } catch {
            break;
          }
          if (
            status === gl.ALREADY_SIGNALED ||
            status === gl.CONDITION_SATISFIED ||
            status === gl.WAIT_FAILED
          ) {
            break;
          }
          if (performance.now() >= deadline) break;
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
        if (performance.now() >= deadline) break;
        // Retire what has signalled so the next round waits on the frame after it, not on this one.
        this.retire(gl, performance.now());
        // The frame loop is gated on this same fence, so the moment it signals the loop is about to
        // hand over its next frame — and that next frame is the one that would otherwise land on the
        // crossfade. Wait for it to appear rather than deciding here that nothing is left.
        const seen = this.submissions;
        const turn = Math.min(deadline, performance.now() + SETTLE_TURN_MS);
        while (this.submissions === seen && performance.now() < turn) {
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
        if (this.submissions === seen) break;
      }
    } finally {
      // This wait is the reader's own frame finishing, so it is a real draw time and belongs in the
      // average — unlike `price`, whose frame is drawn for a screen nobody is reading.
      this.measured(performance.now());
      this.release(gl);
    }
    return performance.now() - started;
  }

  /** Forgets the fence and its counters, for a check that wants to measure a distance from now. */
  reset() {
    if (this.cachedContext) this.release(this.cachedContext);
    this.syncs.length = 0;
    this.heldFrames = 0;
    this.forcedFrames = 0;
    this.longestHoldMs = 0;
    this.waitingSince = 0;
    this.gpuMs = 0;
    this.gpuSamples = 0;
  }

  /**
   * Forgets the average draw time and the fence in flight, keeping the hold counters.
   *
   * `reset()` is for a check that wants a distance measured from now and takes the counters with
   * it; this one is for a change of picture. A step of the quality ladder changes what a frame
   * costs, so the average collected at the old setting must not vote on the new one, and the fence
   * still in flight was submitted by the old picture. heldFrames, forcedFrames and longestHoldMs
   * are the reader own record of a card that stalled and stay untouched.
   */
  forgetSamples() {
    if (this.cachedContext) this.release(this.cachedContext);
    this.syncs.length = 0;
    this.waitingSince = 0;
    this.gpuMs = 0;
    this.gpuSamples = 0;
  }

  /**
   * Folds one finished draw into the average, and stops counting its wait.
   *
   * A wait the clock cannot explain (a returning tab, a lost context, a suspended process) is not a
   * draw time and is dropped rather than averaged in; the sample count stays behind either way.
   */
  private measured(now: number) {
    const since = this.waitingSince;
    this.waitingSince = 0;
    if (since <= 0) return;
    const waited = now - since;
    if (waited <= 0 || waited > MAX_MEASURED_MS) return;
    this.gpuMs = this.gpuSamples === 0 ? waited : this.gpuMs * (1 - FRAME_WEIGHT) + waited * FRAME_WEIGHT;
    this.gpuSamples++;
  }

  private release(gl: WebGL2RenderingContext) {
    while (this.syncs.length) {
      const sync = this.syncs.shift();
      if (!sync) continue;
      try {
        gl.deleteSync(sync);
      } catch {
        /* the context is gone; the fence went with it */
      }
    }
  }

  /** The renderer's context, once, and only if it is one that can answer a fence. */
  private context(renderer: THREE.WebGLRenderer) {
    if (this.contextLooked && this.cachedContext && !this.cachedContext.isContextLost()) {
      return this.cachedContext;
    }
    this.contextLooked = true;
    const gl = renderer.getContext() as unknown as Partial<WebGL2RenderingContext> | null;
    const capable = Boolean(
      gl &&
        typeof gl.fenceSync === "function" &&
        typeof gl.clientWaitSync === "function" &&
        typeof gl.deleteSync === "function",
    );
    // A context that cannot fence (a lost one, or WebGL 1) leaves the app unpaced rather than
    // undrawing: every method above degrades to "let the frame through".
    this.cachedContext = capable ? (gl as WebGL2RenderingContext) : null;
    if (!this.cachedContext) this.syncs.length = 0;
    return this.cachedContext;
  }
}
