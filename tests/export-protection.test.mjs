import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { EventEmitter } from 'node:events';
import { registerHooks } from 'node:module';
import sharp from 'sharp';
import { build } from 'esbuild';
import { ownedStage } from '../desktop/output-group.mjs';

// Exercise the production colour source without requiring a prior desktop build.
const color=(await build({entryPoints:[fileURLToPath(new URL('../src/core/color/match.ts',import.meta.url))],bundle:true,write:false,format:'esm'})).outputFiles[0].contents;
const colorUrl='data:text/javascript;base64,'+Buffer.from(color).toString('base64');
const colorHook=registerHooks({resolve:(s,c,next)=>s==='./generated/color-engine.mjs'?{url:colorUrl,shortCircuit:true}:next(s,c)});
test.after(()=>colorHook.deregister());

test('TIFF retains all 256 straight opacity levels of an 8-bit RGBA image', async () => {
  const {render}=await import('../desktop/image-processing.mjs');
  const dir=await mkdtemp(join(tmpdir(),'paritone-opacity-'));
  const rgba=Buffer.from(Array.from({length:256},(_,a)=>[79,123,231,a]).flat());
  const errors=[];
  for(const profile of ['untagged','srgb','p3']) {
    const file=join(dir,profile+'.png');
    let png=sharp(rgba,{raw:{width:256,height:1,channels:4}});
    if(profile!=='untagged') png=png.withIccProfile(profile);
    await png.png().toFile(file);
    const {bytes}=await render(file,'',{format:'tiff',developOnly:true});
    const meta=await sharp(bytes).metadata();assert.equal(meta.bitsPerSample,16);assert.equal(meta.channels,4);
    const decoded=await sharp(bytes,{ignoreIcc:true}).toColourspace('rgb16').raw({depth:'ushort'}).toBuffer();
    let max=0;for(let a=0;a<256;a++)max=Math.max(max,Math.abs(decoded.readUInt16LE((a*4+3)*2)-a*257));
    if(max>1)errors.push({profile,max});
  }
  assert.deepEqual(errors,[]);
});

test('export does not touch the neighbouring partial file', async () => {
  const { render } = await import('../desktop/image-processing.mjs');
  const dir = await mkdtemp(join(tmpdir(),'paritone-export-test-'));
  const input = join(dir,'input.png'), output = join(dir,'output.png');
  await sharp({create:{width:2,height:2,channels:3,background:'#123456'}}).png().toFile(input);
  await writeFile(output+'.partial','independent');
  await render(input,'',{format:'png',developOnly:true,output,overwrite:true});
  assert.equal(await readFile(output+'.partial','utf8'),'independent');
});

test('host cleans its stage on worker failure and cancellation; refit failure publishes no sidecars', async () => {
  const dir=await mkdtemp(join(tmpdir(),'paritone-host-output-')), output=join(dir,'result.png');
  const dest=join(dir,'batch');await mkdir(dest);
  const image=join(dir,'source.png');await sharp({create:{width:8,height:8,channels:3,background:'#889988'}}).png().toFile(image);
  const app=new EventEmitter();app.getPath=()=>dir;
  const frame={url:'app://paritone/index.html'},event={senderFrame:frame,sender:{mainFrame:frame}};
  let handler,mode='fail',signalStarted;
  const host={app,ipcMain:{handle:(_n,f)=>{handler=f;}},dialog:{showSaveDialog:async()=>({filePath:output}),
    showOpenDialog:async(_w,o)=>({filePaths:[o.properties.includes('openDirectory')?dest:image]})},BrowserWindow:{getAllWindows:()=>[],fromWebContents:()=>({})},utilityProcess:{fork:()=>{
      const w=new EventEmitter();w.kill=()=>setImmediate(()=>w.emit('exit'));
      w.postMessage=m=>setImmediate(async()=>{
        if(m.action==='fit'){w.emit('message',{ok:true,value:{cube:'fixture',parameters:{}}});return;}
        if(m.action==='analysis'){w.emit('message',{ok:true,value:{}});return;}
        await writeFile(await ownedStage(m.spec.output,m.spec.stage),'incomplete bytes');
        if(mode==='cancel')signalStarted();else w.emit('message',{ok:false,error:'injected render failure'});
      });return w;
    }}};
  globalThis.__outputFaultHost=host;
  const mock=text=>'data:text/javascript,'+encodeURIComponent(text);
  const electron=mock('export const {app,ipcMain,utilityProcess,dialog,BrowserWindow}=globalThis.__outputFaultHost');
  // Isolate file/worker lifecycle from native binary availability; the real
  // fingerprint gates are tested separately and in the real Electron run.
  const ident=mock("export const processingIdentity=async()=>({fingerprint:'test'}),taskRecipe=()=>({}),taskRecipeHash=()=>'test',assertTaskImplementation=()=>{};");
  const raw=mock("export const rawExecutable=()=>'',rawIdentity=async()=>({fingerprint:'test'}),couldBeRaw=async()=>false;");
  const substitutes={'electron':electron,'./processing-identity.mjs':ident,'./raw-service.mjs':raw};
  const hook=registerHooks({resolve:(s,c,next)=>(s==='electron'||c.parentURL?.includes('image-service.mjs?fault')||c.parentURL?.endsWith('/raw-identity-lease.mjs')) && substitutes[s]?{url:substitutes[s],shortCircuit:true}:next(s,c)});
  try {
    await (await import('../desktop/image-service.mjs?fault')).installImageService().ready;
    const ipc=p=>handler(event,p);const {mediaId}=await ipc({action:'import',bytes:await readFile(image),name:'source.png'});
    await writeFile(output,'chosen original');await writeFile(output+'.partial','independent');
    for(mode of ['fail','cancel']){
      const started=new Promise(resolve=>{signalStarted=resolve;});
      const exported=ipc({action:'export',requestId:mode,mediaId,format:'png',cube:'fixture'});
      const failed=assert.rejects(exported,/failure|取消/);
      if(mode==='cancel'){await started;await ipc({action:'cancel',requestId:mode});}await failed;
      assert.equal(await readFile(output,'utf8'),'chosen original');assert.equal(await readFile(output+'.partial','utf8'),'independent');
      assert.ok(!(await readdir(dir)).some(n=>n.startsWith('.paritone-')));
    }
    mode='fail';const id=(await ipc({action:'batch-create',mode:'refit',format:'png',reference:mediaId,cube:'fixture',recipe:{}})).at(-1).id;
    await ipc({action:'batch-resume',id});
    for(let n=0;n<300;n++){if((await ipc({action:'tasks'})).at(-1).state==='completed-with-errors')break;await new Promise(r=>setTimeout(r,10));}
    const item=(await ipc({action:'tasks'})).at(-1).items[0];assert.match(item.error,/injected render failure/);
    assert.deepEqual(await readdir(dest),[]);
  } finally {hook.deregister();}
});

test('quit before ledger load preserves the original bytes', async () => {
  const profile = await mkdtemp(join(tmpdir(),'paritone-quit-test-'));
  await mkdir(join(profile,'processing'));
  const path = join(profile,'processing','tasks.json'), original='[{"id":"old-job","state":"paused","items":[]}]';
  await writeFile(path,original);
  const app = new EventEmitter(); app.getPath=()=>profile; app.quit=()=>app.emit('will-quit');
  globalThis.__testHost={app,ipcMain:{handle(){}},utilityProcess:{},dialog:{},BrowserWindow:{getAllWindows:()=>[]}};
  const url='data:text/javascript,'+encodeURIComponent('export const {app,ipcMain,utilityProcess,dialog,BrowserWindow}=globalThis.__testHost');
  const hook=registerHooks({resolve:(s,c,next)=>s==='electron'?{url,shortCircuit:true}:next(s,c)});
  try {
    const { installImageService }=await import('../desktop/image-service.mjs');
    const service=installImageService(); app.emit('before-quit',{preventDefault(){}});
    await service.ready;
    assert.equal(await readFile(path,'utf8'),original);
  } finally {hook.deregister();}
});

test('normal shutdown does not rewrite an unchanged ledger; unreadable ledger disables batch writes only', async () => {
  const app=new EventEmitter(); let dir, handler;
  app.getPath=()=>dir; app.quit=()=>app.emit('will-quit');
  const host={app,ipcMain:{handle:(_n,f)=>{handler=f;}},dialog:{},BrowserWindow:{getAllWindows:()=>[],fromWebContents:()=>({})},
    utilityProcess:{fork:()=>{const worker=new EventEmitter();worker.kill=()=>{};worker.postMessage=()=>setImmediate(()=>worker.emit('message',{ok:true,value:{width:1}}));return worker;}}};
  globalThis.__ledgerIo=host;
  const url='data:text/javascript,'+encodeURIComponent('export const {app,ipcMain,utilityProcess,dialog,BrowserWindow}=globalThis.__ledgerIo');
  const hook=registerHooks({resolve:(s,c,next)=>s==='electron'?{url,shortCircuit:true}:next(s,c)});
  const frame={url:'app://paritone/index.html'},ipc=p=>handler({senderFrame:frame,sender:{mainFrame:frame}},p);
  try {
    const {installImageService}=await import('../desktop/image-service.mjs?io');
    for (const ioFail of [false,true]) {
      app.removeAllListeners(); dir=await mkdtemp(join(tmpdir(),'paritone-ledger-io-'));
      const root=join(dir,'processing'),path=join(root,'tasks.json');await mkdir(root);
      const bytes='[\n  {"id":"job", "state":"paused", "mode":"fixed", "spec":{"format":"png"}, "output":"dir", "items":[]}\n]';
      if(ioFail) await mkdir(path); else await writeFile(path,bytes);
      await installImageService().ready;
      if(ioFail){assert.match(await ipc({action:'tasks-status'}),/无法读取/);assert.deepEqual(await ipc({action:'tasks'}),[]);
        await assert.rejects(ipc({action:'batch-create'}),/无法读取/);
        const b=await sharp({create:{width:1,height:1,channels:3,background:'white'}}).png().toBuffer();
        assert.ok((await ipc({action:'import',bytes:b,name:'ok.png'})).mediaId);
      }
      app.emit('will-quit');
      if(ioFail) assert.deepEqual(await readdir(path),[]); else assert.equal(await readFile(path,'utf8'),bytes);
    }
  } finally {hook.deregister();}
});
