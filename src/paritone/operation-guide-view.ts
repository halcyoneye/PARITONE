import { controlIcon } from "./control-icons";
import { brandArt } from "./brand-art";
import { guideCalibrationReadFailure, guideLayerDisplayName } from "./presentation-state.ts";
import { openPhotoCompare } from "./photo-compare-dialog.ts";
import { escapeHtml as e } from "./dom.ts";
import { currentExecution } from "../core/ps-guide/progress.ts";
import { copyRecipe } from "../core/ps-guide/text.ts";
import { GUIDE_PHOTOS, IMPORT_INSTRUCTIONS, type GuideCompare } from "../core/ps-guide/review.ts";
import { installPulseRoll } from "./pulse-roll.ts";
import type { GuideSnapshot } from "../core/ps-guide/protocol.ts";
import type { GuideCommand } from "../core/ps-guide/types.ts";
import {
  finishCard,
  compareCard,
  referenceCard,
  infoPanel,
  layerCard,
  legacyView,
  statusCard,
  utilityMenu,
  type Connection,
  type GuidePanelState,
} from "./operation-guide-cards.ts";
import "./operation-guide.css";

function guideError(error: string) {
  const summary = guideCalibrationReadFailure(error);
  return `<div class="og-error"><div role="alert">${e(summary ?? error)}</div>${summary ? `<details data-detail="calibration-error"><summary>技术详情</summary><pre>${e(error)}</pre></details>` : ""}</div>`;
}

// Interactive controller for the PS operation guide window: state, event
// wiring and scroll restoration. Markup lives in operation-guide-cards.ts.
export function mountOperationGuide(host: HTMLElement, connection: Connection) {
  const abort = new AbortController(),
    { signal } = abort;
  host.classList.add("operation-guide");
  let snapshot: GuideSnapshot | null = null,
    lastKey = "",
    pinned = false,
    legacy = false,
    full = false,
    partial = false,
    localView: string | null | undefined,
    localMode: "brief" | "detailed" | undefined;
  const panel: GuidePanelState = {
    activeGroupId: "",
    utilityMenuOpen: false,
    compareOpen: false,
    outlineOpen: false,
    groupListOpen: false,
    infoPanel: null,
  };
  const scroller = () => getComputedStyle(host).overflowY === "auto"
    ? host : host.querySelector<HTMLElement>(".og-scroll");
  let scrollEvents = new AbortController();
  const focusResize = new ResizeObserver(() => {
    const focused = document.activeElement;
    const scroll = scroller();
    if (!(focused instanceof HTMLElement) || !scroll?.contains(focused) ||
        focused.closest(".og-popover, .og-zoom-dialog")) return;
    const item = focused.getBoundingClientRect(), viewport = scroll.getBoundingClientRect();
    if (item.top < viewport.top || item.bottom > viewport.bottom)
      focused.scrollIntoView({ block: "nearest", inline: "nearest" });
  });
  focusResize.observe(host);
  let compare: GuideCompare = "predicted",
    scrollTimer = 0,
    restoring = false;
  let disposeRoll: (() => void) | undefined;
  let auxiliaryReturnScroll = 0;
  const beginAuxiliary = () => {
    if (!panel.infoPanel && !full && !panel.compareOpen)
      auxiliaryReturnScroll = scroller()?.scrollTop ?? 0;
    panel.infoPanel = null;
    panel.compareOpen = false;
    panel.outlineOpen = false;
    panel.groupListOpen = false;
    full = false;
  };
  let anchorOnRender = false;
  const detailStates = new Map<string, boolean>();
  const send = (command: GuideCommand) => {
    if ((panel.infoPanel || full || panel.compareOpen) &&
        (command.type === "complete" || command.type === "skip")) return;
    if (snapshot)
      void connection.send({
        projectToken: snapshot.projectToken,
        recipeId: snapshot.guide?.recipe.id ?? null,
        command,
      });
  };
  const closeAuxiliary = () => {
    panel.infoPanel = null;
    panel.compareOpen = false;
    full = false;
    render();
    const scroll = scroller();
    if (scroll) scroll.scrollTop = auxiliaryReturnScroll;
    host.querySelector<HTMLButtonElement>('[data-g="more"]')?.focus({ preventScroll: true });
  };
  const render = () => {
    if (!snapshot) return;
    const s = snapshot,
      g = s.guide,
      r = g?.recipe,
      p = g?.progress;
    const id = s.readOnly && localView !== undefined ? localView : p?.viewedId;
    const mode = s.readOnly ? (localMode ?? s.mode) : s.mode;
    const layer = r?.layers.find((l) => l.id === id),
      index = layer ? r!.layers.indexOf(layer) : -1;
    const execution = r && p ? currentExecution(r, p) : null,
      working =
        !s.readOnly &&
        !s.disabled &&
        s.status === "ready" &&
        !s.task &&
        !g?.calibration?.pending;
    const append = !!g?.calibration && !g.calibration.pending;
    const requiresReview = !s.readOnly && !s.referenceAccepted && s.referenceReview === "gray-mismatch";
    const details = [
      ...host.querySelectorAll<HTMLDetailsElement>(
        "details[open][data-detail]",
      ),
    ].map((d) => d.dataset.detail);
    const oldScroll =
      scroller()?.scrollTop ??
      p?.scrollTop ??
      0;
    const focus = (document.activeElement as HTMLElement)?.dataset.g;
    const focusedGroup = (document.activeElement as HTMLElement)?.dataset.group;
    const focusedView = (document.activeElement as HTMLElement)?.dataset.view;
    const compareFocus = (document.activeElement as HTMLElement)?.dataset
      .compare;
    const oldScroller = scroller();
    const anchors = [...host.querySelectorAll<HTMLElement>("[data-anchor]")];
    const oldAnchor = oldScroller
      ? anchors
          .filter(
            (n) =>
              n.getBoundingClientRect().top <=
              oldScroller.getBoundingClientRect().top + 40,
          )
          .at(-1)
      : undefined;
    const anchorOffset =
      oldAnchor && oldScroller
        ? oldAnchor.getBoundingClientRect().top -
          oldScroller.getBoundingClientRect().top
        : 0;
    for (const d of host.querySelectorAll<HTMLDetailsElement>(
      "details[data-detail]",
    ))
      detailStates.set(d.dataset.detail!, d.open);
    disposeRoll?.();
    const taskRow = s.task
      ? `<div class="og-task" role="status"><span data-task-stage></span><button data-g="cancel">取消</button></div>`
      : "";
    host.innerHTML = `<header class="og-header"><div class="og-brand"><span class="og-brand-signature">${brandArt()} <span class="og-guide-label">/ GUIDE</span></span><strong class="og-brand-project" title="${e(s.projectName)}">${e(s.projectName || "图层操作指南")}</strong>${connection.pin ? `<button data-glass-variant="choice" data-g="pin" aria-pressed="${pinned}" title="让指南保持在其他窗口上方">${pinned ? "已置顶" : "置顶"}</button>` : ""}</div><div class="og-identity"><strong>${r ? `<b>${index >= 0 ? String(index + 1).padStart(2, "0") : "—"} / ${String(r.layers.length).padStart(2, "0")}</b><span>${index >= 0 ? e(guideLayerDisplayName(layer?.name ?? "")) : "方案概览"}</span>` : "图层操作指南"}</strong><div class="og-modes" role="group" aria-label="阅读模式"><button data-g="brief" aria-pressed="${mode === "brief"}">简略</button><button data-g="detailed" aria-pressed="${mode === "detailed"}">详细</button></div></div><div class="og-progress"><span>${r ? `已记录 ${p!.completed.length}/${r.layers.length} 层${g?.calibration?.pending ? " · 本轮已导回" : ""}` : s.task ? "正在生成方案" : s.disabled ? "新版生成已暂停" : "从当前效果生成可执行方案"}</span><button data-g="more" aria-expanded="${panel.utilityMenuOpen}" aria-controls="og-more-menu">更多 <span aria-hidden="true">${controlIcon("plus", true)}</span></button></div>${panel.utilityMenuOpen ? utilityMenu(s, connection) : ""}</header>
    <main class="og-scroll" tabindex="-1"><div class="og-messages" aria-live="polite">${s.readOnly ? `<div class="og-banner">主窗口已切换项目，原方案只读。<button data-glass-variant="core" data-g="attach">打开当前项目指南 ${controlIcon("right", true)}</button></div>` : ""}${s.error ? guideError(s.error) : ""}${s.notice ? `<p class="og-notice">${e(s.notice)}</p>` : ""}${s.saveStatus.includes("失败") ? `<p class="og-error">${e(s.saveStatus)} <button data-g="save">重试保存</button></p>` : ""}${taskRow ? (r ? taskRow : `<section class="og-card og-generating"><p class="og-kicker">PLEASE WAIT</p><h1>正在生成 图层操作指南</h1><p class="og-generating-copy">分析当前效果的颜色范围、曲线与参数，生成逐层可执行方案。通常需要约 30–40 秒。</p>${taskRow}</section>`) : ""}${!s.readOnly && (s.disabled || s.status !== "ready") ? statusCard(s) : ""}</div>
    ${referenceCard(s, connection)}
    ${panel.infoPanel ? infoPanel(s, panel.infoPanel) : ""}
    ${s.confirmation ? `<section class="og-card"><h1>确认是同一张照片</h1><p>确认方向、尺寸和边缘一致，且未裁切、缩放或增加边框。</p><div class="og-confirm-images"><figure><img src="${e(s.confirmation.source)}" alt="源照片"><figcaption>源照片</figcaption></figure><figure><img src="${e(s.confirmation.actual)}" alt="待确认 编辑结果"><figcaption>导入的 编辑结果</figcaption></figure></div><button data-glass-variant="core" data-g="confirm-import" class="og-primary">是同一张未裁切照片</button><button data-g="discard-import">取消导入</button></section>` : ""}
    ${legacy ? legacyView(s) : ""}
    ${panel.outlineOpen && r ? `<nav class="og-outline" aria-label="图层目录"><div class="og-panel-heading"><h2>图层目录</h2><button data-g="outline" class="og-link">关闭目录</button></div>${r.layers.map((l, i) => `<button data-view="${e(l.id)}" aria-current="${l.id === id ? "step" : "false"}"><span>${p!.completed.includes(l.id) ? controlIcon("check") : String(i + 1).padStart(2, "0")}</span>${e(guideLayerDisplayName(l.name))}</button>`).join("")}<button data-view="">本轮结束与校准</button></nav>` : ""}
    ${
      r && !legacy
        ? `
    ${!panel.infoPanel && !full && !panel.compareOpen ? (layer && !g?.calibration?.pending ? layerCard(layer, mode, panel.activeGroupId, s.images.target, s.images.previews[Math.min(index + 1, s.images.previews.length - 1)], panel.groupListOpen, index === 0 ? { bitDepth: r.bitDepth, append } : undefined, s.highlights?.[index]) : finishCard(s, mode)) : ""}
    ${partial ? `<section class="og-card"><h2>用实际结果继续</h2><p>${IMPORT_INSTRUCTIONS}</p><button data-glass-variant="core" data-g="import" class="og-primary" ${s.disabled || s.readOnly ? "disabled" : ""}>导入 编辑结果校准</button><button data-g="partial-close">返回操作</button></section>` : ""}
    ${full ? `<section class="og-card og-full" tabindex="-1"><h1>完整方案</h1>${r.layers.map((l) => `<details data-detail="full-${e(l.id)}"><summary>${e(l.name)}</summary><pre>${e(copyRecipe(r, mode, l.id, append))}</pre></details>`).join("")}<button data-g="full-close">返回当前操作</button></section>` : ""}
    ${panel.compareOpen ? compareCard(s, compare, index >= 0 ? index + 1 : r.layers.length) : ""}
    `
        : !r && !legacy && !s.task && !requiresReview && s.referenceReview !== "checking" && s.status === "ready" && !s.disabled
          ? (s.readOnly ? '<section class="og-card"><h1>此项目没有操作方案</h1><p>原项目只读，请打开当前项目后生成。</p><button data-glass-variant="core" data-g="attach" class="og-primary">打开当前项目指南</button></section>' : '<section class="og-card"><h1>为当前效果生成图层方案</h1><button data-glass-variant="tide-glass" data-g="generate" class="og-primary">生成 图层操作指南</button></section>')
          : ""
    }
    </main>
    <footer class="og-footer">${panel.infoPanel || full || panel.compareOpen ? `<button data-g="aux-close" class="og-primary">返回当前操作</button>` : s.task && !r ? "<span>正在生成方案，请稍候</span>" : layer && !g?.calibration?.pending ? `<button data-g="prev" ${index === 0 ? "disabled" : ""}>上一项</button><button data-g="skip" ${!working || execution?.id !== layer.id ? "disabled" : ""}>跳过这组参数</button><button data-glass-variant="core" data-g="complete" class="og-primary" ${!working || execution?.id !== layer.id ? "disabled" : ""}>记录本层并继续</button>` : r ? `<button data-g="full">完整方案</button><button data-glass-variant="core" data-g="import" class="og-primary" ${(!working && !g?.calibration?.pending) || s.readOnly || s.disabled || s.status !== "ready" || s.task ? "disabled" : ""}>导入 Photoshop 结果</button>` : s.disabled ? "<span>已有方案仍可查阅；新版生成已暂停</span>" : "<span>从工作区的当前效果直接生成操作方案</span>"}</footer><input class="og-import" type="file" accept="image/png,image/tiff,.png,.tif,.tiff" hidden>`;
    for (const button of host.querySelectorAll<HTMLButtonElement>("button")) {
      if (button.matches(".og-link,.og-primary,.og-option,[role=menuitem]"))
        continue;
      button.classList.add(
        button.matches(
          "[data-group],.og-modes button,[data-compare],[data-view],[data-g=pin]",
        )
          ? "paritone-choice"
          : "paritone-control",
      );
    }
    disposeRoll = installPulseRoll(host);
    for (const name of details) {
      const d = [
        ...host.querySelectorAll<HTMLDetailsElement>("details[data-detail]"),
      ].find((d) => d.dataset.detail === name);
      if (d) d.open = true;
    }
    for (const d of host.querySelectorAll<HTMLDetailsElement>(
      "details[data-detail]",
    )) {
      if (detailStates.has(d.dataset.detail!))
        d.open = detailStates.get(d.dataset.detail!)!;
    }
    if (g?.calibration) {
      const section = document.createElement("details");
      const summary = document.createElement("summary");
      summary.textContent = "明暗区间与主要颜色范围差异";
      section.append(summary);
      const labels: Record<string, string> = {
        shadows: "暗部",
        midtones: "中间调",
        highlights: "亮部",
        neutrals: "中性色",
        reds: "红色",
        yellows: "黄色",
        greens: "绿色",
        cyans: "青色",
        blues: "蓝色",
        magentas: "洋红",
      };
      for (const [name, error] of Object.entries(g.calibration.error.groups)) {
        const p = document.createElement("p");
        p.textContent =
          (labels[name] ?? name) +
          "：平均 ΔE00 " +
          error.mean.toFixed(2) +
          "，P95 " +
          error.p95.toFixed(2);
        section.append(p);
      }
      host.querySelector(".og-finish")?.append(section);
    }
    const scroll = scroller()!;
    restoring = true;
    scroll.scrollTop = oldScroll;
    if (anchorOnRender && oldAnchor) {
      const fresh = [
        ...host.querySelectorAll<HTMLElement>("[data-anchor]"),
      ].find((n) => n.dataset.anchor === oldAnchor.dataset.anchor);
      if (fresh)
        scroll.scrollTop +=
          fresh.getBoundingClientRect().top -
          scroll.getBoundingClientRect().top -
          anchorOffset;
    }
    anchorOnRender = false;
    positionPopovers();
    requestAnimationFrame(() => {
      restoring = false;
    });
    if (focus)
      host
        .querySelector<HTMLButtonElement>(`button[data-g="${focus}"]`)
        ?.focus({ preventScroll: true });
    if (focusedGroup)
      [...host.querySelectorAll<HTMLButtonElement>("[data-group]")]
        .find((button) => button.dataset.group === focusedGroup)
        ?.focus({ preventScroll: true });
    if (compareFocus)
      host
        .querySelector<HTMLButtonElement>(`[data-compare="${compareFocus}"]`)
        ?.focus({ preventScroll: true });
    if (focusedView !== undefined && !panel.outlineOpen) {
      const destination = host.querySelector<HTMLElement>(".og-layer-card h1, .og-finish h1")
        ?? host.querySelector<HTMLElement>(".og-scroll");
      if (destination) {
        destination.tabIndex = -1;
        destination.focus({ preventScroll: true });
      }
    }
    scrollEvents.abort();
    scrollEvents = new AbortController();
    host.addEventListener(
      "scroll",
      (event) => {
        if (event.target !== scroller()) return;
        if (
          restoring ||
          panel.infoPanel ||
          full ||
          panel.compareOpen ||
          !snapshot?.guide ||
          snapshot.readOnly
        )
          return;
        clearTimeout(scrollTimer);
        const token = snapshot.projectToken,
          recipe = snapshot.guide.recipe.id,
          viewed = snapshot.guide.progress.viewedId;
        scrollTimer = window.setTimeout(() => {
          if (
            snapshot?.projectToken === token &&
            !panel.infoPanel && !full && !panel.compareOpen &&
            snapshot.guide?.recipe.id === recipe &&
            snapshot.guide.progress.viewedId === viewed
          )
            send({ type: "scroll", scrollTop: scroller()?.scrollTop ?? 0 });
        }, 150);
      },
      { capture: true, passive: true, signal: scrollEvents.signal },
    );
    host.querySelector<HTMLInputElement>(".og-import")!.addEventListener(
      "change",
      async (event) => {
        const file = (event.target as HTMLInputElement).files?.[0];
        if (!file) return;
        if (file.size > 512 * 1024 * 1024) {
          localNotice("校准文件超过 512 MiB 限制");
          return;
        }
        const bytes = await file.arrayBuffer();
        if (snapshot?.projectToken !== s.projectToken || snapshot?.targetKey !== s.targetKey || snapshot?.guide?.recipe.id !== r?.id || snapshot?.readOnly) return;
        send({ type: "import", bytes, name: file.name });
      },
      { signal },
    );
    updateTask();
  };
  function localNotice(message: string) {
    const n = host.querySelector(".og-messages");
    if (n) {
      const p = document.createElement("p");
      p.className = "og-notice";
      p.textContent = message;
      n.append(p);
    }
  }
  function updateTask() {
    const n = host.querySelector("[data-task-stage]");
    if (n && snapshot?.task)
      n.textContent = `${snapshot.task.stage}${snapshot.task.candidates ? ` · 已评估 ${snapshot.task.candidates} 个候选` : ""}`;
  }
  const unsubscribe = connection.subscribe((s) => {
    const old = snapshot;
    anchorOnRender = old?.mode !== s.mode;
    const changedContext =
      old?.projectToken !== s.projectToken ||
      old?.targetKey !== s.targetKey ||
      old?.guide?.recipe.id !== s.guide?.recipe.id;
    if (changedContext) compare = "predicted";
    if (old && !changedContext && s.guide?.calibration?.pending && s.images.actual &&
        s.imageCalibrationId === s.guide.calibration.id && old.imageCalibrationId !== s.imageCalibrationId) {
      partial = false;
      compare = "actual";
    }
    if (!s.images.actual && (compare === "actual" || compare === "difference")) compare = "predicted";
    const moved = changedContext ||
      old?.guide?.progress.viewedId !== s.guide?.progress.viewedId;
    if (moved) clearTimeout(scrollTimer);
    if (moved) {
      panel.activeGroupId = "";
      panel.compareOpen = false;
      panel.outlineOpen = false;
      panel.utilityMenuOpen = false;
      panel.groupListOpen = false;
      panel.infoPanel = null;
    }
    if (old?.projectToken !== s.projectToken) {
      localView = undefined;
      localMode = undefined;
      full = false;
      partial = false;
      legacy = false;
      detailStates.clear();
    }
    snapshot = s;
    if (typeof s.pinned === "boolean") pinned = s.pinned;
    const key = JSON.stringify([
      s.projectToken,
      s.projectName,
      s.mode,
      s.guide?.recipe.id,
      s.guide?.progress.viewedId,
      s.guide?.progress.completed,
      s.guide?.calibration?.pending,
      s.guide?.calibration?.fingerprint,
      s.guide?.calibration?.id,
      s.targetKey,
      s.referenceReview,
      s.referenceAccepted,
      s.referenceConsent,
      s.highlights,
      s.status,
      s.readOnly,
      s.disabled,
      s.saveStatus.includes("失败") ? s.saveStatus : "",
      s.error,
      s.notice,
      s.task?.id,
      s.confirmation,
      s.images,
    ]);
    if (key !== lastKey) {
      const action = (document.activeElement as HTMLElement)?.dataset.g;
      lastKey = key;
      const changed =
        old?.guide?.progress.viewedId !== s.guide?.progress.viewedId ||
        old?.guide?.recipe.id !== s.guide?.recipe.id;
      render();
      if (changed) {
        const scroll = scroller();
        if (scroll) scroll.scrollTop = s.guide?.progress.scrollTop ?? 0;
        if (action === "complete" || action === "skip" || action === "adopt-preview") {
          const heading = host.querySelector<HTMLElement>(".og-layer-card h1, .og-finish h1");
          if (heading) {
            heading.tabIndex = -1;
            heading.focus({ preventScroll: true });
          }
        }
      }
    } else updateTask();
  });
  host.addEventListener(
    "click",
    async (event) => {
      const button = (event.target as Element).closest<HTMLButtonElement>(
        "button",
      );
      if (!button || !host.contains(button) || !snapshot || button.disabled)
        return;
      const s = snapshot,
        r = s.guide?.recipe,
        p = s.guide?.progress,
        id = s.readOnly && localView !== undefined ? localView : p?.viewedId,
        mode = s.readOnly ? (localMode ?? s.mode) : s.mode;
      if (button.dataset.view !== undefined) {
        panel.outlineOpen = false;
        const layerId = button.dataset.view || null;
        if (s.readOnly) {
          localView = layerId;
          render();
        } else {
          // Selecting the already viewed layer does not change the snapshot key.
          // Close its outline locally even when no new layer render will follow.
          if (layerId === p?.viewedId) render();
          send({ type: "view", layerId });
        }
        return;
      }
      if (button.dataset.compare) {
        compare = button.dataset.compare as typeof compare;
        render();
        return;
      }
      if (button.dataset.group) {
        panel.activeGroupId = button.dataset.group;
        const wasList = panel.groupListOpen;
        panel.groupListOpen = false;
        render();
        if (wasList)
          host
            .querySelector<HTMLButtonElement>('[data-g="groups"]')
            ?.focus({ preventScroll: true });
        else
          [...host.querySelectorAll<HTMLButtonElement>("[data-group]")]
            .find((item) => item.dataset.group === button.dataset.group)
            ?.focus({ preventScroll: true });
        return;
      }
      const action = button.dataset.g;
      if (action === "zoom") {
        openPhotoCompare(host, [...host.querySelectorAll<HTMLElement>(".og-comparison .og-photo-pair > figure")], button);
        return;
      }
      if (action === "aux-close" || action === "info-close" || action === "full-close" || (action === "compare" && panel.compareOpen)) {
        closeAuxiliary();
        return;
      }
      if (action === "groups") {
        panel.utilityMenuOpen = false;
        panel.groupListOpen = !panel.groupListOpen;
        render();
        if (panel.groupListOpen) focusListOption();
        return;
      }
      if (action === "more") {
        panel.groupListOpen = false;
        panel.utilityMenuOpen = !panel.utilityMenuOpen;
        render();
        if (panel.utilityMenuOpen)
          host
            .querySelector<HTMLButtonElement>(".og-more-menu [role=menuitem]")
            ?.focus({ preventScroll: true });
        return;
      }
      if (button.closest(".og-more-menu")) closeUtilityMenu();
      if (action === "conditions" || action === "quality") {
        beginAuxiliary();
        panel.infoPanel = action;
        render();
        scroller()!.scrollTop = 0;
        host
          .querySelector<HTMLElement>(".og-info-panel")
          ?.focus({ preventScroll: true });
        return;
      }
      if (action === "brief" || action === "detailed") {
        if (s.readOnly) {
          localMode = action as "brief" | "detailed";
          render();
        } else send({ type: "mode", mode: action });
      }
      else if (action === "outline") {
        panel.outlineOpen = !panel.outlineOpen;
        render();
        if (panel.outlineOpen) {
          host.querySelector(".og-outline")?.scrollIntoView({ block: "start" });
          host.querySelector<HTMLButtonElement>('.og-outline [data-view][aria-current="step"], .og-outline [data-g="outline"]')
            ?.focus({ preventScroll: true });
        } else {
          host.querySelector<HTMLButtonElement>('.og-progress [data-g="more"]')
            ?.focus({ preventScroll: true });
        }
      } else if (action === "compare" || action === "compare-reference") {
        beginAuxiliary();
        if (action === "compare-reference") compare = "reference";
        panel.compareOpen = true;
        render();
        if (panel.compareOpen) {
          const section = host.querySelector<HTMLElement>(".og-comparison");
          section?.scrollIntoView({ block: "start" });
          section?.focus({ preventScroll: true });
        } else
          host
            .querySelector<HTMLButtonElement>('.og-progress [data-g="more"]')
            ?.focus({ preventScroll: true });
      } else if (action === "complete" && id)
        send({ type: "complete", layerId: id });
      else if (action === "skip" && id) {
        const accepted = window.confirm(
          "只排除这组参数，可能再次建议同一种工具；不会撤销 Photoshop。已建但未记录的当前层，请先在 Photoshop 关闭或移除。若改过已记录的层，取消并导回当前结果校准。确定跳过并重算？",
        );
        if (accepted) send({ type: "skip", layerId: id });
      } else if (action === "prev" && r && id) {
        const i = r.layers.findIndex((l) => l.id === id);
        if (i > 0) {
          if (s.readOnly) {
            localView = r.layers[i - 1].id;
            render();
          } else send({ type: "view", layerId: r.layers[i - 1].id });
        }
      } else if (action === "copy" || action === "copy-layer") {
        if (s.readOnly && r)
          await navigator.clipboard.writeText(
            copyRecipe(
              r,
              mode,
              action === "copy-layer" ? (id ?? null) : null,
              !!s.guide?.calibration && !s.guide.calibration.pending,
            ),
          );
        else
          send({
            type: "copy",
            layerId: action === "copy-layer" ? (id ?? null) : null,
          });
      } else if (action === "full" || action === "full-close") {
        beginAuxiliary();
        full = action === "full";
        render();
        if (full) {
          scroller()!.scrollTop = 0;
          host.querySelector<HTMLElement>(".og-full")?.focus({ preventScroll: true });
        }
      } else if (action === "legacy") {
        legacy = !legacy;
        render();
      } else if (action === "partial" || action === "partial-close") {
        partial = action === "partial";
        render();
        if (partial)
          host
            .querySelector(".og-card:has([data-g=partial-close])")
            ?.scrollIntoView({ block: "start" });
      } else if (action === "import")
        host.querySelector<HTMLInputElement>(".og-import")?.click();
      else if (action === "confirm-import" && s.confirmation)
        send({ type: "confirm-import", key: s.confirmation.key });
      else if (action === "adopt-preview" && s.referenceConsent)
        send({ type: "adopt-preview", key: s.referenceConsent });
      else if (action === "pin" && connection.pin) {
        pinned = await connection.pin(!pinned);
        render();
      } else if (action === "back") connection.back?.();
      else if (
        [
          "generate",
          "refresh",
          "cancel",
          "save",
          "export-lut",
          "attach",
          "refine",
          "discard-import",
        ].includes(action ?? "")
      )
        send({ type: action } as GuideCommand);
    },
    { signal },
  );
  function closeUtilityMenu(restoreFocus = false) {
    panel.utilityMenuOpen = false;
    for (const d of host.querySelectorAll<HTMLDetailsElement>(
      ".og-more-menu details[data-detail]",
    ))
      detailStates.set(d.dataset.detail!, d.open);
    host.querySelector(".og-more-menu")?.remove();
    const trigger = host.querySelector<HTMLButtonElement>('[data-g="more"]');
    trigger?.setAttribute("aria-expanded", "false");
    if (restoreFocus) trigger?.focus({ preventScroll: true });
  }
  function closeGroupList(restoreFocus = false) {
    panel.groupListOpen = false;
    host.querySelector(".og-group-list")?.remove();
    const trigger = host.querySelector<HTMLButtonElement>('[data-g="groups"]');
    trigger?.setAttribute("aria-expanded", "false");
    if (restoreFocus) trigger?.focus({ preventScroll: true });
  }
  function focusListOption(last = false) {
    const list = host.querySelector<HTMLElement>(".og-group-list");
    const options = [
      ...(list?.querySelectorAll<HTMLButtonElement>("[role=option]") ?? []),
    ];
    const option = last
      ? options.at(-1)
      : (options.find((n) => n.getAttribute("aria-selected") === "true") ??
        options[0]);
    option?.focus({ preventScroll: true });
    if (list && option)
      list.scrollTop = option.offsetTop - list.clientHeight / 2;
  }
  function positionPopovers() {
    const bounds = host.getBoundingClientRect();
    const footerTop =
      host.querySelector(".og-footer")?.getBoundingClientRect().top ??
      innerHeight;
    for (const [selector, triggerSelector] of [
      [".og-group-list", '[data-g="groups"]'],
      [".og-more-menu", '.og-progress [data-g="more"]'],
    ]) {
      const popup = host.querySelector<HTMLElement>(selector);
      const trigger = host.querySelector<HTMLElement>(triggerSelector);
      if (!popup || !trigger) continue;
      const anchor = trigger.getBoundingClientRect();
      const minY = Math.max(8, bounds.top + 8);
      const maxY = Math.min(innerHeight - 8, footerTop - 8);
      const below = Math.max(0, maxY - anchor.bottom - 6);
      const above = Math.max(0, anchor.top - 6 - minY);
      const width = Math.min(
        selector === ".og-group-list" ? anchor.width : 332,
        bounds.width - 24,
        innerWidth - 24,
      );
      popup.style.width = `${width}px`;
      const natural = popup.scrollHeight + 2;
      const down = below >= Math.min(natural, 220) || below >= above;
      const available = Math.max(0, down ? below : above);
      popup.style.maxHeight = `${available}px`;
      const height = Math.min(natural, available);
      popup.style.left = `${Math.max(bounds.left + 12, Math.min(selector === ".og-group-list" ? anchor.left : anchor.right - width, bounds.right - width - 12))}px`;
      popup.style.top = `${down ? anchor.bottom + 6 : Math.max(minY, anchor.top - 6 - height)}px`;
    }
  }
  window.addEventListener("resize", positionPopovers, { signal });
  host.addEventListener("scroll", positionPopovers, {
    capture: true,
    passive: true,
    signal,
  });
  document.addEventListener(
    "pointerdown",
    (event) => {
      const target = event.target as Element;
      if (
        panel.utilityMenuOpen &&
        !target.closest('.og-more-menu, [data-g="more"]')
      )
        closeUtilityMenu();
      if (
        panel.groupListOpen &&
        !target.closest('.og-group-list, [data-g="groups"]')
      )
        closeGroupList();
    },
    { signal },
  );
  host.addEventListener(
    "keydown",
    (event) => {
      const target = event.target as HTMLElement;
      if (event.key === "Escape" && (panel.infoPanel || full || panel.compareOpen) && !panel.utilityMenuOpen && !panel.groupListOpen) {
        event.preventDefault();
        host.querySelector<HTMLButtonElement>('[data-g="aux-close"]')?.click();
        return;
      }
      if (event.key === "Escape" && panel.groupListOpen) {
        event.preventDefault();
        closeGroupList(true);
        return;
      }
      if (event.key === "Escape" && panel.utilityMenuOpen) {
        event.preventDefault();
        closeUtilityMenu(true);
        return;
      }
      if (
        target.closest('[data-g="groups"]') &&
        ["ArrowDown", "ArrowUp"].includes(event.key)
      ) {
        event.preventDefault();
        panel.utilityMenuOpen = false;
        panel.groupListOpen = true;
        render();
        focusListOption(event.key === "ArrowUp");
        return;
      }
      const menu = target.closest(".og-more-menu");
      const tabs = target.closest(".og-group-selector");
      const list = target.closest(".og-group-list");
      if (event.key === "Tab" && (menu || list)) {
        window.setTimeout(() => {
          closeUtilityMenu();
          closeGroupList();
        }, 0);
        return;
      }
      if (!menu && !tabs && !list) return;
      const items = [
        ...(menu ?? tabs ?? list)!.querySelectorAll<HTMLButtonElement>(
          menu ? "[role=menuitem]:not(:disabled)" : "[data-group]",
        ),
      ];
      const current = items.indexOf(target as HTMLButtonElement);
      let next = current;
      if (["ArrowDown", "ArrowRight"].includes(event.key))
        next = (current + 1) % items.length;
      else if (["ArrowUp", "ArrowLeft"].includes(event.key))
        next = (current + items.length - 1) % items.length;
      else if (event.key === "Home") next = 0;
      else if (event.key === "End") next = items.length - 1;
      else return;
      event.preventDefault();
      if (tabs) items[next]?.click();
      const updated = tabs
        ? [
            ...host.querySelectorAll<HTMLButtonElement>(
              ".og-group-selector [data-group]",
            ),
          ]
        : items;
      updated[next]?.focus({ preventScroll: true });
      if (list && updated[next]) {
        const item = updated[next];
        const box = item.getBoundingClientRect(),
          container = list.getBoundingClientRect();
        if (box.bottom > container.bottom)
          list.scrollTop += box.bottom - container.bottom + 6;
        if (box.top < container.top)
          list.scrollTop -= container.top - box.top + 6;
      }
    },
    { signal },
  );
  const capture = () => snapshot?.guide && !snapshot.readOnly ? {
    projectToken: snapshot.projectToken,
    recipeId: snapshot.guide.recipe.id,
    command: {
      type: "scroll" as const,
      scrollTop: panel.infoPanel || full || panel.compareOpen
        ? auxiliaryReturnScroll
        : scroller()?.scrollTop ?? 0,
    },
  } : null;
  const dispose = () => {
    clearTimeout(scrollTimer);
    scrollEvents.abort();
    focusResize.disconnect();
    const scroll = scroller();
    if (scroll && snapshot?.guide && !snapshot.readOnly)
      send({
        type: "scroll",
        scrollTop: panel.infoPanel || full || panel.compareOpen ? auxiliaryReturnScroll : scroll.scrollTop,
      });
    unsubscribe();
    disposeRoll?.();
    abort.abort();
    host.classList.remove("operation-guide");
  };
  return Object.assign(dispose, { capture });
}
