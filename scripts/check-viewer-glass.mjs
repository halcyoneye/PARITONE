// Run after npm run build: node scripts/check-viewer-glass.mjs
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

if (process.versions.electron) {
  const { app } = await import("electron");
  assert(process.env.PARITONE_GLASS_TEST_PROFILE, "An isolated test profile is required");
  app.setPath("userData", process.env.PARITONE_GLASS_TEST_PROFILE);
  app.on("browser-window-created", (_, win) => {
    win.setSkipTaskbar(true);
    win.setOpacity(0);
    win.show = () => win.showInactive();
    win.focus = () => {};
  });
  await import("../desktop/main.mjs");
} else {
  await audit();
}

async function audit() {
  const [{ _electron }, { default: executablePath }, { default: sharp }] = await Promise.all([
    import("playwright"), import("electron"), import("sharp"),
  ]);
  const root = resolve(import.meta.dirname, "..");
  const base = join(root, ".build", "viewer-glass-check");
  await mkdir(base, { recursive: true });
  const out = await mkdtemp(join(base, "run-"));
  const profile = join(out, "profile");
  const report = { captures: [], checks: [], rendererErrors: [], ok: false };
  const swatch = { r: 45, g: 90, b: 130 };
  const swatchPath = join(out, "swatch.png");
  await sharp({ create: { width: 840, height: 600, channels: 3, background: swatch } }).png().toFile(swatchPath);
  const packaged = process.env.PARITONE_VERIFY_EXE;
  const app = await _electron.launch({
    cwd: out, executablePath: packaged || executablePath, args: [...(packaged ? [] : [fileURLToPath(import.meta.url)]), `--user-data-dir=${profile}`],
    env: { ...process.env, PARITONE_GLASS_TEST_PROFILE: profile }, timeout: 25000,
  });

  try {
    const page = await app.firstWindow();
    const win = await app.browserWindow(page);
    report.host = await app.evaluate(({app,screen})=>({exe:app.getPath('exe'),profile:app.getPath('userData'),appPath:app.getAppPath(),pid:process.pid,electron:process.versions.electron,gpu:app.getGPUFeatureStatus(),displays:screen.getAllDisplays().map(({id,scaleFactor,bounds,internal})=>({id,scaleFactor,bounds,internal}))}));
    assert.equal(resolve(report.host.profile),resolve(profile));
    if(packaged) await win.evaluate(w=>{w.setSkipTaskbar(true);w.setOpacity(0);});
    const cd = await page.context().newCDPSession(page);
    const canvas = page.locator("#model-canvas canvas");
    page.on("pageerror", error => report.rendererErrors.push(error.message));
    page.on("console", message => {
      if (message.type() === "error" && /shader|THREE\.WebGLProgram/i.test(message.text())) {
        report.rendererErrors.push(message.text());
      }
    });
    const read = () => page.evaluate(() => window.paritoneDiagnostics.stats().viewer);
    const still = count => page.waitForFunction(n => {
      const view = window.paritoneDiagnostics.stats().viewer;
      return view?.photos === n && view.frames > 0 && !view.active;
    }, count, { timeout: 15000 });
    const click = selector => page.locator(selector).click();
    const resize = async (width, height) => {
      await win.evaluate((window, size) => window.setContentSize(...size), [width, height]);
      await page.evaluate(() => window.paritoneDesktopHost.setInterfaceZoom(100));
    };
    const spread = async value => {
      await page.locator("#explode").fill(String(value));
      assert.equal(await page.locator("#explode-value").textContent(), String(value));
    };

    async function capture(name, count, { pixels = true } = {}) {
      await still(count);
      // Keyboard focus is tested separately; don't include its outline in the photo mask.
      await canvas.evaluate(el => el.blur());
      const png = await page.screenshot({ path: join(out, `${name}.png`), scale: "device" });
      const { width, height } = await sharp(png).metadata();
      const state = await page.evaluate(() => {
        const area = document.querySelector("#content");
        return {
          css: [innerWidth, innerHeight], dpr: devicePixelRatio,
          overflow: Math.max(area.scrollWidth - area.clientWidth, document.documentElement.scrollWidth - innerWidth),
          theme: document.documentElement.dataset.theme,
        };
      });
      assert(state.overflow <= 1, `${name}: horizontal overflow ${state.overflow}`);
      const entry = { name, ...state, physical: [width, height], viewer: await read() };
      report.captures.push(entry);
      if (!pixels) return entry;
      // Read the existing compositor surface. Element screenshots can repaint
      // a CSS gradient at a different raster origin when the canvas is hidden.
      const rect = await canvas.boundingBox();
      const x=Math.floor(rect.x+1e-3), y=Math.floor(rect.y+1e-3);
      const clip={x,y,width:Math.ceil(rect.x+rect.width-1e-3)-x,height:Math.ceil(rect.y+rect.height-1e-3)-y};
      entry.clip=clip;
      const settle = () => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
      const screenshot = async () => {
        await settle();
        const encoded = await win.evaluate(async (window, clip) => (await window.webContents.capturePage(clip)).toPNG().toString('base64'),clip);
        return sharp(Buffer.from(encoded,'base64')).resize(clip.width,clip.height).png().toBuffer();
      };
      const raw = png => sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      const frontPNG = await screenshot();
      await writeFile(join(out, `${name}-front.png`), frontPNG);
      const front = await raw(frontPNG);
      await canvas.evaluate(el => { el.style.opacity = "0"; });
      let background;
      try {
        const png = await screenshot();
        await writeFile(join(out, `${name}-background.png`), png);
        background = await raw(png);
      }
      finally { await canvas.evaluate(el => { el.style.removeProperty("opacity"); }); }
      assert.deepEqual(front.info, background.info);
      const w = front.info.width, h = front.info.height;
      const mask = Buffer.alloc(w*h);
      let minX = w, maxX = 0, minY = h, maxY = 0, changed = 0;
      for (let i = 0; i < front.data.length; i += 3) {
        const delta = Math.max(
          Math.abs(front.data[i] - background.data[i]),
          Math.abs(front.data[i + 1] - background.data[i + 1]),
          Math.abs(front.data[i + 2] - background.data[i + 2]),
        );
        if (delta < 32) continue;
        const x = i / 3 % w, y = Math.floor(i / 3 / w);
        minX = Math.min(minX, x); maxX = Math.max(maxX, x);
        minY = Math.min(minY, y); maxY = Math.max(maxY, y);
        changed++; mask[i/3] = 255;
      }
      await sharp(mask,{raw:{width:w,height:h,channels:1}}).png().toFile(join(out, `${name}-mask.png`));
      const center = (Math.floor(h / 2) * w + Math.floor(w / 2)) * 3;
      entry.canvas = { size: [w, h], bounds: [minX, minY, maxX, maxY], changed, center: [...front.data.subarray(center, center + 3)] };
      assert(changed > w * h * 0.08, `${name}: blank or unexpectedly tiny photo area`);
      assert(minX > 2 && minY > 2 && maxX < w - 3 && maxY < h - 3, `${name}: edge clipping ${JSON.stringify(entry.canvas)}`);
      return entry;
    }

    await page.waitForFunction(() => document.body.dataset.ready === "true", undefined, { timeout: 20000 });
    await page.keyboard.press("Escape");
    await page.locator("#startup-intro").waitFor({ state: "detached", timeout: 15000 });
    await resize(1440, 900);
    await click(".app-header [data-action=new]");
    await click("#view-3d");
    await page.locator(".viewer-empty").waitFor({ state: "visible" });
    await capture("01-empty", 0, { pixels: false });
    await click("#viewer-back");

    await page.locator("#source-file").setInputFiles(swatchPath);
    await page.waitForFunction(() => document.querySelector("#source-image").naturalWidth > 0);
    await click("#view-3d");
    assert(await page.locator("#explode").isDisabled());
    const single = await capture("02-single-srgb", 1);
    single.canvas.center.forEach((value, channel) => assert(Math.abs(value - Object.values(swatch)[channel]) <= 1, `Center RGB was altered: ${single.canvas.center}`));
    report.checks.push({ centerExpected: Object.values(swatch), centerRendered: single.canvas.center });
    await click("#viewer-back");

    const importPhoto = async (slot, file) => {
      await page.locator(`#${slot}-file`).setInputFiles(join(root, "public", "photography", "opaque", file));
      await page.waitForFunction(([slot, file]) => document.querySelector(`#${slot}-name`)?.title.includes(file), [slot, file]);
    };
    await importPhoto("source", "cumulus.webp");
    await importPhoto("reference", "shadowplay.webp");
    await click("#view-3d");
    await capture("03-two-photos", 2);
    await click("#viewer-back");
    await click("#generate");
    await page.waitForFunction(() => document.querySelector("#result-image")?.naturalWidth > 0, undefined, { timeout: 60000 });
    await click("#view-3d");
    const initial = await capture("04-default", 3);
    await spread(0);
    await capture("05-stacked", 3);
    await spread(100);
    await capture("06-fully-spread", 3);
    await click('[data-layer="result"]');
    assert.equal(await page.locator('[data-layer="result"]').getAttribute("aria-pressed"), "true");
    assert.equal(await page.locator("#explode-value").textContent(), "95");
    const bounds = await canvas.boundingBox();
    const mouse = page.mouse, px = bounds.x + bounds.width * 0.52, py = bounds.y + bounds.height * 0.42;
    await mouse.move(px, py);
    await mouse.down();
    await mouse.move(px - 74, py - 20, { steps: 8 });
    await mouse.up();
    const rotated = await capture("07-rotated", 3, { pixels: false });
    assert.notDeepEqual(rotated.viewer.camera, initial.viewer.camera);
    const radius = ({ camera }) => Math.hypot(...camera);
    await mouse.wheel(0, -180);
    await page.waitForFunction(before => Math.hypot(...window.paritoneDiagnostics.stats().viewer.camera) < before - 0.1, radius(rotated.viewer));
    assert(radius(await read()) < radius(rotated.viewer));
    await click("#spin");
    const frames = (await read()).frames;
    await page.waitForFunction(frames => window.paritoneDiagnostics.stats().viewer.frames >= frames + 4, frames);
    await click("#spin");
    await click("#reset-view");
    await still(3);
    assert.equal(await page.locator("#explode-value").textContent(), "65");
    assert((await read()).camera.every((v, i) => Math.abs(v - initial.viewer.camera[i]) < 0.01));
    await canvas.focus();
    await page.keyboard.press("ArrowRight");
    await still(3);
    assert.notDeepEqual((await read()).camera, initial.viewer.camera);
    await page.keyboard.press("Home");
    await still(3);
    assert((await read()).camera.every((v, i) => Math.abs(v - initial.viewer.camera[i]) < 0.01));
    report.checks.push("Select result, pointer drag and wheel, spin, keyboard orbit, and reset");

    await resize(1000, 920);
    await capture("08-narrow", 3);
    await spread(100);
    await capture("09-narrow-spread", 3);
    await click("#reset-view");
    await resize(960, 540);
    await capture("10-short", 3);
    await cd.send("Emulation.setDeviceMetricsOverride", { width: 430, height: 850, deviceScaleFactor: 1, mobile: false });
    await capture("11-mobile-width-emulation", 3);
    await cd.send("Emulation.clearDeviceMetricsOverride");
    await resize(1440, 900);
    await click("#viewer-back");
    await page.locator('#menu-dialog [data-go="settings"]').evaluate(el => el.click());
    await page.locator("#theme").selectOption("dark");
    if (!await page.locator("#reduced").isChecked()) await click("#reduced");
    await click('.app-header nav [data-action="continue"]');
    await click("#view-3d");
    assert(await page.locator("#spin").isDisabled());
    const dark = await capture("12-dark-reduced-motion", 3);
    assert.equal(dark.theme, "dark");

    const verify = (name,fn) => {
      try { fn(); report.checks.push({name,ok:true}); }
      catch(e) { report.checks.push({name,ok:false,error:String(e)}); }
    };
    const sceneState = () => page.evaluate(()=>({
      camera:window.paritoneDiagnostics.stats().viewer.camera, photos:window.paritoneDiagnostics.stats().viewer.photos,
      project:window.paritoneDiagnostics.stats().session.id, layers:[...document.querySelectorAll('[data-layer]')].map(e=>[e.dataset.layer,e.getAttribute('aria-pressed')]),
      source:document.querySelector('#source-name')?.title, reference:document.querySelector('#reference-name')?.title,
      result:document.querySelector('#result-image')?.getAttribute('src'), spread:document.querySelector('#explode')?.value
    }));
    const before=await sceneState(), originalCanvas=await canvas.elementHandle();
    for (let i=1;i<=5;i++) {
      const sampled=await capture(`static-${i}`,3);
      verify(`static-${i}`,()=>assert.deepEqual(sampled.canvas,dark.canvas));
    }

    for(let cycle=1;cycle<=3;cycle++) {
    const framesBefore=(await read()).frames;
    const loss = await canvas.evaluate(el => {
      const ext = el.getContext("webgl2")?.getExtension("WEBGL_lose_context");
      if (!ext) return false;
      window.__paritoneGlassRestore = () => ext.restoreContext();
      ext.loseContext();
      return true;
    });
    assert(loss, "WEBGL_lose_context unavailable");
    await page.locator(".viewer-loading").waitFor({ state: "visible" });
    await page.evaluate(() => window.__paritoneGlassRestore());
    await page.locator(".viewer-loading").waitFor({ state: "hidden" });
    await page.waitForFunction(n=>window.paritoneDiagnostics.stats().viewer.frames>n,framesBefore);
    const recovered = await capture(`13-webgl-restored-${cycle}`, 3);
    verify(`restored-${cycle}`,()=>assert.deepEqual(recovered.canvas, dark.canvas));
    const after=await sceneState();
    verify(`same-state-${cycle}`,()=>assert.deepEqual(after,before));
    assert(await originalCanvas.evaluate(el=>el===document.querySelector('#model-canvas canvas')));
    }
    await canvas.focus(); await page.keyboard.press('ArrowRight'); await still(3);
    const moved=await capture('negative-camera',3);
    assert.notDeepEqual(moved.viewer.camera,dark.viewer.camera);
    assert.throws(()=>assert.deepEqual(moved.canvas,dark.canvas),{code:'ERR_ASSERTION'});
    report.checks.push('intentional camera change rejected');
    await canvas.focus();await page.keyboard.press('Home');await still(3);
    await click("#viewer-back");
    assert.equal(await canvas.count(), 0);
    assert.equal(await page.locator("#result-image").evaluate(el => el.naturalWidth > 0), true);
    if(packaged) {
      const output=join(out,'after-restore.png');
      await app.evaluate(({dialog},path)=>{dialog.showSaveDialogSync=()=>path; dialog.showSaveDialog=async()=>({canceled:false,filePath:path});},output);
      await click('[data-recipe-tab=output]'); await click('#open-recipe-original');
      await page.locator('#original-format').selectOption('png');await click('#original-export');
      const fs=await import('node:fs'); const deadline=Date.now()+60000;
      while(!fs.existsSync(output) && Date.now()<deadline) await new Promise(r=>setTimeout(r,100));
      assert(fs.statSync(output).size>0); report.exported=output;
    }
    assert.deepEqual(report.rendererErrors, []);
    assert.deepEqual(report.checks.filter(check=>check.ok===false),[]);
    report.checks.push("WebGL restoration repaints the same canvas samples; return keeps the generated result");
    report.ok = true;
  } catch (error) {
    report.error = error.stack;
    throw error;
  } finally {
    await writeFile(join(out, "receipt.json"), JSON.stringify(report, null, 2));
    console.log(`Viewer evidence: ${out}`);
    // The isolated fixture is intentionally unsaved. Bypass the invisible
    // native save-confirmation dialog without changing production behavior.
    const child = app.process();
    if (child.exitCode == null && child.signalCode == null) {
      const ended = once(child, "exit");
      const timeout = setTimeout(() => child.kill(), 5000);
      try {
        await app.evaluate(({ app }) => { setTimeout(() => app.exit(0), 50); }).catch(() => child.kill());
        await ended;
      } finally {
        clearTimeout(timeout);
      }
    }
  }
}
