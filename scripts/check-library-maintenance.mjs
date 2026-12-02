import assert from "node:assert/strict";
import { build } from "esbuild";
import { IDBKeyRange, IDBFactory, IDBObjectStore } from "fake-indexeddb";
import { resolve } from "node:path";
const root = resolve(import.meta.dirname, "..");
const local = new Map();
globalThis.localStorage = {
  getItem: (k) => local.get(k) ?? null,
  setItem: (k, v) => local.set(k, v),
  removeItem: (k) => local.delete(k),
};
globalThis.IDBKeyRange = IDBKeyRange;
globalThis.indexedDB = new IDBFactory();
globalThis.window = {
  setTimeout,
  paritoneDesktopHost: {
    image: async (r) => ({
      preview: r.bytes,
      mediaId: "test",
      width: 1,
      height: 1,
      pixels: { width: 1, height: 1, data: new Uint8Array(3) },
    }),
  },
};
const src = (
  await build({
    stdin: {
      contents: `export * from './src/core/project-repository.ts'; export * from './src/paritone/session.ts'; export * from './src/core/color/statistics.ts'; export {matchImages} from './src/core/color/match.ts'`,
      resolveDir: root,
    },
    bundle: true,
    format: "esm",
    write: false,
  })
).outputFiles[0].text;
const api = await import(
  "data:text/javascript;base64," + Buffer.from(src).toString("base64")
);
const result = {},
  s = new api.MatchSession();
assert(await s.import("reference", new Blob(["reference"]), "reference.png"));
await s.flushDraft();
result.referenceOnly = {
  dirty: s.state.dirty,
  draftAfterFlush: !!(await api.readDraft()),
};
assert(await s.import("source", new Blob(["source"]), "source.png"));
await s.flushDraft();
result.referenceOnly.controlWithSource = !!(await api.readDraft())?.project
  .reference;
s.dispose();
const params = {
  toneStrength: 0.5,
  chromaStrength: 0.5,
  neutralProtection: 0.35,
};
for (let i = 0; i < 12; i++) {
  await api.saveProject({
    id: "p" + i,
    name: "p" + i,
    createdAt: i,
    updatedAt: i,
    mode: "managed",
    source: null,
    reference: null,
    lut: "test",
    parameters: params,
    preview: null,
  });
  if (i < 4) await api.removeProject("p" + i);
}
const db = await new Promise((ok, no) => {
  const r = indexedDB.open("paritone");
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});
await new Promise((ok, no) => {
  const t = db.transaction("trash", "readwrite"),
    q = t.objectStore("trash").openCursor();
  q.onsuccess = () => {
    const c = q.result;
    if (c) {
      c.update({ ...c.value, deletedAt: 1 });
      c.continue();
    }
  };
  t.oncomplete = ok;
  t.onabort = no;
});
db.close();
const scans = [];
const orig = IDBObjectStore.prototype.getAll,
  origKeys = IDBObjectStore.prototype.openKeyCursor;
IDBObjectStore.prototype.getAll = function (...args) {
  const req = orig.apply(this, args);
  req.addEventListener("success", () =>
    scans.push({
      operation: "getAll",
      store: this.name,
      rows: req.result.length,
    }),
  );
  return req;
};
IDBObjectStore.prototype.openKeyCursor = function (...args) {
  scans.push({ operation: "openKeyCursor", store: this.name });
  return origKeys.apply(this, args);
};
const pending = await api.legacyProjects();
await api.expireTrash();
result.startup = { modern: 8, expired: 4, legacy: pending.length, scans };
IDBObjectStore.prototype.getAll = orig;
IDBObjectStore.prototype.openKeyCursor = origKeys;
const w = 900,
  h = 900,
  alpha = new Float32Array(w * h),
  data = new Uint8Array(w * h * 3).fill(100);
for (let y = 0; y < h; y++)
  for (let x = 0; x < w; x++)
    alpha[y * w + x] = x % 2 === 0 && y % 2 === 0 ? 0 : 1;
const frame = { width: w, height: h, data, alpha };
let failure = "";
try {
  api.matchImages(frame, frame);
} catch (e) {
  failure = String(e.message);
}
const hit = api.countRgbSamples(frame);
for (let y = 0; y < h; y++)
  for (let x = 0; x < w; x++)
    alpha[y * w + x] = x % 2 === 1 && y % 2 === 0 ? 0 : 1;
result.sampling = {
  size: [w, h],
  opaquePixels: (w * h * 3) / 4,
  acceptedBefore: hit,
  acceptedShiftedOnePixel: api.countRgbSamples(frame),
  failure,
};
assert.equal(scans.filter((s) => s.store === "projects").length, 0);
assert.equal(scans.filter((s) => s.store === "assets").length, 1);
assert.equal((await api.trashProjects()).length, 0);
console.log(JSON.stringify(result, null, 2));
