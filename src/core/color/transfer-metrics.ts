// Transfer effectiveness: how far a fit moves the source toward its reference.
//
// The invariants in engine-audit.ts ask whether a fit is safe. None of them asks
// whether it transferred anything, so an engine that does nothing passes every
// one of them. These measures close that gap. They compare distributions, never
// pixels, because the two photographs show different subjects; for the same
// reason full closure is not the goal — composition differs.
import { deltaE2000, type Lab } from "./color-space.ts";

const QUANTILES = 200;
/** 24 fixed directions over the half circle of the (a, b) plane. */
const COLOUR_DIRECTIONS = Array.from({ length: 24 }, (_, index) => {
  const angle = (index * Math.PI) / 24;
  return { a: Math.cos(angle), b: Math.sin(angle) };
});

function quantilesOf(values: Float64Array): Float64Array {
  values.sort();
  const out = new Float64Array(QUANTILES);
  for (let index = 0; index < QUANTILES; index++)
    out[index] =
      values[
        Math.min(
          values.length - 1,
          Math.floor(((index + 0.5) / QUANTILES) * values.length),
        )
      ];
  return out;
}

function wasserstein(first: Float64Array, second: Float64Array): number {
  const a = quantilesOf(first);
  const b = quantilesOf(second);
  let sum = 0;
  for (let index = 0; index < QUANTILES; index++)
    sum += Math.abs(a[index] - b[index]);
  return sum / QUANTILES;
}

/**
 * Distance between two colour distributions, ignoring lightness: a sliced
 * Wasserstein-1 over the Lab (a, b) plane. Zero for identical palettes; a
 * constant cast of d units scores about 0.64 d.
 */
export function colourDistance(first: Lab[], second: Lab[]): number {
  if (first.length === 0 || second.length === 0) return 0;
  let sum = 0;
  for (const direction of COLOUR_DIRECTIONS) {
    sum += wasserstein(
      Float64Array.from(first, (c) => c.a * direction.a + c.b * direction.b),
      Float64Array.from(second, (c) => c.a * direction.a + c.b * direction.b),
    );
  }
  return sum / COLOUR_DIRECTIONS.length;
}

/** Distance between two lightness distributions: Wasserstein-1 on L. */
export function toneDistance(first: Lab[], second: Lab[]): number {
  if (first.length === 0 || second.length === 0) return 0;
  return wasserstein(
    Float64Array.from(first, (c) => c.L),
    Float64Array.from(second, (c) => c.L),
  );
}

export interface TransferClosure {
  /** Source-to-reference distance before the fit. */
  colourGap: number;
  toneGap: number;
  /**
   * Share of the gap the fit removed: 0 = the output is as far from the
   * reference as the source was, negative = further. Zero when there was no
   * gap to close.
   */
  colourClosure: number;
  toneClosure: number;
}

export function transferClosure(
  source: Lab[],
  output: Lab[],
  reference: Lab[],
): TransferClosure {
  const colourGap = colourDistance(source, reference);
  const toneGap = toneDistance(source, reference);
  return {
    colourGap,
    toneGap,
    colourClosure:
      colourGap > 0 ? 1 - colourDistance(output, reference) / colourGap : 0,
    toneClosure: toneGap > 0 ? 1 - toneDistance(output, reference) / toneGap : 0,
  };
}

const chromaOf = (c: Lab) => Math.hypot(c.a, c.b);
const hueOf = (c: Lab) => (Math.atan2(c.b, c.a) * 180) / Math.PI;
const hueGap = (from: number, to: number) =>
  Math.abs(((((to - from) % 360) + 540) % 360) - 180);

function quantile(values: number[], q: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((first, second) => first - second);
  return sorted[Math.floor(q * (sorted.length - 1))];
}

/** Evenly spaced indices, at most `count` of them. */
export function evenIndices(length: number, count: number): number[] {
  const step = Math.max(1, Math.floor(length / count));
  const out: number[] = [];
  for (let index = Math.floor(step / 2); index < length; index += step)
    out.push(index);
  return out;
}

export const meanChroma = (labs: Lab[]) =>
  labs.length === 0
    ? 0
    : labs.reduce((sum, c) => sum + chromaOf(c), 0) / labs.length;

/**
 * Distance from each colour to the nearest colour the reference actually
 * contains, lightness at half weight. A transfer that invents colours the
 * reference never had raises the tail of this even while closure improves —
 * which is how the pre-v3 engine turned foliage magenta.
 */
export function offPalette(
  labs: Lab[],
  indices: number[],
  palette: Lab[],
): { mean: number; p95: number } {
  const distances = indices.map((index) => {
    const c = labs[index];
    let best = Infinity;
    for (const p of palette) {
      const d = 0.25 * (c.L - p.L) ** 2 + (c.a - p.a) ** 2 + (c.b - p.b) ** 2;
      if (d < best) best = d;
    }
    return Math.sqrt(best);
  });
  return {
    mean: distances.reduce((sum, d) => sum + d, 0) / Math.max(1, distances.length),
    p95: quantile(distances, 0.95),
  };
}

/**
 * Mean output chroma of the pixels the source holds neutral (C < 6, away from
 * both ends of the lightness axis). Null when the source has none.
 */
export function neutralChroma(source: Lab[], output: Lab[]): number | null {
  let sum = 0;
  let count = 0;
  for (let index = 0; index < source.length; index++) {
    const c = source[index];
    if (chromaOf(c) >= 6 || c.L <= 15 || c.L >= 95) continue;
    sum += chromaOf(output[index]);
    count++;
  }
  return count === 0 ? null : sum / count;
}

/** Correlation of lightness before and after; a monotone tone curve keeps it near 1. */
export function lightnessCorrelation(source: Lab[], output: Lab[]): number {
  const n = source.length;
  if (n === 0) return 1;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (let index = 0; index < n; index++) {
    const x = source[index].L;
    const y = output[index].L;
    sx += x;
    sy += y;
    sxx += x * x;
    syy += y * y;
    sxy += x * y;
  }
  const covariance = sxy / n - (sx / n) * (sy / n);
  const vx = sxx / n - (sx / n) ** 2;
  const vy = syy / n - (sy / n) ** 2;
  return vx <= 0 || vy <= 0 ? 1 : covariance / Math.sqrt(vx * vy);
}

export interface Disturbance {
  /** Mean dE2000 between each source pixel and its output. */
  meanDeltaE: number;
  /** Hue rotation of the pixels that carry colour (source C >= 10, output C >= 3). */
  hueRotationP95: number;
  hueRotationOver60: number;
  chromaRatio: number;
}

/**
 * How much the picture itself was moved. Not a verdict on its own: a palette
 * transfer is meant to move hue. It exists so "transferred more" can be told
 * apart from "broke more".
 */
export function disturbance(source: Lab[], output: Lab[]): Disturbance {
  const rotation: number[] = [];
  let moved = 0;
  let chromaSource = 0;
  let chromaOutput = 0;
  for (let index = 0; index < source.length; index++) {
    moved += deltaE2000(source[index], output[index]);
    const c0 = chromaOf(source[index]);
    const c1 = chromaOf(output[index]);
    chromaSource += c0;
    chromaOutput += c1;
    if (c0 >= 10 && c1 >= 3)
      rotation.push(hueGap(hueOf(source[index]), hueOf(output[index])));
  }
  return {
    meanDeltaE: source.length === 0 ? 0 : moved / source.length,
    hueRotationP95: quantile(rotation, 0.95),
    hueRotationOver60:
      rotation.length === 0
        ? 0
        : rotation.filter((r) => r > 60).length / rotation.length,
    chromaRatio: chromaSource > 0 ? chromaOutput / chromaSource : 1,
  };
}

const hueDegrees = (c: Lab) => ((Math.atan2(c.b, c.a) * 180) / Math.PI + 360) % 360;
const signedHueGap = (from: number, to: number) =>
  ((((to - from) % 360) + 540) % 360) - 180;

/**
 * The most colour closure the natural contract leaves room for on one pair.
 *
 * `desired` is where an unconstrained transfer would put each source colour.
 * Every colour is projected onto what the audit lets a natural fit do, and no
 * further: a family the reference lacks may turn 8 degrees and keep 85-115% of
 * its chroma (H3); a family it holds may turn max(20, family hue gap + 10)
 * degrees (Q1), within the 50-degree cap (H1). Near-neutral colours are free.
 * The projection ignores continuity and baking, so a real fit lands below it;
 * what it gives is the scale a closure number has to be read against. A source
 * whose colours the reference mostly lacks cannot close much of the gap while
 * keeping every object's colour, and a fixed closure threshold would then ask
 * the engine to break the contract.
 */
export function naturalClosureCeiling(
  source: Lab[],
  desired: Lab[],
  reference: Lab[],
): number {
  const windowOf = (c: Lab) => Math.floor(((hueDegrees(c) + 30) % 360) / 60);
  const tally = (labs: Lab[]) => {
    const rows = Array.from({ length: 6 }, () => ({ n: 0, a: 0, b: 0 }));
    for (const c of labs) {
      if (chromaOf(c) <= 6) continue;
      const row = rows[windowOf(c)];
      row.n++;
      row.a += c.a;
      row.b += c.b;
    }
    return rows.map((row) => ({
      share: labs.length === 0 ? 0 : row.n / labs.length,
      // The audit samples at most 120k pixels; scale counts to that sample.
      count: (row.n / Math.max(1, labs.length)) * Math.min(labs.length, 120_000),
      hue: row.n === 0 ? null : hueDegrees({ L: 0, a: row.a, b: row.b }),
    }));
  };
  const src = tally(source);
  const ref = tally(reference);
  const projected = source.map((c, index) => {
    const want = desired[index];
    const C0 = chromaOf(c);
    if (C0 <= 6) return want;
    const family = windowOf(c);
    const absent = ref[family].share < 0.015 || ref[family].count < 150;
    const limit = absent
      ? 8
      : Math.min(
          50,
          Math.max(
            20,
            Math.abs(signedHueGap(src[family].hue ?? 0, ref[family].hue ?? 0)) + 10,
          ),
        );
    const turn = Math.min(
      limit,
      Math.max(-limit, signedHueGap(hueDegrees(c), hueDegrees(want))),
    );
    const C1 = absent
      ? Math.min(1.15 * C0, Math.max(0.85 * C0, chromaOf(want)))
      : chromaOf(want);
    const radians = ((hueDegrees(c) + turn) * Math.PI) / 180;
    return { L: want.L, a: C1 * Math.cos(radians), b: C1 * Math.sin(radians) };
  });
  const gap = colourDistance(source, reference);
  return gap > 0 ? 1 - colourDistance(projected, reference) / gap : 0;
}
