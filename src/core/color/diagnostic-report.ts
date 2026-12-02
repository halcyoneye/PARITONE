import type { MatchDetails } from "./match.ts";

const labels: Record<string, string> = {
  reds: "红", yellows: "黄", greens: "绿", cyans: "青", blues: "蓝", magentas: "洋红",
};
const limitLabels: Record<string, string> = {
  sourceShare: "原图该色族占比较少",
  referenceShare: "参考该色族占比较少",
  referenceCount: "参考有效成员不足",
  referenceConcentration: "参考色相较分散",
};
const n = (value: number | null, digits = 1) => value === null ? "未采到" : value.toFixed(digits);
const pct = (value: number) => `${(value * 100).toFixed(1)}%`;
const buckets = (items: MatchDetails["families"][number]["source"]["tertiles"]) =>
  items.map((item) => `${n(item.L)}(${item.count})`).join(" / ");

/** Plain text is shared by the accessible UI and the downloadable report. */
export function formatMatchDetails(details: MatchDetails): string {
  const area = details.referenceRegion;
  const region = area
    ? `左 ${pct(area.x)}，上 ${pct(area.y)}，宽 ${pct(area.width)}，高 ${pct(area.height)}`
    : "完整参考图";
  const lines = [
    `参考范围：${region}`,
    `整体风格强度：${pct(details.styleStrength)}；色族计划为强度混合前的规则，模型和 LUT 采样结果包含当前强度。`,
    `明度 L* 分位（2 / 10 / 50 / 90 / 98%）：原图 ${details.sourceLightness.map((v) => n(v)).join(" / ")}；参考 ${details.referenceLightness.map((v) => n(v)).join(" / ")}`,
    `中性色：原图 ${pct(details.sourceNeutralShare)}；参考 ${pct(details.referenceNeutralShare)}。肤色范围有效样本：原图 ${n(details.sourceSkin.count, 0)}；参考 ${n(details.referenceSkin.count, 0)}（仅按颜色范围统计，不识别人脸）。`,
    `输出抽样 ${details.sampleCount} 像素；整体强度混合前，色域映射变化超过 ΔE00 0.1 的比例 ${pct(details.gamutChangedShare)}，平均 ΔE00 ${n(details.meanGamutDeltaE, 2)}；当前强度下，模型与烘焙 LUT 的平均差异 ΔE00 ${n(details.meanBakeDeltaE, 2)}。这些差异不代表视觉相似度评分。`,
    "",
    "色族详情（占比按软归属计算；成员数按主要归属计算；低/中/高明度显示 L* 均值与成员数）：",
  ];
  if (details.analysisSamples) {
    lines.splice(1, 0, `拟合有效抽样：原图 ${details.analysisSamples.source}，参考范围 ${details.analysisSamples.reference}。抽样经过透明度处理和像素预算限制，不等同于原图全部有效像素数。`);
  }
  if (area && details.toneUsesWholeReference) {
    lines.splice(1, 0, `色彩参考所选区域；明暗参考整张照片。整图明度 L* 分位（2 / 10 / 50 / 90 / 98%）：${(details.toneReferenceLightness ?? []).map((v) => n(v)).join(" / ")}。`);
  } else if (area) {
    lines.splice(1, 0, "色彩和明暗均参考所选区域；只选天空等亮区可能影响全图明暗，可改用整张参考拟合明暗。");
  }
  if (details.toneChange) {
    const change = (row: NonNullable<MatchDetails["toneChange"]>["overall"]) =>
      `${row.count} 个，L* 变化中位 ${n(row.median)}，10–90% ${n(row.p10)} 至 ${n(row.p90)}`;
    const detailsHeading = lines.indexOf("色族详情（占比按软归属计算；成员数按主要归属计算；低/中/高明度显示 L* 均值与成员数）：");
    lines.splice(detailsHeading - 1, 0,
      `实际 LUT 明度变化：全部抽样 ${change(details.toneChange.overall)}；肤色范围 ${details.toneChange.skinBand ? change(details.toneChange.skinBand) : "未采到"}。负数表示变暗；肤色范围仅按颜色筛选，不识别人脸。人像亮度不合意时可降低“明暗关系”并重新生成。`,
    );
  }
  for (const row of details.families) {
    const limiting = Object.entries(row.confidenceComponents ?? {})
      .filter(([, value]) => value < 0.8)
      .map(([key]) => limitLabels[key]);
    const state = row.confidence < 0.05 ? "证据不足" : row.confidence < 0.5 ? "弱迁移" : "已参与拟合";
    const mean = (f: typeof row.source) => `占比 ${pct(f.share)}、成员 ${f.sampleCount}、色相 ${n(f.meanHue)}°、色度 ${n(f.meanChroma)}、明度 ${buckets(f.tertiles)}`;
    lines.push(
      `\n${labels[row.name] ?? row.name}｜${state}，置信度 ${pct(row.confidence)}${limiting.length ? `；限制：${limiting.join("、")}` : ""}`,
      `  原图：${mean(row.source)}`,
      `  参考：${mean(row.reference)}；色相集中度 ${pct(row.reference.hueConcentration)}`,
      `  色族计划：色相 ${n(row.intendedHue)}°，色度 ×${n(row.intendedChromaGain, 2)}。`,
      `  实际抽样 ${row.sampleCount}：模型色相 ${n(row.meanModelHue)}° / LUT ${n(row.meanLutHue)}°；模型色度 ×${n(row.meanModelChromaGain, 2)} / LUT ×${n(row.meanLutChromaGain, 2)}。`,
      `  混合前平均色域变化 ΔE00 ${n(row.meanGamutDeltaE, 2)}；当前强度下烘焙差异 ΔE00 ${n(row.meanBakeDeltaE, 2)}。`,
    );
    if (row.lightnessRules) {
      const segments = row.lightnessRules.map((rule, index) =>
        `${["低", "中", "高"][index] ?? index + 1} L* ${n(rule.L)}：原图/参考 ${rule.sourceCount}/${rule.referenceCount}，分段权重 ${pct(rule.evidence)}，色相 ${n(rule.hueShift)}°、色度 ×${n(rule.chromaGain, 2)}`,
      );
      lines.push(`  明度分段计划：${segments.join("；")}。权重为独立分段相对整体色族计划的混合比例；实际输出还受色族混合、保护、色域、烘焙及整体强度影响。`);
    }
  }
  lines.push("\n若参考有效成员不足，可扩大参考区域；参考颜色本身与目标场景差异较大时，可尝试含有相似场景元素的参考图。色族不等同于天空、植被或肤色等语义区域。");
  return lines.join("\n");
}
