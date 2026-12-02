import { controlIcon } from "./control-icons";
import { escapeHtml as e } from "./dom.ts";
import {
  describeLayer,
  layerParameterGroups,
  TOOL_LABELS,
  RANGE_LABELS,
  copyRecipe,
  guidePreparation,
} from "../core/ps-guide/text.ts";
import { isClose } from "../core/ps-guide/acceptance.ts";
import { GUIDE_PHOTOS, guideComparison, IMPORT_INSTRUCTIONS, type GuideCompare, type GuidePhoto } from "../core/ps-guide/review.ts";
import { highlightPercent, type HighlightRisk } from "../core/ps-guide/images.ts";
import { compileCurve } from "../core/ps-guide/models.ts";
import type {
  GuideSnapshot,
  GuideEnvelope,
} from "../core/ps-guide/protocol.ts";
import type {
  GuideLayer,
  CurvePoint,
} from "../core/ps-guide/types.ts";

// Card and panel markup for the operation guide window. Kept separate from
// mountOperationGuide so the interactive controller stays readable.
export type Connection = {
  subscribe: (callback: (s: GuideSnapshot) => void) => () => void;
  send: (command: GuideEnvelope) => void | Promise<void>;
  pin?: (value: boolean) => Promise<boolean>;
  back?: () => void;
};
export type GuidePanelState = {
  activeGroupId: string;
  utilityMenuOpen: boolean;
  compareOpen: boolean;
  outlineOpen: boolean;
  groupListOpen: boolean;
  infoPanel: "conditions" | "quality" | null;
};
export const quality = {
  identity: "当前效果无需额外调整",
  close: "方案预计接近 PARITONE 仿色预览",
  limited: "方案预计与 PARITONE 仿色预览仍有差异",
  unavailable: "现有工具未找到有效改善",
};
export const stop = {
  quality: "已达到本轮计算目标",
  converged: "继续搜索未获得可靠改善",
  "layer-limit": "达到本轮 12 层计算边界",
  "time-limit": "达到本轮 60 秒计算边界",
  "no-gain": "没有可靠改善",
};
export function curve(points: CurvePoint[], name: string, color: string) {
  const f = compileCurve(points),
    plot = { x: 42, y: 14, size: 224 },
    path = Array.from(
      { length: 129 },
      (_, i) =>
        `${i ? "L" : "M"}${(plot.x + (i / 128) * plot.size).toFixed(1)},${(plot.y + plot.size - f(i / 128) * plot.size).toFixed(2)}`,
    ).join(" ");
  const grid = [0.25, 0.5, 0.75]
    .map((v) => {
      const x = plot.x + plot.size * v,
        y = plot.y + plot.size * (1 - v);
      return `<path d="M${x} ${plot.y}V${plot.y + plot.size}M${plot.x} ${y}H${plot.x + plot.size}" class="og-curve-grid"/>`;
    })
    .join("");
  const circles = points
    .map(
      (p) =>
        `<circle cx="${(plot.x + (p.input / 255) * plot.size).toFixed(1)}" cy="${(plot.y + plot.size - (p.output / 255) * plot.size).toFixed(1)}" r="4" fill="${color}"/>`,
    )
    .join("");
  return `<figure class="og-curve"><figcaption><span>${e(name)}</span><small>${points.length} 个控制点</small></figcaption><svg viewBox="0 0 300 300" role="img" aria-label="${e(name)}曲线，横轴输入，纵轴输出，共 ${points.length} 个控制点"><g aria-hidden="true">${grid}<path d="M${plot.x} ${plot.y + plot.size}L${plot.x + plot.size} ${plot.y}" class="og-curve-neutral"/><path d="M${plot.x} ${plot.y}V${plot.y + plot.size}H${plot.x + plot.size}" class="og-curve-axis"/><path d="${path}" stroke="${color}" class="og-curve-line"/>${circles}<text x="${plot.x}" y="262" text-anchor="middle">0</text><text x="${plot.x + plot.size / 2}" y="262" text-anchor="middle">128</text><text x="${plot.x + plot.size}" y="262" text-anchor="middle">255</text><text x="32" y="${plot.y + plot.size + 4}" text-anchor="end">0</text><text x="32" y="${plot.y + plot.size / 2 + 4}" text-anchor="end">128</text><text x="32" y="${plot.y + 4}" text-anchor="end">255</text><text x="${plot.x + plot.size / 2}" y="289" text-anchor="middle" class="og-curve-axis-label">输入</text><text x="10" y="${plot.y + plot.size / 2}" text-anchor="middle" transform="rotate(-90 10 ${plot.y + plot.size / 2})" class="og-curve-axis-label">输出</text></g></svg></figure>`;
}
export function groupName(label: string) {
  const parts = /^(.*?)（(.*?)）$/.exec(label);
  return `<span class="og-option-name"><span>${e(parts?.[1] ?? label)}</span>${parts ? `<small lang="en">${e(parts[2])}</small>` : ""}</span>`;
}
export function photoFigure(kind: GuidePhoto, src: string | undefined, overlay?: string, caption = GUIDE_PHOTOS[kind] as string) {
  return `<figure><div class="og-photo${overlay ? " og-difference" : ""}">${src ? `<img src="${e(src)}" alt="${e(GUIDE_PHOTOS[kind])}">` : '<span>暂无图片</span>'}${overlay && src ? `<img src="${e(overlay)}" alt="${GUIDE_PHOTOS.target}">` : ""}</div><figcaption>${e(caption)}</figcaption></figure>`;
}

const actualLabel = (s: GuideSnapshot) => GUIDE_PHOTOS.actual + (s.guide?.calibration && !s.guide.calibration.pending ? "（上一轮）" : "");
export function compareCard(s: GuideSnapshot, desired: GuideCompare, index: number) {
  const { options, mode, first, second, overlay } = guideComparison(s, desired, index);
  return `<section class="og-comparison" tabindex="-1" aria-label="效果对照"><div class="og-panel-heading"><h1>效果对照</h1><button data-g="zoom" ${first.src && second.src ? "" : "disabled"}>放大对照 ${controlIcon("external", true)}</button><button data-g="compare" class="og-link">返回当前操作</button></div><div class="og-compare-tabs" role="group" aria-label="对照图选择">${(Object.keys(options) as GuideCompare[]).filter((key) => options[key]).map((key) => `<button data-compare="${key}" aria-pressed="${key === mode}">${key === "actual" ? actualLabel(s) : GUIDE_PHOTOS[key]}</button>`).join("")}</div>${mode ? `<div class="og-photo-pair">${photoFigure(first.kind, first.src)}${photoFigure(second.kind, second.src, overlay, overlay ? "C 与 T 差异（像素绝对值）" : second.kind === "actual" ? actualLabel(s) : undefined)}</div>` : '<p role="status">暂无可用对照图。</p>'}${mode === "reference" ? "<p>参考照片只做观感对照，不计算逐像素分数。</p>" : ""}</section>`;
}

export function referenceCard(s: GuideSnapshot, connection: Connection) {
  if (s.readOnly || s.disabled || s.status !== "ready") return "";
  if (s.referenceReview === "checking" && !s.guide) return '<p class="og-notice" role="status">正在检查参考照片 B 与预览 T…</p>';
  if (s.referenceReview === "unavailable") return '<p class="og-notice">无法检查参考照片 B。</p>';
  if (s.referenceReview !== "gray-mismatch" || s.referenceAccepted) return "";
  return `<section class="og-card og-reference-review"><h1>参考近乎黑白，预览仍有色彩</h1><p>不同照片可以借用整体明暗和配色，不能对齐每个物体。想要黑白效果，请先回工作区换参考或改设置。</p><div class="og-photo-pair">${photoFigure("reference", s.images.reference)}${photoFigure("target", s.images.target)}</div><div class="og-finish-actions">${connection.back ? '<button data-g="back">返回工作区换参考或改设置</button>' : ""}<button data-glass-variant="core" data-g="adopt-preview" class="og-primary" ${s.referenceConsent && !s.task ? "" : "disabled"}>采用当前预览，生成指南</button></div></section>`;
}

const CHANNELS = ["红", "绿", "蓝"] as const;
function highlightCard(risks: HighlightRisk[] | undefined) {
  if (!risks) return '<p class="og-notice">本层尚无高光分析。</p>';
  if (!risks.length) return "";
  return `<div class="og-risk">${risks.map((risk) => `<p><strong>模型预计${CHANNELS[risk.channel]}通道顶格像素增加</strong><br>上一层 ${highlightPercent(risk.previous)} · 本层 ${highlightPercent(risk.current)} · 预览 T ${highlightPercent(risk.target)}</p>`).join("")}<p>这不是 Photoshop 实测。放大天空或其他亮部，开关本层检查渐变；若层次变平，先关本层，再跳过并重算后续参数。</p></div>`;
}
export function layerCard(
  layer: GuideLayer,
  mode: GuideSnapshot["mode"],
  activeGroup = "",
  targetSrc = "",
  previewSrc = "",
  groupListOpen = false,
  first?: { bitDepth: number; append: boolean },
  risks?: HighlightRisk[],
) {
  const text = describeLayer(layer, mode),
    brief = describeLayer(layer, "brief"),
    a = layer.adjustment,
    allGroups = text.parameterGroups ?? layerParameterGroups(layer),
    settings = allGroups.filter((group) => group.label === "全层"),
    groups = allGroups.filter((group) => group.label !== "全层"),
    active = groups.find((group) => group.id === activeGroup) ?? groups[0],
    selectedGroups = active ? [active] : [];
  const isCurve = a.tool === "tone-curve" || a.tool === "rgb-curves";
  const tables = selectedGroups
    .map(
      (group) =>
        `<section class="og-param-group" data-anchor="params-${e(group.id)}"><div class="og-param-heading"><span>${e(group.label)}</span><small>${group.count} 项</small></div><table aria-label="${e(group.label)}参数"><thead><tr><th scope="col">${isCurve ? "输入值" : "控件"}</th><th scope="col">${isCurve ? "输出值" : "输入值"}</th></tr></thead><tbody>${group.rows.map((r) => `<tr><th scope="row">${e(r.label)}</th><td>${e(r.value)}</td></tr>`).join("")}</tbody></table></section>`,
    )
    .join("");
  const currentCurve =
    a.tool === "tone-curve"
      ? curve(a.points, "RGB", "var(--og-accent)")
      : a.tool === "rgb-curves"
        ? (() => {
            const key = (["red", "green", "blue"] as const).find(
              (name) => RANGE_LABELS[name] === active?.label,
            );
            return key
              ? curve(
                  a.channels[key],
                  active?.label ?? RANGE_LABELS[key],
                  key === "red"
                    ? "#b8413b"
                    : key === "green"
                      ? "#337741"
                      : "#366eaa",
                )
              : "";
          })()
        : "";
  const allCurves =
    a.tool === "rgb-curves"
      ? (["red", "green", "blue"] as const)
          .map((key) =>
            curve(
              a.channels[key],
              RANGE_LABELS[key],
              key === "red"
                ? "#b8413b"
                : key === "green"
                  ? "#337741"
                  : "#366eaa",
            ),
          )
          .join("")
      : "";
  const selector =
    groups.length === 1
      ? ""
      : groups.length <= 4
        ? `<div class="og-group-selector" role="tablist" aria-label="参数组">${groups
            .map(
              (group) =>
                `<button data-group="${e(group.id)}" role="tab" aria-selected="${group.id === active?.id}" class="${group.id === active?.id ? "is-active" : ""}"><span>${e(group.label)}</span><small>${group.count}</small></button>`,
            )
            .join("")}</div>`
        : `<div class="og-group-select"><button class="og-group-trigger paritone-control" data-g="groups" aria-label="当前参数组：${e(active?.label ?? "")}" aria-haspopup="listbox" aria-expanded="${groupListOpen}" aria-controls="og-group-list">${groupName(active?.label ?? "")}<span class="og-option-count">${active?.count ?? 0} 项</span><span class="og-select-indicator" aria-hidden="true">${controlIcon("chevron", true)}</span></button>${groupListOpen ? `<div id="og-group-list" class="og-group-list og-popover" role="listbox" aria-label="参数组">${groups.map((group) => `<button class="og-option" data-group="${e(group.id)}" role="option" tabindex="-1" aria-selected="${group.id === active?.id}">${groupName(group.label)}<span class="og-option-count">${group.count} 项</span><span class="og-option-check" aria-hidden="true">${group.id === active?.id ? controlIcon("check") : ""}</span></button>`).join("")}</div>` : ""}</div>`;
  const target = targetSrc
    ? `<figure><div class="og-preview-image"><img src="${e(targetSrc)}" alt="${GUIDE_PHOTOS.target}"></div><figcaption>${GUIDE_PHOTOS.target}</figcaption></figure>`
    : "";
  const preview = previewSrc
    ? `<figure><div class="og-preview-image"><img src="${e(previewSrc)}" alt="${GUIDE_PHOTOS.predicted}"></div><figcaption>${GUIDE_PHOTOS.predicted} · 累计至本层</figcaption></figure>`
    : "";
  return `<article class="og-card og-layer-card" data-layer="${e(layer.id)}"><div class="og-instructions"><div class="og-step-head"><div><div class="og-kicker">${e(TOOL_LABELS[a.tool])} · ${groups.length} 组参数</div><h1>${e(layer.name)}</h1></div></div>${first ? `<section class="og-preparation" aria-label="开始前"><h2>开始前</h2><ol>${guidePreparation(first.bitDepth, first.append).map((item) => `<li>${e(item)}</li>`).join("")}</ol>${first.append ? "" : '<div class="og-stack" aria-label="图层从上到下的顺序"><span>后续调整层</span><span>第 01 层</span><span>原图 A（组外）</span></div>'}</section>` : ""}<section class="og-create-instructions" aria-label="创建图层与操作说明"><div class="og-action-line"><span class="og-action-label">现在做</span><p data-anchor="create">${e(brief.create)}</p></div><p>${e(brief.defaults)}</p><p class="og-action-detail" data-anchor="action">${e(text.action)}</p>${highlightCard(risks)}</section><div class="og-parameters"><div class="og-section-label">参数组 · ${e(groups.map((group) => groupName(group.label).includes("<small") ? group.label.split("（")[0] : group.label).join("／"))}</div>${selector}${
    settings.length
      ? `<div class="og-layer-settings">${settings
          .flatMap((group) => group.rows)
          .map((row) => `<span>${e(row.label)} <b>${e(row.value)}</b></span>`)
          .join("")}</div>`
      : ""
  }${tables}<div class="og-observation"><span class="og-observe-label">核对后再继续</span><p>${e(text.observation)}</p></div></div></div><div class="og-visuals">${currentCurve ? `<details class="og-curve-panel" data-detail="curve" open><summary>当前组曲线 <small>输入 → 输出</small></summary><div class="og-curves">${currentCurve}</div>${mode === "detailed" && allCurves ? `<details class="og-all-curves" data-detail="all-curves"><summary>查看坐标与全部曲线</summary><div class="og-curves og-curves-all">${allCurves}</div></details>` : ""}</details>` : ""}<div class="og-preview-pair">${target}${preview}</div><div class="og-layer-tools"><button data-g="copy-layer" class="og-link">复制本层参数</button></div>${mode === "detailed" ? `<details data-detail="controls" class="og-help"><summary>怎么找到控件</summary><p>${e(text.help.controls)}</p><p>${e(text.help.input)}</p></details><details data-detail="errors" class="og-help"><summary>常见错误</summary><p>${e(text.help.errors)}</p></details>` : ""}</div></article>`;
}
export function utilityMenu(s: GuideSnapshot, connection: Connection) {
  const r = s.guide?.recipe;
  return `<div id="og-more-menu" class="og-more-menu og-popover" role="menu" aria-label="指南更多操作"><div class="og-menu-heading"><span>指南工具</span><button data-g="more" class="og-link" aria-label="关闭更多菜单">关闭</button></div><div class="og-menu-section"><span>查看</span>${r ? '<button data-glass-variant="text" data-g="outline" role="menuitem">打开目录</button><button data-glass-variant="text" data-g="full" role="menuitem">查看完整方案</button>' : ""}${s.images.target ? '<button data-glass-variant="text" data-g="compare" role="menuitem">查看效果对照</button>' : ""}</div><div class="og-menu-section"><span>方案</span><button data-glass-variant="text" data-g="save" role="menuitem" ${s.readOnly ? "disabled" : ""}>保存当前进度</button>${r ? `<button data-glass-variant="text" data-g="import" role="menuitem" ${s.readOnly || s.disabled ? "disabled" : ""}>导入实际结果校准</button><button data-glass-variant="text" data-g="generate" role="menuitem" ${s.readOnly || s.disabled || s.status !== "ready" ? "disabled" : ""}>按当前效果重新生成</button>` : ""}</div>${r ? `<div class="og-menu-section"><span>条件与信息</span><button data-glass-variant="text" data-g="conditions" role="menuitem">文档条件</button><button data-glass-variant="text" data-g="quality" role="menuitem">方案信息</button></div>` : ""}<div class="og-menu-section"><span>窗口</span>${connection.back ? '<button data-glass-variant="text" data-g="back" role="menuitem">返回工作区</button>' : ""}${s.legacy ? '<button data-glass-variant="text" data-g="legacy" role="menuitem">查看旧版指南</button>' : ""}</div></div>`;
}
export function infoPanel(s: GuideSnapshot, panel: "conditions" | "quality") {
  const r = s.guide?.recipe;
  if (!r) return "";
  const body =
    panel === "conditions"
      ? guidePreparation(r.bitDepth, !!s.guide?.calibration && !s.guide.calibration.pending).map((item) => `<p>${e(item)}</p>`).join("")
      : `<p>${e(quality[r.quality])}。模型预计效果对 T 的 ΔE00：均值 ${r.error.mean.toFixed(2)}，P95 ${r.error.p95.toFixed(2)}。</p><p>${e(stop[r.stopReason])}。</p><p>模型基线：没有可核对的宿主基线记录。</p><p>当前方案：${s.guide?.calibration?.pending ? "本轮已导回" : s.guide?.calibration ? "仅有上一轮导回结果" : "未导回"}。</p>`;
  return `<section class="og-info-panel" tabindex="-1" aria-label="${panel === "conditions" ? "文档条件" : "方案信息"}"><div class="og-panel-heading"><h1>${panel === "conditions" ? "文档条件" : "方案信息"}</h1><button data-g="info-close" class="og-link">返回当前操作</button></div>${body}</section>`;
}
export function statusCard(s: GuideSnapshot) {
  if (s.disabled)
    return s.guide
      ? '<section class="og-banner">新版生成已由内部开关暂停，已有方案仅供查阅。</section>'
      : '<section class="og-card og-paused"><p class="og-kicker">GENERATION PAUSED</p><h1>新版指南生成已暂停</h1><p>当前项目还没有可用方案。内部开关恢复后，可在此为当前效果创建新方案。</p></section>';
  if (s.status === "waiting")
    return '<section class="og-banner">当前效果正在更新，完成后生成指南。</section>';
  if (s.status === "stale")
    return `<section class="og-banner">方案属于旧目标版本，参数仍保留。<button data-glass-variant="tide-glass" data-g="refresh">更新效果并生成指南 ${controlIcon("right", true)}</button></section>`;
  if (s.status === "missing-source")
    return '<section class="og-banner">源照片尚未关联，可查阅已有方案；重新生成或校准前，请在主窗口导入同一源照片。</section>';
  if (s.status === "no-result")
    return '<section class="og-banner">还没有当前仿色结果，请返回工作区生成效果。</section>';
  return "";
}
export function finishCard(s: GuideSnapshot, mode = s.mode) {
  const { recipe: r, progress: p, calibration: c } = s.guide!,
    error = c?.pending ? c.error : r.error;
  const close = isClose(error, r.baseline);
  const riskyLayers = s.highlights?.flatMap((risks, i) => risks.length && r.layers[i] ? [r.layers[i].name] : []) ?? [];
  const title = c?.pending ? (close ? "导回结果已接近 PARITONE 仿色预览" : "导回结果与 PARITONE 仿色预览仍有差异") : !r.layers.length ? quality[r.quality] : p.finished ? "本轮步骤已记录" : "方案概览";
  return `<section class="og-card og-finish"><h1>${e(title)}</h1><p>已记录 ${p.completed.length}/${r.layers.length} 层 · ${c?.pending ? `本轮已导回（第 ${c.round} 次）` : "尚未核对本轮 Photoshop 效果"}</p>${c?.pending ? `<p>ΔE00 均值 ${error.mean.toFixed(2)}，P95 ${error.p95.toFixed(2)}。这个分数比较 C 和 T，不是与参考照片 B 的相似度。</p>` : `<p>${IMPORT_INSTRUCTIONS}</p>`}${c ? `<p>${c.pending ? "追加修正会放在现有调色组顶部。" : "当前方案是追加修正。C 是上一轮导回结果。"}</p>` : ""}${riskyLayers.length ? `<p class="og-risk">模型提示高光顶格增加：${e(riskyLayers.join("、"))}。请在 Photoshop 核对亮部层次。</p>` : ""}<div class="og-finish-actions">${c?.pending && !close ? `<button data-glass-variant="tide-glass" data-g="refine" class="og-primary" ${s.disabled || s.readOnly || s.status !== "ready" || s.task ? "disabled" : ""}>从实际结果生成追加修正</button>` : ""}${s.images.reference && (s.images.target || s.images.actual) ? '<button data-g="compare-reference">对照参考照片 B</button>' : ""}<button data-g="full">查看完整方案</button><button data-g="copy">复制完整方案</button><button data-glass-variant="merge" data-g="export-lut" ${s.readOnly || s.disabled ? "disabled" : ""}>导出 LUT ${controlIcon("down", true)}</button></div>${c ? `<details data-detail="history"><summary>此前操作记录（只读）</summary>${c.history.map((h, i) => `<details><summary>${e(h.recipe.layers[0]?.name ?? "无需调整")} · ${h.progress.completed.length}/${h.recipe.layers.length} 层已记录</summary><pre>${e(copyRecipe(h.recipe, mode, null, i > 0))}</pre></details>`).join("")}</details>` : ""}</section>`;
}
export function legacyView(s: GuideSnapshot) {
  // Older projects store generated instructions verbatim. Leave the saved record intact.
  const legacyText = (text: string) => e(text.replace(/\bPhotoshop\b/g, "编辑器"));
  return `<section class="og-card"><h1>旧版指南 · 只读存档</h1><p>旧参数未按新版模型验证。完成标记不沿用到新版；请按当前效果重新生成。</p>${s.legacy?.steps.map((step) => `<details><summary>${legacyText(step.title)}</summary><p>${legacyText(step.action)}</p><pre>${legacyText((step.parameters ?? []).map((p) => `${p.label}：${p.value}`).join("\n"))}</pre></details>`).join("") ?? ""}<button data-glass-variant="tide-glass" data-g="generate" ${s.disabled || s.readOnly ? "disabled" : ""}>生成新版指南</button><button data-g="legacy">返回</button></section>`;
}

