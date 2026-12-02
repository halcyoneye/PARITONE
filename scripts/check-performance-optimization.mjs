// Run with Node from the repository root after building the desktop components.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';
import { analysis, fitResult } from '../desktop/image-processing.mjs';
import { MatchPreparationCache, matchImages, toCube } from '../desktop/generated/color-engine.mjs';
import { RawService, rawIdentity } from '../desktop/raw-service.mjs';
import { RAW_DEFAULTS } from '../desktop/raw-settings.mjs';
import { FilmCraftFrameCache } from '../desktop/filmcraft-cache.mjs';

const root = resolve('.build/performance-audit');
await mkdir(root, { recursive: true });
const out = await mkdtemp(join(root, 'node-'));
const arguments_ = process.argv.slice(2);
const previous = arguments_.find(arg => arg.startsWith('--baseline='))?.slice(11);
const exe = arguments_.find(arg => arg.startsWith('--raw-exe='))?.slice(10);
const fixture = arguments_.find(arg => arg.startsWith('--dng='))?.slice(6);
const photos = ['public/fusion/source.jpg', 'public/fusion/reference.jpg'].map(x => resolve(x));
const transparent = join(out, 'rgba.png');
const sixteen = join(out, 'rgb16.tif');
const channel = (i) => (i * 9973 + 431) % 65536;
await sharp(Buffer.from(Array.from({ length: 80 * 64 * 4 }, (_, i) => channel(i) >> 8)),
  { raw: { width: 80, height: 64, channels: 4 } }).withIccProfile('srgb').png().toFile(transparent);
await sharp(Uint16Array.from({ length: 80 * 64 * 3 }, (_, i) => channel(i)),
  { raw: { width: 80, height: 64, channels: 3 } }).toColourspace('rgb16').tiff().toFile(sixteen);
for (const path of [...photos, transparent, sixteen]) {
  const visible = await analysis(path), silent = await analysis(path, { withPreview: false });
  assert.equal(silent.preview, undefined);
  assert.deepEqual(silent.pixels, visible.pixels);
  assert.deepEqual({ ...silent, pixels: undefined }, { ...visible, preview: undefined, pixels: undefined });
}
const [source, reference] = await Promise.all(photos.map(async path => (await analysis(path, { withPreview: false })).pixels));
const options = { intent: 'palette', toneStrength: .5, chromaStrength: .6, styleStrength: 1, neutralProtection: .35, warmProtection: 0, toneUsesWholeReference: true };
const cache = new MatchPreparationCache();
const normalize = result => JSON.parse(JSON.stringify(result, (_key, value) => typeof value === 'function' ? undefined : value));
for (const [s, r, o] of [
  [source, reference, options],
  [source, reference, { ...options, styleStrength: .4, referenceRegion: { x: .15, y: .14, width: .47, height: .62 } }],
  [source, reference, { ...options, intent: 'natural', pixelBudget: 140000 }],
  [reference, source, options],
]) {
  const a = matchImages(s, r, o, cache), b = matchImages(s, r, o);
  assert.deepEqual(a.lut, b.lut);
  assert.deepEqual(normalize(a.parameters), normalize(b.parameters));
}
assert.throws(() => matchImages(source, reference, { ...options, pixelBudget: NaN }, cache));
const frames = new FilmCraftFrameCache(9);
frames.set('one', 1, 4); frames.set('two', 2, 4); frames.get('one'); frames.set('three', 3, 5);
assert.equal(frames.get('one'), 1); assert.equal(frames.get('two'), undefined); assert.equal(frames.bytes, 9);
const samples = { batchOld: [], batchWithoutPng: [], uncachedFit: [], cachedFit: [] };
const time = async (bucket, fn, store) => { const t=performance.now(); const result=await fn(); if(store) samples[bucket].push(performance.now()-t);return result; };
for(let i=-3;i<20;i++) {
  const old = () => time('batchOld',async () => fitResult((await analysis(photos[0])).pixels,(await analysis(photos[1])).pixels,options),i>=0);
  const next = () => time('batchWithoutPng',async () => fitResult((await analysis(photos[0],{withPreview:false})).pixels,(await analysis(photos[1],{withPreview:false})).pixels,options),i>=0);
  const [a,b] = i%2 ? [await old(),await next()] : [...[await next(),await old()].reverse()];
  assert.equal(a.cube,b.cube);assert.deepEqual(a.parameters,b.parameters);
  const o = { ...options, toneStrength: ((i+3)%10) / 10 };
  const cold = () => time('uncachedFit',()=>matchImages(source,reference,o),i>=0);
  const warm = () => time('cachedFit',()=>matchImages(source,reference,o,cache),i>=0);
  const [c,d] = i%2 ? [await cold(),await warm()] : [...[await warm(),await cold()].reverse()];
  assert.equal(toCube(c.lut),toCube(d.lut));
}
const raw = [];
if (fixture && exe) {
  const Service = previous ? (await import(pathToFileURL(resolve(previous, 'desktop/raw-service.mjs')).href)).RawService : RawService;
  const before = new Service(join(out, 'before-raw'), exe), after = new RawService(join(out, 'after-raw'), exe);
  try {
    const {fingerprint: componentFingerprint} = await rawIdentity(exe);
    for (const backend of ['photocraft','libraw']) {
      const settings = { ...RAW_DEFAULTS, exposure:.2 };
      const args = [resolve(fixture),settings,{backend,componentFingerprint}];
      const preview = await after.develop(...args, 'preview-'+backend, undefined, true);
      const [gold, result] = [await before.develop(...args), await after.develop(...args)];
      assert.equal(result.raw.backend,backend);
      assert.equal(result.raw.baselineHash,gold.raw.baselineHash);
      assert.deepEqual(result.baselineBytes,gold.baselineBytes);
      assert(!('raw' in preview));
      const decoded = await sharp(preview.preview).metadata();
      assert(Math.max(decoded.width,decoded.height)<=1800);
      raw.push({backend,baselineHash:result.raw.baselineHash,width:result.raw.width,height:result.raw.height,preview:[decoded.width,decoded.height]});
    }
  } finally { await Promise.all([before.close(), after.close()]); }
}
const stat = (values) => { const sorted = [...values].sort((a,b)=>a-b);return { median:(sorted[9]+sorted[10])/2,p95:sorted[18],samples:values }; };
const result = { summary:Object.fromEntries(Object.entries(samples).map(([key,value])=>[key,stat(value)])), raw };
await writeFile(join(out,'results.json'),JSON.stringify(result,null,2));
console.log(out, JSON.stringify(result.summary));
assert(result.summary.batchWithoutPng.median <= .9 * result.summary.batchOld.median, 'batch median regression');
assert(result.summary.cachedFit.median <= .85 * result.summary.uncachedFit.median, 'cached fit median regression');
