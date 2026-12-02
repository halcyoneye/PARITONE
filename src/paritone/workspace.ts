import { workspaceMarkup } from "./workspace-markup";
import { syncControlField } from "./control-fields";
import { downloadWithFeedback } from "./download-feedback";
import { controlIcon } from "./control-icons";
import { PHOTO_IDENTITIES, previewIdentity } from "./presentation-state";
import { mountWorkspaceTools } from "./workspace-tools";
import { bindLiquidSelection } from "./liquid-selection";
import { sampleImageColors } from "./presentation-colors";
import { $, escapeHtml, notify } from "./dom";
import type { MatchEngine } from "../core/match-engine";
import {
  MatchSession,
  type SessionState,
  type Settings,
  type Slot,
} from "./session";
type Actions = {
  save: () => Promise<void>;
  viewer: () => void;
  guide: () => void;
  open: (id: string) => void;
  library: () => void;
};
/** One sentence per intent; shown under the switch, and as its tooltip. */
const INTENT_HINT = {
  palette: "换成参考照片的配色，颜色可以跨色系变化（默认：选区时明暗参考整张图）。",
  natural: "带上参考的冷暖与影调，每样东西保持自己的颜色（默认：选区时明暗参考整张图）。",
} as const;
function intentHint(intent: Settings["intent"], engine: MatchEngine) {
  if (engine === "paritone") return INTENT_HINT[intent];
  return intent === "palette" ? "迁移参考配色与影调。" : "借用参考冷暖与影调，尽量保留原有色相。";
}
export function mountWorkspace(
  host: HTMLElement,
  session: MatchSession,
  actions: Actions,
) {
  const abort = new AbortController();
  const { signal } = abort;
  let disposed = false;
  let mode = "split";
  let position = 50;
  let saveState: "ready" | "loading" | "success" | "error" = "ready";
  let wasPending = false;
  const comparisonOverlay = `<div class="photo-labels">
    <span class="photo-badge original" title="01 / 原始照片 · ORIGINAL"><span class="photo-badge-index">${PHOTO_IDENTITIES.source.number}</span><span>原图</span></span>
    <span class="photo-badge processed" hidden><span class="photo-badge-index">${PHOTO_IDENTITIES.result.number}</span><span>${PHOTO_IDENTITIES.result.label}</span><small class="photo-badge-status" hidden></small></span>
  </div><div class="compare-divider" aria-hidden="true" hidden><span class="compare-handle">${controlIcon("chevron")}${controlIcon("chevron")}</span></div>`;
  host.innerHTML = workspaceMarkup(comparisonOverlay);
  const openRecovery = document.createElement("div");
  openRecovery.className = "open-project-recovery";
  openRecovery.hidden = true;
  openRecovery.innerHTML = '<button class="pill secondary" id="retry-open-project">重试打开项目</button><button class="pill secondary" id="open-project-library">返回我的项目</button>';
  const workError = $("#work-error", host);
  workError.tabIndex = -1;
  const workErrorDetails = document.createElement("details");
  workErrorDetails.className = "technical-error-details";
  workErrorDetails.hidden = true;
  workErrorDetails.innerHTML = "<summary>技术详情</summary><pre></pre>";
  const workErrorTechnical = $("pre", workErrorDetails);
  workError.after(workErrorDetails, openRecovery);
  $("#retry-open-project", openRecovery).addEventListener("click", () => {
    if (session.state.failedProjectId) actions.open(session.state.failedProjectId);
  }, { signal });
  $("#open-project-library", openRecovery).addEventListener("click", actions.library, { signal });
  let openFailed = false;
  const on = (selector: string, event: string, fn: EventListener) =>
    $(selector, host).addEventListener(event, fn, { signal });
  const source = $<HTMLImageElement>("#source-image", host),
    result = $<HTMLImageElement>("#result-image", host),
    reference = $<HTMLImageElement>("#reference-image", host);
  const referenceSlot = $<HTMLButtonElement>(".reference-slot", host);
  const stage = $("#photo-stage", host),
    comparison = $<HTMLElement>(".comparison", host),
    divider = $(".compare-divider", host),
    slider = $<HTMLInputElement>("#compare-slider", host);
  const caption = $(".image-caption", host);
  const imageSize = $("#image-size", host);
  const originalBadge = $(".photo-badge.original", host);
  const resultBadge = $(".photo-badge.processed", host);
  const resultStatus = $(".photo-badge-status", resultBadge);
  // The comparison surface is the photograph, not the surrounding layout slot.
  // Keep the image, badges, range hit area and divider in that same rectangle.
  function fitComparison() {
    if (disposed) return;
    const photo = session.state.source;
    const loaded = photo ? source : result;
    const width = loaded.complete && loaded.naturalWidth > 0
      ? loaded.naturalWidth : photo?.width ?? 0;
    const height = loaded.complete && loaded.naturalHeight > 0
      ? loaded.naturalHeight : photo?.height ?? 0;
    const hasImage = width > 0 && height > 0;
    stage.classList.toggle("has-image", hasImage);
    if (!hasImage) return;
    const scale = Math.min(stage.clientWidth / width, stage.clientHeight / height);
    const previewWidth = width * scale;
    stage.style.setProperty("--preview-width", `${previewWidth}px`);
    stage.style.setProperty("--preview-height", `${height * scale}px`);
    comparison.classList.toggle("is-narrow", previewWidth < 240);
  }
  const previewResize = new ResizeObserver(fitComparison);
  previewResize.observe(stage);
  source.addEventListener("load", fitComparison, {signal});
  result.addEventListener("load", fitComparison, {signal});
  // Keep the existing editorial signature while clearing the photograph.
  // Its original element and typography now share the external file strip.
  $(".source-strip", host).append(caption, imageSize);
  const viewing = document.createElement("div");
  viewing.className = "viewing-options";
  viewing.innerHTML = '<label class="viewing-background-field"><span>观看背景</span><select id="photo-background"><option value="neutral">中性灰</option><option value="brand">品牌背景</option></select></label><label><input id="photo-labels" type="checkbox" checked>显示照片标识</label>';
  viewing.title = "仅改变观看衬底，不影响照片、LUT 或导出";
  const viewingDialog = document.createElement("dialog");
  viewingDialog.className = "recipe-dialog viewing-dialog";
  viewingDialog.setAttribute("aria-labelledby", "viewing-dialog-title");
  viewingDialog.innerHTML = `<header class="detail-head"><h2 id="viewing-dialog-title">照片视图设置</h2><button class="close-button" aria-label="关闭视图设置">${controlIcon("close", true)}</button></header><div class="dialog-content"><p>仅改变观看衬底与标识，不影响照片、LUT 或导出。</p></div>`;
  $(".dialog-content", viewingDialog).append(viewing);
  host.append(viewingDialog);
  $(".close-button", viewingDialog).addEventListener("click", () => viewingDialog.close(), {signal});
  const viewingButton = $<HTMLButtonElement>("#viewing-options",host);
  viewingButton.addEventListener("click", () => viewingDialog.showModal(), {signal});
  viewingDialog.addEventListener("close", () => viewingButton.focus(), {signal});
  host.dataset.photoBackground = "neutral";
  host.classList.remove("photo-labels-hidden");
  on("#photo-background", "change", () => {
    host.dataset.photoBackground = $<HTMLSelectElement>("#photo-background", host).value;
  });
  on("#photo-labels", "change", () => {
    host.classList.toggle("photo-labels-hidden", !$<HTMLInputElement>("#photo-labels", host).checked);
  });
  const palette = $(".palette", host);
  const paletteStatus = $("#palette-status",host);
  let paletteState: "empty" | "sampling" | "ready" | "error" = "empty";
  function paintPalette() {
    palette.dataset.state = paletteState;
    const label = paletteState === "ready" ? "参考照片取样色" : paletteState === "sampling" ? "正在提取参考色彩…" : paletteState === "error" ? "色彩提取失败，请重新选择参考照片" : "导入参考后提取色彩";
    palette.setAttribute("aria-label", label);
    paletteStatus.textContent = label;
    if (paletteState !== "ready") palette.querySelectorAll<HTMLElement>("i").forEach(el => { el.style.removeProperty("background"); el.removeAttribute("title"); });
  }
  let lastRef = "";
  function display() {
    const hasResult = !!session.state.result,
      hasSource = !!session.state.source;
    const value =
      !hasResult || mode === "source"
        ? 100
        : !hasSource || mode === "result"
          ? 0
          : position;
    source.style.clipPath = `inset(0 ${100 - value}% 0 0)`;
    divider.style.setProperty("--compare-position", `${value}%`);
    divider.hidden = !(hasResult && hasSource && mode === "split");
    slider.hidden = divider.hidden;
    const identity = previewIdentity(mode, hasSource, hasResult, {busy: session.state.busy, stale: session.state.stale, error: !!session.state.error});
    $(".stage-heading h2", host).textContent = identity.title;
    $(".stage-heading .eyebrow", host).textContent = identity.caption;
    resultBadge.hidden = !identity.showResult;
    resultStatus.hidden = !identity.resultStatus;
    resultStatus.textContent = identity.resultStatus;
    originalBadge.hidden = !identity.showSource;
    comparison.setAttribute("aria-label", identity.title);
  }
  const engineField = document.createElement("label");
  engineField.className = "match-engine-field";
  engineField.innerHTML = '<span>仿色引擎</span><select id="match-engine"><option value="paritone">PARITONE（默认）</option><option value="filmcraft">FilmCraft</option></select>';
  $(".recipe-heading", host).after(engineField);
  const engineSelect = $<HTMLSelectElement>("#match-engine", engineField);
  const filmCraftOption = $<HTMLOptionElement>('option[value="filmcraft"]', engineSelect);
  filmCraftOption.disabled = !window.paritoneDesktopHost?.image;
  function paint(s: SessionState) {
    const pending = s.busy || s.loading.source || s.loading.reference;
    const generate = $<HTMLButtonElement>("#generate", host);
    const processing = $(".processing", host);
    const focusWasGenerate = document.activeElement === generate;
    const focusWasProcessing = processing.contains(document.activeElement);
    if (s.dirty && saveState === "success") saveState = "ready";
    const status = $("#study-status", host);
    const canGenerate = !!s.source && (!!s.reference || !!s.cube);
    const importError = s.errorKind === "import";
    const opening = s.errorKind === "open";
    engineSelect.value = s.engine;
    engineSelect.disabled = s.busy && opening;
    const matchError = !!s.error && !importError && !opening;
    status.dataset.stage = pending
      ? "working"
      : s.error
        ? "error"
        : s.result
          ? "complete"
          : "ready";
    status.textContent =
      s.loading.source || s.loading.reference
        ? "01 / 正在分析照片色彩"
        : s.busy
          ? opening ? "正在打开项目" : "02 / 正在建立色彩关系"
          : s.error
            ? importError
              ? "无法读取照片 · 请重新导入"
              : opening ? "项目打开失败 · 可以重试" : "仿色失败 · 可以重试"
            : s.stale
              ? "参数已改变 · 等待更新仿色"
              : s.result
                ? "03 / 仿色完成 · LUT 可以导出"
                : s.source && (s.reference || s.cube)
                  ? "02 / 参考已就位 · 可以生成仿色"
                  : "01 / 导入原图与参考照片";
    $("#generation-meta", host).textContent = opening
      ? s.busy ? "正在读取项目照片与配方" : "请重试打开，或返回我的项目选择其他项目"
      : s.busy
      ? "参数已改变，正在重新计算结果"
      : s.result
        ? "根据当前色彩配方生成"
        : s.reference
          ? "准备好后生成 LUT 与预览"
          : "导入参考照片后可生成 LUT";
    $(".processing strong", host).textContent = opening && s.busy
      ? "正在打开项目…"
      : s.busy
      ? "正在建立色彩关系…"
      : "正在分析照片色彩…";
    const name = $<HTMLInputElement>("#project-name", host);
    if (document.activeElement !== name) name.value = s.name;
    $("#save-state", host).textContent =
      saveState === "loading"
        ? "保存中"
        : saveState === "success"
          ? "已保存"
          : saveState === "error"
            ? "保存失败"
            : s.dirty
              ? "未保存"
              : s.id
                ? "已保存"
                : "新项目";
    for (const [image, url] of [
      [source, s.source?.url],
      [result, s.result],
      [reference, s.reference?.url],
    ] as const) {
      if (url) {
        if (image.getAttribute("src") !== url) image.src = url;
        image.hidden = false;
      } else {
        image.removeAttribute("src");
        image.hidden = true;
      }
    }
    const referenceFrame =
      s.reference && s.reference.width > 0 && s.reference.height > 0
        ? s.reference
        : null;
    referenceSlot.classList.toggle("has-image", Boolean(referenceFrame));
    referenceSlot.classList.toggle(
      "is-portrait",
      Boolean(referenceFrame && referenceFrame.height >= referenceFrame.width),
    );
    if (referenceFrame) {
      referenceSlot.style.setProperty(
        "--reference-aspect",
        referenceFrame.width + " / " + referenceFrame.height,
      );
    } else {
      referenceSlot.style.removeProperty("--reference-aspect");
      referenceSlot.style.removeProperty("--reference-surface");
    }
    comparison.hidden = !s.source && !s.result;
    fitComparison();
    $(".empty-photo", host).toggleAttribute("hidden", !comparison.hidden);
    $(".source-strip", host).toggleAttribute("hidden", !s.source && !s.result && !s.id);
    $(".processing", host).toggleAttribute("hidden", !pending);
    $("#reference-placeholder", host).toggleAttribute("hidden", !!s.reference);
    $(".reference-change", host).toggleAttribute("hidden", !s.reference);
    $("#reference-name", host).textContent = s.loading.reference
      ? "正在导入参考…"
      : (s.reference?.name ?? "寻找心动的参考");
    $("#source-name", host).textContent =
      s.source?.name ??
      (s.id ? "轻量项目：重新导入原图以继续编辑" : "还没有导入原图");
    for (const [selector, label] of [["#source-name", "原图"], ["#reference-name", "参考照片"]] as const) {
      const nameButton = $<HTMLButtonElement>(selector, host);
      const fullName = nameButton.textContent ?? "";
      nameButton.title = `${label}：${fullName}。查看完整文件信息`;
      nameButton.setAttribute("aria-label", nameButton.title);
      if ([...fullName].length > 16) nameButton.innerHTML = `查看${label}文件信息 ${controlIcon("external", true)}`;
    }
    $("[data-reference-shortcut]", host).toggleAttribute("hidden", true);
    $("#image-size", host).textContent = s.source
      ? `${s.source.width} × ${s.source.height}`
      : "已保存的预览";
    for (const button of host.querySelectorAll<HTMLButtonElement>("[data-intent]")) {
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.intent === s.options.intent),
      );
      button.disabled = s.loading.reference || !s.reference;
      button.title = !s.reference
        ? "导入参考照片后可选择仿色方式"
        : intentHint(button.dataset.intent === "natural" ? "natural" : "palette", s.engine);
    }
    $("#intent-hint", host).textContent = intentHint(s.options.intent, s.engine);
    for (const key of [
      "styleStrength",
      "toneStrength",
      "chromaStrength",
      "neutralProtection",
    ] as const) {
      const input = $<HTMLInputElement>("#" + key, host);
      input.disabled = s.loading.reference || !s.reference;
      input.title = s.reference ? "" : "导入参考照片后可调整配方";
      if (document.activeElement !== input)
        input.value = String(Math.round(s.options[key] * 100));
        syncControlField(input);
      $("#out-" + key, host).textContent = Math.round(
        s.options[key] * 100,
      ).toString();
    }
    generate.disabled = !canGenerate;
    if (pending) generate.setAttribute("aria-disabled", "true");
    else generate.removeAttribute("aria-disabled");
    if (s.busy) generate.setAttribute("aria-busy", "true");
    else generate.removeAttribute("aria-busy");
    generate.dataset.state = s.busy
      ? "loading"
      : matchError && canGenerate
        ? "error"
        : s.result
          ? "success"
          : "ready";
    generate.innerHTML = s.busy
      ? '正在仿色… <span class="small-spinner"></span>'
      : matchError && canGenerate
        ? `重试仿色 ${controlIcon("right", true)}`
        : s.result
          ? `更新仿色 ${controlIcon("right", true)}`
          : `生成仿色 ${controlIcon("right", true)}`;
    const saveButton = $<HTMLButtonElement>("#save-project", host);
    saveButton.disabled =
      pending ||
      (!s.source && !s.id) ||
      saveState === "loading" ||
      (!s.dirty && !!s.id && saveState !== "error");
    if (saveState === "loading") saveButton.setAttribute("aria-busy", "true");
    else saveButton.removeAttribute("aria-busy");
    if (saveState === "loading" || saveState === "error")
      saveButton.dataset.state = saveState;
    else saveButton.removeAttribute("data-state");
    saveButton.innerHTML =
      saveState === "loading"
        ? '保存中… <span class="small-spinner"></span>'
        : saveState === "error"
          ? "保存失败 <span>!</span>"
          : `保存项目 ${controlIcon("right", true)}`;
    $<HTMLButtonElement>("#download-lut", host).disabled =
      !s.cube || pending || s.stale;
    $<HTMLButtonElement>("#download-preview", host).disabled =
      !s.result || pending || s.stale;
    $<HTMLButtonElement>("#download-report", host).disabled =
      !s.parameters || !s.cube || pending || s.stale;
    $<HTMLButtonElement>("#ps-guide", host).disabled =
      s.stale || pending || (s.needsManualGenerate && !s.cube);
    const guideLabel = s.psOperationGuide ? `继续图层操作 · ${s.psOperationGuide.progress.completed.length}/${s.psOperationGuide.recipe.layers.length} 层` : "图层操作指南";
    $<HTMLButtonElement>("#ps-guide", host).innerHTML = `<span>${guideLabel}</span>${controlIcon("right", true)}`;
    $<HTMLButtonElement>("#ps-guide", host).setAttribute("aria-label", guideLabel);
    const filmCraftUnavailable = matchError && s.engine === "filmcraft" && s.error.includes("FilmCraft: 组件缺失或无法读取");
    workError.textContent = filmCraftUnavailable
      ? "FilmCraft 组件无法读取。请修复 PARITONE 安装后重试，或切回默认仿色引擎。"
      : s.error;
    workErrorDetails.hidden = !filmCraftUnavailable;
    workErrorTechnical.textContent = filmCraftUnavailable ? s.error : "";
    if (!filmCraftUnavailable) workErrorDetails.open = false;
    workError.toggleAttribute("hidden", !s.error);
    const failedOpen = s.errorKind === "open" && !!s.error;
    openRecovery.hidden = !failedOpen;
    $<HTMLButtonElement>("#retry-open-project", openRecovery).disabled = !s.failedProjectId;
    if (failedOpen) $("#save-state", host).textContent = "打开失败";
    if (failedOpen && !openFailed) workError.focus();
    openFailed = failedOpen;
    $<HTMLSelectElement>("#storage-mode", host).value = s.mode;
    if (!s.reference || s.loading.reference) {
      lastRef = "";
      paletteState = s.loading.reference ? "sampling" : "empty";
    }
    if (s.reference && !s.loading.reference && lastRef !== s.reference.url) {
      paletteState = "sampling";
      lastRef = s.reference.url;
      const url = lastRef;
      void sampleImageColors(url, true)
        .then((colors) => {
          if (signal.aborted || lastRef !== url || !session.state.reference)
            return;
          paletteState = "ready";
          paintPalette();
          host.querySelectorAll<HTMLElement>(".palette i").forEach((el, i) => {
            el.style.background = colors[i];
            el.title = colors[i];
          });
          if (colors[2])
            referenceSlot.style.setProperty("--reference-surface", colors[2]);
        })
        .catch(() => {
          if (signal.aborted || lastRef !== url) return;
          paletteState = "error";
          paintPalette();
        });
    }
    paintPalette();
    display();
    if (pending && !wasPending && focusWasGenerate) {
      processing.querySelector<HTMLButtonElement>(".pill")?.focus();
    } else if (!pending && wasPending && focusWasProcessing) {
      if (!generate.disabled) generate.focus();
    }
    wasPending = pending;
  }
  const previewModes=$(".preview-tools .segmented",host);
  const disposeTools = mountWorkspaceTools(host, session);
  const disposeCompareSelection = bindLiquidSelection(previewModes, "compare");
  const disposeRecipeSelection = bindLiquidSelection($(".recipe-tabs", host), "recipe");
  const disposeIntentSelection = bindLiquidSelection($(".intent-switch", host), "intent");
  let computeTimer = 0;
  engineSelect.addEventListener("change", () => {
    const next = engineSelect.value === "filmcraft" ? "filmcraft" : "paritone";
    if (next === session.state.engine) return;
    clearTimeout(computeTimer);
    position = 50;
    slider.value = "50";
    mode = "split";
    host.querySelectorAll<HTMLElement>("[data-mode]").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.mode === mode));
    });
    session.setEngine(next);
  }, { signal });
  const unsubscribe = session.subscribe(paint);
  host.querySelectorAll<HTMLElement>("[data-pick]").forEach((b) =>
    b.addEventListener(
      "click",
      () => {
        $<HTMLInputElement>("#" + b.dataset.pick + "-file", host).click();
      },
      { signal },
    ),
  );
  async function importFile(slot: Slot, file?: File) {
    if (file) await session.import(slot, file, file.name);
  }
  for (const slot of ["source", "reference"] as const) {
    on("#" + slot + "-file", "change", () => {
      const input = $<HTMLInputElement>("#" + slot + "-file", host);
      void importFile(slot, input.files?.[0]);
      input.value = "";
    });
    const zone = slot === "source" ? stage : $(".reference-slot", host);
    zone.addEventListener(
      "dragover",
      (e) => {
        e.preventDefault();
        zone.classList.add("dragover");
      },
      { signal },
    );
    zone.addEventListener(
      "dragleave",
      () => zone.classList.remove("dragover"),
      { signal },
    );
    zone.addEventListener(
      "drop",
      (e) => {
        e.preventDefault();
        zone.classList.remove("dragover");
        void importFile(slot, (e as DragEvent).dataTransfer?.files[0]);
      },
      { signal },
    );
  }
  const projectName = $<HTMLInputElement>("#project-name", host);
  // Paint keeps a focused value intact, including the IME composition and caret.
  // The session must still see edits before save shortcuts or leave protection.
  on("#project-name", "input", () => session.rename(projectName.value));
  on("#project-name", "compositionend", () => session.rename(projectName.value));
  on("#project-name", "change", () => {
    session.rename(projectName.value);
    projectName.value = session.state.name;
  });
  on("#storage-mode", "change", () =>
    session.setMode(
      $<HTMLSelectElement>("#storage-mode", host).value as
        "managed" | "reference",
    ),
  );
  on("#compare-slider", "input", () => {
    position = +slider.value;
    display();
  });
  host.querySelectorAll<HTMLElement>("[data-mode]").forEach((b) =>
    b.addEventListener(
      "click",
      () => {
        mode = b.dataset.mode!;
        host
          .querySelectorAll("[data-mode]")
          .forEach((a) => a.setAttribute("aria-pressed", String(a === b)));
        display();
      },
      { signal },
    ),
  );
  host.querySelectorAll<HTMLButtonElement>("[data-intent]").forEach((button) =>
    button.addEventListener(
      "click",
      () => {
        const intent = button.dataset.intent === "natural" ? "natural" : "palette";
        if (intent === session.state.options.intent) return;
        session.setOptions({ intent });
        clearTimeout(computeTimer);
        computeTimer = window.setTimeout(() => {
          if (session.state.source && session.state.reference)
            void session.match();
        }, 250);
      },
      { signal },
    ),
  );
  for (const key of [
    "styleStrength",
    "toneStrength",
    "chromaStrength",
    "neutralProtection",
  ] as const) {
    on("#" + key, "input", () => {
      $("#out-" + key, host).textContent = $<HTMLInputElement>(
        "#" + key,
        host,
      ).value;
    });
    on("#" + key, "change", () => {
      session.setOptions({
        [key]: +$<HTMLInputElement>("#" + key, host).value / 100,
      } as Partial<Settings>);
      clearTimeout(computeTimer);
      computeTimer = window.setTimeout(() => {
        if (session.state.source && session.state.reference)
          void session.match();
      }, 250);
    });
  }
  on("#generate", "click", () => {
    if (
      session.state.busy ||
      session.state.loading.source ||
      session.state.loading.reference
    )
      return;
    void session
      .match(session.state.reference ? undefined : session.state.cube, true)
      .catch(() => {});
  });
  on("#save-project", "click", () => {
    saveState = "loading";
    paint(session.state);
    void actions
      .save()
      .then(() => {
        if (disposed) return;
        saveState = "success";
        paint(session.state);
      })
      .catch(() => {
        if (disposed) return;
        saveState = "error";
        paint(session.state);
      });
  });
  on("#view-3d", "click", () => actions.viewer());
  on("#ps-guide", "click", () => actions.guide());
  on("#focus-photo", "click", () => {
    host.classList.toggle("photo-focus");
    $("#focus-photo", host).setAttribute(
      "aria-pressed",
      String(host.classList.contains("photo-focus")),
    );
    $("#focus-photo", host).textContent = host.classList.contains("photo-focus")
      ? "退出专注查看 ↙"
      : "专注查看 →";
  });
  for (const [selector, kind] of [
    ["#download-lut", "cube"],
    ["#download-preview", "preview"],
    ["#download-report", "report"],
  ] as const)
    on(selector, "click", () => {
      const button = $<HTMLButtonElement>(selector, host);
      downloadWithFeedback(button, () => session.download(kind), signal);
    });
  return () => {
    if (disposed) return;
    disposed = true;
    clearTimeout(computeTimer);
    previewResize.disconnect();
    disposeCompareSelection();
    disposeRecipeSelection();
    disposeIntentSelection();
    disposeTools();
    abort.abort();
    unsubscribe();
    host.classList.remove("photo-focus", "photo-labels-hidden");
    delete host.dataset.photoBackground;
  };
}
