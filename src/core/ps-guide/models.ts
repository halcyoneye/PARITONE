import { clamp, clamp01 } from "../color/color-space.ts";
import {
  isGuideAdjustment,
  type CurvePoint,
  type GuideAdjustment,
  type ColorRange,
} from "./types.ts";

export type Rgb = [number, number, number];
export const RANGE_HUES: Record<ColorRange, number> = {
  reds: 0,
  yellows: 60,
  greens: 120,
  cyans: 180,
  blues: 240,
  magentas: 300,
};
export const IDENTITY_POINTS: CurvePoint[] = [
  { input: 0, output: 0 },
  { input: 255, output: 255 },
];

/** Natural cubic spline. Host parity is independently gated by calibration evidence. */
export function compileCurve(points: CurvePoint[]): (value: number) => number {
  const n = points.length,
    second = new Float64Array(n),
    u = new Float64Array(n);
  for (let i = 1; i < n - 1; i++) {
    const a = points[i].input - points[i - 1].input,
      b = points[i + 1].input - points[i].input;
    const sig = a / (a + b),
      p = sig * second[i - 1] + 2;
    second[i] = (sig - 1) / p;
    u[i] =
      ((6 *
        ((points[i + 1].output - points[i].output) / b -
          (points[i].output - points[i - 1].output) / a)) /
        (a + b) -
        sig * u[i - 1]) /
      p;
  }
  for (let i = n - 2; i >= 0; i--) second[i] = second[i] * second[i + 1] + u[i];
  const table = new Float32Array(4097);
  for (let k = 0; k <= 4096; k++) {
    const x = (k * 255) / 4096;
    let i = 0;
    while (i < n - 2 && x > points[i + 1].input) i++;
    const h = points[i + 1].input - points[i].input;
    const a = (points[i + 1].input - x) / h,
      b = (x - points[i].input) / h;
    table[k] = clamp01(
      (a * points[i].output +
        b * points[i + 1].output +
        (((a ** 3 - a) * second[i] + (b ** 3 - b) * second[i + 1]) * h * h) /
          6) /
        255,
    );
  }
  return (v) => {
    const x = clamp01(v) * 4096,
      i = Math.min(4095, Math.floor(x));
    return table[i] + (table[i + 1] - table[i]) * (x - i);
  };
}

function rgbToHsl([r, g, b]: Rgb): Rgb {
  const max = Math.max(r, g, b),
    min = Math.min(r, g, b),
    d = max - min,
    l = (max + min) / 2;
  if (!d) return [0, 0, l];
  let h =
    max === r
      ? (g - b) / d + (g < b ? 6 : 0)
      : max === g
        ? (b - r) / d + 2
        : (r - g) / d + 4;
  return [h * 60, d / (1 - Math.abs(2 * l - 1)), l];
}
function hslToRgb(h: number, s: number, l: number): Rgb {
  h = (((h % 360) + 360) % 360) / 60;
  const c = (1 - Math.abs(2 * l - 1)) * s,
    x = c * (1 - Math.abs((h % 2) - 1)),
    m = l - c / 2;
  const v: Rgb =
    h < 1
      ? [c, x, 0]
      : h < 2
        ? [x, c, 0]
        : h < 3
          ? [0, c, x]
          : h < 4
            ? [0, x, c]
            : h < 5
              ? [x, 0, c]
              : [c, 0, x];
  return v.map((x) => clamp01(x + m)) as Rgb;
}
export function hueWeight(hue: number, center: number): number {
  const d = Math.abs(((hue - center + 540) % 360) - 180);
  return d <= 15 ? 1 : d >= 45 ? 0 : (45 - d) / 30;
}

export function compileAdjustment(
  adjustment: GuideAdjustment,
): (rgb: Rgb) => Rgb {
  if (!isGuideAdjustment(adjustment))
    throw new Error("无效的图层调整参数");
  if (adjustment.tool === "tone-curve") {
    const curve = compileCurve(adjustment.points);
    return (rgb) => rgb.map(curve) as Rgb;
  }
  if (adjustment.tool === "rgb-curves") {
    const curves = ["red", "green", "blue"].map((k) =>
      compileCurve(adjustment.channels[k as "red"]),
    );
    return (rgb) => rgb.map((v, i) => curves[i](v)) as Rgb;
  }
  if (adjustment.tool === "hue-saturation") {
    return (rgb) => {
      const [h] = rgbToHsl(rgb);
      let dh = 0,
        ds = 0,
        dl = 0,
        localPositive = 0,
        localNegative = 0;
      for (const [range, values] of Object.entries(adjustment.ranges)) {
        const weight =
          range === "master"
            ? 1
            : hueWeight(h, RANGE_HUES[range as ColorRange]);
        dh += values.hue * weight;
        ds += (values.saturation * weight) / 100;
        if (range === "master") dl += values.lightness / 100;
        else if (values.lightness > 0)
          localPositive += (values.lightness * weight) / 100;
        else localNegative += (values.lightness * weight) / 100;
      }
      const min = Math.min(...rgb),
        max = Math.max(...rgb);
      // Host calibration establishes that lightness precedes saturation. Applying it
      // afterwards loses saturated highlights when master and colour ranges combine.
      const lit = rgb.map((v) => {
        v += localPositive * (max - v) + localNegative * (v - min);
        return clamp01(dl < 0 ? v * (1 + dl) : v + (1 - v) * dl);
      }) as Rgb;
      const [,s,l]=rgbToHsl(lit);
      const saturation=ds<0?s*(1+ds):s===0?0:Math.min(1,s/Math.max(.000001,1-ds));
      return hslToRgb(h+dh,clamp01(saturation),l);
    };
  }
  return (rgb) => {
    const max = Math.max(...rgb),
      min = Math.min(...rgb),
      median = rgb[0] + rgb[1] + rgb[2] - max - min;
    const factors: Record<string, number> = {
      reds: rgb[0] === max ? max - median : 0,
      yellows: rgb[2] === min ? median - min : 0,
      greens: rgb[1] === max ? max - median : 0,
      cyans: rgb[0] === min ? median - min : 0,
      blues: rgb[2] === max ? max - median : 0,
      magentas: rgb[1] === min ? median - min : 0,
      whites: Math.max(0, (min - 0.5) * 2),
      neutrals: 1 - (Math.abs(max - 0.5) + Math.abs(min - 0.5)),
      blacks: Math.max(0, (0.5 - max) * 2),
    };
    const delta = [0, 0, 0];
    for (const [range, v] of Object.entries(adjustment.ranges)) {
      const f = factors[range];
      for (let c = 0; c < 3; c++) {
        const component = [v.cyan, v.magenta, v.yellow][c] / 100,
          k = v.black / 100;
        const change = ((-1 - component) * k - component) * (1 - rgb[c]);
        delta[c] += clamp(change, -rgb[c], 1 - rgb[c]) * f;
      }
    }
    return rgb.map((v, c) => clamp01(v + delta[c])) as Rgb;
  };
}

export const compileStack = (adjustments: GuideAdjustment[]) => {
  const models = adjustments.map(compileAdjustment);
  return (rgb: Rgb): Rgb => models.reduce((v, f) => f(v), rgb);
};
