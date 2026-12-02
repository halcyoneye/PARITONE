import type { GuideLayer, GuideMode, GuideRecipe } from "./types.ts";
export const TOOL_LABELS = {
  "tone-curve": "曲线",
  "rgb-curves": "曲线",
  "hue-saturation": "色相／饱和度",
  "selective-color": "可选颜色",
};
export const RANGE_LABELS: Record<string, string> = {
  master: "全图（Master）",
  reds: "红色（Reds）",
  yellows: "黄色（Yellows）",
  greens: "绿色（Greens）",
  cyans: "青色（Cyans）",
  blues: "蓝色（Blues）",
  magentas: "洋红（Magentas）",
  whites: "白色（Whites）",
  neutrals: "中性色（Neutrals）",
  blacks: "黑色（Blacks）",
  red: "红（Red）",
  green: "绿（Green）",
  blue: "蓝（Blue）",
};
export interface GuideParameterRow {
  group: string;
  label: string;
  value: string;
}
export interface GuideParameterGroup {
  id: string;
  label: string;
  rows: GuideParameterRow[];
  count: number;
}
export const signed = (v: number) => (v > 0 ? `+${v}` : String(v));
export function layerRows(layer: GuideLayer): GuideParameterRow[] {
  const a = layer.adjustment,
    rows: GuideParameterRow[] = [];
  const curve = (group: string, points: { input: number; output: number }[]) =>
    points.forEach((p) =>
      rows.push({ group, label: `输入 ${p.input}`, value: `输出 ${p.output}` }),
    );
  if (a.tool === "tone-curve") curve("RGB", a.points);
  else if (a.tool === "rgb-curves")
    for (const k of ["red", "green", "blue"] as const)
      curve(RANGE_LABELS[k], a.channels[k]);
  else if (a.tool === "hue-saturation") {
    rows.push({ group: "全层", label: "着色（Colorize）", value: "关闭" });
    for (const [k, v] of Object.entries(a.ranges))
      for (const [label, value] of [
        ["色相（Hue）", v.hue],
        ["饱和度（Saturation）", v.saturation],
        ["明度（Lightness）", v.lightness],
      ] as const)
        rows.push({ group: RANGE_LABELS[k], label, value: signed(value) });
  } else {
    rows.push({
      group: "全层",
      label: "方法（Method）",
      value: "相对（Relative）",
    });
    for (const [k, v] of Object.entries(a.ranges))
      for (const [label, value] of [
        ["青色（Cyan）", v.cyan],
        ["洋红（Magenta）", v.magenta],
        ["黄色（Yellow）", v.yellow],
        ["黑色（Black）", v.black],
      ] as const)
        rows.push({
          group: RANGE_LABELS[k],
          label,
          value: `${signed(value)}%`,
        });
  }
  return rows;
}
export function layerParameterGroups(layer: GuideLayer): GuideParameterGroup[] {
  const rows = layerRows(layer);
  return [...new Set(rows.map((row) => row.group))].map((label, index) => {
    const groupRows = rows.filter((row) => row.group === label);
    return {
      id: `${layer.id}-group-${index}`,
      label,
      rows: groupRows,
      count: groupRows.length,
    };
  });
}
export function guidePreparation(bitDepth: number, append: boolean) {
  return [
    append ? "打开导出 C 时使用的 PSD。在现有调色组顶部加层，不重做前几层。" : "在 Photoshop 用「文件 → 打开」打开原图 A，不要在参考照片 B 上调色。",
    `在「图像 → 模式」核对 RGB、${bitDepth} 位/通道。需要转到 sRGB 时用「编辑 → 转换为配置文件」，不要用「指定配置文件」。`,
    ...(append ? [] : ["在原图上方建调色组，组的混合模式选「穿透」。第 01 层在组内最下方，后续层依次加在上面。"]),
  ];
}
export function describeLayer(layer: GuideLayer, mode: GuideMode) {
  const tool = TOOL_LABELS[layer.adjustment.tool];
  const create =
    mode === "brief"
      ? `图层 → 新建调整图层 → ${tool}。命名「${layer.name}」，放在组内最上方。点击调整图标，不选白色蒙版。`
      : `图层 → 新建调整图层 → ${tool}（也可点图层面板底部的半黑半白圆形按钮）。命名「${layer.name}」，放在组内最上方。点击调整图标，不选白色蒙版。`;
  let action = "",
    observation = "";
  if (
    layer.adjustment.tool === "tone-curve" ||
    layer.adjustment.tool === "rgb-curves"
  ) {
    action = `在「属性」面板的通道下拉框${layer.adjustment.tool === "tone-curve" ? "选 RGB" : "依次选红、绿、蓝；三条曲线都在这一个调整层，RGB 主曲线保持默认"}。刻度 0–255：点选已有的 0 和 255 端点，只填「输出」；新增内点分别填「输入」「输出」。填完复点核对，不要写反。`;
    observation =
      layer.adjustment.tool === "tone-curve"
        ? "看高光和阴影有没有压平。"
        : "看灰白物体有没有染上偏色。";
  } else if (layer.adjustment.tool === "hue-saturation") {
    action = "在同一层的「属性」中依次选择颜色范围，按正负号填写「色相／饱和度／明度」。关闭「着色」，不动范围带边界，未列范围保持默认。";
    observation = "看肤色是否自然，天空的渐变有没有变平。";
  } else {
    action = "在「属性」中选「相对」，在同一层切换「颜色」范围，填青、洋红、黄、黑四个百分比框（带正负号，不用键入 %）。未列范围保持默认，文档保持 RGB，不转 CMYK。";
    observation = "看目标颜色及邻近颜色有没有变脏。";
  }
  return {
    title: {
      "tone-curve": "调整明暗层次",
      "rgb-curves": "校正通道色偏",
      "hue-saturation": "调整颜色浓淡与色相",
      "selective-color": "精修指定颜色",
    }[layer.adjustment.tool],
    create,
    action,
    observation: `${observation} 用图层眼睛开关看前后；若变差，先关闭这一层，不要继续填后续旧参数。`,
    location: `图层 → 新建调整图层 → ${tool}`,
    rows: layerRows(layer),
    parameterGroups: layerParameterGroups(layer),
    target:
      layer.adjustment.tool === "tone-curve"
        ? "看中间调、暗部和亮部层次。"
        : layer.adjustment.tool === "rgb-curves"
          ? "看中性物体和明暗区域的色偏。"
          : observation,
    help: {
      controls: `图层 → 新建调整图层 → ${tool}`,
      input:
        layer.adjustment.tool === "tone-curve" ||
        layer.adjustment.tool === "rgb-curves"
          ? "先选参数组，再点击曲线添加控制点；端点填写输出值，其他点填写输入／输出。"
          : "先选参数组，再按表格填写数值；未列出的范围保持编辑器默认值。",
      errors: "从默认状态新建本层，不复制上一调整层。",
    },
    defaults: "正常（Normal） · 不透明度 100% · 全白蒙版 · 不剪贴",
  };
}
export function copyRecipe(
  recipe: GuideRecipe,
  mode: GuideMode,
  layerId: string | null = null,
  append = false,
): string {
  const layers = layerId
    ? recipe.layers.filter((l) => l.id === layerId)
    : recipe.layers;
  return [
    `PARITONE · 图层操作指南`,
    ...guidePreparation(recipe.bitDepth, append),
    ...layers.map((l) => {
      const t = describeLayer(l, mode);
      return [
        l.name,
        t.create,
        t.defaults,
        t.action,
        ...t.rows.map((r) => `${r.group} · ${r.label}：${r.value}`),
        t.observation,
      ].join("\n");
    }),
  ].join("\n\n");
}
