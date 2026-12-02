import {revision} from '../flash/film-audit/round-016/src/r3.js';
import {createStage} from '../flash/stage.js';

const flags=new URLSearchParams(location.search);
export const deep=flags.has('deep');
export const fusion=flags.has('fusion')||deep;
export const blackStage=flags.has('black-stage');
let studio, studioAt=-1;
let frame=0;
export function materialFrame(f){frame=f;}
const field=document.createElement('canvas');field.width=180;field.height=102;
const ctx=field.getContext('2d'), pixels=ctx.createImageData(180,102);
let stamp='';
const mix=(a,b,t)=>a+(b-a)*t;
const clamp=v=>Math.max(0,Math.min(1,v));
const step=(f,a,b)=>{const p=clamp((f-a)/(b-a));return p*p*(3-2*p);};

// The bright logo reveal is the exception in V17, not the default studio.
export function studioExposure(f=frame){
  if(blackStage)return 1;
  if(!deep)return 0;
  if(f<145)return 1-step(f,96,105)+step(f,135,145);
  if(f<180)return 1;
  if(f<234)return .92;
  if(f<673)return 1;
  if(f<733)return 0;
  if(f<792)return .95;
  if(f<942)return 1;
  if(f<979)return .82;
  return 1;
}
export function studioInk(original,light='#f6f2fe'){
  return studioExposure()>.66?light:original;
}

// V16/V17's traveling light field, on V12's clock. Change the stage receiver,
// not the grade of the text, source photos, or the captured UI in front of it.
export function stageLight(g,base,power=1,dark=false){
  if(blackStage){
    studio??=createStage(640,360);
    if(studioAt!==frame){studio.surface=studio.background(frame/25,0,.75);studioAt=frame;}
    g.drawImage(studio.surface,0,0,1280,720);return true;
  }
  if(!fusion||power<=0)return false;
  if(deep&&studioExposure()>0){
    const exposure=studioExposure(), t=frame/25;
    const seal=`studio|${frame}|${base}|${dark}`;
    if(seal!==stamp){
      const end=frame>=1089, start=frame<145, d=pixels.data;
      const c=end?.51+.09*Math.sin((t-42)*2.2):.51+.23*Math.sin(t*1.23)+.073*Math.sin(t*2.43),bias=.5+.5*Math.sin(t*.94-.8);
      const b=dark?[12,10,18]:[232,231,241];
      for(let x=0;x<180;x++){
        const u=x/179,delta=u-c,crest=Math.exp(-4.5*delta*delta),slope=end?.945-(.21+.073*step(frame,1168,1182))*Math.exp(-8*delta*delta)+.023*Math.sin(5*u+t*1.3):.95-.20*crest+.066*Math.sin(5.3*u+t*1.18);
        const cyan=.5+.5*Math.sin(6.15*u+t*.86),warm=.5+.5*Math.cos(5*u-t*.7);
        const l=Math.exp(-16*(u-.31-.07*Math.sin(t*1.6))**2),r=Math.exp(-21*(u-.79-.06*Math.cos(t*1.2))**2),edge=Math.exp(-12*(u-.24-.08*Math.sin(t*1.9))**2);
        for(let y=0;y<102;y++){
          const v=y/101,q=1/(1+Math.exp(-13.8*(v-slope))),rim=4*q*(1-q);
          const br=Math.min(1,q*1.21+.12*Math.exp(-12*(v-slope+.035)**2)*crest);
          const R=(1-.21*cyan*rim)*(end?1-.26*l*rim:start?1-.23*edge*rim:1);
          const G=(1-.115*warm*rim)*(end?1-.19*r*rim:start?1-.12*(1-edge)*rim:1);
          const B=(1-.13*bias*rim*warm)*(end?1-.12*Math.exp(-25*(u-.54)**2)*rim:1);
          const grain=(Math.sin(x*127.1+y*311.7)*43758.5453)%1;
          const gain=frame>=889&&frame<979?.70:frame>=579&&frame<673?.72:.94;
          const i=4*(y*180+x),px=[R,G,B];
          for(let k=0;k<3;k++)d[i+k]=mix(b[k],(k===2?10:6)+255*br*px[k]*gain+grain,exposure);
          d[i+3]=255;
        }
      }
      ctx.putImageData(pixels,0,0);stamp=seal;
    }
    g.save();g.globalAlpha*=Math.max(power,.91);g.imageSmoothingQuality='high';g.drawImage(field,0,0,1280,720);g.restore();return true;
  }
  const key=`${frame}|${base}|${dark}`;
  if(key!==stamp){
    const t=frame/25,end=frame>=1089,start=frame<145,d=pixels.data;
    const c=end?.51+.09*Math.sin((t-42)*2.2):.51+.23*Math.sin(t*1.23)+.073*Math.sin(t*2.43);
    const rgb=[1,3,5].map(i=>parseInt(base.slice(i,i+2),16));
    for(let x=0;x<180;x++){
      const u=x/179,delta=u-c,crest=Math.exp(-4.5*delta*delta);
      const slope=end?.93-.245*Math.exp(-8*delta*delta)+.023*Math.sin(5*u+t*1.3):.95-.20*crest+.066*Math.sin(5.3*u+t*1.18);
      const cyan=.5+.5*Math.sin(6.15*u+t*.86),warm=.5+.5*Math.cos(5*u-t*.7),bias=.5+.5*Math.sin(t*.94-.8);
      const l=Math.exp(-16*(u-.31-.07*Math.sin(t*1.6))**2),r=Math.exp(-21*(u-.79-.06*Math.cos(t*1.2))**2);
      const edge=Math.exp(-12*(u-.24-.08*Math.sin(t*1.9))**2);
      for(let y=0;y<102;y++){
        const v=y/101,q=1/(1+Math.exp(-13.8*(v-slope))),rim=4*q*(1-q);
        const br=Math.min(1,q*1.21+.12*Math.exp(-12*(v-slope+.035)**2)*crest);
        const R=1-.21*cyan*rim-(end?.22*l*rim:start?.21*edge*rim:0);
        const G=1-.115*warm*rim-(end?.18*r*rim:start?.10*(1-edge)*rim:0);
        const B=1-.13*bias*rim*warm;
        const i=4*(y*180+x),az=Math.max(0,(br-.14)/.86),pool=br*.88,shade=Math.max(0,1-v*1.5)*(.25+.24*u);
        d[i]=dark?mix(rgb[0],255*R,az*.63):mix(rgb[0]-28*shade,250-195*(1-R),pool);
        d[i+1]=dark?mix(rgb[1],255*G,az*.65):mix(rgb[1]-20*shade,250-130*(1-G),pool);
        d[i+2]=dark?mix(rgb[2],255*B,az*.68):mix(rgb[2]+13*shade,255-105*(1-B),pool);
        d[i+3]=255;
      }
    }
    ctx.putImageData(pixels,0,0);stamp=key;
  }
  g.save();g.globalAlpha*=power;g.imageSmoothingQuality='high';g.drawImage(field,0,0,1280,720);g.restore();return true;
}

function shape(x,y,w,h,r){const p=new Path2D();p.roundRect(x,y,w,h,Math.max(0,r));return p;}
function gradient(g,x,y,u,v,stops){const p=g.createLinearGradient(x,y,u,v);for(const [k,c] of stops)p.addColorStop(k,c);return p;}
const donors=new WeakMap();
function donor(g){
  const S=Math.max(1,g.canvas.width/1280), cache=donors.get(g);
  if(cache?.S===S)return cache.tools;
  const save=fn=>{g.save();try{fn();}finally{g.restore();}};
  const skin=(w,h,r,bend=0)=>{
    if(!deep||Math.abs(bend)<.1)return shape(-w/2,-h/2,w,h,r);
    // Same waist geometry as the V17 overlay, withheld from native proof pixels.
    const l=-w/2,R=w/2,T=-h/2,B=h/2,p=new Path2D();
    r=Math.min(r,w/3,h/3);p.moveTo(l+r,T);p.lineTo(R-r,T);p.quadraticCurveTo(R,T,R,T+r);
    p.bezierCurveTo(R,T+h*.28,R-bend,T+h*.36,R-bend,0);p.bezierCurveTo(R-bend,B-h*.36,R,B-h*.28,R,B-r);
    p.quadraticCurveTo(R,B,R-r,B);p.lineTo(l+r,B);p.quadraticCurveTo(l,B,l,B-r);
    p.bezierCurveTo(l,B-h*.28,l+bend,B-h*.36,l+bend,0);p.bezierCurveTo(l+bend,T+h*.36,l,T+h*.28,l,T+r);p.quadraticCurveTo(l,T,l+r,T);p.closePath();return p;
  };
  const {tools}=revision({g,cv:g.canvas,S,skin,save});donors.set(g,{S,tools});return tools;
}
export function glassBody(g,x,y,w,h,r,power=.50,light=.76,bend=0,dark=false){
  if(!(fusion||flags.has('archive-glass'))||w<=0||h<=0)return false;
  g.save();g.translate(x+w/2,y+h/2);donor(g).glass(w,h,()=>{},{light,r,power,bend,dark});g.restore();return true;
}
export function contactShadow(g,x,y,w,h,r){
  if(!fusion)return;
  const p=shape(x,y,w,h,r), outside=new Path2D();
  outside.rect(x-w*.35,y-w*.35,w*1.7,h+w*.7);outside.addPath(p);
  const unit=g.canvas.width/1280;
  g.save();g.clip(outside,'evenodd');g.fillStyle='white';
  g.shadowColor='rgba(34,22,48,.45)';g.shadowBlur=w*.049*unit;g.shadowOffsetY=w*.021*unit;
  g.fill(p);g.restore();
}
export function bed(g,x,y,w,h,r,power=.46,color='#f3eff5'){
  if(!fusion||w<=0||h<=0)return false;
  const unit=g.canvas.width/1280;
  g.save();g.translate(x+w/2,y+h/2);
  donor(g).bloom(shape(-w/2,-h/2,w,h,r),w,h,deep?power*1.36:power,'201,224,255');g.restore();
  g.save();g.shadowBlur=(deep?34:22)*unit;g.shadowOffsetY=(deep?15:9)*unit;g.shadowColor=deep?'rgba(2,0,9,.62)':'rgba(38,23,69,.28)';g.fillStyle=color;g.fill(shape(x,y,w,h,r));g.restore();return true;
}

export function projectedAir(g,points,alpha=.5,depth=0){
  if(!deep||alpha<.01)return;
  const p=new Path2D(), outside=new Path2D(), scale=g.canvas.width/1280;
  points.forEach(([x,y],i)=>i?p.lineTo(x,y):p.moveTo(x,y));p.closePath();
  outside.rect(-200,-200,1680,1120);outside.addPath(p);
  g.save();g.clip(outside,'evenodd');g.globalAlpha*=alpha;g.fillStyle='#fff';
  g.shadowColor=depth%2?'#b5a3ff78':'#bcecff85';g.shadowBlur=(19+depth*.072)*scale;g.fill(p);
  g.shadowColor='#09050c88';g.shadowBlur=14*scale;g.shadowOffsetY=7*scale;g.fill(p);g.restore();
}

// V17's design uses chromatic specular ridges and a curved white core, rather
// than a full-frame white flash. The caller fixes its material-space path.
export function opticGlint(g,x,y,span,gain,angle=-.27){
  if(!deep||gain<.006)return;
  g.save();g.translate(x,y);g.rotate(angle);g.globalAlpha*=gain;g.globalCompositeOperation='screen';
  const halo=g.createRadialGradient(0,0,0,0,0,span);
  halo.addColorStop(0,'#fffaf9f4');halo.addColorStop(.16,'#dffaffaa');halo.addColorStop(.42,'#b1b6ff42');halo.addColorStop(.73,'#dd8ae914');halo.addColorStop(1,'#df9dff00');
  g.scale(1,.46);g.fillStyle=halo;g.fillRect(-span,-span,2*span,2*span);
  g.scale(1,1/.46);g.fillStyle='#fff9f2';g.beginPath();g.moveTo(-span*.73,0);g.quadraticCurveTo(-span*.04,-2,0,-span*.113);g.quadraticCurveTo(span*.02,-2,span*.66,0);g.quadraticCurveTo(span*.02,2,0,span*.106);g.quadraticCurveTo(-span*.04,2,-span*.73,0);g.fill();g.restore();
}

// Object-space highlight: carried through the host's existing card projection.
export function coating(g,x,y,w,h,r,phase,energy=.55,seed=0,interior=true){
  if(!fusion||w<=0||h<=0||energy<=0)return;
  const p=shape(x,y,w,h,r),shift=x+w*phase,tilt=w*(.14+.02*seed),clear='#fff0';
  const halo=gradient(g,shift-w*.19,y,shift+w*.22+tilt,y+h*.33,[[0,clear],[.34,'#c9efff05'],[.49,'#ffe2da4a'],[.51,'#ffffff8a'],[.60,'#c9efff4f'],[1,clear]]);
  g.save();g.clip(p);g.globalAlpha*=energy;
  if(interior){
    g.globalCompositeOperation='screen';g.fillStyle=halo;g.fillRect(x,y,w,h);g.globalCompositeOperation='source-over';
    g.fillStyle=gradient(g,x,y,x+w*.065,y+h,[[0,'#ffffff7a'],[.10,clear],[.77,'#280d3e00'],[1,'#1d0b3552']]);g.fillRect(x,y,w,h);
  }
  g.lineWidth=Math.min(3,Math.max(1.25,h*.024));
  g.strokeStyle=gradient(g,x,y,x+w*.14,y+h,[[0,'#fffeff'],[.32,'#dbd0ff5c'],[.60,'#8e75b433'],[1,'#cfe0ffe0']]);g.stroke(p);
  g.lineWidth=3.4;g.strokeStyle=halo;g.stroke(p);g.restore();
}
export function splitLight(g,x,y,h,strength){
  if(!fusion||strength<=0)return;
  g.save();g.globalAlpha*=strength;g.fillStyle=gradient(g,x-18,y,x+18,y,[[0,'#cda9ff00'],[.47,'#bfa6ee4d'],[.53,'#f5e7ff59'],[1,'#a6e7ff00']]);g.fillRect(x-18,y,36,h);g.restore();
}
export function cursorLight(g,x,y,strength){
  if(!fusion||strength<=0)return;
  g.save();g.globalCompositeOperation='screen';g.globalAlpha*=strength;g.translate(x,y);g.scale(1.48,.68);
  const p=g.createRadialGradient(0,0,0,0,0,79);p.addColorStop(0,'#fff6e19c');p.addColorStop(.26,'#d4edff59');p.addColorStop(.56,'#b87cde24');p.addColorStop(1,'#bd8dec00');
  g.fillStyle=p;g.fillRect(-79,-79,158,158);g.restore();
}
