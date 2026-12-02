import { fromCube, applyLut } from "../color/match.ts";
import { srgbToLab, type Lab } from "../color/color-space.ts";
import type { RgbImage } from "../color/statistics.ts";
import {
  compileAdjustment,
  compileStack,
  IDENTITY_POINTS,
  type Rgb,
} from "./models.ts";
import { measureGuideError } from "./metrics.ts";
import { DEFAULT_FIT_TUNING, isClose, type FitTuning } from "./acceptance.ts";
import {
  GUIDE_VERSION,
  MODEL_VERSION,
  TOOLS,
  type GuideAdjustment,
  type GuideLayer,
  type GuideRecipe,
  type GuideError,
} from "./types.ts";

export interface GenerateGuideInput {
  source: RgbImage;
  cube: string;
  projectToken: string;
  bitDepth: 8 | 16;
  inputKey: string;
  targetKey: string;
  baseline?: RgbImage;
  prefix?: GuideLayer[];
  excluded?: string[];
  round?: number;
  maxMs?: number;
  tuning?: Partial<FitTuning>;
}
export const adjustmentKey = (a: GuideAdjustment) => JSON.stringify(a);
export async function digest(value: string | ArrayBuffer): Promise<string> {
  const bytes =
    typeof value === "string" ? new TextEncoder().encode(value) : value;
  return Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    (n) => n.toString(16).padStart(2, "0"),
  ).join("");
}
export async function guideInputKeys(
  source: RgbImage,
  cube: string,
  bitDepth: 8 | 16,
) {
  const floats = new Float32Array(
    source.data.length + (source.alpha?.length ?? 0),
  );
  const divisor = source.maxValue ?? 255;
  for (let i = 0; i < source.data.length; i++)
    floats[i] = source.data[i] / divisor;
  if (source.alpha) floats.set(source.alpha, source.data.length);
  const sourceHash = await digest(floats.buffer);
  const targetKey = await digest(cube);
  return {
    targetKey,
    inputKey: await digest(
      `${source.width}x${source.height}|${sourceHash}|${targetKey}|srgb|${bitDepth}|${GUIDE_VERSION}|${MODEL_VERSION}|sample-1`,
    ),
  };
}
const channels = ["red", "green", "blue"] as const;
const hueRanges = [
  "master",
  "reds",
  "yellows",
  "greens",
  "cyans",
  "blues",
  "magentas",
] as const;
const selectiveRanges = [
  "reds",
  "yellows",
  "greens",
  "cyans",
  "blues",
  "magentas",
  "whites",
  "neutrals",
  "blacks",
] as const;
type Coordinate = {
  get: () => number;
  set: (v: number) => void;
  min: () => number;
  max: () => number;
};
function coordinates(a: GuideAdjustment): Coordinate[] {
  const list: Coordinate[] = [];
  const values = (
    o: Record<string, number>,
    keys: string[],
    min: number,
    max: number,
  ) =>
    keys.forEach((k) =>
      list.push({
        get: () => o[k],
        set: (v) => {
          o[k] = v;
        },
        min: () => min,
        max: () => max,
      }),
    );
  const points = (p: { input: number; output: number }[]) =>
    p.forEach((v, i) =>
      list.push({
        get: () => v.output,
        set: (n) => {
          v.output = n;
        },
        min: () => (i ? p[i - 1].output : 0),
        max: () => (i < p.length - 1 ? p[i + 1].output : 255),
      }),
    );
  if (a.tool === "tone-curve") points(a.points);
  else if (a.tool === "rgb-curves")
    channels.forEach((c) => points(a.channels[c]));
  else if (a.tool === "hue-saturation")
    Object.values(a.ranges).forEach((v) => {
      values(v, ["hue"], -180, 180);
      values(v, ["saturation", "lightness"], -100, 100);
    });
  else
    Object.values(a.ranges).forEach((v) =>
      values(v, ["cyan", "magenta", "yellow", "black"], -100, 100),
    );
  return list;
}
function initial(tool: (typeof TOOLS)[number]): GuideAdjustment {
  const points = () =>
    [0, 64, 128, 192, 255].map((v) => ({ input: v, output: v }));
  if (tool === "tone-curve") return { tool, points: points() };
  if (tool === "rgb-curves")
    return {
      tool,
      channels: { red: points(), green: points(), blue: points() },
    };
  if (tool === "hue-saturation")
    return {
      tool,
      colorize: false,
      ranges: Object.fromEntries(
        hueRanges.map((k) => [k, { hue: 0, saturation: 0, lightness: 0 }]),
      ),
    };
  return {
    tool,
    method: "relative",
    ranges: Object.fromEntries(
      selectiveRanges.map((k) => [
        k,
        { cyan: 0, magenta: 0, yellow: 0, black: 0 },
      ]),
    ),
  };
}
function clean(a: GuideAdjustment): GuideAdjustment {
  a = structuredClone(a);
  const points = (p: { input: number; output: number }[]) =>
    p.every((v) => v.input === v.output) ? structuredClone(IDENTITY_POINTS) : p;
  if (a.tool === "tone-curve") a.points = points(a.points);
  else if (a.tool === "rgb-curves")
    channels.forEach((c) => {
      a.channels[c] = points(a.channels[c]);
    });
  else {
    const original = structuredClone(a.ranges);
    for (const [k, v] of Object.entries(a.ranges))
      if (Object.values(v).every((x) => x === 0))
        delete a.ranges[k as keyof typeof a.ranges];
    // A zero candidate still needs a legal identity model until it is pruned.
    if (!Object.keys(a.ranges).length) {
      const key = Object.keys(original)[0];
      (a.ranges as Record<string, unknown>)[key] = Object.values(original)[0];
    }
  }
  return a;
}
const labDistance = (a: Lab, b: Lab) =>
  (a.L - b.L) ** 2 + (a.a - b.a) ** 2 + (a.b - b.b) ** 2;
export function generateGuide(
  input: GenerateGuideInput,
  onProgress: (stage: string, candidates: number) => void = () => {},
): GuideRecipe {
  const start = performance.now(),
    deadline = start + Math.min(60000, Math.max(1, input.maxMs ?? 60000));
  const tuning = { ...DEFAULT_FIT_TUNING, ...input.tuning };
  const { source } = input;
  if (
    source.data.length !== source.width * source.height * 3 ||
    source.width < 1 ||
    source.height < 1 ||
    (source.alpha && source.alpha.length !== source.width * source.height)
  )
    throw new Error("源图像素不完整");
  if (
    input.baseline &&
    (input.baseline.width !== source.width ||
      input.baseline.height !== source.height ||
      input.baseline.data.length !== source.data.length)
  )
    throw new Error("校准图像与源图分析尺寸不一致");
  const lut = fromCube(input.cube),
    samples: Rgb[] = [],
    target: Rgb[] = [],
    weights: number[] = [];
  if (!lut) throw new Error("无法读取当前 LUT，请重新生成效果");
  const baselineImage = input.baseline ?? source,
    divisor = source.maxValue ?? 255,
    baseDivisor = baselineImage.maxValue ?? 255;
  const count = source.width * source.height,
    stride = Math.max(1, Math.floor(count / 7000));
  // Spatial sampling plus per-colour reservoirs preserves less common colours.
  const indices = new Set<number>();
  for (let p = 0; p < count; p += stride) indices.add(p);
  const seen = new Uint16Array(54);
  const colorStride = Math.max(
    1,
    Math.floor(count / tuning.colorStrideDivisor),
  );
  for (let p = 0; p < count; p += colorStride) {
    const r = source.data[p * 3] / divisor,
      g = source.data[p * 3 + 1] / divisor,
      b = source.data[p * 3 + 2] / divisor;
    const max = Math.max(r, g, b),
      min = Math.min(r, g, b),
      d = max - min;
    const hue =
      d === 0
        ? 6
        : Math.floor(
            (((max === r
              ? (g - b) / d
              : max === g
                ? 2 + (b - r) / d
                : 4 + (r - g) / d) *
              60 +
              360) %
              360) /
              60,
          );
    const bucket = hue * 6 + Math.min(5, Math.floor((r + g + b) * 2));
    if (seen[bucket]++ < tuning.bucketCap) indices.add(p);
  }
  for (const p of indices) {
    const weight = source.alpha?.[p] ?? 1;
    if (weight <= 0) continue;
    const rgb = [
      source.data[p * 3] / divisor,
      source.data[p * 3 + 1] / divisor,
      source.data[p * 3 + 2] / divisor,
    ] as Rgb;
    const base = [
      baselineImage.data[p * 3] / baseDivisor,
      baselineImage.data[p * 3 + 1] / baseDivisor,
      baselineImage.data[p * 3 + 2] / baseDivisor,
    ] as Rgb;
    if (
      ![...rgb, ...base, weight].every(Number.isFinite) ||
      weight > 1 ||
      [...rgb, ...base].some((v) => v < 0 || v > 1)
    )
      throw new Error("源图包含无效颜色值");
    const t = applyLut(lut, ...rgb);
    samples.push(base);
    target.push([t.r, t.g, t.b]);
    weights.push(weight);
  }
  if (samples.length < 8) throw new Error("可见颜色样本不足，无法生成分层方案");
  const prefix = structuredClone(input.prefix ?? []);
  if (prefix.length > tuning.maxLayers)
    throw new Error("已执行前缀超过本轮计算边界");
  const applyPrefix = compileStack(prefix.map((l) => l.adjustment));
  const base = samples.map(applyPrefix);
  const baseline = measureGuideError(samples, target, weights);
  const train: number[] = [],
    validation: number[] = [];
  const pool: number[] = [];
  for (let i = 0; i < samples.length; i++) {
    if (i % 5 === 0) validation.push(i);
    else pool.push(i);
  }
  const trainLimit = Math.min(tuning.trainLimit, pool.length);
  for (let i = 0; i < trainLimit; i++)
    train.push(pool[Math.floor((i * pool.length) / trainLimit)]);
  const labs = target.map((t) => srgbToLab(...t));
  let candidates = 0;
  const evaluate = (pixels: Rgb[]) => {
    let value = 0,
      total = 0;
    for (const i of train) {
      value += labDistance(srgbToLab(...pixels[i]), labs[i]) * weights[i];
      total += weights[i];
    }
    return value / Math.max(0.00001, total);
  };
  const optimize = (
    adjustment: GuideAdjustment,
    pixels: Rgb[],
    tail: GuideAdjustment[] = [],
  ) => {
    const a = structuredClone(adjustment),
      after = compileStack(tail);
    const score = () => {
      const f = compileAdjustment(a);
      let sum = 0,
        weight = 0;
      for (const i of train) {
        sum +=
          labDistance(srgbToLab(...after(f(pixels[i]))), labs[i]) * weights[i];
        weight += weights[i];
      }
      candidates++;
      return sum / Math.max(0.00001, weight);
    };
    let best = score();
    for (const increment of tuning.coordinateIncrements) {
      for (const c of coordinates(a)) {
        if (performance.now() >= deadline)
          return { adjustment: clean(a), score: best };
        const old = c.get();
        let chosen = old;
        for (const sign of [-1, 1]) {
          const n = Math.max(
            c.min(),
            Math.min(c.max(), old + increment * sign),
          );
          if (n === old) continue;
          c.set(n);
          const value = score();
          if (value < best - 0.00001) {
            best = value;
            chosen = n;
          }
          c.set(old);
        }
        c.set(chosen);
      }
    }
    return { adjustment: clean(a), score: best };
  };
  const adjustments: GuideAdjustment[] = [];
  let pixels = base,
    previousError = measureGuideError(pixels, target, weights),
    reason: GuideRecipe["stopReason"] = "converged";
  const close = (e: GuideError) => isClose(e, baseline);
  const identity = !prefix.length && baseline.mean <= 0.3 && baseline.p95 <= 1;
  if (!identity)
    for (let round = 0; round < 3; round++) {
      let improved = false;
      for (const tool of TOOLS) {
        if (performance.now() >= deadline) {
          reason = "time-limit";
          break;
        }
        if (prefix.length + adjustments.length >= tuning.maxLayers) {
          reason = "layer-limit";
          break;
        }
        onProgress(
          `评估${{ "tone-curve": "影调曲线", "rgb-curves": "通道曲线", "hue-saturation": "颜色范围", "selective-color": "可选颜色" }[tool]}`,
          candidates,
        );
        const candidate = optimize(initial(tool), pixels);
        if (
          (input.excluded ?? []).includes(
            adjustmentKey(candidate.adjustment),
          ) ||
          candidate.score >= evaluate(pixels) - 0.01
        )
          continue;
        const next = pixels.map(compileAdjustment(candidate.adjustment)),
          error = measureGuideError(next, target, weights);
        const held = measureGuideError(
          validation.map((i) => next[i]),
          validation.map((i) => target[i]),
          validation.map((i) => weights[i]),
        );
        const previousHeld = measureGuideError(
          validation.map((i) => pixels[i]),
          validation.map((i) => target[i]),
          validation.map((i) => weights[i]),
        );
        if (
          error.mean < previousError.mean - tuning.acceptMean &&
          held.mean < previousHeld.mean - tuning.acceptHeldMean &&
          held.p95 <= previousHeld.p95 + tuning.acceptHeldP95
        ) {
          adjustments.push(candidate.adjustment);
          pixels = next;
          previousError = error;
          improved = true;
        }
        if (previousError.mean <= 0.6 && previousError.p95 <= 1.5) {
          reason = "quality";
          break;
        }
      }
      if (
        reason === "time-limit" ||
        reason === "layer-limit" ||
        reason === "quality" ||
        !improved
      )
        break;
    }
  const usefulSuffix = (sequence: GuideAdjustment[]) => {
    let running = base;
    let previous = measureGuideError(running, target, weights).mean;
    for (const a of sequence) {
      running = running.map(compileAdjustment(a));
      const next = measureGuideError(running, target, weights).mean;
      if (previous - next <= 0.01) return false;
      previous = next;
    }
    return true;
  };
  // Joint refinement touches only the unexecuted suffix. Applied prefix is immutable.
  for (let j = 0; j < adjustments.length && performance.now() < deadline; j++) {
    onProgress("联合优化与参数核对", candidates);
    const before = base.map(compileStack(adjustments.slice(0, j)));
    const c = optimize(adjustments[j], before, adjustments.slice(j + 1));
    if ((input.excluded ?? []).includes(adjustmentKey(c.adjustment))) continue;
    const next = [...adjustments];
    next[j] = c.adjustment;
    const rendered = base.map(compileStack(next));
    const held = measureGuideError(
      validation.map((i) => rendered[i]),
      validation.map((i) => target[i]),
      validation.map((i) => weights[i]),
    );
    const oldHeld = measureGuideError(
      validation.map((i) => pixels[i]),
      validation.map((i) => target[i]),
      validation.map((i) => weights[i]),
    );
    if (
      measureGuideError(rendered, target, weights).mean <=
        measureGuideError(pixels, target, weights).mean &&
      held.mean <= oldHeld.mean + 0.005 &&
      held.p95 <= oldHeld.p95 + 0.1 &&
      usefulSuffix(next)
    ) {
      adjustments[j] = c.adjustment;
      pixels = rendered;
    }
  }
  // Remove layers that no longer make a visible contribution after joint refinement.
  for (let j = adjustments.length - 1; j >= 0; j--) {
    const less = adjustments.filter((_, i) => i !== j),
      rendered = base.map(compileStack(less));
    const e = measureGuideError(rendered, target, weights),
      current = measureGuideError(pixels, target, weights);
    if (
      e.mean - current.mean < 0.025 &&
      e.p95 - current.p95 < 0.1 &&
      usefulSuffix(less)
    ) {
      adjustments.splice(j, 1);
      pixels = rendered;
    }
  }
  // Simplify integer controls only after checking the complete cumulative result.
  for (let j = 0; j < adjustments.length && performance.now() < deadline; j++) {
    const a = adjustments[j],
      variants: GuideAdjustment[] = [];
    const removePoints = (channel?: "red" | "green" | "blue") => {
      const points =
        a.tool === "tone-curve"
          ? a.points
          : a.tool === "rgb-curves"
            ? a.channels[channel!]
            : [];
      for (let k = 1; k < points.length - 1; k++) {
        const v = structuredClone(a);
        if (v.tool === "tone-curve") v.points.splice(k, 1);
        else if (v.tool === "rgb-curves") v.channels[channel!].splice(k, 1);
        variants.push(v);
      }
    };
    if (a.tool === "tone-curve") removePoints();
    else if (a.tool === "rgb-curves") channels.forEach(removePoints);
    else if (Object.keys(a.ranges).length > 1)
      for (const key of Object.keys(a.ranges)) {
        const v = structuredClone(a);
        if (v.tool === "hue-saturation" || v.tool === "selective-color")
          delete (v.ranges as Record<string, unknown>)[key];
        variants.push(v);
      }
    for (const candidate of variants) {
      if (performance.now() >= deadline) break;
      if ((input.excluded ?? []).includes(adjustmentKey(candidate))) continue;
      const next = [...adjustments];
      next[j] = candidate;
      const rendered = base.map(compileStack(next)),
        e = measureGuideError(rendered, target, weights),
        old = measureGuideError(pixels, target, weights);
      const held = measureGuideError(
        validation.map((i) => rendered[i]),
        validation.map((i) => target[i]),
        validation.map((i) => weights[i]),
      );
      const oldHeld = measureGuideError(
        validation.map((i) => pixels[i]),
        validation.map((i) => target[i]),
        validation.map((i) => weights[i]),
      );
      if (
        e.mean - old.mean <= 0.015 &&
        e.p95 - old.p95 <= 0.06 &&
        held.mean - oldHeld.mean <= 0.015 &&
        held.p95 - oldHeld.p95 <= 0.06 &&
        usefulSuffix(next)
      ) {
        adjustments[j] = candidate;
        pixels = rendered;
        break;
      }
    }
  }
  const error = measureGuideError(pixels, target, weights);
  const layers = [
    ...prefix,
    ...adjustments.map((a, i): GuideLayer => ({
      id: `${input.inputKey.slice(0, 12)}-${input.round ?? 0}-${prefix.length + i}`,
      name: `${input.round ? `校准 ${input.round} · ` : ""}${String(prefix.length + i + 1).padStart(2, "0")} ${{ "tone-curve": "调整明暗层次", "rgb-curves": "校正通道色偏", "hue-saturation": "调整色相与饱和度", "selective-color": "精修指定颜色" }[a.tool]}`,
      adjustment: a,
      blendMode: "normal",
      opacity: 100,
      mask: "all",
      gain: 0,
    })),
  ];
  // Recompute every layer's actual marginal gain using the final rounded stack.
  let prior = measureGuideError(samples, target, weights),
    running = samples;
  for (const layer of layers) {
    running = running.map(compileAdjustment(layer.adjustment));
    const e = measureGuideError(running, target, weights);
    layer.gain = prior.mean - e.mean;
    prior = e;
  }
  const quality = identity
    ? "identity"
    : close(error)
      ? "close"
      : error.mean < baseline.mean - 0.025
        ? "limited"
        : "unavailable";
  const signature = layers.map((l) => adjustmentKey(l.adjustment)).join("|");
  let hash = 2166136261;
  for (const c of signature) hash = Math.imul(hash ^ c.charCodeAt(0), 16777619);
  return {
    version: GUIDE_VERSION,
    modelVersion: MODEL_VERSION,
    id: `${input.inputKey}-${input.round ?? 0}-${(hash >>> 0).toString(16)}`,
    inputKey: input.inputKey,
    targetKey: input.targetKey,
    projectToken: input.projectToken,
    bitDepth: input.bitDepth,
    colorSpace: "srgb",
    layers,
    baseline,
    error,
    quality,
    stopReason: identity
      ? "quality"
      : reason === "time-limit" || reason === "layer-limit"
        ? reason
        : !adjustments.length && !prefix.length
          ? "no-gain"
          : reason,
    validation: "unverified",
    createdAt: Date.now(),
  };
}
