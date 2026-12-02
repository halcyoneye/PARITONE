// Run with Electron after building. Never use the existing desktop profile.
import { app, BrowserWindow, nativeTheme } from "electron";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { release } from "node:os";
import {evaluateDesktop} from './lib/desktop-probe.mjs';
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";

const base = fileURLToPath(new URL("../.build/theme-check/", import.meta.url));
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, "sample-"));
app.setPath("userData", join(output, "profile"));
app.on("browser-window-created", (_, window) => {
  window.setSkipTaskbar(true);
  window.show = () => window.showInactive();
  window.focus = () => {};
});
await import("../desktop/main.mjs");

const js = (window, script) => evaluateDesktop(window.webContents,script);
const waitFor = async (check, message) => {
  for (let i = 0; i < 200; i++) {
    const result = await check();
    if (result) return result;
    await sleep(40);
  }
  throw new Error(message);
};
const findWindow = (page) => waitFor(() => BrowserWindow.getAllWindows()
  .find((window) => window.webContents.getURL() === `app://paritone/${page}.html`), page);
const click = (window, selector) => js(window, `document.querySelector(${JSON.stringify(selector)}).click(); true`);
const capture = async (window, name) => {
  const bitmap = await window.capturePage();
  writeFileSync(join(output, `${name}.png`), bitmap.toPNG());
  return { ...await js(window, `({ css: [innerWidth, innerHeight], dpr: devicePixelRatio })`), pixels: bitmap.getSize() };
};

const probe = (window) => js(window, `(() => {
  const root = document.documentElement;
  const style = getComputedStyle(root);
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1;
  const ctx = canvas.getContext('2d', {willReadFrequently:true});
  const hex = (value) => {
    ctx.clearRect(0,0,1,1); ctx.fillStyle = value; ctx.fillRect(0,0,1,1);
    return '#' + Array.from(ctx.getImageData(0,0,1,1).data.slice(0,3), c => c.toString(16).padStart(2,'0')).join('');
  };
  const tokens = ['paper','surface','surface-raised','soft','ink','muted','line','control-edge','action-primary','focus-ring','on-action','selected-surface','selected-ink','window-caption','photo-neutral','channel-red','channel-green','channel-blue','danger-text'];
  const colors = Object.fromEntries(tokens.map(token => [token, hex(style.getPropertyValue('--' + token))]));
  const property = (selector, name) => document.querySelector(selector) && getComputedStyle(document.querySelector(selector))[name];
  return { theme: root.dataset.theme, palette: root.dataset.accentPalette, colors,
    documentBackground: hex(style.backgroundColor),
    brandAsset: document.querySelector('.brand .brand-symbol')?.getAttribute('src'),
    stage: property('#photo-stage','backgroundColor'),
    field: property('#project-name','borderTopColor'),
    selected: property('.recipe-tabs [aria-selected=true]','color'),
    reference: property('#reference-placeholder em','color'),
    emptySwatches: [...document.querySelectorAll('.recipe .palette i')].map(el => getComputedStyle(el).backgroundColor),
  };
})()`);

function luminance(hex) {
  return hex.slice(1).match(/../g).map((byte) => Number.parseInt(byte, 16) / 255)
    .map((value) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
    .reduce((sum, value, i) => sum + value * [0.2126, 0.7152, 0.0722][i], 0);
}

function contrast(foreground, background) {
  const [a, b] = [luminance(foreground), luminance(background)].sort((x, y) => y - x);
  return (a + 0.05) / (b + 0.05);
}

const nativeAccent = process.platform === "win32" && Number(release().split(".")[2]) >= 22000 &&
  !nativeTheme.shouldUseHighContrastColors;
async function checkWindow(window, expectedTheme, expectedPalette) {
  let state;
  const result = await waitFor(async () => {
    state = await probe(window);
    if (state.theme !== expectedTheme || state.palette !== expectedPalette) return false;
    if (nativeAccent && String(window.getAccentColor()).toLowerCase() !== state.colors["window-caption"]) return false;
    if (window.getBackgroundColor().toLowerCase() !== state.colors.paper) return false;
    return state;
  }, `Window did not sync ${expectedTheme}/${expectedPalette}`).catch((error) => {
    throw new Error(`${error.message}: ${window.webContents.getURL()} ${state?.theme}/${state?.palette} ` +
      `paper=${window.getBackgroundColor()} vs ${state?.colors.paper}; ` +
      `caption=${nativeAccent ? window.getAccentColor() : 'system'} vs ${state?.colors['window-caption']}`);
  });
  assert.equal(result.documentBackground, result.colors.paper);
  return result;
}

const select = (window, theme) => js(window, `(() => {
  const control = document.querySelector('#theme'); control.value = '${theme}';
  control.dispatchEvent(new Event('change', { bubbles:true }));
})()`);
const go = (window, route) => click(window, `.app-header [data-go="${route}"]`);
const settings = async (window) => {
  await click(window,'#open-menu');
  await click(window,'#menu-dialog [data-go="settings"]');
  await waitFor(() => js(window, `!!document.querySelector('#accent-reset')`), "Open settings");
};
const workspace = async (window) => {
  await click(window, '.app-header nav [data-action="continue"]');
  await waitFor(() => js(window, `!!document.querySelector('#photo-stage')`), "Open workspace");
};
const brandBackground = (window) => js(window, `(() => {
  const control = document.querySelector('#photo-background'); control.value = 'brand';
  control.dispatchEvent(new Event('change', { bubbles:true }));
})()`);

app.whenReady().then(async () => {
  const main = await findWindow("index");
  main.setContentSize(1584, 864);
  await waitFor(() => js(main, `document.body?.dataset.ready === 'true' && !document.querySelector('#startup-intro')`), "Main startup");
  await settings(main);
  await js(main, `(() => { const el = document.querySelector('#reduced'); if (!el.checked) el.click(); })()`);
  const paletteIds = await js(main, `[...document.querySelectorAll('[name=accent-palette]')].map(el => el.value)`);
  assert.equal(paletteIds.length, 12);
  await js(main, `window.paritoneDesktopHost.guide.open()`);
  const guide = await findWindow("guide");
  const rows = [];
  for (const theme of ["light", "dark"]) {
    await select(main, theme);
    let baseline;
    for (const palette of paletteIds) {
      await click(main, `[name=accent-palette][value="${palette}"]`);
      const a = await checkWindow(main, theme, palette);
      const b = await checkWindow(guide, theme, palette);
      assert.deepEqual(a.colors, b.colors);
      const { colors } = a;
      baseline ??= colors;
      if (palette !== "paritone-purple") {
        for (const token of ["paper", "surface", "soft", "ink", "muted", "line", "control-edge", "action-primary", "focus-ring", "selected-surface", "window-caption"])
          assert.notEqual(colors[token], baseline[token], `${theme}/${palette} retained default ${token}`);
      }
      for (const token of ["photo-neutral", "channel-red", "channel-green", "channel-blue", "danger-text"])
        assert.equal(colors[token], baseline[token], `${theme}/${palette} recolored ${token}`);
      for (const [fg, bg] of [["ink", "paper"], ["muted", "surface"], ["on-action", "action-primary"], ["selected-ink", "selected-surface"]])
        assert.ok(contrast(colors[fg], colors[bg]) >= 4.5, `${theme}/${palette}: ${fg} on ${bg}`);
      rows.push({ theme, palette, colors });
    }
    await click(main, "#accent-reset");
    assert.deepEqual((await checkWindow(main, theme, "paritone-purple")).colors, baseline);
    assert.deepEqual((await checkWindow(guide, theme, "paritone-purple")).colors, baseline);
  }
  await workspace(main);
  const neutral = (await probe(main)).stage;
  assert.equal(neutral, "rgb(128, 128, 128)");
  await brandBackground(main);
  const purple = await checkWindow(main, "dark", "paritone-purple");
  const purpleImage = await capture(main, "workspace-dark-purple");
  await settings(main);
  await click(main, '[name=accent-palette][value="fir"]');
  await workspace(main);
  assert.equal((await probe(main)).stage, neutral);
  await brandBackground(main);
  const fir = await checkWindow(main, "dark", "fir");
  for (const key of ["stage", "field", "selected", "reference", "emptySwatches"]) {
    assert.ok(fir[key]?.length, `Missing workspace ${key}`);
    assert.notDeepEqual(fir[key], purple[key], `Workspace retained default ${key}`);
  }
  assert.ok(fir.brandAsset, "Missing brand asset");
  assert.equal(fir.brandAsset, purple.brandAsset);
  const firImage = await capture(main, "workspace-dark-fir");
  const guideImage = await capture(guide, "guide-dark-fir");
  await main.webContents.reload();
  await waitFor(() => js(main, `document.body?.dataset.ready === 'true'`), "Main reload");
  await checkWindow(main, "dark", "fir");
  await checkWindow(guide, "dark", "fir");
  if (process.env.PARITONE_THEME_NATIVE_READBACK === "1") {
    await workspace(main);
    await brandBackground(main);
    writeFileSync(join(output, "native-handles.json"), JSON.stringify([main, guide].map(window => ({
      name: window.webContents.getURL().endsWith('/guide.html') ? 'guide' : 'workbench',
      handle: window.getNativeWindowHandle().readUInt32LE(), caption: window.getAccentColor(),
    }))));
    await sleep(12000);
  }
  writeFileSync(join(output, "results.json"), JSON.stringify({ nativeAccent, rows, purple, fir, purpleImage, firImage, guideImage }, null, 2));
  console.log(`Passed ${rows.length} theme/palette combinations: ${output}`);
  app.exit(0);
}).catch((error) => {
  writeFileSync(join(output, "failure.txt"), String(error.stack));
  console.error(error);
  app.exit(1);
});
