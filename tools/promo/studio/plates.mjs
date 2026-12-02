import {c,clip,text,font,fill,grad,R} from './draw.mjs';
import {themeTake} from './cadence.mjs';
import {blackStage} from './fusion-materials.mjs';

const names=['P1','P2','P3','P4','M1','M3','M4','pair-clean','busy-clean','done-clean','split','strength','detail-result','export','export-done',...Array.from({length:9},(_,i)=>`wall-${i}`),'fold-symbol',...['archive','archive-detail','workspace','before-mode','after-mode','export-native','export-end','graded-strong','graded-ref',...Array.from({length:6},(_,i)=>`archive-card-${i}`)].map(s=>'desktop/'+s)];
names.push(...['style-light','style-accent','style-dark'].map(s=>'desktop/'+s));
names.push(...Array.from({length:7},(_,i)=>`desktop/home-style-${i}`));
names.push('desktop/graded-soft');
if(new URLSearchParams(location.search).has('parameter-lens'))for(let i=0;i<45;i++)names.push('parameter-lens/lens-'+String(i).padStart(2,'0'));
const images=new Map(await Promise.all(names.map(async name=>{
  const image=new Image();image.src=`/plates/${name}.${name==='fold-symbol'?'svg':'png'}`;
  await image.decode();return [name,image];
})));

export function plate(name,x,y,w,h,{mode='cover',crop=null,ax=.5,ay=.5,r=0}={}){
  if(w<=0||h<=0)return;
  const img=images.get(name);if(!img)throw Error(`Missing plate ${name}`);
  let [sx,sy,sw,sh]=crop??[0,0,img.naturalWidth,img.naturalHeight];
  if(mode==='cover'){
    const ratio=w/h;
    if(sw/sh>ratio){const ww=sh*ratio;sx+=(sw-ww)*ax;sw=ww;}
    else{const hh=sw/ratio;sy+=(sh-hh)*ay;sh=hh;}
  }else if(mode==='contain'){
    const s=Math.min(w/sw,h/sh);x+=(w-sw*s)*ax;y+=(h-sh*s)*ay;w=sw*s;h=sh*s;
  }
  clip(x,y,w,h,r,()=>c.drawImage(img,sx,sy,sw,sh,x,y,w,h));
}

const nativeCrop={header:[0,0,1,.071],controls:[.744,.125,.256,.81],reference:[.764,.136,.225,.44],dialog:[.3347,.3445,.3307,.3110]};
export function native(name,x,y,w,h,{region,mode='contain',r=0,base='#f5f4f5'}={}){
  const img=images.get(name), dims=nativeCrop[region];
  fill(base,x,y,w,h);
  plate(name,x,y,w,h,{r,mode,crop:dims?.map((v,i)=>v*(i%2?img.naturalHeight:img.naturalWidth))});
}
export function brandIcon(x,y,d){plate('fold-symbol',x,y,d,d,{mode:'contain'});}

export function pair(zh,en,x,y,size,color,{max=1000,align='left',weight=500,stack=false,mono=false}={}){
  if(!(size>0&&max>0))return;
  if(!stack&&!mono){
    const em=size*.76, span=displayPair(zh,en,0,0,em,color,max,false);
    displayPair(zh,en,x+(align==='left'?span/2:align==='right'?-span/2:0),y,em,color,max);
    return;
  }
  const rows=stack?[zh,en]:[`${zh}  /  ${en}`];
  font(size,weight,mono);
  const natural=Math.max(...rows.map(row=>c.measureText(row).width));
  const em=Math.min(size,size*max/Math.max(1,natural));
  rows.forEach((row,i)=>text(row,x,y+(stack?(i-.5)*em*1.20:0),em,color,{align,weight,mono}));
}
// Match visible letter height rather than font em size across the two brand faces.
export function displayPair(zh,en,x,y,size,color,max=1000,draw=true){
  if(size<=0||max<=0)return 0;
  c.save();c.textAlign='left';c.textBaseline='alphabetic';c.letterSpacing='0px';
  const rows=[[zh,'Olive'],['/','Arial'],[en,'Passeggero']].map(([s,f])=>{
    c.font=`96px ${f}, "Microsoft YaHei", sans-serif`;
    const m=c.measureText(s), h=m.actualBoundingBoxAscent+m.actualBoundingBoxDescent||96;
    const scale=size*(s==='/'?.66:1)/h;
    return {s,f,a:m.actualBoundingBoxAscent,d:m.actualBoundingBoxDescent,scale,w:m.width*scale};
  });
  const gap=size*.43,w=rows.reduce((a,b)=>a+b.w,2*gap), fit=Math.min(1,max/w);
  if(draw){
    c.translate(x,y);c.scale(fit,fit);let dx=-w/2;
    for(const r of rows){
      c.save();c.translate(dx,(r.a-r.d)*r.scale/2);c.scale(r.scale,r.scale);
      c.font=`96px ${r.f}, "Microsoft YaHei", sans-serif`;c.fillStyle=color;c.strokeStyle=color;
      c.lineJoin='round';c.lineWidth=1.35;c.strokeText(r.s,0,0);c.fillText(r.s,0,0);c.restore();
      dx+=r.w+gap;
    }
  }
  c.restore();return w*fit;
}
const liveIndex=f=>f>=317&&f<348?Math.floor((f-317)*1.2):f>=466&&f<505?Math.floor((f-466)*1.2):f>=673&&f<733?Math.floor((f-673)*1.2):null;
const sequenceName=(dir,n)=>dir+'/f'+String(n).padStart(3,'0');
export async function prepareFrames(frames){
  const cine=(id,f,a,b,count,ext)=>[`${id}-${String(Math.max(0,Math.min(count-1,Math.round((f-a)/(b-a)*(count-1))))).padStart(2,'0')}`,ext];
  const wanted=new Map(frames.flatMap(f=>{
    const n=liveIndex(f);
    const list=n===null?[]:[[sequenceName('source',n),'jpg'],[sequenceName('graded',n),'jpg']];
    const add=(...a)=>{const [s,e]=cine(...a);list.push(['desktop/'+s,e]);};
    if(f>=179&&f<234)add('scan-live',f,185,234,52,'jpg');
    if(f>=289&&f<315)add('knob',f,292,314,24,'png');
    if(f>=315&&f<337)add('sweep-soft',f,315,332,22,'jpg');
    if(f>=337&&f<357)add('sweep-ref',f,337,347,22,'jpg');
    if(f>=333&&f<341){list.push(['desktop/sweep-soft-21','jpg'],['desktop/sweep-ref-00','jpg']);}
    if(f>=447&&f<548)add('guide-live',f,471,548,41,'jpg');
    if(f>=571&&f<=578)add('mode-flight',f,571,578,11,'png');
    if(f>=680&&f<746)add('orbit',f,680,798,119,'jpg');
    if(blackStage&&f>=733&&f<792)list.push([themeTake(f),'jpg']);
    if(f>=781&&f<792)add('scan-dark',f,777,793,26,'jpg');
    if(f>1087&&f<1108)add('scan-live',f,1089,1107,52,'jpg');
    if(f>1101&&f<1117)add('orbit',f,1035,1153,119,'jpg');
    if(f>1110&&f<1128)add('guide-live',f,1108,1128,41,'jpg');
    if(f>1121&&f<1154)add('scan-dark',f,1121,1148,26,'jpg');
    return list;
  }));
  for(const name of images.keys())if(name.includes('/')&&!wanted.has(name)&&!names.includes(name))images.delete(name);
  await Promise.all([...wanted].filter(([name])=>!images.has(name)).map(async ([name,ext])=>{
    const img=new Image();img.src='/plates/'+name+'.'+ext;await img.decode();images.set(name,img);
  }));
}
export function proof(x,y,w,h,p=.5,labels=true,source='P2',result='M3',f=-1){
  const n=liveIndex(f);
  if(n!==null){
    const a=sequenceName('source',n),b=sequenceName('graded',n);
    if(images.has(a)&&images.has(b)){source=a;result=b;}
  }
  plate(result,x,y,w,h);
  clip(x,y,w*p,h,0,()=>plate(source,x,y,w,h));
  if(p>0&&p<1)fill('#fffcf1',x+w*p-1,y,2,h);
  if(labels){
    fill(grad(x,y+h-38,x,y+h,[0,'#100e1800'],[1,'#100e18a0']),x,y+h-38,w,38);
    if(p>.15)pair('原图','Original',x+10,y+h-15,15,'#fff',{max:w*p-19});
    if(p<.85)pair('结果','Result',x+w-10,y+h-15,15,'#fff',{align:'right',max:w*(1-p)-19});
  }
}
