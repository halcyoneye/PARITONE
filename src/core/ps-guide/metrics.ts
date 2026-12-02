import { deltaE2000, srgbToLab } from "../color/color-space.ts";
import type { GuideError } from "./types.ts";
import type { Rgb } from "./models.ts";
export const percentile = (a: number[], q: number) =>
  a[Math.min(a.length - 1, Math.floor((a.length - 1) * q))] ?? 0;
export function measureGuideError(
  actual: Rgb[],
  target: Rgb[],
  weights?: number[],
): GuideError {
  if (!actual.length || actual.length !== target.length)
    throw new Error("缺少可比较的同源颜色样本");
  const errors: number[] = [],
    groups: Record<string, number[]> = {};
  let sum = 0,
    total = 0;
  actual.forEach((a, i) => {
    if (
      ![...a, ...target[i]].every((v) => Number.isFinite(v) && v >= 0 && v <= 1)
    )
      throw new Error("颜色样本超出 sRGB 范围");
    const w = weights?.[i] ?? 1;
    if (!Number.isFinite(w) || w < 0 || w > 1)
      throw new Error("无效的透明度权重");
    if (!w) return;
    const lab = srgbToLab(...target[i]),
      error = deltaE2000(srgbToLab(...a), lab);
    errors.push(error);
    sum += error * w;
    total += w;
    const tone =
      lab.L < 25 ? "shadows" : lab.L > 75 ? "highlights" : "midtones";
    (groups[tone] ??= []).push(error);
    const c = Math.hypot(lab.a, lab.b);
    const name =
      c < 6
        ? "neutrals"
        : ["reds", "yellows", "greens", "cyans", "blues", "magentas"][
            Math.round(
              (((Math.atan2(lab.b, lab.a) * 180) / Math.PI + 360) % 360) / 60,
            ) % 6
          ];
    (groups[name] ??= []).push(error);
  });
  if (!errors.length) throw new Error("照片没有可见像素");
  errors.sort((a, b) => a - b);
  return {
    mean: sum / total,
    p95: percentile(errors, 0.95),
    max: errors.at(-1)!,
    count: errors.length,
    groups: Object.fromEntries(
      Object.entries(groups).map(([k, v]) => [
        k,
        {
          mean: v.reduce((a, b) => a + b, 0) / v.length,
          p95: percentile(
            v.sort((a, b) => a - b),
            0.95,
          ),
          count: v.length,
        },
      ]),
    ),
  };
}
