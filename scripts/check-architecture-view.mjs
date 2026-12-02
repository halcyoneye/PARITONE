import { app, BrowserWindow } from "electron";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
const stage = resolve(process.argv[2]),
  base = resolve(".build/architecture-view");
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, "view-"));
app.setPath("userData", join(out, "profile"));
app.setPath("sessionData", join(out, "profile"));
app.commandLine.appendSwitch("force-device-scale-factor", "1");
app.on("browser-window-created", (_, w) => {
  w.setSkipTaskbar(true);
  w.setOpacity(0);
  w.setIgnoreMouseEvents(true);
  w.setPosition(-16000, -16000);
  w.show = () => w.showInactive();
  w.focus = () => {};
});
await import(pathToFileURL(join(stage, "desktop/main.mjs")).href);
async function wait(f) {
  for (let n = 0; n < 400; n++) {
    const v = await f();
    if (v) return v;
    await sleep(50);
  }
  throw Error("Timed out waiting for workspace");
}
void (async () => {
  try {
    await app.whenReady();
    const win = await wait(() =>
        BrowserWindow.getAllWindows().find(
          (w) => w.webContents.getURL() === "app://paritone/index.html",
        ),
      ),
      wc = win.webContents,
      js = (s) => wc.executeJavaScript(s);
    await wait(() => js('document.body.dataset.ready==="true"'));
    await js(
      `document.querySelector('.app-header [data-action="new"]').click()`,
    );
    await wait(() => js('!!document.querySelector("#generate")'));
    await wait(()=>js("!document.querySelector('#startup-intro') && !!document.querySelector('.workspace')?.getClientRects().length"));
    await js("window.paritoneDesktopHost.setInterfaceZoom(100)");
    await sleep(500);
    wc.debugger.attach();
    const results = [];
    for (const size of [
      [960, 540],
      [1600, 1000],
    ]) {
      win.setMinimumSize(320, 240);
      win.setContentSize(...size);
      const actual = win.getContentSize(),
        bounds = win.getBounds();
      win.setBounds({
        ...bounds,
        width: bounds.width + size[0] - actual[0],
        height: bounds.height + size[1] - actual[1],
      });
      wc.setZoomFactor(1);
      await sleep(400);
      const native = win.getContentSize();
      await wc.debugger.sendCommand("Page.captureScreenshot", {
        format: "png",
      });
      await sleep(750);
      const viewport = await js(
        '({width:innerWidth,height:innerHeight,dpr:devicePixelRatio,generate:!!document.querySelector("#generate"),workspace:document.querySelectorAll(".workspace").length})',
      );
      const { data } = await wc.debugger.sendCommand("Page.captureScreenshot", {
        format: "png",
      });
      const png = Buffer.from(data, "base64");
      writeFileSync(join(out, size.join("x") + ".png"), png);
      results.push({
        requested: size,
        native,
        viewport,
        physical: [png.readUInt32BE(16), png.readUInt32BE(20)],
      });
    }
    writeFileSync(join(out, "result.json"), JSON.stringify(results, null, 2));
    console.log(out, JSON.stringify(results));
    if (
      results.some(
        (r) =>
          r.viewport.width !== r.requested[0] ||
          r.viewport.height !== r.requested[1],
      )
    )
      throw Error("Viewport mismatch");
    app.exit(0);
  } catch (e) {
    console.error(e);
    app.exit(1);
  }
})();
