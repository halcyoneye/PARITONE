// Run with Electron. No foreground focus, global input, or existing profile.
import assert from 'node:assert/strict';
import { app, BrowserWindow, dialog } from 'electron';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { createHash } from 'node:crypto';
import sharp from 'sharp';

const opt = name => process.argv.find(x => x.startsWith('--' + name + '='))?.split('=').slice(1).join('=');
const root = resolve(opt('app-root') || join(import.meta.dirname, '..'));
const base = resolve(opt('output') || join(root, '.build', 'performance-audit'));
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'desktop-'));
const fixture = opt('dng');
assert(fixture || opt('batch-rows'), '--dng is required for RAW tests');
const baseline = process.argv.includes('--baseline');
const flow = process.argv.includes('--flow');
const batchRows = Number(opt('batch-rows') ?? 0);
const samples = Number(opt('samples') ?? 20);
const report = { root, baseline, checks: [], timings: {}, captures: {} };
const restartFrom = opt('restart-flow') && resolve(base,opt('restart-flow'));
if (restartFrom) assert(dirname(restartFrom)===base && /^desktop-[A-Za-z0-9]+$/.test(basename(restartFrom)), 'Restart only a disposable harness profile');
const profile = join(restartFrom || out, 'profile');
app.setPath('userData', profile);
if (batchRows) {
  const processing = join(profile,'processing');
  mkdirSync(processing,{recursive:true});
  const items = Array.from({length:batchRows},(_,i)=>({
    id:'fixture-'+i, name:'image-'+i+'.dng',path:resolve(fixture || join(out,'fixture.dng')),state:i%17 ? 'success' : 'failed',
    ...(i%17 ? {} : { error:'ENOENT: file not found' }),
  }));
  writeFileSync(join(processing,'tasks.json'),JSON.stringify([{
    id:'fixture-task',name:'Performance fixture',mode:'fixed',spec:{format:'tiff'},state:'completed-with-errors',output:out,items,
  }]));
}
app.on('browser-window-created', (_, win) => {
  win.setSkipTaskbar(true);win.setOpacity(0);
  win.setPosition(-16000, -16000);
  win.webContents.setBackgroundThrottling(false);
  win.setIgnoreMouseEvents(true);
  win.show = () => win.showInactive();
  win.focus = () => {};
});
let saveTo = join(out, 'developed.tif');
dialog.showSaveDialog = async () => ({ canceled:false, filePath:saveTo });
// Only the disposable test profile may bypass the unsaved-project prompt.
const confirmSync = dialog.showMessageBoxSync.bind(dialog);
dialog.showMessageBoxSync = (owner, options) => options?.title === '保留当前创作？' ? 1 : confirmSync(owner, options);
let batchOutput;
const flowInput = opt('flow-dng') ? resolve(opt('flow-dng')) : resolve(fixture || join(out,'fixture.dng'));
dialog.showOpenDialog = async (_owner, options) => ({
  canceled:false, filePaths:options.properties.includes('openDirectory') ? [batchOutput] : [flowInput],
});
const paths = { raw:resolve(fixture || join(out,'fixture.dng')), reference:join(root,'public','fusion','reference.jpg') };
const appMain = import(pathToFileURL(join(root,'desktop','main.mjs')).href);

async function wait(fn, label, timeout = 20000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { if (await fn()) return; await sleep(20); }
  throw Error('Timed out: ' + label);
}
const fn = s => 'document.querySelector(' + JSON.stringify(s) + ')';
const size = values => values.length ? { samples:values, median:[...values].sort((a,b)=>a-b)[Math.floor(values.length*.5)], p95:[...values].sort((a,b)=>a-b)[Math.ceil(values.length*.95)-1] } : null;
const raw = '.raw-editor[open] ';

async function run() {
try {
  await appMain;
  await app.whenReady();
  let win;
  await wait(() => (win = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/index.html'))), 'window');
  const wc = win.webContents;
  const js = (code) => evaluateDesktop(wc,code);
  const until = (code,label,timeout) => wait(() => js(code),label,timeout);
  const click = selector => js('(() => { const el = ' + fn(selector) + '; if (!el || el.disabled) throw Error(' + JSON.stringify(selector) + '); el.focus(); el.click(); })()');
  report.timings.startup = await js(
    "new Promise(resolve=>{const startReady=document.body.dataset.ready==='true';let ready=null,playing=null;function finish(timedOut){clearInterval(timer);clearTimeout(deadline);resolve({startReady,ready,playing,ended:performance.now(),timedOut,paint:performance.getEntriesByType('paint').map(x=>[x.name,x.startTime])});}const timer=setInterval(()=>{const intro=document.querySelector('#startup-intro');if(ready===null&&document.body.dataset.ready==='true')ready=performance.now();if(playing===null&&intro?.dataset.playback==='playing')playing=performance.now();if(!intro&&ready!==null)finish(false);},20);const deadline=setTimeout(()=>finish(true),12000);})",
  );
  await until("document.body.dataset.ready==='true'", 'library');
  report.nativeFocused = win.isFocused();
  if (restartFrom) {
    const previous=JSON.parse(readFileSync(join(restartFrom,'results.json'),'utf8'));
    assert.equal(previous.root,root);
    assert.equal(previous.batch.length,2);
    const tasks=await js("window.paritoneDesktopHost.image({action:'tasks'})");
    for(const {mode,output} of previous.batch) {
      const task=tasks.find(t=>t.mode===mode);
      assert.equal(task?.state,'completed');
      assert.equal(task.items[0].state,'success');
      assert.equal(task.items[0].output,output);
    }
    await click('[data-go=batchTasks]');
    await until("document.querySelectorAll('.batch-task').length===2",'restarted task history');
    report.checks.push('restarted same isolated profile: both task records and output paths restored');
    writeFileSync(join(out,'results.json'),JSON.stringify(report,null,2));
    app.quit();
    return;
  }
  report.timings.home = await js("(async()=>{Object.defineProperty(document,'hasFocus',{configurable:true,value:()=>true});window.dispatchEvent(new Event('focus'));await new Promise(r=>setTimeout(r,4500));const s=window.paritoneDiagnostics.stats().scene;delete document.hasFocus;window.dispatchEvent(new Event('blur'));return {running:s?.running,samples:s?.samples,p95:s?.p95FrameMs};})()");
  if (batchRows) {
    const accepted=await js("window.paritoneDesktopHost.image({action:'tasks'})");
    assert.equal(accepted.length,1);assert.equal(accepted[0].items.length,batchRows);assert.equal(await js("window.paritoneDesktopHost.image({action:'tasks-status'})"),'');
    report.timings.batchPage = await js(`(async()=>{
      const events=[]; const observer=new PerformanceObserver(list=>events.push(...list.getEntries().map(e=>e.duration)));
      observer.observe({entryTypes:['longtask']});
      const nextFrame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
      const wait=async selector=>{const deadline=performance.now()+5000;while(!document.querySelector(selector)){if(performance.now()>deadline)throw Error(selector);await nextFrame();}};
      const measure=async (action,selector)=>{
        const start=await nextFrame();
        action(); await wait(selector);
        const painted=await nextFrame(); await new Promise(r=>setTimeout(r,50));
        return { elapsed:painted-start, longTasks:events.splice(0) };
      };
      const open=await measure(()=>document.querySelector('[data-go=batchTasks]').click(),'.batch-task summary');
      const initialItems=document.querySelectorAll('.batch-item').length;
      const expand=await measure(()=>document.querySelector('.batch-task summary').click(),'.batch-task details[open] .batch-item');
      const page=selector=>document.querySelector('[data-action="batch-page-'+selector+'"]');
      const paged=!!page('next');
      let lastFile=null,returned=null,keyboardFocus=false,detail=false,flip=null;
      if(paged){
        flip=await measure(()=>page('next').click(),'.batch-task ol[start="51"]');
        while(!page('next').disabled){const start=+document.querySelector('.batch-task ol').start;page('next').click();await wait('.batch-task ol[start="'+(start+50)+'"]');}
        lastFile=document.querySelector('.batch-item:last-child .batch-item-name').textContent;
        keyboardFocus=document.activeElement===page('prev');
        while(!page('prev').disabled){const start=+document.querySelector('.batch-task ol').start;page('prev').click();await wait('.batch-task ol[start="'+(start-50)+'"]');}
        returned=document.querySelector('.batch-item-name').textContent;
        const button=document.querySelector('[data-action=batch-tech-detail]');
        button.click();
        detail=button.getAttribute('aria-expanded')==='true' && !document.querySelector('.batch-item-technical').hidden;
      }
      observer.disconnect();
      return {items:document.querySelectorAll('.batch-item').length,total:document.querySelector('.batch-task progress').max,initialItems,open,expand,paged,lastFile,returned,keyboardFocus,detail,flip};
    })()`);
    const page=report.timings.batchPage;
    assert.equal(page.total,batchRows);
    if (page.paged) {
      assert.equal(page.initialItems,0);
      assert.equal(page.items,50);
      assert.equal(page.lastFile,'image-'+(batchRows-1)+'.dng');
      assert.equal(page.returned,'image-0.dng');
      assert(page.keyboardFocus && page.detail);
    } else assert(batchRows<=50 && page.items===batchRows);
    writeFileSync(join(out,'results.json'),JSON.stringify(report,null,2));
    app.quit();
    return;
  }
  await click('[data-action="new"]');
  await until("!!document.querySelector('#source-file')", 'workspace');
  wc.debugger.attach('1.3');
  const file = async (slot, path) => {
    const { root: doc } = await wc.debugger.sendCommand('DOM.getDocument');
    const { nodeId } = await wc.debugger.sendCommand('DOM.querySelector', { nodeId:doc.nodeId, selector:'#'+slot+'-file' });
    await wc.debugger.sendCommand('DOM.setFileInputFiles',{ nodeId, files:[path] });
  };
  await file('source',paths.raw);
  await until("!!document.querySelector('[data-raw-slot=source]:not([hidden])') && !document.querySelector('[data-raw-slot=source]').disabled && window.paritoneDiagnostics.stats().session.source",'RAW import');
  await file('reference',paths.reference);
  await until('window.paritoneDiagnostics.stats().session.reference','reference import');
  await click('[data-raw-slot=source]');
  await until('!!' + fn(raw+'[data-number=exposure]'), 'RAW dialog');
  const current = () => js(fn('#source-image') + '.src');
  const status = () => js(fn(raw+'.raw-status') + '.textContent');
  const change = value => js('(() => {const input=' + fn(raw+'[data-number=exposure]') + ';input.value=' + JSON.stringify(value) + ';input.dispatchEvent(new Event("input",{bubbles:true}));})()');
  const preview = () => js(fn(raw+'.raw-preview') + '.src');
  const result = { preview:[], eventLoop:[], feedback:[] };
  const monitor = monitorEventLoopDelay({ resolution:5 });
  monitor.enable();
  try {
    for(let i=-3;i<samples;i++) {
      const old = await current(), last = await preview();
      monitor.reset();
      const t = performance.now();
      await change(i%2 === 0 ? .2 : .4);
      const feedback = performance.now()-t;
      if (!baseline) assert.match(await status(), /^(等待更新预览|正在显影预览)/);
      if (baseline) await wait(async () => await current() !== old && await status() === '显影预览已就绪','old RAW preview');
      else {
        await wait(async () => await preview() !== last && await status() === '预览已更新，尚未应用','new RAW preview');
        assert.equal(await current(),old);
      }
      if (i>=0) { result.preview.push(performance.now()-t); result.feedback.push(feedback); result.eventLoop.push(monitor.percentile(95)/1e6); }
    }
  } finally { monitor.disable(); }
  report.timings.raw = Object.fromEntries(Object.entries(result).map(([key,value])=>[key,size(value)]));
  const commitSamples = [];
  if (!baseline) {
    const initial = await current();
    await change(.7);
    await until(fn(raw+'[data-cancel]') + '.disabled===false','enable cancellation');
    await click(raw+'[data-cancel]');
    await sleep(300);
    assert.equal(await current(),initial);
    await js('window.paritoneDesktopHost.setInterfaceZoom(100)');
    const record = async (label,w,h) => {
      win.setContentSize(w,h);
      await sleep(250);
      const image=await wc.capturePage();
      const png=image.toPNG();
      writeFileSync(join(out,label+'.png'),png);
      report.captures[label] = await js('({css:[innerWidth,innerHeight],dpr:devicePixelRatio, horizontalOverflow:'+fn(raw+'.raw-controls')+'.scrollWidth>'+fn(raw+'.raw-controls')+'.clientWidth})');
      report.captures[label].client=win.getContentSize();
      report.captures[label].bitmap={width:png.readUInt32BE(16),height:png.readUInt32BE(20)};
      assert.equal(report.captures[label].horizontalOverflow,false);
    };
    await record('raw-normal',1440,900);
    await record('raw-minimum',960,540);
    await click(raw+'.close-button');
    await until("!!document.querySelector('.confirm-dialog[open]')",'discard confirmation');
    await click('.confirm-dialog [value=keep]');
    assert(await js('!!'+fn(raw+'[data-apply]:not(:disabled)')));
    await click(raw+'.close-button');
    await until("!!document.querySelector('.confirm-dialog[open] [value=discard]')",'discard preview dialog');
    await click('.confirm-dialog [value=discard]');
    await until('!'+fn('.raw-editor[open]'),'discard closes');
    assert.equal(await current(),initial);
    assert(await js("document.activeElement?.dataset.rawSlot==='source'"));
    report.checks.push('draft only, cancel, keep/discard, focus restoration');
    await click('[data-raw-slot=source]');
    await until('!!'+fn(raw+'[data-apply]'),'open again');
    for(let i=-3;i<samples;i++) {
      await change(i%2===0 ? .2 : .4);
      const t=performance.now();
      await click(raw+'[data-apply]');
      await wait(async()=>await status()==='显影已应用','commit applied');
      if(i>=0)commitSamples.push(performance.now()-t);
    }
    await click(raw+'.close-button');
    await until('!'+fn('.raw-editor[open]'),'close applied');
    assert.notEqual(await current(),initial);
    report.checks.push('explicit full commit updates underlying photo');
  }
  report.timings.commit = size(commitSamples);
  const film = await js(
    `(async()=>{
      const image=window.paritoneDesktopHost.image;
      const importJpeg=async name=>image({action:'import',bytes:new Uint8Array(await (await fetch('/fusion/'+name+'.jpg')).arrayBuffer()),name:name+'.jpg'});
      const a=await importJpeg('source'),b=await importJpeg('reference');
      const opts={intent:'palette',styleStrength:1,toneStrength:.5,chromaStrength:.6,neutralProtection:.35,warmProtection:0,toneUsesWholeReference:true};
      const fit=(toneStrength,requestId=crypto.randomUUID())=>image({action:'filmcraft-fit',source:a.mediaId,reference:b.mediaId,options:{...opts,toneStrength},requestId});
      const times=[], outputs=[], workerTimes=[];
      const hash=async ({cube,parameters,engine})=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([cube,parameters,engine])))),x=>x.toString(16).padStart(2,'0')).join('');
      for(let i=-3;i<${samples};i++){
        const t=performance.now();
        const result=await fit((i+3)%10/10);
        times.push(performance.now()-t); workerTimes.push(result.processing?.elapsedMs);
        outputs.push(await hash(result));
      }
      const bad=await image({action:'filmcraft-fit',source:'0'.repeat(64),reference:b.mediaId,options:opts,requestId:crypto.randomUUID()}).then(()=>false,()=>true);
      const requestId=crypto.randomUUID();
      const pending=fit(.5,requestId).then(()=>false,()=>true);
      await new Promise(resolve=>setTimeout(resolve,25));
      await image({action:'cancel',requestId});
      const cancelled=await pending;
      const recovered=await hash(await fit(.5));
      return {first:times[0],times:times.slice(3),outputs,workerTimes,bad,cancelled,recovered};
    })()`,
  );
  assert(film.bad && film.cancelled);
  if (film.outputs.length>5) assert.equal(film.recovered,film.outputs[5]);
  report.timings.film = { first:film.first, ...size(film.times), outputHashes:film.outputs, workerTimes:film.workerTimes, recovered:film.recovered };
  if (!baseline) {
    await click('#generate');
    await until('window.paritoneDiagnostics.stats().session.cube && !window.paritoneDiagnostics.stats().session.busy','manual generate');
    report.checks.push('workspace generates using committed RAW');
  }
  if (flow && !baseline) {
    const set = (selector,value) => js(`(() => {
      const el = ${fn(selector)};
      el.value = ${JSON.stringify(value)};
      el.dispatchEvent(new Event('change',{bubbles:true}));
    })()`);
    const photoReady = slot => fn(`[data-raw-slot=${slot}]:not([hidden]):not(:disabled)`);
    const session = () => js('window.paritoneDiagnostics.stats().session');
    const exportRaw = async name => {
      saveTo=join(out,name+'.tif');
      await set('#original-content','develop');
      await set('#original-format','tiff');
      await click('[data-recipe-tab="output"]');
      await click('#open-recipe-original');
      await click('#original-export');
      await wait(async()=> { try { await sharp(saveTo).metadata(); return true; } catch { return false; } },'16-bit TIFF export',40000);
      await until('!'+fn('#original-export')+'.disabled','TIFF export settled');
      const data = readFileSync(saveTo);
      const meta = await sharp(data).metadata();
      assert.equal(meta.depth,'ushort');
      assert(meta.icc?.length,'missing ICC');
      await js(`document.querySelector('#recipe-original').close()`);
      return { width:meta.width,height:meta.height,hash:createHash('sha256').update(data).digest('hex') };
    };
    await click('[data-raw-slot=source]');
    await until('!!'+fn(raw+'[data-apply]'),'reopen after generation');
    const activePhoto=await current();
    await change(.7);
    await click(raw+'[data-apply]');
    await sleep(100);
    await click(raw+'[data-cancel]');
    await until('!!'+fn(raw+'[data-apply]:not(:disabled)'),'full commit cancelled');
    assert.equal(await current(),activePhoto);
    assert((await session()).cube);
    await click(raw+'.close-button');
    await until("!!document.querySelector('.confirm-dialog[open] [value=discard]')",'discard cancelled RAW edit dialog');
    await click('.confirm-dialog [value=discard]');
    await until('!'+fn('.raw-editor[open]'),'discard cancelled commit draft');
    const verifyHistory = async (action,expected) => {
      const previous = await current();
      await click(`[data-tool=${action}]`);
      await until(`${fn('#source-image')}.src !== ${JSON.stringify(previous)} && !!${photoReady('source')}`, action+' RAW',40000);
      await click('[data-raw-slot=source]');
      await until('!!'+fn(raw+'[data-number=exposure]'),action+' editor');
      assert.equal(await js(fn(raw+'[data-number=exposure]')+'.value'),expected);
      await click(raw+'.close-button');
      await until('!'+fn('.raw-editor[open]'),action+' close');
    };
    const latest=(samples-1)%2===0 ? '0.2' : '0.4';
    await verifyHistory('undo',latest==='0.2' ? '0.4' : '0.2');
    await verifyHistory('redo',latest);
    await file('reference',flowInput);
    await until('!!'+photoReady('reference'),'RAW reference import',40000);
    await click('[data-raw-slot=reference]');
    await until('!!'+fn(raw+'[data-apply]'),'reference editor');
    const refBefore=await js(fn('#reference-image')+'.src');
    await change(.3);
    await wait(async()=>await status()==='预览已更新，尚未应用','reference preview');
    assert.equal(await js(fn('#reference-image')+'.src'),refBefore);
    await click(raw+'[data-apply]');
    await wait(async()=>await status()==='显影已应用','reference commit',40000);
    assert.notEqual(await js(fn('#reference-image')+'.src'),refBefore);
    await click(raw+'.close-button');
    await until('!'+fn('.raw-editor[open]'),'reference close');
    const exported=await exportRaw('before-reopen');
    await click('#generate');
    await until('window.paritoneDiagnostics.stats().session.cube && !window.paritoneDiagnostics.stats().session.busy && !window.paritoneDiagnostics.stats().session.error','regenerate with both RAWs',40000);
    await click('#save-project');
    await wait(async()=>{const s=await session();return s.id && !s.dirty;},'project saved',40000);
    const id=(await session()).id;
    const library='.app-header [data-go="projectLibrary"]';
    const card=`.project-cover[data-open="${id}"]`;
    await click(library);
    await until('!!'+fn(card),'saved RAW project in library');
    await click(card);
    await until('!!'+photoReady('source')+' && !!'+photoReady('reference'),'both RAWs restored',40000);
    assert.deepEqual(await exportRaw('after-reopen'),exported);
    report.checks.push('cancel active full commit, undo/redo, RAW reference, 16-bit ICC TIFF readback, identical export after project reopen');
    report.rawExport=exported;
    await click(library);
    const batchButton=`button[data-batch="${id}"]`;
    await until('!!'+fn(batchButton+':not(:disabled)'),'batch action ready');
    await click(batchButton);
    await until('!!'+fn('#batch-create:not(:disabled)'),'batch form eligible');
    report.batch=[];
    const taskList=()=>js("window.paritoneDesktopHost.image({action:'tasks'})");
    for (const mode of ['fixed','refit']) {
      batchOutput=join(out,'batch-'+mode);
      mkdirSync(batchOutput);
      await set('#batch-mode',mode);
      await set('#batch-format','tiff');
      await click('#batch-create');
      let task;
      await wait(async()=>{task=(await taskList()).find(t=>t.mode===mode);return task;},'create '+mode);
      await click(`[data-action=batch-resume][data-id="${task.id}"]`);
      await wait(async()=>{task=(await taskList()).find(t=>t.mode===mode);return task?.state.startsWith('completed');},'complete '+mode,40000);
      assert.equal(task.state,'completed',JSON.stringify(task.items));
      const m=await sharp(task.items[0].output).metadata();
      assert.equal(m.depth,'ushort');
      report.batch.push({mode,state:task.state,output:task.items[0].output,dimensions:[m.width,m.height]});
    }
    report.checks.push('fixed LUT and default refit batch on RAW, 16-bit TIFF readback');
  }
  writeFileSync(join(out,'results.json'),JSON.stringify(report,null,2));
  console.log(out, JSON.stringify(report.timings));
  wc.debugger.detach();
  app.quit();
} catch (error) {
  report.error = String(error.stack);
  writeFileSync(join(out,'results.json'),JSON.stringify(report,null,2));
  console.error(out, error);
  app.exit(1);
}
}
const watchdog=setTimeout(()=>{
  report.error='Main-process watchdog expired';
  writeFileSync(join(out,'results.json'),JSON.stringify(report,null,2));
  app.exit(1);
},Math.max(90_000,(samples+3)*12_000));
void run().finally(()=>clearTimeout(watchdog));
import {evaluateDesktop} from './lib/desktop-probe.mjs';
