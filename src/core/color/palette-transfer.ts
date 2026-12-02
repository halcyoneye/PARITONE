// Palette correspondence: where each source colour should go in the reference.
//
// The family model compares a source family with the same family in the
// reference, so a colour the reference does not contain has nowhere to go and
// stays put. Two photographs with different content mostly have different
// palettes, which is why that model leaves them almost untouched. This module
// answers the missing question directly: it summarises both photographs as
// colour clusters, solves a regularised transport between them, and turns the
// result into a smooth displacement field over Lab.
//
// Correspondence is kept apart from fitting on purpose. Everything here decides
// "which reference colour"; match.ts decides how much of it a pixel receives.
import { clamp } from "./color-space.ts";
import type { LabSample } from "./statistics.ts";

/** Cluster cells: fixed boundaries, so sub-sampling cannot move them. */
const L_STEP = 100 / 6;
const AB_STEP = 10;
/** Lightness counts half as much as chroma when two colours are compared. */
const L_WEIGHT = 0.5;
const MAX_CLUSTERS = 256;
const MIN_CLUSTER_MASS = 0.0002;
/** Transport sharpness, as a share of the median pairwise cost. */
const ENTROPY = 0.02;
const SINKHORN_ITERATIONS = 300;
/**
 * How fast the displacement may change across colour space: the difference
 * between two clusters' moves, per unit of distance between the clusters. The
 * map x -> x + move(x) then stretches or squeezes a neighbourhood by at most
 * this share, which is what a 33^3 lattice can carry without the bake having to
 * pull nodes off their targets.
 */
const FIELD_SLOPE = 0.5;
/**
 * Displacement kernel: weight = (1 + d^2 / sigma^2)^-3, d in weighted Lab
 * units. Near a cluster it is as local as a Gaussian. Far from every cluster a
 * Gaussian hands the whole weight to whichever cluster is nearest, which carves
 * the unseen part of colour space into cells with cliffs between them; this
 * tail lets the weights even out instead, so a colour the photograph never
 * contained receives the photograph's overall move.
 */
const FIELD_SIGMA = 14;
/**
 * A barycentric target is an average, and an average of colours is less
 * saturated than the colours themselves. The targets are scaled back so the
 * mapped palette carries the reference's mean chroma, within this bound.
 */
const MAX_CHROMA_COMPENSATION = 1.4;

interface Cluster {
  l: number;
  a: number;
  b: number;
  mass: number;
}

function clustersOf(
  samples: LabSample[],
  lightnessOf: (L: number) => number,
): Cluster[] {
  const cells = new Map<number, { l: number; a: number; b: number; n: number }>();
  for (const sample of samples) {
    const L = lightnessOf(sample.L);
    const key =
      (clamp(Math.floor(L / L_STEP), 0, 5) * 64 +
        clamp(Math.floor((sample.a + 128) / AB_STEP), 0, 63)) *
        64 +
      clamp(Math.floor((sample.b + 128) / AB_STEP), 0, 63);
    let cell = cells.get(key);
    if (!cell) cells.set(key, (cell = { l: 0, a: 0, b: 0, n: 0 }));
    cell.l += L;
    cell.a += sample.a;
    cell.b += sample.b;
    cell.n++;
  }
  const total = samples.length;
  const clusters = [...cells.values()]
    .map((cell) => ({
      l: (cell.l / cell.n) * L_WEIGHT,
      a: cell.a / cell.n,
      b: cell.b / cell.n,
      mass: cell.n / total,
    }))
    .filter((cluster) => cluster.mass >= MIN_CLUSTER_MASS)
    .sort((first, second) => second.mass - first.mass)
    .slice(0, MAX_CLUSTERS);
  const kept = clusters.reduce((sum, cluster) => sum + cluster.mass, 0);
  for (const cluster of clusters) cluster.mass /= kept;
  return clusters;
}

/**
 * Entropic optimal transport between two cluster sets, as a flat row-major
 * plan. Every reference colour has to receive its share, so the source palette
 * is redistributed to the reference's proportions.
 *
 * The cost is shifted by its row and column minima first: that only moves the
 * dual potentials, and it keeps every row and column of the kernel away from
 * underflow when the two palettes barely overlap.
 */
function transportPlan(source: Cluster[], reference: Cluster[]): Float64Array {
  const n = source.length;
  const m = reference.length;
  const cost = new Float64Array(n * m);
  for (let i = 0; i < n; i++)
    for (let j = 0; j < m; j++)
      cost[i * m + j] =
        (source[i].l - reference[j].l) ** 2 +
        (source[i].a - reference[j].a) ** 2 +
        (source[i].b - reference[j].b) ** 2;
  const sorted = Float64Array.from(cost).sort();
  const epsilon = Math.max(1e-6, ENTROPY * sorted[sorted.length >> 1]);
  for (let i = 0; i < n; i++) {
    let low = Infinity;
    for (let j = 0; j < m; j++) low = Math.min(low, cost[i * m + j]);
    for (let j = 0; j < m; j++) cost[i * m + j] -= low;
  }
  for (let j = 0; j < m; j++) {
    let low = Infinity;
    for (let i = 0; i < n; i++) low = Math.min(low, cost[i * m + j]);
    for (let i = 0; i < n; i++) cost[i * m + j] -= low;
  }
  const kernel = cost.map((value) => Math.exp(-value / epsilon));
  const u = new Float64Array(n).fill(1);
  const v = new Float64Array(m).fill(1);
  for (let iteration = 0; iteration < SINKHORN_ITERATIONS; iteration++) {
    let change = 0;
    for (let i = 0; i < n; i++) {
      let sum = 0;
      for (let j = 0; j < m; j++) sum += kernel[i * m + j] * v[j];
      const next = source[i].mass / Math.max(sum, 1e-300);
      change = Math.max(change, Math.abs(next - u[i]) / Math.max(next, 1e-300));
      u[i] = next;
    }
    for (let j = 0; j < m; j++) {
      let sum = 0;
      for (let i = 0; i < n; i++) sum += kernel[i * m + j] * u[i];
      v[j] = reference[j].mass / Math.max(sum, 1e-300);
    }
    if (change < 1e-4) break;
  }
  for (let i = 0; i < n; i++)
    for (let j = 0; j < m; j++) kernel[i * m + j] *= u[i] * v[j];
  return kernel;
}

export interface PaletteField {
  /** Colour clusters the two photographs were summarised into. */
  sourceClusters: number;
  referenceClusters: number;
  /** Mass-weighted mean length of the displacement, in Lab a/b units. */
  meanDisplacement: number;
  /**
   * Where the colour (a, b) at tone-mapped lightness L should move to, as an
   * a/b displacement at full strength.
   */
  displacement(L: number, a: number, b: number): { a: number; b: number };
}

/**
 * Build the displacement field for one source/reference pair.
 *
 * `lightnessOf` maps a source lightness to where the full tone transfer puts
 * it, so the two palettes are compared band against band after tone has been
 * matched; the field is evaluated at that same mapped lightness.
 */
export function buildPaletteField(
  sourceSamples: LabSample[],
  referenceSamples: LabSample[],
  lightnessOf: (L: number) => number,
): PaletteField {
  const source = clustersOf(sourceSamples, lightnessOf);
  const reference = clustersOf(referenceSamples, (L) => L);
  const n = source.length;
  // Barycentric image of every source cluster under a plan.
  const imageUnder = (plan: Float64Array, onto: Cluster[]) => {
    const a = new Float64Array(n);
    const b = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      let sumA = 0;
      let sumB = 0;
      let mass = 0;
      for (let j = 0; j < onto.length; j++) {
        const p = plan[i * onto.length + j];
        sumA += p * onto[j].a;
        sumB += p * onto[j].b;
        mass += p;
      }
      a[i] = mass > 0 ? sumA / mass : source[i].a;
      b[i] = mass > 0 ? sumB / mass : source[i].b;
    }
    return { a, b };
  };
  const toReference = imageUnder(transportPlan(source, reference), reference);
  // Entropic transport blurs: even a palette matched against itself comes back
  // slightly contracted. Subtracting the source's own blurred image removes
  // that bias, so identical palettes give exactly no displacement.
  const toSelf = imageUnder(transportPlan(source, source), source);
  const targetA = new Float64Array(n);
  const targetB = new Float64Array(n);
  const weight = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    targetA[i] = source[i].a + toReference.a[i] - toSelf.a[i];
    targetB[i] = source[i].b + toReference.b[i] - toSelf.b[i];
    weight[i] = Math.sqrt(source[i].mass);
  }
  // Slope limit. Two neighbouring clusters sent to opposite ends of the wheel
  // ask for a tear in colour space; both moves are pulled toward their
  // mass-weighted mean until the pair is inside the budget, so the heavier
  // cluster keeps more of what it asked for.
  for (let pass = 0; pass < 40; pass++) {
    let changed = 0;
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        const da = targetA[i] - source[i].a - (targetA[j] - source[j].a);
        const db = targetB[i] - source[i].b - (targetB[j] - source[j].b);
        const difference = Math.hypot(da, db);
        const allowed =
          FIELD_SLOPE *
          Math.hypot(
            source[i].l - source[j].l,
            source[i].a - source[j].a,
            source[i].b - source[j].b,
          );
        if (difference <= allowed + 1e-9) continue;
        const excess = (difference - allowed) / difference;
        const total = source[i].mass + source[j].mass;
        const toI = (excess * source[j].mass) / total;
        const toJ = (excess * source[i].mass) / total;
        targetA[i] -= da * toI;
        targetB[i] -= db * toI;
        targetA[j] += da * toJ;
        targetB[j] += db * toJ;
        changed += difference - allowed;
      }
    if (changed < 1e-3) break;
  }
  const inverse = 1 / (FIELD_SIGMA * FIELD_SIGMA);
  const kernel = (d2: number) => {
    const q = 1 + d2 * inverse;
    return 1 / (q * q * q);
  };
  // The field is a kernel average of the cluster moves, and averaging loses
  // chroma a second time. Its effect on each cluster centre splits into a part
  // that scales with the targets and a part that does not, so the scale that
  // gives the mapped palette the reference's mean chroma can be solved for
  // directly instead of guessed.
  const smoothTargetA = new Float64Array(n);
  const smoothTargetB = new Float64Array(n);
  const smoothSourceA = new Float64Array(n);
  const smoothSourceB = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let total = 0;
    for (let k = 0; k < n; k++) {
      const w =
        weight[k] *
        kernel(
          (source[i].l - source[k].l) ** 2 +
            (source[i].a - source[k].a) ** 2 +
            (source[i].b - source[k].b) ** 2,
        );
      total += w;
      smoothTargetA[i] += w * targetA[k];
      smoothTargetB[i] += w * targetB[k];
      smoothSourceA[i] += w * source[k].a;
      smoothSourceB[i] += w * source[k].b;
    }
    smoothTargetA[i] /= total;
    smoothTargetB[i] /= total;
    smoothSourceA[i] /= total;
    smoothSourceB[i] /= total;
  }
  const mappedChroma = (scale: number) => {
    let sum = 0;
    for (let i = 0; i < n; i++)
      sum +=
        source[i].mass *
        Math.hypot(
          source[i].a + scale * smoothTargetA[i] - smoothSourceA[i],
          source[i].b + scale * smoothTargetB[i] - smoothSourceB[i],
        );
    return sum;
  };
  const referenceChroma = reference.reduce(
    (sum, cluster) => sum + cluster.mass * Math.hypot(cluster.a, cluster.b),
    0,
  );
  let compensation = 1;
  if (mappedChroma(1) < referenceChroma) {
    let low = 1;
    let high = MAX_CHROMA_COMPENSATION;
    for (let step = 0; step < 16; step++) {
      const middle = (low + high) / 2;
      if (mappedChroma(middle) < referenceChroma) low = middle;
      else high = middle;
    }
    compensation = (low + high) / 2;
  }
  const moveA = new Float64Array(n);
  const moveB = new Float64Array(n);
  let meanDisplacement = 0;
  for (let i = 0; i < n; i++) {
    moveA[i] = targetA[i] * compensation - source[i].a;
    moveB[i] = targetB[i] * compensation - source[i].b;
    meanDisplacement += source[i].mass * Math.hypot(moveA[i], moveB[i]);
  }
  return {
    sourceClusters: n,
    referenceClusters: reference.length,
    meanDisplacement,
    displacement(L, a, b) {
      const l = L * L_WEIGHT;
      let total = 0;
      let da = 0;
      let db = 0;
      for (let i = 0; i < n; i++) {
        const cluster = source[i];
        const w =
          weight[i] *
          kernel((l - cluster.l) ** 2 + (a - cluster.a) ** 2 + (b - cluster.b) ** 2);
        total += w;
        da += w * moveA[i];
        db += w * moveB[i];
      }
      return total > 0 ? { a: da / total, b: db / total } : { a: 0, b: 0 };
    },
  };
}
