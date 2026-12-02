import { controlIcon } from './control-icons';

const MIN = 50, MAX = 150, STEP = 5, DEFAULT = 100, HIT_SLOP = 5, WHEEL_STEP = 40;

export function homeScanControlsMarkup() {
  const marks = Array.from({ length: 11 }, (_, i) => `<i${i === 5 ? ' class="scan-speed-default"' : ''} style="--scan-tick-at:${i * 10}"></i>`).join('');
  return `<div class="scan-transport-controls" role="group" aria-label="摄影展示控制">
    <button type="button" id="home-previous" data-glass-variant="surface" aria-label="上一张照片" disabled>${controlIcon('left')}</button>
    <div class="scan-speed" data-playing="false">
      <input type="range" id="home-speed" aria-label="传送带速度" min="${MIN / 100}" max="${MAX / 100}" step="${STEP / 100}" value="${DEFAULT / 100}" disabled>
      <div class="scan-speed-track">
        <div class="scan-speed-marks" aria-hidden="true">${marks}</div>
        <button type="button" id="home-pause" data-glass-variant="surface" aria-label="继续展示" aria-description="也可左右拖动按钮调节速度" disabled>
          ${controlIcon('play')}${controlIcon('pause')}
        </button>
      </div>
    </div>
    <button type="button" id="home-next" data-glass-variant="surface" aria-label="下一张照片" disabled>${controlIcon('right')}</button>
  </div>`;
}

type TransportState = { speed: number; paused: boolean };

/** Owned by the home page, not by a replaceable set of photo cards. */
export function bindHomeScanControls(host: HTMLElement, change: (state: TransportState) => void) {
  const ruler = host.querySelector<HTMLElement>('.scan-speed')!;
  const track = host.querySelector<HTMLElement>('.scan-speed-track')!;
  const range = host.querySelector<HTMLInputElement>('#home-speed')!;
  const toggle = host.querySelector<HTMLButtonElement>('#home-pause')!;
  let percent = DEFAULT, paused = false, reduced = false, available = false, wheel = 0;
  let gesture: { id: number; x: number; y: number; offset: number; thumb: boolean; moved: boolean } | undefined;
  const state = () => ({ speed: percent / 100, paused });

  function render() {
    const disabled = reduced || !available;
    const playing = !disabled && !paused;
    range.disabled = toggle.disabled = disabled;
    range.valueAsNumber = percent / 100;
    const multiplier = `${(percent / 100).toFixed(2)} 倍`;
    range.setAttribute('aria-valuetext', multiplier);
    range.setAttribute('aria-description', `当前速度 ${multiplier}。使用左右方向键调节速度`);
    toggle.setAttribute('aria-label', playing ? '暂停展示' : reduced ? '继续展示（已开启减少动效）' : '继续展示');
    ruler.dataset.playing = String(playing);
    ruler.dataset.disabled = String(disabled);
    ruler.style.setProperty('--scan-speed-position', String(percent - MIN));
  }

  function setSpeed(value: number) {
    const next = Math.max(MIN, Math.min(MAX, Math.round(value / STEP) * STEP));
    if (next === percent) return;
    percent = next;
    render();
    change(state());
  }

  function togglePlay() {
    if (toggle.disabled) return;
    paused = !paused;
    render();
    change(state());
  }

  function finishGesture() {
    const id = gesture?.id;
    gesture = undefined;
    delete ruler.dataset.dragging;
    delete toggle.dataset.held;
    ruler.style.removeProperty('--scan-speed-preview');
    if (id !== undefined && ruler.hasPointerCapture(id)) ruler.releasePointerCapture(id);
  }

  function speedAt(x: number, preview = false) {
    const bounds = track.getBoundingClientRect();
    if (bounds.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (x - bounds.left) / bounds.width));
    if (preview) ruler.style.setProperty('--scan-speed-preview', String(ratio * 100));
    setSpeed(MIN + (MAX - MIN) * ratio);
  }

  function knobHit(event: PointerEvent) {
    const bounds = toggle.getBoundingClientRect();
    const dx = event.clientX - (bounds.left + bounds.width / 2);
    const dy = event.clientY - (bounds.top + bounds.height / 2);
    return { inside: Math.hypot(dx, dy) <= bounds.width / 2, dx };
  }

  range.addEventListener('input', () => setSpeed(range.valueAsNumber * 100));
  // Programmatic focus on pointerdown can inherit the browser's keyboard focus style.
  for (const control of [range, toggle]) {
    const clearPointerFocus = () => { delete control.dataset.pointerFocus; };
    control.addEventListener('blur', clearPointerFocus);
    control.addEventListener('keydown', clearPointerFocus);
  }
  // Pointer activation is resolved on release. Native keyboard and AT clicks have detail 0.
  toggle.addEventListener('click', event => { if (event.detail === 0) togglePlay(); });
  ruler.addEventListener('pointerdown', event => {
    if (range.disabled || gesture || !event.isPrimary || event.button !== 0) return;
    const { inside: thumb, dx } = knobHit(event);
    gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, thumb,
      offset: thumb ? dx : 0, moved: false };
    if (thumb) toggle.dataset.held = '';
    ruler.setPointerCapture(event.pointerId);
    event.preventDefault();
    const control = thumb ? toggle : range;
    control.dataset.pointerFocus = '';
    control.focus({ preventScroll: true });
  });
  function moveGesture(event: PointerEvent) {
    const g = gesture;
    if (!g || event.pointerId !== g.id) return;
    if (!g.moved) {
      const dx = Math.abs(event.clientX - g.x), dy = Math.abs(event.clientY - g.y);
      if (dy >= HIT_SLOP && dy > dx) { finishGesture(); return; }
      if (dx < HIT_SLOP) return;
      g.moved = true;
      ruler.dataset.dragging = 'true';
    }
    speedAt(event.clientX - g.offset, true);
  }
  // Also track events dispatched elsewhere in the window when capture is unavailable.
  window.addEventListener('pointermove', event => {
    if (gesture?.id !== event.pointerId) return;
    if (!(event.buttons & 1)) { finishGesture(); return; }
    moveGesture(event);
  });
  window.addEventListener('pointerup', event => {
    if (gesture?.id !== event.pointerId) return;
    moveGesture(event);
    if (!gesture) return;
    if (!gesture.moved) {
      if (gesture.thumb) {
        if (knobHit(event).inside) togglePlay();
      } else {
        const bounds = ruler.getBoundingClientRect();
        if (event.clientX >= bounds.left && event.clientX < bounds.right &&
            event.clientY >= bounds.top && event.clientY < bounds.bottom) speedAt(event.clientX);
      }
    }
    finishGesture();
  });
  const cancelPointer = (event: PointerEvent) => { if (gesture?.id === event.pointerId) finishGesture(); };
  window.addEventListener('pointercancel', cancelPointer);
  ruler.addEventListener('lostpointercapture', cancelPointer);
  window.addEventListener('blur', finishGesture);
  ruler.addEventListener('pointerleave', () => { wheel = 0; });
  ruler.addEventListener('wheel', event => {
    if (range.disabled || gesture || event.ctrlKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    const delta = -event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? WHEEL_STEP : 1);
    if (!delta) return;
    if ((delta > 0 && percent === MAX) || (delta < 0 && percent === MIN)) { wheel = 0; return; }
    event.preventDefault();
    if (Math.sign(wheel) !== Math.sign(delta)) wheel = 0;
    wheel += delta;
    const steps = Math.trunc(wheel / WHEEL_STEP);
    if (!steps) return;
    wheel -= steps * WHEEL_STEP;
    setSpeed(percent + steps * STEP);
  }, { passive: false });

  render();
  return {
    state,
    setAvailability(hasPhotos: boolean, prefersReduced: boolean) {
      available = hasPhotos;
      reduced = prefersReduced;
      if (!available || reduced) { finishGesture(); wheel = 0; }
      render();
    },
  };
}
