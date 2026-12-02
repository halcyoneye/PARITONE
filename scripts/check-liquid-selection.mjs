// Electron smoke test. Pass an alternate built app root to avoid using a running app's dist.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import { app, BrowserWindow, screen } from "electron";

const root = process.env.PARITONE_CHECK_ROOT
  ? resolve(process.env.PARITONE_CHECK_ROOT)
  : fileURLToPath(new URL("../", import.meta.url));
const base = join(root, ".build", "liquid-selection-check");
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, "run-"));
app.setPath("userData", join(output, "profile"));
const rendererErrors = [];
const outsideDisplays = (bounds) =>
  screen
    .getAllDisplays()
    .every(
      ({ bounds: d }) =>
        bounds.x + bounds.width <= d.x ||
        bounds.x >= d.x + d.width ||
        bounds.y + bounds.height <= d.y ||
        bounds.y >= d.y + d.height,
    );
app.on("browser-window-created", (_, win) => {
  win.setSkipTaskbar(true);
  win.setPosition(-20000, -20000);
  win.show = () => {
    if (outsideDisplays(win.getBounds())) win.showInactive();
  };
  win.focus = () => {};
  win.webContents.on("console-message", ({ level, message }) => {
    if (level === "error") rendererErrors.push(message);
  });
});
await import(pathToFileURL(join(root, "desktop", "main.mjs")));

async function waitFor(read, name) {
  for (let i = 0; i < 160; i++) {
    const value = await read();
    if (value) return value;
    await sleep(35);
  }
  throw new Error(`Timed out: ${name}`);
}

app
  .whenReady()
  .then(async () => {
    const win = await waitFor(
      () =>
        BrowserWindow.getAllWindows().find(
          (w) => w.webContents.getURL() === "app://paritone/index.html",
        ),
      "window",
    );
    const js = (code) => win.webContents.executeJavaScript(code);
    await waitFor(
      () => js('document.body?.dataset.ready === "true"'),
      "renderer",
    );
    assert.ok(
      outsideDisplays(win.getBounds()) && !win.isFocused(),
      "test must not surface the app",
    );
    const click = (selector) =>
      js(`document.querySelector(${JSON.stringify(selector)}).click(); true`);
    const track = (mode) => `[data-liquid-selection="${mode}"]`;
    const ready = (mode) =>
      track(mode) + '[data-liquid-selection-ready="true"]';
    const waitForTrack = (mode) =>
      waitFor(
        () => js(`!!document.querySelector(${JSON.stringify(ready(mode))})`),
        mode,
      );
    const capture = async (name) => {
      await waitFor(
        () => js('!document.querySelector("#startup-intro")'),
        "startup overlay dismissed",
      );
      const image = await win.webContents.capturePage(undefined, {
        stayHidden: true,
      });
      assert.ok(!image.isEmpty(), name);
      writeFileSync(join(output, name + ".png"), image.toPNG());
    };

    assert.equal(
      await js(`!!document.querySelector(${JSON.stringify(ready("nav"))})`),
      false,
      "home has no current section",
    );
    await click('.app-header .links [data-go="projectLibrary"]');
    await waitForTrack("nav");
    await waitFor(
      () => js('!!document.querySelector(".collection.page")'),
      "project library",
    );

    // Run against either build with the same interaction workload and no screenshots.
    if (process.env.PARITONE_CHECK_BENCHMARK === "1") {
      const cdp = win.webContents.debugger;
      cdp.attach("1.3");
      await cdp.sendCommand("Performance.enable");
      const counters = async () =>
        Object.fromEntries(
          (await cdp.sendCommand("Performance.getMetrics")).metrics.map(
            ({ name, value }) => [name, value],
          ),
        );
      const runs = {};
      for (const [mode, a, b] of [
        ["nav", 2, 3],
        ["compare", 0, 2],
        ["recipe", 0, 2],
      ]) {
        if (mode === "compare")
          await click('.app-header .links [data-action="continue"]');
        await waitForTrack(mode);
        await waitFor(
          () => js('!document.querySelector("#startup-intro")'),
          "startup overlay dismissed",
        );
        const exercise = (count) =>
          js(`(async () => {
          const rail = document.querySelector(${JSON.stringify(track(mode))});
          const buttons = rail.querySelectorAll(':scope > button');
          const gaps = [];
          let active = true, last;
          const sample = (now) => {
            if (!active) return;
            if (last !== undefined) gaps.push(now - last);
            last = now;
            requestAnimationFrame(sample);
          };
          requestAnimationFrame(sample);
          for (let i = 0; i < ${count}; i++) {
            buttons[i % 2 ? ${a} : ${b}].click();
            await new Promise(resolve => setTimeout(resolve, 115));
          }
          await new Promise(resolve => setTimeout(resolve, 300));
          active = false;
          gaps.sort((a,b) => a-b);
          return { frames: gaps.length, p95Ms: gaps[Math.floor(gaps.length * .95)], maxMs: gaps.at(-1), over25Ms: gaps.filter(gap => gap > 25).length };
        })()`);
        await exercise(6);
        runs[mode] = [];
        for (let i = 0; i < 3; i++) {
          const start = await counters();
          const frames = await exercise(18);
          const end = await counters();
          const work = Object.fromEntries(
            [
              "TaskDuration",
              "ScriptDuration",
              "LayoutDuration",
              "RecalcStyleDuration",
              "LayoutCount",
              "RecalcStyleCount",
            ].map((key) => [key, end[key] - start[key]]),
          );
          runs[mode].push({ ...frames, ...work });
        }
      }
      const environment = await js(
        `({ width: innerWidth, height: innerHeight, dpr: devicePixelRatio, visibility: document.visibilityState })`,
      );
      writeFileSync(
        join(output, "timings.json"),
        JSON.stringify({ root, environment, runs }, null, 2),
      );
      console.log(`Recorded liquid selection timings; ${output}`);
      app.exit(0);
      return;
    }

    const animate = (mode, attribute, value, destination, redirect) =>
      js(`(async () => {
    const rail = document.querySelector(${JSON.stringify(track(mode))});
    const glass = rail.querySelector('.liquid-selection');
    const buttons = [...rail.querySelectorAll(':scope > button')];
    const chosen = (b) => b.getAttribute(${JSON.stringify(attribute)}) === ${JSON.stringify(value)};
    const center = (e) => { const b = e.getBoundingClientRect(); return b.left + b.width / 2; };
    const inside = () => {
      const g = glass.getBoundingClientRect(), r = rail.getBoundingClientRect();
      return g.left >= r.left - .5 && g.right <= r.right + .5;
    };
    const start = center(glass), end = center(buttons[${destination}]);
    const positions = buttons.map(center);
    buttons[${destination}].click();
    const immediate = chosen(buttons[${destination}]);
    await Promise.resolve();
    const animation = glass.getAnimations()[0];
    const frames = animation?.effect.getKeyframes() ?? [];
    const transformOnly = frames.length > 1 && frames.every(({ offset, computedOffset, easing, composite, ...styles }) => Object.keys(styles).length === 1 && typeof styles.transform === 'string');
    const motion = [];
    let staysInside = true;
    let noLiveDuringFlight = true;
    const noBackdrop = () => [glass, ...glass.querySelectorAll('*')].every(e =>
      [null, '::before', '::after'].every(pseudo => getComputedStyle(e, pseudo).backdropFilter === 'none'));
    // Inspect an actual in-flight pose even when a hidden window skips RAF samples.
    if (animation) {
      const time = animation.currentTime;
      animation.currentTime = animation.effect.getComputedTiming().duration / 3;
      motion.push(center(glass));
      staysInside &&= inside();
      noLiveDuringFlight &&= noBackdrop();
      animation.currentTime = time ?? 0;
    }
    const sampleUntil = async (ms, record) => {
      const until = performance.now() + ms;
      do {
        await new Promise(requestAnimationFrame);
        record?.(center(glass));
        staysInside &&= inside();
        if (glass.getAnimations().some(a => a.playState === 'running')) noLiveDuringFlight &&= noBackdrop();
      } while (performance.now() < until);
    };
    await sampleUntil(80, x => motion.push(x));
    const beforeRedirect = glass.getBoundingClientRect();
    if (${redirect} !== ${destination}) buttons[${redirect}].click();
    await Promise.resolve();
    const afterRedirect = glass.getBoundingClientRect();
    const continuous = Math.abs(beforeRedirect.left - afterRedirect.left) < 2 && Math.abs(beforeRedirect.width - afterRedirect.width) < 2;
    await sampleUntil(85);
    await new Promise(resolve => setTimeout(resolve, 330));
    const final = buttons[${redirect}];
    return { immediate, slides: motion.some(x => x > Math.min(start, end)+1 && x < Math.max(start, end)-1),
      lands: Math.abs(center(glass)-center(final)) < 1.5 && chosen(final),
      fixedLabels: buttons.every((b,i) => Math.abs(center(b)-positions[i]) < 1),
      glasses: rail.querySelectorAll('.liquid-selection').length,
      decorative: glass.getAttribute('aria-hidden') === 'true' && getComputedStyle(glass).pointerEvents === 'none',
      continuous, staysInside: staysInside && inside(), transformOnly,
      idle: glass.getAnimations({subtree: true}).length === 0,
      noLiveDuringFlight,
      restBackdrop: getComputedStyle(glass.querySelector('.box') || glass).backdropFilter,
      face: getComputedStyle(glass).backgroundColor,
      matchesSelectedGeometry: ['left','top','width','height'].every(key =>
        Math.abs(glass.getBoundingClientRect()[key] - final.getBoundingClientRect()[key]) < 1),
      indicatorHeight: parseFloat(getComputedStyle(glass, '::after').height),
      belowLabels: Number(getComputedStyle(glass).zIndex) < Number(getComputedStyle(final).zIndex),
      visibleButtonShells: buttons.filter(button => {
        const shell = button.querySelector(':scope > .yzrt-glass-shell');
        if (!shell) return false;
        const style = getComputedStyle(shell);
        return style.display !== 'none' && style.visibility === 'visible' && Number(style.opacity) > 0;
      }).length,
      sameButtonPaint: new Set(buttons.map(b => {
        const { backgroundColor, backgroundImage, boxShadow } = getComputedStyle(b);
        return JSON.stringify({backgroundColor, backgroundImage, boxShadow});
      })).size === 1 };
  })()`);
    function checkMotion(mode, result) {
      assert.ok(
        result.immediate &&
          result.slides &&
          result.lands &&
          result.fixedLabels &&
          result.decorative &&
          result.continuous &&
          result.staysInside &&
          result.transformOnly &&
          result.idle &&
          result.noLiveDuringFlight &&
          result.sameButtonPaint,
        JSON.stringify({ mode, result }),
      );
      assert.equal(result.glasses, 1, mode);
      assert.equal(result.visibleButtonShells, 0, `${mode}: idle items must not paint their own glass`);
      if (mode === "nav") {
        assert.equal(result.face, "rgba(0, 0, 0, 0)");
        assert.equal(result.indicatorHeight, 2);
        assert.equal(result.restBackdrop, "none");
      } else {
        assert.equal(result.face, "rgba(0, 0, 0, 0)", `${mode}: no separate selected background`);
        assert.equal(result.restBackdrop, "blur(1.25px)");
        assert.ok(result.belowLabels && result.matchesSelectedGeometry,
          `${mode}: full-height face must slide behind the labels`);
      }
    }
    checkMotion("nav", await animate("nav", "aria-current", "page", 3, 2));
    await click('.app-header .links [data-action="continue"]');
    await waitForTrack("compare");
    await waitForTrack("recipe");
    await capture("workspace-initial");
    checkMotion(
      "compare",
      await animate("compare", "aria-pressed", "true", 2, 0),
    );
    checkMotion(
      "recipe",
      await animate("recipe", "aria-selected", "true", 2, 1),
    );
    const reference = readFileSync(join(root, 'public', 'photography', 'cool-landscape.jpg')).toString('base64');
    await js(`(() => {
      const input = document.querySelector('#reference-file'), transfer = new DataTransfer();
      transfer.items.add(new File([Uint8Array.fromBase64('${reference}')], 'reference.jpg', {type:'image/jpeg'}));
      input.files = transfer.files;
      input.dispatchEvent(new Event('change', {bubbles:true}));
    })()`);
    await waitFor(() => js('!document.querySelector("[data-intent=natural]").disabled'), "intent enabled");
    await waitForTrack("intent");
    const intentIndex = await js('[...document.querySelectorAll(".intent-switch button")].findIndex(el => el.ariaPressed === "true")');
    assert.ok(intentIndex === 0 || intentIndex === 1);
    checkMotion("intent", await animate("intent", "aria-pressed", "true", 1 - intentIndex, intentIndex));

    for (const [mode, from, to, attr] of [
      ["compare", 0, 2, "aria-pressed"],
      ["recipe", 1, 0, "aria-selected"],
    ]) {
      const dragged = await js(`(async () => {
        const rail = document.querySelector(${JSON.stringify(track(mode))});
        const glass = rail.querySelector('.liquid-selection');
        const buttons = rail.querySelectorAll(':scope > button');
        const from = buttons[${from}], to = buttons[${to}];
        const center = el => { const r = el.getBoundingClientRect(); return r.left + r.width / 2; };
        const start = center(from), end = center(to);
        const send = (target, type, clientX) => target.dispatchEvent(new PointerEvent(type,
          { bubbles:true, pointerId:1, pointerType:'mouse', isPrimary:true, button:0, clientX }));
        send(from, 'pointerdown', start);
        send(window, 'pointermove', (start + end) / 2);
        const mid = center(glass);
        const follows = mid > Math.min(start, end) + 1 && mid < Math.max(start, end) - 1;
        send(window, 'pointermove', end);
        send(window, 'pointerup', end);
        await new Promise(resolve => setTimeout(resolve, 325));
        return { follows, selected: to.getAttribute('${attr}') === 'true', lands: Math.abs(center(glass) - end) < 1.5 };
      })()`);
      assert.deepEqual(dragged, { follows: true, selected: true, lands: true }, `${mode}: drag and settle`);
    }

    assert.deepEqual(
      await js(`(() => {
    const adjust = document.querySelector('#recipe-tab-adjust');
    adjust.focus();
    adjust.dispatchEvent(new KeyboardEvent('keydown', { key:'ArrowRight', bubbles:true, cancelable:true }));
    const output = document.querySelector('#recipe-tab-output');
    return [output.getAttribute('aria-selected'), output === document.activeElement, document.querySelector('#recipe-panel-output').hidden];
  })()`),
      ["true", true, false],
    );
    await sleep(270);
    await capture("workspace-output");

    win.setContentSize(1110, 680);
    await sleep(200);
    assert.ok(
      await js(`['compare','recipe'].every(mode=>{
    const group = document.querySelector('[data-liquid-selection="'+mode+'"]');
    const box = group.getBoundingClientRect(), glass = group.querySelector('.liquid-selection').getBoundingClientRect();
    return glass.left >= box.left-.5 && glass.right <= box.right+.5;
  })`),
      "glass must stay within the narrow track",
    );
    await capture("workspace-narrow");

    win.webContents.debugger.attach("1.3");
    await win.webContents.debugger.sendCommand("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value: "reduce" }],
    });
    assert.ok(
      await js(`(async()=>{
    const rail=document.querySelector('[data-liquid-selection="compare"]'), button=rail.querySelector('[data-mode="result"]');
    button.click(); await Promise.resolve();
    const center=el=>{const b=el.getBoundingClientRect();return b.left+b.width/2;};
    return matchMedia('(prefers-reduced-motion: reduce)').matches && Math.abs(center(button)-center(rail.querySelector('.liquid-selection')))<1.5;
  })()`),
      "reduced motion must snap without a frame delay",
    );
    await win.webContents.debugger.sendCommand("Emulation.setEmulatedMedia", {
      features: [{ name: "forced-colors", value: "active" }],
    });
    assert.equal(
      await js(
        'getComputedStyle(document.querySelector("[data-liquid-selection=compare] .liquid-selection")).visibility',
      ),
      "hidden",
    );
    win.webContents.debugger.detach();
    await click('.app-header .links [data-go="projectLibrary"]');
    await waitFor(
      () => js('!document.querySelector("[data-liquid-selection=recipe]")'),
      "workspace disposed",
    );
    await click('.app-header .links [data-action="continue"]');
    await waitForTrack("recipe");
    assert.equal(
      await js('document.querySelectorAll(".liquid-selection").length'),
      4,
      "no duplicate layers after remount",
    );

    const openArchive = () =>
      click('.app-header .links [data-go="referenceArchive"]');
    const firstArchiveFrame = ".archive-card:first-child > .ptcm-render";
    await openArchive();
    await waitFor(
      () =>
        js(`!!document.querySelector(${JSON.stringify(firstArchiveFrame)})`),
      "visible archive material",
    );
    const deferred = await js(`(() => {
      const last = document.querySelector('.archive-card:last-child');
      return last.getBoundingClientRect().top >= innerHeight && !last.querySelector('.ptcm-render');
    })()`);
    assert.ok(
      deferred,
      "offscreen archive material should not render before scrolling",
    );
    await js(
      `window.testArchiveFrame = document.querySelector(${JSON.stringify(firstArchiveFrame)}); true`,
    );
    await click('.app-header .links [data-go="batchTasks"]');
    await waitFor(
      () => js(`!!document.querySelector('.batch-page')`),
      "batch page",
    );
    await openArchive();
    await waitFor(
      () => js(`!!document.querySelector('.archive-card')`),
      "archive remounted",
    );
    await waitFor(
      () =>
        js(`!!document.querySelector(${JSON.stringify(firstArchiveFrame)})`),
      "first archive material after revisiting",
    );
    assert.equal(
      await js(
        `document.querySelector(${JSON.stringify(firstArchiveFrame)}) === window.testArchiveFrame`,
      ),
      true,
      "revisiting the same archive card should reuse the static bitmap",
    );
    await js(
      `document.querySelector('.archive-card:last-child').scrollIntoView({behavior:'instant'}); true`,
    );
    await waitFor(
      () =>
        js(
          `!!document.querySelector('.archive-card:last-child > .ptcm-render')`,
        ),
      "archive material after scrolling",
    );
    console.log(`PASS liquid selection (Electron); ${output}`);
    app.exit(0);
  })
  .catch((error) => {
    console.error(error);
    if (rendererErrors.length) console.error(rendererErrors);
    app.exit(1);
  });
