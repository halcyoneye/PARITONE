/** Presentation geometry. No project, recipe or engine state is written here. */
export const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
export const modulo = (n: number, m: number) => ((n % m) + m) % m;
export const reveal = (p: number, from: number, to: number) => {
  const t = clamp01((p - from) / (to - from));
  return t * t * (3 - 2 * t);
};
/** Preserve fractional frame time across variable native rAF refresh rates.
 * Missed deadlines are skipped, never replayed as a burst of catch-up paints. */
export function nextScanPaint(previous: number, now: number, rate: number) {
  const interval = 1000 / rate;
  return previous ? previous + interval * Math.max(1, Math.floor((now - previous) / interval) + 1) : now + interval;
}
/** One continuous field across the scan; negative distance is decoded output. */
export function scanFieldOpacity(distance: number, band: number, reach: number) {
  return distance >= 0
    ? 1 - reveal(distance, 0, band)
    : 1 - reveal(-distance, reach * .3, reach);
}
/** Arrival remains monotonic, including the first/last pixels of a frame.
 * The taper closes the final output at completion without an extra timer. */
export function scanArrival(sourceX: number, width: number, settle = 1) {
  const lag = Math.min(76, width * .12);
  return sourceX + lag * Math.sin(Math.PI * clamp01(sourceX / width)) * settle;
}
export function scanInkFront(cut: number, width: number, settle = 1) {
  let lo = 0, hi = Math.max(0, Math.min(width, cut));
  for (let i = 0; i < 14; i++) {
    const mid = (lo + hi) / 2;
    if (scanArrival(mid, width, settle) > cut) hi = mid; else lo = mid;
  }
  return cut >= width ? width : (lo + hi) / 2;
}
export function scanSeed(instance: number, particle: number) {
  let n = Math.imul(instance + 1, 374761393) ^ Math.imul(particle + 7, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}
export type ScanAnchor = { index: number; progress: number };
export class HomeScanMotion {
  width = 1; gap = 1; scanX = 0; count: number;
  offset = 0; velocity = 0;
  completions = 0;
  private completed = new Map<number, number>();
  constructor(count: number) { this.count = Math.max(1, count); }
  resetCount(count: number) {
    this.count = Math.max(1, count);
    this.completed.clear();
  }
  get span() { return this.width + this.gap; }
  get period() { return this.span * this.count; }
  x(index: number) { return modulo(this.offset + index * this.span + this.span, this.period) - this.span; }
  progress(index: number) {
    const p = clamp01((this.scanX - this.x(index)) / this.width);
    // Modulo arithmetic with fractional responsive gaps can leave a nominal
    // endpoint one machine epsilon short. Keep terminal render states exact.
    return p < 1e-12 ? 0 : p > 1 - 1e-12 ? 1 : p;
  }
  anchor(): ScanAnchor {
    let nearest = 0, distance = Infinity;
    for (let i = 0; i < this.count; i++) {
      const p = this.progress(i), d = Math.abs(this.x(i) + this.width / 2 - this.scanX);
      if (p > 0 && p < 1) return { index: i, progress: p };
      if (d < distance) { nearest = i; distance = d; }
    }
    return { index: nearest, progress: this.progress(nearest) };
  }
  resize(width: number, gap: number, scanX: number, anchor = this.anchor()) {
    const previousCycles = Array.from({ length: this.count }, (_, i) => Math.floor((this.offset + i * this.span + this.span) / this.period));
    this.width = Math.max(1, width); this.gap = Math.max(0, gap); this.scanX = scanX;
    this.offset = scanX - anchor.progress * this.width - anchor.index * this.span;
    for (const [index, completedCycle] of this.completed) {
      const cycle = Math.floor((this.offset + index * this.span + this.span) / this.period);
      this.completed.set(index, completedCycle + cycle - previousCycles[index]);
    }
    this.velocity = 0;
  }
  seek(index: number, progress = .8) {
    this.velocity = 0;
    this.offset = this.scanX - clamp01(progress) * this.width - modulo(index, this.count) * this.span;
  }
  drag(dx: number) { this.velocity = 0; this.offset += dx; }
  advance(seconds: number, factor = 1) {
    const dt = Math.max(0, Math.min(.05, seconds));
    const target = -this.width / 6 * factor;
    this.velocity += (target - this.velocity) * (1 - Math.exp(-10 * dt));
    const delta = this.velocity * dt;
    for (let i = 0; i < this.count; i++) {
      const distance = this.x(i) + this.width - this.scanX;
      const currentCycle = Math.floor((this.offset + i * this.span + this.span) / this.period);
      if (distance > .00001 && distance <= -delta + .00001 && this.completed.get(i) !== currentCycle) {
        // Completion is an observation, never a command to stop or discard dt.
        this.completed.set(i, currentCycle);
        this.completions++;
      }
    }
    this.offset += delta;
  }
}

/** Encoded preview brightness, explicitly not linear luminance or exposure. */
export function previewBrightness(data: ArrayLike<number>): [number, number, number] {
  const counts = [0, 0, 0];
  for (let i = 0; i + 3 < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    const weighted = 2126 * data[i] + 7152 * data[i + 1] + 722 * data[i + 2];
    counts[weighted < 850000 ? 0 : weighted < 1700000 ? 1 : 2]++;
  }
  const total = counts.reduce((a, b) => a + b, 0);
  if (!total) throw new Error('预览中没有可取样的不透明像素');
  const exact = counts.map(n => n * 100 / total), rounded = exact.map(Math.floor);
  const order = [0, 1, 2].sort((a, b) => (exact[b] - rounded[b]) - (exact[a] - rounded[a]) || a - b);
  const missing = 100 - rounded.reduce((a, b) => a + b, 0);
  for (let n = 0; n < missing; n++) rounded[order[n]]++;
  return rounded as [number, number, number];
}
