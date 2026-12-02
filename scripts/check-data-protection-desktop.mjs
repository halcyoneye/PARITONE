// Real Electron, IPC, utility workers and IndexedDB. Only pickers and the
// previously interrupted ledger are fixtures. No user profile is opened.
import assert from 'node:assert/strict';
import { app, BrowserWindow, dialog } from 'electron';
import { mkdtemp, mkdir, readFile, writeFile, readdir } from 'node:fs/promises';
import { join, dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { build } from 'esbuild';
import sharp from 'sharp';

const stage=resolve(process.env.PARITONE_RECIPE_STAGE ?? '');
assert.equal(dirname(stage),resolve(import.meta.dirname,'../.build'));
const moduleAt = file => import(pathToFileURL(join(stage,'desktop',file)).href);
const profile=await mkdtemp(join(stage,'protection-profile-'));
app.setPath('userData',profile); app.setPath('sessionData',profile);
process.env.PARITONE_LOCAL_TYPOGRAPHY='0';
app.on('browser-window-created',(_,w)=>{
  w.setSkipTaskbar(true); w.setOpacity(0); w.setIgnoreMouseEvents(true);
  w.setPosition(-16000,-16000); w.show=()=>w.showInactive(); w.focus=()=>{};
});
const report={profile,electron:process.versions.electron,checks:[]};
const processing=join(profile,'processing'), dest=join(profile,'output'), file=join(profile,'source.png');
const {digest}=await moduleAt('task-ledger.mjs');
const {processingIdentity,taskRecipeHash}=await moduleAt('processing-identity.mjs');
const {rawIdentity}=await moduleAt('raw-service.mjs');
const {identityLut,toCube}=await moduleAt('generated/color-engine.mjs');
const input=await sharp({create:{width:64,height:64,channels:3,background:'#9a7854'}}).png().toBuffer();
await mkdir(processing); await mkdir(dest); await writeFile(file,input);
const base={path:file,name:'source.png',fingerprint:{hash:digest(input)}};
const cube=toCube(identityLut(2),'Fixture');
const fixed={id:'interrupted',name:'中断任务',mode:'fixed',spec:{format:'png'},output:dest,
  cube,reference:'f'.repeat(64),options:{},recipe:{engineVersion:4,cubeVersion:2,colorSpace:'srgb'},
  processorFingerprint:(await processingIdentity()).fingerprint,taskVersion:2,
  raw:{componentFingerprint:(await rawIdentity()).fingerprint},state:'running',items:[]};
fixed.recipeHash=taskRecipeHash(fixed);
const old=join(dest,'changed.png'), receipt=join(processing,'previous-receipt.json');
await writeFile(old,'external modification');
await writeFile(receipt,JSON.stringify({inputHash:base.fingerprint.hash,context:fixed.recipeHash,outputHash:digest(input)}));
fixed.items.push({...base,id:'modified',state:'success',output:old,receipt},
  {...base,id:'unfinished',state:'running',output:join(dest,'missing.png')});
await writeFile(join(processing,'tasks.json'),JSON.stringify([fixed,{...fixed,id:'old-processor',taskVersion:1,processorFingerprint:'0'.repeat(64),state:'paused'}, {id:'bad',items:[null]}]));
dialog.showOpenDialog=async(_w,o)=>({canceled:false,filePaths:[o.properties.includes('openDirectory')?dest:file]});
const until=async f=>{const end=Date.now()+45000;do{const v=await f();if(v)return v;await sleep(40);}while(Date.now()<end);throw Error('Timed out: '+String(f));};
await moduleAt('main.mjs');
void app.whenReady().then(async()=>{
  try {
    const w=await until(()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL()==='app://paritone/index.html'));
    const js=s=>w.webContents.executeJavaScript(s);
    await until(()=>js(`document.body.dataset.ready==='true' && !!window.paritoneDesktopHost?.image`));
    const ipc=p=>js(`window.paritoneDesktopHost.image(${JSON.stringify(p)})`);
    const snapshot=async id=>(await ipc({action:'tasks'})).find(t=>t.id===id);
    const run=async id=>{await ipc({action:'batch-resume',id});return until(async()=>{const t=await snapshot(id);return t.state.startsWith('completed') && t;});};
    const t=await snapshot(fixed.id);
    assert.equal(t.state,'paused');assert.deepEqual(t.items.map(i=>i.state),['conflict','waiting']);
    assert.match(await ipc({action:'tasks-status'}),/损坏/);
    const imported=await js(`window.paritoneDesktopHost.image({action:'import',name:'ref.png',bytes:Uint8Array.fromBase64('${input.toString('base64')}')}).then(x=>x.mediaId)`);
    assert.equal(imported,base.fingerprint.hash);
    const oldBook=await readFile(join(processing,'tasks.json'));const oldReceipt=await readFile(receipt);
    await assert.rejects(ipc({action:'batch-resume',id:'old-processor'}),/实现已变/);assert.equal((await snapshot('old-processor')).state,'paused');assert.deepEqual(await readFile(receipt),oldReceipt);assert.deepEqual(await readFile(join(processing,'tasks.json')),oldBook);
    report.checks.push('Incompatible task refused; old ledger, output and receipt preserved.');
    const done=await run(fixed.id);assert.equal(done.state,'completed-with-errors');
    assert.deepEqual(done.items.map(i=>i.state),['conflict','success']);
    assert.equal(await readFile(old,'utf8'),'external modification');
    assert.equal((await sharp(done.items[1].output).metadata()).width,64);
    report.checks.push('Interrupted ledger: quarantined invalid sibling; imported photo; fixed LUT ignored missing legacy reference; modified output preserved and remaining row rendered.');
    await ipc({action:'batch-retry-copy',id:t.id,itemId:'modified'});
    const copied=await run(t.id);assert.equal(copied.state,'completed');assert.notEqual(copied.items[0].output,old);
    assert.equal(await readFile(old,'utf8'),'external modification');
    report.checks.push('Explicit retry produced another name and left modified file intact.');
    const refit=(await ipc({action:'batch-create',name:'refit',mode:'refit',format:'png',cube,reference:imported,
      options:{toneStrength:.5,chromaStrength:.6,neutralProtection:.35,warmProtection:0,styleStrength:1,intent:'natural'},recipe:{engineVersion:4}})).at(-1);
    const grouped=await run(refit.id);assert.equal(grouped.state,'completed',grouped.items[0].error);
    const photo=grouped.items[0].output;assert.ok((await readFile(photo+'.cube','utf8')).includes('LUT_3D_SIZE'));
    assert.ok(JSON.parse(await readFile(photo+'.json','utf8')).recipe);
    await writeFile(photo+'.cube','external cube');
    assert.equal((await run(refit.id)).items[0].state,'conflict');
    assert.equal(await readFile(photo+'.cube','utf8'),'external cube');
    assert.ok(!(await readdir(dest)).some(n=>n.endsWith('.partial')));
    report.checks.push('Real refit produced a decodable photo, Cube and JSON; changed Cube became a conflict.');
    const {filmCraftIdentity,filmCraftExecutable}=await moduleAt('filmcraft-fit.mjs');const engine=await filmCraftIdentity(filmCraftExecutable());
    const fc=(await ipc({action:'batch-create',name:'FilmCraft',mode:'refit',format:'png',cube,matchEngine:'filmcraft',reference:imported,recipe:{resultEngine:engine},options:{toneStrength:.5,chromaStrength:.6,neutralProtection:.35,warmProtection:0,styleStrength:1,intent:'natural',toneUsesWholeReference:true}}))[0];
    const filmDone=await run(fc.id);assert.equal(filmDone.state,'completed',filmDone.items[0].error);const fcOutput=filmDone.items[0].output;assert.equal((await sharp(fcOutput).metadata()).width,64);assert.equal(JSON.parse(await readFile(fcOutput+'.json')).recipe.resultEngine.componentFingerprint,engine.componentFingerprint);
    report.checks.push('Native FilmCraft refit batch rendered photo and sidecars with verified engine provenance.');
    await js("document.querySelector('[data-go=batchTasks]').click()");const row='[data-task="'+refit.id+'"]';const sel=part=>JSON.stringify(row+' '+part);
    await until(()=>js('!!document.querySelector('+sel('summary')+')'));await js('document.querySelector('+sel('summary')+').click()');await until(()=>js('!!document.querySelector('+sel('[data-action=batch-tech-detail]')+')'));await js('(()=>{const b=document.querySelector('+sel('[data-action=batch-tech-detail]')+');b.focus();b.click()})()');
    const realSend=w.webContents.send.bind(w.webContents);let dropped=0;w.webContents.send=(ch,...args)=>{if(ch==='paritone:tasks' && !dropped){dropped++;return;}return realSend(ch,...args);};
    try{await run(fc.id);await until(()=>js('document.querySelector('+JSON.stringify('[data-task="'+fc.id+'"] header')+').innerText.includes("完成")'));await until(()=>js('document.activeElement?.dataset.action==="batch-tech-detail" && document.activeElement?.getAttribute("aria-expanded")==="true" && !!document.querySelector('+sel('details[open]')+')'));assert.equal(dropped,1);}finally{w.webContents.send=realSend;}
    report.checks.push('Dropped one revision during another task; history refetched, expanded technical detail and keyboard focus preserved.');
    const repo=(await build({entryPoints:[join(stage,'src/core/project-repository.ts')],bundle:true,write:false,format:'iife',globalName:'RepairRepository'})).outputFiles[0].text;
    const summaries=await js(`(async()=>{${repo};const r=RepairRepository;
      const row={id:'collision',name:'origin',createdAt:1,updatedAt:1,mode:'managed',source:{name:'photo',width:1,height:1,blob:new Blob(['old'])},reference:null,lut:'cube',preview:null,parameters:{toneStrength:.5,chromaStrength:.6,neutralProtection:.35}};
      await r.saveProject(row);await r.removeProject(row.id);
      await r.saveProject({...row,name:'current',resultStale:true,source:{...row.source,blob:new Blob(['new'])}});
      await r.restoreProject(row.id);const all=await r.allSummaries();const result=[];for(const s of all)result.push({name:s.name,bytes:await (await r.loadProject(s.id)).source.blob.text(),stale:s.resultStale});return result;})()`);
    assert.equal(summaries.find(s=>s.name==='current').bytes,'new');
    assert.equal(summaries.find(s=>s.name.includes('恢复副本')).bytes,'old');
    await js(`document.querySelector('.app-header [data-go="projectLibrary"]').click()`);
    await until(()=>js(`document.querySelector('[data-project="collision"] [data-batch]')?.disabled && document.querySelector('[data-project="collision"] .project-status').textContent.includes('结果待更新')`));
    report.checks.push('IndexedDB same-ID restore kept both versions and distinct bytes; stale card marked and batch disabled.');
  } catch(e) { report.error=e.stack;console.error(e); }
  finally {await writeFile(join(stage,'protection-desktop.json'),JSON.stringify(report,null,2));app.exit(report.error?1:0);}
});
