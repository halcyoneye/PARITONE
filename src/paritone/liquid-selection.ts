import "./liquid-selection.css";
import { springResponse } from "./kyant-glass-motion";
import { createYzrtGlassShell } from "./yzrt-glass";

const profiles = {
  nav: {
    attr: "aria-current",
    value: "page",
    omega: 30,
    damping: 0.77,
    stretch: 0.067,
    over: 2.6,
    ms: 280,
  },
  compare: {
    attr: "aria-pressed",
    value: "true",
    omega: 42,
    damping: 1,
    stretch: 0.023,
    over: 0,
    ms: 190,
  },
  recipe: {
    attr: "aria-selected",
    value: "true",
    omega: 35,
    damping: 0.83,
    stretch: 0.045,
    over: 1.8,
    ms: 235,
  },
} as const;
type Geometry = { center: number; width: number; top: number; height: number };
type Pose = { center: number; width: number; speed: number };
type Flight = { animation: Animation; sample: (ms: number) => Pose };
const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));
const sameGeometry = (a: Geometry, b: Geometry | undefined) =>
  a.center === b?.center &&
  a.width === b.width &&
  a.top === b.top &&
  a.height === b.height;

function spring(
  profile: (typeof profiles)[keyof typeof profiles],
  origin: Pose,
  target: Geometry,
) {
  const from = origin.center - target.center,
    direction = Math.sign(from);
  const decay = profile.omega * profile.damping;
  const frequency = profile.omega * Math.sqrt(1 - profile.damping ** 2);
  const slope = origin.speed + decay * from;
  return (ms: number): Pose => {
    if (ms >= profile.ms)
      return { center: target.center, width: target.width, speed: 0 };
    const t = Math.max(0, ms) / 1000,
      e = Math.exp(-decay * t);
    const s = Math.sin(frequency * t),
      c = Math.cos(frequency * t);
    const wave = from * c + slope * (frequency ? s / frequency : t);
    let offset = e * wave,
      speed = e * (slope * c - from * frequency * s - decay * wave);
    if (direction && offset * direction < -profile.over) {
      offset = -profile.over * direction;
      speed = 0;
    }
    return {
      center: target.center + offset,
      width: target.width + (origin.width - target.width) * Math.exp(-26 * t),
      speed,
    };
  };
}

/** Existing ARIA state owns selection; the indicator is a decorative follower. */
export function bindLiquidSelection(
  track: HTMLElement,
  mode: keyof typeof profiles | "intent",
) {
  const profile = profiles[mode === "intent" ? "compare" : mode];
  const root = document.documentElement;
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const forced = matchMedia("(forced-colors: active)");
  const shouldSnap = () =>
    motion.matches ||
    forced.matches ||
    root.dataset.reduced === "true" ||
    root.dataset.motion === "reduced" ||
    document.hidden;
  const buttons = [
    ...track.querySelectorAll<HTMLButtonElement>(":scope > button"),
  ];
  const glass = document.createElement("span");
  glass.className = "liquid-selection";
  glass.setAttribute("aria-hidden", "true");
  if (mode !== "nav") glass.append(createYzrtGlassShell());
  track.dataset.liquidSelection = mode;
  track.prepend(glass);

  let selected: HTMLButtonElement | undefined;
  let destination: Geometry | undefined;
  let flight: Flight | undefined;
  let geometry = new Map<HTMLButtonElement, Geometry>();
  let baseWidth = 0,
    trackWidth = 0;
  const measure = (button: HTMLButtonElement): Geometry => ({
    center: button.offsetLeft + button.offsetWidth / 2,
    width: button.offsetWidth - (mode === "nav" ? 4 : 0),
    top: button.offsetTop + (mode === "nav" ? 1 : 0),
    height: button.offsetHeight - (mode === "nav" ? 2 : 0),
  });
  const transform = ({ center, width, speed }: Pose) => {
    const stretch =
      Math.min(1, Math.abs(speed) / (width * 16)) * profile.stretch;
    const drawnWidth = Math.min(trackWidth, width * (1 + stretch));
    const visible = clamp(center, drawnWidth / 2, trackWidth - drawnWidth / 2);
    return `translate3d(${visible - baseWidth / 2}px,0,0) scale(${drawnWidth / baseWidth},${1 - 0.58 * stretch})`;
  };
  const stop = () => {
    flight?.animation.cancel();
    flight = undefined;
    delete glass.dataset.glassMoving;
  };
  const sync = (animate: boolean) => {
    const button = buttons.find(
      (b) => b.getAttribute(profile.attr) === profile.value && geometry.has(b),
    );
    const next = button && geometry.get(button);
    if (!next || !trackWidth) {
      stop();
      selected = undefined;
      destination = undefined;
      delete track.dataset.liquidSelectionReady;
      return;
    }
    if (animate && button === selected && sameGeometry(next, destination))
      return;
    const oldTime = flight?.animation.currentTime;
    const origin =
      flight && typeof oldTime === "number"
        ? flight.sample(oldTime)
        : destination && {
            center: destination.center,
            width: destination.width,
            speed: 0,
          };
    const slide =
      animate &&
      origin &&
      selected !== button &&
      destination?.top === next.top &&
      destination.height === next.height &&
      !shouldSnap();
    selected = button;
    destination = next;
    stop();
    // The settled face has the same unscaled corners as a standalone button.
    if (baseWidth !== next.width) {
      baseWidth = next.width;
      glass.style.width = baseWidth + "px";
    }
    glass.style.top = next.top + "px";
    glass.style.height = next.height + "px";
    track.dataset.liquidSelectionReady = "true";
    glass.style.transform = transform({
      center: next.center,
      width: next.width,
      speed: 0,
    });
    if (!slide || !origin) return;

    // Sample the spring once so only the compositor moves the prepainted material.
    const sample = spring(profile, origin, next);
    const steps = Math.ceil(profile.ms / 8);
    const keyframes = Array.from({ length: steps + 1 }, (_, i) => ({
      transform: transform(sample((profile.ms * i) / steps)),
    }));
    const animation = glass.animate(keyframes, { duration: profile.ms });
    glass.dataset.glassMoving = "true";
    flight = { animation, sample };
    animation.onfinish = () => {
      if (flight?.animation === animation) {
        flight = undefined;
        delete glass.dataset.glassMoving;
      }
    };
  };

  const snap = () => sync(false);
  const measureTrack = () => {
    const nextWidth = track.clientWidth;
    const nextGeometry = new Map<HTMLButtonElement, Geometry>();
    for (const button of buttons) {
      const box = measure(button);
      if (nextWidth && box.width > 0 && box.height > 0)
        nextGeometry.set(button, box);
    }
    if (
      nextWidth === trackWidth &&
      nextGeometry.size === geometry.size &&
      [...nextGeometry].every(([button, box]) =>
        sameGeometry(box, geometry.get(button)),
      )
    )
      return;
    trackWidth = nextWidth;
    geometry = nextGeometry;
    snap();
  };
  const resize = new ResizeObserver(measureTrack);
  const state = new MutationObserver(() => sync(true));
  const preferences = new MutationObserver(snap);
  resize.observe(track);
  for (const button of buttons) {
    resize.observe(button);
    state.observe(button, {
      attributes: true,
      attributeFilter: [profile.attr],
    });
  }
  preferences.observe(root, {
    attributes: true,
    attributeFilter: ["data-reduced", "data-motion"],
  });
  motion.addEventListener("change", snap);
  forced.addEventListener("change", snap);
  document.addEventListener("visibilitychange", snap);
  // Drag only the selected pill within local tabs. Global navigation keeps its
  // ordinary click semantics so dragging cannot leave the current project.
  const gestures = new AbortController();
  if (mode !== "nav") {
    const { signal } = gestures;
    let drag: { id: number; x: number; y: number; last: number; time: number; active: boolean; origin: Geometry; target: HTMLButtonElement | undefined } | undefined;
    let suppress = 0;
    track.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || !event.isPrimary || shouldSnap() || !destination || !selected?.contains(event.target as Node)) return;
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, last: event.clientX, time: event.timeStamp, active: false, origin: destination, target: selected };
    }, { signal, passive: true });
    window.addEventListener("pointermove", (event) => {
      if (!drag || event.pointerId !== drag.id) return;
      if (shouldSnap() || !track.isConnected) { drag = undefined; snap(); return; }
      const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
      if (!drag.active && Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 6) { drag = undefined; return; }
      if (!drag.active && Math.abs(dx) < 6) return;
      if (!drag.active) { stop(); drag.active = true; glass.dataset.glassMoving = "true"; }
      const cssScale = track.getBoundingClientRect().width / track.offsetWidth || 1;
      const center = clamp(drag.origin.center + dx / cssScale, drag.origin.width / 2, trackWidth - drag.origin.width / 2);
      const speed = clamp(1000 * (event.clientX - drag.last) / Math.max(4, event.timeStamp - drag.time) / cssScale, -2000, 2000);
      drag.last = event.clientX; drag.time = event.timeStamp;
      const pose = { center, width: drag.origin.width, speed };
      glass.style.transform = transform(pose);
      let distance = Infinity;
      for (const [button, box] of geometry) {
        const difference = Math.abs(center - box.center);
        if (!button.disabled && box.top === drag.origin.top && difference < distance) { drag.target = button; distance = difference; }
      }
    }, { signal, passive: true });
    const release = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.id) return;
      const done = drag; drag = undefined;
      if (!done.active) return;
      suppress = performance.now() + 80;
      const target = event.type === "pointerup" && !shouldSnap() ? done.target : selected;
      const dx = done.last - done.x;
      const cssScale = track.getBoundingClientRect().width / track.offsetWidth || 1;
      const center = clamp(done.origin.center + dx / cssScale, done.origin.width / 2, trackWidth - done.origin.width / 2);
      target?.click();
      sync(false);
      if (!destination || shouldSnap()) return;
      const end = destination;
      const sample = (ms: number) => {
        const [offset, speed] = springResponse(ms / 1000, 1, 1000, center - end.center);
        return { center: end.center + offset, width: end.width, speed };
      };
      const animation = glass.animate(Array.from({ length: 31 }, (_, i) => ({ transform: transform(sample(i * 8)) })), { duration: 240 });
      flight = { animation, sample }; glass.dataset.glassMoving = "true";
      animation.onfinish = () => { if (flight?.animation === animation) { flight = undefined; delete glass.dataset.glassMoving; } };
    };
    window.addEventListener("pointerup", release, { signal });
    window.addEventListener("pointercancel", release, { signal });
    window.addEventListener("blur", () => { if (drag) { drag = undefined; snap(); } }, { signal });
    track.addEventListener("click", (event) => {
      if (event.isTrusted && event.detail && performance.now() < suppress) { event.preventDefault(); event.stopImmediatePropagation(); suppress = 0; }
    }, { signal, capture: true });
  }
  measureTrack();
  return () => {
    gestures.abort();
    stop();
    resize.disconnect();
    state.disconnect();
    preferences.disconnect();
    motion.removeEventListener("change", snap);
    forced.removeEventListener("change", snap);
    document.removeEventListener("visibilitychange", snap);
    glass.remove();
    delete track.dataset.liquidSelection;
    delete track.dataset.liquidSelectionReady;
  };
}
