// Run with the bundled Electron from the workspace after npm run build.
import { app, BrowserWindow, screen } from "electron";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as pause } from "node:timers/promises";
import sharp from "sharp";
import { verifyBuildIdentity } from "./lib/build-identity.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const base = resolve(process.env.PARITONE_PS_GUIDE_AUDIT_DATA || join(root, "tests", "fixtures", "ps-guide"));
const evidence = join(root, ".build", "checks", "ps-guide");
mkdirSync(evidence, { recursive: true });
const output = mkdtempSync(join(evidence, "desktop-"));
const identity = verifyBuildIdentity(root);
const report = { sourceSha256: identity.sourceSha256, gitHead: identity.gitHead, electron: process.versions.electron, checks: [], screenshots: {} };
mkdirSync(join(output, "profile"));
app.setPath("userData", join(output, "profile"));
const visible = process.argv.includes("--visible");
if (!visible) app.on("browser-window-created", (_, win) => {
  win.setSkipTaskbar(true);
  win.setOpacity(0);
  win.show = () => win.showInactive();
  win.focus = () => {};
});
const windows = (page) => BrowserWindow.getAllWindows().find((win) => win.webContents.getURL().split(/[?#]/, 1)[0].endsWith(`/${page}.html`));
async function until(fn, label, timeout = 24000) {
  const end = Date.now() + timeout;
  do {
    const result = await fn();
    if (result) return result;
    await pause(100);
  } while (Date.now() < end);
  throw new Error(label);
}
const q = (selector) => `document.querySelector(${JSON.stringify(selector)})`;
const js = (win, code) => win.webContents.executeJavaScript(code);
const wait = (win, code, label, ms) => until(() => js(win, code), label, ms);
const click = (win, selector) => js(win, `(() => { const node = ${q(selector)}; if (!node || node.disabled) throw Error(${JSON.stringify(selector)}); node.focus(); node.click(); })()`);
const state = (win) => js(win, `window.paritoneDesktopHost.guide.getSnapshot()`);
const note = (label) => { report.checks.push(label); console.log(`PASS ${label}`); };
async function loadImage(win, selector, path, name = basename(path)) {
  const bytes = readFileSync(path).toString("base64");
  await js(win, `(() => { const dt = new DataTransfer(); dt.items.add(new File([Uint8Array.fromBase64(${JSON.stringify(bytes)})], ${JSON.stringify(name)}, { type: 'image/png' })); const input = ${q(selector)}; input.files = dt.files; input.dispatchEvent(new Event('change', { bubbles: true })); })()`);
}
async function capture(win, name) {
  await pause(180);
  const shot = (await win.webContents.capturePage(undefined, { stayHidden: true })).toPNG();
  assert(shot.length > 10000, `Blank capture: ${name}`);
  writeFileSync(join(output, `${name}.png`), shot);
  const layout = await js(win, `(() => ({viewport: [innerWidth, innerHeight], dpr: devicePixelRatio, overflow: [...document.querySelectorAll('.operation-guide,.og-header,.og-footer,.og-scroll')].map(x => [x.className, x.scrollWidth - x.clientWidth])}))()`);
  report.screenshots[name] = { outer: win.getSize(), ...layout, scale: screen.getDisplayMatching(win.getBounds()).scaleFactor, pixels: [shot.readUInt32BE(16), shot.readUInt32BE(20)] };
  for (const [name, delta] of layout.overflow) assert(delta <= 1, `Horizontal clipping: ${name} (${delta})`);
}
async function key(win, key, windowsVirtualKeyCode) {
  const api = win.webContents.debugger;
  if (!api.isAttached()) api.attach("1.3");
  const character = key === "Enter" ? "\r" : undefined;
  await api.sendCommand("Input.dispatchKeyEvent", { type: character ? "keyDown" : "rawKeyDown", key, code: key, windowsVirtualKeyCode, text: character });
  await api.sendCommand("Input.dispatchKeyEvent", { type: "keyUp", key, code: key, windowsVirtualKeyCode });
}

let guide, main;
await import("../desktop/main.mjs");
void app.whenReady().then(async () => {
try {
  main = await until(() => windows("index"), "No Electron workspace");
  await wait(main, `document.body.dataset.ready === 'true'`, "Workspace not ready");
  await js(main, `document.querySelector('#startup-intro')?.remove(); window.paritoneDesktopHost.setInterfaceZoom(100)`);
  const fixture = (name) => join(base, "fixtures", name);
  const c = join(base, "results", "C-native-stack.png");
  async function match(reference) {
    await click(main, '.app-header [data-action="new"]');
    await wait(main, `!!${q("#source-file")}`, "New workspace did not open");
    for (const [slot, name] of [["source", "A-portrait.png"], ["reference", reference]]) {
      await loadImage(main, `#${slot}-file`, fixture(name));
      await wait(main, `${q(`#${slot}-name`)}.title.includes(${JSON.stringify(name)})`, `Import failed: ${name}`);
    }
    await click(main, "#generate");
    await wait(main, `${q("#result-image")}.naturalWidth > 0 && !${q("#ps-guide")}.disabled`, "No usable match result");
    await click(main, '[data-recipe-tab="output"]');
  }
  await match("B-portrait-cool.png");
  await click(main, "#ps-guide");
  guide = await until(() => windows("guide"), "No Electron guide window");
  await wait(guide, `!!${q(".og-layer-card")}`, "A/B guide was not generated", 75000);
  await until(async () => (await state(guide)).highlights?.length, "Highlight analysis did not arrive", 35000);
  const start = await state(guide);
  const initialId = start.guide.recipe.id;
  const mainAB = start.projectToken;
  assert.equal(start.guide.recipe.layers.length, 4);
  assert.deepEqual(start.guide.recipe.layers.map((l) => l.adjustment.tool), ["tone-curve", "rgb-curves", "hue-saturation", "selective-color"]);
  const readback = JSON.parse(readFileSync(join(base, "results", "pixel-and-psd-readback.json"), "utf8")).psd.bottom_to_top;
  const [tone, curves, hue, selective] = start.guide.recipe.layers.map((l) => l.adjustment);
  const points = (list) => list.map(({ input, output }) => [input, output]);
  assert.deepEqual(points(tone.points), readback[2].curves_input_output.RGB);
  for (const [channel, values] of Object.entries(curves.channels)) assert.deepEqual(points(values), readback[3].curves_input_output[channel]);
  assert.equal(hue.colorize, readback[4].colorize);
  for (const [name, value] of Object.entries(readback[4].HSL)) {
    const range = hue.ranges[name === "master" ? name : `${name}s`];
    assert.deepEqual(range ? [range.hue, range.saturation, range.lightness] : [0, 0, 0], value);
  }
  assert.equal(selective.method, readback[5].method);
  for (const [name, value] of Object.entries(readback[5].CMYK)) {
    const range = selective.ranges[`${name}s`];
    assert.deepEqual(range ? [range.cyan, range.magenta, range.yellow, range.black] : [0, 0, 0, 0], value);
  }
  report.abReadback = "4/4 candidate adjustment layers match the earlier native PSD readback; no fresh manual entry in this test.";
  const risk = start.highlights[2].find((h) => h.channel === 2);
  assert(risk?.current > risk?.previous && risk?.current > risk?.target, "A/B third layer should flag a blue-channel increase");
  report.ab = { recipe: start.guide.recipe, highlights: start.highlights };
  for (const size of [[440, 720], [360, 420]]) {
    guide.setSize(...size);
    await click(guide, '[data-g="brief"]');
    await wait(guide, `!!${q(".og-preparation")} && !!${q(".og-param-group")}`, "Preparation or parameter table missing");
    assert.match(await js(guide, `${q(".og-layer-card")}.textContent`), /穿透.*刻度 0–255/s);
    const reachable = await js(guide, `(() => { const table = ${q(".og-param-group")}; const scroll = ${q(".og-scroll")}; table.scrollIntoView({block:'center'}); const t = table.getBoundingClientRect(), s = scroll.getBoundingClientRect(), b = ${q('[data-g="complete"]')}.getBoundingClientRect(); const ok = t.top < s.bottom && t.bottom > s.top && b.bottom <= innerHeight + 1; scroll.scrollTop = 0; return ok; })()`);
    assert(reachable, `Parameters or action unreachable at ${size.join("x")}`);
    await capture(guide, `01-guide-${size.join("x")}`);
  }
  await js(guide, `${q('[data-g="more"]')}.focus()`);
  await key(guide, "Enter", 13);
  await wait(guide, `!!${q("#og-more-menu")} && ${q("#og-more-menu")}.contains(document.activeElement)`, "Menu keyboard focus missing");
  await key(guide, "Escape", 27);
  await wait(guide, `!${q("#og-more-menu")} && document.activeElement === ${q('[data-g="more"]')}`, "Escape did not return keyboard focus");
  note("A/B generates four layers; native guide layout, keyboard and layer 3 blue risk");
  for (let i = 0; i < 4; i++) {
    if (i === 2) {
      await js(guide, `${q(".og-layer-card .og-risk")}.scrollIntoView({ block: 'start' })`);
      await capture(guide, "02-layer-3-risk");
    }
    await click(guide, '[data-g="complete"]');
    await until(async () => (await state(guide)).guide.progress.completed.length === i + 1, `Layer ${i + 1} did not record`);
  }
  assert.match(await js(guide, `${q(".og-finish")}.textContent`), /已记录 4\/4 层.*尚未核对/s);
  await capture(guide, "03-recorded-not-reviewed");
  const broken = join(output, "broken.png");
  writeFileSync(broken, "not a png");
  await loadImage(guide, ".og-import", broken);
  await until(async () => { const s = await state(guide); return !s.task && !!s.error; }, "Damaged PNG was not rejected");
  const wrongSize = join(output, "wrong-size.png");
  await sharp(fixture("A-portrait.png")).resize(432, 288).png().toFile(wrongSize);
  await loadImage(guide, ".og-import", wrongSize);
  await until(async () => { const s = await state(guide); return !s.task && /尺寸不符/.test(s.error); }, "Incorrect dimensions were not rejected");
  assert.equal((await state(guide)).guide.progress.completed.length, 4);
  assert.equal((await state(guide)).guide.calibration, undefined);
  note("Damaged and wrong-size PNG are rejected without resetting recorded steps");
  // The local test C is the original audit's real Photoshop output, not a model render.
  await loadImage(guide, ".og-import", c);
  await until(async () => !!(await state(guide)).images.actual, "Actual result image missing");
  const reviewed = await state(guide);
  report.ab.calibration = reviewed.guide.calibration.error;
  assert.match(await js(guide, `${q(".og-finish")}.textContent`), /导回结果已接近 PARITONE 仿色预览.*这个分数比较 C 和 T/s);
  assert.equal(await js(guide, `!!${q('[data-g="refine"]')}`), false);
  await capture(guide, "04-calibration-c-vs-t");
  await click(guide, '[data-g="compare-reference"]');
  await wait(guide, `Array.from(document.querySelectorAll('.og-comparison img')).filter(i => i.naturalWidth).length === 2`, "Reference/C comparison images did not load");
  assert.match(await js(guide, `${q(".og-comparison")}.textContent`), /不计算逐像素分数/);
  await capture(guide, "05-reference-b-vs-c");
  await click(guide, '[data-g="aux-close"]');
  await click(main, "#save-project");
  await wait(main, `(() => { const s = window.paritoneDiagnostics.stats().session; return !!s.id && !s.dirty; })()`, "A/B not saved");
  const savedId = await js(main, `window.paritoneDiagnostics.stats().session.id`);
  note("A/B 4/4 requires review; actual C import scores T and reference B remains visual only");

  await match("X-unmatched-mono.png");
  await until(async () => (await state(guide)).readOnly, "A/B did not become read-only after new project");
  await click(main, "#ps-guide");
  await click(guide, '[data-g="attach"]');
  await wait(guide, `!!${q(".og-reference-review")} && Array.from(document.querySelectorAll('.og-reference-review img')).filter(i => i.naturalWidth).length === 2`, "Monochrome reference gate or images missing", 30000);
  const x = await state(guide);
  assert.notEqual(x.projectToken, mainAB);
  assert(!x.guide && !x.task && !x.images.actual);
  await capture(guide, "06-monochrome-before-generation");
  await click(guide, '.og-reference-review [data-g="back"]');
  await until(() => !guide.isVisible(), "Return did not hide guide");
  assert(!(await state(guide)).guide);
  await click(main, "#ps-guide");
  await js(guide, `window.paritoneDesktopHost.guide.command(${JSON.stringify({projectToken: x.projectToken, recipeId: null, command: {type: "adopt-preview", key: "expired"}})})`);
  assert(!(await state(guide)).task && !(await state(guide)).guide);
  await click(guide, '[data-g="adopt-preview"]');
  await wait(guide, `!!${q(".og-layer-card")} && !${q(".og-task")}`, "Accepted preview did not generate", 75000);
  await until(async () => (await state(guide)).images.previews.length > 1, "X predicted image missing");
  await click(guide, '[data-g="more"]');
  await click(guide, '.og-more-menu [data-g="compare"]');
  assert.equal(await js(guide, `!!${q('.og-comparison [data-compare="actual"]')}`), false);
  await wait(guide, `Array.from(document.querySelectorAll('.og-comparison img')).filter(i => i.naturalWidth).length === 2`, "X has a broken image after switching from actual");
  await capture(guide, "07-project-switch-predicted");
  await click(guide, '[data-g="aux-close"]');
  const xRecipe = (await state(guide)).guide.recipe;
  const command = (type, fields = {}) => js(guide, `window.paritoneDesktopHost.guide.command(${JSON.stringify({ projectToken: x.projectToken, recipeId: xRecipe.id, command: { type, ...fields } })})`);
  await command("skip", { layerId: xRecipe.layers[0].id });
  await until(async () => (await state(guide)).task, "Skip did not start");
  await command("cancel");
  assert.equal((await state(guide)).guide.recipe.id, xRecipe.id);
  await command("skip", { layerId: xRecipe.layers[0].id });
  await until(async () => (await state(guide)).guide.recipe.id !== xRecipe.id, "Skip did not produce adjusted recipe", 75000);
  const xAfter = await state(guide);
  assert.match(xAfter.notice, /可能再次出现同一种工具/);
  assert.equal(xAfter.guide.progress.skipped.length, 1);
  report.x = { before: xRecipe, after: xAfter.guide.recipe };
  await capture(guide, "08-skip-recalculated");
  note("Black-and-white review gates generation; return does not generate, project switch clears C, skip cancellation preserves recipe");

  await click(main, "#save-project");
  await wait(main, `(() => { const s = window.paritoneDiagnostics.stats().session; return !!s.id && !s.dirty; })()`, "A/X not saved");
  await click(main, '.app-header [data-go="projectLibrary"]');
  const savedCard = `.project-cover[data-open="${savedId}"]`;
  await wait(main, `!!${q(savedCard)}`, "Saved project list missing");
  await click(main, savedCard);
  await wait(main, `window.paritoneDiagnostics.stats().session.id === ${JSON.stringify(savedId)} && !!${q('#ps-guide')} && !${q('#ps-guide')}.disabled`, "Saved workspace could not reopen", 45000);
  await click(main, '[data-recipe-tab="output"]');
  await click(main, "#ps-guide");
  await click(guide, '[data-g="attach"]');
  await until(async () => {
    const s = await state(guide);
    return s.guide?.recipe.id === initialId && s.guide.progress.completed.length === 4 && !!s.images.actual;
  }, "A/B progress and actual result did not reopen");
  await capture(guide, "09-reopened-ab");
  note("Saved A/B reopens with same recipe ID, 4/4 and actual C");
} catch (error) {
  report.error = error.stack;
  report.windows = BrowserWindow.getAllWindows().map((w) => w.webContents.getURL());
  if (main && !main.isDestroyed()) report.workspaceState = await js(main, `window.paritoneDiagnostics?.stats().session`).catch(() => null);
  if (guide && !guide.isDestroyed()) report.guideMessage = await js(guide, `document.body.innerText`).catch(() => "");
  console.error(error);
  app.exitCode = 1;
} finally {
  writeFileSync(join(output, "receipt.json"), JSON.stringify(report, null, 2));
  console.log(output);
  app.exit(report.error ? 1 : 0);
}
});
