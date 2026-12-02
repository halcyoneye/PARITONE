// Launch with Electron and PARITONE_RECIPE_STAGE pointing at an isolated built desktop/dist.
import assert from "node:assert/strict";
import { app, BrowserWindow, dialog } from "electron";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { setTimeout as pause } from "node:timers/promises";
import { createHash } from "node:crypto";
import sharp from "sharp";

const stage = resolve(process.env.PARITONE_RECIPE_STAGE ?? "");
assert.equal(dirname(stage), resolve(import.meta.dirname, "../.build"));
const profile = mkdtempSync(join(stage, "profile-")),
  output = join(profile, "matched.png");
app.setPath("userData", profile);
app.setPath("sessionData", profile);
process.env.PARITONE_LOCAL_TYPOGRAPHY = "0";
app.on("browser-window-created", (_, w) => {
  w.setSkipTaskbar(true);
  w.setOpacity(0);
  w.setIgnoreMouseEvents(true);
  w.setPosition(-16000, -16000);
  w.show = () => w.showInactive();
  w.focus = () => {};
});
dialog.showSaveDialog = async (_owner, opts) => {
  assert.equal(opts.title, "导出原尺寸照片");
  return { canceled: false, filePath: output };
};
async function until(f, label) {
  const end = Date.now() + 45000;
  do {
    const v = await f();
    if (v) return v;
    await pause(50);
  } while (Date.now() < end);
  throw Error(label);
}
const report = {
  electron: process.versions.electron,
  profile,
  output,
  checks: [],
};
await import(pathToFileURL(join(stage, "desktop/main.mjs")).href);
void app.whenReady().then(async () => {
  try {
    const w = await until(
      () =>
        BrowserWindow.getAllWindows().find(
          (x) => x.webContents.getURL() === "app://paritone/index.html",
        ),
      "desktop window",
    );
    const js = (s) => w.webContents.executeJavaScript(s),
      wait = (s) => until(() => js(s), s);
    const click = (s) =>
      js(
        `(()=>{const b=document.querySelector(${JSON.stringify(s)});if(!b||b.disabled)throw Error(${JSON.stringify(s)});b.click()})()`,
      );
    await wait(
      `document.body.dataset.ready==='true' && !!window.paritoneDiagnostics`,
    );
    await click('.app-header [data-action="new"]');
    await wait(`!!document.querySelector('#source-file')`);
    const width = 128,
      height = 96;
    const photo = (n) =>
      Buffer.from(
        Uint8Array.from({ length: width * height * 3 }, (_, i) => {
          const x = Math.floor(i / 3) % width,
            y = Math.floor(i / (3 * width)),
            c = i % 3;
          const value = (x * 1.2 + y * 0.8 + c * 12) % 256;
          return n
            ? Math.min(255, 24 + (value / 255) ** 0.65 * 205 + c * 3)
            : value;
        }),
      );
    for (const [n, slot] of ["source", "reference"].entries()) {
      const bytes = await sharp(photo(n), {
        raw: { width, height, channels: 3 },
      })
        .png()
        .toBuffer();
      await js(
        `(()=>{const f=new DataTransfer();f.items.add(new File([Uint8Array.fromBase64('${bytes.toString("base64")}')],'${slot}.png',{type:'image/png'}));const el=document.querySelector('#${slot}-file');el.files=f.files;el.dispatchEvent(new Event('change',{bubbles:true}))})()`,
      );
      await wait(
        `document.querySelector('#${slot}-name')?.title.includes('${slot}.png')`,
      );
    }
    if(process.env.PARITONE_TEST_ENGINE==='filmcraft')await js("(()=>{const e=document.querySelector('#match-engine');if(e.value!=='filmcraft'){e.value='filmcraft';e.dispatchEvent(new Event('change',{bubbles:true}));}})()");
    await click("#generate");
    await wait(
      `document.querySelector('#result-image')?.naturalWidth>0 && !document.querySelector('#download-lut').disabled`,
    );
    await click("#save-project");
    const id = await wait(
      `(()=>{const s=window.paritoneDiagnostics.stats().session; return s.id&&!s.dirty&&s.id})()`,
    );
    const read = () =>
      js(
        `(async()=>{const db=await new Promise((ok,no)=>{const r=indexedDB.open('paritone');r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});try{const p=await new Promise((ok,no)=>{const r=db.transaction('projects').objectStore('projects').get(${JSON.stringify(id)});r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});return {engine:p.resultEngine?.id,edited:p.parameters.toneStrength,fitted:p.resultRecipe?.toneStrength,stale:p.resultStale,cube:p.lut}}finally{db.close()}})()`,
      );
    const initial = await read();
    if(process.env.PARITONE_TEST_ENGINE==='filmcraft')assert.equal(initial.engine,'filmcraft');
    assert.equal(initial.fitted, 0.5);
    const blocked = await js(
      `(()=>{const e=document.querySelector('#toneStrength');e.value='90';e.dispatchEvent(new Event('change',{bubbles:true}));const blocked=['#download-lut','#download-report','#original-export'].every(s=>document.querySelector(s).disabled);document.querySelector('#save-project').click();document.querySelector('.app-header [data-go="projectLibrary"]').click();return blocked})()`,
    );
    assert.ok(blocked);
    const stale = await until(async () => {
      const p = await read();
      return p.stale && p;
    }, "saved pending edit");
    assert.equal(stale.edited, 0.9);
    assert.equal(stale.fitted, 0.5);
    assert.equal(stale.cube, initial.cube);
    const card = `.project-cover[data-open="${id}"]`;
    await wait(`!!document.querySelector(${JSON.stringify(card)})`);
    await click(card);
    await wait(
      `document.querySelector('#toneStrength')?.value==='90' && document.querySelector('#result-image')?.naturalWidth>0 && document.querySelector('#original-export').disabled`,
    );
    report.checks.push(
      "Generated at 50%, saved at 90%, reopened with the original LUT and exports blocked.",
    );
    await click("#generate");
    await wait(
      `!document.querySelector('#original-export').disabled && !document.querySelector('#download-report').disabled`,
    );
    await click("#save-project");
    const final = await until(async () => {
      const p = await read();
      return !p.stale && p.fitted === 0.9 && p;
    }, "accepted new fit");
    await click('[data-recipe-tab="output"]');
    await click("#open-recipe-original");
    await js(`document.querySelector('#original-format').value='png'`);
    await click("#original-export");
    await wait(
      `document.querySelector('#export-progress')?.textContent==='照片已导出'`,
    );
    const meta = await sharp(output).metadata();
    assert.deepEqual([meta.width, meta.height], [width, height]);
    const rgb = await sharp(output).removeAlpha().raw().toBuffer();
    assert.equal(rgb.length, photo(0).length);
    assert.ok(!rgb.equals(photo(0)));
    report.stale = { edited: stale.edited, fitted: stale.fitted };
    report.final = {
      edited: final.edited,
      fitted: final.fitted,
      stale: final.stale,
    };
    report.checks.push(
      "Regenerated at 90%, saved, exported and decoded the non-identity full-size PNG.",
    );
    report.png = {
      width,
      height,
      pixelSha256: createHash("sha256").update(rgb).digest("hex"),
    };
  } catch (e) {
    report.error = e.stack;
    console.error(e);
  } finally {
    writeFileSync(
      join(stage, process.env.PARITONE_TEST_ENGINE==='filmcraft' ? 'filmcraft-desktop-results.json' : 'desktop-results.json'),
      JSON.stringify(report, null, 2) + "\n",
    );
    app.exit(report.error ? 1 : 0);
  }
});
