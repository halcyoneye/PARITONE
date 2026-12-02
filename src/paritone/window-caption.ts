import type { CaptionState } from "../core/desktop";
import { brandArt } from "./brand-art";
import { controlIcon } from "./control-icons";
import "./window-caption.css";

const icon = (drawing: string) => `<svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${drawing}</svg>`;
const searchIcon = icon('<circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 4 4"/>');
const menuIcon = icon('<path d="M5 8h14M5 12h14M5 16h14"/>');
const maximizeIcon = icon('<rect x="6" y="6" width="12" height="12" rx="1"/>');
const restoreIcon = icon('<path d="M9 8V5h10v10h-3"/><rect x="5" y="8" width="11" height="11" rx="1"/>');

export function headerMarkup(custom: boolean) {
  return `<header class="app-header nav${custom ? " desktop-caption" : ""}">
    <button class="brand logo" data-go="archiveHome" aria-label="PARITONE 首页">${brandArt({ symbol: true, decorative: true })}</button>
    <nav class="links" aria-label="主导航"><button data-action="continue">工作区</button><button data-go="projectLibrary">我的项目</button><button data-go="referenceArchive">参考档案</button><button data-go="batchTasks">批处理</button></nav>
    ${custom ? '<div class="caption-drag" aria-hidden="true"></div>' : ""}
    <div class="header-tools nav-right">
      <button class="search-trigger" id="open-search" aria-label="搜索项目与档案"${custom ? ' title="搜索项目与档案"' : ""}>${custom ? `${searchIcon}<span class="caption-search-label">搜索</span>` : "搜索 "}<kbd>Ctrl + K</kbd></button>
      <button class="menu-trigger" id="open-menu" aria-haspopup="dialog" aria-label="打开主菜单"${custom ? ' title="打开主菜单"' : ""}>${custom ? `${menuIcon}<span class="caption-menu-label">菜单</span>` : "菜单"}</button>
      ${custom ? "" : '<button class="pill ghost" data-go="settings">设置</button>'}
      <button class="pill hot${custom ? " primary caption-new" : ""}"${custom ? ' data-glass-variant="tide-glass"' : ""} data-action="new">新建仿色</button>
    </div>
    ${custom ? `<div class="caption-buttons" role="group" aria-label="窗口控制">
      <button type="button" data-caption-command="minimize" aria-label="最小化" title="最小化">${controlIcon("minus")}</button>
      <button type="button" data-caption-command="toggle-maximize" aria-label="最大化" title="最大化">${maximizeIcon}</button>
      <button type="button" data-caption-command="close" aria-label="关闭窗口" title="关闭窗口">${controlIcon("close")}</button>
    </div>` : ""}
  </header>`;
}

export function bindWindowCaption(header: HTMLElement) {
  const caption = window.paritoneDesktopHost?.caption;
  if (!caption) return;
  const maximize = header.querySelector<HTMLButtonElement>('[data-caption-command="toggle-maximize"]')!;
  let state: CaptionState | undefined;
  let lastRect: string | undefined;
  let frame = 0;
  const report = () => {
    frame = 0;
    const rect = maximize.getBoundingClientRect();
    const eligible = state?.nativeSnap && !state.fullScreen && rect.width > 0 && rect.height > 0 &&
      !document.querySelector("dialog:modal") && !document.fullscreenElement;
    const value = eligible && state ? { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom,
      dpr: devicePixelRatio, generation: state.generation } : null;
    const key = JSON.stringify(value);
    if (key === lastRect) return;
    lastRect = key;
    caption.reportRect(value);
    if (!value) delete maximize.dataset.captionVisual;
  };
  const schedule = () => { if (!frame) frame = requestAnimationFrame(report); };
  const update = (next?: CaptionState) => {
    if (!next || (state && next.generation < state.generation)) return;
    if (state?.generation !== next.generation) delete maximize.dataset.captionVisual;
    const label = next.fullScreen ? "退出全屏" : next.maximized ? "还原窗口" : "最大化";
    if (maximize.getAttribute("aria-label") !== label) {
      maximize.setAttribute("aria-label", label);
      maximize.title = label;
      maximize.innerHTML = next.fullScreen || next.maximized ? restoreIcon : maximizeIcon;
    }
    state = next;
    schedule();
  };
  const stopState = caption.onState(update);
  const stopVisual = caption.onVisual(value => {
    if (value && !document.querySelector("dialog:modal")) maximize.dataset.captionVisual = value === 2 ? "pressed" : "hover";
    else delete maximize.dataset.captionVisual;
  });
  void caption.getState().then(update, error => console.error("Window caption state unavailable", error));
  header.querySelectorAll<HTMLButtonElement>("[data-caption-command]").forEach(button => {
    button.addEventListener("click", () => {
      const command = button.dataset.captionCommand;
      if (command === "minimize" || command === "toggle-maximize" || command === "close") caption.run(command);
    });
  });
  const geometry = new ResizeObserver(schedule);
  geometry.observe(header);
  geometry.observe(maximize);
  const dialogs = new MutationObserver(records => {
    if (records.some(record => record.type === "attributes" ? record.target instanceof HTMLDialogElement :
      [...record.addedNodes, ...record.removedNodes].some(node => node instanceof Element && (node.matches("dialog") || node.querySelector("dialog"))))) {
      if (frame) cancelAnimationFrame(frame);
      report();
    }
  });
  dialogs.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["open"] });
  addEventListener("resize", schedule);
  document.addEventListener("fullscreenchange", schedule);
  let resolution = matchMedia(`(resolution: ${devicePixelRatio}dppx)`);
  const dpiChanged = () => {
    resolution.removeEventListener("change", dpiChanged);
    resolution = matchMedia(`(resolution: ${devicePixelRatio}dppx)`);
    resolution.addEventListener("change", dpiChanged);
    schedule();
  };
  resolution.addEventListener("change", dpiChanged);
  addEventListener("blur", () => { delete maximize.dataset.captionVisual; });
  addEventListener("pagehide", () => {
    stopState(); stopVisual(); geometry.disconnect(); dialogs.disconnect();
    resolution.removeEventListener("change", dpiChanged);
    removeEventListener("resize", schedule);
    document.removeEventListener("fullscreenchange", schedule);
    if (frame) cancelAnimationFrame(frame);
    caption.reportRect(null);
  }, { once: true });
}
