import { applyLut, type Lut3D } from './cube.ts';
import type { RgbImage } from './statistics.ts';
export function measureFilmLut(source: RgbImage, lut: Lut3D) {
  const n = source.width * source.height;
  const stride = Math.max(1, Math.ceil(n / 32768));
  const divisor = source.maxValue ?? 255;
  let samples = 0, weight = 0, shift = 0, luma = 0;
  let nearBlackBefore = 0, nearBlackAfter = 0, nearWhiteBefore = 0, nearWhiteAfter = 0;
  const y = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
  for (let p = 0; p < n; p += stride) {
    const alpha = source.alpha?.[p] ?? 1;
    if (alpha <= 0.001) continue;
    const r = source.data[p * 3] / divisor, g = source.data[p * 3 + 1] / divisor, b = source.data[p * 3 + 2] / divisor;
    const out = applyLut(lut, r, g, b);
    const before = y(r, g, b), after = y(out.r, out.g, out.b);
    samples++;
    weight += alpha;
    shift += alpha * (Math.abs(r - out.r) + Math.abs(g - out.g) + Math.abs(b - out.b)) / 3;
    luma += alpha * (after - before);
    if (before <= 0.02) nearBlackBefore += alpha;
    if (after <= 0.02) nearBlackAfter += alpha;
    if (before >= 0.98) nearWhiteBefore += alpha;
    if (after >= 0.98) nearWhiteAfter += alpha;
  }
  if (!weight) return undefined;
  return { samples, meanRgbShift: shift / weight, meanLumaChange: luma / weight,
    nearBlackBefore: nearBlackBefore / weight, nearBlackAfter: nearBlackAfter / weight,
    nearWhiteBefore: nearWhiteBefore / weight, nearWhiteAfter: nearWhiteAfter / weight };
}
