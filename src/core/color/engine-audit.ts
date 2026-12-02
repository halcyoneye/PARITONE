// Photo-agnostic audit of the colour-matching transform.
//
// The engine must never be judged on a single happy example. The same
// invariants are evaluated on every synthetic scene, random pair and real
// photograph, and they are measured on the baked LUT — the artifact users
// actually export — rather than on the parameters that produced it.
import {
  chroma,
  clamp,
  deltaE2000,
  hueAngle,
  labToSrgb,
  srgbToLab,
  type Lab,
} from "./color-space.ts";
import { applyLut, type Lut3D } from "./match.ts";
import { hueDifference, type RgbImage } from "./statistics.ts";
import { transferClosure } from "./transfer-metrics.ts";

export const FAMILY_CENTERS = [
  { name: "reds", center: 0 },
  { name: "yellows", center: 60 },
  { name: "greens", center: 120 },
  { name: "cyans", center: 180 },
  { name: "blues", center: 240 },
  { name: "magentas", center: 300 },
] as const;

export interface AuditPixel {
  r: number;
  g: number;
  b: number;
  lab: Lab;
  C: number;
  h: number;
}

export interface FamilyAggregate {
  name: string;
  center: number;
  count: number;
  share: number;
  meanHue: number;
  meanC: number;
}

export const smoothstep = (edge0: number, edge1: number, x: number) => {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Nearest 60-degree family; 30-degree boundaries belong to the lower centre. */
export const familyIndexOf = (h: number) =>
  Math.floor(((((h % 360) + 360) % 360) + 30 - 1e-9) / 60) % 6;

export function samplePixels(image: RgbImage, budget = 120_000): AuditPixel[] {
  const { width, height, data } = image;
  const divisor = image.maxValue ?? 255;
  const total = width * height;
  const step =
    total <= budget ? 1 : Math.max(1, Math.ceil(Math.sqrt(total / budget)));
  const pixels: AuditPixel[] = [];
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const index = (y * width + x) * 3;
      if (image.alpha && image.alpha[y * width + x] <= 0.5) continue;
      const r = data[index] / divisor;
      const g = data[index + 1] / divisor;
      const b = data[index + 2] / divisor;
      const lab = srgbToLab(r, g, b);
      pixels.push({ r, g, b, lab, C: chroma(lab), h: hueAngle(lab) });
    }
  }
  return pixels;
}

const circularMeanHue = (items: { h: number; weight: number }[]) => {
  let x = 0;
  let y = 0;
  let total = 0;
  for (const item of items) {
    const radians = (item.h * Math.PI) / 180;
    x += Math.cos(radians) * item.weight;
    y += Math.sin(radians) * item.weight;
    total += item.weight;
  }
  if (total === 0) return null;
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
};

export function aggregateFamilies(
  pixels: AuditPixel[],
  neutralChroma = 6,
): FamilyAggregate[] {
  return FAMILY_CENTERS.map(({ name, center }) => {
    const members = pixels.filter(
      (pixel) =>
        pixel.C > neutralChroma && familyIndexOf(pixel.h) === familyIndexOf(center),
    );
    const hue = circularMeanHue(
      members.map((pixel) => ({ h: pixel.h, weight: pixel.C })),
    );
    const meanC =
      members.length === 0
        ? 0
        : members.reduce((sum, pixel) => sum + pixel.C, 0) / members.length;
    return {
      name,
      center,
      count: members.length,
      share: pixels.length === 0 ? 0 : members.length / pixels.length,
      meanHue: hue ?? center,
      meanC,
    };
  });
}

export interface LutHueRotation {
  count: number;
  /** Inputs whose chroma the LUT collapsed below 3, where hue is undefined. */
  neutralized: number;
  meanAbs: number;
  meanSigned: number;
  maxAbs: number;
  worst: {
    inHue: number;
    outHue: number;
    shift: number;
    C: number;
  } | null;
}

/** Rotation actually baked into the LUT, sampled on an in-gamut sRGB grid. */
export function measureLutHueRotation(
  lut: Lut3D,
  steps = 17,
): LutHueRotation {
  let count = 0;
  let neutralized = 0;
  let sumAbs = 0;
  let sumSigned = 0;
  let maxAbs = 0;
  let worst: LutHueRotation["worst"] = null;
  for (let ri = 0; ri < steps; ri++) {
    for (let gi = 0; gi < steps; gi++) {
      for (let bi = 0; bi < steps; bi++) {
        const r = ri / (steps - 1);
        const g = gi / (steps - 1);
        const b = bi / (steps - 1);
        const lab = srgbToLab(r, g, b);
        const C = chroma(lab);
        if (C < 5 || C > 70) continue;
        const out = applyLut(lut, r, g, b);
        const outLab = srgbToLab(out.r, out.g, out.b);
        // Hue is undefined once chroma collapses: at C ~ 0 the a/b vector is
        // noise and the angle can read anything. Those nodes are judged by the
        // chroma ratio rows (H3/H4/Q3) instead of a meaningless rotation.
        if (chroma(outLab) < 3) {
          neutralized++;
          continue;
        }
        const shift = hueDifference(hueAngle(lab), hueAngle(outLab));
        count++;
        sumAbs += Math.abs(shift);
        sumSigned += shift;
        if (Math.abs(shift) > maxAbs) {
          maxAbs = Math.abs(shift);
          worst = {
            inHue: hueAngle(lab),
            outHue: hueAngle(outLab),
            shift,
            C,
          };
        }
      }
    }
  }
  return {
    count,
    neutralized,
    meanAbs: count === 0 ? 0 : sumAbs / count,
    meanSigned: count === 0 ? 0 : sumSigned / count,
    maxAbs,
    worst,
  };
}

const median = (values: number[]) => {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((first, second) => first - second);
  const middle = sorted.length >> 1;
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
};

/**
 * H6 revision, approved 2026-11-09: an edge's limit is relative to the same
 * edge in the identity LUT, because the 33^3 identity mapping itself has 28
 * edges between 8.56 and 9.20 dE — an absolute 8 dE cap would demand a
 * smoothness the identity transform cannot reach, and "fixing" it would force
 * the model to desaturate near-neutral tones. limit(e) = max(floor,
 * gain * identityEdge(e)) keeps the floor for ordinary edges and only gives the
 * edges identity already exceeds a proportional allowance.
 */
export const H6_IDENTITY_GAIN = 1.05;

const identityLabsCache = new Map<number, Lab[]>();
const identityLabs = (size: number) => {
  const cached = identityLabsCache.get(size);
  if (cached) return cached;
  const labs = new Array<Lab>(size ** 3);
  for (let r = 0; r < size; r++) {
    for (let g = 0; g < size; g++) {
      for (let b = 0; b < size; b++) {
        labs[(r * size + g) * size + b] = srgbToLab(
          r / (size - 1),
          g / (size - 1),
          b / (size - 1),
        );
      }
    }
  }
  identityLabsCache.set(size, labs);
  return labs;
};

const edgeIndicesCache = new Map<number, Array<[number, number]>>();
const edgeIndices = (size: number) => {
  const cached = edgeIndicesCache.get(size);
  if (cached) return cached;
  const edges: Array<[number, number]> = [];
  for (let r = 0; r < size; r++) {
    for (let g = 0; g < size; g++) {
      for (let b = 0; b < size; b++) {
        const index = (r * size + g) * size + b;
        if (r + 1 < size) edges.push([index, index + size ** 2]);
        if (g + 1 < size) edges.push([index, index + size]);
        if (b + 1 < size) edges.push([index, index + 1]);
      }
    }
  }
  edgeIndicesCache.set(size, edges);
  return edges;
};

/**
 * The H6 smoothness measurement: every LUT edge against its own identity
 * baseline. The enumeration order matches the historic max-edge walk, so old
 * and new reports describe the same 104544 edges for a 33^3 table.
 */
const lutEdgeProfile = (lut: Lut3D, floor: number, gain: number) => {
  const { size, data } = lut;
  const labs = new Array<Lab>(size ** 3);
  for (let index = 0; index < labs.length; index++) {
    labs[index] = srgbToLab(
      data[index * 3],
      data[index * 3 + 1],
      data[index * 3 + 2],
    );
  }
  const identity = identityLabs(size);
  const edges = edgeIndices(size);
  let maxEdge = 0;
  let identityMax = 0;
  let maxExcess = -Infinity;
  let tightestMargin = Infinity;
  let over = 0;
  let worst: { from: number; to: number; outputEdge: number; limit: number } | null =
    null;
  for (const [from, to] of edges) {
    const outputEdge = deltaE2000(labs[from], labs[to]);
    const identityEdge = deltaE2000(identity[from], identity[to]);
    const limit = Math.max(floor, gain * identityEdge);
    const excess = outputEdge - limit;
    if (outputEdge > maxEdge) maxEdge = outputEdge;
    if (identityEdge > identityMax) identityMax = identityEdge;
    if (excess > maxExcess) {
      maxExcess = excess;
      worst = { from, to, outputEdge, limit };
    }
    if (limit - outputEdge < tightestMargin) tightestMargin = limit - outputEdge;
    if (excess > 0.01) over++;
  }
  return {
    maxEdge,
    identityMax,
    maxExcess: edges.length === 0 ? 0 : Math.max(0, maxExcess),
    tightestMargin: edges.length === 0 ? 0 : tightestMargin,
    over,
    edgeCount: edges.length,
    worst,
  };
};

/** A model target with the polar chrome the invariants read. */
export interface AuditTarget extends Lab {
  h: number;
  C: number;
}

export interface AuditOptions {
  /**
   * The intent the fit was asked for. The rows that bound how far a colour may
   * travel (H1, H3, Q1, Q2, Q3) depend on it: under "palette" a colour is meant
   * to cross into another family, so those rows ask instead that it lands on
   * colours the reference owns and is not washed out. Everything else is the
   * same for both. Defaults to "natural", the original contract.
   */
  intent?: "natural" | "palette";
  /**
   * Palette intent only: the same fit baked at full strength (tone and colour
   * 100%, neutral protection 0). A partial strength stops part of the way from
   * a colour to its destination by design, so "did it land on a reference
   * colour" (Q1, Q2, Q3) is asked of the full-strength table; the table under
   * audit only has to be no further from the reference than that. Without it
   * the audited table is judged as if it were the full-strength one.
   */
  fullStrengthLut?: Lut3D;
  maxHueShift?: number;
  neutralChroma?: number;
  familyShareFloor?: number;
  refPresenceShare?: number;
  refPresenceCount?: number;
  edgeDeltaLimit?: number;
  pixelBudget?: number;
  /**
   * The model's own target colour for a source Lab value — pass the function
   * the engine uses, not a pre-computed row. The audit derives chroma and hue
   * here because a caller that hands over a bare Lab leaves target.C and
   * target.h undefined, and every comparison against them turns into NaN: H4
   * and H5 silently report NA and a green test proves nothing. The audit owns
   * the polar conversion so no call site can get that wrong again.
   */
  target?: (lab: Lab) => Lab | null;
  fitMs?: number;
  baselineMs?: number;
  selfMatchDeltaE?: number;
  canonical?: boolean;
}

/** PASS/FAIL are measured verdicts; NA is "not applicable"; UNVERIFIED is "not measured". */
export type InvariantStatus = "PASS" | "FAIL" | "NA" | "UNVERIFIED";

export interface InvariantRow {
  id: string;
  label: string;
  status: InvariantStatus;
  value: number | null;
  threshold: string;
  detail: string;
  /**
   * Every number the row measured, by name. The formatted detail string stays
   * for human reports; tests and regressions read this instead of scraping it,
   * because a test that parses a sentence breaks the day the sentence changes.
   */
  metrics?: Record<string, number>;
}

export interface FamilyRow {
  name: string;
  center: number;
  srcShare: number;
  refShare: number;
  refCount: number;
  confidence: number;
  srcHue: number;
  refHue: number;
  outHue: number | null;
  medianAbsShift: number | null;
  medianChromaRatio: number | null;
}

export interface SkinRow {
  srcShare: number;
  srcCount: number;
  refCount: number;
  srcHue: number | null;
  refHue: number | null;
  medianAbsShift: number;
  medianChromaRatio: number;
  threshold: number;
}

export interface AuditResult {
  invariants: InvariantRow[];
  families: FamilyRow[];
  skin: SkinRow | null;
  meta: {
    sampleCount: number;
    referenceSampleCount: number;
    maxEdgeDelta: number;
    sourceClipped: number;
    outputClipped: number;
    rotation: LutHueRotation;
  };
}

/** Evaluate the locked invariant set H1-H10 plus quality gates Q1-Q3. */
export function evaluateInvariants(
  source: RgbImage,
  reference: RgbImage,
  lut: Lut3D,
  options: AuditOptions = {},
): AuditResult {
  const palette = options.intent === "palette";
  const maxHueShift = options.maxHueShift ?? 48;
  const neutral = options.neutralChroma ?? 6;
  const shareFloor = options.familyShareFloor ?? 0.03;
  const presenceShare = options.refPresenceShare ?? 0.015;
  const presenceCount = options.refPresenceCount ?? 150;
  const edgeLimit = options.edgeDeltaLimit ?? 8;

  // Normalised here rather than per invariant: one place derives the polar
  // chrome, rejects a target that is not a colour, and so H4/H5 either measure
  // the model or fail loudly.
  const targetOf = options.target
    ? (lab: Lab): AuditTarget | null => {
        const mapped = options.target!(lab);
        if (!mapped) return null;
        const C = chroma(mapped);
        const h = hueAngle(mapped);
        if (!Number.isFinite(C) || !Number.isFinite(h) || !Number.isFinite(mapped.L))
          throw new Error(
            "audit target returned a non-finite colour for L=" + lab.L.toFixed(2),
          );
        return { L: mapped.L, a: mapped.a, b: mapped.b, C, h };
      }
    : undefined;

  const src = samplePixels(source, options.pixelBudget);
  const refPixels = samplePixels(reference, options.pixelBudget);
  const srcAgg = aggregateFamilies(src, neutral);
  const refAgg = aggregateFamilies(refPixels, neutral);

  // Transform once; every family invariant reads this same array.
  const out = src.map((pixel) => {
    const rgb = applyLut(lut, pixel.r, pixel.g, pixel.b);
    const lab = srgbToLab(rgb.r, rgb.g, rgb.b);
    return { h: hueAngle(lab), C: chroma(lab), L: lab.L, a: lab.a, b: lab.b };
  });

  // Where the fit is heading: the hue each source pixel gets at full strength.
  const heading = options.fullStrengthLut
    ? src.map((pixel) => {
        const rgb = applyLut(options.fullStrengthLut!, pixel.r, pixel.g, pixel.b);
        const lab = srgbToLab(rgb.r, rgb.g, rgb.b);
        return { h: hueAngle(lab), C: chroma(lab) };
      })
    : out;

  const buckets: number[][] = FAMILY_CENTERS.map(() => []);
  for (let index = 0; index < src.length; index++) {
    if (src[index].C > neutral) buckets[familyIndexOf(src[index].h)].push(index);
  }

  const rows: FamilyRow[] = FAMILY_CENTERS.map(({ name }, index) => {
    const members = buckets[index];
    const outHue = circularMeanHue(
      members.map((member) => ({ h: out[member].h, weight: out[member].C })),
    );
    const shifts = members.map((member) =>
      Math.abs(hueDifference(src[member].h, out[member].h)),
    );
    const ratios = members.map((member) =>
      src[member].C === 0 ? 1 : out[member].C / src[member].C,
    );
    const refFamily = refAgg[index];
    const confidence =
      smoothstep(0.01, 0.05, srcAgg[index].share) *
      smoothstep(0.015, 0.06, refFamily.share) *
      smoothstep(150, 1500, refFamily.count);
    return {
      name,
      center: FAMILY_CENTERS[index].center,
      srcShare: srcAgg[index].share,
      refShare: refFamily.share,
      refCount: refFamily.count,
      confidence,
      srcHue: srcAgg[index].meanHue,
      refHue: refFamily.meanHue,
      outHue,
      medianAbsShift: members.length ? median(shifts) : null,
      medianChromaRatio: members.length ? median(ratios) : null,
    };
  });

  const invariants: InvariantRow[] = [];
  const push = (
    id: string,
    label: string,
    status: InvariantStatus,
    value: number | null,
    threshold: string,
    detail: string,
    metrics?: Record<string, number>,
  ) => invariants.push({ id, label, status, value, threshold, detail, metrics });

  // Hues the reference owns, for the palette rows: its chromatic pixels in
  // 10-degree bins, every bin holding at least 1% of the reference plus the bin
  // on either side. A family mean would not do: a reference whose greens run
  // from 60 to 140 degrees owns all of that range, not just its average.
  const ownedHue = new Uint8Array(36);
  {
    const counts = new Float64Array(36);
    for (const pixel of refPixels)
      if (pixel.C > neutral) counts[Math.floor((((pixel.h % 360) + 360) % 360) / 10) % 36]++;
    for (let bin = 0; bin < 36; bin++)
      if (counts[bin] / Math.max(1, refPixels.length) >= 0.01) {
        ownedHue[bin] = 1;
        ownedHue[(bin + 1) % 36] = 1;
        ownedHue[(bin + 35) % 36] = 1;
      }
  }
  const referenceOwns = (h: number) =>
    ownedHue[Math.floor((((h % 360) + 360) % 360) / 10) % 36] === 1;

  // H1 — hard cap on the rotation actually baked into the LUT.
  const rotation = measureLutHueRotation(lut);
  if (!palette) {
    push(
      "H1",
      "LUT hue cap",
      rotation.maxAbs <= maxHueShift + 2 ? "PASS" : "FAIL",
      rotation.maxAbs,
      "<= " + (maxHueShift + 2),
      "max |dh| over " +
        rotation.count +
        " in-gamut grid nodes (chromatic outputs only); " +
        rotation.neutralized +
        " collapsed below C 3",
    );
  } else {
    // Palette: rotation is the point, so the cap is on invented colour. Every
    // chromatic source pixel has to land near a colour the reference contains.
    const paletteStep = Math.max(1, Math.floor(refPixels.length / 1500));
    const paletteLabs: Lab[] = [];
    for (let index = 0; index < refPixels.length; index += paletteStep)
      paletteLabs.push(refPixels[index].lab);
    const nearest = (c: Lab) => {
      let best = Infinity;
      for (const p of paletteLabs) {
        const d = 0.25 * (c.L - p.L) ** 2 + (c.a - p.a) ** 2 + (c.b - p.b) ** 2;
        if (d < best) best = d;
      }
      return Math.sqrt(best);
    };
    const chromatic: number[] = [];
    for (let index = 0; index < src.length; index++)
      if (src[index].C > neutral) chromatic.push(index);
    const sampleStep = Math.max(1, Math.floor(chromatic.length / 3000));
    const before: number[] = [];
    const after: number[] = [];
    for (let k = 0; k < chromatic.length; k += sampleStep) {
      const index = chromatic[k];
      before.push(nearest(src[index].lab));
      after.push(nearest({ L: out[index].L, a: out[index].a, b: out[index].b }));
    }
    const p95 = (values: number[]) => {
      if (values.length === 0) return 0;
      const sorted = [...values].sort((first, second) => first - second);
      return sorted[Math.floor(0.95 * (sorted.length - 1))];
    };
    const limit = Math.max(p95(before) * 1.05, 12);
    const value = p95(after);
    push(
      "H1",
      "palette membership",
      before.length === 0 ? "NA" : value <= limit ? "PASS" : "FAIL",
      before.length === 0 ? null : value,
      "palette: off-palette p95 <= max(1.05 x source, 12) = " + limit.toFixed(1),
      before.length === 0
        ? "no chromatic source pixels"
        : "source p95 " +
          p95(before).toFixed(1) +
          " over " +
          before.length +
          " chromatic pixels; LUT max |dh| " +
          rotation.maxAbs.toFixed(1),
      { sourceP95: p95(before), outputP95: value, lutMaxRotation: rotation.maxAbs },
    );
  }

  // H2 — two source families must not collapse into one.
  let separationChecked = 0;
  let separationWorst = Number.POSITIVE_INFINITY;
  const separationDetail: string[] = [];
  for (let i = 0; i < rows.length; i++) {
    for (let j = i + 1; j < rows.length; j++) {
      const outHueI = rows[i].outHue;
      const outHueJ = rows[j].outHue;
      if (
        rows[i].srcShare < shareFloor ||
        rows[j].srcShare < shareFloor ||
        rows[i].confidence < 0.4 ||
        rows[j].confidence < 0.4 ||
        outHueI === null ||
        outHueJ === null
      )
        continue;
      const sourceSeparation = Math.abs(
        hueDifference(rows[i].srcHue, rows[j].srcHue),
      );
      const referenceSeparation = Math.abs(
        hueDifference(rows[i].refHue, rows[j].refHue),
      );
      const outputSeparation = Math.abs(hueDifference(outHueI, outHueJ));
      const required = Math.max(
        8,
        0.6 * Math.min(sourceSeparation, referenceSeparation),
      );
      separationChecked++;
      separationWorst = Math.min(separationWorst, outputSeparation - required);
      if (outputSeparation < required)
        separationDetail.push(
          rows[i].name +
            "/" +
            rows[j].name +
            " " +
            outputSeparation.toFixed(1) +
            " < " +
            required.toFixed(1),
        );
    }
  }
  push(
    "H2",
    "family separation preserved",
    separationChecked === 0
      ? "NA"
      : separationWorst >= 0
        ? "PASS"
        : "FAIL",
    separationChecked === 0 ? null : separationWorst,
    ">= 0 margin",
    separationChecked === 0
      ? "no two source families had a matching reference family"
      : separationChecked +
          " pairs; " +
          (separationDetail.join("; ") || "all preserved"),
  );

  // H3 — a family the reference does not contain must stay where it is.
  const absentRows = rows.filter(
    (row) =>
      row.srcShare >= shareFloor &&
      (row.refShare < presenceShare || row.refCount < presenceCount) &&
      row.medianAbsShift !== null,
  );
  const absentShifts = absentRows.map((row) => row.medianAbsShift!);
  const absentRatios = absentRows.map((row) => row.medianChromaRatio!);
  const absentWorstShift = absentShifts.length ? Math.max(...absentShifts) : 0;
  const absentRatioBad = absentRatios.some(
    (ratio) => ratio < 0.85 || ratio > 1.15,
  );
  // Median output chroma of a source family's pixels.
  const familyOutChroma = (name: string) => {
    const members = buckets[FAMILY_CENTERS.findIndex((f) => f.name === name)];
    return members.length ? median(members.map((member) => out[member].C)) : 0;
  };
  const familySourceChroma = (name: string) => {
    const members = buckets[FAMILY_CENTERS.findIndex((f) => f.name === name)];
    return members.length ? median(members.map((member) => src[member].C)) : 0;
  };
  if (!palette) {
    push(
      "H3",
      "absent family preserved",
      absentRows.length === 0
        ? "NA"
        : !absentRatioBad && absentWorstShift <= 8
          ? "PASS"
          : "FAIL",
      absentRows.length === 0 ? null : absentWorstShift,
      "median |dh| <= 8, C ratio 0.85-1.15",
      absentRows.length === 0
        ? "reference contains every source family above the floor"
        : absentRows.map((row) => row.name).join(", "),
    );
  } else {
    // Palette: a family the reference lacks has to go somewhere else, but it
    // must not be washed out on the way.
    const greyed = absentRows.filter(
      (row) =>
        row.medianChromaRatio! < 0.5 ||
        (familySourceChroma(row.name) >= 12 && familyOutChroma(row.name) < 6),
    );
    push(
      "H3",
      "absent family not greyed",
      absentRows.length === 0 ? "NA" : greyed.length === 0 ? "PASS" : "FAIL",
      absentRows.length === 0
        ? null
        : Math.min(...absentRows.map((row) => row.medianChromaRatio!)),
      "palette: median C ratio >= 0.5, and C >= 6 where the source had C >= 12",
      absentRows.length === 0
        ? "reference contains every source family above the floor"
        : greyed.length
          ? "greyed: " + greyed.map((row) => row.name).join(", ")
          : absentRows.map((row) => row.name).join(", "),
    );
  }

  // H5 — neutral pixels keep their neutral axis unless the model says otherwise.
  let neutralChecked = 0;
  let neutralWorst = 0;
  if (targetOf) {
    const steps = 17;
    for (let ri = 0; ri < steps; ri++) {
      for (let gi = 0; gi < steps; gi++) {
        for (let bi = 0; bi < steps; bi++) {
          const r = ri / (steps - 1);
          const g = gi / (steps - 1);
          const b = bi / (steps - 1);
          const lab = srgbToLab(r, g, b);
          if (chroma(lab) >= 3) continue;
          const target = targetOf(lab);
          if (!target) continue;
          const rgb = applyLut(lut, r, g, b);
          const outLab = srgbToLab(rgb.r, rgb.g, rgb.b);
          neutralChecked++;
          neutralWorst = Math.max(
            neutralWorst,
            Math.abs(chroma(outLab) - target.C),
          );
        }
      }
    }
  }
  // A missing or unusable target is an unmeasured invariant, not "not
  // applicable": the gate has to stay red until it can actually see a target.
  const targetUnavailable = !targetOf;
  const neutralUnmeasured = targetUnavailable || neutralChecked === 0;
  push(
    "H5",
    "neutral integrity",
    neutralUnmeasured ? "UNVERIFIED" : neutralWorst <= 3 ? "PASS" : "FAIL",
    neutralUnmeasured ? null : neutralWorst,
    "|Cout - Ctarget| <= 3",
    targetUnavailable
      ? "target model not exposed by the engine"
      : neutralChecked === 0
        ? "no usable target returned for any neutral grid node"
        : neutralChecked + " neutral grid nodes",
    { checked: neutralChecked, chromaWorst: neutralWorst },
  );

  // H4 — the baked LUT must implement the model target, not merely claim it.
  // Targets outside the display cube are not a baking defect: the LUT cannot
  // reproduce chroma no display can show, and comparing against them measures
  // the gamut, not the export. Only displayable targets are judged.
  let targetChecked = 0;
  let targetHueWorst = 0;
  let targetChromaWorst = 0;
  let targetOutOfGamut = 0;
  let targetHueChecked = 0;
  if (targetOf) {
    const steps = 17;
    for (let ri = 0; ri < steps; ri++) {
      for (let gi = 0; gi < steps; gi++) {
        for (let bi = 0; bi < steps; bi++) {
          const r = ri / (steps - 1);
          const g = gi / (steps - 1);
          const b = bi / (steps - 1);
          const lab = srgbToLab(r, g, b);
          const target = targetOf(lab);
          if (!target || target.C < 3) continue;
          const targetRgb = labToSrgb(target);
          // A target sitting on a cube face has its chroma dictated by the
          // display, not by the model: smoothing can only pull it inward. Judge
          // the interior only.
          const displayable =
            targetRgb.r > 0.004 &&
            targetRgb.r < 0.996 &&
            targetRgb.g > 0.004 &&
            targetRgb.g < 0.996 &&
            targetRgb.b > 0.004 &&
            targetRgb.b < 0.996;
          if (!displayable) {
            targetOutOfGamut++;
            continue;
          }
          const rgb = applyLut(lut, r, g, b);
          const clipped =
            rgb.r <= 0.001 ||
            rgb.g <= 0.001 ||
            rgb.b <= 0.001 ||
            rgb.r >= 0.999 ||
            rgb.g >= 0.999 ||
            rgb.b >= 0.999;
          if (clipped) continue;
          const outLab = srgbToLab(rgb.r, rgb.g, rgb.b);
          targetChecked++;
          // Hue only means something once there is chroma to carry it: a 1 dE
          // move on a C 6 colour swings the angle by 10 degrees without any
          // visible difference. Chroma fidelity still applies from C 3.
          if (target.C >= 10) {
            targetHueChecked++;
            targetHueWorst = Math.max(
              targetHueWorst,
              Math.abs(hueDifference(target.h, hueAngle(outLab))),
            );
          }
          targetChromaWorst = Math.max(
            targetChromaWorst,
            Math.abs(chroma(outLab) / target.C - 1),
          );
        }
      }
    }
  }
  // "All targets sit outside the display cube" is genuinely not applicable;
  // "no target at all" is unverified and must not read as a pass or as a
  // property the pair simply does not have.
  const h4Unmeasured =
    targetUnavailable || (targetChecked === 0 && targetOutOfGamut === 0);
  const h4NotApplicable = targetChecked === 0 && targetOutOfGamut > 0;
  push(
    "H4",
    "target fidelity",
    h4Unmeasured
      ? "UNVERIFIED"
      : h4NotApplicable
        ? "NA"
        : targetHueWorst <= 6 && targetChromaWorst <= 0.12
          ? "PASS"
          : "FAIL",
    targetChecked === 0 ? null : targetHueWorst,
    "|dh| <= 6, |C ratio - 1| <= 0.12",
    targetUnavailable
      ? "target model not exposed by the engine"
      : targetChecked === 0 && targetOutOfGamut === 0
        ? "no usable target returned for any grid node"
        : targetChecked === 0
          ? "all " + targetOutOfGamut + " targets sit outside the display cube"
          : targetChecked +
            " interior targets (chroma), " +
            targetHueChecked +
            " of them C >= 10 (hue); chroma worst " +
            targetChromaWorst.toFixed(3) +
            "; " +
            targetOutOfGamut +
            " cube-limited targets skipped",
    {
      checked: targetChecked,
      hueChecked: targetHueChecked,
      hueWorst: targetHueWorst,
      chromaWorst: targetChromaWorst,
      outOfGamut: targetOutOfGamut,
    },
  );

  // H6 — tone stays monotone, clipped highlights do not grow, lattice is smooth.
  let greyDrop = 0;
  let previousL = -1;
  for (let step = 0; step <= 32; step++) {
    const value = step / 32;
    const rgb = applyLut(lut, value, value, value);
    const lab = srgbToLab(rgb.r, rgb.g, rgb.b);
    if (previousL >= 0 && lab.L < previousL)
      greyDrop = Math.max(greyDrop, previousL - lab.L);
    previousL = lab.L;
  }
  const isClipped = (pixel: { L: number }) => pixel.L <= 1 || pixel.L >= 99;
  const sourceClipped =
    src.filter((pixel) => isClipped(pixel.lab)).length /
    Math.max(1, src.length);
  const outputClipped =
    out.filter((pixel) => isClipped(pixel)).length / Math.max(1, out.length);
  const clippingDelta = Math.abs(outputClipped - sourceClipped);
  const edge = lutEdgeProfile(lut, edgeLimit, H6_IDENTITY_GAIN);
  // Tolerance: an edge deliberately clamped to exactly its limit lands on the
  // limit and must not fail on float noise in the deltaE round trip.
  push(
    "H6",
    "tone / clipping / smoothness",
    greyDrop <= 0.5 &&
      clippingDelta <= 0.02 &&
      edge.maxExcess <= 0.01
      ? "PASS"
      : "FAIL",
    Math.max(edge.maxEdge, greyDrop, clippingDelta * 100),
    "grey drop <= 0.5, clip delta <= 2pp, edge dE <= max(8, 1.05 x identity edge)",
    "greyDrop " +
      greyDrop.toFixed(2) +
      ", clip " +
      sourceClipped.toFixed(3) +
      "->" +
      outputClipped.toFixed(3) +
      ", edge dE " +
      edge.maxEdge.toFixed(2) +
      " (over-limit edges " +
      edge.over +
      "/" +
      edge.edgeCount +
      ", tightest margin " +
      edge.tightestMargin.toFixed(2) +
      ", identity max " +
      edge.identityMax.toFixed(2) +
      ")",
    {
      greyDrop,
      clippingDelta,
      edgeCount: edge.edgeCount,
      maxEdge: edge.maxEdge,
      identityMax: edge.identityMax,
      overLimitEdges: edge.over,
      maxExcess: edge.maxExcess,
      tightestMargin: edge.tightestMargin,
      limitGain: H6_IDENTITY_GAIN,
      edgeFloor: edgeLimit,
    },
  );

  // H7 — numeric safety of the exported table.
  let numericBad = 0;
  for (let index = 0; index < lut.data.length; index++) {
    const value = lut.data[index];
    if (!Number.isFinite(value) || value < 0 || value > 1) numericBad++;
  }
  push(
    "H7",
    "numeric safety",
    numericBad === 0 ? "PASS" : "FAIL",
    numericBad,
    "0 bad entries",
    "finite and within [0,1]",
  );

  // H8 — matching a photo to itself is visually a no-op.
  push(
    "H8",
    "self-match identity",
    options.selfMatchDeltaE === undefined
      ? "NA"
      : options.selfMatchDeltaE < 1.5
        ? "PASS"
        : "FAIL",
    options.selfMatchDeltaE ?? null,
    "< 1.5 mean dE00",
    options.selfMatchDeltaE === undefined
      ? "not measured"
      : "measured on source",
  );

  // H9 — fitting cost stays inside the agreed budget.
  const budget =
    options.baselineMs === undefined ? null : options.baselineMs * 1.5;
  push(
    "H9",
    "fit performance",
    options.fitMs === undefined || budget === null
      ? "NA"
      : options.fitMs <= budget
        ? "PASS"
        : "FAIL",
    options.fitMs ?? null,
    budget === null ? "<= 1.5x baseline" : "<=" + budget.toFixed(0) + " ms",
    budget === null ? "baseline not provided" : "measured fit time",
  );

  // H10 — skin is a colour-space band, never a semantic detector.
  const inSkinBand = (pixel: AuditPixel) =>
    pixel.C >= 6 &&
    pixel.C <= 40 &&
    pixel.lab.L >= 25 &&
    pixel.lab.L <= 85 &&
    pixel.h >= 18 &&
    pixel.h <= 42;
  const skinIndices: number[] = [];
  for (let index = 0; index < src.length; index++)
    if (inSkinBand(src[index])) skinIndices.push(index);
  const srcSkinShare = skinIndices.length / Math.max(1, src.length);
  let skinRow: SkinRow | null = null;
  if (srcSkinShare >= 0.02) {
    const srcSkinHue = circularMeanHue(
      skinIndices.map((index) => ({ h: src[index].h, weight: src[index].C })),
    );
    const refSkin = refPixels.filter(inSkinBand);
    const refSkinHue = circularMeanHue(
      refSkin.map((pixel) => ({ h: pixel.h, weight: pixel.C })),
    );
    const shifts = skinIndices.map((index) =>
      Math.abs(hueDifference(src[index].h, out[index].h)),
    );
    const ratios = skinIndices.map((index) =>
      src[index].C === 0 ? 1 : out[index].C / src[index].C,
    );
    const medianShift = median(shifts);
    const medianRatio = median(ratios);
    const refDelta =
      refSkinHue === null || srcSkinHue === null
        ? 180
        : Math.abs(hueDifference(srcSkinHue, refSkinHue));
    const threshold = refSkin.length < 150 ? 10 : Math.max(14, refDelta + 6);
    const chromaOk = refSkin.length < 150 ? medianRatio >= 0.85 : true;
    skinRow = {
      srcShare: srcSkinShare,
      srcCount: skinIndices.length,
      refCount: refSkin.length,
      srcHue: srcSkinHue,
      refHue: refSkinHue,
      medianAbsShift: medianShift,
      medianChromaRatio: medianRatio,
      threshold,
    };
    // Under the palette intent a reference without skin gives no reason to
    // keep the band: the user asked for the reference's colours, and holding a
    // warm range is what the warm-protection control is for.
    const skinNotApplicable = palette && refSkin.length < 150;
    push(
      "H10",
      "skin band preserved",
      skinNotApplicable
        ? "NA"
        : medianShift <= threshold && chromaOk
          ? "PASS"
          : "FAIL",
      skinNotApplicable ? null : medianShift,
      "<=" +
        threshold.toFixed(1) +
        (refSkin.length < 150 ? " and C >= 0.85" : ""),
      "src " +
        skinIndices.length +
        " px, ref " +
        refSkin.length +
        " px" +
        (skinNotApplicable
          ? "; palette intent, reference has no skin band to match"
          : ""),
    );
  } else {
    push(
      "H10",
      "skin band preserved",
      "NA",
      null,
      "median |dh| <= 10",
      "source skin share " + (srcSkinShare * 100).toFixed(2) + "% < 2%",
    );
  }

  // Q1 — a family's median rotation must be justified by the reference itself.
  const q1Rows = rows.filter(
    (row) =>
      row.srcShare >= shareFloor &&
      row.refShare >= presenceShare &&
      row.refCount >= presenceCount &&
      row.medianAbsShift !== null,
  );
  const q1Bad = q1Rows.filter((row) => {
    const threshold = Math.max(
      20,
      Math.abs(hueDifference(row.srcHue, row.refHue)) + 10,
    );
    return row.medianAbsShift! > threshold;
  });
  if (!palette) {
    push(
      "Q1",
      "family rotation justified",
      q1Rows.length === 0 ? "NA" : q1Bad.length === 0 ? "PASS" : "FAIL",
      q1Rows.length === 0
        ? null
        : Math.max(...q1Rows.map((row) => row.medianAbsShift!)),
      "median |dh| <= max(20, |ref dh| + 10)",
      q1Bad.length === 0
        ? q1Rows.length + " families checked"
        : q1Bad.map((row) => row.name).join(", "),
    );
  } else {
    // Palette: a family may change family, but its destination has to be a
    // colour the reference owns, or it has to stay where it was.
    const headingHue = (index: number) =>
      circularMeanHue(
        buckets[index].map((member) => ({
          h: heading[member].h,
          weight: heading[member].C,
        })),
      );
    const moved = rows
      .map((row, index) => ({ row, to: headingHue(index) }))
      .filter(({ row, to }) => row.srcShare >= shareFloor && to !== null);
    // A family sent to the reference's neutrals has no hue left to judge; whether
    // losing its colour is acceptable is H3's question, not this row's.
    const headingChroma = (index: number) =>
      buckets[index].length === 0
        ? 0
        : median(buckets[index].map((member) => heading[member].C));
    const judged = moved.filter(({ row }) => {
      const index = FAMILY_CENTERS.findIndex(({ name }) => name === row.name);
      return headingChroma(index) > neutral;
    });
    const stray = judged
      .filter(
        ({ row, to }) =>
          !referenceOwns(to!) &&
          Math.abs(hueDifference(row.srcHue, to!)) > 20,
      )
      .map(({ row }) => row);
    push(
      "Q1",
      "family destination justified",
      judged.length === 0 ? "NA" : stray.length === 0 ? "PASS" : "FAIL",
      judged.length === 0 ? null : stray.length,
      "palette: full-strength hue among the reference's hues, or within 20 of its own",
      stray.length === 0
        ? moved.length + " families checked"
        : stray.map((row) => row.name).join(", "),
    );
  }

  // Q2 — a family is destroyed when its pixels leave both its own hue and the
  // hue of the matching reference family.
  const q2Rows = rows.filter(
    (row) =>
      row.srcShare >= shareFloor && (palette || row.refShare >= presenceShare),
  );
  const destroyed: string[] = [];
  for (const row of q2Rows) {
    const index = FAMILY_CENTERS.findIndex(({ name }) => name === row.name);
    const members = buckets[index];
    if (members.length === 0) continue;
    let destroyedCount = 0;
    for (const member of members) {
      const fromSource = Math.abs(hueDifference(src[member].h, out[member].h));
      if (palette) {
        // Destroyed = heading nowhere: far from its own hue at full strength,
        // still coloured, and on a hue the reference does not own.
        if (
          Math.abs(hueDifference(src[member].h, heading[member].h)) > 45 &&
          heading[member].C > neutral &&
          !referenceOwns(heading[member].h)
        )
          destroyedCount++;
        continue;
      }
      const fromReference = Math.abs(hueDifference(row.refHue, out[member].h));
      if (fromSource > 45 && fromReference > 45) destroyedCount++;
    }
    if (destroyedCount / members.length > 0.2) destroyed.push(row.name);
  }
  push(
    "Q2",
    "family destruction",
    q2Rows.length === 0 ? "NA" : destroyed.length === 0 ? "PASS" : "FAIL",
    destroyed.length,
    "0 destroyed families",
    destroyed.length
      ? destroyed.join(", ")
      : q2Rows.length + " families checked",
  );

  // Q3 — the canonical regression pair that started this work.
  if (options.canonical) {
    const green = buckets[2];
    if (green.length === 0) {
      push(
        "Q3",
        "canonical pair",
        "NA",
        null,
        "green >= 70%",
        "no green pixels",
      );
    } else {
      const stayed = green.filter(
        (member) =>
          familyIndexOf(out[member].h) === 2 && out[member].C > neutral,
      ).length;
      const share = stayed / green.length;
      const shifts = green.map((member) =>
        Math.abs(hueDifference(src[member].h, out[member].h)),
      );
      const ratios = green.map((member) =>
        src[member].C === 0 ? 1 : out[member].C / src[member].C,
      );
      const medianShift = median(shifts);
      const medianRatio = median(ratios);
      const greenOut = circularMeanHue(
        green.map((member) => ({
          h: heading[member].h,
          weight: heading[member].C,
        })),
      );
      push(
        "Q3",
        "canonical pair",
        (
          palette
            ? medianRatio >= 0.5 &&
              greenOut !== null &&
              referenceOwns(greenOut)
            : share >= 0.7 && medianShift <= 20 && medianRatio >= 0.7
        )
          ? "PASS"
          : "FAIL",
        palette ? medianRatio : share,
        palette
          ? "palette: foliage C >= 50%, full-strength hue among the reference's hues"
          : "green >= 70%, |dh| <= 20, C >= 70%",
        "green share " +
          (share * 100).toFixed(1) +
          "%, median dh " +
          medianShift.toFixed(1) +
          ", C " +
          (medianRatio * 100).toFixed(0) +
          "%",
      );
    }
  } else {
    push(
      "Q3",
      "canonical pair",
      "NA",
      null,
      "green >= 70%",
      "not the canonical pair",
    );
  }

  return {
    invariants,
    families: rows,
    skin: skinRow,
    meta: {
      sampleCount: src.length,
      referenceSampleCount: refPixels.length,
      maxEdgeDelta: edge.maxEdge,
      sourceClipped,
      outputClipped,
      rotation,
    },
  };
}

export interface TransferAuditOptions {
  /** Below this source-to-reference colour gap the pair has nothing to transfer. */
  minColourGap?: number;
  /** Share of the colour gap the fit has to remove. */
  minColourClosure?: number;
  pixelBudget?: number;
}

/**
 * T1 — the fit must move the source toward the reference.
 *
 * H1-H10 and Q1-Q3 only bound what a fit may do, so an engine that does nothing
 * passes all of them. T1 is the other half of the contract: where the two
 * photographs differ in colour, the baked LUT has to close a stated share of
 * that difference. It is kept out of evaluateInvariants because its threshold
 * depends on the intent the fit was asked for, which the audit cannot see.
 */
export function evaluateTransfer(
  source: RgbImage,
  reference: RgbImage,
  lut: Lut3D,
  options: TransferAuditOptions = {},
): InvariantRow {
  const minGap = options.minColourGap ?? 4;
  const minClosure = options.minColourClosure ?? 0.15;
  const src = samplePixels(source, options.pixelBudget);
  const ref = samplePixels(reference, options.pixelBudget);
  const out = src.map((pixel) => {
    const rgb = applyLut(lut, pixel.r, pixel.g, pixel.b);
    return srgbToLab(rgb.r, rgb.g, rgb.b);
  });
  const closure = transferClosure(
    src.map((pixel) => pixel.lab),
    out,
    ref.map((pixel) => pixel.lab),
  );
  const threshold = ">= " + (minClosure * 100).toFixed(0) + "% of the colour gap";
  const metrics = {
    colourGap: closure.colourGap,
    toneGap: closure.toneGap,
    colourClosure: closure.colourClosure,
    toneClosure: closure.toneClosure,
  };
  if (closure.colourGap < minGap)
    return {
      id: "T1",
      label: "transfer effectiveness",
      status: "NA",
      value: null,
      threshold,
      detail:
        "colour gap " + closure.colourGap.toFixed(2) + " < " + minGap + ": nothing to transfer",
      metrics,
    };
  return {
    id: "T1",
    label: "transfer effectiveness",
    status: closure.colourClosure >= minClosure ? "PASS" : "FAIL",
    value: closure.colourClosure,
    threshold,
    detail:
      "closed " +
      (closure.colourClosure * 100).toFixed(1) +
      "% of a colour gap of " +
      closure.colourGap.toFixed(2) +
      "; tone " +
      (closure.toneClosure * 100).toFixed(1) +
      "% of " +
      closure.toneGap.toFixed(2),
    metrics,
  };
}
