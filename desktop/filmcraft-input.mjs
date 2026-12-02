import { countRgbSamples, rgbRegionBounds } from "./generated/color-engine.mjs";

const MAX_SIDE = 1800;

/** @typedef {import('../src/core/color/statistics.ts').RgbImage} RgbImage */
/** @typedef {import('../src/core/color/statistics.ts').Region} Region */

/** @param {RgbImage} image */
function requireAnalysisImage(image) {
  if (
    !Number.isSafeInteger(image?.width) ||
    !Number.isSafeInteger(image?.height) ||
    image.width < 1 || image.height < 1 ||
    image.width > MAX_SIDE || image.height > MAX_SIDE ||
    image.data.length !== image.width * image.height * 3 ||
    (image.alpha && image.alpha.length !== image.width * image.height)
  ) throw new Error("FilmCraft: 照片分析尺寸或通道无效");
  const divisor = image.maxValue ?? 255;
  if (!Number.isFinite(divisor) || divisor <= 0)
    throw new Error("FilmCraft: 照片采样范围无效");
  return divisor;
}

/** Convert the oriented, color-managed straight-alpha RGB analysis frame. */
function linearRgba(image, bounds, divisor) {
  const { x0, x1, y0, y1 } = bounds;
  const w = x1 - x0;
  const h = y1 - y0;
  const px = new Float32Array(w * h * 4);
  let j = 0;
  let visible = false;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++, j += 4) {
      const index = y * image.width + x;
      const a = image.alpha?.[index] ?? 1;
      if (!Number.isFinite(a) || a < 0 || a > 1)
        throw new Error("FilmCraft: 照片透明度数据无效");
      if (a === 0) continue;
      visible ||= a > 1e-3;
      for (let c = 0; c < 3; c++) {
        const v = image.data[index * 3 + c] / divisor;
        if (!Number.isFinite(v) || v < 0 || v > 1)
          throw new Error("FilmCraft: 照片 RGB 像素超出有效范围");
        const linear = v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
        px[j + c] = linear * a;
      }
      px[j + 3] = a;
    }
  }
  if (!visible) throw new Error("FilmCraft: 照片没有可分析的不透明像素");
  return { w, h, px };
}

/**
 * Do not resize the crop or apply a second sampling budget. The native helper
 * owns FilmCraft's spatial reduction; PARITONE's sample count is the eligibility gate.
 * @param {RgbImage} source
 * @param {RgbImage} reference
 * @param {{referenceRegion?: Region | null, toneUsesWholeReference?: boolean, pixelBudget?: number}} [options]
 * @param {(role: 'source'|'reference', bounds: ReturnType<typeof rgbRegionBounds>, create: () => ReturnType<typeof linearRgba>) => ReturnType<typeof linearRgba>} [cached]
 */
export function prepareFilmCraftInputs(source, reference, options = {}, cached = (_role, _bounds, create) => create()) {
  const sourceDivisor = requireAnalysisImage(source);
  const referenceDivisor = requireAnalysisImage(reference);
  const { referenceRegion: r, toneUsesWholeReference = true, pixelBudget } = options;
  if (typeof toneUsesWholeReference !== "boolean")
    throw new Error("影调参考范围无效");
  if (r && (![r.x, r.y, r.width, r.height].every(Number.isFinite) ||
      r.x < 0 || r.y < 0 || r.width <= 0 || r.height <= 0 ||
      r.x + r.width > 1 + 1e-9 || r.y + r.height > 1 + 1e-9))
    throw new Error("参考区域超出照片范围");
  const region = r ? {
    x: r.x * reference.width, y: r.y * reference.height,
    width: r.width * reference.width, height: r.height * reference.height,
  } : null;
  if (region) {
    const accepted = countRgbSamples(reference, { region, pixelBudget });
    if (!accepted) throw new Error("参考图没有可分析的不透明像素");
    if (accepted < 256) throw new Error("参考选区有效像素不足 256，请扩大范围");
  }
  const selected = rgbRegionBounds(reference, region);
  const hasDistinctTone = Boolean(r && toneUsesWholeReference && (
    selected.x0 !== 0 || selected.y0 !== 0 ||
    selected.x1 !== reference.width || selected.y1 !== reference.height
  ));
  const src = rgbRegionBounds(source), whole = rgbRegionBounds(reference);
  return {
    source: cached('source', src, () => linearRgba(source, src, sourceDivisor)),
    reference: cached('reference', selected, () => linearRgba(reference, selected, referenceDivisor)),
    ...(hasDistinctTone ? { wholeReference: cached('reference', whole, () => linearRgba(reference, whole, referenceDivisor)) } : {}),
  };
}
