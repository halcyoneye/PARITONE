import { controlIcon } from "./control-icons";
export const workspaceMarkup = (
  comparisonOverlay: string,
) => `<section class="workspace page">
<div class="page-heading">
<div>
<span class="eyebrow">STUDIO / COLOR STUDY</span>
<h1>Color <em>study.</em>
</h1>
</div>
<div class="stage-heading">
<h2>原图 A</h2>
<span class="eyebrow">01 / YOUR ORIGINAL</span>
</div>
</div>
<div class="work-toolbar">
<div class="project-name">
<label for="project-name">项目名称</label>
<input id="project-name" maxlength="100" aria-label="项目名称">
<span id="save-state">
</span>
<span class="draft-status" role="status">
</span>
</div>
<p class="study-status" id="study-status" role="status" aria-live="polite">
</p>
<div class="heading-actions">
<button class="pill secondary" id="view-3d">查看色彩关系 ${controlIcon("right", true)}</button>
<button class="pill secondary primary" id="save-project">保存项目 ${controlIcon("right", true)}</button>
</div>
</div>
<div class="workspace-grid">
<div class="main-photo-column">
<div class="preview-tools" role="group" aria-label="照片预览工具">
<div class="segmented" role="group" aria-label="预览模式">
<button data-mode="source" aria-pressed="false">原图</button>
<button data-mode="split" aria-pressed="true">划分对比</button>
<button data-mode="result" aria-pressed="false">仿色结果</button>
</div>
<div class="preview-actions">
<button data-glass-variant="choice" class="text-button text" id="focus-photo" aria-pressed="false">专注查看 ${controlIcon("right", true)}</button>
<button type="button" class="pill compact secondary" id="viewing-options" aria-haspopup="dialog">视图设置</button>
</div>
</div>
<div class="photo-stage" id="photo-stage">
<div class="empty-photo">
<h2>导入照片，开始仿色。</h2>
<p>原图 A 是要编辑的照片，参考照片 B 提供配色和明暗参考。</p>
<div class="empty-photo-actions">
<button data-glass-variant="core" class="pill primary" data-pick="source">选择原图 A ${controlIcon("right", true)}</button>
<button class="pill secondary" data-pick="reference">选择参考照片 B ${controlIcon("right", true)}</button>
</div>
</div>
<div class="comparison" hidden>
<img id="result-image" alt="仿色结果">
<img id="source-image" alt="原始照片">${comparisonOverlay}<input id="compare-slider" type="range" min="0" max="100" value="50" aria-label="原图与结果的分界位置">
<div class="image-caption">
<em>Same frame. Another feeling.</em>
<span id="image-size">
</span>
</div>
</div>
<div class="processing" hidden>
<span>
</span>
<strong>正在建立色彩关系…</strong>
<small>照片计算在后台进行</small>
</div>
</div>
<div class="source-strip">
<button class="pill compact secondary" data-pick="source">更换原图 ${controlIcon("right", true)}</button>
<button class="pill compact secondary" data-pick="reference" data-reference-shortcut hidden>添加目标参考图 ${controlIcon("right", true)}</button>
<span id="source-name">还没有导入原图</span>
</div>
<p id="work-error" class="inline-error" role="alert" hidden>
</p>
</div>
<aside class="recipe">
<div class="recipe-heading">
<div class="recipe-heading-copy">
<h2>色彩配方</h2>
<span class="eyebrow">02 / REFERENCE</span>
</div>
<div class="recipe-tools">
</div>
</div>
<div class="recipe-tabs" role="tablist" aria-label="色彩配方任务">
<button id="recipe-tab-reference" type="button" data-recipe-tab="reference" role="tab" aria-controls="recipe-panel-reference">参考</button>
<button id="recipe-tab-adjust" type="button" data-recipe-tab="adjust" role="tab" aria-controls="recipe-panel-adjust">调整</button>
<button id="recipe-tab-output" type="button" data-recipe-tab="output" role="tab" aria-controls="recipe-panel-output">输出</button>
</div>
<div class="recipe-panels">
<section id="recipe-panel-reference" class="recipe-panel" role="tabpanel" aria-labelledby="recipe-tab-reference">
<button class="reference-slot" data-pick="reference" aria-label="选择或更换参考照片 B">
<img id="reference-image" alt="参考照片" hidden>
<span id="reference-placeholder">
<em>Find your feeling.</em>
<small>拖入或选择目标参考图 →</small>
</span>
<span class="reference-change" hidden>更换参考 ${controlIcon("right", true)}</span>
</button>
<div class="reference-caption">
<strong id="reference-name">寻找心动的参考</strong>
<span>参考照片 B</span>
</div>
<div class="palette" aria-label="参考照片取样色">
<i>
</i>
<i>
</i>
<i>
</i>
<i>
</i>
<i>
</i>
</div>
<p id="palette-status" class="palette-status" role="status">
</p>
<p class="generation-meta" id="generation-meta">
</p>
</section>
<section id="recipe-panel-adjust" class="recipe-panel" role="tabpanel" aria-labelledby="recipe-tab-adjust">
<div class="parameter-list">
<div class="intent-choice">
<span class="intent-label" id="intent-label">仿色方式<small>INTENT</small>
</span>
<div class="segmented intent-switch" role="group" aria-labelledby="intent-label">
<button type="button" data-intent="palette" aria-pressed="true">参考配色</button>
<button type="button" data-intent="natural" aria-pressed="false">自然风格</button>
</div>
<p class="intent-hint" id="intent-hint">
</p>
</div>${(
  [
    ["styleStrength", "整体风格强度", "STYLE"],
    ["toneStrength", "明暗关系", "TONE"],
    ["chromaStrength", "色彩强度", "CHROMA"],
    ["neutralProtection", "中性色保护", "NEUTRAL"],
  ] as const
)
  .map(
    ([key, label, en]) =>
      `<label class="parameter">${label}<small>${en}</small>
<output id="out-${key}">
</output>
<input type="range" min="0" max="100" id="${key}" aria-label="${label}">
</label>`,
  )
  .join("")}</div>
</section>
<section id="recipe-panel-output" class="recipe-panel" role="tabpanel" aria-labelledby="recipe-tab-output">
<div class="export-block">
<div class="export-heading">
<span>结果导出</span>
<small>仿色完成后可用</small>
</div>
<div class="export-actions">
<button data-glass-variant="merge" class="pill accent primary-export" id="download-lut">导出 LUT ${controlIcon("down", true)}</button>
<button data-glass-variant="core" class="pill secondary" id="ps-guide">图层操作指南 ${controlIcon("right", true)}</button>
<div class="export-secondary">
<button class="text" id="download-preview">导出预览 PNG ${controlIcon("down", true)}</button>
<button class="text" id="download-report">下载调整说明 ${controlIcon("down", true)}</button>
</div>
</div>
</div>
<details class="storage-option">
<summary>项目保存方式</summary>
<label>
<select id="storage-mode" aria-label="项目保存方式">
<option value="managed">完整项目 · 保留原图与参考</option>
<option value="reference">轻量项目 · 只保留结果与 LUT</option>
</select>
</label>
<p>轻量项目重新编辑时需要再次导入照片。</p>
</details>
</section>
</div>
<div class="recipe-actions">
<button data-glass-variant="tide-glass" class="generate accent" id="generate" data-glass-lens>生成仿色 <span>${controlIcon("right", true)}</span>
</button>
</div>
</aside>
</div>
<footer class="workspace-footer">
<span>01 原图 <b>→</b> 02 参考 <b>→</b> <strong>03 你的表达</strong>
</span>
<em>Color, in good company.</em>
</footer>
<input type="file" id="source-file" accept="image/jpeg,image/png,image/webp,image/avif,image/tiff,.dng,.cr2,.cr3,.nef,.nrw,.arw,.raf,.rw2,.rwl,.orf,.pef,.srw,.3fr,.fff,.crw,.mrw,.erf,.mef,.raw,.sr2,.srf,.x3f,.iiq,.kdc,.dcr,.mos,.mdc,.bay,.cap" hidden>
<input type="file" id="reference-file" accept="image/jpeg,image/png,image/webp,image/avif,image/tiff,.dng,.cr2,.cr3,.nef,.nrw,.arw,.raf,.rw2,.rwl,.orf,.pef,.srw,.3fr,.fff,.crw,.mrw,.erf,.mef,.raw,.sr2,.srf,.x3f,.iiq,.kdc,.dcr,.mos,.mdc,.bay,.cap" hidden>
</section>`;
