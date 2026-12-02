import type { GuideSnapshot } from "./protocol.ts";

export const GUIDE_PHOTOS = {
  source: "原图 A",
  reference: "参考照片 B",
  target: "PARITONE 仿色预览 T",
  actual: "Photoshop 导回结果 C",
  predicted: "方案预计效果（模型）",
  difference: "C 与 T 差异",
} as const;

export const IMPORT_INSTRUCTIONS = "先保存可编辑 PSD，再导出同一张、同尺寸、同方向的 sRGB PNG 或 TIFF。不裁切、不缩放；不要导入 PSD。";

export type GuideCompare = "predicted" | "source" | "actual" | "difference" | "reference";
export type GuidePhoto = keyof typeof GUIDE_PHOTOS;

export function guideComparison(s: GuideSnapshot, desired: GuideCompare, index: number) {
  const { source, reference, target, actual, previews } = s.images;
  const predicted = s.guide?.calibration?.pending ? undefined : previews[Math.min(index, previews.length - 1)];
  const options = {
    predicted: !!predicted,
    source: !!source,
    actual: !!actual,
    difference: !!actual && !!target,
    reference: !!reference && !!(actual || target),
  };
  const mode = options[desired] ? desired : (["predicted", "source", "actual", "reference"] as const).find((item) => options[item]);
  const first = mode === "reference" ? { kind: "reference" as const, src: reference } : { kind: "target" as const, src: target };
  const second = mode === "reference" ? (actual ? { kind: "actual" as const, src: actual } : { kind: "target" as const, src: target }) :
    mode === "actual" || mode === "difference" ? { kind: "actual" as const, src: actual } :
    mode === "source" ? { kind: "source" as const, src: source } : { kind: "predicted" as const, src: predicted };
  return { options, mode, first, second, overlay: mode === "difference" ? target : undefined };
}
