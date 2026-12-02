import { app, ipcMain, screen } from "electron";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const useCustomCaption = process.platform === "win32";
const channels = {
  state: "paritone:caption-state",
  run: "paritone:caption-run",
  rect: "paritone:caption-rect",
  visual: "paritone:caption-visual",
};
const captionVisualMessage = 0x82f7;
const nativeFile = "paritone-window-caption.node";

export function installWindowCaption(entry) {
  if (!useCustomCaption) return { attach() {} };
  let addon;
  try {
    const path = app.isPackaged ? join(process.resourcesPath, "native", nativeFile) :
      fileURLToPath(new URL(`../dist/native/${nativeFile}`, import.meta.url));
    addon = createRequire(import.meta.url)(path);
  } catch (error) {
    console.error("[paritone] native Snap hover is unavailable; using Electron caption commands", error.message);
  }
  const windows = new Map();
  const from = ({ sender, senderFrame }) => senderFrame && senderFrame === sender.mainFrame &&
    senderFrame.url === entry ? windows.get(sender) : undefined;
  ipcMain.handle(channels.state, event => from(event)?.state());
  ipcMain.on(channels.run, (event, command) => {
    const window = from(event)?.window;
    if (!window || !window.isEnabled() || window.isDestroyed()) return;
    if (command === "minimize") window.minimize();
    if (command === "close") window.close();
    if (command !== "toggle-maximize") return;
    if (window.isFullScreen()) window.setFullScreen(false);
    else if (window.isMaximized()) window.unmaximize();
    else window.maximize();
  });
  ipcMain.on(channels.rect, (event, rect) => from(event)?.applyRect(rect));
  screen.on("display-metrics-changed", () => {
    for (const record of windows.values()) record.invalidate();
  });

  return {
    attach(window) {
      const contents = window.webContents;
      const hwnd = window.getNativeWindowHandle();
      let generation = 0;
      let nativeSnap = Boolean(addon?.setRect(hwnd, 0, 0, 0, 0));
      if (addon && !nativeSnap) console.error("[paritone] could not attach the Windows caption hook");
      let displayId = screen.getDisplayMatching(window.getBounds()).id;
      const canSend = () => !contents.isDestroyed() && contents.getURL() === entry;
      const send = (channel, data) => { if (canSend()) contents.send(channel, data); };
      const state = () => ({ maximized: window.isMaximized(), fullScreen: window.isFullScreen(), nativeSnap, generation });
      const clear = () => { if (nativeSnap && !window.isDestroyed()) addon.setRect(hwnd, 0, 0, 0, 0); };
      const publish = () => send(channels.state, state());
      const invalidate = () => { clear(); generation++; publish(); };
      function applyRect(rect) {
        if (!nativeSnap || window.isDestroyed()) return;
        if (rect === null) return clear();
        if (!rect || rect.generation !== generation || window.isFullScreen() || window.isMinimized()) return;
        const { left, top, right, bottom, dpr } = rect;
        if (![left, top, right, bottom, dpr].every(Number.isFinite)) return clear();
        const display = screen.getDisplayMatching(window.getBounds());
        const zoom = contents.getZoomFactor();
        const [width, height] = window.getContentSize();
        if (Math.abs(dpr - display.scaleFactor * zoom) > 0.05 ||
            left < 0 || top < 0 || right > width / zoom + 1 || bottom > height / zoom + 1 ||
            bottom > 64 || right <= left || bottom <= top || right - left > 50 || bottom - top > 50) return clear();
        if (!addon.setRect(hwnd, ...[left, top, right, bottom].map(value => Math.round(value * dpr)))) {
          clear(); nativeSnap = false;
          console.error("[paritone] native caption hit testing could not be updated");
          publish();
        }
      }
      windows.set(contents, { window, state, invalidate, applyRect });
      if (nativeSnap) window.hookWindowMessage(captionVisualMessage, w => send(channels.visual, w.readUInt32LE(0)));
      for (const event of ["resize", "maximize", "unmaximize", "enter-full-screen", "leave-full-screen", "minimize", "restore"])
        window.on(event, invalidate);
      window.on("move", () => {
        const next = screen.getDisplayMatching(window.getBounds()).id;
        if (next !== displayId) { displayId = next; invalidate(); }
      });
      contents.on("did-start-navigation", ({ isMainFrame, isSameDocument }) => {
        if (isMainFrame && !isSameDocument) { clear(); generation++; }
      });
      contents.on("render-process-gone", clear);
      contents.once("destroyed", () => { clear(); windows.delete(contents); });
    },
  };
}
