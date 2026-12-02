import assert from "node:assert/strict";
import sharp from "sharp";
import { mkdtempSync, readFileSync, statSync } from "node:fs";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import { registerHooks } from "node:module";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";
const stage = resolve(process.argv[2] || "."),
  dir = mkdtempSync(join(tmpdir(), "paritone-arch-")),
  result = { profile: dir };
const mod = (f) => import(pathToFileURL(join(stage, "desktop", f)).href);
const processing = await mod("image-processing.mjs"),
  engine = await mod("generated/color-engine.mjs");
const png = await sharp({
  create: { width: 10, height: 10, channels: 3, background: "#123456" },
})
  .png()
  .toBuffer();
const media = join(dir, "processing/media"),
  out = join(dir, "output");
await mkdir(media, { recursive: true });
await mkdir(out);
const id = createHash("sha256").update(png).digest("hex");
const short = png.subarray(0, 12);
await writeFile(join(media, id + ".bin"), short);
const files = [];
for (let n = 0; n < 6; n++) {
  const p = join(dir, `input-${n}.png`);
  await writeFile(p, png);
  files.push(p);
}
const ledger = [];
let handler;
const app = new EventEmitter();
app.getPath = () => dir;
globalThis.__auditHost = {
  app,
  ipcMain: { handle: (_n, cb) => (handler = cb) },
  dialog: {
    showOpenDialog: async (_w, o) => ({
      canceled: false,
      filePaths: o.properties.includes("openDirectory") ? [out] : files,
    }),
  },
  BrowserWindow: {
    fromWebContents: () => ({}),
    getAllWindows: () => [
      { isDestroyed: () => false, webContents: { send: () => {} } },
    ],
  },
  utilityProcess: {
    fork: () => {
      const p = new EventEmitter();
      p.kill = () => {};
      p.postMessage = (m) =>
        setImmediate(async () => {
          try {
            const value =
              m.action === "analysis"
                ? await processing.analysis(m.input)
                : await processing.render(m.input, m.cube, m.spec);
            p.emit("message", { ok: true, value });
          } catch (e) {
            p.emit("message", { ok: false, error: e.message });
          }
        });
      return p;
    },
  },
};
const url =
  "data:text/javascript," +
  encodeURIComponent(
    "export const {app,ipcMain,dialog,BrowserWindow,utilityProcess}=globalThis.__auditHost",
  );
const hook = registerHooks({
  resolve: (s, c, next) =>
    s === "electron" ? { shortCircuit: true, url } : next(s, c),
});
try {
  await (
    await mod("image-service.mjs")
  ).installImageService({
    published: (file, bytes) => ledger.push({ file, bytes }),
  }).ready;
  const frame = { url: "app://paritone/index.html" },
    ipc = (p) =>
      handler({ senderFrame: frame, sender: { mainFrame: frame } }, p);
  let err = "";
  try {
    await ipc({ action: "import", name: "valid.png", bytes: png });
  } catch (e) {
    err = e.message;
  }
  result.cache = {
    originalBytes: png.length,
    existingBytes: short.length,
    afterReimport: (await readFile(join(media, id + ".bin"))).length,
    error: err,
  };
  await ipc({ action: "cache-clear", keep: [] });
  result.cache.succeedsAfterClearing =
    (await ipc({ action: "import", name: "valid.png", bytes: png })).mediaId ===
    id;
  const cube = engine.toCube(engine.identityLut(33));
  const t = (
    await ipc({
      action: "batch-create",
      name: "test",
      mode: "fixed",
      format: "png",
      cube,
      options: {},
      recipe: { cubeVersion: 2, engineVersion: 4 },
    })
  ).at(-1);
  await ipc({ action: "batch-resume", id: t.id });
  let state;
  for (let j = 0; j < 1200; j++) {
    state = (await ipc({ action: "tasks" }))[0];
    if (state.state.startsWith("completed")) break;
    await sleep(25);
  }
  assert.equal(state.state, "completed");
  result.batch = {
    photos: files.length,
    cubeBytes: Buffer.byteLength(cube),
    ledgerCheckpoints: ledger.length,
    ledgerBytes: ledger.reduce((a, b) => a + b.bytes, 0),
    writes: ledger,
    outcomes: state.items.map((i) => i.state),
  };
  assert(result.batch.ledgerBytes <= 3 * 1024 ** 2);
  assert.equal(result.batch.outcomes.filter((x) => x === "success").length, 6);
} finally {
  hook.deregister();
}
const m = JSON.parse(
    readFileSync(join(stage, "dist/.vite/manifest.json"), "utf8"),
  ),
  js = new Set(),
  css = new Set();
function add(k) {
  const i = m[k];
  if (js.has(i.file)) return;
  js.add(i.file);
  (i.css ?? []).forEach((f) => css.add(f));
  (i.imports ?? []).forEach(add);
}
add("index.html");
result.entry = {
  js: [...js],
  css: [...css],
  jsBytes: [...js].reduce(
    (s, f) => s + statSync(join(stage, "dist", f)).size,
    0,
  ),
  cssBytes: [...css].reduce(
    (s, f) => s + statSync(join(stage, "dist", f)).size,
    0,
  ),
};
console.log(JSON.stringify(result, null, 2));
