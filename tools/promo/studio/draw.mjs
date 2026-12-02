import {stageLight} from './fusion-materials.mjs';
export const W=1280,H=720,PAPER='#ede8e3', DARK='#1d1d1d', BLANK='#e3dfd7', INK='#181714';
export const canvas=document.querySelector('#film');
export let c=canvas.getContext('2d',{alpha:false});
export function withContext(context,paint){
  const previous=c;c=context;
  try{return paint();}finally{c=previous;}
}
export const clamp=(x)=>Math.max(0,Math.min(1,x));
export const mix=(a,b,t)=>a+(b-a)*t;
export const ramp=(v,a,b)=>clamp((v-a)/(b-a));
export const smooth=t=>clamp(t)**2*(3-2*clamp(t));
export const ease=t=>1-(1-clamp(t))**3;
export const R=(f,a,b)=>smooth(ramp(f,a,b));
export const hash=(n)=>{const k=Math.sin(n*78.233+19.1)*43758.5453;return k-Math.floor(k);};
export function key(f,pairs){for(let i=1;i<pairs.length;i++)if(f<=pairs[i][0])return mix(pairs[i-1][1],pairs[i][1],R(f,pairs[i-1][0],pairs[i][0]));return pairs.at(-1)[1];}
export function fill(color,x=0,y=0,w=W,h=H){c.fillStyle=color;c.fillRect(x,y,w,h);}
export function round(x,y,w,h,r,color,border=null,stroke=1){c.beginPath();c.roundRect(x,y,w,h,r);if(color){c.fillStyle=color;c.fill();}if(border){c.strokeStyle=border;c.lineWidth=stroke;c.stroke();}}
export function clip(x,y,w,h,r,fn){c.save();c.beginPath();c.roundRect(x,y,w,h,r);c.clip();fn();c.restore();}
export function pose(x,y,s,fn){c.save();c.translate(x,y);c.scale(s,s);fn();c.restore();}
export function alpha(a,fn){if(a<=0)return;c.save();c.globalAlpha*=clamp(a);fn();c.restore();}
export function font(size,weight=400,mono=false){c.font=`${weight} ${size}px ${mono?'Consolas, "Microsoft YaHei", monospace':'Arial, "Microsoft YaHei", sans-serif'}`;}
export function text(s,x,y,size=24,color=INK,{align='left',weight=400,mono=false,space=0}={}){font(size,weight,mono);c.letterSpacing=`${space}px`;c.textAlign=align;c.textBaseline='middle';c.fillStyle=color;c.fillText(s,x,y);c.letterSpacing='0px';}
export const center=(s,y=360,size=32,color=INK,opt={})=>text(s,640,y,size,color,{...opt,align:'center'});
export function circle(x,y,r,color,stroke=null,sw=1){c.beginPath();c.arc(x,y,r,0,Math.PI*2);if(color){c.fillStyle=color;c.fill();}if(stroke){c.strokeStyle=stroke;c.lineWidth=sw;c.stroke();}}
export function line(points,color='#000',w=1,close=false,body=null){c.beginPath();for(let i=0;i<points.length;i++)c[i?'lineTo':'moveTo'](...points[i]);if(close)c.closePath();if(body){c.fillStyle=body;c.fill();}if(color){c.strokeStyle=color;c.lineWidth=w;c.lineCap='round';c.lineJoin='round';c.stroke();}}
export function grad(x1,y1,x2,y2,...stops){const g=c.createLinearGradient(x1,y1,x2,y2);for(const s of stops)g.addColorStop(...s);return g;}
export function halo(x,y,r,inCol,outCol){const g=c.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,inCol);g.addColorStop(1,outCol);return g;}
export function floor(a=1,top=0){if(stageLight(c,'#eee8e8',.81+.19*a))return;fill(PAPER);alpha(a,()=>fill(grad(0,0,0,H,[0,'#e7e2df'],[.57,'#e9e2dc'],[.77,'#f3dfcf'],[.87,'#e2dacf'],[1,'#b1c7c8'])));alpha(top,()=>fill(grad(0,0,0,200,[0,'#6c97a5'],[1,'#9fb6b800']),0,0,W,200));}
export function cursor(x,y,size=26){pose(x,y,size/26,()=>line([[0,0],[1,22],[7,17],[12,25],[16,23],[11,15],[20,14]],'#fff',1.25,true,'#151515'));}
export function badge(s,x,y,{w=0,h=26,bg='#141414',fg='#faf9f6',border=null,size=14,r=6}={}){font(size);w=w||c.measureText(s).width+16;round(x,y,w,h,r,bg,border);text(s,x+w/2,y+h/2+1,size,fg,{align:'center',weight:500});return w;}
export function media(x,y,w,h,color=BLANK){fill(color,x,y,w,h);}
export function glowMark(x,y,s=1,hue=21){pose(x,y,s,()=>{
  circle(0,0,53,halo(0,0,53,`hsla(${hue},100%,64%,.22)`,`hsla(${hue},100%,64%,0)`));
  c.save();c.beginPath();c.arc(0,0,24,0,Math.PI*2);c.clip();
  fill(grad(0,-25,0,25,[0,`hsl(${hue-7},88%,54%)`],[.67,`hsl(${hue+4},89%,57%)`],[1,`hsl(${hue+10},92%,70%)`]),-24,-24,48,48);
  for(let i=0;i<5;i++)fill(`rgba(255,237,216,${.92-i*.08})`,-24,7+i*3.65,48,1.5);
  c.restore();
});}
export function logo(f,mode){
  const outro=mode==='outro', begin=outro?1158:101, full=outro?1174:116;
  const p=R(f,full-1,full+2);const cx=mix(640,556,p);
  const hue=key(f,[[begin,190],[begin+2,275],[begin+6,319],[begin+11,23],[full,19]]);
  const s=key(f,[[begin,outro?.61:3.32],[begin+2,outro?.86:2.64],[begin+6,1.54],[begin+11,1.14],[full,1.02],[full+8,1.02]]);
  if(f<full-3){circle(cx,360,24*s,grad(cx-20,335,cx+20,385,[0,`hsl(${hue-16},94%,70%)`],[1,`hsl(${hue+11},79%,64%)`]));}else glowMark(cx,360,s,hue);
  alpha(p,()=>text('Base44',586,364,49,'#080807',{weight:700,space:-2.6}));
}

// Palette bands are computed from a continuous field so the light keeps flowing through cuts.
const grainCanvas=document.createElement('canvas');grainCanvas.width=256;grainCanvas.height=144;
const gc=grainCanvas.getContext('2d');const img=gc.createImageData(256,144);
const palettes=[[243,231,206],[249,167,75],[248,206,161],[237,165,201],[190,188,244],[154,221,247],[193,249,249],[243,231,206]];
let lastFoil='';
export function foil(frame,opacity=1,variant=0,x=0,y=0,w=W,h=H){
  if(opacity<=0)return;
  const signature=`${frame}/${variant}`;
  if(signature!==lastFoil){
    const a=img.data,time=frame*.038;
    for(let j=0,i=0;j<144;j++){const v=j/144;for(let k=0;k<256;k++,i+=4){
      const u=k/256;const t=time+variant*1.9;
      const wave=.48*Math.sin(6.4*u-3.9*v+t*.30)+.25*Math.sin(10.8*v+6.5*u-t*.77+1.4*Math.cos(5*u+5*v))+.13*Math.sin(18*u+13*v+t*.99);
      const l=((wave+.79+.20*Math.sin(t*.8)+v*.18)*4.1)%7;
      const idx=Math.floor(l+7)%7;const p=palettes[idx],q=palettes[idx+1];const a0=smooth(l-Math.floor(l));
      const white=(.28+.21*Math.cos(wave*8+t*.28))*(variant===2?.51:.75);
      const n=(hash(i*.017+frame*.007)-.5)*4;
      for(let ch=0;ch<3;ch++)a[i+ch]=mix(mix(p[ch],q[ch],a0),[252,247,236][ch],white)+n;
      a[i+3]=255;
    }}
    gc.putImageData(img,0,0);lastFoil=signature;
  }
  alpha(opacity,()=>{c.imageSmoothingQuality='high';c.drawImage(grainCanvas,x,y,w,h);});
}

export function linkIcon(x,y,black=false){
  circle(x,y,23,black?'#0c0c0c':null,black?null:'#8e8885',1.8);
  c.save();c.translate(x,y);c.rotate(-.7);
  const stroke=black?'#f6f6f3':'#787473';round(-12,-4,14,8,4,null,stroke,1.5);round(-2,-4,14,8,4,null,stroke,1.5);c.restore();
}
export function scope(x,y,r=8){
  circle(x,y,r*3,halo(x,y,r*3,'#02b4ff8e','#02b4ff00'));
  circle(x,y,r,'#319ef3','#dcf8ff',2);circle(x,y,r*.31,'#eafaff');
}
