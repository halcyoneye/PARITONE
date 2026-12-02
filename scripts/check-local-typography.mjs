import { app, BrowserWindow, screen, session } from "electron";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

const root = fileURLToPath(new URL("../", import.meta.url));
const scratch = join(root, ".build");
const evidence = join(scratch, "checks", "typography");
mkdirSync(evidence, { recursive: true });
const output = mkdtempSync(join(evidence, "desktop-"));
const profile = mkdtempSync(join(scratch, "typography-audit-"));
const fonts = JSON.parse(readFileSync(join(scratch, "typography-local/fonts/local-typography/manifest.json")));
const report = { electron: process.versions.electron, fonts, states: [], remoteRequests: [], fontFailures: [], checks: [] };
const fontPath = "/fonts/local-typography/";
const permitted = /LeeeafHei|狸叶黑体|ZhuoJianGanLanJianTi|Passeggero|ZKXWLOGOT/i;
const fallback = new Map();

process.env.PARITONE_LOCAL_TYPOGRAPHY = "1";
mkdirSync(profile, { recursive: true });
app.setPath("userData", profile);
app.commandLine.appendSwitch("user-data-dir", profile);
app.on("browser-window-created", (_, win) => {
  win.setSkipTaskbar(true);
  win.setOpacity(0);
  win.show = () => win.showInactive();
  win.focus = () => {};
});
void app.whenReady().then(() => {
  const local = session.defaultSession.webRequest;
  local.onBeforeRequest({ urls: ["http://*/*", "https://*/*"] }, ({ url }, callback) => {
    report.remoteRequests.push(url);
    callback({ cancel: true });
  });
  local.onCompleted({ urls: ["app://paritone/*"] }, ({ url, statusCode, resourceType }) => {
    if (resourceType === "font" && (statusCode >= 400 || !new URL(url).pathname.startsWith(fontPath))) {
      report.fontFailures.push({ url, statusCode });
    }
  });
  local.onErrorOccurred({ urls: ["app://paritone/*"] }, ({ url, resourceType, error }) => {
    if (resourceType === "font") report.fontFailures.push({ url, error });
  });
});

const run = (win, fn, ...args) => win.webContents.executeJavaScript(`(${fn.toString()})(...${JSON.stringify(args)})`);
const find = (name) => BrowserWindow.getAllWindows().find(w => w.webContents.getURL().endsWith(`/${name}.html`));
const wait = async (read, label, timeout = 14000) => {
  for (const start = Date.now(); Date.now() - start < timeout;) {
    try { const value = await read(); if (value) return value; } catch {}
    await delay(90);
  }
  throw new Error(label);
};
const exists = (w, selector) => run(w, s => !!document.querySelector(s)?.getClientRects().length, selector);
const click = (w, selector) => run(w, s => {
  const el = document.querySelector(s);
  if (!el || el.disabled) throw Error(s);
  el.focus(); el.click();
}, selector);
const escape = async (w) => {
  for (const type of ["rawKeyDown", "keyUp"]) {
    await w.webContents.debugger.sendCommand("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  }
};
const resize = async (w, size, zoom = 100, outer = false) => {
  if (outer) w.setSize(...size);
  else w.setContentSize(...size);
  await run(outer ? find("index") : w, n => window.paritoneDesktopHost.setInterfaceZoom(n), zoom);
  await delay(350);
};
const importPhoto = (win, selector, name, path, mime = "image/png") => run(win, (s, n, image, type) => {
  const el = document.querySelector(s);
  const dt = new DataTransfer();
  dt.items.add(new File([Uint8Array.fromBase64(image)], n, { type }));
  el.files = dt.files;
  el.dispatchEvent(new Event("change", { bubbles: true }));
}, selector, name, readFileSync(path).toString("base64"), mime);

async function capture(win, name, requested, { roles = {}, text = true } = {}) {
  if (name !== "00-startup") await delay(240);
  const api = win.webContents.debugger;
  if (!api.isAttached()) {
    api.attach("1.3");
    await api.sendCommand("DOM.enable");
    await api.sendCommand("CSS.enable");
  }
  const layout = await run(win, async (sample) => {
    await document.fonts.ready;
    const paints = [...document.querySelectorAll("body *")].filter(el =>
      el.getClientRects().length && getComputedStyle(el).visibility === "visible" &&
      Array.from(el.childNodes).some(node => node.nodeType === 3 && node.textContent.trim()));
    if (sample) paints.forEach((el, i) => el.setAttribute("data-type-audit", i));
    const boxes = {};
    for (const selector of [".desktop-caption", ".caption-nav", ".hero h1", ".hero-right", ".og-header", ".og-scroll", ".og-footer", ".workspace .parameter output"]) {
      const el = document.querySelector(selector);
      if (el?.getClientRects().length) boxes[selector] = { overflowX: el.scrollWidth - el.clientWidth, width: el.clientWidth };
    }
    return { viewport: [innerWidth, innerHeight], dpr: devicePixelRatio, pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth, boxes };
  }, text);
  const { root: { nodeId } } = await api.sendCommand("DOM.getDocument");
  const actualRoles = {};
  const readFonts = async id => (await api.sendCommand("CSS.getPlatformFontsForNode", { nodeId: id })).fonts;
  for (const [selector, expected] of Object.entries(roles)) {
    const { nodeId: id } = await api.sendCommand("DOM.querySelector", { nodeId, selector });
    assert(id, `${name}: no ${selector}`);
    const use = await readFonts(id);
    actualRoles[selector] = use;
    assert(use.some(f => f.isCustomFont && new RegExp(expected, "i").test(`${f.familyName} ${f.postScriptName}`)), `${name}: ${selector} expected ${expected}; got ${JSON.stringify(use)}`);
  }
  let scanned = 0;
  if (text) {
    const { nodeIds } = await api.sendCommand("DOM.querySelectorAll", { nodeId, selector: "[data-type-audit]" });
    scanned = nodeIds.length;
    for (let i = 0; i < nodeIds.length; i += 60) {
      for (const [id, use] of await Promise.all(nodeIds.slice(i, i + 60).map(async id => [id, await readFonts(id)]))) {
        for (const f of use.filter(f => !f.isCustomFont || !permitted.test(`${f.familyName} ${f.postScriptName}`))) {
          const { outerHTML } = await api.sendCommand("DOM.getOuterHTML", { nodeId: id });
          const key = `${f.familyName} ${outerHTML.replace(/ data-type-audit="\d+"/g, "").slice(0, 550)}`;
          if (!fallback.has(key)) fallback.set(key, { state: name, font: f, element: outerHTML.slice(0, 550) });
        }
      }
    }
    await run(win, () => document.querySelectorAll("[data-type-audit]").forEach(el => el.removeAttribute("data-type-audit")));
  }
  const png = await wait(async () => {
    const image = (await win.webContents.capturePage(undefined, { stayHidden: true })).toPNG();
    return image.length > 10000 ? image : null;
  }, `${name}: no composed PNG`, 5000);
  writeFileSync(join(output, `${name}.png`), png);
  report.states.push({ name, requested, outer: win.getSize(), content: win.getContentSize(), zoom: win.webContents.getZoomFactor(), osScale: screen.getDisplayMatching(win.getBounds()).scaleFactor, ...layout, pixels: [png.readUInt32BE(16), png.readUInt32BE(20)], scanned, actualRoles });
  console.log(name, layout.viewport, `${scanned} text nodes`, `overflow=${layout.pageOverflow}`, `fallbacks=${fallback.size}`);
}

await import("../desktop/main.mjs");
void app.whenReady().then(async () => {
try {
  const normal = [1440, 900];
  const minimum = [960, 540];
  const main = await wait(() => find("index"), "No PARITONE main window");
  await wait(() => exists(main, "#startup-intro .startup-intro__caption"), "No startup caption");
  await capture(main, "00-startup", "default", { roles: { ".startup-intro__caption": "Leeeaf|狸叶" }, text: false });
  await wait(() => run(main, () => document.body.dataset.ready === "true"), "Workspace did not boot");
  await escape(main);
  await wait(() => run(main, () => !document.querySelector("#startup-intro") && !document.documentElement.dataset.startupIntro && Number(getComputedStyle(document.querySelector(".app-header .brand-art")).opacity) > 0.95), "Startup did not release the title-bar wordmark");
  report.checks.push("Startup Escape restored the title-bar wordmark");
  await resize(main, normal);
  await capture(main, "01-home-normal", normal, { roles: { ".hero h1 em": "Passeggero", ".hero-right p": "Leeeaf|狸叶" } });
  await resize(main, minimum, 85);
  await capture(main, "02-home-min", minimum);
  await click(main, "#open-search");
  await wait(() => exists(main, "#search-dialog[open] #search-results button"), "Search did not open");
  await capture(main, "03-search-min", minimum);
  await run(main, () => document.querySelector("#search-dialog [data-close]").click());
  await click(main, ".app-header [data-go=referenceArchive]");
  await wait(() => exists(main, ".archive-open"), "Archive did not load");
  await capture(main, "04-archive-min", minimum);
  await click(main, ".archive-open");
  await wait(() => exists(main, ".archive-detail[open]"), "Archive reader did not open");
  await capture(main, "05-archive-reading-min", minimum, { roles: { ".archive-detail .dialog-content > h2": "ZhuoJianGanLanJianTi" } });
  await click(main, ".archive-detail .close-button");
  await click(main, ".app-header [data-go=projectLibrary]");
  await wait(() => exists(main, ".project-grid"), "Library did not open");
  await capture(main, "06-library-min", minimum);
  await click(main, ".app-header [data-go=batchTasks]");
  await wait(() => exists(main, ".batch-page"), "Batch did not open");
  await capture(main, "07-batch-min", minimum);
  await click(main, ".app-header [data-action=new]");
  await wait(() => exists(main, ".workspace .empty-photo"), "Empty workspace did not open");
  await capture(main, "08-workspace-empty-min", minimum);

  const fixture = resolve(process.env.PARITONE_PS_GUIDE_AUDIT_DATA || join(root, "tests/fixtures/ps-guide"), "fixtures");
  for (const [slot, label, file] of [["source", "长文件名测试_户外风景_暖色原图.png", "A-portrait.png"], ["reference", "冷色独立参考照片.png", "B-portrait-cool.png"]]) {
    await importPhoto(main, `#${slot}-file`, label, join(fixture, file));
    await wait(() => run(main, (s, l) => document.querySelector(`#${s}-name`)?.title.includes(l), slot, label), `Import failed: ${slot}`);
  }
  await click(main, "#generate");
  await wait(() => run(main, () => document.querySelector("#result-image")?.naturalWidth > 0), "No generated result", 60000);
  await click(main, '[data-recipe-tab="adjust"]');
  await resize(main, normal);
  await capture(main, "09-workspace-result-normal", normal, { roles: { "#out-toneStrength": "Leeeaf|狸叶" } });
  const align = await run(main, () => {
    const out = document.querySelector("#out-toneStrength");
    const previous = out.textContent;
    const positions = ["0", "9", "100"].map(n => {
      out.textContent = n;
      return Math.round(out.getBoundingClientRect().right);
    });
    out.textContent = previous;
    return positions;
  });
  assert(align.every(x => x === align[0]), `Numeric slot shifted: ${align}`);
  report.checks.push({ numericRightEdges: align });
  await resize(main, minimum, 85);
  await capture(main, "10-workspace-result-min", minimum);
  await click(main, '[data-recipe-tab="output"]');
  await capture(main, "11-workspace-output-min", minimum);
  await click(main, "#ps-guide");
  const guide = await wait(() => find("guide"), "No independent guide window");
  await wait(() => exists(guide, ".og-layer-card"), "No guide layer", 70000);
  await resize(guide, [650, 820], 100, true);
  await capture(guide, "12-guide-normal", [650, 820], { roles: { ".og-layer-card h1": "Leeeaf|狸叶" } });
  await resize(guide, [360, 420], 85, true);
  await capture(guide, "13-guide-min", [360, 420]);
  const reached = await run(guide, () => {
    const area = document.querySelector(".og-scroll");
    area.scrollTop = area.scrollHeight;
    return Math.abs(area.scrollHeight - area.clientHeight - area.scrollTop) <= 2;
  });
  assert(reached, "Guide scroll does not reach end");
  await capture(guide, "14-guide-min-end", [360, 420], { text: false });
  await run(guide, () => {
    const el = document.createElement("div");
    el.id = "type-symbol-check";
    el.textContent = "ΔE00 −0.35 +12.50 ±0.2 100% 6500 K 1600 × 2400 #AF7B50 1/125 ISO ° µ → ← … － ％ ＋";
    document.querySelector(".og-scroll").prepend(el);
    document.querySelector(".og-scroll").scrollTop = 0;
  });
  await resize(guide, [650, 820], 100, true);
  await capture(guide, "15-guide-symbols", [650, 820], { roles: { "#type-symbol-check": "ZKXWLOGOT" } });
  await run(guide, () => document.querySelector("#type-symbol-check").remove());
  await click(guide, '[data-g="more"]');
  await wait(() => exists(guide, "#og-more-menu"), "Guide menu did not open");
  await escape(guide);
  await wait(() => run(guide, () => !document.querySelector("#og-more-menu") && document.activeElement?.getAttribute("data-g") === "more"), "Guide focus did not return after Escape");
  report.checks.push("Guide keyboard Escape returned to More");
  guide.close();
  await click(main, "#view-3d");
  await wait(() => run(main, () => window.paritoneDiagnostics.stats().viewer?.photos === 3), "Three-layer desktop viewer did not open");
  await resize(main, [1000, 920], 100);
  await capture(main, "16-viewer-narrow", [1000, 920]);
  await resize(main, normal, 125);
  await capture(main, "17-viewer-125", normal);
  await click(main, "#viewer-back");
  await wait(() => exists(main, "#view-3d"), "Could not return from viewer");
  await resize(main, minimum, 200);
  await run(main, () => document.querySelector("#generate")?.scrollIntoView({ block: "center" }));
  await capture(main, "18-workspace-200", minimum);
  await resize(main, minimum, 85);
  const raw = process.env.PARITONE_TYPOGRAPHY_RAW_FIXTURE || join(root, ".design-audit-20261119/samples/layout-audit-synthetic.dng");
  if (existsSync(raw)) {
    await importPhoto(main, "#source-file", "RAW 字体测试.dng", raw, "application/octet-stream");
    const trigger = await wait(() => run(main, () => {
      const button = [...document.querySelectorAll(".workspace button")].find(b => b.textContent.trim() === "RAW 原图显影");
      if (!button || button.disabled || !button.getClientRects().length) return false;
      button.click(); return true;
    }), "Synthetic DNG did not enable RAW editing", 30000);
    assert(trigger);
    await wait(() => run(main, () => document.querySelector(".raw-preview")?.naturalWidth > 0), "RAW developer did not preview", 30000);
    await capture(main, "19-raw-min", minimum, { roles: { "#raw-title": "Leeeaf|狸叶" } });
    await click(main, ".raw-editor .close-button");
  } else report.checks.push("RAW fixture not present in checkout; not tested");
  await click(main, "#open-menu");
  await click(main, '#menu-dialog [data-go="settings"]');
  await wait(() => exists(main, "#theme"), "Settings did not open");
  await run(main, () => {
    const field = document.querySelector("#theme");
    field.value = "dark";
    field.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await wait(() => run(main, () => document.documentElement.dataset.theme === "dark"), "Dark setting failed");
  await resize(main, [1000, 920], 100);
  await capture(main, "20-settings-dark-narrow", [1000, 920]);
  await resize(main, minimum, 200);
  await capture(main, "21-settings-dark-200", minimum);
  await resize(main, [1600, 560], 85);
  await click(main, ".app-header .brand");
  await wait(() => exists(main, ".hero h1"), "Could not return to home");
  await capture(main, "22-home-dark-short", [1600, 560]);
  const largeDisplay = screen.getAllDisplays().find(d => d.scaleFactor === 1 && d.workArea.width >= 1920 && d.workArea.height >= 1080);
  if (largeDisplay) {
    main.setPosition(largeDisplay.workArea.x + 30, largeDisplay.workArea.y + 30);
    await resize(main, [1920, 1080], 100);
    await capture(main, "23-home-dark-large-dpi100", [1920, 1080]);
  } else report.checks.push("1920×1080 on physical 100% DPI display not available");
  assert.equal(report.remoteRequests.length, 0, "Unexpected network request with isolated desktop offline");
  assert.equal(report.fontFailures.length, 0, "Old or missing font requested");
  const overflows = report.states.filter(s => s.pageOverflow > 1 && !s.name.startsWith("00"));
  assert.deepEqual(overflows.map(s => [s.name, s.pageOverflow]), [], "Page horizontal overflow");
  assert.equal(fallback.size, 0, "Rendered text used fonts outside the candidate: see receipt");
  report.success = true;
} catch (error) {
  report.error = error.stack;
  console.error(error);
} finally {
  report.fallbacks = Array.from(fallback.values());
  writeFileSync(join(output, "receipt.json"), JSON.stringify(report, null, 2));
  console.log(`Typography desktop evidence: ${output}`);
  app.exit(report.success ? 0 : 1);
}
});
