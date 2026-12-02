import {c,withContext,mix,R,clamp,clip} from './draw.mjs';
import {plate} from './plates.mjs';
import {deep,fusion} from './fusion-materials.mjs';

const w=640,h=360;
const src=new OffscreenCanvas(w,h), sc=src.getContext('2d',{willReadFrequently:true});
const dst=new OffscreenCanvas(w,h), dc=dst.getContext('2d');
const pixels=dc.createImageData(w,h), cache=new Map();
const ramp=[[.0,136,219,246],[.25,192,246,253],[.40,163,198,248],[.51,242,149,215],[.62,255,166,75],[.76,255,220,134],[.88,255,247,198],[1,197,249,246]];
const lut=Array.from({length:256},(_,i)=>{
  const s=i/255, j=Math.min(ramp.length-2,ramp.findLastIndex(row=>row[0]<=s));
  const [a,...from]=ramp[j],[b,...to]=ramp[j+1];return from.map((n,k)=>mix(n,to[k],(s-a)/(b-a)));
});
function source(name,crop){
  const k=name+JSON.stringify(crop);if(cache.has(k))return cache.get(k);
  withContext(sc,()=>plate(name,0,0,w,h,{crop,mode:crop?'stretch':'cover'}));
  const data=sc.getImageData(0,0,w,h).data, lum=new Float32Array(w*h);
  for(let i=0;i<lum.length;i++)lum[i]=(data[4*i]*.213+data[4*i+1]*.715+data[4*i+2]*.072)/255;
  const entry={data,lum};if(cache.size>=12)cache.delete(cache.keys().next().value);cache.set(k,entry);return entry;
}

// The colour contours are derived from the same moving image that is revealed.
export function laser(name,f,x,y,ww,hh,{amount=1,heat=.22,zoom=0,crop=null,ax=.50,ay=.50,r=0,travel=null,warp=1}={}){
  if(ww<=0||hh<=0)return;
  const {data,lum}=source(name,crop), d=pixels.data,t=f*.085;
  const z=1-zoom, outGain=clamp(amount);
  const wave=Array.from({length:h},(_,j)=>Math.sin(j*.033+t*.72)+.4*Math.sin(j*.107-t*1.2));
  for(let j=0,n=0;j<h;j++){
    const v=j/h,yy0=(v*z+ay*zoom)*h, yWave=wave[j]*outGain;
    for(let i=0;i<w;i++,n+=4){
      const u=i/w;
      const xx=Math.max(2,Math.min(w-3,Math.round((u*z+ax*zoom)*w+yWave*(2.4+2*heat)*warp)));
      const yy=Math.max(2,Math.min(h-3,Math.round(yy0+Math.sin(u*8.1+t+v*3.8)*3.8*outGain*warp)));
      const k=yy*w+xx,p=k*4,L=lum[k];
      const edge=Math.abs(lum[k+2]-lum[k-2])+Math.abs(lum[k+2*w]-lum[k-2*w]);
      const detail=(L-(lum[k+1]+lum[k-1]+lum[k+w]+lum[k-w])*.25);
      let gain=outGain;
      if(travel!==null){
        const axis=.675+.018*v, foot=Math.abs(u-axis), ledge=.64-.055*R(u,.35,.75);
        const rim=.024+.048*R(v,.76,.97);
        // A direct run up the upright and a second run out along the lintel.
        const column=(1-v)*.166+Math.max(0,foot-rim)*1.9;
        const beam=.095+foot*.61+Math.abs(v-ledge)*.90;
        const stone=Math.min(column,beam)+.026*(1-L)-.016*edge;
        gain=outGain*R(travel-stone,0,.13);
      }
      const temperature=clamp(.03+.77*L+heat*.41+.16*Math.sin(3.6*u+6*v+t*.88)+detail*.48);
      const col=lut[Math.round(temperature*255)];
      const sheen=Math.min(47,edge*97)*(.60+.40*Math.sin(u*8+v*3-t));
      const base=(j*w+i)*4;
      // Thin colored light at the advancing front, keyed to the same stone edge.
      const peak=fusion?Math.min(1,edge*2.9)*4*gain*(1-gain):0;
      const caustic=deep?gain*Math.min(1,edge*2.5)*Math.max(0,Math.cos(u*11-v*8+t*1.42))**5:0;
      for(let m=0;m<3;m++){
        const mapped=(1-gain)*data[base+m]+gain*(col[m]+sheen+(m===2?23:-18)*detail);
        let rgb=mapped;
        if(deep){
          // Preserve the running contour, but restore local structure inside hot areas.
          const neutral=(detailedLight(L,m)+detail*62), a=gain*(.16+.21*Math.max(0,.62-L));
          rgb=mix(mapped,neutral,a);
        }
        d[n+m]=mix(rgb,m===0?234:m===1?242:255,peak*(m===0?.19:.30)+caustic*(m===2?.32:.19));
      }
      d[n+3]=255;
    }
  }
  dc.putImageData(pixels,0,0);
  clip(x,y,ww,hh,r,()=>{c.imageSmoothingQuality='high';c.drawImage(dst,x,y,ww,hh);});
}

function detailedLight(l,channel){return l*(channel===2?212:191)+(channel===2?43:27);}

export function warmIntro(f){
  laser('wall-6',f,0,0,1280,720,{amount:1,heat:mix(-.23,.66,R(f,181,191)),zoom:.15+.19*R(f,180,195),ax:.42,ay:.57});
}

export function imageScan(f,clean=0,x=0,y=0,w=1280,h=720){
  const p=R(f,828,942);
  const detail=R(f,905,932);
  const crop=[260+194*p+400*detail,107+26*p+65*detail,1450-235*p-385*detail,815-132*p-196*detail];
  const amount=1-clamp(clean);
  if(amount<.015){plate('P4',x,y,w,h,{crop,ax:.54,ay:.54});return;}
  // Match the destination aspect before sampling so the transition never stretches the photo.
  const ratio=w/h;
  if(crop[2]/crop[3]>ratio){const span=crop[3]*ratio;crop[0]+=(crop[2]-span)*.53;crop[2]=span;}
  else{const span=crop[2]/ratio;crop[1]+=(crop[3]-span)*.53;crop[3]=span;}
  laser('P4',f,x,y,w,h,{amount,heat:.22+.19*Math.sin((f-835)*.083),crop});
}

export function pillarScan(f,x=0,y=0,w=1280,h=720){
  if(f<=827){plate('P4',x,y,w,h,{mode:'stretch'});return;}
  const travel=.17*R(f,827,833)+.64*R(f,833,841);
  laser('P4',f,x,y,w,h,{heat:.29+.16*Math.sin((f-834)*.073),travel,warp:.12});
}
