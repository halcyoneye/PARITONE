/* AndroidLiquidGlass LiquidSlider/LiquidToggle visual adaptation, Apache-2.0.
 * The native input still owns drag, keyboard, value, labels and click behavior.
 */
import { springResponse } from "./kyant-glass-motion";

export function bindKyantControlKnobs(root: HTMLElement) {
  const scope = new AbortController(), { signal } = scope;
  const quiet = matchMedia("(forced-colors: active), (prefers-reduced-motion: reduce), (prefers-reduced-transparency: reduce)");
  let finish = () => {};
  let activation = 0;
  const stop = () => { activation++; finish(); finish = () => {}; };
  const enabled = () => !quiet.matches && !document.hidden && document.documentElement.dataset.reduced !== "true" && document.documentElement.dataset.motion !== "reduced";
  root.addEventListener("pointerdown", async (event) => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || input.disabled || event.button !== 0 || !event.isPrimary || !enabled()) return;
    const range = input.type === "range" && input.id !== "compare-slider";
    const toggle = input.type === "checkbox" && input.closest(".setting-row");
    if (!range && !toggle) return;
    stop();
    const token = activation;
    const press = new AbortController();
    const options = { signal: press.signal, capture: true, passive: true };
    const release = (e: PointerEvent) => { if (e.pointerId === event.pointerId) stop(); };
    window.addEventListener("pointerup", release, options);
    window.addEventListener("pointercancel", release, options);
    finish = () => press.abort();
    const module = await import("./glass-optics").catch(() => null);
    if (!module || activation !== token || !input.isConnected) return;
    const knob = document.createElement("span");
    knob.className = "kyant-control-knob";
    knob.setAttribute("aria-hidden", "true");
    (input.closest("dialog[open]") ?? document.body).append(knob);
    const started = performance.now();
    let frame = 0, last = started, previous = 0, velocity = 0, direction = 1;
    const position = () => {
      const box = input.getBoundingClientRect();
      const min = Number(input.min || 0), max = Number(input.max || 100);
      const fraction = range ? (max > min ? (input.valueAsNumber - min) / (max - min) : 0) : Number(input.checked);
      direction = getComputedStyle(input).direction === "rtl" ? -1 : 1;
      const f = direction === 1 ? fraction : 1 - fraction;
      return { x: box.x + (range ? 8 + (box.width - 16) * f : 11.5 + (box.width - 23) * f), y: box.y + box.height / 2, fraction };
    };
    const paint = (time: number) => {
      frame = 0;
      if (!input.isConnected || input.disabled || !enabled()) return stop();
      const { x, y, fraction } = position();
      const dt = Math.max(0.004, (time - last) / 1000);
      velocity = velocity * Math.exp(-16 * dt) + ((fraction - previous) / dt) * (1 - Math.exp(-16 * dt));
      previous = fraction; last = time;
      const t = Math.max(0, time - started) / 1000;
      const limit = (v: number) => Math.max(-0.2, Math.min(0.2, v));
      const v = (direction * velocity) / (range ? 10 : 50);
      const sx = (1.5 + springResponse(t, 0.6, 250, -0.5)[0]) / (1 - limit(v * 0.75));
      const sy = (1.5 + springResponse(t, 0.7, 250, -0.5)[0]) * (1 - limit(v * 0.25));
      knob.style.left = `${x}px`; knob.style.top = `${y}px`;
      knob.style.transform = `translate(-50%,-50%) scale(${sx},${sy})`;
      knob.style.setProperty("--knob-progress", String(Math.min(1, 1 + springResponse(t, 1, 1000, -1)[0])));
      if (knob.dataset.glassOptics === "svg-backdrop") input.dataset.kyantKnob = "true";
      else delete input.dataset.kyantKnob;
      if (t < 0.65 || Math.abs(velocity) > 0.015) frame = requestAnimationFrame(paint);
    };
    previous = position().fraction;
    paint(started);
    const detach = module.attachGlassOptics(knob, knob, range ? "slider" : "switch");
    const schedule = () => { if (!frame) frame = requestAnimationFrame(paint); };
    const state = new MutationObserver(schedule);
    state.observe(knob, { attributes: true, attributeFilter: ["data-glass-optics"] });
    state.observe(input, { attributes: true, attributeFilter: ["disabled", "checked"] });
    state.observe(document.documentElement, { attributes: true, attributeFilter: ["data-reduced", "data-motion"] });
    input.addEventListener("input", schedule, { signal: press.signal });
    finish = () => {
      press.abort(); state.disconnect(); cancelAnimationFrame(frame); detach(); knob.remove();
      delete input.dataset.kyantKnob;
    };
  }, { signal, passive: true });
  window.addEventListener("blur", stop, { signal });
  window.addEventListener("resize", stop, { signal });
  window.addEventListener("scroll", stop, { signal, capture: true, passive: true });
  document.addEventListener("visibilitychange", stop, { signal });
  quiet.addEventListener("change", stop, { signal });
  return () => { scope.abort(); stop(); };
}
