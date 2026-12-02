import {chromium} from 'playwright';
import {createServer} from 'vite';
import {spawn} from 'node:child_process';
import {mkdir} from 'node:fs/promises';
import {samplePaths,writeSample} from './sample-output.mjs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {once} from 'node:events';
import {verifyMaterials} from './materials.mjs';
import {width,height,fps,frames,shotAt} from './shots.mjs';
import {nativeFrames,spans12,beats12,sourceMoment} from './cadence.mjs';

const root=dirname(fileURLToPath(import.meta.url));
const values=process.argv.slice(2);
const sample=values.find(v=>v.startsWith('--frames='))?.slice(9).split(',').map(Number)??[];
const trial=values.find(v=>v.startsWith('--trial='))?.slice(8);
const lossless=values.includes('--lossless');
const fusion=values.includes('--fusion');
const deep=values.includes('--deep');
const cadence=values.includes('--cadence');
const checkTail=values.includes('--check-tail');
const qhd=values.includes('--qhd');
const motion24=values.includes('--motion24');
const scale=qhd?2:values.includes('--1080')||cadence?1.5:1;
const png=lossless||(scale>1&&!cadence)||Boolean(sample.length);
if(trial&&!/^[a-z0-9][a-z0-9-]{0,49}$/.test(trial))throw Error('Invalid trial ID');
if(!trial)throw Error('Specify --trial=ID to avoid overwriting earlier exports');
const materialRoot=await verifyMaterials(resolve(process.env.PARITONE_PROMO_ASSETS||root));
const flexible=values.includes('--flex-05');
const flexFrames=[[0,348],[938,1284],[2611,2882]].flatMap(([lo,hi])=>Array.from({length:hi-lo},(_,i)=>lo+i));
const lens=values.includes('--parameter-lens');
const inserts=values.includes('--v8-code')?[[562,694],[1390,1616]].flatMap(([a,b])=>Array.from({length:b-a},(_,i)=>i+a)):null;
const detail=values.includes('--elements-09');
const detailFrames=detail?(values.includes('--opening-11')?[[0,348]]:values.includes('--wall-only')?[[140,251]]:[[140,251],[562,694],[1390,1616],[2612,2789]]).flatMap(([a,b])=>Array.from({length:b-a},(_,i)=>i+a)):null;
const selected=cadence?(sample.length?sample:motion24?Array.from({length:337},(_,i)=>i):detailFrames??inserts??(flexible?flexFrames:lens?Array.from({length:244},(_,i)=>694+i):qhd?Array.from({length:715},(_,i)=>1632+i):nativeFrames(checkTail?spans12.slice(-1):spans12))).map(i=>{
  const f=i*fps/60;
  return values.includes('--opening-11')||values.includes('--black-stage')&&f>=835&&f<942?f:sourceMoment(f,beats12);
}):
  sample.length?sample:Array.from({length:frames},(_,i)=>i);
const output=resolve(root,'out','qa',`${trial}.${lossless?'mkv':'mp4'}`);
const stills=resolve(root,'out','qa',trial);
for(const f of selected)shotAt(cadence?Math.floor(f):f);
await mkdir(sample.length?stills:dirname(output),{recursive:true});
const destinations=await samplePaths(stills,sample,png?'png':'jpg');
const studio=values.includes('--studio-1123');
const studioPath=n=>'/plates/'+(n.startsWith('home-continuous')?'studio-home-1123':/^(home-style|mode-flight)/.test(n)?'studio-select-1123':'studio-1123')+'/'+n;
const external=materialRoot.replaceAll('\\','/');
const server=await createServer({root,configFile:false,clearScreen:false,resolve:{alias:[{find:/^(?:\.\/|\/)(plates|fonts)\//,replacement:external+'/$1/'}]},plugins:studio?[{name:'current-electron-captures',enforce:'pre',transform(s,id){if(id.endsWith('.mjs')&&s.includes('./plates/desktop/'))return s.replaceAll('./plates/desktop/','./plates/studio-1123/');}}]:[],server:{host:'127.0.0.1',port:0,fs:{allow:[resolve(root,'../../..'),materialRoot]}}});
await server.listen();

let browser, ff, exit, fatal;
try{
  browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist','--enable-unsafe-swiftshader']});
  const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1});
  await page.route(/\/(plates|fonts)\//,r=>{const path=new URL(r.request().url()).pathname;if(!/^\/(plates|fonts)\//.test(path)||r.request().resourceType()==='script')return r.continue();return r.fulfill({path:resolve(materialRoot,'.'+decodeURIComponent(path))});});
  if(studio)await page.route('**/plates/desktop/**',r=>r.fulfill({path:resolve(materialRoot,'.'+studioPath(new URL(r.request().url()).pathname.split('/plates/desktop/')[1]))}));
  if(studio){const ui={ 'pair-clean':'workspace','busy-clean':'workspace','done-clean':'after-mode',split:'before-mode',strength:'workspace','detail-result':'after-mode',export:'export-end','export-done':'export-end'};for(const [a,b] of Object.entries(ui))await page.route('**/plates/'+a+'.png',r=>r.fulfill({path:resolve(materialRoot,'plates/studio-1123/'+b+'.png')}));}
  page.on('pageerror',error=>{fatal=error;console.error(error);});
  page.on('console',m=>{if(m.type()==='error')console.error(m.text());});
  const params=new URLSearchParams();
  if(motion24)params.set('motion24','');
  if(values.includes('--wall30'))params.set('wall30','');
  if(values.includes('--wall31'))params.set('wall31','');
  if(values.includes('--wall32'))params.set('wall32','');
  if(values.includes('--motion21'))params.set('motion21','');
  if(values.includes('--motion20'))params.set('motion20','');
  if(detail)params.set('elements-09','');
  if(values.includes('--guide-15'))params.set('guide-15','');
  if(values.includes('--opening-11'))params.set('opening-11','');
  if(values.includes('--review-12'))params.set('review-12','');
  if(flexible)params.set('flex-05','');
  if(lens)params.set('parameter-lens','');
  if(values.includes('--clean-ui'))params.set('clean-ui','');
  for(const [key,on] of [['cadence',cadence],['archive-glass',values.includes('--glass')],['deep',deep],['fusion',fusion],['black-stage',values.includes('--black-stage')]])if(on)params.set(key,'');
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?${params}`);
  await page.waitForFunction(()=>typeof window.film?.prepareFrames==='function',undefined,{timeout:18000});
  if(scale!==1)await page.evaluate(({width,height})=>{const c=document.querySelector('#film');c.width=width;c.height=height;},{width:width*scale,height:height*scale});
  if(!sample.length){
    ff=spawn('ffmpeg',['-hide_banner','-loglevel','error','-n',
      '-framerate',String(cadence?60:fps),'-f','image2pipe','-vcodec',png||detail?'png':'mjpeg','-i','pipe:0','-map','0:v:0','-an',
      ...(lossless?['-c:v','ffv1','-level','3','-slices','16','-slicecrc','1','-pix_fmt','bgr0','-threads','8']:[
      '-vf','scale=in_range=full:out_range=limited:out_color_matrix=bt709','-c:v','libx264','-preset','fast','-crf',motion24?'11':'14',
      ...(motion24?['-bf','0','-video_track_timescale','60000']:[]),
      '-threads','8','-pix_fmt','yuv420p','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709',
      '-movflags','+faststart']),output],{stdio:['pipe','inherit','inherit'],windowsHide:true});
    exit=once(ff,'close');
    ff.stdin.on('error',error=>{fatal=error;});
  }
  for(let i=0;i<selected.length;i+=8){
    if(fatal)throw fatal;
    const batch=selected.slice(i,i+8);
    const rendered=await page.evaluate(async ({batch,png})=>{await window.film.prepareFrames(batch);return batch.map(f=>window.film.image(f,png));},{batch,png:png||detail});
    for(const [j,encoded] of rendered.entries()){
      const bytes=Buffer.from(encoded,'base64');
      if(bytes.length<100)throw Error(`Frame ${batch[j]} produced invalid image bytes`);
      if(sample.length)await writeSample(destinations[i+j],bytes);
      else if(!ff.stdin.write(bytes))await Promise.race([once(ff.stdin,'drain'),exit.then(([code])=>{throw Error(`Encoder exited early (${code})`);})]);
    }
    if(i%128===0||i+8>=selected.length)console.log(`${Math.min(i+8,selected.length)}/${selected.length} frames`);
  }
  if(ff){ff.stdin.end();const [code]=await exit;if(code!==0)throw Error(`Encoder exited ${code}`);ff=null;console.log(output);}
}finally{
  if(ff&&!ff.killed)ff.kill();
  await browser?.close();
  await server.close();
}
