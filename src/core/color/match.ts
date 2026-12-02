// Paritone colour-matching engine.
//
// Design constraints that shape everything below:
//
// 1. The source and reference photos may show completely different subjects.
//    The transform is therefore defined on content-independent statistics
//    (quantiles per luminance band, hue sectors, a neutral axis) rather than on
//    pixel correspondence.
// 2. Colour and tone are handled by separate, bounded rules, because the product
//    treats them as different problems: colour is transferable per pixel, tone
//    is only gently nudged.
// 3. Every rule is bounded. An unbounded quantile transfer turns a narrow-range
//    source garish when the reference has a wide range, so shifts are damped and
//    hue offsets are capped.
// 4. A LUT is a per-pixel function. It cannot reconstruct clipped highlights or
//    crushed shadows; those are reported as out-of-scope advice instead.
import {
  chroma,
  clamp,
  clamp01,
  deltaE2000,
  hueAngle,
  labToSrgb,
  srgbToLab,
  type Lab,
} from "./color-space.ts";
import {
  analyzeLightness,
  analyzeSamples,
  collectSamples,
  rgbRegionBounds,
  hueDifference,
  skinMembership,
  type AnalyzeOptions,
  type ImageStatistics,
  type LabSample,
  type Region,
  type RgbImage,
} from "./statistics.ts";
import { ENGINE_VERSION } from "../engine-version.ts";
import { buildPaletteField } from "./palette-transfer.ts";
import {
  evenIndices,
  transferClosure,
  type TransferClosure,
} from "./transfer-metrics.ts";

export { ENGINE_VERSION };
export { countRgbSamples, rgbRegionBounds } from "./statistics.ts";

import {applyLut,type Lut3D} from "./cube.ts";
export {applyLut,identityLut,identityError,fromCube,toCube,type Lut3D} from "./cube.ts";

/**
 * What the user wants from the reference.
 *
 * natural: carry its warmth, contrast and colour tendency, while every object
 * keeps its own colour identity. palette: take its palette, so a colour may
 * cross into another family when that is where the reference's colours are.
 * The two photographs cannot tell the engine which one is wanted, so it is an
 * input, not something the engine infers.
 */
export type MatchIntent = "natural" | "palette";

export interface MatchOptions extends AnalyzeOptions {
  /** Defaults to "natural", the conservative contract. */
  intent?: MatchIntent;
  /** Normalized rectangle in the oriented reference only. */
  referenceRegion?: Region | null;
  /**
   * With a colour selection, fit tone from the whole reference. Defaults to
   * true: a region is usually one object, and fitting the whole tonal range to
   * it flattens the picture.
   */
  toneUsesWholeReference?: boolean;
  warmProtection?: number;
  /** Blend the finished look with the source, 0–1. */
  styleStrength?: number;
  /** How much of the reference's tonal distribution to adopt, 0–1. */
  toneStrength?: number;
  /** How strongly to pull chroma toward the reference, 0–1. */
  chromaStrength?: number;
  /** Hard cap on hue rotation, in degrees. */
  maxHueShift?: number;
  /** Upper bound on the chroma gain applied to the source. */
  maxGain?: number;
  /**
   * How strongly to hold the source's own neutral axis, 0–1.
   *
   * This is a product decision, not a technical one. A reference's most visible
   * characteristic is often its cast on whites and greys — cream, cyan, faded —
   * and a high-protection default refuses to reproduce exactly that, which makes
   * the result look timid. A low value transfers the cast but risks tinting
   * objects the photographer knows are neutral.
   *
   * Default 0.35: mostly trust the reference, retain a little protection.
   */
  neutralProtection?: number;
  region?: Region | null;
}

/** What the engine decided to do with one colour family, for the report. */
export interface FamilyPolicy {
  name: string;
  /** Family pixels as a fraction of every sampled source pixel. */
  srcShare: number;
  refShare: number;
  /** 0 = the reference has no usable instance of this family; 1 = fully trusted. */
  confidence: number;
  /** Family-level rotation before the per-lightness buckets refine it. */
  hueShift: number;
  chromaGain: number;
  /**
   * Per-lightness tertiles (task book P2). A bucket is independent only when
   * both sides carry at least 120 samples; otherwise the family value applies.
   * Adjacent independent buckets are held within 15 degrees of each other.
   */
  tertiles?: {
    L: number;
    hueShift: number;
    chromaGain: number;
    count: number;
    independent: boolean;
  }[];
  /**
   * migrated: the family earns a correction; skipped: the reference has too
   * little of it, so the source keeps it; capped: the rotation hit the cap.
   */
  status: "migrated" | "skipped" | "capped";
}

/** Serializable measurements from the actual source samples and baked LUT. */
export interface MatchDetails {
  sampleCount: number;
  styleStrength: number;
  referenceRegion: Region | null;
  sourceLightness: number[];
  referenceLightness: number[];
  /** Tone reference may differ from the colour reference when an ROI is active. */
  toneReferenceLightness?: number[];
  toneUsesWholeReference?: boolean;
  /** Analysis samples after region and alpha sampling, optional for legacy projects. */
  analysisSamples?: { source: number; reference: number };
  sourceNeutralShare: number;
  referenceNeutralShare: number;
  sourceSkin: ImageStatistics["skin"];
  referenceSkin: ImageStatistics["skin"];
  gamutChangedShare: number;
  meanGamutDeltaE: number;
  meanBakeDeltaE: number;
  /** Actual baked-LUT L* changes on source samples; absent in older projects. */
  toneChange?: {
    overall: { count: number; median: number; p10: number; p90: number };
    skinBand: { count: number; median: number; p10: number; p90: number } | null;
  };
  families: Array<{
    name: string;
    source: ImageStatistics["colorFamilies"][string];
    reference: ImageStatistics["colorFamilies"][string];
    confidence: number;
    /** Family-model evidence ramps; absent since engine 4, which has no ramps. */
    confidenceComponents?: {
      sourceShare: number;
      referenceShare: number;
      referenceCount: number;
      referenceConcentration: number;
    };
    intendedHue: number;
    intendedChromaGain: number;
    /** Family-model lightness buckets; absent since engine 4. */
    lightnessRules?: Array<{
      L: number;
      sourceCount: number;
      referenceCount: number;
      evidence: number;
      hueShift: number;
      chromaGain: number;
    }>;
    sampleCount: number;
    meanModelHue: number | null;
    meanLutHue: number | null;
    meanModelChromaGain: number | null;
    meanLutChromaGain: number | null;
    meanGamutDeltaE: number | null;
    meanBakeDeltaE: number | null;
  }>;
}

export interface MatchParameters {
  intent: MatchIntent;
  styleStrength: number;
  /** Full statistics used by the tone curve, possibly different from reference. */
  toneReference: Pick<ImageStatistics, "L" | "sampleCount">;
  /**
   * How much of the distance to the reference the baked table removed, measured
   * on the source's own pixels. A fit that is safe but moved nothing shows up
   * here as a closure near zero.
   */
  transfer: TransferClosure;
  toneStrength: number;
  chromaStrength: number;
  /** Global hue rotation from the dominant-hue difference, in degrees. */
  hueShift: number;
  /**
   * Mean hue rotation actually applied across luminance bands. This is what the
   * image really receives: split toning means the effective rotation differs by
   * tone, and a global dominant-hue difference cannot express it.
   */
  effectiveHueShift: number;
  /**
   * Rotation the model itself asked for, before baking. The reported
   * effectiveHueShift is measured back out of the exported table, so this is the
   * only place the intent survives: a large intent with a small measured value
   * means the table refused part of the request (or the gamut did).
   */
  modelHueShift: number;
  /** Rotation measured on the exported 33-cube: mean signed, max absolute. */
  lutHueShift: { mean: number; max: number };
  /** Per-family policy actually applied, for the report and the audit trail. */
  familyPolicies: FamilyPolicy[];
  matchDetails: MatchDetails;
  /** Skin band policy: whether the reference supplied skin and the bounds used. */
  skinPolicy: { version: 1; intent: MatchIntent; matched: boolean; maxShift: number; minGain: number; maxGain: number };
  /** The cap in force, so the explanation can state it rather than hard-code it. */
  maxHueShift: number;
  /** How strongly the source's neutral axis was held, 0–1. */
  neutralProtection: number;
  /** Peak chroma gain applied, as a multiplier. */
  chromaGain: number;
  /** Cast the correspondence asks of a mid-grey, at full strength. */
  neutralCast: { a: number; b: number };
  sourceClippedHigh: number;
  sourceClippedLow: number;
  source: ImageStatistics;
  reference: ImageStatistics;
}

export interface MatchResult {
  lut: Lut3D;
  parameters: MatchParameters;
  /**
   * The idealized per-pixel transform the LUT approximates, before gamut
   * mapping. The audit uses it to separate model errors from baking errors:
   * H4 asks whether the exported table implements this function, not whether
   * the function is itself correct.
   */
  target(lab: Lab): Lab;
}

const TONE_PIVOTS = [
  0, 2.5, 5, 10, 20, 35, 50, 65, 80, 90, 95, 97.5, 100,
] as const;
/**
 * Natural intent: the most any colour may rotate, in degrees. The audit allows
 * the baked table maxHueShift + 2; the bake can drift a few degrees from the
 * model, so the model stops short of it.
 */
const NATURAL_HUE_CAP = 40;
/**
 * A family counts as present in the reference only above these, which are
 * stricter than the audit's own rule (1.5% and 150 pixels of a 120k sample), so
 * a family on the borderline is held rather than moved.
 */
const NATURAL_PRESENCE_SHARE = 0.02;
const NATURAL_PRESENCE_COUNT = 250;
/** Bake drift allowed for when a model bound has to hold on the exported table. */
const NATURAL_BAKE_MARGIN = 6;
/**
 * A family the reference lacks keeps its hue and nearly all of its chroma.
 * The audit allows it 8 degrees and 15% of its chroma, but most of that
 * allowance is not the model's to spend: a tone change alone can push a
 * saturated colour against the display gamut and take most of the 15%, and the
 * bake can drift a few degrees on its own (measured on random-57 and
 * night-neon/magenta-neon). The model therefore turns it by nothing and takes
 * at most 7% of its chroma.
 */
const NATURAL_ABSENT_HUE = 0;
const NATURAL_ABSENT_RATIO = [0.93, 1.06] as const;
/**
 * Where a tone change pushes a held colour against the display gamut, the
 * model may let it fall this far and no further. The audit's floor is 0.85.
 */
const NATURAL_GAMUT_FLOOR = 0.86;
/**
 * A family the reference also holds may rotate toward the reference's version
 * of it, never away from it. Mass has to go somewhere, so the correspondence
 * will happily send foliage toward a reference's sky when the reference has
 * more sky than the source; this is what stops it. The value is the width, in
 * degrees of hue difference, over which "toward" takes over from "either way".
 */
const NATURAL_LEAN = 6;
/** A family the reference has may fade to this share of its chroma, not below. */
const NATURAL_PRESENT_FLOOR = 0.5;
/** How fast a family's bound relaxes outside its 60-degree window, per degree. */
const NATURAL_HUE_RAMP = 0.5;
const NATURAL_RATIO_RAMP = 0.01;
/** Natural intent: source lightness below which the colour transfer fades in. */
const NATURAL_SHADOW_FADE = 32;
/** Natural intent: the largest cast a near-neutral colour may take, in Lab units. */
const NATURAL_NEUTRAL_CAST = 3;
/**
 * Once a colour has a hue of its own, its cast may be at most this share of its
 * chroma. A larger share lets a cast that opposes a dim colour eat its chroma:
 * at 0.5 a dark blue lost 22% against a warm reference that holds no blue.
 */
const NATURAL_CAST_TURN = 0.15;
/** Source chroma over which the cast rule hands over to the family bounds. */
const NATURAL_CAST_FADE = [3, 9] as const;
/** Effective pixel count below which the reference has no usable skin band. */
const SKIN_REFERENCE_MIN = 150;
const SKIN_MATCHED = { maxShift: 12, minGain: 0.85, maxGain: 1.15 } as const;
/**
 * With no skin in the reference there is nothing to match against, so the band
 * is held tighter. The audit allows 10 degrees there and the bake adds up to
 * ~4, so the model stays at 4.
 */
const SKIN_UNMATCHED = { maxShift: 4, minGain: 0.9, maxGain: 1.1 } as const;
/**
 * Palette intent: how far a skin-band colour may move. Wider than the natural
 * bounds, because taking the reference's palette is the point of the intent;
 * narrow enough that a face stays a face.
 */
const PALETTE_SKIN_MATCHED = { maxShift: 15, minGain: 0.75, maxGain: 1.2 } as const;
const PALETTE_SKIN_UNMATCHED = { maxShift: 8, minGain: 0.8, maxGain: 1.12 } as const;
/**
 * Palette intent: how much more chroma than the reference's own whites a
 * near-neutral source colour may take. The reference's "white" at a lightness
 * is the low end of its chroma there (see referenceWhiteChroma), so a film
 * reference with tinted whites still tints them, while a reference with clean
 * whites no longer paints clouds and white walls in its dominant colour.
 */
const PALETTE_NEUTRAL_ALLOWANCE = 6;
const PALETTE_NEUTRAL_FADE = [4, 12] as const;
/**
 * Palette intent: a vivid colour that fills a real part of the source and that
 * the reference does not contain at all is usually the subject (a red flower
 * against a green reference). Transport has to send it somewhere, and the
 * nearest reference colours turn it into something else. Such colours keep
 * their hue within PALETTE_SUBJECT bounds; the rest of the picture still takes
 * the reference's palette. Each condition is a smooth ramp: vividness over
 * source chroma, presence over the source's share of vivid pixels at that hue,
 * and absence over the reference's share at that hue.
 */
const PALETTE_SUBJECT = { maxShift: 10, minGain: 0.85, maxGain: 1.15 } as const;
const PALETTE_SUBJECT_CHROMA = [22, 38] as const;
const PALETTE_SUBJECT_SHARE = [0.05, 0.15] as const;
const PALETTE_SUBJECT_ABSENT = [0.01, 0.05] as const;
const LUT_EDGE_DELTA_CAP = 8;
/**
 * A channel overflow this small is a rounding error against the cube, not a
 * genuinely unrepresentable colour. Such a point is clipped to the face instead
 * of having its chroma collapsed to the fixed-lightness limit.
 */
const FACE_OVERSHOOT = 0.05;
// The exported lattice must satisfy H6 (edge dE <= 8) with a little headroom
// for float noise in the deltaE round trip, so relaxation aims just under the
// cap and stops as soon as it gets there.
const LUT_EDGE_TARGET = 7.7;
/**
 * Acceptable resting point for the sweep. The relaxation aims at the target,
 * but a discrete lattice can settle a few hundredths above it and oscillate
 * there; anything below the margin is invisible and is well inside the cap.
 */
const LUT_EDGE_SETTLE = 7.9;
/**
 * An edge already resting inside this band is left alone. The sweep stops a pass
 * once the worst edge is below the settle cap, so an edge between the target and
 * this limit can never justify another move: relaxing it by a fraction of a
 * percent only dirties its neighbours, which is what kept ~14% of the lattice
 * dirty on every one of fifty-odd passes. Skipping those moves halves the
 * deltaE2000 work of a fit and changes no LUT entry by more than two codes.
 */
const LUT_EDGE_MOVE_LIMIT = 7.85;
/**
 * How much of the chromatic part of a fallback edge move the sweep may spend.
 * Only the residual path below still moves in RGB; the boxed sweep moves in Lab.
 *
 * Most of an over-long step is a lightness jump, but a move along the full RGB
 * difference spends chroma as well: at the dark end of a steep tone curve that
 * is what drags a node's a/b away from its target, which is the measured H4
 * chroma loss. Splitting the move into its achromatic (equal RGB) and chromatic
 * parts and taking the chromatic part at this share keeps the lightness
 * relaxation intact while leaving each node's own colour near where the model
 * put it. The share is not zero: hue-driven edges cannot be closed by lightness
 * and need some chroma movement to settle under the cap.
 */
const LUT_EDGE_CHROMA_GAIN = 0.32;
/**
 * The chromatic share makes each pass move less than a full-RGB pass did, so the
 * same convergence takes more passes. 160 covers the extra tail on the steepest
 * pairs without changing the resting band.
 */
const LUT_EDGE_RELAXATION_PASSES = 112;
/**
 * The band the stabilizer may use to close an over-long lattice step.
 *
 * H4 (target fidelity) already declares how far a baked node may sit from the
 * model target: chroma within 12% for targets carrying C >= 3, and a hue error
 * of at most 6 degrees once the target carries C >= 10. Relaxation that stays
 * inside that band cannot cost H4 at all, so every moved node is projected back
 * into it. The numbers sit just inside the gate: the lattice stores 8-bit codes
 * and the audit re-derives Lab from them, so a box equal to the gate would fail
 * on rounding alone.
 */
const LUT_EDGE_CHROMA_BOX = 0.118;
const LUT_EDGE_HUE_BOX = 5.9;
/** The audit measures hue only when the target carries at least this chroma. */
const LUT_EDGE_HUE_BOX_MIN_CHROMA = 10;
/** Natural intent holds hue on the lattice from this chroma up. */
const NATURAL_HUE_BOX_MIN_CHROMA = 6;
/**
 * The residual path exists only to keep H6 (edge dE <= 8, with a hundredth of
 * slack) from failing. The boxed sweep can settle just under the cap without
 * any help, and re-opening the box for a step that close cost H4 its last pair,
 * so the fallback is reserved for edges that would actually miss H6.
 */
const LUT_EDGE_H6_LIMIT = 7.98;
/**
 * The audit judges a lattice edge against the very same edge of the identity
 * cube and allows the larger of the floor and this gain, because a 33^3 cube
 * already carries edges above 8 dE on its own. The residual sweep used the flat
 * floor, so it spent target fidelity on edges the audit accepts — which showed
 * up as H4 failures on cheap, low-chroma nodes. The two rules are now identical.
 */
const H6_IDENTITY_GAIN = 1.05;
const LUT_NEIGHBORS = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
] as const;

const smoothstep = (edge0: number, edge1: number, value: number) => {
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};

function curveFromQuantiles(points: { x: number; y: number }[]) {
  const grouped: { x: number; sum: number; count: number }[] = [];
  for (const point of points) {
    const previous = grouped[grouped.length - 1];
    if (previous && point.x <= previous.x) {
      previous.sum += point.y;
      previous.count++;
    } else {
      grouped.push({ x: point.x, sum: point.y, count: 1 });
    }
  }
  const pivots = grouped.map(({ x, sum, count }) => ({ x, y: sum / count }));
  for (let i = 1; i < pivots.length; i++) {
    pivots[i].y = Math.max(pivots[i - 1].y, pivots[i].y);
  }

  return (value: number) => {
    if (pivots.length === 1) return value + pivots[0].y - pivots[0].x;
    if (value <= pivots[0].x) return value + pivots[0].y - pivots[0].x;
    const last = pivots[pivots.length - 1];
    if (value >= last.x) return value + last.y - last.x;
    for (let i = 1; i < pivots.length; i++) {
      const current = pivots[i];
      if (value <= current.x) {
        const previous = pivots[i - 1];
        const t = (value - previous.x) / (current.x - previous.x);
        return previous.y + (current.y - previous.y) * t;
      }
    }
    return last.y;
  };
}

const defaults = {
  styleStrength: 1,
  toneStrength: 0.5,
  chromaStrength: 0.6,
  /**
   * Hue rotation cap, in degrees.
   *
   * This is the single most consequential default in the engine. A cap that is
   * too tight makes cool-to-warm look transfer impossible — the source and the
   * reference can be ~180° apart in dominant hue, so a 15° cap cannot express
   * the thing the product exists to do. A cap that is too loose turns every
   * photo into a duotone. 30° is roughly the width of a normal film-emulation
   * grade and still far short of a full inversion.
   */
  maxHueShift: 48,
  /** Chroma gain stays tight: a wide-range reference must not make a narrow source garish. */
  maxGain: 1.35,
  neutralProtection: 0.35,
} as const;

/**
 * Build a monotone tone curve that moves each source quantile toward the
 * reference quantile by `strength`. Anchored at both endpoints so pure black and
 * white stay put, which keeps the curve from washing out the extremes.
 */
function fitToneCurve(
  source: ImageStatistics,
  reference: Pick<ImageStatistics, "L">,
  strength: number,
  sourceTail: number,
  referenceTail: number,
) {
  const pivots=(stats:Pick<ImageStatistics,'L'>,tail:number)=>TONE_PIVOTS.map(percent=>stats.L.quantile(clamp(percent/100,tail,1-tail)));
  const from = pivots(source,sourceTail);
  const to = limitToneSlope(
    from,
    pivots(reference,referenceTail),
  );
  return curveFromQuantiles(
    from.map((x, i) => ({ x, y: x + (to[i] - x) * strength })),
  );
}

/**
 * Bounds on the full-strength tone curve's local slope. Matching quantiles of
 * two different photographs can ask a narrow band of source lightness to span
 * a wide band of the reference's (a flat sky against a graded one): the curve
 * then runs at 7-16x there, and every grain of noise in that band is magnified
 * as much. Below the lower bound a band collapses and its detail with it.
 */
const TONE_SLOPE = [0.4, 2.5] as const;

/**
 * Pull the pivot targets toward each other until every segment's slope is
 * within TONE_SLOPE. Each violation is shared between its two ends, so a steep
 * step is spread over the neighbouring segments rather than cut off: the
 * curve's endpoints, which carry a lifted black or a dimmed white, move only
 * as far as the bound needs. Equal pivots (identical palettes) are untouched.
 */
function limitToneSlope(x: number[], target: number[]): number[] {
  const y = target.slice();
  for (let pass = 0; pass < 200; pass++) {
    let moved = 0;
    for (let i = 1; i < x.length; i++) {
      const dx = x[i] - x[i - 1];
      if (dx <= 1e-6) continue;
      const dy = y[i] - y[i - 1];
      const excess =
        dy > TONE_SLOPE[1] * dx
          ? dy - TONE_SLOPE[1] * dx
          : dy < TONE_SLOPE[0] * dx
            ? dy - TONE_SLOPE[0] * dx
            : 0;
      if (excess === 0) continue;
      y[i - 1] += excess / 2;
      y[i] -= excess / 2;
      moved += Math.abs(excess);
    }
    if (moved < 1e-4) break;
  }
  return y;
}

/**
 * Rotation the exported table actually applies, measured on a coarse grid.
 *
 * The model's own mean is an intention; a lattice that has been gamut-mapped and
 * relaxed applies something else. Reporting the measurement keeps the number in
 * the export honest and makes a silently weakened transfer visible.
 */
function measureLutHueShift(lut: Lut3D) {
  const steps = 16;
  let sum = 0;
  let count = 0;
  let max = 0;
  for (let r = 0; r <= steps; r++) {
    for (let g = 0; g <= steps; g++) {
      for (let b = 0; b <= steps; b++) {
        const red = r / steps;
        const green = g / steps;
        const blue = b / steps;
        const input = srgbToLab(red, green, blue);
        if (chroma(input) < 5) continue;
        const out = applyLut(lut, red, green, blue);
        const output = srgbToLab(out.r, out.g, out.b);
        if (chroma(output) < 3) continue;
        const shift = hueDifference(hueAngle(input), hueAngle(output));
        sum += shift;
        count++;
        max = Math.max(max, Math.abs(shift));
      }
    }
  }
  return count === 0 ? { mean: 0, max: 0 } : { mean: sum / count, max };
}

/**
 * Merge caller options over the defaults, treating an explicit `undefined` as
 * "not supplied".
 *
 * A plain spread would not do this: `{ ...defaults, ...{ toneStrength: undefined } }`
 * yields `undefined`, because the later key wins even when its value is undefined.
 * A caller that builds its options object from optional fields — a UI wrapper, for
 * instance — would then silently drive every parameter to NaN.
 */
function resolveSettings(options: MatchOptions) {
  const resolved = { ...defaults } as {
    styleStrength: number;
    toneStrength: number;
    chromaStrength: number;
    maxHueShift: number;
    maxGain: number;
    neutralProtection: number;
  };
  for (const key of Object.keys(resolved) as (keyof typeof resolved)[]) {
    const value = options[key as keyof MatchOptions];
    if (value !== undefined) {
      if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`无效的颜色参数：${key}`);
      resolved[key] = value;
    }
  }
  if ([resolved.styleStrength, resolved.toneStrength, resolved.chromaStrength, resolved.neutralProtection].some((value) => value < 0 || value > 1) || resolved.maxGain < 1 || resolved.maxHueShift < 0 || resolved.maxHueShift >= 90)
    throw new Error("颜色参数超出有效范围");
  return resolved;
}

/** Hard-window colour families, measured the way the audit measures them. */
interface FamilyEvidence {
  name: string;
  center: number;
  srcShare: number;
  refShare: number;
  /** Reference pixels in the family, scaled to the audit's 120k sample. */
  refCount: number;
  srcHue: number | null;
  refHue: number | null;
  /** The reference holds enough of this family to justify moving it. */
  present: boolean;
  /** Natural-intent bounds: rotation in degrees, chroma as a ratio. */
  hueLimit: number;
  /** The same limit split by direction: up = increasing hue angle. */
  hueUp: number;
  hueDown: number;
  ratioLow: number;
  ratioHigh: number;
}

const FAMILY_WINDOWS = [
  ["reds", 0],
  ["yellows", 60],
  ["greens", 120],
  ["cyans", 180],
  ["blues", 240],
  ["magentas", 300],
] as const;

function familyEvidence(
  source: LabSample[],
  reference: LabSample[],
  neutralChroma: number,
  hueCap: number,
  maxGain: number,
): FamilyEvidence[] {
  const tally = (samples: LabSample[]) => {
    const rows = FAMILY_WINDOWS.map(() => ({ count: 0, x: 0, y: 0 }));
    for (const sample of samples) {
      if (sample.C <= neutralChroma) continue;
      const row = rows[Math.floor((((sample.h % 360) + 390) % 360) / 60) % 6];
      const radians = (sample.h * Math.PI) / 180;
      row.count++;
      row.x += Math.cos(radians) * sample.C;
      row.y += Math.sin(radians) * sample.C;
    }
    return rows.map((row) => ({
      count: row.count,
      share: samples.length === 0 ? 0 : row.count / samples.length,
      hue:
        row.count === 0
          ? null
          : ((Math.atan2(row.y, row.x) * 180) / Math.PI + 360) % 360,
    }));
  };
  const src = tally(source);
  const ref = tally(reference);
  const auditScale = Math.min(1, 120_000 / Math.max(1, reference.length));
  return FAMILY_WINDOWS.map(([name, center], index) => {
    const refCount = ref[index].count * auditScale;
    // Stricter than the audit's own presence rule (1.5%, 150 px), so a family
    // on the borderline is held rather than moved.
    const present =
      ref[index].share >= NATURAL_PRESENCE_SHARE &&
      refCount >= NATURAL_PRESENCE_COUNT;
    const srcHue = src[index].hue;
    const refHue = ref[index].hue;
    const justified =
      srcHue === null || refHue === null
        ? 0
        : Math.abs(hueDifference(srcHue, refHue));
    const hueLimit = present
      ? clamp(Math.max(20, justified + 10) - NATURAL_BAKE_MARGIN, 15, hueCap)
      : NATURAL_ABSENT_HUE;
    // 0 = the reference's family lies at lower hue, 1 = at higher hue.
    const lean =
      srcHue === null || refHue === null
        ? 0.5
        : smoothstep(-NATURAL_LEAN, NATURAL_LEAN, hueDifference(srcHue, refHue));
    return {
      name,
      center,
      srcShare: src[index].share,
      refShare: ref[index].share,
      refCount,
      srcHue,
      refHue,
      present,
      hueLimit,
      hueUp: present ? hueLimit * lean : hueLimit,
      hueDown: present ? hueLimit * (1 - lean) : hueLimit,
      ratioLow: present ? NATURAL_PRESENT_FLOOR : NATURAL_ABSENT_RATIO[0],
      ratioHigh: present ? maxGain : NATURAL_ABSENT_RATIO[1],
    };
  });
}

/**
 * How far a colour may move under the natural intent, as a continuous function
 * of its own hue, chroma and lightness.
 *
 * Each family holds its bound across its whole 60-degree window and ramps
 * outside it, so every pixel the audit files under a family is inside that
 * family's bound, and the bound itself has no step for the lattice to carry.
 */
function naturalBounds(
  families: FamilyEvidence[],
  skin: { maxShift: number; minGain: number; maxGain: number },
  hueCap: number,
) {
  return (h: number, C: number, L: number) => {
    let up = hueCap;
    let down = hueCap;
    let low = 0;
    let high = Infinity;
    for (const family of families) {
      const outside = Math.max(
        0,
        Math.abs(hueDifference(h, family.center)) - 30,
      );
      up = Math.min(up, family.hueUp + NATURAL_HUE_RAMP * outside);
      down = Math.min(down, family.hueDown + NATURAL_HUE_RAMP * outside);
      low = Math.max(low, family.ratioLow - NATURAL_RATIO_RAMP * outside);
      high = Math.min(high, family.ratioHigh + NATURAL_RATIO_RAMP * outside);
    }
    // The skin band is a colour-space box, not a detector (see skinMembership).
    const band =
      smoothstep(0, 6, C) *
      (1 - smoothstep(40, 52, C)) *
      smoothstep(10, 25, L) *
      (1 - smoothstep(85, 95, L));
    // Full inside the band (|dh| <= 12 from its centre), gone 60 degrees out.
    const near =
      band * clamp((60 - Math.abs(hueDifference(h, 30))) / 48, 0, 1);
    if (near > 0) {
      up += (Math.min(up, skin.maxShift) - up) * near;
      down += (Math.min(down, skin.maxShift) - down) * near;
      low += (Math.max(low, skin.minGain) - low) * near;
      high += (Math.min(high, skin.maxGain) - high) * near;
    }
    return { up, down, low, high };
  };
}

/** Largest chroma the sRGB cube holds at a lightness and hue, by bisection. */
function displayableChroma(L: number, hueDegrees: number) {
  const radians = (hueDegrees * Math.PI) / 180;
  const ca = Math.cos(radians);
  const sb = Math.sin(radians);
  let low = 0;
  let high = 150;
  for (let step = 0; step < 14; step++) {
    const middle = (low + high) / 2;
    const rgb = labToSrgb({ L, a: middle * ca, b: middle * sb });
    if (
      rgb.r >= 0 &&
      rgb.r <= 1 &&
      rgb.g >= 0 &&
      rgb.g <= 1 &&
      rgb.b >= 0 &&
      rgb.b <= 1
    )
      low = middle;
    else high = middle;
  }
  return low;
}

/**
 * The chroma of a reference's whites and greys as a function of lightness: the
 * 10th percentile of its chroma in 10-unit lightness bands, interpolated
 * between band centres so it has no steps. Bands with too few samples borrow
 * from the whole reference.
 */
function referenceWhiteChroma(samples: LabSample[]) {
  const bands = Array.from({ length: 10 }, () => [] as number[]);
  const all: number[] = [];
  for (const sample of samples) {
    bands[clamp(Math.floor(sample.L / 10), 0, 9)].push(sample.C);
    all.push(sample.C);
  }
  const low = (values: number[]) => {
    values.sort((x, y) => x - y);
    return values[Math.floor(values.length * 0.1)] ?? 0;
  };
  const overall = low(all);
  const centre = bands.map((values) => (values.length >= 200 ? low(values) : overall));
  return (L: number) => {
    const position = clamp(L / 10 - 0.5, 0, 9);
    const i = Math.min(8, Math.floor(position));
    return centre[i] + (centre[i + 1] - centre[i]) * (position - i);
  };
}

/**
 * How strongly each hue is protected as an unmatched subject colour, as a
 * smooth function of hue. Shares are taken with a 30-degree cosine window on
 * 5-degree bins, so neighbouring hues get neighbouring weights.
 */
function subjectProtection(source: LabSample[], reference: LabSample[]) {
  const BINS = 72;
  const histogram = (samples: LabSample[], weightOf: (sample: LabSample) => number) => {
    const bins = new Float64Array(BINS);
    for (const sample of samples) {
      const weight = weightOf(sample);
      if (weight > 0) bins[Math.floor((((sample.h % 360) + 360) % 360) / 5) % BINS] += weight;
    }
    const total = Math.max(1, samples.length);
    // Cosine window of half-width 30 degrees (6 bins), normalised to a share.
    const smooth = new Float64Array(BINS);
    for (let i = 0; i < BINS; i++)
      for (let k = -6; k <= 6; k++)
        smooth[i] += bins[(i + k + BINS) % BINS] * (k === -6 || k === 6 ? 0.5 : 1);
    return smooth.map((value) => value / total);
  };
  const vivid = histogram(source, (sample) =>
    smoothstep(PALETTE_SUBJECT_CHROMA[0], PALETTE_SUBJECT_CHROMA[1], sample.C),
  );
  const present = histogram(reference, (sample) => (sample.C >= 12 ? 1 : 0));
  const weight = vivid.map(
    (share, i) =>
      smoothstep(PALETTE_SUBJECT_SHARE[0], PALETTE_SUBJECT_SHARE[1], share) *
      (1 - smoothstep(PALETTE_SUBJECT_ABSENT[0], PALETTE_SUBJECT_ABSENT[1], present[i])),
  );
  return (h: number) => {
    const position = ((((h % 360) + 360) % 360) / 5) - 0.5;
    const i = Math.floor(position);
    const t = position - i;
    return weight[(i + BINS) % BINS] * (1 - t) + weight[(i + 1) % BINS] * t;
  };
}

/** One entry per role. Callers may reuse immutable decoded frames within a session. */
export class MatchPreparationCache {
  private entries = new Map<string, { frame: RgbImage; key: string; value: unknown }>();
  get<T>(role: string, frame: RgbImage, options: AnalyzeOptions, compute: () => T): T {
    const { pixelBudget, neutralChroma, region } = options;
    if ((pixelBudget !== undefined && (!Number.isFinite(pixelBudget) || pixelBudget <= 0)) ||
        (region && ![region.x, region.y, region.width, region.height].every(Number.isFinite))) return compute();
    const key = JSON.stringify([pixelBudget, neutralChroma, frame.width, frame.height, frame.maxValue,
      region ? [region.x, region.y, region.width, region.height] : null]);
    const entry = this.entries.get(role);
    if (entry && entry.frame === frame && entry.key === key) return entry.value as T;
    const value = compute();
    this.entries.set(role, { frame, key, value });
    return value;
  }
}

/** Fit the transform and bake it into a cube LUT. */
export function matchImages(
  source: RgbImage,
  reference: RgbImage,
  options: MatchOptions = {},
  cache?: MatchPreparationCache,
): MatchResult {
  const settings = resolveSettings(options);
  const intent: MatchIntent = options.intent === "palette" ? "palette" : "natural";
  const neutralChroma = options.neutralChroma ?? 6;
  if (!Number.isFinite(neutralChroma) || neutralChroma < 0 || (options.warmProtection !== undefined && (!Number.isFinite(options.warmProtection) || options.warmProtection < 0 || options.warmProtection > 1)))
    throw new Error("颜色保护参数无效");
  if (options.toneUsesWholeReference !== undefined && typeof options.toneUsesWholeReference !== "boolean")
    throw new Error("影调参考范围无效");
  if (options.referenceRegion) {
    const r = options.referenceRegion;
    if (![r.x, r.y, r.width, r.height].every(Number.isFinite) || r.x < 0 || r.y < 0 || r.width <= 0 || r.height <= 0 || r.x + r.width > 1 + 1e-9 || r.y + r.height > 1 + 1e-9)
      throw new Error("参考区域超出照片范围");
  }

  const referenceRegion = options.referenceRegion
    ? {
        x: options.referenceRegion.x * reference.width,
        y: options.referenceRegion.y * reference.height,
        width: options.referenceRegion.width * reference.width,
        height: options.referenceRegion.height * reference.height,
      }
    : (options.region ?? null);
  const referenceOptions = {
    pixelBudget: options.pixelBudget,
    region: referenceRegion,
    neutralChroma,
  };
  const get = cache ? cache.get.bind(cache) : <T>(_role: string, _frame: RgbImage, _options: AnalyzeOptions, compute: () => T) => compute();
  const sourceSamples = get('source-samples', source, options, () => collectSamples(source, options));
  const referenceSamples = get('reference-samples', reference, referenceOptions, () => collectSamples(reference, referenceOptions));
  if (!sourceSamples.length || !referenceSamples.length)
    throw new Error("照片没有可分析的不透明像素");
  if (options.referenceRegion && referenceSamples.length < 256)
    throw new Error("参考选区有效像素不足 256，请扩大范围");
  const sourceStats = get('source-stats', source, options, () => analyzeSamples(sourceSamples, options));
  const referenceStats = get('reference-stats', reference, referenceOptions, () => analyzeSamples(referenceSamples, referenceOptions));

  // A reference region chooses which colours to copy. Tone still comes from the
  // whole reference: a region is usually one object (a sky, a wall), and fitting
  // the source's whole tonal range to that object's flattens the picture.
  const useWholeToneReference = Boolean(
    options.referenceRegion && (options.toneUsesWholeReference ?? true),
  );
  const toneStats = useWholeToneReference
    ? get('reference-tone', reference, { pixelBudget: options.pixelBudget }, () => analyzeLightness(reference, { pixelBudget: options.pixelBudget }))
    : referenceStats;
  if (!toneStats.sampleCount) throw new Error("参考图没有可分析的不透明像素");
  // A single newly visible pixel must not set the black/white point of a large
  // matte. Use the interior 99.8% for its endpoints, preserving small selections
  // and the exact historic extrema for ordinary (including all-alpha-one) photos.
  const tail=(frame:RgbImage,opts:AnalyzeOptions,n:number,role:string)=>get(role,frame,opts,()=>{
    if(!frame.alpha || n<1000)return 0;
    const {x0,y0,x1,y1}=rgbRegionBounds(frame,opts.region);
    for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++)if(frame.alpha[y*frame.width+x]!==1)return .001;
    return 0;
  });
  const sourceTail=tail(source,options,sourceStats.sampleCount,'source-tone-tail');
  const refTail=tail(reference,useWholeToneReference?{pixelBudget:options.pixelBudget}:referenceOptions,toneStats.sampleCount,'reference-tone-tail');
  const toneCurve = fitToneCurve(sourceStats, toneStats, settings.toneStrength,sourceTail,refTail);
  const fullToneCurve = fitToneCurve(sourceStats, toneStats, 1,sourceTail,refTail);

  // Correspondence: where each source colour belongs in the reference palette,
  // compared band against band after tone has been matched.
  const field = buildPaletteField(
    sourceSamples,
    referenceSamples,
    (L) => clamp(fullToneCurve(L), 0, 100),
  );

  const hueCap = Math.min(settings.maxHueShift, NATURAL_HUE_CAP);
  const weakSkinReference =
    !referenceStats.skin.available ||
    referenceStats.skin.count < SKIN_REFERENCE_MIN;
  const skinPolicy: MatchParameters["skinPolicy"] = {
    version: 1,
    intent,
    matched: !weakSkinReference,
    ...(intent === "palette"
      ? (weakSkinReference ? PALETTE_SKIN_UNMATCHED : PALETTE_SKIN_MATCHED)
      : (weakSkinReference ? SKIN_UNMATCHED : SKIN_MATCHED)),
  };
  const families = familyEvidence(
    sourceSamples,
    referenceSamples,
    neutralChroma,
    hueCap,
    settings.maxGain,
  );
  const boundsAt = naturalBounds(families, skinPolicy, hueCap);
  const whiteChroma = referenceWhiteChroma(referenceSamples);
  const subjectAt = subjectProtection(sourceSamples, referenceSamples);

  const rawTarget = (lab: Lab): Lab => {
    const L = clamp(toneCurve(lab.L), 0, 100);
    const C0 = chroma(lab);
    const h0 = hueAngle(lab);

    // Black and white have no room for chroma, so the transfer fades out over
    // the last few units of lightness at either end.
    let taper = smoothstep(0, 8, L) * (1 - smoothstep(92, 100, L));
    // Natural intent: deep shadows carry little visible colour, and the cube is
    // coarse there in Lab terms, so a few lattice nodes have to carry the whole
    // move; the bake left its target on exactly those nodes (random-30/39/51).
    // The transfer therefore comes in gradually over the shadows.
    if (intent === "natural") taper *= smoothstep(0, NATURAL_SHADOW_FADE, lab.L);
    // Neutral protection holds the source's own grey axis: at 1, colours near
    // the axis receive nothing; saturated colours are unaffected by it.
    const held = settings.neutralProtection * (1 - smoothstep(4, 20, C0));
    const strength = settings.chromaStrength * (1 - held) * taper;
    const move = field.displacement(
      clamp(fullToneCurve(lab.L), 0, 100),
      lab.a,
      lab.b,
    );
    let a = lab.a + move.a * strength;
    let b = lab.b + move.b * strength;

    if (intent === "natural") {
      // Every colour keeps its identity; the palette intent takes the move as
      // it is. A near-neutral colour has no hue to keep, so it takes the move
      // as a cast of bounded length. A chromatic colour is held in polar form:
      // its hue may turn, and its chroma may change, only as far as its family
      // earned. The two rules hand over gradually across chroma, because a
      // quick handover is a fold in colour space that the lattice cannot carry.
      const da = a - lab.a;
      const db = b - lab.b;
      const moved = Math.hypot(da, db);
      const castLimit =
        NATURAL_NEUTRAL_CAST +
        (Math.min(NATURAL_NEUTRAL_CAST, NATURAL_CAST_TURN * C0) -
          NATURAL_NEUTRAL_CAST) *
          smoothstep(2, 5, C0);
      const castScale = moved > castLimit ? castLimit / moved : 1;
      a = lab.a + da * castScale;
      b = lab.b + db * castScale;
      const chromatic = smoothstep(
        NATURAL_CAST_FADE[0],
        NATURAL_CAST_FADE[1],
        C0,
      );
      if (chromatic > 0) {
        const bounds = boundsAt(h0, C0, lab.L);
        // The move in the colour's own frame: along its hue, and across it.
        const along = C0 + (lab.a * da + lab.b * db) / C0;
        const across = (lab.a * db - lab.b * da) / C0;
        // A move that crosses the axis flips the hue by 180 degrees; its turn
        // is faded out before that point so the clamp below has no jump.
        const facing = smoothstep(0, 0.3 * C0, along);
        const shift =
          clamp(
            (Math.atan2(across, along) * 180) / Math.PI,
            -bounds.down,
            bounds.up,
          ) * facing;
        // The floor is on what the display can still show at the new
        // lightness: chroma the gamut takes is not the model's to give back.
        const room = displayableChroma(L, h0 + shift);
        const kept = clamp(
          Math.hypot(along, across),
          Math.min(
            bounds.low * C0,
            Math.max(room * 0.98, NATURAL_GAMUT_FLOOR * C0),
          ),
          bounds.high * C0,
        );
        const radians = ((h0 + shift) * Math.PI) / 180;
        a += (kept * Math.cos(radians) - a) * chromatic;
        b += (kept * Math.sin(radians) - b) * chromatic;
      }
    }

    if (intent === "palette") {
      // Skin-coloured pixels are where a palette move is least forgiven: a
      // face sent to the reference's blue or deepened orange reads as illness
      // or a cast, not a style. Colours inside the skin band (a colour-space
      // box, not a detector) keep the move's direction but are held to a
      // bounded turn and chroma change; the bound is wider when the reference
      // itself shows skin. Membership fades smoothly, so the lattice sees no
      // step at the band's edge.
      // A vivid subject colour the reference lacks is held the same way
      // (see PALETTE_SUBJECT); where both apply, the tighter bound wins.
      const skin = skinMembership({ L: lab.L, C: C0, h: h0 }) * smoothstep(4, 10, C0);
      const subject =
        subjectAt(h0) * smoothstep(PALETTE_SUBJECT_CHROMA[0], PALETTE_SUBJECT_CHROMA[1], C0);
      const held = Math.max(skin, subject);
      if (held > 0) {
        const skinBound = skinPolicy;
        const bound =
          skin > 0 && subject > 0
            ? {
                maxShift: Math.min(skinBound.maxShift, PALETTE_SUBJECT.maxShift),
                minGain: Math.max(skinBound.minGain, PALETTE_SUBJECT.minGain),
                maxGain: Math.min(skinBound.maxGain, PALETTE_SUBJECT.maxGain),
              }
            : subject > 0
              ? PALETTE_SUBJECT
              : skinBound;
        const da = a - lab.a;
        const db = b - lab.b;
        const along = C0 + (lab.a * da + lab.b * db) / C0;
        const across = (lab.a * db - lab.b * da) / C0;
        const facing = smoothstep(0, 0.3 * C0, along);
        const shift =
          clamp((Math.atan2(across, along) * 180) / Math.PI, -bound.maxShift, bound.maxShift) * facing;
        const kept = clamp(Math.hypot(along, across), bound.minGain * C0, bound.maxGain * C0);
        const radians = ((h0 + shift) * Math.PI) / 180;
        a += (kept * Math.cos(radians) - a) * held;
        b += (kept * Math.sin(radians) - b) * held;
      }
    }

    if (intent === "palette") {
      // Near-neutral source colours take at most the reference's own white
      // chroma plus an allowance. The cap fades out over low chroma, so it
      // hands over to the free palette move without a fold.
      const neutral = 1 - smoothstep(PALETTE_NEUTRAL_FADE[0], PALETTE_NEUTRAL_FADE[1], C0);
      const C = Math.hypot(a, b);
      // Never below the colour's own chroma: the cap limits a cast the
      // reference adds, not what the photograph already has.
      const cap = Math.max(whiteChroma(L) + PALETTE_NEUTRAL_ALLOWANCE, C0);
      if (neutral > 0 && C > cap) {
        const scale = (cap + (C - cap) * (1 - neutral)) / C;
        a *= scale;
        b *= scale;
      }
    }

    const warm =
      smoothstep(10, 20, h0) *
      (1 - smoothstep(80, 90, h0)) *
      smoothstep(5, 15, lab.L) *
      (1 - smoothstep(90, 100, lab.L)) *
      smoothstep(0, 10, C0) *
      (1 - smoothstep(80, 90, C0));
    const protect = warm * clamp01(options.warmProtection ?? 0);
    if (protect > 0) {
      a += (lab.a - a) * protect;
      b += (lab.b - b) * protect;
    }

    // Project the model colour onto the display gamut before it becomes the
    // recorded target, so the bake and the audit compare against a colour a
    // display can show.
    return { L, a, b };
  };
  const target = (lab: Lab): Lab => {
    const shown = gamutMapLab(rawTarget(lab));
    return srgbToLab(shown.r, shown.g, shown.b);
  };

  const size = 33;
  const lut: Lut3D = { size, data: new Float32Array(size * size * size * 3) };
  // The model target of each node: the reference the stabilizer's box is
  // measured against, and the band H4 judges.
  const targetLabs = new Float32Array(size * size * size * 3);
  let wrote = 0;
  for (let r = 0; r < size; r++) {
    for (let g = 0; g < size; g++) {
      for (let b = 0; b < size; b++) {
        const lab = srgbToLab(r / (size - 1), g / (size - 1), b / (size - 1));
        const mapped = target(lab);
        targetLabs[wrote] = mapped.L;
        targetLabs[wrote + 1] = mapped.a;
        targetLabs[wrote + 2] = mapped.b;
        const out = gamutMapLab(mapped);
        lut.data[wrote++] = clamp01(out.r);
        lut.data[wrote++] = clamp01(out.g);
        lut.data[wrote++] = clamp01(out.b);
      }
    }
  }
  // With both strengths at zero the target is the identity, and the result
  // has to be the photograph itself: the table is left exactly as written
  // rather than relaxed, because the identity cube carries edges above the
  // smoothing target on its own.
  if (settings.toneStrength > 0 || settings.chromaStrength > 0)
    stabilizeLutEdges(
      lut,
      targetLabs,
      // Natural intent promises that a colour keeps its hue, and the audit
      // reads that promise on pixels down to chroma 6, so the hue box reaches
      // lower there. Under the palette intent the wider box fights the larger
      // moves and costs target fidelity, so it stays at the audit's own 10.
      intent === "natural" ? NATURAL_HUE_BOX_MIN_CHROMA : undefined,
    );
  // Overall strength mixes the finished table with the identity in encoded
  // RGB, the space the table is applied in. Every point between the two ends
  // is then exactly the same share of the way, on the lattice and on any
  // pixel interpolated from it, and stays inside the cube without remapping.
  const full = settings.styleStrength === 1 ? lut : { size, data: lut.data.slice() };
  if (settings.styleStrength < 1) {
    let index = 0;
    for (let r = 0; r < size; r++)
      for (let g = 0; g < size; g++)
        for (let b = 0; b < size; b++)
          for (const value of [r, g, b]) {
            const identity = value / (size - 1);
            lut.data[index] = identity + (full.data[index] - identity) * settings.styleStrength;
            index++;
          }
  }
  const lutHueShift = measureLutHueShift(lut);

  // What each family actually received, read back from the model at the
  // family's own mean colour, for the report.
  const familyPolicies: FamilyPolicy[] = families.map((family) => {
    const probeChroma = Math.max(12, sourceStats.medianChroma);
    const hue = family.srcHue ?? family.center;
    const radians = (hue * Math.PI) / 180;
    const from = { L: 55, a: probeChroma * Math.cos(radians), b: probeChroma * Math.sin(radians) };
    const to = target(from);
    const toChroma = chroma(to);
    const hueShift = toChroma < 1 ? 0 : hueDifference(hue, hueAngle(to));
    const moved = family.srcShare >= 0.01 && deltaE2000({ ...from, L: to.L }, to) >= 1;
    return {
      name: family.name,
      srcShare: family.srcShare,
      refShare: family.refShare,
      confidence: family.present ? 1 : 0,
      hueShift,
      chromaGain: toChroma / probeChroma,
      status: !moved
        ? "skipped"
        : intent === "natural" && Math.abs(hueShift) >= family.hueLimit - 0.5
          ? "capped"
          : "migrated",
    };
  });
  let shareSum = 0;
  let shiftSum = 0;
  let chromaGain = 1;
  for (const policy of familyPolicies) {
    shareSum += policy.srcShare;
    shiftSum += policy.srcShare * policy.hueShift;
    if (policy.srcShare >= 0.01) chromaGain = Math.max(chromaGain, policy.chromaGain);
  }
  const rawHue = hueDifference(sourceStats.dominantHue, referenceStats.dominantHue);
  const neutralMove = field.displacement(50, 0, 0);

  // Effectiveness, measured on the baked table: how much of the distance to
  // the reference this fit actually removed.
  const sourceLabs = evenIndices(sourceSamples.length, 12_000).map((index) => sourceSamples[index]);
  const referenceLabs = evenIndices(referenceSamples.length, 12_000).map((index) => referenceSamples[index]);
  const outputLabs = sourceLabs.map((sample) => {
    const rgb = labToSrgb(sample);
    const out = applyLut(lut, clamp01(rgb.r), clamp01(rgb.g), clamp01(rgb.b));
    return srgbToLab(out.r, out.g, out.b);
  });
  const transfer = transferClosure(sourceLabs, outputLabs, referenceLabs);

  // Measured on the baked table, not inferred from a model parameter. Rows
  // follow the six hue windows the report and the audit share.
  const measured = FAMILY_WINDOWS.map(() => ({ count: 0, modelHue: 0, lutHue: 0, modelGain: 0, lutGain: 0, gamut: 0, bake: 0 }));
  let diagnosticCount = 0, gamutChanged = 0, gamutTotal = 0, bakeTotal = 0;
  const lightnessChanges: number[] = [], skinLightnessChanges: number[] = [];
  const diagnosticStep = Math.max(1, Math.ceil(sourceSamples.length / 4096));
  for (let i = 0; i < sourceSamples.length; i += diagnosticStep) {
    const sample = sourceSamples[i];
    const modelled = target(sample);
    const inputRgb = labToSrgb(sample);
    const fullOut = applyLut(full, clamp01(inputRgb.r), clamp01(inputRgb.g), clamp01(inputRgb.b));
    const out = applyLut(lut, clamp01(inputRgb.r), clamp01(inputRgb.g), clamp01(inputRgb.b));
    const output = srgbToLab(out.r, out.g, out.b);
    const gamutDelta = deltaE2000(rawTarget(sample), modelled);
    const bakeDelta = deltaE2000(modelled, srgbToLab(fullOut.r, fullOut.g, fullOut.b));
    diagnosticCount++;
    const lightnessChange = output.L - sample.L;
    lightnessChanges.push(lightnessChange);
    if (skinMembership(sample) >= 0.5) skinLightnessChanges.push(lightnessChange);
    gamutTotal += gamutDelta;
    bakeTotal += bakeDelta;
    if (gamutDelta > 0.1) gamutChanged++;
    if (sample.C <= neutralChroma) continue;
    const row = measured[Math.floor((((sample.h % 360) + 390) % 360) / 60) % 6];
    row.count++;
    row.modelHue += hueDifference(sample.h, hueAngle(modelled));
    row.lutHue += hueDifference(sample.h, hueAngle(output));
    row.modelGain += chroma(modelled) / sample.C;
    row.lutGain += chroma(output) / sample.C;
    row.gamut += gamutDelta;
    row.bake += bakeDelta;
  }
  const quantiles = (stats: Pick<ImageStatistics, "L">) => [0.02, 0.1, 0.5, 0.9, 0.98].map((q) => stats.L.quantile(q));
  const summarizeChanges = (values: number[]) => {
    if (!values.length) return null;
    values.sort((a, b) => a - b);
    const at = (q: number) => {
      const index = (values.length - 1) * q;
      const lo = Math.floor(index), hi = Math.ceil(index);
      return values[lo] + (values[hi] - values[lo]) * (index - lo);
    };
    return { count: values.length, median: at(0.5), p10: at(0.1), p90: at(0.9) };
  };
  const matchDetails: MatchDetails = {
    sampleCount: diagnosticCount,
    styleStrength: settings.styleStrength,
    referenceRegion: options.referenceRegion ?? null,
    sourceLightness: quantiles(sourceStats),
    referenceLightness: quantiles(referenceStats),
    toneReferenceLightness: quantiles(toneStats),
    toneUsesWholeReference: useWholeToneReference,
    analysisSamples: { source: sourceStats.sampleCount, reference: referenceStats.sampleCount },
    sourceNeutralShare: sourceStats.neutralShare,
    referenceNeutralShare: referenceStats.neutralShare,
    sourceSkin: sourceStats.skin,
    referenceSkin: referenceStats.skin,
    gamutChangedShare: diagnosticCount ? gamutChanged / diagnosticCount : 0,
    meanGamutDeltaE: diagnosticCount ? gamutTotal / diagnosticCount : 0,
    meanBakeDeltaE: diagnosticCount ? bakeTotal / diagnosticCount : 0,
    toneChange: {
      overall: summarizeChanges(lightnessChanges) ?? { count: 0, median: 0, p10: 0, p90: 0 },
      skinBand: summarizeChanges(skinLightnessChanges),
    },
    families: familyPolicies.map((policy, index) => {
      const row = measured[index];
      const average = (value: number) => (row.count ? value / row.count : null);
      return {
        name: policy.name,
        source: sourceStats.colorFamilies[policy.name],
        reference: referenceStats.colorFamilies[policy.name],
        confidence: policy.confidence,
        intendedHue: policy.hueShift,
        intendedChromaGain: policy.chromaGain,
        sampleCount: row.count,
        meanModelHue: average(row.modelHue),
        meanLutHue: average(row.lutHue),
        meanModelChromaGain: average(row.modelGain),
        meanLutChromaGain: average(row.lutGain),
        meanGamutDeltaE: average(row.gamut),
        meanBakeDeltaE: average(row.bake),
      };
    }),
  };

  return {
    lut,
    parameters: {
      intent,
      styleStrength: settings.styleStrength,
      toneReference: toneStats,
      toneStrength: settings.toneStrength,
      chromaStrength: settings.chromaStrength,
      hueShift: clamp(rawHue, -settings.maxHueShift, settings.maxHueShift),
      effectiveHueShift: lutHueShift.mean,
      modelHueShift: shareSum <= 0 ? 0 : shiftSum / shareSum,
      lutHueShift,
      familyPolicies,
      matchDetails,
      skinPolicy,
      maxHueShift: settings.maxHueShift,
      neutralProtection: settings.neutralProtection,
      chromaGain,
      neutralCast: neutralMove,
      transfer,
      sourceClippedHigh: sourceStats.clippedHigh,
      sourceClippedLow: sourceStats.clippedLow,
      source: sourceStats,
      reference: referenceStats,
    },
    target,
  };
}

/**
 * Bring a Lab colour inside the sRGB cube without rotating its hue.
 *
 * Two properties matter. Hue is preserved exactly, because a chroma reduction
 * along the same (a, b) ray cannot rotate it, which is what keeps a blue that
 * overflows from coming back as a pale cyan. And the map is continuous: the
 * chroma that the display can show at a given lightness and hue is found by
 * bisection, and the excess chroma is folded into it with a soft knee instead
 * of being dropped at whichever rung of a fixed ladder happened to fit.
 *
 * The continuity is the point. A discrete projection returns one of a handful
 * of steps, so two inputs a hair apart can land on different rungs and leave a
 * 30 dE cliff between neighbouring cube nodes. That cliff is what used to force
 * the lattice smoother to drag whole regions of the cube away from the model.
 */
export function gamutMapLab(mapped: Lab) {
  const L = clamp(mapped.L, 0, 100);
  const a = mapped.a;
  const b = mapped.b;
  const C = Math.hypot(a, b);
  if (!(C > 1e-6)) return labToSrgb({ L, a: 0, b: 0 });

  const inside = (channel: { r: number; g: number; b: number }) =>
    channel.r >= 0 &&
    channel.r <= 1 &&
    channel.g >= 0 &&
    channel.g <= 1 &&
    channel.b >= 0 &&
    channel.b <= 1;
  const direct = labToSrgb({ L, a, b });
  if (inside(direct)) return direct;

  // Largest chroma the cube holds at this lightness and hue, as a fraction of
  // the requested chroma. The cube is star-shaped around the neutral axis at
  // fixed L, so a bisection on that fraction is exact.
  let low = 0;
  let high = 1;
  for (let step = 0; step < 18; step++) {
    const mid = (low + high) / 2;
    if (inside(labToSrgb({ L, a: a * mid, b: b * mid }))) low = mid;
    else high = mid;
  }
  const limit = low;
  if (limit <= 1e-6) return labToSrgb({ L, a: 0, b: 0 });

  // Soft knee: everything inside four fifths of the limit is exactly the model
  // colour, and the rest is compressed towards the limit with a continuous
  // slope, so neighbouring inputs stay neighbours.
  const knee = 0.8;
  const budget = limit * C * (1 - knee);
  let scale: number;
  if (limit >= 1) {
    scale = 1;
  } else {
    const excess = C * (1 - limit * knee);
    scale = limit * knee + (budget * Math.tanh(excess / budget)) / C;
    if (!(scale > 0) || !Number.isFinite(scale)) scale = limit;
    scale = Math.min(scale, limit);
  }
  const reduced = labToSrgb({ L, a: a * scale, b: b * scale });

  // The chroma reduction is hue-true but not always the nearest point: when the
  // requested lightness sits on the cube's lightness ridge for this hue (just
  // under the yellow cusp, for instance), the largest chroma the cube holds at
  // that exact L can be a small fraction of the request, while a per-channel
  // clip moves the colour a fraction of a dE. Neither candidate is closer
  // everywhere, so take the nearer one in dE00. The clip is continuous in the
  // input, which is what keeps neighbouring near-white highlights neighbours:
  // without it, two inputs a hair apart can land on opposite sides of the ridge
  // and come out ~19 dE apart.
  const clipped = {
    r: clamp01(direct.r),
    g: clamp01(direct.g),
    b: clamp01(direct.b),
  };
  const overshoot = Math.max(
    direct.r - 1,
    -direct.r,
    direct.g - 1,
    -direct.g,
    direct.b - 1,
    -direct.b,
    0,
  );
  const request: Lab = { L, a, b };
  const clippedLab = srgbToLab(clipped.r, clipped.g, clipped.b);
  const reducedLab = srgbToLab(reduced.r, reduced.g, reduced.b);
  // Only a shallow overflow can be a rounding move. A colour that misses the
  // cube by a few percent of a channel is the same colour a display cannot quite
  // reach; pulling its chroma down to the fixed-L limit instead can drop it a
  // long way, and near the cube's lightness ridge (just under the yellow cusp)
  // two inputs a hair apart end up on opposite sides of that cliff. Clipping
  // them is both nearer and continuous. Deeper overflows are genuinely
  // unrepresentable, and there the hue-true chroma reduction is the right move.
  const nearest =
    overshoot <= FACE_OVERSHOOT &&
    deltaE2000(request, clippedLab) <= deltaE2000(request, reducedLab)
      ? clipped
      : reduced;
  return {
    r: clamp01(nearest.r),
    g: clamp01(nearest.g),
    b: clamp01(nearest.b),
  };
}

/**
 * Smooth only unusually large perceptual steps in the baked lattice.
 *
 * A steep tone curve or a chroma clamp at the gamut boundary can leave a single
 * neighbouring-node step far above the H6 limit, which shows up as banding and
 * as a hue jump under trilinear interpolation. The relaxation pulls each
 * over-long edge towards its two endpoints until the largest step is under the
 * cap. Only edges touching a node that moved can become violating again, so the
 * sweep tracks the moved nodes instead of re-measuring the whole lattice on
 * every pass; without that bookkeeping the same result costs seconds.
 *
 * The move is bounded by what the target-fidelity invariant (H4) already grants:
 * every node starts on its model target and is projected back into that target's
 * own chroma/hue band after each move, so a step is closed by spending only the
 * freedom the invariant declares acceptable. A step between two targets that
 * differ by tens of degrees of hue cannot be closed that way at any band width;
 * those edges fall through to the unconstrained move below, which is the only
 * path that can still cost H4 fidelity.
 */
function stabilizeLutEdges(
  lut: Lut3D,
  targetLabs: Float32Array,
  hueBoxMinChroma = LUT_EDGE_HUE_BOX_MIN_CHROMA,
) {
  const { size, data } = lut;
  const nodes = size ** 3;
  const edgeFrom: number[] = [];
  const edgeTo: number[] = [];
  const nodeEdgeCount = new Uint8Array(nodes);
  const nodeEdges = new Int32Array(nodes * 6).fill(-1);
  const pushEdge = (from: number, to: number) => {
    const id = edgeFrom.length;
    edgeFrom.push(from);
    edgeTo.push(to);
    nodeEdges[from * 6 + nodeEdgeCount[from]++] = id;
    nodeEdges[to * 6 + nodeEdgeCount[to]++] = id;
  };
  for (let r = 0; r < size; r++) {
    for (let g = 0; g < size; g++) {
      for (let b = 0; b < size; b++) {
        const index = (r * size + g) * size + b;
        if (r + 1 < size) pushEdge(index, index + size * size);
        if (g + 1 < size) pushEdge(index, index + size);
        if (b + 1 < size) pushEdge(index, index + 1);
      }
    }
  }

  const labs = new Array<Lab>(nodes);
  const readLabs = () => {
    for (let index = 0; index < nodes; index++) {
      labs[index] = srgbToLab(
        data[index * 3],
        data[index * 3 + 1],
        data[index * 3 + 2],
      );
    }
  };
  readLabs();

  // The band a node may use is derived from the model target it started from.
  // Anchoring the relaxation to H4's own tolerance turns target fidelity from
  // an outcome the sweep might or might not reach into a property of the
  // construction: a node that starts on its target and is projected back after
  // every move cannot leave the box, however many passes the sweep needs.
  const targetChroma = new Float64Array(nodes);
  const targetHue = new Float64Array(nodes);
  const boxed = new Uint8Array(nodes);
  const hueBoxed = new Uint8Array(nodes);
  for (let index = 0; index < nodes; index++) {
    const targetLab = {
      L: targetLabs[index * 3],
      a: targetLabs[index * 3 + 1],
      b: targetLabs[index * 3 + 2],
    };
    const targetC = Math.hypot(targetLab.a, targetLab.b);
    targetChroma[index] = targetC;
    targetHue[index] = hueAngle(targetLab);
    // Mirror the audit: a near-neutral target carries no hue to judge, and a
    // target on a cube face has its chroma dictated by the display. Those nodes
    // are left free rather than fought by the box.
    if (!(targetC >= 3)) continue;
    const targetRgb = labToSrgb(targetLab);
    if (
      targetRgb.r <= 0.004 ||
      targetRgb.g <= 0.004 ||
      targetRgb.b <= 0.004 ||
      targetRgb.r >= 0.996 ||
      targetRgb.g >= 0.996 ||
      targetRgb.b >= 0.996
    ) {
      continue;
    }
    boxed[index] = 1;
    if (targetC >= hueBoxMinChroma) hueBoxed[index] = 1;
  }

  // Clamp a node's Lab back into the H4 band around its own target, in place.
  const project = (index: number) => {
    if (boxed[index] === 0) return;
    const lab = labs[index];
    const currentChroma = Math.hypot(lab.a, lab.b);
    const anchor = targetChroma[index];
    const clampedChroma = clamp(
      currentChroma,
      anchor * (1 - LUT_EDGE_CHROMA_BOX),
      anchor * (1 + LUT_EDGE_CHROMA_BOX),
    );
    let hue = hueAngle(lab);
    if (hueBoxed[index] === 1) {
      let drift = hue - targetHue[index];
      if (drift > 180) drift -= 360;
      else if (drift < -180) drift += 360;
      hue = targetHue[index] + clamp(drift, -LUT_EDGE_HUE_BOX, LUT_EDGE_HUE_BOX);
    }
    const radians = (hue * Math.PI) / 180;
    labs[index] = {
      L: lab.L,
      a: clampedChroma * Math.cos(radians),
      b: clampedChroma * Math.sin(radians),
    };
  };
  const writeNode = (index: number) => {
    const rgb = labToSrgb(labs[index]);
    data[index * 3] = clamp01(rgb.r);
    data[index * 3 + 1] = clamp01(rgb.g);
    data[index * 3 + 2] = clamp01(rgb.b);
    labs[index] = srgbToLab(data[index * 3], data[index * 3 + 1], data[index * 3 + 2]);
  };

  // Every edge above the move limit is swept on the next pass: a violating edge
  // moves both of its endpoints, and moving a node dirties all of its edges. An
  // edge that is not in the dirty list was measured at or below the limit after
  // its endpoints last moved, so it cannot be the worst one. The largest step of
  // a pass therefore follows from the dirty set alone, which is what keeps the
  // sweep linear instead of re-measuring 100k edges every pass.
  const dirty = new Uint8Array(edgeFrom.length).fill(1);
  let dirtyList = Int32Array.from({ length: edgeFrom.length }, (_, id) => id);
  const touched = new Uint8Array(nodes);
  const touchedNodes: number[] = [];
  let overList: number[] = [];
  for (let pass = 0; pass < LUT_EDGE_RELAXATION_PASSES; pass++) {
    if (dirtyList.length === 0) break;
    touchedNodes.length = 0;
    overList = [];
    for (const id of dirtyList) {
      const from = edgeFrom[id];
      const to = edgeTo[id];
      const distance = deltaE2000(labs[from], labs[to]);
      dirty[id] = 0;
      // Relax towards the target rather than towards the cap. Driving every
      // edge to exactly the cap leaves the worst step a rounding error above
      // the audit limit, which is the same failure by another name.
      if (distance <= LUT_EDGE_MOVE_LIMIT) continue;
      overList.push(id);
      // Both endpoints close half of the excess, in Lab so the move can be
      // projected straight back into the band afterwards.
      const fromLab = labs[from];
      const toLab = labs[to];
      const blend = Math.min(1, (distance - LUT_EDGE_TARGET) / distance);
      const half = blend / 2;
      const dL = toLab.L - fromLab.L;
      const da = toLab.a - fromLab.a;
      const db = toLab.b - fromLab.b;
      labs[from] = {
        L: fromLab.L + dL * half,
        a: fromLab.a + da * half,
        b: fromLab.b + db * half,
      };
      labs[to] = {
        L: toLab.L - dL * half,
        a: toLab.a - da * half,
        b: toLab.b - db * half,
      };
      project(from);
      project(to);
      if (touched[from] === 0) {
        touched[from] = 1;
        touchedNodes.push(from);
      }
      if (touched[to] === 0) {
        touched[to] = 1;
        touchedNodes.push(to);
      }
    }

    // Store the moved nodes once per pass and re-derive their Lab from the
    // stored codes: the audit reads the cube, not the sweep's own estimate.
    // Projecting again after the store is what keeps rounding to 8-bit codes
    // from pushing a node a hair outside the band.
    for (const index of touchedNodes) {
      writeNode(index);
      project(index);
      writeNode(index);
      touched[index] = 0;
    }

    const nextDirty: number[] = [];
    for (const index of touchedNodes) {
      for (let slot = 0; slot < nodeEdgeCount[index]; slot++) {
        const id = nodeEdges[index * 6 + slot];
        if (id < 0 || dirty[id] === 1) continue;
        dirty[id] = 1;
        nextDirty.push(id);
      }
    }
    dirtyList = Int32Array.from(nextDirty);
    if (overList.length === 0) break;
  }

  // A lattice step whose two targets differ by tens of degrees of hue, while
  // both carry enough chroma for the audit to measure it, cannot be closed from
  // inside the band: rotating each node to the edge of H4's hue tolerance still
  // leaves the step above the cap. The box is the honest bound, so those edges
  // fall through to the historic full-RGB move, which spends target fidelity on
  // that pair alone to keep the lattice free of banding. This path is rare (a
  // handful of edges) and never reopens a step the box already closed.
  const relaxResidualEdges = (seed: number[]) => {
    if (seed.length === 0) return;
    const adjustments = new Float64Array(nodes * 3);
    const moved = new Uint8Array(nodes);
    const movedNodes: number[] = [];
    const dirtyResidual = new Uint8Array(edgeFrom.length);
    for (const id of seed) dirtyResidual[id] = 1;
    let list = seed;
    for (let pass = 0; pass < LUT_EDGE_RELAXATION_PASSES; pass++) {
      if (list.length === 0) break;
      movedNodes.length = 0;
      for (const id of list) {
        const from = edgeFrom[id];
        const to = edgeTo[id];
        const distance = deltaE2000(labs[from], labs[to]);
        dirtyResidual[id] = 0;
        if (distance <= LUT_EDGE_SETTLE) continue;
        const blend = (distance - LUT_EDGE_TARGET) / distance;
        const fromBase = from * 3;
        const toBase = to * 3;
        const dr = data[toBase] - data[fromBase];
        const dg = data[toBase + 1] - data[fromBase + 1];
        const db = data[toBase + 2] - data[fromBase + 2];
        const neutral = (dr + dg + db) / 3;
        for (let channel = 0; channel < 3; channel++) {
          const delta = channel === 0 ? dr : channel === 1 ? dg : db;
          const change = (neutral + (delta - neutral) * LUT_EDGE_CHROMA_GAIN) * blend;
          adjustments[fromBase + channel] += change;
          adjustments[toBase + channel] -= change;
        }
        if (moved[from] === 0) {
          moved[from] = 1;
          movedNodes.push(from);
        }
        if (moved[to] === 0) {
          moved[to] = 1;
          movedNodes.push(to);
        }
      }
      const next: number[] = [];
      for (const index of movedNodes) {
        // Up to six incident edges can ask for a move on one node; averaging
        // keeps each step bounded by the largest single request instead of
        // overshooting to 0 or 1 and flipping between the extremes.
        const share = 1 / Math.max(1, nodeEdgeCount[index]);
        for (let channel = 0; channel < 3; channel++) {
          const offset = index * 3 + channel;
          data[offset] = clamp01(data[offset] + adjustments[offset] * share);
          adjustments[offset] = 0;
        }
        labs[index] = srgbToLab(data[index * 3], data[index * 3 + 1], data[index * 3 + 2]);
        moved[index] = 0;
        for (let slot = 0; slot < nodeEdgeCount[index]; slot++) {
          const id = nodeEdges[index * 6 + slot];
          if (id < 0 || dirtyResidual[id] === 1) continue;
          dirtyResidual[id] = 1;
          next.push(id);
        }
      }
      list = next;
    }
  };
  const identityLabCache = new Map<number, Lab>();
  const identityLabAt = (index: number) => {
    const cached = identityLabCache.get(index);
    if (cached !== undefined) return cached;
    const b = index % size;
    const g = Math.floor(index / size) % size;
    const r = Math.floor(index / (size * size));
    const step = size - 1;
    const lab = srgbToLab(r / step, g / step, b / step);
    identityLabCache.set(index, lab);
    return lab;
  };
  const edgeLimit = (id: number) =>
    Math.max(
      LUT_EDGE_H6_LIMIT,
      H6_IDENTITY_GAIN * deltaE2000(identityLabAt(edgeFrom[id]), identityLabAt(edgeTo[id])),
    );
  const residual: number[] = [];
  for (const id of overList) {
    const distance = deltaE2000(labs[edgeFrom[id]], labs[edgeTo[id]]);
    if (distance > edgeLimit(id)) residual.push(id);
  }
  relaxResidualEdges(residual);
}

export {measureFilmLut} from './film-measurements.ts';
