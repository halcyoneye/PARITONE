import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  mkdir,
  writeFile,
  readFile,
  readdir,
  stat,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { mediaCache } from "../desktop/media-cache.mjs";
import { build } from "esbuild";
import {taskPresenter} from '../desktop/task-presenter.mjs';
import {EventEmitter} from 'node:events';
import {registerHooks} from 'node:module';

test('task heartbeat only reports committed revisions and never enumerates details',()=>{
  const p=taskPresenter();assert.equal(p.revision,0);
  const t={id:'x',items:[],state:'running'};
  p.change(t,[],null);Object.defineProperty(t,'items',{get:()=>{throw Error('unexpected read');}});
  assert.equal(p.revision,1);assert.equal(p.revision,1);
  p.change(null,[],'ledger error');assert.equal(p.revision,2);
});

test('RAW close is idempotent, rejects queued work and ignores late success',async()=>{
  const worker=new EventEmitter(), sent=[];worker.postMessage=m=>sent.push(m.action);
  let released=0,forced=0;
  globalThis.__rawCloseTest={fork:()=>worker,job:()=>({name:'owned',active:()=>0,terminate:()=>forced++,close:()=>released++})};
  const modules={'electron':'export const utilityProcess={fork:globalThis.__rawCloseTest.fork}',
    './raw-job.mjs':'export const ownRawJob=globalThis.__rawCloseTest.job',
    './raw-service.mjs':"export const rawExecutable=()=>''"};
  const hooks=registerHooks({resolve:(s,c,next)=>modules[s]&&c.parentURL?.includes('raw-worker-client.mjs')?{url:'data:text/javascript,'+encodeURIComponent(modules[s]),shortCircuit:true}:next(s,c)});
  try{
    const {createRawWorker}=await import('../desktop/raw-worker-client.mjs?close-test');
    const raw=createRawWorker('',()=>assert.fail('late progress'));
    const active=assert.rejects(raw.run({action:'preview',id:'one'}),/RAW_CANCELLED/);
    const queued=assert.rejects(raw.run({action:'develop',id:'two'}),/RAW_CANCELLED/);
    const done=raw.close();assert.equal(raw.close(),done);
    worker.emit('message',{id:'one',progress:50});worker.emit('message',{id:'one',ok:true});worker.emit('exit');
    await Promise.all([active,queued,done]);assert.deepEqual(sent,['preview','close']);
    assert.equal(released,1);assert.equal(forced,0);assert.equal(raw.busy,false);
    await assert.rejects(raw.run({id:'three'}),/RAW_CANCELLED/);
  }finally{hooks.deregister();delete globalThis.__rawCloseTest;}
});

test('RAW close explicitly fails when the owned processes never confirm exit',async()=>{
  const worker=new EventEmitter();worker.postMessage=()=>{};worker.kill=()=>{};
  let stopped=0,released=0;
  globalThis.__rawUnconfirmed={fork:()=>worker,job:()=>({name:'owned',active:()=>1,terminate:()=>stopped++,close:()=>released++})};
  const modules={'electron':'export const utilityProcess={fork:globalThis.__rawUnconfirmed.fork}',
    './raw-job.mjs':'export const ownRawJob=globalThis.__rawUnconfirmed.job',
    './raw-service.mjs':"export const rawExecutable=()=>''"};
  const hooks=registerHooks({resolve:(s,c,next)=>modules[s]&&c.parentURL?.includes('raw-worker-client.mjs')?{url:'data:text/javascript,'+encodeURIComponent(modules[s]),shortCircuit:true}:next(s,c)});
  try{
    const {createRawWorker}=await import('../desktop/raw-worker-client.mjs?unconfirmed');
    const raw=createRawWorker('',()=>{});const active=assert.rejects(raw.run({action:'preview',id:'one'}),/RAW_CANCELLED/);
    await assert.rejects(raw.close(),/无法确认显影进程组已退出/);await active;
    assert.equal(stopped,1);assert.equal(released,1);
  }finally{hooks.deregister();delete globalThis.__rawUnconfirmed;}
});
const out = (
  await build({
    entryPoints: ["src/core/color/match.ts"],
    bundle: true,
    format: "esm",
    write: false,
  })
).outputFiles[0];
const { countRgbSamples, matchImages } = await import(
  "data:text/javascript;base64," + Buffer.from(out.contents).toString("base64")
);
test("periodic transparency: both phases fit, 255/256 selected samples retain gate", () => {
  const w = 900,
    h = 900,
    data = new Uint8Array(w * h * 3).fill(80),
    alpha = new Float32Array(w * h),
    frame = { width: w, height: h, data, alpha };
  for (const phase of [0, 1]) {
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        alpha[y * w + x] = +(x % 2 !== phase || y % 2 !== 0);
    const n = countRgbSamples(frame);
    assert.equal(n,400000);
    assert.ok(matchImages(frame, frame).lut);
  }
  alpha.fill(0);
  assert.throws(() => matchImages(frame, frame), /不透明/);
  const opt = { referenceRegion: { x: 0, y: 0, width: 1, height: 1 } };
  for (let i = 0; i < 255; i++) alpha[i * 2 + 1] = 1;
  assert.throws(() => matchImages(frame, frame, opt), /不足 256/);
  alpha[511] = 1;
  assert.ok(matchImages(frame, frame, opt).lut);
});

test('one newly visible black point cannot reset the tonal endpoints of a large grey matte',()=>{
  const width=900, n=width**2, data=new Uint8Array(n*3).fill(205); data.fill(0,0,3);
  const alpha=Float32Array.from({length:n},(_,p)=>+(p%2!==0 || Math.floor(p/width)%2!==0));
  const reference={width,height:width,data,alpha}, source={width:100,height:100,data:Uint8Array.from({length:30000},(_,i)=>32+Math.floor(i/3)%180)};
  const a=matchImages(source,reference);alpha[0]=1;const b=matchImages(source,reference);
  for(const r of [a,b])assert.equal(r.parameters.matchDetails.analysisSamples.reference,400000);
  assert(a.lut.data.every((v,i)=>Math.abs(b.lut.data[i]-v)<=1/255));
  alpha.fill(.5);assert.equal(countRgbSamples(reference),400000);
  alpha.fill(0);alpha[n-1]=1;assert.equal(countRgbSamples(reference),1);
});

test("failed cache write preserves damaged entry and removes stage before retry", async () => {
  const root = await mkdtemp(join(tmpdir(), "cache-disk-")),
    dir = join(root, "media");
  await mkdir(dir);
  const bytes = Buffer.from("good"),
    id = createHash("sha256").update(bytes).digest("hex"),
    file = join(dir, id + ".bin");
  await writeFile(file, "x");
  const { registerHooks } = await import("node:module");
  const original = await import("node:fs/promises");
  let fail = true;
  globalThis.__cacheFailOpen = async (...args) => {
    const h = await original.open(...args);
    if (fail)
      h.writeFile = async () => {
        throw Object.assign(Error("disk full"), { code: "ENOSPC" });
      };
    return h;
  };
  const url =
    "data:text/javascript," +
    encodeURIComponent(
      "export {stat,rename,unlink} from 'node:fs/promises';export const open=globalThis.__cacheFailOpen",
    );
  const hook = registerHooks({
    resolve: (s, c, next) =>
      s === "node:fs/promises" && c.parentURL?.includes("media-cache.mjs?disk")
        ? { url, shortCircuit: true }
        : next(s, c),
  });
  try {
    const cache = (await import("../desktop/media-cache.mjs?disk")).mediaCache(
      dir,
    );
    await assert.rejects(
      cache.import(bytes, () => true),
      { code: "ENOSPC" },
    );
    assert.equal(await readFile(file, "utf8"), "x");
    assert.deepEqual(await readdir(root), ["media"]);
    fail = false;
    assert(await cache.import(bytes, () => true));
    assert.deepEqual(await readFile(file), bytes);
  } finally {
    hook.deregister();
    delete globalThis.__cacheFailOpen;
  }
});

test("cache excludes cleaning during first import and first writes coalesce", async () => {
  const d = await mkdtemp(join(tmpdir(), "cache-first-")),
    cache = mediaCache(d),
    bytes = Buffer.from("first");
  let release;
  const hold = new Promise((r) => (release = r));
  const jobs = Array.from({ length: 5 }, () =>
    cache.import(bytes, async (id) => {
      await hold;
      return readFile(cache.pathFor(id));
    }),
  );
  await assert.rejects(
    cache.clear(() => {}),
    /等待/,
  );
  release();
  for (const b of await Promise.all(jobs)) assert.deepEqual(b, bytes);
  await cache.clear(async () => {
    await assert.rejects(
      cache.import(bytes, () => true),
      /清理/,
    );
  });
  assert.equal((await readdir(d)).length, 1);
});
test("reimport repairs just the broken cache, joins concurrent writers and cancels safely", async () => {
  const root = await mkdtemp(join(tmpdir(), "paritone-cache-regression-")),
    dir = join(root, "media");
  await mkdir(dir);
  const cache = mediaCache(dir),
    data = Buffer.from("intact fixture"),
    id = createHash("sha256").update(data).digest("hex"),
    file = cache.pathFor(id);
  const decode = async (key) => {
    const b = await readFile(cache.pathFor(key));
    if (!b.equals(data)) throw Error("decode");
    return key;
  };
  for (const corrupt of [Buffer.from("short"), Buffer.alloc(data.length)]) {
    await writeFile(file, corrupt);
    assert.equal(await cache.import(data, decode), id);
  }
  const before = await stat(file);
  await Promise.all(
    Array.from({ length: 5 }, () => cache.import(data, decode)),
  );
  assert.equal((await stat(file)).mtimeMs, before.mtimeMs);
  let attempts = 0;
  await assert.rejects(
    cache.import(data, () => {
      attempts++;
      throw Error("invalid image");
    }),
    /invalid image/,
  );
  assert.equal(attempts, 1);
  await assert.rejects(
    cache.import(data, decode, () => true),
    /取消/,
  );
  assert.deepEqual(await readdir(root), ["media"]);
  assert.deepEqual(await readFile(file), data);
});
