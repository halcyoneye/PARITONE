// npm run build && node scripts/check-kyant-glass.mjs
import assert from "node:assert/strict";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const script = fileURLToPath(import.meta.url);
const root = join(dirname(script), "..");

if (process.versions.electron) {
  const { app } = await import("electron");
  assert(process.env.PT_KYANT_RECEIPTS);
  app.setPath("userData", join(process.env.PT_KYANT_RECEIPTS, "profile"));
  app.on("browser-window-created", (_, win) => {
    win.setSkipTaskbar(true);
    win.setOpacity(0);
    win.setIgnoreMouseEvents(true);
    win.show = () => win.showInactive();
    win.focus = () => {};
    win.webContents.setBackgroundThrottling(false);
  });
  await import(pathToFileURL(join(root, "desktop", "main.mjs")));
} else {
  const { SPECTRUM, roundedField, lensVector, highlight } = await import("../src/paritone/kyant-glass-model.ts");
  const { springResponse, buttonPose } = await import("../src/paritone/kyant-glass-motion.ts");
  const close = (a, b, error = 1e-8) => assert(Math.abs(a - b) < error, `${a} != ${b}`);
  for (let i = 1; i < 5; i++) close(SPECTRUM.reduce((a, tap) => a + tap[i], 0), 1);
  assert.equal(SPECTRUM.length, 7);
  const field = (x, y) => roundedField(x, y, 100, 40, [12, 12, 12, 12]);
  const spec = { height: 12, amount: 24, depth: false, dispersion: false };
  const left = field(0, 20);
  close(left.sd, 0);
  close(lensVector(left, spec)[0], 24);
  close(lensVector(field(6, 20), spec)[0], 24 * (1 - Math.sqrt(0.75)));
  assert.deepEqual(lensVector(field(12, 20), spec), [0, 0, 0]);
  assert.equal(highlight(left, true).white, false);
  assert.equal(highlight(field(100, 20), true).white, true);
  close(highlight(left, false).intensity, Math.SQRT1_2);
  close(buttonPose(100, 40, 0, 0, 1).sx, 1.1);
  assert(buttonPose(100, 40, 20, 0, 1).x > 0);
  close(springResponse(0, 0.5, 300, -1, 2)[1], 2);
  close(springResponse(1, 1, 1000, -1)[0], 0);

  const { _electron } = await import("playwright");
  const { default: sharp } = await import("sharp");
  const stage = join(root, ".build", "kyant-review");
  await mkdir(stage, { recursive: true });
  const output = await mkdtemp(join(stage, "pixels-"));
  const receipt = { unit: "pass" };
  const application = await _electron.launch({ args: [script], cwd: root, env: { ...process.env, PT_KYANT_RECEIPTS: output } });
  try {
    const page = await application.firstWindow();
    page.setDefaultTimeout(12000);
    const capture = async (name) => {
      const data = await page.screenshot({ path: join(output, name + ".png") });
      return sharp(data).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    };
    const animate = async (selector, press, during) => {
      const locator = page.locator(selector);
      await locator.scrollIntoViewIfNeeded();
      const box = await locator.boundingBox();
      const hit = await locator.evaluate((el, { x, y }) => el.contains(document.elementFromPoint(x, y)), { x: box.x + box.width * press, y: box.y + box.height / 2 });
      assert(hit, `Pointer would not hit ${selector}`);
      await page.mouse.move(box.x + box.width * press, box.y + box.height / 2);
      await page.mouse.down();
      await during(box);
    };
    await page.waitForFunction(() => document.body.dataset.ready === "true" && !document.querySelector("#startup-intro"));
    await application.evaluate(({ BrowserWindow, screen }) => {
      const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith("/index.html"));
      assertSafe();
      const display = screen.getAllDisplays().find((d) => d.scaleFactor === 1);
      if (!display) throw Error("1x display unavailable");
      win.setPosition(display.workArea.x + 12, display.workArea.y + 12);
      win.setContentSize(1440, 900);
      function assertSafe() { if (!win || win.isFocused() || win.getOpacity() !== 0) throw Error("Window must be inactive and transparent"); }
    });
    await page.waitForFunction(() => innerWidth === 1440 && innerHeight === 900 && devicePixelRatio === 1);
    receipt.viewport = await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio]);
    await animate("#home .cta", 0.5, async (box) => {
      await page.waitForFunction(() => Number(document.querySelector("#home .cta").style.getPropertyValue("--kyant-press")) > 0.8);
      await capture("button-pressed");
      await page.mouse.move(box.x + box.width + 120, box.y - 50);
      await page.mouse.up();
    });
    await page.waitForFunction(() => !document.querySelector("#home .cta[data-kyant-press]"));
    assert.equal(await page.locator("#home").isVisible(), true);
    receipt.button = "pass";
    await page.locator("#home .cta").evaluate((el) => el.click());
    await page.locator("#source-file").setInputFiles(join(root, "public/photography/warm-landscape.jpg"));
    await page.locator("#reference-file").setInputFiles(join(root, "public/photography/cool-landscape.jpg"));
    await page.locator("#generate").evaluate(async (el) => {
      while (el.disabled) await new Promise(requestAnimationFrame);
      el.click();
    });
    await page.waitForFunction(() => window.paritoneDiagnostics.stats().session.result && !window.paritoneDiagnostics.stats().session.busy);
    await page.locator('[data-liquid-selection=compare] [data-mode=split]').evaluate((el) => el.click());
    await page.waitForFunction(() => document.querySelector('.compare-handle[data-glass-optics="svg-backdrop"]'));
    const region = await page.evaluate(() => {
      const handle = document.querySelector(".compare-handle");
      const filter = handle.style.getPropertyValue("--gb-refraction");
      const def = document.getElementById(filter.slice(5, -1));
      if (def.querySelectorAll("feDisplacementMap").length !== 7) throw Error("Missing native spectral taps");
      const panel = document.createElement("div");
      panel.id = "kyant-optics-fixture";
      panel.style.cssText = "position:fixed;z-index:9999;left:100px;top:180px;width:140px;height:90px;background:repeating-linear-gradient(137deg,#222 0px,#222 3px,#ddd 4px,#ddd 7px,#222 8px);";
      const lens = document.createElement("span");
      const w = Number(def.getAttribute("width")), h = Number(def.getAttribute("height"));
      lens.style.cssText = `position:absolute;left:40px;top:24px;width:${w}px;height:${h}px;border-radius:${getComputedStyle(handle).borderRadius};backdrop-filter:${filter};`;
      panel.append(lens); document.body.append(panel);
      return { x: 140, y: 204, w, h, filter };
    });
    const on = await capture("dispersion-on");
    await page.locator("#kyant-optics-fixture span").evaluate((el) => el.style.backdropFilter = "blur(.6px)");
    const off = await capture("dispersion-off");
    let chromatic = 0, control = 0, outside = 0;
    const skew = (b, i) => Math.max(b[i], b[i + 1], b[i + 2]) - Math.min(b[i], b[i + 1], b[i + 2]);
    for (let y = 200; y < 208 + region.h; y++) for (let x = 136; x < 144 + region.w; x++) {
      const i = (y * on.info.width + x) * 3;
      if (x < region.x || x >= region.x + region.w || y < region.y || y >= region.y + region.h) {
        if (on.data[i] !== off.data[i] || on.data[i + 1] !== off.data[i + 1] || on.data[i + 2] !== off.data[i + 2]) outside++;
      } else {
        if (skew(on.data, i) > 4) chromatic++;
        if (skew(off.data, i) > 4) control++;
      }
    }
    receipt.pixels = { region, chromatic, control, outside, image: [on.info.width, on.info.height] };
    assert(chromatic > 10, `Background did not disperse: ${chromatic}`);
    assert.equal(control, 0);
    assert.equal(outside, 0);
    await page.locator("#kyant-optics-fixture").evaluate((el) => el.remove());
    const compare = '[data-liquid-selection="compare"]';
    const target = await page.locator(`${compare} [data-mode="result"]`).boundingBox();
    await animate(`${compare} [data-mode="split"]`, 0.5, async (box) => {
      await page.mouse.move(target.x + target.width / 2, box.y + box.height / 2, { steps: 6 });
      await page.waitForFunction(() => document.querySelector('[data-liquid-selection="compare"] .liquid-selection[data-glass-moving]'));
      await page.mouse.up();
    });
    await page.waitForFunction(() => document.querySelector('[data-liquid-selection="compare"] [data-mode="result"][aria-pressed="true"]'));
    receipt.selectionDrag = "pass";
    await page.locator("#recipe-tab-adjust").evaluate((el) => el.click());
    await animate("#toneStrength", 0.45, async (box) => {
      await page.waitForFunction(() => document.querySelector('#toneStrength[data-kyant-knob="true"]'));
      const before = await page.locator("#toneStrength").inputValue();
      await page.mouse.move(box.x + box.width * 0.67, box.y + box.height / 2, { steps: 5 });
      assert.notEqual(await page.locator("#toneStrength").inputValue(), before);
      await capture("slider-pressed");
      await page.mouse.up();
      assert.equal(await page.locator(".kyant-control-knob").count(), 0);
    });
    receipt.slider = "pass";
    await page.locator('#menu-dialog [data-go="settings"]').evaluate((el) => el.click());
    await animate("#music", 0.5, async () => {
      await page.waitForFunction(() => document.querySelector('#music[data-kyant-knob="true"]'));
      const before = await page.locator("#music").isChecked();
      await capture("switch-pressed");
      await page.mouse.up();
      assert.equal(await page.locator("#music").isChecked(), !before);
      assert.equal(await page.locator(".kyant-control-knob").count(), 0);
    });
    receipt.switch = "pass";
  } catch (error) {
    receipt.error = String(error.stack ?? error);
    throw error;
  } finally {
    await writeFile(join(output, "receipt.json"), JSON.stringify(receipt, null, 2));
    console.log(output, receipt);
    await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((win) => win.destroy())).catch(() => {});
    await application.close();
  }
}
