import type { RgbImage } from "../color/statistics.ts";
import { applyLut, fromCube } from "../color/match.ts";
import { compileAdjustment, type Rgb } from "./models.ts";
import { measureGuideError } from "./metrics.ts";
import type { GuideAdjustment, GuideAnalysisImage } from "./types.ts";

/** Deterministic, pixel-centred bilinear analysis resampling; never changes saved photos. */
export function analysisImage(
  image: RgbImage,
  originalWidth = image.width,
  originalHeight = image.height,
  max = 960,
): GuideAnalysisImage {
  const scale = Math.min(1, max / Math.max(image.width, image.height));
  const width = Math.max(1, Math.round(image.width * scale)),
    height = Math.max(1, Math.round(image.height * scale));
  return {
    ...resizeImage(image, width, height),
    originalWidth,
    originalHeight,
  };
}
export function resizeImage(
  image: RgbImage,
  width: number,
  height: number,
): { width: number; height: number; data: Float32Array; alpha?: Float32Array } {
  const data = new Float32Array(width * height * 3),
    alpha = image.alpha ? new Float32Array(width * height) : undefined,
    d = image.maxValue ?? 255;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const sx = Math.max(
          0,
          Math.min(image.width - 1, ((x + 0.5) * image.width) / width - 0.5),
        ),
        sy = Math.max(
          0,
          Math.min(image.height - 1, ((y + 0.5) * image.height) / height - 0.5),
        );
      const x0 = Math.floor(sx),
        y0 = Math.floor(sy),
        fx = sx - x0,
        fy = sy - y0,
        idx = y * width + x;
      const points = [
        [y0 * image.width + x0, (1 - fx) * (1 - fy)],
        [y0 * image.width + Math.min(x0 + 1, image.width - 1), fx * (1 - fy)],
        [Math.min(y0 + 1, image.height - 1) * image.width + x0, (1 - fx) * fy],
        [
          Math.min(y0 + 1, image.height - 1) * image.width +
            Math.min(x0 + 1, image.width - 1),
          fx * fy,
        ],
      ];
      let alphaValue = 0;
      for (const [p, w] of points) {
        for (let c = 0; c < 3; c++)
          data[idx * 3 + c] += (image.data[p * 3 + c] / d) * w;
        if (alpha) alphaValue += image.alpha![p] * w;
      }
      if (alpha) alpha[idx] = alphaValue;
    }
  return { width, height, data, alpha };
}
export function previewPixels(
  source: RgbImage,
  cube: string,
  adjustments: GuideAdjustment[],
  baseline?: RgbImage,
) {
  const image = analysisImage(source, source.width, source.height, 480),
    base = baseline ? resizeImage(baseline, image.width, image.height) : image;
  const lut = fromCube(cube);
  if (!lut) throw new Error("当前 LUT 无效");
  const render = (pixels: Float32Array, model: (rgb: Rgb) => Rgb) => {
    const rgba = new Uint8ClampedArray(image.width * image.height * 4);
    for (let p = 0; p < image.width * image.height; p++) {
      const result = model([
        pixels[p * 3],
        pixels[p * 3 + 1],
        pixels[p * 3 + 2],
      ]);
      result.forEach((v, c) => {
        rgba[p * 4 + c] = v * 255;
      });
      rgba[p * 4 + 3] = (image.alpha?.[p] ?? 1) * 255;
    }
    return rgba;
  };
  const target = render(image.data, (r) => {
    const t = applyLut(lut, ...r);
    return [t.r, t.g, t.b];
  });
  const previews = [render(base.data, (r) => r)];
  const models = adjustments.map(compileAdjustment);
  const renderedLayers = models.map(() => new Uint8ClampedArray(previews[0].length));
  for (let p = 0; p < image.width * image.height; p++) {
    let rgb: Rgb = [base.data[p * 3], base.data[p * 3 + 1], base.data[p * 3 + 2]];
    models.forEach((model, i) => {
      rgb = model(rgb);
      const rgba = renderedLayers[i];
      for (let c = 0; c < 3; c++) rgba[p * 4 + c] = rgb[c] * 255;
      rgba[p * 4 + 3] = previews[0][p * 4 + 3];
    });
  }
  previews.push(...renderedLayers);
  return {
    width: image.width,
    height: image.height,
    source: render(image.data, (r) => r),
    target,
    actual: baseline ? previews[0] : undefined,
    previews,
  };
}

export type HighlightRisk = { channel: 0 | 1 | 2; previous: number; current: number; target: number };

export const highlightPercent = (rate: number) => `${(rate * 100).toFixed(2)}%`;

export function highlightReview(source: RgbImage, cube: string, adjustments: GuideAdjustment[], bitDepth: 8 | 16, baseline?: RgbImage) {
  const lut = fromCube(cube);
  if (!lut) return undefined;
  const a = analysisImage(source);
  const b = baseline ? resizeImage(baseline, a.width, a.height) : a;
  const models = adjustments.map(compileAdjustment);
  const counts = Array.from({ length: models.length + 1 }, () => [0, 0, 0]);
  const target = [0, 0, 0];
  const max = bitDepth === 16 ? 65535 : 255;
  const count = (total: number[], rgb: Rgb) => {
    for (let c = 0; c < 3; c++) if (Math.round(rgb[c] * max) >= max) total[c]++;
  };
  let samples = 0;
  for (let p = 0; p < a.width * a.height; p++) {
    if ((a.alpha?.[p] ?? 1) < 1 - 1e-6 || (b.alpha?.[p] ?? 1) < 1 - 1e-6) continue;
    samples++;
    const j = p * 3;
    const t = applyLut(lut, a.data[j], a.data[j + 1], a.data[j + 2]);
    count(target, [t.r, t.g, t.b]);
    let rgb: Rgb = [b.data[j], b.data[j + 1], b.data[j + 2]];
    count(counts[0], rgb);
    models.forEach((model, i) => {
      rgb = model(rgb);
      count(counts[i + 1], rgb);
    });
  }
  if (!samples) return undefined;
  return counts.slice(1).map((current, i) => ([0, 1, 2] as const).flatMap((channel): HighlightRisk[] => {
    const values = { channel, previous: counts[i][channel] / samples, current: current[channel] / samples, target: target[channel] / samples };
    return values.current > Math.max(values.previous, values.target) && highlightPercent(values.current) !== highlightPercent(Math.max(values.previous, values.target)) ? [values] : [];
  }));
}

export function referenceReview(reference: RgbImage | undefined, target: Uint8ClampedArray): "unavailable" | "clear" | "gray-mismatch" {
  if (!reference) return "unavailable";
  const pixels = analysisImage(reference, reference.width, reference.height, 480);
  let gray = 0;
  for (let p = 0; p < pixels.width * pixels.height; p++) {
    if ((pixels.alpha?.[p] ?? 1) < 1 - 1e-6) continue;
    const j = p * 3;
    const r = Math.round(pixels.data[j] * 255);
    if (r !== Math.round(pixels.data[j + 1] * 255) || r !== Math.round(pixels.data[j + 2] * 255)) return "clear";
    gray++;
  }
  if (!gray) return "unavailable";
  let targetSamples = 0;
  for (let p = 0; p < target.length; p += 4) {
    if (target[p + 3] < 255) continue;
    targetSamples++;
    if (target[p] !== target[p + 1] || target[p] !== target[p + 2]) return "gray-mismatch";
  }
  return targetSamples ? "clear" : "unavailable";
}
/** Structure check tolerates colour changes. Ambiguous flat scenes require visual confirmation. */
export function compareImported(
  source: RgbImage,
  actual: RgbImage,
  cube: string,
) {
  const a = resizeImage(source, 96, 96),
    b = resizeImage(actual, 96, 96),
    lut = fromCube(cube);
  if (!lut) throw new Error("当前 LUT 无效");
  const colors: Rgb[] = [],
    target: Rgb[] = [],
    weights: number[] = [];
  const energyA: number[] = [],
    energyB: number[] = [];
  const lum = (v: Float32Array, p: number) =>
    (v[p * 3] + v[p * 3 + 1] + v[p * 3 + 2]) / 3;
  for (let y = 0; y < 96; y++)
    for (let x = 0; x < 96; x++) {
      const p = y * 96 + x,
        t = applyLut(lut, a.data[p * 3], a.data[p * 3 + 1], a.data[p * 3 + 2]);
      colors.push([b.data[p * 3], b.data[p * 3 + 1], b.data[p * 3 + 2]]);
      target.push([t.r, t.g, t.b]);
      weights.push(a.alpha?.[p] ?? 1);
      if (x > 0 && y > 0) {
        energyA.push(
          Math.hypot(
            lum(a.data, p) - lum(a.data, p - 1),
            lum(a.data, p) - lum(a.data, p - 96),
          ),
        );
        energyB.push(
          Math.hypot(
            lum(b.data, p) - lum(b.data, p - 1),
            lum(b.data, p) - lum(b.data, p - 96),
          ),
        );
      }
    }
  const meanA = energyA.reduce((n, v) => n + v, 0) / energyA.length,
    meanB = energyB.reduce((n, v) => n + v, 0) / energyB.length;
  let cov = 0,
    va = 0,
    vb = 0;
  for (let i = 0; i < energyA.length; i++) {
    const da = energyA[i] - meanA,
      db = energyB[i] - meanB;
    cov += da * db;
    va += da * da;
    vb += db * db;
  }
  const correlation = cov / Math.max(1e-12, Math.sqrt(va * vb));
  return {
    error: measureGuideError(colors, target, weights),
    correlation,
    structure:
      va < 0.002 || vb < 0.002
        ? "uncertain"
        : correlation < 0.15
          ? "mismatch"
          : correlation < 0.65
            ? "uncertain"
            : "match",
  } as const;
}
