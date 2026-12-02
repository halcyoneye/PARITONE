// Content-independent colour statistics.
//
// The hard requirement is that the source photo and the reference photo can show
// completely different subjects. Mean and standard deviation fail here: a
// portrait reference is dominated by skin, which would flood a landscape with
// skin tone. Quantiles, luminance bands, hue sectors and an explicit neutral
// axis are far more robust because they describe the distribution rather than
// its content.
import {
  chroma,
  clamp,
  clamp01,
  hueAngle,
  srgbToLab,
  type Lab,
} from "./color-space.ts";

import type { SamplePrecision } from "./sample-precision.ts";

/** Interleaved RGB samples; maxValue defines their normalization divisor. */
export interface RgbImage {
  data: Uint8ClampedArray | Uint8Array | Float32Array;
  maxValue?: number;
  alpha?: Float32Array;
  /** Absent on legacy/browser inputs: their precision provenance is unknown. */
  precision?: SamplePrecision;
  width: number;
  height: number;
}

/** A rectangular region in pixel coordinates, used for reference-frame selection. */
export interface Region {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LabSample {
  L: number;
  a: number;
  b: number;
  C: number;
  h: number;
}

/** Posterised Lab histogram: 64 L bins, 64 a bins, 64 b bins. */
const BIN_L = { min: 0, max: 100, count: 64 };
const BIN_AB = { min: -128, max: 128, count: 64 };

export const binIndex = (
  value: number,
  spec: { min: number; max: number; count: number },
) =>
  clamp(
    Math.floor(((value - spec.min) / (spec.max - spec.min)) * spec.count),
    0,
    spec.count - 1,
  );

export interface Distribution {
  /** Sorted-bin cumulative quantile lookup. */
  quantile(q: number): number;
  histogram: Uint32Array;
  spec: { min: number; max: number; count: number };
  count: number;
}

function buildDistribution(
  values: Float64Array,
  spec: { min: number; max: number; count: number },
): Distribution {
  const histogram = new Uint32Array(spec.count);
  for (let i = 0; i < values.length; i++)
    histogram[binIndex(values[i], spec)]++;
  return distributionFromHistogram(histogram, values.length, spec);
}

function distributionFromHistogram(
  histogram: Uint32Array,
  count: number,
  spec: { min: number; max: number; count: number },
): Distribution {
  const width = (spec.max - spec.min) / spec.count;
  return {
    histogram,
    spec,
    count,
    quantile(q: number) {
      if (count === 0) return (spec.min + spec.max) / 2;
      const target = clamp(q, 0, 1) * (count - 1);
      let seen = 0;
      for (let bin = 0; bin < histogram.length; bin++) {
        const next = seen + histogram[bin];
        if (target < next) {
          // Linear interpolation inside the bin keeps the curve smooth, which
          // matters because the mapping is later sampled at 33 lattice points.
          const within =
            histogram[bin] === 0 ? 0.5 : (target - seen) / histogram[bin];
          return spec.min + (bin + within) * width;
        }
        seen = next;
      }
      return spec.max;
    },
  };
}

export interface ImageStatistics {
  L: Distribution;
  a: Distribution;
  b: Distribution;
  /** Share of pixels that are effectively neutral. */
  neutralShare: number;
  /** Saturation-weighted circular mean hue of the chromatic pixels. */
  dominantHue: number;
  /** Mean chroma weighted by how chromatic each pixel is. */
  weightedChroma: number;
  /** Median chroma of the chromatic pixels. */
  medianChroma: number;
  /** Fraction of pixels at or near the black / white clipping points. */
  clippedLow: number;
  clippedHigh: number;
  sampleCount: number;
  /** Fraction of samples above the neutral chroma threshold. */
  chromaticShare: number;
  /** Soft Lab skin-band statistics; `available` is false below 150 samples. */
  skin: SkinBandStatistics;
  colorFamilies: Record<string, ColorFamilyStatistics>;
}

/** L/M/H tertile of one colour family. */
export interface FamilyTertileStatistics {
  /** Chroma-weighted mean lightness of the bucket. */
  L: number;
  /** Pixels that belong to the bucket (soft membership >= 0.5). */
  count: number;
  /**
   * False when the bucket holds fewer than 120 pixels: the family-level value
   * applies instead, which is the fallback the task book requires.
   */
  independent: boolean;
  meanHue: number;
  meanChroma: number;
}

export interface ColorFamilyStatistics {
  /** Soft-membership share of every sampled pixel; shares sum to chromaticShare. */
  share: number;
  meanHue: number;
  meanChroma: number;
  /** Pixels whose normalised family membership is at least 0.5. */
  sampleCount: number;
  /** Chroma-weighted circular concentration of those members, from 0 to 1. */
  hueConcentration: number;
  /** Three lightness buckets, low to high; sparse buckets fall back. */
  tertiles: FamilyTertileStatistics[];
}

/** Soft skin band, built from Lab hue / chroma / lightness bounds only. */
export interface SkinBandStatistics {
  /** Effective sample count (sum of soft memberships). */
  count: number;
  /** Effective count divided by every sampled pixel. */
  share: number;
  meanHue: number;
  meanChroma: number;
  meanL: number;
  /** False when the band has fewer than 150 effective samples. */
  available: boolean;
}

const COLOR_FAMILIES = [
  ["reds", 0],
  ["yellows", 60],
  ["greens", 120],
  ["cyans", 180],
  ["blues", 240],
  ["magentas", 300],
] as const;

const hueDistance = (from: number, to: number) =>
  Math.abs((((from - to + 540) % 360) + 360) % 360 - 180);

/**
 * Standard deviation of the Gaussian family membership.
 *
 * A hard 60-degree window makes a leaf at 144 degrees fall inside the cyan
 * family on one photograph and the green family on the next; the soft weight
 * removes that cliff. 22 degrees also keeps the six families' masses summing
 * to the chromatic share instead of double-counting the boundaries.
 */
export const FAMILY_MEMBERSHIP_SIGMA = 22;

/** A family bucket needs this many pixels before it overrides the family mean. */
export const FAMILY_TERTILE_MIN = 120;

const smoothstep = (edge0: number, edge1: number, value: number) => {
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};

/**
 * Soft membership in the skin band. The band is a colour-space box, never a
 * semantic detector: hue 18-42, chroma 6-40, lightness 25-85, with soft edges.
 */
export const skinMembership = (sample: {
  L: number;
  C: number;
  h: number;
}): number =>
  smoothstep(12, 18, sample.h) *
  (1 - smoothstep(42, 48, sample.h)) *
  smoothstep(0, 6, sample.C) *
  (1 - smoothstep(40, 46, sample.C)) *
  smoothstep(18, 25, sample.L) *
  (1 - smoothstep(85, 92, sample.L));

export interface AnalyzeOptions {
  /** Stop after roughly this many pixels to keep large photos responsive. */
  pixelBudget?: number;
  region?: Region | null;
  /** Pixels below this chroma count as neutral when fitting the neutral axis. */
  neutralChroma?: number;
}

const DEFAULT_BUDGET = 400_000;
const DEFAULT_NEUTRAL_CHROMA = 6;

/**
 * Collect Lab samples from an image, sub-sampling when it exceeds the budget.
 * The stride is applied per row so the sample stays spatially even.
 */
function visitRgbSamples(
  image: RgbImage,
  options: AnalyzeOptions,
  visit: (r: number, g: number, b: number) => void,
): void {
  if (!Number.isSafeInteger(image.width) || !Number.isSafeInteger(image.height) || image.width <= 0 || image.height <= 0 || image.data.length !== image.width * image.height * 3 || (image.alpha && image.alpha.length !== image.width * image.height))
    throw new Error("照片像素尺寸或通道数量无效");
  const budget = options.pixelBudget ?? DEFAULT_BUDGET;
  const divisor = image.maxValue ?? 255;
  if (!Number.isFinite(budget) || budget <= 0 || !Number.isFinite(divisor) || divisor <= 0)
    throw new Error("照片采样参数无效");
  const { x0, y0, x1, y1 } = rgbRegionBounds(image, options.region);

  const total = (x1 - x0) * (y1 - y0);
  // Keep every pixel when the image already fits the budget.
  const step =
    total <= budget ? 1 : Math.max(1, Math.ceil(Math.sqrt(total / budget)));
  const alpha = image.alpha;
  const visible = (p: number) => {
    if (!alpha) return true;
    const a = alpha[p];
    if (!Number.isFinite(a) || a < 0 || a > 1) throw new Error("照片透明度数据无效");
    return a > (p * 0.61803398875) % 1;
  };
  const emit = (p: number) => {
    const index = p * 3;
    for (let channel = 0; channel < 3; channel++) {
      const value = image.data[index + channel];
      if (!Number.isFinite(value) || value < 0 || value > divisor) throw new Error("照片 RGB 像素超出有效范围");
    }
    visit(image.data[index] / divisor, image.data[index+1] / divisor, image.data[index+2] / divisor);
  };
  // An alpha channel is also present on ordinary desktop JPEG analysis frames.
  // Preserve their original grid exactly; only genuine transparency changes sampling.
  if (alpha && step > 1) {
    let mixed = false, count = 0;
    for (let y=y0; y<y1; y++) for (let x=x0; x<x1; x++) {
      const p=y*image.width+x;
      if (alpha[p] !== 1) mixed=true;
      if (visible(p)) count++;
    }
    if (mixed) {
      const take=Math.min(count,Math.max(1,Math.floor(budget)));
      if (!take) return;
      // One midpoint per stratum of visible ranks, not per raster grid cell.
      let rank=0, bin=0, next=Math.floor(count/(2*take));
      for (let y=y0; y<y1; y++) for (let x=x0; x<x1; x++) {
        const p=y*image.width+x;
        if (visible(p) && rank++===next) {
          emit(p); if (++bin===take) return;
          next=Math.floor((bin+0.5)*count/take);
        }
      }
      return;
    }
  }
  for (let y = y0; y < y1; y += step) for (let x = x0; x < x1; x += step) {
    const p = y * image.width + x;
    if (visible(p)) emit(p);
  }
}

export function rgbRegionBounds(image: Pick<RgbImage, "width" | "height">, region?: Region | null) {
  if (region && (![region.x, region.y, region.width, region.height].every(Number.isFinite) || region.x < 0 || region.y < 0 || region.width <= 0 || region.height <= 0 || region.x + region.width > image.width + 1e-6 || region.y + region.height > image.height + 1e-6))
    throw new Error("参考区域超出照片范围");
  const x0 = region ? clamp(Math.floor(region.x), 0, image.width - 1) : 0;
  const y0 = region ? clamp(Math.floor(region.y), 0, image.height - 1) : 0;
  const x1 = region
    ? clamp(Math.ceil(region.x + region.width), x0 + 1, image.width)
    : image.width;
  const y1 = region
    ? clamp(Math.ceil(region.y + region.height), y0 + 1, image.height)
    : image.height;

  return { x0, y0, x1, y1 };
}

/** Match the existing region coverage gate without building a Lab sample array. */
export function countRgbSamples(image: RgbImage, options: AnalyzeOptions = {}) {
  let count = 0;
  visitRgbSamples(image, options, () => count++);
  return count;
}

export function collectSamples(
  image: RgbImage,
  options: AnalyzeOptions = {},
): LabSample[] {
  const samples: LabSample[] = [];
  visitRgbSamples(image, options, (r, g, b) => {
      const lab = srgbToLab(r, g, b);
      const C = chroma(lab);
      samples.push({ L: lab.L, a: lab.a, b: lab.b, C, h: hueAngle(lab) });
  });
  return samples;
}

/** Same accepted pixels and L* histogram as analyze, without storing Lab samples. */
export function analyzeLightness(image: RgbImage, options: AnalyzeOptions = {}) {
  const histogram = new Uint32Array(BIN_L.count);
  let sampleCount = 0;
  visitRgbSamples(image, options, (r, g, b) => {
    histogram[binIndex(srgbToLab(r, g, b).L, BIN_L)]++;
    sampleCount++;
  });
  return { L: distributionFromHistogram(histogram, sampleCount, BIN_L), sampleCount };
}

/** Summarise a sample set into the content-independent statistics the engine fits. */
export function analyze(
  image: RgbImage,
  options: AnalyzeOptions = {},
): ImageStatistics {
  return analyzeSamples(collectSamples(image, options), options);
}

/** Summarize already-collected samples without decoding the same pixels twice. */
export function analyzeSamples(
  samples: LabSample[],
  options: AnalyzeOptions = {},
): ImageStatistics {
  const neutralChroma = options.neutralChroma ?? DEFAULT_NEUTRAL_CHROMA;
  const n = samples.length;
  const L = new Float64Array(n);
  const a = new Float64Array(n);
  const b = new Float64Array(n);
  let clippedLow = 0;
  let clippedHigh = 0;
  let neutral = 0;
  for (let i = 0; i < n; i++) {
    L[i] = samples[i].L;
    a[i] = samples[i].a;
    b[i] = samples[i].b;
    if (samples[i].L <= 1) clippedLow++;
    if (samples[i].L >= 99) clippedHigh++;
    if (samples[i].C < neutralChroma) neutral++;
  }

  // Circular mean hue, weighted by chroma so strongly coloured pixels dominate.
  let hueX = 0;
  let hueY = 0;
  let chromaSum = 0;
  let weightSum = 0;
  const chromaValues: number[] = [];
  for (const sample of samples) {
    if (sample.C <= neutralChroma) continue;
    const weight = sample.C;
    const radians = (sample.h * Math.PI) / 180;
    hueX += Math.cos(radians) * weight;
    hueY += Math.sin(radians) * weight;
    chromaSum += sample.C * weight;
    weightSum += weight;
    chromaValues.push(sample.C);
  }
  chromaValues.sort((first, second) => first - second);

  // Soft family statistics. Each chromatic pixel spreads over the six hue
  // centres with a Gaussian weight, so a leaf at 144 degrees contributes to
  // green and cyan instead of falling off a hard window; normalising per pixel
  // makes the six shares sum to the chromatic share.
  const familyAccumulators = COLOR_FAMILIES.map(() => ({
    share: 0,
    chroma: 0,
    hueX: 0,
    hueY: 0,
    memberHueX: 0,
    memberHueY: 0,
    memberChroma: 0,
    members: [] as { L: number; w: number; h: number; C: number }[],
  }));
  const familyWeights = new Float64Array(COLOR_FAMILIES.length);
  const sigma = FAMILY_MEMBERSHIP_SIGMA;
  let chromaticCount = 0;
  for (const sample of samples) {
    if (sample.C <= neutralChroma) continue;
    chromaticCount++;
    let weightSum = 0;
    for (let index = 0; index < COLOR_FAMILIES.length; index++) {
      const distance = hueDistance(sample.h, COLOR_FAMILIES[index][1]);
      const weight = Math.exp(-0.5 * (distance / sigma) ** 2);
      familyWeights[index] = weight;
      weightSum += weight;
    }
    if (weightSum <= 1e-12) continue;
    for (let index = 0; index < COLOR_FAMILIES.length; index++) {
      const weight = familyWeights[index] / weightSum;
      const accumulator = familyAccumulators[index];
      accumulator.share += weight;
      accumulator.chroma += weight * sample.C;
      const radians = (sample.h * Math.PI) / 180;
      accumulator.hueX += Math.cos(radians) * weight * sample.C;
      accumulator.hueY += Math.sin(radians) * weight * sample.C;
      if (weight >= 0.5) {
        accumulator.memberHueX += Math.cos(radians) * sample.C;
        accumulator.memberHueY += Math.sin(radians) * sample.C;
        accumulator.memberChroma += sample.C;
        accumulator.members.push({
          L: sample.L,
          w: weight,
          h: sample.h,
          C: sample.C,
        });
      }
    }
  }

  // Skin band: a soft Lab box, independent of family membership.
  let skinCount = 0;
  let skinChroma = 0;
  let skinL = 0;
  let skinHueX = 0;
  let skinHueY = 0;
  let skinWeightedChroma = 0;
  for (const sample of samples) {
    const membership = skinMembership(sample);
    if (membership <= 0) continue;
    skinCount += membership;
    skinChroma += membership * sample.C;
    skinL += membership * sample.L;
    skinWeightedChroma += membership * sample.C;
    const radians = (sample.h * Math.PI) / 180;
    skinHueX += Math.cos(radians) * membership * sample.C;
    skinHueY += Math.sin(radians) * membership * sample.C;
  }

  const fallbackTertiles = (center: number): FamilyTertileStatistics[] =>
    [33, 50, 67].map((bucketL) => ({
      L: bucketL,
      count: 0,
      independent: false,
      meanHue: center,
      meanChroma: 0,
    }));

  const colorFamilies = Object.fromEntries(
    COLOR_FAMILIES.map(([name, center], index) => {
      const accumulator = familyAccumulators[index];
      const share = n === 0 ? 0 : accumulator.share / n;
      const totalChroma = accumulator.chroma;
      const meanHue =
        totalChroma === 0
          ? center
          : ((Math.atan2(accumulator.hueY, accumulator.hueX) * 180) /
                Math.PI +
              360) %
            360;
      const meanChroma =
        accumulator.share === 0 ? 0 : totalChroma / accumulator.share;
      const tertiles: FamilyTertileStatistics[] = [];

      const members = [...accumulator.members].sort(
        (first, second) => first.L - second.L,
      );
      for (let bucket = 0; bucket < 3; bucket++) {
        const start = Math.floor((bucket / 3) * members.length);
        const end = Math.floor(((bucket + 1) / 3) * members.length);
        const slice = members.slice(start, Math.max(start, end));
        let count = 0;
        let chromaSum = 0;
        let lSum = 0;
        let hueX = 0;
        let hueY = 0;
        for (const member of slice) {
          count++;
          chromaSum += member.C;
          lSum += member.L;
          const radians = (member.h * Math.PI) / 180;
          hueX += Math.cos(radians) * member.C;
          hueY += Math.sin(radians) * member.C;
        }
        const independent = count >= FAMILY_TERTILE_MIN;
        tertiles.push({
          L: count === 0 ? 33 + bucket * 17 : lSum / count,
          count,
          independent,
          meanHue:
            independent && chromaSum > 0
              ? ((Math.atan2(hueY, hueX) * 180) / Math.PI + 360) % 360
              : meanHue,
          meanChroma:
            independent && count > 0 ? chromaSum / count : meanChroma,
        });
      }
      if (members.length === 0) tertiles.splice(0, 3, ...fallbackTertiles(center));

      return [name, {
        share,
        meanHue,
        meanChroma,
        sampleCount: members.length,
        hueConcentration: accumulator.memberChroma > 0
          ? Math.min(1, Math.hypot(accumulator.memberHueX, accumulator.memberHueY) / accumulator.memberChroma)
          : 0,
        tertiles,
      } satisfies ColorFamilyStatistics];
    }),
  ) as Record<string, ColorFamilyStatistics>;

  const skin: SkinBandStatistics = {
    count: skinCount,
    share: n === 0 ? 0 : skinCount / n,
    meanHue:
      skinWeightedChroma === 0
        ? 30
        : ((Math.atan2(skinHueY, skinHueX) * 180) / Math.PI + 360) % 360,
    meanChroma: skinCount === 0 ? 0 : skinChroma / skinCount,
    meanL: skinCount === 0 ? 50 : skinL / skinCount,
    available: skinCount >= 150,
  };

  const dominantHue =
    weightSum === 0
      ? 0
      : ((Math.atan2(hueY, hueX) * 180) / Math.PI + 360) % 360;

  return {
    L: buildDistribution(L, BIN_L),
    a: buildDistribution(a, BIN_AB),
    b: buildDistribution(b, BIN_AB),
    neutralShare: n === 0 ? 0 : neutral / n,
    dominantHue,
    weightedChroma: weightSum === 0 ? 0 : chromaSum / weightSum,
    medianChroma:
      chromaValues.length === 0
        ? 0
        : chromaValues[Math.floor(chromaValues.length / 2)],
    clippedLow: n === 0 ? 0 : clippedLow / n,
    clippedHigh: n === 0 ? 0 : clippedHigh / n,
    sampleCount: n,
    chromaticShare: n === 0 ? 0 : chromaticCount / n,
    skin,
    colorFamilies,
  };
}

/** Quantile of a Lab channel, expressed in that channel's own units. */
export const quantileOf = (distribution: Distribution, q: number) =>
  distribution.quantile(q);

/** Lab value at a quantile, for the whole-image distribution. */
export function labAt(stats: ImageStatistics, q: number): Lab {
  return {
    L: stats.L.quantile(q),
    a: stats.a.quantile(q),
    b: stats.b.quantile(q),
  };
}

/** Shortest signed distance between two hue angles, in degrees. */
export function hueDifference(from: number, to: number): number {
  let difference = ((((to - from) % 360) + 540) % 360) - 180;
  if (difference === -180) difference = 180;
  return difference;
}

export { clamp01 };
