/* Ports the press/drag model from AndroidLiquidGlass LiquidButton.kt and
 * InteractiveHighlight.kt (65ab177e90e5c1d8c62e70cf7755841982da65f6).
 * PARITONE changes: DOM pointer observation without owning click semantics.
 * SPDX-License-Identifier: Apache-2.0
 */
export function springResponse(t: number, damping: number, stiffness: number, delta: number, velocity = 0) {
  const omega = Math.sqrt(stiffness), decay = omega * damping;
  const frequency = omega * Math.sqrt(Math.max(0, 1 - damping ** 2));
  const slope = velocity + decay * delta;
  const s = Math.sin(frequency * t), c = Math.cos(frequency * t);
  const wave = delta * c + slope * (frequency ? s / frequency : t);
  const envelope = Math.exp(-decay * t);
  return [envelope * wave, envelope * (slope * c - delta * frequency * s - decay * wave)];
}

export function buttonPose(w: number, h: number, dx: number, dy: number, press: number) {
  const minimum = Math.min(w, h), maximum = Math.max(w, h);
  const angle = Math.atan2(dy, dx), drag = 4 / h, base = 1 + drag * press;
  return {
    x: minimum * Math.tanh(0.05 * dx / minimum),
    y: minimum * Math.tanh(0.05 * dy / minimum),
    sx: base + drag * Math.abs(Math.cos(angle) * dx / maximum) * Math.min(w / h, 1),
    sy: base + drag * Math.abs(Math.sin(angle) * dy / maximum) * Math.min(h / w, 1),
  };
}

export function attachKyantPress(button: HTMLButtonElement) {
  const scope = new AbortController(), { signal } = scope;
  const motion = matchMedia("(prefers-reduced-motion: reduce), (forced-colors: active)");
  const root = document.documentElement;
  let rect: DOMRect | undefined, pointer: AbortController | undefined, key = "";
  let frame = 0, since = 0, to = 0, from = 0, speed = 0;
  let ox = 0, oy = 0, dx = 0, dy = 0;
  const still = () => motion.matches || root.dataset.reduced === "true" || root.dataset.motion === "reduced" || document.hidden;
  const allowed = () => !still() && button.isConnected && !button.disabled && button.getAttribute("aria-disabled") !== "true" && button.getAttribute("aria-busy") !== "true";
  const response = (now: number) => springResponse(Math.max(0, now - since) / 1000, 0.5, 300, from - to, speed);
  const reset = () => {
    pointer?.abort(); pointer = undefined;
    cancelAnimationFrame(frame); frame = 0;
    rect = undefined; key = ""; from = speed = to = dx = dy = 0;
    delete button.dataset.kyantPress;
    for (const name of ["pose", "press", "light-x", "light-y", "light-radius"])
      button.style.removeProperty(`--kyant-${name}`);
  };
  const paint = (now: number) => {
    frame = 0;
    if (!allowed() || !rect) return reset();
    const [error] = response(now);
    if (!to && now - since >= 850) return reset();
    const press = Math.max(0, to + error);
    const span = (d: number) => Math.min(Math.max(rect!.width, rect!.height), Math.max(-Math.max(rect!.width, rect!.height), d));
    const drift = to ? 1 : springResponse(Math.max(0, now - since) / 1000, 0.5, 300, 1)[0];
    const x = span(dx) * drift, y = span(dy) * drift;
    const pose = buttonPose(rect.width, rect.height, x, y, press);
    button.style.setProperty("--kyant-pose", `translate(${pose.x}px,${pose.y}px) scale(${pose.sx},${pose.sy})`);
    button.style.setProperty("--kyant-press", String(press));
    button.style.setProperty("--kyant-light-x", `${Math.min(rect.width, Math.max(0, ox + x))}px`);
    button.style.setProperty("--kyant-light-y", `${Math.min(rect.height, Math.max(0, oy + y))}px`);
    button.style.setProperty("--kyant-light-radius", `${Math.min(rect.width, rect.height)}px`);
    if (now - since < 850) frame = requestAnimationFrame(paint);
  };
  const schedule = () => { if (!frame) frame = requestAnimationFrame(paint); };
  const target = (value: number) => {
    const now = performance.now();
    const [error, velocity] = response(now);
    from = to + error; speed = velocity; to = value; since = now;
    schedule();
  };
  const start = (x?: number, y?: number) => {
    rect = button.getBoundingClientRect();
    if (!rect.width || !rect.height) { reset(); return false; }
    ox = x === undefined ? rect.width / 2 : x - rect.left;
    oy = y === undefined ? rect.height / 2 : y - rect.top;
    dx = dy = 0;
    button.dataset.kyantPress = "true";
    target(1);
    return true;
  };
  button.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || !event.isPrimary || pointer || key || !allowed() || !start(event.clientX, event.clientY)) return;
    pointer = new AbortController();
    const options = { signal: pointer.signal, passive: true, capture: true };
    window.addEventListener("pointermove", (move) => {
      if (move.pointerId !== event.pointerId) return;
      dx = move.clientX - event.clientX; dy = move.clientY - event.clientY;
      schedule();
    }, options);
    const release = (end: PointerEvent) => {
      if (end.pointerId !== event.pointerId) return;
      pointer?.abort(); pointer = undefined; target(0);
    };
    window.addEventListener("pointerup", release, options);
    window.addEventListener("pointercancel", release, options);
  }, { signal, passive: true });
  button.addEventListener("keydown", (event) => {
    if (!event.repeat && !key && !pointer && (event.key === " " || event.key === "Enter") && allowed() && start()) key = event.key;
  }, { signal });
  button.addEventListener("keyup", (event) => {
    if (event.key === key) { key = ""; target(0); }
  }, { signal });
  button.addEventListener("blur", reset, { signal });
  window.addEventListener("blur", reset, { signal });
  motion.addEventListener("change", reset, { signal });
  document.addEventListener("visibilitychange", reset, { signal });
  return () => { scope.abort(); reset(); };
}
