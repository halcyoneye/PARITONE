// Run in Electron. Capture the same control and pseudo states from two ordinary builds.
import assert from 'node:assert/strict';
import {app,BrowserWindow} from 'electron';
import {mkdtemp,mkdir,writeFile,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
import sharp from 'sharp';
const [stage,out,baseline]=process.argv.slice(2).map(x=>resolve(x));
const profile=await mkdtemp(join(tmpdir(),'paritone-style-'));
for(const key of ['userData','sessionData'])app.setPath(key,profile);
app.commandLine.appendSwitch('force-device-scale-factor','1');
app.on('browser-window-created',(_,w)=>{w.setOpacity(0);w.setIgnoreMouseEvents(true);w.setSkipTaskbar(true);w.setPosition(-16000,-16000);w.show=()=>w.showInactive();w.focus=()=>{};w.webContents.setBackgroundThrottling(false);});
await mkdir(out,{recursive:true});
await import(pathToFileURL(join(stage,'desktop/main.mjs')).href);
async function wait(f){for(let n=0;n<400;n++){const r=await f();if(r)return r;await sleep(50);}throw Error('Timeout: '+f);}
void app.whenReady().then(async()=>{
try{
  const w=await wait(()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL()==='app://paritone/index.html'));
  const wc=w.webContents,js=src=>wc.executeJavaScript(src);wc.debugger.attach();const cmd=(m,args={})=>wc.debugger.sendCommand(m,args);
  await wait(()=>js('document.body.dataset.ready==="true"'));await js(`document.querySelector('.app-header [data-action="new"]').click()`);
  await wait(()=>js(`!!document.querySelector('#generate.gb') && !document.querySelector('#startup-intro')`));
  await js('window.paritoneDesktopHost.setInterfaceZoom(100)');await sleep(500);await cmd('DOM.enable');await cmd('CSS.enable');
  const {root}=await cmd('DOM.getDocument'),{nodeId}=await cmd('DOM.querySelector',{nodeId:root.nodeId,selector:'#generate'});
  const results=[];
  for(const [width,height] of [[960,540],[1600,1000]]){
    w.setMinimumSize(320,240);w.setContentSize(width,height);const [x,y]=w.getContentSize(),b=w.getBounds();w.setBounds({...b,width:b.width+width-x,height:b.height+height-y});wc.setZoomFactor(1);await sleep(500);
    assert.deepEqual(await js('[innerWidth,innerHeight,devicePixelRatio]'),[width,height,1]);
    for(const state of ['normal','hover','pressed','disabled','busy','success','error','focus','reduced-motion']){
      await cmd('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:state==='reduced-motion'?'reduce':'no-preference'}]});
      const pseudo=({hover:['hover'],pressed:['hover','active'],focus:['focus','focus-visible']})[state]??[];
      await cmd('CSS.forcePseudoState',{nodeId,forcedPseudoClasses:pseudo});
      await js(`(()=>{const b=document.querySelector('#generate');b.disabled=${['busy','disabled'].includes(state)}; b.setAttribute('aria-busy','${state==='busy'}');b.dataset.state='${state==='busy'?'loading':state}';b.scrollIntoView({block:'center',behavior:'instant'});})()`);
      await sleep(450);
      await js(`for(const a of document.querySelector('#generate').getAnimations({subtree:true})) {if(a.effect.getTiming().iterations===Infinity){a.pause();a.currentTime=0;}}`);
      const data=await js(`(()=>{const b=document.querySelector('#generate'),r=b.getBoundingClientRect(),style=getComputedStyle(b);return {rect:[r.x,r.y,r.width,r.height],style:Object.fromEntries(['display','width','height','padding','margin','border','borderRadius','background','boxShadow','color','opacity','outline','transform','font','transition','cursor'].map(k=>[k,style[k]]))}})()`);
      const {data:png}=await cmd('Page.captureScreenshot',{format:'png'});const [left,top,ww,hh]=data.rect;
      const l=Math.max(0,Math.floor(left)-2),t=Math.max(0,Math.floor(top)-2),right=Math.min(width,Math.ceil(left+ww)+2),bottom=Math.min(height,Math.ceil(top+hh)+2);
      assert(right>l && bottom>t && ww>0 && hh>0,'Control outside viewport');
      const name=`${width}x${height}-${state}.png`,bytes=await sharp(Buffer.from(png,'base64')).extract({left:l,top:t,width:right-l,height:bottom-t}).png().toBuffer();
      await writeFile(join(out,name),bytes);const row={name,...data};
      if(baseline){const prior=JSON.parse(await readFile(join(baseline,'result.json'))).find(r=>r.name===name);
        assert.deepEqual(data.rect,prior.rect);assert.deepEqual(data.style,prior.style);
        const unpack=b=>sharp(b).removeAlpha().raw().toBuffer(),a=await unpack(bytes),b=await unpack(join(baseline,name));assert.equal(a.length,b.length);
        let count=0,max=0;for(let i=0;i<a.length;i+=3){const diff=Math.max(...[0,1,2].map(k=>Math.abs(a[i+k]-b[i+k])));if(diff>12)count++;max=Math.max(diff,max);}Object.assign(row,{over12:count,max});
      }
      results.push(row);await writeFile(join(out,'result.json'),JSON.stringify(results,null,2));
    }
  }
  assert(results.every(r=>!r.over12),'Changed pixels; see per-state report');console.log(out,results.length);app.exit(0);
}catch(e){console.error(e);app.exit(1);}
});
