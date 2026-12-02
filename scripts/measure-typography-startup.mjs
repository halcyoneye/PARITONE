import { app } from "electron";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const variant = process.argv.at(-1);
if (variant !== "candidate" && variant !== "baseline") throw new Error("Expected candidate or baseline");
process.env.PARITONE_LOCAL_TYPOGRAPHY = variant === "candidate" ? "1" : "0";
const profile = mkdtempSync(join(root, ".build", "typography-cold-"));
app.commandLine.appendSwitch("user-data-dir", profile);
app.setPath("userData", profile);
const timeout = setTimeout(() => app.exit(1), 18000);
app.on("browser-window-created", (_, win) => {
  win.setSkipTaskbar(true);
  win.setOpacity(0);
  win.show = () => win.showInactive();
  win.focus = () => {};
  win.webContents.once("dom-ready", () => {
    void win.webContents.executeJavaScript(`new Promise(resolve => {
      const observe = new MutationObserver(check);
      observe.observe(document.body, { attributes: true, attributeFilter: ['data-ready'] });
      check();
      async function check() {
        if (document.body.dataset.ready !== 'true') return;
        observe.disconnect();
        const ready = performance.now();
        await document.fonts.ready;
        requestAnimationFrame(() => requestAnimationFrame(() => resolve({
          firstPaint: performance.getEntriesByName('first-paint')[0]?.startTime ?? null,
          ready,
          readyWithFonts: performance.now(),
          local: document.documentElement.hasAttribute('data-local-typography')
        })));
      }
    })`).then((result) => {
      clearTimeout(timeout);
      console.log(JSON.stringify({ variant, ...result }));
      app.exit(result.local === (variant === "candidate") ? 0 : 1);
    }, () => app.exit(1));
  });
});
await import("../desktop/main.mjs");
