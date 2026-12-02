import { BrowserWindow, ipcMain, nativeTheme } from "electron";

const windows = process.platform === "win32";
const color = (value) => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);

export function windowAppearanceOptions() {
  return {
    backgroundColor: "#f1eff3",
    // Avoid showing the system accent before the saved palette is loaded.
    ...(windows && !nativeTheme.shouldUseHighContrastColors ? { accentColor: false } : {}),
  };
}

export function installWindowAppearance(origin) {
  const captions = new Map();
  const applyCaption = (window, caption) => {
    if (windows && !window.isDestroyed())
      window.setAccentColor(nativeTheme.shouldUseHighContrastColors ? null : caption);
  };
  nativeTheme.on("updated", () => {
    for (const [window, caption] of captions) applyCaption(window, caption);
  });
  ipcMain.on("paritone:window-appearance", (event, appearance) => {
    const { sender, senderFrame } = event;
    if (!senderFrame || senderFrame !== sender.mainFrame ||
      (senderFrame.url !== `${origin}/index.html` && senderFrame.url !== `${origin}/guide.html`)) return;
    if (!color(appearance?.paper) || !color(appearance?.caption)) return;
    const window = BrowserWindow.fromWebContents(sender);
    if (!window || window.isDestroyed()) return;
    window.setBackgroundColor(appearance.paper);
    if (!windows) return;
    if (!captions.has(window)) window.once("closed", () => captions.delete(window));
    captions.set(window, appearance.caption);
    applyCaption(window, appearance.caption);
  });
}
