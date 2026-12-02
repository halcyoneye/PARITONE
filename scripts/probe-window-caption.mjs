// Launch with the installed Electron after building the caption addon.
import assert from "node:assert/strict";
import { app, BrowserWindow, screen } from "electron";
import { createRequire } from "node:module";
import { mkdirSync, mkdtempSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const evidence = join(root, ".build/window-caption-probe");
mkdirSync(evidence, { recursive: true });
const run = mkdtempSync(join(evidence, "run-"));
const log = (type, details) => {
  const row = JSON.stringify({ type, at: new Date().toISOString(), ...details });
  appendFileSync(join(run, "events.jsonl"), `${row}\n`);
  console.log(row);
};
app.setPath("userData", join(run, "profile"));
app.setName("PARITONE Caption Probe");
app.on("window-all-closed", () => app.quit());
app.whenReady().then(async () => {
const native = createRequire(import.meta.url)(join(root, "dist/native/paritone-window-caption.node"));
const win = new BrowserWindow({ width: 1080, height: 620, minWidth: 960, minHeight: 540,
  frame: false, thickFrame: true, autoHideMenuBar: true, show: false,
  title: "PARITONE Caption Probe", backgroundColor: "#f1eff3" });
win.setMenuBarVisibility(false);
await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html><title>PARITONE Caption Probe</title>
<style>body{margin:0;font:16px system-ui;background:#f1eff3;color:#29232f}header{display:flex;justify-content:space-between;align-items:center;height:60px;padding:0 8px 0 20px;background:#e8e0ef;app-region:drag}button{app-region:drag;width:48px;height:44px;background:#fff;border:1px solid #70518f;font-size:18px}p{margin:24px}</style>
<header><strong>PARITONE Caption Probe</strong><button id="maximize" aria-label="Maximize">□</button></header>
<p>Windows shell acceptance probe. Hover over the maximize button.</p>`)}`);
const geometry = async () => {
  const rect = await win.webContents.executeJavaScript(`(() => {
    const {left,top,right,bottom} = document.querySelector('#maximize').getBoundingClientRect();
    return { left, top, right, bottom, dpr: devicePixelRatio };
  })()`);
  assert(native.setRect(win.getNativeWindowHandle(), ...[rect.left,rect.top,rect.right,rect.bottom].map(value => Math.round(value * rect.dpr))));
  log("geometry", { window: win.getBounds(), content: win.getContentBounds(), rect, maximized: win.isMaximized() });
};
for (const event of ["maximize", "unmaximize", "resize", "move"]) {
  win.on(event, () => { log(event, { bounds: win.getBounds() }); void geometry(); });
}
await geometry();
log("ready", { run, displays: screen.getAllDisplays().map(({ bounds, workArea, scaleFactor }) => ({ bounds, workArea, scaleFactor })) });
win.show();
let last = "";
const health = setInterval(() => {
  if (win.isDestroyed()) return clearInterval(health);
  const result = native.diagnose(win.getNativeWindowHandle());
  const current = JSON.stringify(result);
  if (current !== last) { last = current; log("native", result); }
}, 500);
health.unref();
setTimeout(() => app.quit(), 240_000).unref();
}).catch(error => {
  log("error", { message: error.stack });
  app.exit(1);
});
