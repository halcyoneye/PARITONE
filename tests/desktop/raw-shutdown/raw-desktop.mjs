import {app,BrowserWindow,utilityProcess,dialog} from 'electron';
import assert from 'node:assert/strict';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {writeFileSync} from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';
const stage=resolve(process.env.PARITONE_STAGE),profile=process.env.TEST_PROFILE,mode=process.env.TEST_RAW_MODE;
app.setPath('userData',profile);app.setPath('sessionData',profile);
let child, ids, start,closedAt;
const fork=utilityProcess.fork.bind(utilityProcess);
utilityProcess.fork=(file,args,options)=>{
 if(!file.endsWith('raw-worker.mjs'))return fork(file,args,options);
 child=mode==='idle'?fork(file,args,options):fork(fileURLToPath(new URL('./raw-fixture.mjs',import.meta.url)),[args[0],args[1],args[2]||'',mode,process.env.TEST_NODE],options);
 child.on('message',m=>{if(m.helperPid)ids=[m.workerPid,m.helperPid];});
 child.on('exit',()=>{closedAt=performance.now();});return child;
};
app.on('browser-window-created',(_,w)=>{w.setSkipTaskbar(true);w.setOpacity(0);w.setIgnoreMouseEvents(true);w.setPosition(-16000,-16000);w.show=()=>w.showInactive();w.focus=()=>{};});
const wait=async(fn)=>{for(let i=0;i<500;i++){if(await fn())return;await sleep(40);}throw Error('timeout '+fn);};
const before=!!process.env.PARITONE_BEFORE;
const timeout=setTimeout(()=>app.exit(2),60000);
await import(pathToFileURL(join(stage,'desktop/main.mjs')).href);
app.once('will-quit',()=>{
 const ms=performance.now()-start;writeFileSync(join(profile,'result-'+mode+'.json'),JSON.stringify({mode,ids,ms,exitEventMs:closedAt-start,before}));clearTimeout(timeout);
});
app.whenReady().then(async()=>{try{
 let w;await wait(()=>w=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL()==='app://paritone/index.html'));
 const js=s=>w.webContents.executeJavaScript(s);
 await wait(()=>js('document.body.dataset.ready==="true"'));
 const ledger=await js(`window.paritoneDesktopHost.image({action:'task-summaries'})`);assert.equal(ledger.tasks[0].id,'kept');assert.equal(ledger.error,'');
 if(mode==='restart'){
   await js(`document.querySelector('[data-action="new"]').click()`);
   await wait(()=>js(`!!document.querySelector('.workspace') || !!document.querySelector('#generate')`));
 }else{
   const req=`window.paritoneDesktopHost.image({action:'raw-preview',mediaId:'${'0'.repeat(64)}',requestId:'check'})`;
   if(mode==='idle'){await js(req+'.then(()=>null,()=>null)');assert(child.pid);ids=[child.pid];}
   else{await js('void '+req+'.catch(()=>{})');await wait(()=>ids);}
   // A quit request with a live, vetoing window must not cancel the worker.
   let asked=false;
   if(before)dialog.showMessageBoxSync=()=>{asked=true;return 0;};
   else w.webContents.once('will-prevent-unload',()=>{asked=true;});
   await js(`window.addEventListener('beforeunload',e=>{e.preventDefault();e.returnValue=false;})`);
   app.quit();await wait(()=>asked);assert(!w.isDestroyed());assert(!closedAt);
 }
 start=performance.now();w.destroy();
 if(before)setTimeout(()=>{assert(!closedAt);console.log('BASELINE: still waiting after 5500ms; releasing test fixture');child.postMessage({action:'test-release'});},5500);
}catch(e){console.error(e);child?.postMessage({action:'test-release'});app.exit(1);}});
