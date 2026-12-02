import { syncControlField } from "./control-fields";
import { controlIcon } from "./control-icons";
import { $, notify } from "./dom";
import { MatchSession } from "./session";
import { formatMatchDetails } from "../core/color/diagnostic-report";
import { diagnosticSummary } from "./diagnostic-summary";
import { exportFailureMessage } from "./presentation-state";
import { summarizeTransfer } from "./transfer-summary";
import { mountRecipeSlots } from "./workspace-recipe-slots";

export function mountWorkspaceTools(host: HTMLElement, session: MatchSession) {
  const abort = new AbortController(),
    signal = abort.signal;
  const photoNames = document.createElement("dialog");
  photoNames.className = "recipe-dialog photo-names-dialog";
  photoNames.setAttribute("aria-labelledby", "photo-names-title");
  photoNames.innerHTML = `<header class="detail-head"><h2 id="photo-names-title">照片文件信息</h2><button class="close-button" type="button" aria-label="关闭照片文件信息">${controlIcon("close", true)}</button></header><div class="dialog-content"><dl><dt>原图</dt><dd id="photo-source-full-name"></dd><dt>参考照片</dt><dd id="photo-reference-full-name"></dd></dl></div>`;
  host.append(photoNames);
  let photoNamesTrigger: HTMLButtonElement | null = null;
  for (const selector of ["#source-name", "#reference-name"]) {
    const original = $(selector, host);
    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.id = original.id;
    trigger.className = "text photo-name-trigger";
    trigger.setAttribute("aria-haspopup", "dialog");
    trigger.addEventListener("click", () => {
      photoNamesTrigger = trigger;
      photoNames.showModal();
    }, { signal });
    original.replaceWith(trigger);
  }
  $(".close-button", photoNames).addEventListener("click", () => photoNames.close(), { signal });
  photoNames.addEventListener("close", () => { if (photoNamesTrigger?.isConnected) photoNamesTrigger.focus(); }, { signal });
  const rawButtons=(["source","reference"] as const).map(slot=>{
    const button=document.createElement("button"); button.type="button"; button.className="pill compact secondary";
    button.dataset.rawSlot=slot; button.setAttribute("aria-haspopup","dialog");
    button.textContent=slot==="source" ? "RAW 原图显影" : "RAW 参考显影";
    $(slot==="source" ? ".source-strip" : ".reference-caption",host).append(button);
    button.addEventListener("click",()=>{void import("./raw-editor.ts").then(m=>{if(!signal.aborted)m.openRawEditor(host,session,slot,button);});},{signal});
    return button;
  });
  const history = document.createElement("div");
  history.className = "workspace-history";
  history.setAttribute("role", "group");
  history.setAttribute("aria-label", "配方调整历史");
  history.innerHTML = `<button type="button" class="pill compact secondary" data-tool="undo" aria-label="撤销" aria-keyshortcuts="Control+Z Meta+Z" title="撤销（Ctrl+Z）">${controlIcon("undo")}</button><button type="button" class="pill compact secondary" data-tool="redo" aria-label="重做" aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z" title="重做（Ctrl+Shift+Z）">${controlIcon("redo")}</button>`;
  $(".project-name", host).after(history);
  const undoButton = $<HTMLButtonElement>('[data-tool="undo"]', history);
  const redoButton = $<HTMLButtonElement>('[data-tool="redo"]', history);
  const recipeTools=$(".recipe-tools",host);
  const recipeSlots = mountRecipeSlots(recipeTools, session, compute, signal);
  const defaults = document.createElement("button");
  defaults.type = "button";
  defaults.className = "text-button text";
  defaults.dataset.tool = "defaults";
  defaults.textContent = "重置配方";
  recipeTools.append(defaults);
  const detailButton = document.createElement("button");
  detailButton.type = "button";
  detailButton.className = "pill compact secondary";
  detailButton.dataset.tool = "detail";
  detailButton.setAttribute("aria-haspopup", "dialog");
  detailButton.innerHTML = `100% 细节 ${controlIcon("external", true)}`;
  const viewingButton = $<HTMLButtonElement>("#viewing-options", host);
  viewingButton.before(detailButton);
  const advanced = document.createElement("details");
  advanced.className = "professional-options";
  advanced.innerHTML =
    `<summary>专业参数与照片信息</summary><label class="parameter" for="warm-protection">暖色范围保护 <output id="warm-value">0</output><input id="warm-protection" aria-label="暖色范围保护" type="range" min="0" max="100" value="0"></label><p>连续保护相似暖色，包含暖色物体；不识别人脸。</p><button class="pill compact secondary" id="select-region">选择参考区域 ${controlIcon("external", true)}</button><button class="text" id="clear-region">使用整张参考</button><p id="region-status"></p><p id="photo-info"></p><p id="match-diagnostics"></p><details id="match-detail-panel"><summary>查看色族与色域诊断</summary><p id="match-detail-stale"></p><pre id="match-detail-text"></pre></details>`;
  const toneReferenceControl = document.createElement("label");
  const summary = document.createElement("div");
  summary.id = "match-detail-summary";
  $("#match-detail-text", advanced).before(summary);
  const rawDetail = document.createElement("details");
  rawDetail.innerHTML = '<summary>完整技术数据</summary><button type="button" class="text" id="copy-diagnostics">复制完整诊断</button>';
  rawDetail.append($("#match-detail-text", advanced));
  summary.after(rawDetail);
  $("#copy-diagnostics", advanced).addEventListener("click", () => {
    void navigator.clipboard.writeText($("#match-detail-text", advanced).textContent ?? "").then(() => notify("完整诊断已复制"), () => notify("复制失败，请在技术数据中选择文本复制"));
  }, {signal});
  toneReferenceControl.className = "tone-reference-option";
  toneReferenceControl.innerHTML = '<input id="whole-reference-tone" type="checkbox">明暗参考整张照片，色彩参考所选区域';
  $("#region-status", advanced).before(toneReferenceControl);
  $(".parameter-list", host).after(advanced);
  // What the fit achieved, next to the controls that change it.
  const transferNote = document.createElement("p");
  transferNote.id = "transfer-note";
  transferNote.className = "transfer-note";
  transferNote.setAttribute("role", "status");
  transferNote.hidden = true;
  $(".parameter-list", host).append(transferNote);
  const original = document.createElement("details");
  original.className = "original-export";
  original.innerHTML =
    `<summary>原尺寸成片导出</summary><label>内容 <select id="original-content" aria-label="导出内容"><option value="match">当前仿色结果</option><option value="develop">仅 RAW 显影 · 不含 LUT</option></select></label><label>格式 <select id="original-format" aria-label="成片格式"><option value="jpeg">JPEG · sRGB 8 位 · 质量 95</option><option value="png">PNG · sRGB 8 位 · 无损</option><option value="tiff">TIFF · sRGB 16 位 · LZW</option></select></label><button data-glass-variant="merge" class="pill secondary" id="original-export">导出原尺寸照片 ${controlIcon("down", true)}</button><button class="text" id="cancel-export" hidden>取消导出</button><p id="export-progress" role="status"></p><details id="export-error-details" hidden><summary>技术详情</summary><pre id="export-error-technical"></pre></details>`;
  $(".export-block", host).append(original);
  const cancel = document.createElement("button");
  cancel.className = "pill secondary";
  cancel.textContent = "取消计算";
  cancel.addEventListener("click", () => session.cancel(), { signal });
  $(".processing", host).append(cancel);
  const dialogs = new Set<HTMLDialogElement>();
  dialogs.add(photoNames);
  // Each task gets its own panel. No independently scrolling recipe column.
  function taskDialog(content: HTMLElement, title: string, id: string) {
    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "text recipe-option";
    trigger.id = `open-${id}`;
    trigger.innerHTML = title + controlIcon("external", true);
    trigger.setAttribute("aria-haspopup", "dialog");
    const dialog = document.createElement("dialog");
    dialog.className = "recipe-dialog";
    dialog.id = id;
    dialog.setAttribute("aria-labelledby", `${id}-title`);
    dialog.innerHTML = `<header class="detail-head"><h2 id="${id}-title">${title}</h2><button class="close-button" aria-label="关闭${title}" type="button">${controlIcon("close", true)}</button></header><div class="dialog-content"></div>`;
    content.replaceWith(trigger);
    $(".dialog-content", dialog).append(content);
    if (content instanceof HTMLDetailsElement) {
      content.open = true;
      content.querySelector("summary")!.hidden = true;
    }
    host.append(dialog);
    dialogs.add(dialog);
    trigger.addEventListener("click", () => dialog.showModal(), { signal });
    $(".close-button", dialog).addEventListener("click", () => dialog.close(), { signal });
    dialog.addEventListener("close", () => { if (trigger.isConnected) trigger.focus(); }, { signal });
    return trigger;
  }
  taskDialog(advanced, "专业参数与照片信息", "recipe-advanced");
  taskDialog(original, "原尺寸成片导出", "recipe-original");
  taskDialog($(".storage-option", host), "项目保存方式", "recipe-storage");
  const tabs=$(".recipe-tabs",host), panels=$(".recipe-panels",host);
  function selectTask(id: string, focus = false) {
    for (const tab of tabs.querySelectorAll<HTMLButtonElement>("[role=tab]")) {
      const selected = tab.dataset.recipeTab === id;
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
      $("#" + tab.getAttribute("aria-controls"), panels).hidden = !selected;
      if (selected && focus) tab.focus();
    }
  }
  let taskChosen = false;
  function chooseTask(id: string, focus = false) {
    taskChosen = true;
    selectTask(id, focus);
  }
  tabs.addEventListener("click", (ev) => {
    const tab = (ev.target as Element).closest<HTMLElement>("[data-recipe-tab]");
    if (tab) chooseTask(tab.dataset.recipeTab!);
  }, { signal });
  tabs.addEventListener("keydown", (ev) => {
    const buttons = [...tabs.querySelectorAll<HTMLButtonElement>("[role=tab]")];
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = ev.key === "ArrowRight" ? (index + 1) % buttons.length
      : ev.key === "ArrowLeft" ? (index + buttons.length - 1) % buttons.length
      : ev.key === "Home" ? 0 : ev.key === "End" ? buttons.length - 1 : -1;
    if (next >= 0) { ev.preventDefault(); chooseTask(buttons[next].dataset.recipeTab!, true); }
  }, { signal });
  selectTask(session.state.result ? "adjust" : "reference");
  // The workspace mounts before a saved project finishes opening, so the
  // result may arrive after the initial tab choice. Follow it once, unless the
  // user has already picked a task themselves.
  let tabSynced = Boolean(session.state.result);
  const tabSync = session.subscribe((state) => {
    if (!tabSynced && !taskChosen && state.result) {
      tabSynced = true;
      selectTask("adjust");
    }
  });
  let timer = 0,
    exporting = false;
  let exportId = "";
  let cancelledExportId = "";
  function compute() {
    clearTimeout(timer);
    if (session.state.source?.raw || session.state.reference?.raw) return;
    timer = window.setTimeout(() => {
      if (session.state.source && session.state.reference) void session.match();
    }, 250);
  }
  async function changeHistory(redo: boolean) {
    if (redo ? !session.canRedo : !session.canUndo) return;
    const button = redo ? redoButton : undoButton;
    const other = redo ? undoButton : redoButton;
    const wasFocused = document.activeElement === button;
    if (!await (redo ? session.redo() : session.undo())) return;
    if (wasFocused && button.disabled) (other.disabled ? $("#project-name", host) : other).focus({ preventScroll: true });
    compute();
  }
  undoButton.addEventListener("click", () => changeHistory(false), { signal });
  redoButton.addEventListener("click", () => changeHistory(true), { signal });
  defaults.addEventListener("click", () => {
    if (session.optionsAreDefault) return;
    session.resetOptions();
    recipeSlots.trigger.focus({ preventScroll: true });
    compute();
  }, { signal });
  detailButton.addEventListener("click", () => { void detail(); }, { signal });
  $("#warm-protection", host).addEventListener(
    "input",
    () => {
      $("#warm-value", host).textContent = $<HTMLInputElement>(
        "#warm-protection",
        host,
      ).value;
    },
    { signal },
  );
  $("#warm-protection", host).addEventListener(
    "change",
    () => {
      session.setOptions({
        warmProtection:
          +$<HTMLInputElement>("#warm-protection", host).value / 100,
      });
      compute();
    },
    { signal },
  );
  $("#clear-region", host).addEventListener(
    "click",
    () => {
      session.setOptions({ referenceRegion: null });
      compute();
    },
    { signal },
  );
  $("#whole-reference-tone", host).addEventListener("change", () => {
    session.setOptions({ toneUsesWholeReference: $<HTMLInputElement>("#whole-reference-tone", host).checked });
    compute();
  }, { signal });
  $("#select-region", host).addEventListener(
    "click",
    () => void selectRegion(),
    { signal },
  );
  $("#original-export", host).addEventListener(
    "click",
    async () => {
      if (exporting) return;
      const developOnly=$<HTMLSelectElement>("#original-content",host).value==="develop";
      const current=session.state;
      if (current.loading.source || current.loading.reference || current.busy || !current.source?.mediaId || (developOnly ? !current.source.raw : current.stale || !current.cube)) return;
      exporting = true;
      const exportButton = $<HTMLButtonElement>("#original-export", host);
      exportButton.setAttribute("aria-busy", "true");
      exportButton.dataset.state = "loading";
      exportId = crypto.randomUUID();
      const errorDetails = $<HTMLDetailsElement>("#export-error-details", host);
      errorDetails.hidden = true;
      errorDetails.open = false;
      $("#export-error-technical", host).textContent = "";
      paint();
      $("#export-progress", host).textContent = "正在准备、应用配方并编码…";
      $("#cancel-export", host).hidden = false;
      try {
        const s = session.state;
        const r = await window.paritoneDesktopHost!.image!({
          action: "export",
          format: $<HTMLSelectElement>("#original-format", host).value,
          name: s.name,
          mediaId: s.source?.developedMediaId ?? s.source?.mediaId,
          developOnly,
          cube: s.cube,
          requestId: exportId,
        });
        $("#export-progress", host).textContent = r.cancelled
          ? "已取消"
          : "照片已导出";
        exportButton.dataset.state = r.cancelled ? "ready" : "success";
      } catch (e) {
        if(cancelledExportId === exportId && /(?:任务已取消|导出已取消)$/.test(String(e))) {
          exportButton.dataset.state = "ready";
          $("#export-progress", host).textContent = "已取消";
          return;
        }
        exportButton.dataset.state = "error";
        $("#export-progress", host).textContent = exportFailureMessage(e);
        $("#export-error-technical", host).textContent = String(e);
        errorDetails.hidden = false;
      } finally {
        exporting = false;
        exportButton.removeAttribute("aria-busy");
        $("#cancel-export", host).hidden = true;
        paint();
      }
    },
    { signal },
  );
  $("#cancel-export", host).addEventListener(
    "click",
    () => {
      cancelledExportId = exportId;
      void window.paritoneDesktopHost?.image?.({
        action: "cancel",
        requestId: exportId,
      });
    },
    { signal },
  );
  const offProgress = window.paritoneDesktopHost?.onProgress?.((p) => {
    if (p.requestId === exportId && !signal.aborted)
      $("#export-progress", host).textContent =
        `${({ decode: "读取原图", transform: "应用色彩配方", encode: "编码成片" } as Record<string, string>)[p.stage] ?? p.stage} · ${p.percent}%`;
  });
  let temporarilyOriginal = false;
  document.addEventListener(
    "keydown",
    (ev) => {
      if (
        (ev.ctrlKey || ev.metaKey) &&
        ev.key.toLowerCase() === "z" &&
        !(ev.target as Element).matches(
          "input,textarea,select,[contenteditable]",
        )
      ) {
        ev.preventDefault();
        if (!recipeSlots.isOpen()) changeHistory(ev.shiftKey);
        return;
      }
      if (
        ev.key !== "\\" ||
        ev.repeat ||
        (ev.target as Element).matches("input,textarea,select") ||
        document.querySelector("dialog[open]") || recipeSlots.isOpen()
      )
        return;
      temporarilyOriginal = true;
      $<HTMLImageElement>("#source-image", host).style.clipPath = "inset(0)";
    },
    { signal },
  );
  function restore() {
    if (temporarilyOriginal) {
      temporarilyOriginal = false;
      $("#compare-slider", host).dispatchEvent(new Event("input"));
    }
  }
  document.addEventListener(
    "keyup",
    (ev) => {
      if (ev.key === "\\") restore();
    },
    { signal },
  );
  window.addEventListener("blur", restore, { signal });
  function paint() {
    const s = session.state;
    for(const b of rawButtons) {const slot=b.dataset.rawSlot as "source"|"reference";b.hidden=!s[slot]?.raw;b.disabled=s.loading[slot];}
    $("#photo-source-full-name", photoNames).textContent = s.source?.name ?? "尚未导入原图";
    $("#photo-reference-full-name", photoNames).textContent = s.reference?.name ?? "尚未导入参考照片";
    recipeSlots.update(s);
    undoButton.disabled = !session.canUndo;
    redoButton.disabled = !session.canRedo;
    defaults.disabled = session.optionsAreDefault;
    defaults.title = session.optionsAreDefault ? "当前参数已是默认值" : "将配方参数恢复为默认值，不移除照片";
    detailButton.disabled = !s.source || !s.cube || s.stale;
    $(".draft-status", host).textContent = s.draftStatus;
    const warm = $<HTMLInputElement>("#warm-protection", host);
    if (document.activeElement !== warm)
      warm.value = String(Math.round(s.options.warmProtection * 100));
      syncControlField(warm);
    $("#warm-value", host).textContent = warm.value;
    $("#region-status", host).textContent = s.options.referenceRegion
      ? s.options.toneUsesWholeReference ? "色彩参考选区，明暗参考整张照片" : "色彩和明暗均参考选区"
      : "当前使用完整参考照片";
    const wholeTone = $<HTMLInputElement>("#whole-reference-tone", host);
    wholeTone.checked = s.options.toneUsesWholeReference;
    wholeTone.disabled = !s.options.referenceRegion;
    $("#photo-info", host).textContent = [
      ["原图", s.source],
      ["参考", s.reference],
    ]
      .map(([label, p]) =>
        typeof p === "object" && p
          ? `${label}：${p.width} × ${p.height} · ${p.bitDepth ?? 8} 位输入 · ${p.profile ?? "sRGB 浏览器预览"}`
          : "",
      )
      .join("；");
    // A stale result describes the previous recipe, so its summary is hidden
    // until the fit is refreshed.
    const transfer = summarizeTransfer(s.stale || s.busy ? null : s.parameters);
    const note = $("#transfer-note", host);
    note.textContent = [transfer.line, transfer.advice].filter(Boolean).join(" ");
    note.hidden = !transfer.line;
    note.dataset.state = transfer.weak ? "weak" : "ok";
    // The short layout has no room for the note; the same text rides on the
    // intent switch as its accessible description.
    const group = host.querySelector<HTMLElement>(".intent-switch");
    if (group) {
      if (transfer.line) group.setAttribute("aria-describedby", "transfer-note");
      else group.removeAttribute("aria-describedby");
    }
    // Where the note is hidden for height, the label carries it as a tooltip.
    const label = host.querySelector<HTMLElement>("#intent-label");
    if (label) label.title = note.textContent ?? "";
    const d = s.parameters?.diagnostics;
    $("#match-diagnostics", host).textContent = d
      ? `参考有效样本 ${d.referenceSamples.toLocaleString()} · 中性像素 ${(d.neutralShare * 100).toFixed(1)}% · 明度跨度 原图 ${d.sourceSpan.toFixed(1)} / 参考 ${d.referenceSpan.toFixed(1)}`
      : "";
    const details = s.parameters?.matchDetails;
    const measurements = s.parameters?.filmCraftMeasurements;
    summary.replaceChildren(...(details ? diagnosticSummary(details).map(row => {
      const block = document.createElement("section");
      const title = document.createElement("h3"); title.textContent = row.title;
      const text = document.createElement("p"); text.textContent = row.text;
      block.append(title,text); return block;
    }) : []));
    if (s.resultEngine) {
      const percent = (value: number) => `${(value * 100).toFixed(2)}%`;
      $("#match-diagnostics", host).textContent = measurements
        ? `FilmCraft · 可见原图样本 ${measurements.samples.toLocaleString()} · RGB 平均位移 ${percent(measurements.meanRgbShift)} · 亮度信号变化 ${percent(measurements.meanLumaChange)} · 近黑 ${percent(measurements.nearBlackBefore)} → ${percent(measurements.nearBlackAfter)} · 近白 ${percent(measurements.nearWhiteBefore)} → ${percent(measurements.nearWhiteAfter)}`
        : "FilmCraft · 未保存像素测量";
    } else if (s.cube && !details)
      $("#match-diagnostics", host).textContent += " 重新生成后可查看详细诊断。";
    if (s.cube) $("#match-diagnostics", host).textContent += s.resultRecipe
      ? ` 本结果的明暗关系：${Math.round(s.resultRecipe.toneStrength * 100)}%。`
      : " 生成配方未记录。";
    $("#match-detail-panel", host).toggleAttribute("hidden", !details);
    $("#match-detail-stale", host).textContent = s.stale ? "以下为上一次结果的诊断，更新仿色后会重新计算。" : "";
    $("#match-detail-text", host).textContent = details ? formatMatchDetails(details) : "";
    $<HTMLButtonElement>("#original-export", host).disabled =
      exporting || s.busy || s.loading.source || s.loading.reference || !s.source?.mediaId || ($<HTMLSelectElement>("#original-content",host).value==="develop" ? !s.source.raw : s.stale || !s.cube);
    if (!window.paritoneDesktopHost?.image)
      $("#export-progress", host).textContent =
        "原尺寸高精度导出请使用 PARITONE 桌面版";
  }
  $("#original-content",host).addEventListener("change",paint,{signal});
  const unsub = session.subscribe(paint);
  async function selectRegion() {
    const s = session.state;
    if (!s.reference) return notify("请先导入参考照片");
    const dialog = document.createElement("dialog");
    dialog.className = "region-dialog";
    dialog.innerHTML =
      '<h2>选择参考区域</h2><p>拖动框选；也可输入百分比调整。</p><div class="region-image"><img alt="参考选区" draggable="false"><div class="region-box"></div></div><div class="region-fields">' +
      ["x", "y", "width", "height"]
        .map(
          (k, i) =>
            `<label>${["左", "上", "宽", "高"][i]}<span class="field-unit"><input aria-label="${["左", "上", "宽", "高"][i]}（百分比）" data-region="${k}" type="number" min="0" max="100" value="${(s.options.referenceRegion?.[k as "x"] ?? (i > 1 ? 1 : 0)) * 100}"><span aria-hidden="true">%</span></span></label>`,
        )
        .join("") +
      '</div><button data-glass-variant="core" data-apply class="pill primary">使用选区</button><button data-close class="pill secondary">取消</button>';
    const regionHead = document.createElement("header");
    regionHead.className = "detail-head";
    regionHead.append($("h2", dialog));
    const regionClose = document.createElement("button");
    regionClose.className = "close-button";
    regionClose.setAttribute("aria-label", "关闭参考区域选择");
    regionClose.innerHTML = controlIcon("close");
    regionClose.addEventListener("click", () => dialog.close());
    regionHead.append(regionClose);
    const regionBody = document.createElement("div");
    regionBody.className = "dialog-content";
    regionBody.append($("p", dialog), $(".region-image", dialog), $(".region-fields", dialog));
    const regionActions = document.createElement("footer");
    regionActions.className = "detail-actions";
    regionActions.append($("[data-apply]", dialog), $("[data-close]", dialog));
    dialog.append(regionHead, regionBody, regionActions);
    dialog.setAttribute("aria-label", "选择参考区域");
    document.body.append(dialog);
    dialogs.add(dialog);
    $("img", dialog).setAttribute("src", s.reference.url);
    const zone = $(".region-image", dialog),
      box = $(".region-box", dialog);
    let start: { x: number; y: number } | null = null;
    function rect() {
      const values = Object.fromEntries(
        [...dialog.querySelectorAll<HTMLInputElement>("[data-region]")].map(
          (e) => [e.dataset.region!, +e.value / 100],
        ),
      );
      return values as { x: number; y: number; width: number; height: number };
    }
    function update() {
      const r = rect();
      Object.assign(box.style, {
        left: r.x * 100 + "%",
        top: r.y * 100 + "%",
        width: r.width * 100 + "%",
        height: r.height * 100 + "%",
      });
    }
    const regionError = document.createElement("p");
    regionError.id = "region-error";
    regionError.className = "inline-error";
    regionError.setAttribute("role", "alert");
    regionError.hidden = true;
    regionBody.append(regionError);
    const fields = [...dialog.querySelectorAll<HTMLInputElement>("[data-region]")];
    function validate(showErrors = true) {
      const r = rect();
      const errors = new Map<string, string>();
      for (const field of fields) {
        const key = field.dataset.region!;
        if (!field.value.trim() || !Number.isFinite(field.valueAsNumber))
          errors.set(key, "请输入有效百分比。");
        else if (field.valueAsNumber < 0 || field.valueAsNumber > 100)
          errors.set(key, "百分比须在 0–100 之间。");
        else if ((key === "width" || key === "height") && field.valueAsNumber === 0)
          errors.set(key, "宽和高须大于 0%。");
      }
      if (r.x + r.width > 1 + Number.EPSILON) {
        errors.set("x", "左边距加宽度不能超过 100%，请减小左边距或宽度。");
        errors.set("width", errors.get("x")!);
      }
      if (r.y + r.height > 1 + Number.EPSILON) {
        errors.set("y", "上边距加高度不能超过 100%，请减小上边距或高度。");
        errors.set("height", errors.get("y")!);
      }
      box.hidden = !!errors.size;
      if (!showErrors) return !errors.size;
      for (const field of fields) {
        if (errors.has(field.dataset.region!)) {
          field.setAttribute("aria-invalid", "true");
          field.setAttribute("aria-describedby", regionError.id);
        } else {
          field.removeAttribute("aria-invalid");
          field.removeAttribute("aria-describedby");
        }
      }
      regionError.textContent = [...new Set(errors.values())].join(" ");
      regionError.hidden = !errors.size;
      return !errors.size;
    }
    dialog.addEventListener("input", () => {
      update();
      validate(!regionError.hidden);
    });
    zone.addEventListener("pointerdown", (ev) => {
      const r = zone.getBoundingClientRect();
      start = {
        x: (ev.clientX - r.left) / r.width,
        y: (ev.clientY - r.top) / r.height,
      };
      zone.setPointerCapture(ev.pointerId);
    });
    zone.addEventListener("pointermove", (ev) => {
      if (!start) return;
      const r = zone.getBoundingClientRect(),
        x = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)),
        y = Math.max(0, Math.min(1, (ev.clientY - r.top) / r.height)),
        v = {
          x: Math.min(start.x, x),
          y: Math.min(start.y, y),
          width: Math.abs(x - start.x),
          height: Math.abs(y - start.y),
        };
      for (const [k, n] of Object.entries(v))
        $<HTMLInputElement>(`[data-region="${k}"]`, dialog).value = (
          n * 100
        ).toFixed(2);
      update();
      validate(!regionError.hidden);
    });
    zone.addEventListener("pointerup", () => {
      start = null;
    });
    $("[data-close]", dialog).addEventListener("click", () => dialog.close());
    $("[data-apply]", dialog).addEventListener("click", () => {
      const r = rect();
      if (!validate()) {
        fields.find(field => field.getAttribute("aria-invalid") === "true")?.focus();
        return;
      }
      session.setOptions({ referenceRegion: r });
      compute();
      dialog.close();
    });
    dialog.addEventListener(
      "close",
      () => {
        dialogs.delete(dialog);
        dialog.remove();
        if (!signal.aborted) $("#select-region", host).focus();
      },
      { once: true },
    );
    dialog.showModal();
    update();
  }
  async function detail() {
    const { identityLut, toCube } = await import("../core/color/match");
    const s = session.state;
    if (signal.aborted || !s.source || !s.cube || s.stale || document.querySelector(".detail-photo-dialog[open]")) return;
    const mediaId = s.source.developedMediaId ?? s.source.mediaId,
      cube = s.cube,
      photo = s.source;
    const dialog = document.createElement("dialog");
    dialog.className = "detail-photo-dialog";
    dialog.setAttribute("aria-labelledby", "detail-photo-title");
    dialog.dataset.photoBackground = host.dataset.photoBackground ?? "neutral";
    dialog.innerHTML =
      '<div class="detail-photo-toolbar"><h2 id="detail-photo-title">原尺寸细节</h2><label>缩放 <select aria-label="细节缩放"><option value=".25">25%</option><option value=".5">50%</option><option value="1" selected>100%</option><option value="2">200%</option><option value="4">400%</option></select></label><label>对比 <input type="range" min="0" max="100" value="50" aria-label="细节对比"></label><button class="pill secondary">关闭</button></div><div class="detail-photo-viewport"><div class="detail-photo-surface"><img class="detail-result" alt="原尺寸结果"><img class="detail-source" alt="原尺寸原图"></div></div><p role="status">读取原始像素…</p>';
    const modeLabel = document.createElement("label");
    modeLabel.innerHTML = '预览 <select aria-label="细节预览模式"><option value="source">01 原图</option><option value="split">01 原图 / 03 结果</option><option value="result">03 仿色结果</option></select>';
    const detailMode = $<HTMLSelectElement>("select", modeLabel);
    detailMode.value = host.querySelector<HTMLElement>('.preview-tools [data-mode][aria-pressed="true"]')?.dataset.mode ?? "split";
    $(".detail-photo-toolbar button", dialog).before(modeLabel);
    const compareSlider = $<HTMLInputElement>('input[type="range"]', dialog);
    compareSlider.value = $<HTMLInputElement>("#compare-slider", host).value;
    syncControlField(compareSlider);
    const paintDetailMode = () => {
      const mode = detailMode.value;
      $(".detail-source", dialog).hidden = mode === "result";
      $(".detail-result", dialog).hidden = mode === "source";
      $(".detail-source", dialog).style.clipPath = mode === "source" ? "none" : `inset(0 ${100 - +compareSlider.value}% 0 0)`;
      compareSlider.closest("label")!.hidden = mode !== "split";
      viewport.setAttribute("aria-label", `${detailMode.selectedOptions[0].textContent}，原尺寸细节，方向键平移`);
    };
    document.body.append(dialog);
    dialogs.add(dialog);
    const viewport = $(".detail-photo-viewport", dialog),
      surface = $(".detail-photo-surface", dialog);
    let x = photo.width / 2,
      y = photo.height / 2,
      zoom = 1,
      token = 0,
      urls: string[] = [];
    const requestIds = new Set<string>();
    async function load() {
      const current = ++token;
      const edge = 1024;
      const r = {
        x: Math.max(0, Math.min(photo.width - edge, Math.round(x - edge / 2))),
        y: Math.max(0, Math.min(photo.height - edge, Math.round(y - edge / 2))),
        width: Math.min(edge, photo.width),
        height: Math.min(edge, photo.height),
      };
      try {
        let bytes: Uint8Array[] = [];
        if (mediaId && window.paritoneDesktopHost?.image) {
          const ids = [crypto.randomUUID(), crypto.randomUUID()];
          ids.forEach((id) => requestIds.add(id));
          const result = await Promise.all(
            ids.map((id, i) =>
              window.paritoneDesktopHost!.image!({
                action: "region",
                requestId: id,
                mediaId,
                cube: i ? toCube(identityLut(2)) : cube,
                region: r,
              }),
            ),
          );
          ids.forEach((id) => requestIds.delete(id));
          bytes = result.map((r) => r.bytes);
        } else {
          const { fromCube, applyLut } = await import("../core/color/match");
          const bitmap = await createImageBitmap(photo.blob);
          const c = document.createElement("canvas");
          c.width = r.width;
          c.height = r.height;
          const ctx = c.getContext("2d")!;
          ctx.drawImage(bitmap, -r.x, -r.y);
          bitmap.close();
          const input = ctx.getImageData(0, 0, r.width, r.height);
          const before = await new Promise<Blob>((res) =>
            c.toBlob((b) => res(b!)),
          );
          const lut = fromCube(cube)!;
          for (let i = 0; i < input.data.length; i += 4) {
            const v = applyLut(
              lut,
              input.data[i] / 255,
              input.data[i + 1] / 255,
              input.data[i + 2] / 255,
            );
            input.data[i] = v.r * 255;
            input.data[i + 1] = v.g * 255;
            input.data[i + 2] = v.b * 255;
          }
          ctx.putImageData(input, 0, 0);
          const after = await new Promise<Blob>((res) =>
            c.toBlob((b) => res(b!)),
          );
          bytes = [
            new Uint8Array(await after.arrayBuffer()),
            new Uint8Array(await before.arrayBuffer()),
          ];
        }
        if (current !== token || !dialog.open) return;
        urls.forEach(URL.revokeObjectURL);
        urls = bytes.map((b) =>
          URL.createObjectURL(
            new Blob([new Uint8Array(b)], { type: "image/png" }),
          ),
        );
        $<HTMLImageElement>(".detail-result", dialog).src = urls[0];
        $<HTMLImageElement>(".detail-source", dialog).src = urls[1];
        const scale = zoom / devicePixelRatio;
        surface.style.width = r.width * scale + "px";
        surface.style.height = r.height * scale + "px";
        $("p", dialog).textContent =
          `区域 ${r.x}, ${r.y} · ${r.width} × ${r.height} 原始像素 · 拖动平移`;
        viewport.scrollLeft = (surface.clientWidth - viewport.clientWidth) / 2;
        viewport.scrollTop = (surface.clientHeight - viewport.clientHeight) / 2;
      } catch (e) {
        if (dialog.open) $("p", dialog).textContent = String(e);
      }
    }
    let pointer: { x: number; y: number } | null = null;
    viewport.tabIndex = 0;
    viewport.setAttribute("aria-label", "原尺寸细节，方向键平移");
    viewport.addEventListener("keydown", (ev) => {
      if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(ev.key))
        return;
      ev.preventDefault();
      const step = ev.shiftKey ? 512 : 128;
      x = Math.max(
        0,
        Math.min(
          photo.width,
          x +
            (ev.key === "ArrowLeft"
              ? -step
              : ev.key === "ArrowRight"
                ? step
                : 0),
        ),
      );
      y = Math.max(
        0,
        Math.min(
          photo.height,
          y +
            (ev.key === "ArrowUp" ? -step : ev.key === "ArrowDown" ? step : 0),
        ),
      );
      void load();
    });
    viewport.addEventListener("pointerdown", (e) => {
      pointer = { x: e.clientX, y: e.clientY };
      viewport.setPointerCapture(e.pointerId);
    });
    viewport.addEventListener("pointerup", (e) => {
      if (!pointer) return;
      x = Math.max(
        0,
        Math.min(
          photo.width,
          x - ((e.clientX - pointer.x) * devicePixelRatio) / zoom,
        ),
      );
      y = Math.max(
        0,
        Math.min(
          photo.height,
          y - ((e.clientY - pointer.y) * devicePixelRatio) / zoom,
        ),
      );
      pointer = null;
      void load();
    });
    $('select[aria-label="细节缩放"]', dialog).addEventListener("change", () => {
      zoom = +$<HTMLSelectElement>('select[aria-label="细节缩放"]', dialog).value;
      void load();
    });
    compareSlider.addEventListener("input", paintDetailMode);
    detailMode.addEventListener("change", paintDetailMode);
    $("button", dialog).addEventListener("click", () => dialog.close());
    dialog.addEventListener(
      "close",
      () => {
        token++;
        urls.forEach(URL.revokeObjectURL);
        for (const requestId of requestIds)
          void window.paritoneDesktopHost?.image?.({
            action: "cancel",
            requestId,
          });
        dialogs.delete(dialog);
        dialog.remove();
        if (!signal.aborted && detailButton.isConnected) (detailButton.disabled ? viewingButton : detailButton).focus({ preventScroll: true });
      },
      { once: true },
    );
    dialog.tabIndex = -1;
    dialog.showModal();
    dialog.focus();
    paintDetailMode();
    void load();
  }
  return () => {
    clearTimeout(timer);
    for (const d of dialogs) d.close();
    host.querySelectorAll<HTMLDialogElement>(".raw-editor").forEach(d=>d.close());
    if (exportId)
      void window.paritoneDesktopHost?.image?.({
        action: "cancel",
        requestId: exportId,
      });
    abort.abort();
    offProgress?.();
    unsub();
    tabSync();
  };
}
