// Run with Electron against a built app, using only an isolated profile.
import assert from 'node:assert/strict';
import {evaluateDesktop} from './lib/desktop-probe.mjs';
import { app, BrowserWindow } from 'electron';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const appRoot = resolve(root, process.argv.find(arg => arg.startsWith('--app-root='))?.slice(11) || '.');
const dataOnly = process.argv.includes('--data-only');
const base = join(root, '.build', 'home-return-check');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const report = { appRoot, electron: process.versions.electron, pages: {}, checks: [], captures: [] };
app.setPath('userData', join(out, 'profile'));
app.on('browser-window-created', (_, win) => {
  win.setSkipTaskbar(true); win.setPosition(-16000, -16000); win.setIgnoreMouseEvents(true);
  win.show = () => win.showInactive(); win.focus = () => {};
});

const measureReturn = () => new Promise(resolve => {
  const get = () => window.paritoneDiagnostics.stats();
  const before = get();
  const home = document.querySelector('#home');
  const cards = [...home.querySelector('.cards').children];
  const canvases = [...home.querySelectorAll('canvas')];
  const logo = document.querySelector('.app-header .logo');
  const start = performance.now(), frames = [];
  let key;
  const frame = () => { frames.push(performance.now() - start); key = requestAnimationFrame(frame); };
  key = requestAnimationFrame(frame);
  logo.click();
  const handlerMs = performance.now() - start;
  setTimeout(() => {
    cancelAnimationFrame(key);
    const after = get(), delta = (left, right, key) => right[key] - left[key];
    resolve({ handlerMs, firstFrameMs: frames[0], gapsMs: frames.slice(1).map((now, i) => now - frames[i]),
      cardsIdentical: cards.every((node, i) => node === home.querySelector('.cards').children[i]),
      canvasesRetained: canvases.every(node => node.isConnected), running: after.scene.running,
      measurements: delta(before.scene.work, after.scene.work, 'measurements'),
      canvasResets: delta(before.scene.work, after.scene.work, 'canvasResets'),
      previewBatches: delta(before.scene.work, after.scene.work, 'previewBatches'),
      previewRequests: delta(before.homeContent, after.homeContent, 'previewRequests'),
      reads: delta(before.homeContent, after.homeContent, 'reads') });
  }, 1000);
});

async function wait(fn, label, timeout = 12000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) {
    const value = await fn();
    if (value) return value;
    await sleep(28);
  }
  throw new Error('Timed out: ' + label);
}

async function run() {
  const build = readFileSync(join(appRoot, 'dist', 'index.html'));
  report.entrySha256 = createHash('sha256').update(build).digest('hex');
  await import(pathToFileURL(join(appRoot, 'desktop', 'main.mjs')).href);
  await app.whenReady();
  const win = await wait(() => BrowserWindow.getAllWindows().find(w => w.webContents.getURL().endsWith('/index.html')), 'window');
  const wc = win.webContents;
  win.setContentSize(1440, 900);
  wc.debugger.attach('1.3');
  const cdp = (...args) => wc.debugger.sendCommand(...args);
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  const js = code => evaluateDesktop(wc,code);
  const until = (code, name) => wait(() => js(code), name);
  const query = selector => `document.querySelector(${JSON.stringify(selector)})`;
  const click = selector => js(`${query(selector)}?.click()`);
  const mode = 'paritoneDiagnostics.stats().mode', scene = 'paritoneDiagnostics.stats().scene';
  const session = 'paritoneDiagnostics.stats().session', content = 'paritoneDiagnostics.stats().homeContent';
  const id = key => `#home .cards [data-card-id=${JSON.stringify(key)}]`;
  const go = async (page, selector = `.app-header [data-go="${page}"]`) => {
    await click(selector);
    await until(`${mode} === '${page}' && !!document.querySelector('#page > :not(.loading-page)')`, page);
  };
  const settings = () => go('settings', '#menu-dialog [data-go="settings"]');
  const home = async () => {
    await click('.app-header .logo');
    await until(`${mode} === 'archiveHome' && !${query('#home')}.hidden`, 'visible home');
  };
  const ready = () => until(`${scene}.cards.length && ${scene}.cards.every(c => c.sampleState !== 'loading')`, 'cards sampled');
  const field = (selector, value) => js(`(() => {const el = ${query(selector)}; el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('input', {bubbles:true}));el.dispatchEvent(new Event('change', {bubbles:true}));})()`);
  const file = async (selector, name) => {
    const { root: { nodeId: rootId } } = await cdp('DOM.getDocument');
    const { nodeId } = await cdp('DOM.querySelector', { nodeId: rootId, selector });
    assert(nodeId, selector);
    await cdp('DOM.setFileInputFiles', { nodeId, files: [join(root, 'public', 'fusion', name)] });
  };
  const save = async () => {
    await until(`!${query('#save-project')}.disabled`, 'save available');
    await click('#save-project');
    return until(`!${session}.dirty && ${session}.id`, 'project saved');
  };
  const viewport = () => js('({css:[innerWidth,innerHeight],dpr:devicePixelRatio,screen:[screen.width,screen.height],caption:!!window.paritoneDesktopHost.caption})');
  const capture = async name => {
    const image = await wc.capturePage();
    writeFileSync(join(out, `${name}.png`), image.toPNG());
    report.captures.push({ name, ...await viewport(), physical: image.getSize() });
  };

  await until(`document.body.dataset.ready === 'true' && !${query('#startup-intro')} && !!${scene}`, 'startup');
  await js(`Object.defineProperty(document, 'hasFocus', {configurable:true,value:()=>true}); window.dispatchEvent(new Event('focus'))`);
  await ready();
  await sleep(550);
  report.viewport = await viewport();
  const pages = { settings, projectLibrary: () => go('projectLibrary'), referenceArchive: () => go('referenceArchive'),
    batchTasks: () => go('batchTasks'), newMatch: () => go('newMatch', '.app-header nav [data-action="continue"]') };
  for (const [name, enter] of dataOnly ? [] : Object.entries(pages)) {
    const cases = report.pages[name] = [];
    for (let i = 0; i < 10; i++) {
      await enter(); await sleep(300);
      assert.equal(await js(`${scene}.running`), false);
      const observation = await js(`(${measureReturn.toString()})()`);
      cases.push(observation);
      assert(observation.running && observation.cardsIdentical && observation.canvasesRetained, JSON.stringify({ name, observation }));
      for (const key of ['measurements', 'canvasResets', 'previewBatches', 'previewRequests', 'reads']) assert.equal(observation[key], 0, `${name} ${key}`);
    }
  }
  if (!dataOnly) {
    const all = Object.values(report.pages).flat().map(run => run.firstFrameMs).sort((a, b) => a - b);
    report.performance = { samples: all.length, p95Ms: all[Math.ceil(all.length * .95) - 1], maxMs: all.at(-1) };
    assert(report.performance.p95Ms <= 100 && report.performance.maxMs <= 200, JSON.stringify(report.performance));
    report.checks.push('50 warm returns: retained DOM/canvas, no measure, resample, or DB read for one second');
  }

  await click('#home-pause');
  const paused = await js(`${scene}.anchor`);
  await js(`window.__homeNode = ${query('#home .card')}`);
  await home(); // Already home.
  assert.equal(await js(`window.__homeNode === ${query('#home .card')}`), true);
  assert.deepEqual(await js(`${scene}.anchor`), paused);
  await settings();
  await field('#interface-zoom', '100');
  await field('#theme', 'dark');
  const beforeResize = await js(`${scene}.work.measurements`);
  win.setContentSize(960, 540);
  await home();
  await until(`${scene}.work.measurements > ${beforeResize}`, 'geometry updated after hidden resize');
  assert.equal(await js(`${scene}.anchor.id`), paused.id);
  assert(Math.abs(await js(`${scene}.anchor.progress`) - paused.progress) < .001);
  assert.equal(await js(`${scene}.paused && !${scene}.running`), true);
  await js(`window.scrollTo({top:document.scrollingElement.scrollHeight,behavior:'instant'})`);
  await capture('short-dark-paused');
  await settings();
  await click('#reduced');
  await home();
  await until(`${scene}.reduced && ${scene}.staticBrowse && !${scene}.running`, 'reduced motion restored');
  await capture('short-dark-reduced');
  await settings();
  await click('#reduced');
  await field('#theme', 'light');
  await field('#interface-zoom', 'auto');
  win.setContentSize(1440, 900);
  await home();
  await capture('normal-light-paused');
  report.checks.push('same-home Logo; resize while away; paused anchor; reduced motion; dark and light captures');

  await go('newMatch', '.app-header nav [data-action="continue"]');
  await file('#source-file', 'source.jpg');
  await until(`${session}.source`, 'fixture source ready');
  await field('#project-name', 'Home Return A');
  const first = await save();
  await settings(); await click('#home-project-photos'); await home();
  await until(`!!${query(id(first))}`, 'saved project on home');
  await ready();
  await js(`window.__projectNodes = Array.from(document.querySelectorAll(${JSON.stringify(id(first))})); window.__projectUrl = window.__projectNodes[0].querySelector('img').src`);
  await go('matchWorkspace', '.app-header nav [data-action="continue"]');
  await field('#project-name', 'Home Return A renamed');
  await save(); await home();
  await until(`${query(id(first))}?.title.includes('renamed')`, 'renamed summary');
  assert(await js(`window.__projectNodes.every(node => node.isConnected) && window.__projectNodes[0].querySelector('img').src === window.__projectUrl`));
  const cleanProjectReturn = await (async () => { await go('matchWorkspace', '.app-header nav [data-action="continue"]'); await sleep(300); return js(`(${measureReturn.toString()})()`); })();
  assert.equal(cleanProjectReturn.reads, 0);
  assert.equal(cleanProjectReturn.previewRequests, 0);
  assert.equal(cleanProjectReturn.measurements, 0);
  report.loadedWorkspace = cleanProjectReturn;
  await go('matchWorkspace', '.app-header nav [data-action="continue"]');
  await go('projectViewer', '#view-3d');
  await until(`!!document.querySelector('.viewer')`, '3D project viewer');
  const realViewer = await js(`!!document.querySelector('.viewer canvas') && !document.querySelector('.viewer-unavailable')`);
  await sleep(350);
  report.viewer = { realViewer, ...await js(`(${measureReturn.toString()})()`) };
  assert.equal(report.viewer.measurements, 0);
  assert.equal(report.viewer.reads, 0);
  assert.equal(report.viewer.cardsIdentical, true);

  await go('projectLibrary');
  await until(`!!${query(`[data-delete=${JSON.stringify(first)}]`)}`, 'deletable project');
  await click(`[data-delete=${JSON.stringify(first)}]`);
  await click('.confirm-dialog[open] [value="delete"]');
  await until(`!${query(`[data-delete=${JSON.stringify(first)}]`)}`, 'deleted from project library');
  assert.equal(await js(`window.__projectNodes.every(node => node.isConnected)`), true, 'no hidden reconciliation');
  await home();
  await until(`!${query(id(first))} && ${query('#home-status')}.textContent.includes('暂无本机项目')`, 'empty library fallback');
  assert.equal(await js(`${content}.blobUrls`), 0);

  await settings();
  await until(`!!${query(`[data-restore=${JSON.stringify(first)}]`)}`, 'restore in trash');
  await click(`[data-restore=${JSON.stringify(first)}]`);
  await until(`!${query(`[data-restore=${JSON.stringify(first)}]`)}`, 'restored to project library');
  await home();
  await until(`!!${query(id(first))}`, 'restored on home');
  await ready();
  report.checks.push('real save, rename with same preview URL, clean project return, delete, empty fallback, and restore');

  await settings(); await click('#home-project-photos');
  const privacy = await js(`(() => { ${query('.app-header .logo')}.click(); return !${query(id(first))} && ${content}.blobUrls === 0; })()`);
  assert(privacy, 'private photos detached before the first frame');
  await settings();
  await js(`(() => {window.__homeTx = IDBDatabase.prototype.transaction; IDBDatabase.prototype.transaction = function(stores,...opts) {
    if (Array.isArray(stores) && stores.length === 1 && stores[0] === 'summaries') throw new Error('home-return fixture failure');
    return window.__homeTx.call(this,stores,...opts);
  };})()`);
  await click('#home-project-photos'); await home();
  await until(`${content}.retryOnEntry && ${query('#home-status')}.textContent.includes('暂不可用')`, 'failure fallback');
  const reads = await js(`${content}.reads`);
  await sleep(300);
  assert.equal(await js(`${content}.reads`), reads, 'failure does not spin');
  await js('void (IDBDatabase.prototype.transaction = window.__homeTx)');
  await settings(); await home();
  await until(`!!${query(id(first))}`, 'retry on next entry');
  assert.equal(await js(`${content}.reads`), reads + 1);
  await ready();
  const beforeChange = await js(`({work:${scene}.work, content:${content}})`);
  await js(`window.__oldPhoto = ${query(id(first))}.querySelector('img').src; window.__unchangedNode = ${query(id(first))}`);
  await go('matchWorkspace', '.app-header nav [data-action="continue"]');
  // Seed just the corrupt legacy fixture. A genuine project save below must
  // invalidate the list; merely switching routes is not a refresh signal.
  await js(`new Promise((resolve, reject) => {
    const request = indexedDB.open('paritone');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('summaries', 'readwrite');
      tx.objectStore('summaries').put({ id:'home-return-bad', name:'Corrupt preview', updatedAt:1, createdAt:1,
        mode:'managed', preview:new Blob(['not a JPEG'],{type:'image/jpeg'}) });
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  })`);
  await file('#source-file', 'reference.jpg');
  await until(`${session}.dirty && !${query('#save-project')}.disabled`, 'new source ready');
  await save();
  await home();
  await until(`!!${query(id('home-return-bad'))}`, 'changed project list committed');
  await ready();
  assert(await js(`${query(id(first))} === window.__unchangedNode && ${query(id(first))}.querySelector('img').src !== window.__oldPhoto`));
  assert(await js(`${scene}.cards.filter(c => c.id === 'home-return-bad').every(c => c.sampleState === 'unavailable')`));
  assert(await js(`${scene}.cards.filter(c => c.id === ${JSON.stringify(first)}).every(c => c.sampleState === 'ready')`));
  const afterChange = await js(`({work:${scene}.work, content:${content}})`);
  assert.equal(afterChange.work.previewBatches - beforeChange.work.previewBatches, 1);
  assert.equal(afterChange.content.previewRequests - beforeChange.content.previewRequests, 2);
  assert.equal(afterChange.content.blobUrls, 2);
  assert(await js(`fetch(window.__oldPhoto).then(() => false, () => true)`), 'replaced blob URL is revoked');
  report.checks.push('new pixels replace one preview on the same node; corrupt image falls back; batch applied once');

  const beforeBounce = await js(`({work:${scene}.work, content:${content}})`);
  await js(`(() => { const logo = ${query('.app-header .logo')}, settings = ${query('#menu-dialog [data-go="settings"]')};
    for (let i = 0; i < 12; i++) { settings.click(); logo.click(); } })()`);
  await sleep(300);
  assert.deepEqual(await js(`({work:${scene}.work, content:${content}})`), beforeBounce);
  assert(await js(`${query(id(first))} === window.__unchangedNode`));
  await settings(); await click('#home-project-photos'); await home();
  assert.equal(await js(`${content}.blobUrls`), 0);
  report.checks.push('privacy before first paint; failed read fallback; retry only on next entry; rapid return reuses resources');
}

run().then(() => finish(0), error => { report.error = error.stack; finish(1); });
function finish(code) {
  report.status = code ? 'FAIL' : 'PASS';
  writeFileSync(join(out, 'results.json'), JSON.stringify(report, null, 2));
  if (code) console.error(report.error);
  app.exit(code);
}
