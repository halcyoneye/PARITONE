import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { IDBKeyRange, IDBFactory, IDBObjectStore } from "fake-indexeddb";
import { resolve } from "node:path";

// Exercise the production session, repository and colour Worker. Only desktop decode,
// canvas encoding and message delivery are replaced; user storage is never opened.
const root = resolve(import.meta.dirname, "..");
const bundle = async (options) =>
  (await build({ absWorkingDir: root, bundle: true, write: false, ...options }))
    .outputFiles[0].text;
const source = await bundle({
  format: "esm",
  define: { "import.meta.url": JSON.stringify(import.meta.url) },
  stdin: {
    resolveDir: root,
    contents: `
  export * from './src/core/project-repository.ts';
  export * from './src/paritone/session.ts';
  export * from './src/paritone/library-startup.ts';
  export {identityLut,toCube} from './src/core/color/match.ts';`,
  },
});

const runWorker = new Function(
  "self",
  await bundle({
    format: "iife",
    entryPoints: ["src/paritone/match.worker.ts"],
  }),
);
let sequence = 0;
async function fixture() {
  globalThis.IDBKeyRange = IDBKeyRange;
  globalThis.indexedDB = new IDBFactory();
  const values = new Map();
  globalThis.localStorage = {
    getItem: (k) => values.get(k) ?? null,
    setItem: (k, v) => values.set(k, v),
    removeItem: (k) => values.delete(k),
  };
  const status = { classList: { add() {}, remove() {} }, textContent: "" };
  const events = {
    jobs: [],
    nextError: false,
    held: false,
    pending: [],
    fits: [],
    lastTimeout: null,
  };
  globalThis.ImageData = class {
    constructor(data) {
      this.data = data;
    }
  };
  globalThis.document = {
    querySelector: () => status,
    createElement: () => {
      let pixels;
      return {
        getContext: () => ({
          putImageData: (image) => {
            pixels = image.data;
          },
        }),
        toBlob: (cb) => cb(new Blob([pixels])),
      };
    },
  };
  globalThis.window = {
    setTimeout: (cb, ms) => {
      if (ms === 120000) events.lastTimeout = cb;
      return 0;
    },
    paritoneDesktopHost: {
      image: async (r) => {
        if (r.action === "cancel") return true;
        assert.equal(r.action, "import");
        if (r.name === "broken") throw Error("decode failed");
        const pixels = Uint8Array.from(
          { length: 32 * 32 * 3 },
          (_, i) => (i * 29 + (r.name === "reference" ? 43 : 0)) % 256,
        );
        return {
          width: 32,
          height: 32,
          mediaId: r.name,
          bitDepth: 8,
          preview: r.bytes,
          pixels: { width: 32, height: 32, data: pixels },
        };
      },
    },
  };
  globalThis.Worker = class {
    constructor() {
      this.scope = {
        postMessage: (reply) => {
          if (!reply.error) events.fits.push(reply);
          this.onmessage?.({ data: reply });
        },
      };
      runWorker(this.scope);
    }
    postMessage(message) {
      events.jobs.push(message);
      const callback = this.onmessage;
      const run = () =>
        events.nextError
          ? callback({ data: { error: "fit failed" } })
          : this.scope.onmessage({ data: message });
      if (events.held)
        events.pending.push(() =>
          callback({
            data: { ...events.fits.at(-1), cube: "obsolete result" },
          }),
        );
      else queueMicrotask(run);
    }
    terminate() {}
  };
  const api = await import(
    "data:text/javascript;base64," +
      Buffer.from(source).toString("base64") +
      "#" +
      ++sequence
  );
  const old = {
    id: "legacy",
    name: "Legacy",
    mode: "managed",
    createdAt: 100,
    updatedAt: 200,
    source: {
      name: "source",
      blob: new Blob(["source"]),
      width: 32,
      height: 32,
    },
    reference: {
      name: "reference",
      blob: new Blob(["reference"]),
      width: 32,
      height: 32,
    },
    lut: api.toCube(api.identityLut(2), "Legacy", "old"),
    preview: new Blob(["old preview"]),
    parameters: {
      toneStrength: 0.5,
      chromaStrength: 0.6,
      neutralProtection: 0.35,
    },
  };
  const seed = async (record = old, assets = []) =>
    new Promise((ok, no) => {
      const r = indexedDB.open("paritone", 3);
      r.onupgradeneeded = () => {
        r.result.createObjectStore("projects", { keyPath: "id" }).put(record);
        const store = r.result.createObjectStore("assets", { keyPath: "id" });
        for (const a of assets) store.put(a);
      };
      r.onsuccess = () => {
        r.result.close();
        ok();
      };
      r.onerror = () => no(r.error);
    });
  const start = () => api.initializeLibrary(new api.MatchSession(false));
  return { api, old, seed, start, events, values };
}

for(const first of ['source','reference']) test(`light project reconnects ${first} first without losing recipe slots`,async()=>{
  const {api,old}=await fixture(),s=new api.MatchSession(false);
  const A={...s.state.options,toneStrength:.2},B={...A,toneStrength:.8};
  await s.openStored({...old,id:'light',schemaVersion:3,mode:'reference',source:null,reference:null,variants:{A,B}});
  for(const slot of [first,first==='source'?'reference':'source']) assert.equal(await s.import(slot,old[slot].blob,slot),true);
  assert.equal(await s.useVariant('A'),'applied');assert.equal(s.state.options.toneStrength,.2);
  assert.equal(await s.useVariant('B'),'applied');assert.equal(s.state.options.toneStrength,.8);
  assert(await s.match(undefined,true));const id=await s.save();await s.open(id);
  assert.deepEqual((await api.loadProject(id)).variants,{A,B});
  await s.import('source',old.source.blob,'source');await s.import('source',old.source.blob,'new');assert.equal(s.hasVariant('A'),false);
});

test('light FilmCraft redraw replaces previous photo measurements without fitting',async()=>{
  const {api,old}=await fixture(),s=new api.MatchSession(false);
  const engine={id:'filmcraft',upstreamVersion:'0.20.1',adapterVersion:2,componentFingerprint:'a'.repeat(64)};
  await s.openStored({...old,id:'light',mode:'reference',schemaVersion:3,source:null,reference:null,matchEngine:'filmcraft',resultEngine:engine,parameters:{...old.parameters,filmCraftMeasurements:{samples:400,nearWhiteBefore:1}}});
  window.paritoneDesktopHost.image=async()=>({width:1,height:1,mediaId:'test',preview:new Uint8Array(4),pixels:{width:1,height:1,data:new Uint8Array(3)}});
  assert(await s.import('source',old.source.blob,'black'));assert.equal(s.state.parameters.filmCraftMeasurements,undefined);
  assert(await s.match(s.state.cube,true));const m=s.state.parameters.filmCraftMeasurements;
  assert.deepEqual([m.samples,m.nearBlackBefore,m.nearBlackAfter,m.nearWhiteBefore,m.nearWhiteAfter],[1,1,1,0,0]);
  assert.deepEqual(s.state.resultEngine,engine);assert.equal(s.state.cube,old.lut);
  const id=await s.save();await s.open(id);assert.deepEqual(s.state.parameters.filmCraftMeasurements,m);
  const element=document.createElement;document.createElement=(tag)=>tag==='a'?{click(){}}:element(tag);
  const url=s.download('report');try{assert.match(await(await fetch(url)).text(),/近白 0\.00% → 0\.00%；近黑 100\.00% → 100\.00%/);}finally{URL.revokeObjectURL(url);}
  window.paritoneDesktopHost.image=async()=>({width:1,height:1,mediaId:'transparent',preview:new Uint8Array(4),pixels:{width:1,height:1,data:new Uint8Array(3),alpha:new Float32Array([0])}});
  assert(await s.import('source',old.source.blob,'transparent'));assert(await s.match(s.state.cube,true));assert.equal(s.state.parameters.filmCraftMeasurements,undefined);
});

test('missing-preview recovery assigns distinct final ids and retains saved identities', async()=>{
 const {api,old}=await fixture();const ids=[];
 for(const name of ['first','second']){
   const r=new api.MatchSession(false);
   await r.openStored({...old,schemaVersion:3,id:'draft',name,preview:null},true);
   assert.ok(r.state.result);assert.equal(r.state.id,null);const id=await r.save();ids.push(id);
   assert.notEqual(id,'draft');const p=await api.loadProject(id);assert.equal(p.name,name);assert.equal(p.lut,old.lut);assert.equal(await p.source.blob.text(),'source');
 }
 assert.notEqual(...ids);const r=new api.MatchSession(false);await r.openStored({...old,id:ids[0],schemaVersion:3,preview:null},true);assert.equal(await r.save(),ids[0]);
});
test('committed save survives asset collection failure and retries the same project',async()=>{
 const {api,old}=await fixture();const s=new api.MatchSession(false);await s.import('source',old.source.blob,'source');
 const orig=IDBObjectStore.prototype.openKeyCursor;IDBObjectStore.prototype.openKeyCursor=function(...args){if(this.name==='assets')throw Error('GC offline');return orig.apply(this,args);};
 let id;try{id=await s.save();assert.match(s.state.draftStatus,/清理/);}finally{IDBObjectStore.prototype.openKeyCursor=orig;}
 assert.equal(s.state.id,id);assert.ok(await api.loadProject(id));assert.equal(await s.save(),id);assert.equal((await api.allSummaries()).length,1);
});

test('cleanup failure keeps the committed project and cannot erase a newer draft on retry',async()=>{
 const {api,old}=await fixture();const project={...old,schemaVersion:3,id:'draft'},version=await api.saveDraft(project);
 const s=new api.MatchSession();await s.openStored(project,true,version);
 const remove=IDBObjectStore.prototype.delete;IDBObjectStore.prototype.delete=function(...args){if(this.name==='drafts')throw Error('draft clear offline');return remove.apply(this,args);};
 let id;try{id=await s.save();}finally{IDBObjectStore.prototype.delete=remove;}
 assert.ok(await api.loadProject(id));assert.equal(s.state.dirty,false);assert.match(s.state.draftStatus,/清理/);assert.equal((await api.readDraft()).version,version);
 const replacement=await api.saveDraft({...project,name:'replacement'});assert.equal(await s.save(),id);assert.equal((await api.readDraft()).version,replacement);
});
test('redraw failure preserves the source draft; late redraw cannot change a replacement session',async()=>{
 const {api,old,events}=await fixture();const p={...old,schemaVersion:3,id:'draft',preview:null};const version=await api.saveDraft(p);
 const s=new api.MatchSession(false);events.nextError=true;await s.openStored(p,true,version);assert.ok(s.state.error);assert.equal((await api.readDraft()).version,version);
 events.nextError=false;events.held=true;const pending=s.openStored(p,true,version);while(!events.pending.length)await new Promise(r=>setImmediate(r));
 await s.openStored({...old,schemaVersion:3,id:'replacement'});events.pending.shift()();await pending;assert.equal(s.state.id,'replacement');assert.equal(s.state.dirty,false);
});

test('v5 upgrade rollback leaves the old database readable; retry indexes unmarked legacy rows',async()=>{
 const {api,old}=await fixture();const db=await new Promise((ok,no)=>{const r=indexedDB.open('paritone',5);r.onupgradeneeded=()=>{for(const name of ['projects','assets','summaries','drafts','trash','migrations'])r.result.createObjectStore(name,{keyPath:'id'});r.transaction.objectStore('projects').put(old);};r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);});db.close();
 const create=IDBObjectStore.prototype.createIndex;IDBObjectStore.prototype.createIndex=function(...args){const idx=create.apply(this,args);if(args[0]==='deletedAt')queueMicrotask(()=>this.transaction.abort());return idx;};try{await assert.rejects(api.legacyProjects());}finally{IDBObjectStore.prototype.createIndex=create;}
 const oldDb=await new Promise((ok,no)=>{const q=indexedDB.open('paritone',5);q.onsuccess=()=>ok(q.result);q.onerror=()=>no(q.error);});assert.equal(oldDb.version,5);oldDb.close();const rows=await api.legacyProjects();assert.equal(rows.length,1);assert.equal(rows[0].id,old.id);assert.equal(rows[0].migration,'pending');
});

test("failed draft decode does not discard the recoverable original", async () => {
  const { api, old } = await fixture();
  await api.saveDraft({ ...old, source: { ...old.source, name: 'broken' } });
  const session = new api.MatchSession();
  await session.openStored((await api.readDraft()).project, true);
  await session.draftChain;
  assert.ok(session.state.error);
  assert.equal(await (await api.readDraft())?.project.source.blob.text(), 'source');
});

test('save cannot clear a newer draft, including a replacement written by another session', async () => {
  const {api,old}=await fixture();
  const version=await api.saveDraft({...old,schemaVersion:3});
  const s=new api.MatchSession();
  await s.openStored((await api.readDraft()).project,true,version);
  await api.saveDraft({...old,name:'other session'});
  await s.save(); assert.equal((await api.readDraft()).project.name,'other session');
  s.rename('first');const saving=s.save();s.rename('later');await saving;
  assert.equal(s.state.dirty,true);await s.flushDraft();
  assert.equal((await api.readDraft()).project.name,'later');
  await s.save();assert.equal(await api.readDraft(),null);
  s.dispose();
});

test('close-time discard drains a pending write and preserves a competing recovery draft', async () => {
  const {api,old}=await fixture();
  const s=new api.MatchSession();
  try {
    await s.openStored({...old,schemaVersion:3,preview:null},true);
    let release;
    s.draftChain=new Promise(resolve=>{release=resolve;});
    const saving=s.flushDraft();
    const discarding=s.finishDraftForClose('discard',new AbortController().signal,s.closeDraftToken);
    release();
    await Promise.all([saving,discarding]);
    assert.equal(await api.readDraft(),null);
    await s.flushDraft();
    const replacement=await api.saveDraft({...old,name:'another editor'});
    await s.finishDraftForClose('discard',new AbortController().signal,s.closeDraftToken);
    assert.equal((await api.readDraft()).version,replacement);
  } finally { s.dispose(); }
});

test('close-time discard rejects a stale confirmation and rolls back an aborted delete', async () => {
  const {api,old}=await fixture();
  const s=new api.MatchSession();
  const version=await api.saveDraft({...old,schemaVersion:3,preview:null});
  await s.openStored((await api.readDraft()).project,true,version);
  const controller=new AbortController(), put=IDBObjectStore.prototype.put;
  try {
    const stale=s.closeDraftToken;
    s.rename('newer editing');
    await assert.rejects(s.finishDraftForClose('discard',controller.signal,stale),/确认后已变更/);
    assert.equal((await api.readDraft()).version,version);
    IDBObjectStore.prototype.put=function(value,...args){
      const request=put.call(this,value,...args);
      if(this.name==='migrations'&&value.id==='maintenance:asset-gc')controller.abort();
      return request;
    };
    await assert.rejects(s.finishDraftForClose('discard',controller.signal,s.closeDraftToken),{name:'AbortError'});
    assert.equal((await api.readDraft()).version,version);
  } finally { IDBObjectStore.prototype.put=put;s.dispose(); }
});

test('v4 upgrade separates colliding owners and preserves historical summary thumbnail and provenance', async () => {
  const {api,old}=await fixture();
  const p={...old,schemaVersion:3,reference:null,id:'same',resultStale:true,source:{...old.source,blob:undefined,assetId:'new'}};
  const retired={...p,name:'older',source:{...p.source,assetId:'old'},resultStale:undefined};
  await new Promise((ok,no)=>{
    const q=indexedDB.open('paritone',4);
    q.onupgradeneeded=()=>{
      const db=q.result;const stores=Object.fromEntries(['projects','assets','summaries','drafts','trash','migrations'].map(k=>[k,db.createObjectStore(k,{keyPath:'id'})]));
      stores.projects.put(p);stores.summaries.put({id:'same',name:'current',updatedAt:2,thumbnail:'keep',preview:new Blob(['thumbnail'])});
      for(const name of ['old','new'])stores.assets.put({id:name,blob:new Blob([name])});
      stores.trash.put({id:'same',project:retired,deletedAt:1});
      stores.drafts.put({id:'current',project:retired,savedAt:3});
      stores.migrations.put({id:'project:same',assetIds:['new']});
    };q.onerror=()=>no(q.error);q.onsuccess=()=>{q.result.close();ok();};
  });
  const summary=(await api.allSummaries())[0];assert.equal(summary.resultStale,true);
  assert.equal(summary.thumbnail,'keep');assert.equal(await summary.preview.text(),'thumbnail');
  await api.removeProject('same');assert.equal((await api.trashProjects()).length,2);
  await api.restoreProject('same');await api.collectAssets();
  const restored=await api.loadProject('same');assert.equal(await restored.source.blob.text(),'old');
  assert.equal(restored.resultRecipe,undefined);assert.equal(restored.resultStale,undefined);
  await api.restoreProject((await api.trashProjects())[0].id);
  assert.equal((await api.allSummaries()).length,2);assert.equal(await (await api.readDraft()).project.source.blob.text(),'old');
});

test('fixed batch recipe does not hydrate a missing reference asset; refit reports it', async () => {
  const {api,old,seed}=await fixture();
  await seed({...old,schemaVersion:3,reference:{...old.reference,blob:undefined,assetId:'missing'}});
  const recipe=await api.loadBatchRecipe(old.id);
  assert.equal(recipe.lut,old.lut);assert.ok(recipe.reference);
  await assert.rejects(recipe.reference(),/项目照片缺失/);
});

test("unversioned migration fits both photos, commits the actual output once and preserves identity", async () => {
  const { api, old, seed, start, events, values } = await fixture();
  await seed(
    { ...old, source: { ...old.source, blob: undefined, assetId: "shared" } },
    [{ id: "shared", blob: old.source.blob }],
  );
  values.set("paritone-saved", JSON.stringify([old.id]));
  await start();
  assert.equal(events.jobs.length, 1);
  assert.ok(events.jobs[0].reference);
  assert.equal(events.jobs[0].cube, undefined);
  const p = await api.loadProject(old.id);
  assert.equal(p.lut, events.fits[0].cube);
  assert.deepEqual(
    new Uint8Array(await p.preview.arrayBuffer()),
    new Uint8Array(events.fits[0].rgba),
  );
  assert.equal(p.engineVersion, events.fits[0].parameters.fittedEngine);
  assert.equal(p.migration, "ready");
  assert.equal(p.resultRecipe.intent, "natural");
  assert.equal(p.resultRecipe.toneStrength, 0.5);
  assert.deepEqual(
    [p.createdAt, p.updatedAt, p.source.assetId],
    [100, 200, "shared"],
  );
  assert.equal(values.get("paritone-saved"), JSON.stringify([old.id]));
  await start();
  assert.equal(events.jobs.length, 1);
});

for (const reason of ["missing", "decode", "fit", "transaction"])
  test(`failed legacy ${reason} retains pending record, preview and favorite`, async () => {
    const { api, old, seed, start, events, values } = await fixture();
    await seed({
      ...old,
      source:
        reason === "missing"
          ? null
          : reason === "decode"
            ? { ...old.source, name: "broken" }
            : old.source,
    });
    await api.pageProjects();
    values.set("paritone-saved", JSON.stringify([old.id]));
    events.nextError = reason === "fit";
    const put = IDBObjectStore.prototype.put;
    if (reason === "transaction")
      IDBObjectStore.prototype.put = function (v, ...args) {
        if (this.name === "projects" && v.migration === "ready")
          throw Error("transaction fixture");
        return put.call(this, v, ...args);
      };
    try {
      await start();
    } finally {
      IDBObjectStore.prototype.put = put;
    }
    const p = await api.loadProject(old.id);
    assert.ok(p);
    assert.equal(p.migration, "pending");
    assert.equal(p.engineVersion, undefined);
    assert.equal(p.lut, old.lut);
    assert.equal(await p.preview.text(), "old preview");
    assert.equal(values.get("paritone-saved"), JSON.stringify([old.id]));
    assert.ok(values.get("paritone-migration-report").includes("Legacy"));
  });

test("versioned records open without a fit; a missing preview only renders the stored Cube", async () => {
  const { api, old, seed, start, events } = await fixture();
  await seed({ ...old, schemaVersion: 3, engineVersion: 2 });
  await start();
  const session = new api.MatchSession(false),
    p = await api.loadProject(old.id);
  await session.openStored(p);
  assert.equal(events.jobs.length, 0);
  await session.openStored({ ...p, preview: null });
  assert.equal(events.jobs.length, 1);
  assert.equal(events.jobs[0].cube, old.lut);
  assert.equal(events.jobs[0].reference, null);
  await session.save();
  assert.equal((await api.loadProject(old.id)).engineVersion, 2);
  session.dispose();
});

test("stale project and recovery draft keep editable and generated recipes separately", async () => {
  const { api, old, seed } = await fixture();
  await seed({ ...old, schemaVersion: 3 });
  const s = new api.MatchSession(true);
  await s.open(old.id);
  assert.equal(s.state.resultRecipe, null);
  assert.ok(await s.match(undefined, true));
  const first = s.state.cube;
  s.setOptions({ toneStrength: 0.9 });
  assert.equal(s.state.resultRecipe.toneStrength, 0.5);
  await s.flushDraft();
  const draft = (await api.readDraft()).project;
  await s.save();
  const saved = await api.loadProject(old.id);
  for (const [p, recover] of [
    [saved, false],
    [draft, true],
  ]) {
    await s.openStored(p, recover);
    assert.equal(s.state.cube, first);
    assert.equal(s.state.options.toneStrength, 0.9);
    assert.equal(s.state.resultRecipe.toneStrength, 0.5);
    assert.equal(s.state.stale, true);
    for (const kind of ["cube", "preview", "report"])
      assert.throws(() => s.download(kind), /更新/);
    await assert.rejects(s.exportOriginal("png"), /最新/);
  }
  assert.ok(await s.match(undefined, true));
  assert.equal(s.state.resultRecipe.toneStrength, 0.9);
  assert.equal(s.state.stale, false);
  s.setMode("reference");
  await s.save();
  const light = await api.loadProject(old.id);
  assert.equal(light.source, null);
  assert.equal(light.reference, null);
  assert.equal(light.resultRecipe.toneStrength, 0.9);
  s.dispose();
});

test("timeout and cancelled late replies cannot replace an accepted fit or its inputs", async () => {
  const { api, old, seed, events } = await fixture();
  await seed({ ...old, schemaVersion: 3 });
  const s = new api.MatchSession(false);
  await s.open(old.id);
  assert.ok(await s.match(undefined, true));
  const lut = s.state.cube;
  for (const stop of [() => s.cancel(), () => events.lastTimeout()]) {
    s.setOptions({ toneStrength: 0.9 });
    events.held = true;
    const pending = s.match(undefined, true);
    stop();
    assert.equal(await pending, false);
    await events.pending.shift()();
    assert.equal(s.state.cube, lut);
    assert.equal(s.state.resultRecipe.toneStrength, 0.5);
    assert.ok(s.state.stale);
  }
  s.dispose();
});

test("redrawing a historical FilmCraft LUT preserves its identity and does not invent a recipe", async () => {
  const { api, old, seed } = await fixture();
  const engine = {
    id: "filmcraft",
    upstreamVersion: "0.20.1",
    adapterVersion: 1,
    componentFingerprint: "a".repeat(64),
  };
  await seed({
    ...old,
    schemaVersion: 3,
    matchEngine: "filmcraft",
    resultEngine: engine,
    preview: null,
  });
  const s = new api.MatchSession(false);
  await s.open(old.id);
  await s.save();
  const p = await api.loadProject(old.id);
  assert.deepEqual(p.resultEngine, engine);
  assert.equal(p.resultRecipe, undefined);
  assert.equal(p.engineVersion, undefined);
  assert.equal(p.lut, old.lut);
  s.dispose();
});

test("pending project with a dangling shared asset can show its old preview without committing a migration", async () => {
  const { api, old, seed, start } = await fixture();
  await seed({
    ...old,
    source: { ...old.source, blob: undefined, assetId: "lost" },
  });
  await start();
  const s = new api.MatchSession(false);
  await s.open(old.id);
  assert.ok(s.state.result);
  assert.equal(s.state.cube, old.lut);
  await assert.rejects(s.save(), /重建/);
  assert.equal((await api.legacyProjects())[0].source.assetId, "lost");
  s.dispose();
});

test('reference-only edits recover without fitting and without weakening formal save', async()=>{
  const {api,events}=await fixture(), s=new api.MatchSession();
  await s.flushDraft();assert.equal(await api.readDraft(),null);
  assert(await s.import('reference',new Blob(['reference']),'reference'));
  await assert.rejects(s.save(),/原图/); await s.flushDraft();
  const draft=await api.readDraft();assert.equal(draft.project.source,null);assert.equal(draft.project.reference.name,'reference');
  const restored=new api.MatchSession();await restored.openStored(draft.project,true,draft.version);
  assert.equal(restored.state.source,null);assert.equal(restored.state.reference.name,'reference');assert.equal(events.jobs.length,0);
  s.dispose();restored.dispose();
});

test('reference-only RAW development restores settings and exact baseline without fitting',async()=>{
 const {api,events}=await fixture(),native=window.paritoneDesktopHost.image;
 const settings={whiteBalance:'as-shot',exposure:0,temperature:0,tint:0,highlights:0,shadows:0};
 window.paritoneDesktopHost.image=async r=>{if(r.action==='cancel')return true;const image=await native({action:'import',name:'reference',bytes:new Uint8Array([13])});const applied=r.settings??r.raw?.settings??settings;
 return {...image,raw:{backend:'libraw',sourceHash:'a'.repeat(64),componentFingerprint:'b'.repeat(64),baselineHash:'c'.repeat(64),settings:applied,schemaVersion:1,colorPolicy:1},baselineBytes:r.baselineBytes??new Uint8Array([Math.round(100+applied.exposure*10)])};};
 const a=new api.MatchSession();assert(await a.import('reference',new Blob(['sensor']),'B.dng'));assert(await a.developRaw('reference',{...settings,exposure:.4}));await a.flushDraft();const d=await api.readDraft();const b=new api.MatchSession();await b.openStored(d.project,true,d.version);assert.equal(b.state.source,null);assert.equal(b.state.reference.raw.settings.exposure,.4);assert.deepEqual([...new Uint8Array(await b.state.reference.raw.baseline.arrayBuffer())],[104]);assert.equal(events.jobs.length,0);a.dispose();b.dispose();
});
