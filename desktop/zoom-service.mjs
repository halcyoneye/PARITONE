import { ipcMain, screen } from "electron";
import { automaticZoom, isZoomPreference, nextZoom } from "./zoom-policy.mjs";
import profile from "./interface-zoom.json" with { type: "json" };

export function installZoomService(origin) {
  /** @type {Map<Electron.WebContents, { win: Electron.BrowserWindow, kind: 'main' | 'guide', testViewport: boolean, busy: boolean, applied?: number, timer?: ReturnType<typeof setTimeout> }>} */
  const entries = new Map();
  /** @type {number | 'auto'} */
  let preference = "auto";
  let owner;

  function publish(entry) {
    if (!entry.win.isDestroyed() && !entry.win.webContents.isDestroyed()) {
      entry.win.webContents.send("paritone:zoom-state", { preference, percent: entry.applied ?? 100 });
    }
  }

  function apply(entry, reset = false) {
    clearTimeout(entry.timer);
    if (entry.win.isDestroyed() || entry.win.webContents.isDestroyed()) return;
    if (preference === "auto" && (entry.busy || entry.win.isMinimized())) return;
    const percent = preference !== "auto" ? preference : entry.testViewport ? 100 :
      automaticZoom(entry.win.getContentBounds().height, entry.kind, reset ? undefined : entry.applied);
    if (entry.applied !== percent || reset) {
      entry.win.webContents.setZoomFactor(percent / 100);
      entry.applied = percent;
    }
    publish(entry);
  }

  function schedule(entry) {
    clearTimeout(entry.timer);
    entry.timer = setTimeout(() => apply(entry), profile.resizeDelay);
  }

  function attach(win, kind, testViewport = false) {
    const contents = win.webContents;
    const entry = { win, kind, testViewport, busy: false };
    entries.set(contents, entry);
    if (kind === "main") owner = contents;
    for (const name of ["resize", "restore", "maximize", "unmaximize", "enter-full-screen", "leave-full-screen"]) {
      win.on(name, () => schedule(entry));
    }
    win.on("blur", () => { entry.busy = false; schedule(entry); });
    contents.on("before-input-event", (event, input) => {
      if (input.type !== "keyDown" || !(process.platform === "darwin" ? input.meta : input.control) || input.alt) return;
      const action = ({ "0": "reset", "=": "in", "+": "in", "-": "out" })[input.key];
      if (!action) return;
      event.preventDefault();
      if (!input.isAutoRepeat) menu(action, win);
    });
    contents.on("dom-ready", () => { entry.busy = false; apply(entry, true); });
    contents.once("destroyed", () => {
      clearTimeout(entries.get(contents)?.timer);
      entries.delete(contents);
      if (owner === contents) owner = undefined;
    });
  }

  screen.on("display-metrics-changed", () => { for (const entry of entries.values()) schedule(entry); });
  function from(event) {
    const entry = entries.get(event.sender);
    const path = entry?.kind === "guide" ? "/guide.html" : "/index.html";
    return entry && event.senderFrame === event.sender.mainFrame && event.senderFrame?.url === origin + path ? entry : undefined;
  }

  ipcMain.handle("paritone:zoom-preference", (event, value) => {
    const entry = from(event);
    if (entry?.kind !== "main" || !isZoomPreference(value)) return;
    const changed = preference !== value;
    preference = value;
    if (changed) for (const target of entries.values()) apply(target, true);
    else publish(entry);
  });
  ipcMain.on("paritone:zoom-busy", (event, value) => {
    const entry = from(event);
    if (!entry || typeof value !== "boolean" || entry.busy === value) return;
    entry.busy = value;
    if (!value) schedule(entry);
  });

  function menu(action, window) {
    if (!owner || owner.isDestroyed()) return;
    const percent = entries.get(window?.webContents)?.applied ?? entries.get(owner)?.applied ?? 100;
    owner.send("paritone:zoom-intent", action === "auto" ? "auto" : action === "reset" ? 100 : nextZoom(percent, action));
  }

  return { attach, menu };
}
