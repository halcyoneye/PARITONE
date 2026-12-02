// Run with Electron, not Node. Each run uses an isolated profile and inactive window.
import { app, BrowserWindow } from 'electron';
import { join } from 'node:path';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
const base=fileURLToPath(new URL('../.build/intro-motion/', import.meta.url));
mkdirSync(base,{recursive:true});
const output=mkdtempSync(join(base,'sample-'));
app.setPath('userData',join(output,'profile'));
app.on('browser-window-created',(_,win)=>{win.setSkipTaskbar(true);win.show=()=>win.showInactive();win.focus=()=>{};});
await import('../desktop/main.mjs');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const measure=`new Promise((resolve,reject)=>{
  let last=null,gaps=[],start=0;const timeout=setTimeout(()=>reject(Error('No complete intro')),12000);
  function tick(t){const el=document.querySelector('#startup-intro');
    if(el?.dataset.playback==='playing'){if(last!==null)gaps.push(t-last);else start=t;last=t;}
    if(!el&&last!==null){clearTimeout(timeout);gaps.sort((a,b)=>a-b);resolve({n:gaps.length,duration:last-start,p95:gaps[Math.floor(gaps.length*.95)],max:gaps.at(-1),over50:gaps.filter(x=>x>50).length,css:[innerWidth,innerHeight],dpr:devicePixelRatio});return;}
    requestAnimationFrame(tick);
  }requestAnimationFrame(tick);
})`;
app.whenReady().then(async()=>{
  let win; for(let i=0;i<400&&!win;i++){win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/index.html'));if(!win)await sleep(20);}
  assert.ok(win);const wc=win.webContents;
  const js=s=>wc.executeJavaScript(s);
  const reload=async()=>{const done=new Promise(r=>wc.once('dom-ready',r));wc.reload();await done;};
  async function waitJS(s){for(let i=0;i<350;i++){if(await js(s))return;await sleep(25);}throw Error(s);}
  const rows=[];
  await waitJS('document.body?.dataset.ready==="true" && !document.querySelector("#startup-intro")');
  win.setContentSize(1280,720);
  for(let i=0;i<3;i++){await reload();rows.push(await js(measure));}
  writeFileSync(join(output,'timings.json'),JSON.stringify(rows,null,2));
  await js(`localStorage.setItem('paritone-settings', JSON.stringify({colorTheme:'dark',reduced:false}))`);
  win.setContentSize(960,540);await reload();
  await waitJS(`document.documentElement.dataset.theme==='dark' && document.querySelector('#startup-intro')?.dataset.playback==='playing' && Number(getComputedStyle(document.querySelector('.startup-intro__wordmark > img.brand-on-dark')).opacity)>.98`);
  writeFileSync(join(output,'dark.png'),(await wc.capturePage()).toPNG());
  await js(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`);
  assert.equal(await js(`!!document.querySelector('#startup-intro')`),false);
  await reload();await waitJS(`document.querySelector('#startup-intro')?.dataset.playback==='playing'`);
  await js(`document.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}))`);
  assert.equal(await js(`!!document.querySelector('#startup-intro')`),false);
  await js(`localStorage.setItem('paritone-settings', JSON.stringify({colorTheme:'dark',reduced:true}))`);
  await reload();await waitJS(`document.body?.dataset.ready==='true' && document.documentElement.dataset.motion==='reduced' && !document.querySelector('#startup-intro')`);
  writeFileSync(join(output,'passed.json'),JSON.stringify({keyboard:true,pointer:true,reduced:true}));app.exit(0);
}).catch(e=>{writeFileSync(join(output,'failure.txt'),String(e.stack));app.exit(1);});
