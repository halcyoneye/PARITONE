import type { MatchDetails } from "../core/color/match";

/** Uses the existing diagnostic measurements; no new quality score or engine threshold. */
export function diagnosticSummary(d: Partial<MatchDetails>) {
  const families = d.families?.filter(f => Number.isFinite(f.confidence)) ?? [];
  const weak = families.filter(f => f.confidence < 0.5);
  const number = (value: number | undefined, digits = 1) => value !== undefined && Number.isFinite(value) ? value.toFixed(digits) : "未记录";
  const names: Record<string,string> = {reds:"红",yellows:"黄",greens:"绿",cyans:"青",blues:"蓝",magentas:"洋红"};
  return [
    { title: "结论", text: `${d.sampleCount === undefined ? "输出样本数未记录" : `已分析 ${d.sampleCount.toLocaleString()} 个输出样本`}；${families.length ? `${weak.length} 个色族的迁移证据较弱` : "缺少色族证据，无法判断"}。诊断差异不代表视觉相似度评分。` },
    { title: "明暗", text: `原图与参考的中间明度 L* 为 ${number(d.sourceLightness?.[2])} / ${number(d.referenceLightness?.[2])}。${d.referenceRegion ? d.toneUsesWholeReference ? "明暗参考整张照片。" : "明暗随所选区域拟合；若选区只包含亮区，可改用整张参考拟合明暗。" : d.referenceRegion === null ? "当前使用整张参考。" : "参考区域信息未记录。"}` },
    { title: "色族", text: !families.length ? "缺少色族诊断字段；重新生成后再检查。" : weak.length ? `关注：${weak.map(f=>names[f.name] ?? f.name).join("、")}。参考有效成员不足时可扩大选区，或选择包含相似场景元素的参考。` : "已记录色族的证据未落入较弱区间；请继续结合照片检查，不能据此保证视觉匹配。" },
    { title: "色域", text: `映射变化超过既有诊断 ΔE00 0.1 的样本占 ${d.gamutChangedShare === undefined ? "未记录" : number(d.gamutChangedShare * 100) + "%"}，模型与烘焙 LUT 平均差异 ΔE00 ${number(d.meanBakeDeltaE, 2)}。请结合预计效果检查高饱和区域。` },
  ];
}
