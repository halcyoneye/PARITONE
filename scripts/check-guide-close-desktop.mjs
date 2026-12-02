import assert from 'node:assert/strict';
import {app, BrowserWindow, dialog} from 'electron';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {writeFileSync} from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';
import sharp from 'sharp';

const [root,profile,scenario]=process.argv.slice(2);
app.setPath('userData',resolve(profile));
app.setPath('sessionData',resolve(profile));
process.env.PARITONE_LOCAL_TYPOGRAPHY='0';
app.on('browser-window-created',(_,w)=>{
  w.setSkipTaskbar(true);w.setOpacity(0);w.setIgnoreMouseEvents(true);w.setPosition(-16000,-16000);
  w.show=()=>w.showInactive();w.focus=()=>{};
});
const prompts=[];
let choose=()=>0, verified=false;
dialog.showMessageBox=async(w,o)=>{prompts.push(o);return {response:await choose(w,o)};};
const log=()=>writeFileSync(join(profile,`${scenario}.json`),JSON.stringify({scenario,prompts:prompts.map(o=>o.message),verified},null,2));
app.on('will-quit',log);
const timer=setTimeout(()=>{log();app.exit(2);},50000);
async function until(fn){for(let i=0;i<440;i++){const v=await fn();if(v)return v;await sleep(50);}throw Error(`Timeout: ${fn}`);}
await import(pathToFileURL(join(resolve(root),'desktop','main.mjs')).href);
void app.whenReady().then(async()=>{try{
  const w=await until(()=>BrowserWindow.getAllWindows().find(x=>x.webContents.getURL()==='app://paritone/index.html'));
  const js=s=>w.webContents.executeJavaScript(s);
  if(scenario.startsWith('restart-')){
    const result=await until(()=>js(`document.querySelector('dialog[open]')?.innerText.includes('恢复上次创作')?'draft':document.body.dataset.ready==='true'?'ready':null`));
    assert.equal(result,scenario==='restart-discard'?'ready':'draft');
    verified=true;log();clearTimeout(timer);app.exit(0);return;
  }
  await until(()=>js('document.body.dataset.ready==="true"'));
  await js(`document.querySelector('.app-header [data-action="new"]').click()`);
  await until(()=>js(`!!document.querySelector('#reference-file')`));
  const png=await sharp({create:{width:32,height:32,channels:3,background:'red'}}).png().toBuffer();
  const load=`(()=>{const d=new DataTransfer();d.items.add(new File([Uint8Array.fromBase64('${png.toString('base64')}')],'test.png'));const b=document.querySelector('#reference-file');b.files=d.files;b.dispatchEvent(new Event('change'));})()`;
  await js(load);
  await until(()=>js('window.paritoneDiagnostics.stats().session.reference && window.paritoneDiagnostics.stats().session.dirty'));
  if(scenario==='discard'||scenario==='keep'){
    choose=()=>scenario==='discard'?2:1;
    verified=true;
    w.close();
    await until(()=>w.isDestroyed());
    clearTimeout(timer);return;
  }
  const count=()=>prompts.length;
  // Exercise cancellation via the real application quit path.
  app.quit();await until(()=>count()===1);assert(!w.isDestroyed());
  // Persist a draft via a separate guide-window close, without a main-window prompt.
  await js('window.paritoneDesktopHost.guide.open()');
  const g=await until(()=>BrowserWindow.getAllWindows().find(x=>x!==w&&x.webContents.getURL().endsWith('/guide.html')));
  g.close();await until(()=>g.isDestroyed());assert.equal(count(),1);
  await js(`void (window.origPut=IDBObjectStore.prototype.put);void (IDBObjectStore.prototype.put=function(...args){if(this.name==='drafts')throw Error('injected draft save failure');return window.origPut.apply(this,args)})`);
  choose=(_w,o)=>o.type==='question'?1:0;
  w.close();await until(()=>count()===3);assert.match(prompts.at(-1).message,/保存草稿失败/);assert(!w.isDestroyed());
  await js('void (IDBObjectStore.prototype.put=window.origPut)');
  await js(`void (window.origDelete=IDBObjectStore.prototype.delete);void (IDBObjectStore.prototype.delete=function(...args){if(this.name==='drafts')throw Error('injected draft deletion failure');return window.origDelete.apply(this,args)})`);
  choose=(_w,o)=>o.type==='question'?2:0;
  w.close();await until(()=>count()===5);assert.match(prompts.at(-1).message,/清理草稿失败/);assert(!w.isDestroyed());
  // Drop just the discard request. The timeout must not authorize closing or deleting.
  await js('void (IDBObjectStore.prototype.delete=window.origDelete)');
  const send=w.webContents.send.bind(w.webContents);
  w.webContents.send=(channel,...args)=>{if(channel!=='paritone:guide-flush'||args[0].action!=='discard')send(channel,...args);};
  w.close();await until(()=>count()===7);assert.match(prompts.at(-1).message,/清理草稿未及时/);assert(!w.isDestroyed());
  w.webContents.send=send;
  choose=(_w,o)=>o.type==='question'?2:0;
  verified=true;w.close();await until(()=>w.isDestroyed());clearTimeout(timer);
}catch(error){console.error(error);verified=false;log();clearTimeout(timer);app.exit(1);}});
