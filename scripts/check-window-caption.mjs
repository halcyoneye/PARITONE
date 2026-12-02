// Run with Electron after npm run build. No existing profile or foreground input is used.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { app, BrowserWindow, screen } from "electron";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const base = fileURLToPath(new URL("../.build/window-caption-check/", import.meta.url));
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, "run-"));
app.setPath("userData", join(output, "profile"));
app.on("browser-window-created", (_, window) => {
  window.setSkipTaskbar(true);
  window.setOpacity(0);
  window.show = () => window.showInactive();
  window.focus = () => {};
});
await import("../desktop/main.mjs");
// The test owns shutdown so the close-button check can finish its report.
app.removeAllListeners("window-all-closed");
app.on("window-all-closed", () => {});

const rows = [];
const run = promisify(execFile);
async function hitTestCaption(window, layout) {
  const hwnd = window.getNativeWindowHandle();
  const handle = hwnd.length === 8 ? hwnd.readBigUInt64LE() : hwnd.readUInt32LE();
  const rects = [layout.drag, ...layout.buttons.filter(button => !["最大化", "还原窗口"].includes(button.label))];
  const points = rects.map(rect => ({
    x: Math.round((rect.left + rect.right) / 2 * layout.dpr),
    y: Math.round((rect.top + rect.bottom) / 2 * layout.dpr),
  }));
  // Query Windows directly; a computed CSS drag region can still be covered.
  const script = `Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class CaptionHitTest {
  [StructLayout(LayoutKind.Sequential)] struct Point { public int X, Y; }
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
  [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr h, ref Point p);
  [DllImport("user32.dll")]
  static extern IntPtr SendMessageTimeout(IntPtr h, uint m, IntPtr w, IntPtr l, uint f, uint t, out IntPtr result);
  public static long At(long h, int x, int y) {
    var previous = SetThreadDpiAwarenessContext(new IntPtr(-4)); // Per-monitor DPI aware v2.
    if (previous == IntPtr.Zero) throw new Exception("Could not get physical coordinates");
    try {
      var hwnd = new IntPtr(h);
      var point = new Point { X = x, Y = y };
      if (!ClientToScreen(hwnd, ref point)) throw new Exception("Could not locate the Electron client area");
      var packed = new IntPtr((point.X & 65535) | (point.Y << 16));
      IntPtr result;
      if (SendMessageTimeout(hwnd, 0x84, IntPtr.Zero, packed, 2, 1000, out result) == IntPtr.Zero)
        throw new Exception("Caption hit test timed out");
      return result.ToInt64();
    } finally {
      SetThreadDpiAwarenessContext(previous);
    }
  }
}
'@
$ErrorActionPreference = 'Stop'
${points.map(({ x, y }) => `[CaptionHitTest]::At(${handle}, ${x}, ${y})`).join("\n")}`;
  const command = Buffer.from(script, "utf16le").toString("base64");
  const { stdout } = await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", command], { windowsHide: true });
  const [drag, ...buttons] = stdout.trim().split(/\s+/).map(Number);
  return { drag, buttons };
}

const waitFor = async (read, label) => {
  for (let i = 0; i < 180; i++) {
    const value = await read();
    if (value) return value;
    await sleep(35);
  }
  throw new Error(`Timed out: ${label}`);
};
app.whenReady().then(async () => {
  const find = page => BrowserWindow.getAllWindows().find(win => win.webContents.getURL() === `app://paritone/${page}.html`);
  const main = await waitFor(() => find("index"), "main window");
  const js = code => main.webContents.executeJavaScript(code);
  await waitFor(() => js('document.body?.dataset.ready === "true"'), "app ready");
  const click = selector => js(`document.querySelector(${JSON.stringify(selector)}).click(); true`);
  const maximize = '[data-caption-command="toggle-maximize"]';
  const aria = () => js(`document.querySelector(${JSON.stringify(maximize)}).ariaLabel`);
  const state = () => js("window.paritoneDesktopHost.caption.getState()");
  assert.equal((await state()).nativeSnap, true, "native caption addon must attach");

  async function measure(name, width, height, zoom, capture = false) {
    const layout = await js(`(() => {
      const header = document.querySelector('.desktop-caption');
      const bounds = el => { const r = el.getBoundingClientRect(); return { left:r.left, top:r.top, right:r.right,bottom:r.bottom,width:r.width,height:r.height }; };
      const shown = el => el.getClientRects().length && getComputedStyle(el).visibility === 'visible';
      const current = header.querySelector('nav [aria-current="page"]');
      const marker = header.querySelector('nav[data-liquid-selection-ready] .liquid-selection');
      const underline = current && getComputedStyle(marker || current, '::after');
      const markerVisible = marker ? getComputedStyle(marker).visibility === 'visible' : underline?.display !== 'none';
      return {css:[innerWidth,innerHeight], dpr:devicePixelRatio, header:bounds(header), drag:bounds(header.querySelector('.caption-drag')),
        nav:shown(header.querySelector('nav')), shortcut:shown(header.querySelector('kbd')),
        mode:document.body.dataset.mode, blur:getComputedStyle(header,'::after').backdropFilter,
        buttons:[...header.querySelectorAll('button')].filter(shown).map(el=>({ ...bounds(el), label:el.ariaLabel || el.textContent.trim(),
          region:getComputedStyle(el).webkitAppRegion, icon:el.dataset.captionCommand ? bounds(el.querySelector('svg')) : null })),
        current:current?.textContent.trim(), underline:underline && [markerVisible, underline.height, underline.transform],
      };
    })()`);
    const actual = main.getContentSize();
    const display = screen.getDisplayMatching(main.getBounds());
    const row = { name, requested: [width, height], actual, zoom, scale: display.scaleFactor, ...layout };
    rows.push(row);
    // A non-integer Windows scale can round the minimum logical height up by one.
    assert.equal(actual[0], width, `window width: ${name}`);
    assert.ok(actual[1] === height || (display.scaleFactor % 1 !== 0 && actual[1] === height + 1), `window height: ${name}`);
    assert.ok(Math.abs(layout.css[0] - width / zoom) <= 1, name);
    assert.ok(Math.abs(layout.css[1] - actual[1] / zoom) <= 1, `CSS height: ${name}`);
    assert.ok(Math.abs(layout.dpr - display.scaleFactor * zoom) < 0.03, name);
    assert.ok(Math.abs(layout.header.top) <= 1 && Math.abs(layout.header.height - 60) < 0.05, name);
    assert.ok(layout.drag.width >= 43.95, `drag region: ${name}`);
    assert.equal(Boolean(layout.nav), layout.css[0] >= 960, `navigation breakpoint: ${name}`);
    assert.equal(Boolean(layout.shortcut), layout.css[0] >= 1200, `shortcut breakpoint: ${name}`);
    assert.equal(layout.current, { newMatch: '工作区', projectLibrary: '我的项目', referenceArchive: '参考档案', batchTasks: '批处理' }[layout.mode]);
    if (layout.current && layout.nav) assert.deepEqual(layout.underline, [true, '2px', 'none'], `section indicator: ${name}`);
    assert.equal(layout.blur, layout.mode === "archiveHome" ? "blur(12px)" : "blur(8px)");
    const sorted = [...layout.buttons].sort((a, b) => a.left - b.left);
    for (const [i, button] of sorted.entries()) {
      assert.ok(button.left >= 0 && button.right <= layout.header.right && button.bottom <= 60, `clipped ${button.label} at ${name}`);
      assert.ok(button.region === "no-drag", `interactive drag region: ${button.label}`);
      if (i) assert.ok(button.left >= sorted[i - 1].right - 0.1, `overlap: ${button.label} at ${name}`);
      if (button.icon) {
        assert.ok(Math.abs(button.left + button.right - button.icon.left - button.icon.right) < 0.2, `centered icon: ${button.label}`);
        assert.ok(Math.abs(button.top + button.bottom - button.icon.top - button.icon.bottom) < 0.2, `centered icon: ${button.label}`);
      }
    }
    assert.equal(sorted.filter(button => ["最小化", "最大化", "还原窗口", "关闭窗口"].includes(button.label)).length, 3);
    if (["1600-archiveHome", "960-newMatch", "960-zoom200-home", "960-actual-high-dpi-home"].includes(name)) {
      row.nativeHitTest = await hitTestCaption(main, layout);
      assert.equal(row.nativeHitTest.drag, 2, `Windows must see the empty space as HTCAPTION: ${name}`);
      assert.deepEqual(row.nativeHitTest.buttons, sorted.filter(button => !["最大化", "还原窗口"].includes(button.label)).map(() => 1),
        `ordinary caption buttons must remain HTCLIENT: ${name}`);
    }
    if (capture) {
      const bitmap = await main.capturePage();
      row.capturePixels = bitmap.getSize();
      writeFileSync(join(output, `${name}.png`), bitmap.toPNG());
    }
  }

  async function checkStickyHeader() {
    const result = await js(`(async () => {
      const header = document.querySelector('.desktop-caption');
      const before = header.getBoundingClientRect().top;
      const scroller = document.scrollingElement;
      const initial = scroller.scrollTop;
      scroller.scrollTop = initial + 160;
      await new Promise(resolve => requestAnimationFrame(resolve));
      const result = { distance: scroller.scrollTop - initial, before, after: header.getBoundingClientRect().top };
      scroller.scrollTop = initial;
      return result;
    })()`);
    assert.ok(result.distance > 0 && Math.abs(result.after - result.before) < 1, JSON.stringify(result));
    return result;
  }

  const routes = [
    ["archiveHome", '.desktop-caption .brand', "#home:not([hidden])"],
    ["newMatch", '.caption-new', '.workspace.page'],
    ["projectLibrary", '#menu-dialog [data-go="projectLibrary"]', '.collection.page'],
    ["referenceArchive", '#menu-dialog [data-go="referenceArchive"]', '.collection.page'],
    ["batchTasks", '#menu-dialog [data-go="batchTasks"]', '.batch-page'],
    ["settings", '#menu-dialog [data-go="settings"]', '.settings.page'],
  ];
  const route = async ([mode, button, marker]) => {
    if (button.startsWith("#menu-dialog")) await click("#open-menu");
    await click(button);
    await waitFor(() => js(`document.body.dataset.mode === ${JSON.stringify(mode)} && !!document.querySelector(${JSON.stringify(marker)})`), mode);
  };
  const setZoom = async value => {
    await route(routes.at(-1));
    await js(`(() => { const select = document.querySelector('#interface-zoom'); select.value = '${value}'; select.dispatchEvent(new Event('change', {bubbles:true})); })()`);
    await waitFor(() => js(`document.documentElement.dataset.interfaceZoom === '${value}'`), `saved zoom ${value}%`);
  };
  await setZoom(100);
  await route(routes[0]);
  for (const [width, height] of [[1600, 900], [1280, 720], [1200, 720], [1050, 640], [960, 540]]) {
    main.setContentSize(width, height);
    try {
      await waitFor(() => js(`innerWidth === ${width} && (innerHeight === ${height} ||
        (devicePixelRatio % 1 !== 0 && Math.abs(innerHeight - ${height}) === 1))`), `${width}x${height}`);
    } catch (error) {
      const css = await js('[innerWidth, innerHeight, devicePixelRatio]');
      throw new Error(`${width}x${height} not reached; content ${main.getContentSize()}, CSS and DPR ${css}`, { cause: error });
    }
    for (const entry of routes) {
      await route(entry);
      const capture = [1600, 1280, 960].includes(width) && ["archiveHome", "newMatch"].includes(entry[0]);
      if (capture) await sleep(450);
      await measure(`${width}-${entry[0]}`, width, height, 1, capture);
    }
  }
  const sticky = await checkStickyHeader();
  await setZoom(200);
  await waitFor(() => js("innerWidth === 480"), "200% compact layout");
  await route(routes[0]);
  await measure("960-zoom200-home", 960, 540, 2, true);
  await click("#open-menu");
  assert.equal(await js("!!document.querySelector('#menu-dialog:modal [data-go=batchTasks]')"), true);
  await js(`document.querySelector(${JSON.stringify(maximize)}).focus()`);
  assert.equal(await js("!!document.activeElement.closest('#menu-dialog')"), true, "modal blocks caption focus");
  await click('#menu-dialog [data-close]');
  await click("#open-search");
  await waitFor(() => js("!!document.querySelector('#search-dialog:modal')"), "search opens");
  await click('#search-dialog [data-close]');
  await setZoom(100);
  await waitFor(() => js("innerWidth === 960"), "restore 100% zoom");
  await js(`(() => { const theme = document.querySelector('#theme'); theme.value = 'dark'; theme.dispatchEvent(new Event('change', {bubbles:true})); document.querySelector('#reduced').click(); })()`);
  await route(routes[0]);
  assert.equal(await js("document.documentElement.dataset.theme"), "dark");
  assert.equal(await js("getComputedStyle(document.querySelector('.desktop-caption')).getPropertyValue('--caption-transition').trim()"), "0ms");
  await measure("960-dark-reduced-home", 960, 540, 1, true);

  const primary = screen.getPrimaryDisplay();
  const highDpi = screen.getAllDisplays().find(display => display.scaleFactor > primary.scaleFactor);
  if (highDpi && highDpi.workArea.width >= 980 && highDpi.workArea.height >= 560) {
    async function moveTo(display) {
      main.setPosition(display.workArea.x + 10, display.workArea.y + 10);
      await waitFor(() => js(`Math.abs(devicePixelRatio - ${display.scaleFactor}) < .03`), "actual display DPI");
      main.setContentSize(960, 540);
      await waitFor(async () => {
        const [width, height] = main.getContentSize();
        return width === 960 && (height === 540 || height === 541) && await js(`innerWidth === ${width} && Math.abs(innerHeight - ${height}) <= 1`);
      }, "logical viewport after DPI transition");
    }
    await moveTo(highDpi);
    await measure("960-actual-high-dpi-home", 960, 540, 1, true);
    await moveTo(primary);
  }

  await click(maximize);
  await waitFor(() => main.isMaximized(), "maximize IPC");
  await waitFor(async () => await aria() === "还原窗口", "updated maximize label");
  await click(maximize);
  await waitFor(() => !main.isMaximized(), "restore IPC");
  main.setFullScreen(true);
  await waitFor(async () => await aria() === "退出全屏", "full-screen label");
  await click(maximize);
  await waitFor(() => !main.isFullScreen(), "exit full-screen IPC");
  await click('[data-caption-command="minimize"]');
  await waitFor(() => main.isMinimized(), "minimize IPC");
  main.restore();
  await js("window.paritoneDesktopHost.guide.open()");
  const guide = await waitFor(() => find("guide"), "independent guide");
  assert.equal(await guide.webContents.executeJavaScript("!!window.paritoneDesktopHost?.caption"), false);
  assert.ok(guide.getBounds().height > guide.getContentBounds().height, "independent guide still has a native frame");
  guide.close();
  await click('[data-caption-command="close"]').catch(error => {
    if (!main.isDestroyed()) throw error;
  });
  await waitFor(() => main.isDestroyed(), "close IPC");
  writeFileSync(join(output, "passed.json"), JSON.stringify({ rows, sticky, ipc: true, guide: true }, null, 2));
  console.log(`Window caption checks passed: ${output}`);
  app.exit(0);
}).catch(error => {
  writeFileSync(join(output, "failure.json"), JSON.stringify({ error: error.stack, rows }, null, 2));
  console.error(error);
  app.exit(1);
});
