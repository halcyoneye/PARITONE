// Run with local Electron after building. The disposable window never takes focus.
import { app, BrowserWindow, screen } from "electron";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";

const root = fileURLToPath(new URL("../", import.meta.url));
const baseline = process.argv.includes("--baseline");
const compareTo = process.argv
  .find((arg) => arg.startsWith("--compare-to="))
  ?.slice(13);
const evidence = join(root, ".build", "workspace-tools-check");
mkdirSync(evidence, { recursive: true });
const output = mkdtempSync(join(evidence, baseline ? "before-" : "after-"));
mkdirSync(join(output, "profile"));
app.setPath("userData", join(output, "profile"));
app.on("browser-window-created", (_, win) => {
  win.setSkipTaskbar(true);
  win.setOpacity(0);
  win.setIgnoreMouseEvents(true);
  win.show = () => win.showInactive();
  win.focus = () => {};
});
await import("../desktop/main.mjs");

const until = async (fn, message, timeout = 20000) => {
  for (const deadline = Date.now() + timeout; Date.now() < deadline;) {
    const value = await fn();
    if (value) return value;
    await sleep(75);
  }
  throw new Error(message);
};
const photos = join(root, "public", "photography");
const rawFixture = process.argv
  .find((arg) => arg.startsWith("--raw-fixture="))
  ?.slice(14);
const report = { baseline, checks: [], captures: {} };
const slot = (name, action) =>
  `[data-recipe-slot="${name}"] [data-slot-action="${action}"]`;
const variantButton = "#open-recipe-slots";
const panel = "#recipe-slots:popover-open";
const detail = '[data-tool="detail"]';
const reset = '[data-tool="defaults"]';

async function checkEmpty({ js, query, focus, focused, key, wait, check }) {
  assert(await js(`${query(detail)}.disabled`));
  assert(await js(`${query(reset)}.disabled`));
  await focus(variantButton);
  assert(await focused(variantButton), "A/B trigger could not receive focus");
  await key("Enter", "Enter", 13);
  await wait(
    `document.activeElement === ${query(slot("A", "save"))}`,
    "Keyboard did not open slots",
    3000,
  ).catch(async (error) => {
    throw new Error(
      `${error.message}: ${await js(`JSON.stringify({active: document.activeElement.outerHTML.slice(0, 350), open: !!${query(panel)}, focused: document.hasFocus()})`)}`,
    );
  });
  assert(await js(`${query(slot("A", "apply"))}.disabled`));
  await key("Tab", "Tab", 9);
  assert(await focused(slot("B", "save")));
  await key(" ", "Space", 32);
  assert(await focused(variantButton));
  await key("Enter", "Enter", 13);
  await wait(
    `!!${query(panel)} && ${query(panel)}.contains(document.activeElement)`,
    "Could not reopen and focus slots",
  );
  assert(await js(`!${query(slot("B", "apply"))}.disabled`));
  await key("Escape", "Escape", 27);
  await wait(
    `!${query(panel)} && document.activeElement === ${query(variantButton)}`,
    "Escape did not dismiss and restore focus",
  );
  check(
    "Empty workspace: keyboard open, Tab, Space save, Escape, disabled detail and reset",
  );
}

async function exercise({
  js,
  query,
  click,
  pointerClick,
  wait,
  ready,
  focus,
  focused,
  key,
  check,
  capture,
  importPhoto,
}) {
  const selector = (s) => query(s);
  const escape = () => key("Escape", "Escape", 27);
  const state = () => js(`window.paritoneDiagnostics.stats().session`);
  const set = (s, value, event = "change") =>
    js(
      `(() => { const el = ${selector(s)}; el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event(${JSON.stringify(event)}, { bubbles: true })); })()`,
    );
  const strength = () =>
    js(`Number(${selector("#out-styleStrength")}.textContent)`);
  const url = () => js(`${selector("#result-image")}.src`);
  const fresh = async (previous) => {
    await ready();
    assert.notEqual(await url(), previous);
  };
  const configure = async (value) => {
    const previous = await url();
    await set("#styleStrength", String(value));
    await fresh(previous);
  };
  const openSlots = async () => {
    await click(variantButton);
    await wait(
      `!!${selector(panel)} && ${selector(panel)}.contains(document.activeElement)`,
      "Slots did not open or receive focus",
    );
  };
  const doSlot = async (name, action) => {
    await openSlots();
    await click(slot(name, action));
  };
  const apply = async (name, value) => {
    const previous = await url();
    await doSlot(name, "apply");
    assert.equal(await strength(), value);
    assert(
      await js(`${selector(detail)}.disabled`),
      "Old result was still selectable",
    );
    await fresh(previous);
  };

  await openSlots();
  for (const name of ["A", "B"])
    assert(await js(`${selector(slot(name, "apply"))}.disabled`));
  const tiny = await capture("minimum-slots", [960, 540], false);
  const box = tiny.boxes[panel];
  assert(
    box &&
      box.x >= 0 &&
      box.y >= 0 &&
      box.x + box.width <= 960 &&
      box.y + box.height <= 540,
    "A/B panel outside minimum viewport",
  );
  await escape();
  await openSlots();
  await pointerClick("#project-name");
  await wait(
    `!${selector(panel)} && document.activeElement === ${selector("#project-name")}`,
    "Outside click did not dismiss without stealing focus",
  );
  const matchBeforeSave = await url();
  await configure(30);
  const matchAtA = await url();
  await doSlot("A", "save");
  assert.equal(await url(), matchAtA, "Saving triggered recomputation");
  assert.notEqual(matchAtA, matchBeforeSave);
  await configure(80);
  await doSlot("B", "save");
  await apply("A", 30);
  await apply("B", 80);
  check(
    "Import clears empty-workspace slot, A/B applies distinct parameters and produces fresh results",
  );

  await doSlot("A", "save");
  assert(await focused('[data-slot-action="cancel"]'));
  await key("z", "KeyZ", 90, 2);
  assert.equal(
    await strength(),
    80,
    "Undo changed recipe underneath confirmation",
  );
  await click('[data-slot-action="cancel"]');
  assert(await focused(slot("A", "save")));
  await escape();
  await apply("A", 30);
  await configure(60);
  await doSlot("A", "save");
  await capture("confirm-overwrite", [1440, 900], false);
  await click('[data-slot-action="confirm"]');
  assert(await focused(variantButton));
  await apply("B", 80);
  await apply("A", 60);
  await key("z", "KeyZ", 90, 2);
  assert.equal(await strength(), 80);
  await ready();
  await click('[data-tool="redo"]');
  assert.equal(await strength(), 60);
  await ready();
  const sourceBeforeReset = await js(`${selector("#source-image")}.src`);
  const referenceBeforeReset = await js(`${selector("#reference-image")}.src`);
  await click(reset);
  assert(await focused(variantButton));
  assert.equal(await strength(), 100);
  assert.equal(await js(`${selector("#source-image")}.src`), sourceBeforeReset);
  assert.equal(
    await js(`${selector("#reference-image")}.src`),
    referenceBeforeReset,
  );
  await ready();
  await click('[data-tool="undo"]');
  assert.equal(await strength(), 60);
  await ready();
  await key("Z", "KeyZ", 90, 10);
  assert.equal(await strength(), 100);
  await ready();
  await openSlots();
  assert(
    await js(
      `!${selector(slot("A", "apply"))}.disabled && !${selector(slot("B", "apply"))}.disabled`,
    ),
  );
  await capture("normal-slots", [1440, 900], false);
  await escape();
  check(
    "Overwrite cancel/confirm, scoped history, reset preserves photographs and A/B, keyboard and button undo/redo",
  );

  await click("#focus-photo");
  assert(
    await js(
      `document.querySelector('#page').classList.contains('photo-focus')`,
    ),
  );
  await click('.preview-tools [data-mode="split"]');
  await click(detail);
  await wait(
    `!!document.querySelector('.detail-photo-dialog[open]')`,
    "Detail did not open",
  );
  const detailZoom = '.detail-photo-dialog select[aria-label="细节缩放"]';
  assert.equal(await js(`${selector(detailZoom)}.value`), "1");
  await set(detailZoom, "2");
  await set('.detail-photo-dialog select[aria-label="细节预览模式"]', "result");
  await wait(
    `!!document.querySelector('.detail-result')?.naturalWidth`,
    "No full-resolution image",
  );
  await focus(".detail-photo-viewport");
  await key("ArrowRight", "ArrowRight", 39);
  await escape();
  await wait(
    `document.activeElement === ${selector(detail)}`,
    "Detail did not restore focus",
  );
  const beforeViewing = await url();
  await click("#viewing-options");
  await set("#photo-background", "brand");
  await click("#photo-labels");
  assert(
    await js(
      `document.querySelector('#page').dataset.photoBackground === 'brand' && document.querySelector('#page').classList.contains('photo-labels-hidden')`,
    ),
  );
  assert.equal(await url(), beforeViewing);
  await escape();
  await wait(
    `document.activeElement === ${selector("#viewing-options")}`,
    "View options did not restore focus",
  );
  await capture("focus-view", [1440, 900]);
  await click("#focus-photo");
  check(
    "Focus view retains preview modes, native detail tiles, zoom, keyboard pan and view settings",
  );

  await click("#save-project");
  await wait(
    `(() => { const s = window.paritoneDiagnostics.stats().session; return !!s.id && !s.dirty; })()`,
    "Project did not save",
  );
  const id = (await state()).id;
  const card = `.project-cover[data-open="${id}"]`;
  await click('.app-header [data-go="projectLibrary"]');
  await wait(`!!${selector(card)}`, "Saved project not listed");
  await click(card);
  await wait(
    `window.paritoneDiagnostics.stats().session.id === ${JSON.stringify(id)} && !!${selector(variantButton)}`,
    "Saved workspace did not reopen",
  );
  await ready();
  await apply("A", 60);
  await apply("B", 80);
  await doSlot("A", "save");
  await importPhoto("source", join(photos, "natural-portrait.jpg"));
  assert(
    await js(`!${selector(panel)}`),
    "Changing photos left overwrite open",
  );
  await openSlots();
  assert(
    await js(
      `${selector(slot("A", "apply"))}.disabled && ${selector(slot("B", "apply"))}.disabled`,
    ),
  );
  await escape();
  check(
    "Project save/reopen restores both slots; replacing the source closes confirmation and clears slots",
  );

  if (rawFixture) {
    await importPhoto("source", rawFixture);
    const rawTrigger = '[data-raw-slot="source"]';
    const exposure = '.raw-editor [data-number="exposure"]';
    await click(rawTrigger);
    await wait(`!!${selector(exposure)}`, "RAW editor did not open");
    const oldSource = await js(`${selector("#source-image")}.src`);
    await set(exposure, "0.5", "input");
    await wait(
      `${selector('.raw-editor .raw-status')}.textContent === '预览已更新，尚未应用'`,
      "RAW draft preview did not finish",
    );
    assert.equal(await js(`${selector("#source-image")}.src`), oldSource, "RAW draft changed the committed photo");
    await click('.raw-editor [data-apply]');
    await wait(
      `${selector("#source-image")}.src !== ${JSON.stringify(oldSource)} && !${selector(rawTrigger)}.disabled`,
      "RAW exposure did not apply",
    );
    await escape();
    await wait(
      `!document.querySelector('.raw-editor[open]')`,
      "RAW editor did not close",
    );
    await click("#generate");
    await ready();
    await doSlot("A", "save");
    await set("#styleStrength", "54");
    await sleep(700);
    await click(reset);
    assert.equal(await strength(), 100);
    await sleep(800);
    assert(
      await js(`${selector(detail)}.disabled`),
      "RAW reset recomputed a result without Generate",
    );
    await click(rawTrigger);
    await wait(`!!${selector(exposure)}`, "RAW editor did not reopen");
    assert.equal(await js(`${selector(exposure)}.value`), "0.5");
    await escape();
    await wait(
      `!document.querySelector('.raw-editor[open]')`,
      "RAW editor did not close",
    );
    await openSlots();
    assert(await js(`!${selector(slot("A", "apply"))}.disabled`));
    await escape();
    await click("#generate");
    await ready();
    check(
      "RAW: reset preserves non-default exposure and saved slot; result requires explicit Generate",
    );
  }

  await js(`window.paritoneDesktopHost.setInterfaceZoom('auto')`);
  const auto = await capture("minimum-auto-zoom", [960, 540]);
  assert.deepEqual(auto.actual, [960, 540]);
  assert(
    auto.zoom < 1 && auto.horizontalOverflow <= 1,
    "Minimum native window did not fit with automatic zoom",
  );
  check("Minimum native window with automatic interface zoom");
}

app.whenReady().then(async () => {
  try {
    const win = await until(
      () =>
        BrowserWindow.getAllWindows().find((w) =>
          w.webContents.getURL().endsWith("/index.html"),
        ),
      "No Electron main window",
    );
    const contents = win.webContents;
    const js = (code) => contents.executeJavaScript(code);
    const wait = (code, message, timeout) =>
      until(() => js(code), message, timeout);
    const query = (selector) =>
      `document.querySelector(${JSON.stringify(selector)})`;
    const click = (selector) =>
      js(
        `(() => { const el = ${query(selector)}; if (!el || el.disabled || !el.getClientRects().length) throw Error(${JSON.stringify(selector)}); el.focus(); el.click(); return true; })()`,
      );
    const ready = () =>
      wait(
        `(() => { const s = window.paritoneDiagnostics.stats().session; return s.result && !s.busy && !s.error && !document.querySelector('[data-tool="detail"]').disabled && document.querySelector('#result-image').naturalWidth > 0; })()`,
        "No usable match result",
      );
    const focus = (selector) => js(`${query(selector)}.focus()`);
    const focused = (selector) =>
      js(`document.activeElement === ${query(selector)}`);
    contents.debugger.attach("1.3");
    const cdp = (...args) => contents.debugger.sendCommand(...args);
    const key = async (key, code, windowsVirtualKeyCode, modifiers = 0) => {
      const options = { key, code, windowsVirtualKeyCode, modifiers };
      const text = key === "Enter" ? "\r" : key === " " ? " " : undefined;
      await cdp("Input.dispatchKeyEvent", {
        type: text ? "keyDown" : "rawKeyDown",
        text,
        ...options,
      });
      await cdp("Input.dispatchKeyEvent", { type: "keyUp", ...options });
    };
    const pointerClick = async (selector) => {
      const { x, y } = await js(
        `(() => { const b = ${query(selector)}.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; })()`,
      );
      for (const type of ["mousePressed", "mouseReleased"])
        await cdp("Input.dispatchMouseEvent", {
          type,
          x,
          y,
          button: "left",
          clickCount: 1,
        });
    };
    const check = (name) => {
      report.checks.push(name);
      console.log(`PASS ${name}`);
    };
    const capture = async (name, requested, resetScroll = true) => {
      if (requested) win.setContentSize(...requested);
      if (resetScroll)
        await js(
          `document.scrollingElement.scrollTop = 0; document.querySelector('#page').scrollTop = 0;`,
        );
      await sleep(300);
      const renderer = await js(`(() => {
      const selectors = ['.work-toolbar', '.workspace-history', '.study-status', '.preview-tools', '.recipe-heading', '#recipe-slots:popover-open', '#photo-stage'];
      const box = e => { const r = e.getBoundingClientRect(); return { x:r.x, y:r.y, width:r.width, height:r.height, excess:e.scrollWidth-e.clientWidth }; };
      const controls = Object.fromEntries([...document.querySelectorAll('.workspace-history button,.preview-tools button,.recipe-tools button')].filter(e => e.getClientRects().length).map(e => [e.id || e.dataset.tool || e.dataset.mode, box(e)]));
      return { css: [innerWidth, innerHeight], dpr: devicePixelRatio, horizontalOverflow: Math.max(document.documentElement.scrollWidth - document.documentElement.clientWidth, document.querySelector('#page').scrollWidth - document.querySelector('#page').clientWidth), oldBar: !!document.querySelector('.workspace > .photo-tools'), boxes: Object.fromEntries(selectors.map(s => [s, document.querySelector(s)?.getClientRects().length ? box(document.querySelector(s)) : null])), controls };
    })()`);
      assert(
        win.getOpacity() === 0 && !win.isFocused(),
        "Test window must stay transparent and unfocused",
      );
      const png = (
        await contents.capturePage(undefined, { stayHidden: true })
      ).toPNG();
      assert(png.length > 10000, "Screenshot looks blank");
      writeFileSync(join(output, `${name}.png`), png);
      const receipt = {
        requested,
        actual: win.getContentSize(),
        outer: win.getBounds(),
        screenScale: screen.getDisplayMatching(win.getBounds()).scaleFactor,
        zoom: contents.zoomFactor,
        pixels: [png.readUInt32BE(16), png.readUInt32BE(20)],
        ...renderer,
      };
      report.captures[name] = receipt;
      return receipt;
    };
    const importPhoto = async (name, path) => {
      const filename = basename(path);
      const bytes = readFileSync(path).toString("base64");
      const mime = /\.jpe?g$/i.test(filename)
        ? "image/jpeg"
        : "image/x-adobe-dng";
      await js(
        `(() => { const input = ${query(`#${name}-file`)}; const transfer = new DataTransfer(); transfer.items.add(new File([Uint8Array.fromBase64(${JSON.stringify(bytes)})], ${JSON.stringify(filename)}, { type: ${JSON.stringify(mime)} })); input.files = transfer.files; input.dispatchEvent(new Event('change', { bubbles: true })); })()`,
      );
      await wait(
        `${query(`#${name}-name`)}.title.includes(${JSON.stringify(filename)})`,
        `Failed to import ${name}`,
      ).catch(async (error) => {
        throw new Error(
          `${error.message}: ${await js(`JSON.stringify({session: window.paritoneDiagnostics.stats().session, error: document.querySelector('#work-error').textContent})`)}`,
        );
      });
    };
    await wait(`document.body.dataset.ready === 'true'`, "App not ready");
    await js(`window.paritoneDesktopHost.setInterfaceZoom(100)`);
    // The decorative startup animation deliberately waits for native visibility.
    await js(`document.querySelector('#startup-intro')?.remove()`);
    await click('.app-header [data-action="new"]');
    await wait(
      `!!document.querySelector('#photo-stage')`,
      "Workspace did not open",
    );
    if (!baseline)
      await checkEmpty({ js, query, click, focus, focused, key, wait, check });
    await importPhoto("source", join(photos, "warm-landscape.jpg"));
    await importPhoto("reference", join(photos, "cool-landscape.jpg"));
    await click("#generate");
    await ready();
    const sizes = [
      ["normal", [1440, 900]],
      ["below-breakpoint", [1099, 740]],
      ["above-breakpoint", [1101, 740]],
      ["minimum", [960, 540]],
    ];
    for (const [name, size] of sizes) {
      const shot = await capture(name, size);
      assert.equal(shot.oldBar, baseline);
      assert.deepEqual(shot.css, size);
      if (!baseline) {
        assert(shot.horizontalOverflow <= 1, `Horizontal overflow at ${name}`);
        for (const [control, box] of Object.entries(shot.controls)) {
          assert(
            box.x >= 0 && box.x + box.width <= size[0] + 1 && box.excess <= 1,
            `${name}: clipped ${control}`,
          );
          if (["undo", "redo"].includes(control))
            assert(box.width >= 36 && box.height >= 36, `${control} too small`);
        }
        if (compareTo && name === "normal") {
          const before = JSON.parse(readFileSync(compareTo, "utf8")).captures
            .normal;
          assert(
            shot.boxes["#photo-stage"].y <= before.boxes["#photo-stage"].y + 1,
            "Photo moved down at normal size",
          );
        }
      }
    }
    check("Four real Electron viewport captures");
    if (!baseline)
      await exercise({
        js,
        query,
        click,
        pointerClick,
        wait,
        ready,
        focus,
        focused,
        key,
        check,
        capture,
        importPhoto,
      });
  } catch (error) {
    report.failure = error.stack;
    console.error(error);
  } finally {
    writeFileSync(
      join(output, "results.json"),
      JSON.stringify(report, null, 2),
    );
    console.log(output);
    app.exit(report.failure ? 1 : 0);
  }
});
