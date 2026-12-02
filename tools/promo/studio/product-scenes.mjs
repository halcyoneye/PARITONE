import {c,W,H,PAPER,INK,fill,clip,round,alpha,grad,halo,circle,line,text,cursor,foil,floor,mix,R,withContext} from './draw.mjs';
import {plate,pair,displayPair,brandIcon} from './plates.mjs';
import {track} from './measured-map.mjs';
import {prism} from './prism.mjs';
import {linkStreak,eventLight,calendarBarSeeds} from './calendar-motion.mjs';
import {waterfrontBox} from './waterfront-motion.mjs';
import receipt from './plates/desktop/capture.json';
import archive from './plates/desktop/archive-data.json';
import guideData from './plates/desktop/guide-data.json';
import {laser,pillarScan} from './laser.mjs';
import {cadence12,gesture,recoil,measuredCurve,themeTake} from './cadence.mjs';
import {fusion,deep,blackStage,stageLight,studioInk,bed,glassBody,coating,splitLight,cursorLight,contactShadow,opticGlint} from './fusion-materials.mjs';

export const ui=(n,...args)=>plate('desktop/'+n,...args);
const flexible=new URLSearchParams(location.search).has('flex-05');
const cleanUI=new URLSearchParams(location.search).has('clean-ui');
const guide15=new URLSearchParams(location.search).has('guide-15')?await (async()=>{const im=new Image();im.src='/plates/master11/guide.png';await im.decode();return im})():null;
const parameterLens=new URLSearchParams(location.search).has('parameter-lens');
const lensMeta=parameterLens?await (await fetch('/plates/parameter-lens/geometry.json')).json():null;
const C=(n,selector)=>{let b=receipt.shots[n].boxes[selector];return[b.x,b.y,b.width,b.height]};
const step=(f,lo,hi,count)=>String(Math.round(R(f,lo,hi)*(count-1))).padStart(2,'0');
const seek=(f,lo,hi,count)=>String(Math.max(0,Math.min(count-1,Math.round((f-lo)/(hi-lo)*(count-1))))).padStart(2,'0');
const series=(n,f,lo,hi,count)=>n+'-'+seek(f,lo,hi,count);
const home=f=>series('scan-live',f,185,234,52);
const guide=(f,a=474,b=534)=>series('guide',f,a,b,36);
const mode='[data-mode="result"]';
const themeLayer=new OffscreenCanvas(1280,720), themeCtx=themeLayer.getContext('2d');
const beltOffsets=[0,-50,-102,-153,-205,-258,-308];

function elasticEdge(x,y,w,h,r,bend){
  const k=.5523, p=new Path2D();r=Math.min(r,w*.24,h*.24);
  p.moveTo(x+r,y);p.bezierCurveTo(x+w*.32,y-bend,x+w*.68,y-.55*bend,x+w-r,y);
  p.bezierCurveTo(x+w-r+k*r,y,x+w,y+r-k*r,x+w,y+r);
  p.bezierCurveTo(x+w+.28*bend,y+h*.32,x+w+.77*bend,y+h*.71,x+w,y+h-r);
  p.bezierCurveTo(x+w,y+h-r+k*r,x+w-r+k*r,y+h,x+w-r,y+h);
  p.bezierCurveTo(x+w*.68,y+h+.74*bend,x+w*.32,y+h+.32*bend,x+r,y+h);
  p.bezierCurveTo(x+r-k*r,y+h,x,y+h-r+k*r,x,y+h-r);
  p.bezierCurveTo(x-.22*bend,y+h*.68,x-.61*bend,y+h*.35,x,y+r);
  p.bezierCurveTo(x,y+r-k*r,x+r-k*r,y,x+r,y);p.closePath();return p;
}

function windowPlate(n,[x,y,w,h],f,{rim=1,r=8,light=0}={}){
  if(w<2||h<2)return;
  if(cleanUI){ui(n,x,y,w,h,{mode:'cover',r});if(light>0)clip(x,y,w,h,r,()=>prism(f,'shop',x,y,w,h,light));return;}
  if(!bed(c,x,y,w,h,r,.57)){c.save();c.shadowColor='#48322e39';c.shadowBlur=22;c.shadowOffsetY=10;
  round(x,y,w,h,r,'#f4f0ed');c.restore();}
  ui(n,x,y,w,h,{mode:'contain',r});
  if(light>0)clip(x,y,w,h,r,()=>prism(f,'shop',x,y,w,h,light));
  if(rim)round(x+.5,y+.5,w-1,h-1,r,null,'#eee7e0b5',rim);
  coating(c,x,y,w,h,r,.16+.54*R(f,1089,1150),deep?.90:.66,2,false);
}

export function homeHero(f){
  floor(.40);
  const b=R(f,197,208), d=R(f,225,234);
  const x=mix(62,145,b),w=mix(1156,990,b),h=w/1.779,y=360-h/2+12*b;
  const deep=R(f,202,213)*(1-R(f,228,234));
  const b0=C('scan-live-00','.belt');
  const box=[mix(x+10*d,0,deep),mix(y-8*d,0,deep),mix(w-20*d,1280,deep),mix(h,720,deep)];
  const sw=mix(1936,Math.min(1936,b0[2]*.91),deep), sh=mix(1088,b0[3]+76,deep);
  const enter=R(f,187,202), aperture=[mix(0,box[0],enter),mix(0,box[1],enter),mix(W,box[2],enter),mix(H,box[3],enter)];
  const crop=enter<1?[mix(265,0,enter),mix(194,0,enter),mix(1406,1936,enter),mix(791,1088,enter)]:[(1936-sw)/2,mix(0,b0[1]-19,deep),sw,sh];
  const n=home(f), rim=9*enter;
  if(!cleanUI&&rim>2)bed(c,...aperture,rim,.41);
  ui(n,...aperture,{crop,mode:'stretch',r:rim});
  const tint=R(f,179,185)*(1-R(f,190,202));
  if(tint>0)laser('desktop/'+n,f,...aperture,{crop,amount:tint,heat:.06+.26*R(f,181,192),warp:.24,r:rim});
  if(!cleanUI)coating(c,...aperture,rim,R(f,192,233),.47*enter,2,false);
  if(f>=227)alpha(R(f,227,234),()=>windowPlate('workspace',treeWindow(f),f,{light:.11}));
}
export const treeWindow=f=>track(f,[[227,145,93,990,557],[234,393,157,655,368],[239,424,166,619,348],[247,526,172,480,270]]);

const workTiming=[[289,136,114,1008,491],[298,129,108,1022,501],[304,125,104,1030,508],[312,117,99,1046,522],[316,75,70,1130,575],[320,29,43,1222,629],[328,20,38,1240,642],[341,20,38,1240,642],[348,113,104,1054,505]];
export function workbench(f){
  const exit=R(f,339,357);
  floor(.32);
  alpha(1-exit,()=>{
    c.translate(640,360);c.scale(1-.40*exit,1-.40*exit);c.translate(-640,-360);
    drawWorkbench(f);
  });
  if(f>=344){const p=R(f,344,358),[x,y]=track(f,[[344,586,363],[349,602,362],[357,640,360]]);
    circle(x,y,3+4*Math.sin(p*Math.PI),'#b2accf','#fff3ed',1.4);
  }
}
function drawWorkbench(f){
  let [x,y,w,h]=track(f,workTiming);const grow=R(f,300,316);
  if(cadence12){const p=gesture(f,289,352);x+=10-20*p;y+=6-12*p;w+=20*p;h+=9*p;}
  const viewW=w*(parameterLens?.648+.012*grow:.737+.055*grow), vh=viewW*9/16, cy=y+(h-vh)/2;
  const ix=x+viewW+19,iw=w-viewW-19,iy=y+7,ih=h-14;
  let take=series('knob',f,292,314,24),crop=C('workspace','.comparison'),preview='workspace';
  if(f>=315){
    const ref=f>=337, lead=ref?337:315;
    preview=series(ref?'sweep-ref':'sweep-soft',f,lead,lead+(ref?10:17),22);
    crop=C(preview,'.comparison');take=preview;
  }
  if(!cleanUI&&!bed(c,x-1,cy-1,viewW+2,vh+2,10,.48)){c.save();c.shadowColor='#7f635346';c.shadowBlur=15;c.shadowOffsetY=6;round(x-1,cy-1,viewW+2,vh+2,10,'#e6d8cf');c.restore();}
  if(f<315)ui(preview,x,cy,viewW,vh,{crop,r:9,mode:'stretch'});
  else clip(x,cy,viewW,vh,9,()=>{
    const p=track(f,[[315,.68],[318,.63],[323,.42],[327,.26],[331,.21],[335,.26],[340,.48],[345,.75],[350,.91],[357,.98]])[0];
    const pos=x+viewW*p, change=R(f,328,340), labelScale=viewW/crop[2];
    plate('desktop/graded-soft',x,cy,viewW,vh,{mode:'stretch'});
    alpha(change,()=>plate('desktop/graded-ref',x,cy,viewW,vh,{mode:'stretch'}));
    clip(x,cy,viewW*p,vh,0,()=>plate('P2',x,cy,viewW,vh,{mode:'stretch'}));
    splitLight(c,pos,cy,vh,.42*(1-R(f,348,356)));
    for(const [dx,sw] of [[10,83],[crop[2]-119,110]]){
      ui(preview,x+dx*labelScale,cy+10*labelScale,sw*labelScale,36*labelScale,{crop:[crop[0]+dx,crop[1]+10,sw,36],mode:'stretch',r:8});
    }
    alpha(1-R(f,349,356),()=>{
      line([[pos,cy],[pos,cy+vh]],'#f1d5f0',1.75);
      round(pos-13,cy+vh*.5-10,26,20,7,'#f9f5fae8','#d7bfd5',1);
      line([[pos-4,cy+vh*.5-3],[pos-7,cy+vh*.5],[pos-4,cy+vh*.5+3]],'#4c3a51',1.5);
      line([[pos+4,cy+vh*.5-3],[pos+7,cy+vh*.5],[pos+4,cy+vh*.5+3]],'#4c3a51',1.5);
    });
  });
  if(!cleanUI)coating(c,x,cy,viewW,vh,9,R(f,289,318),.54,2,false);
  const p=R(f,288,298), push=(1-p)*32;
  alpha(p,()=>{
    if(parameterLens){
      const travel=Math.max(0,Math.min(1,(f-293)/21)),i=Math.round(travel*44),mouse=lensMeta.rows[i];
      const w0=iw-9, h0=w0*lensMeta.clip.height/lensMeta.clip.width, bx=ix+4+push, by=cy+(vh-h0)/2+9*(1-p);
      plate('parameter-lens/lens-'+String(i).padStart(2,'0'),bx,by,w0,h0,{mode:'stretch',r:10});
      const contact=R(f,289,294),release=R(f,314,319);
      alpha(contact*(1-release),()=>cursor(bx+mouse.x*w0+13*(1-contact)+8*release,by+mouse.y*h0-10*(1-contact)+14*release,17));
      return;
    }
    if(!cleanUI&&!glassBody(c,ix+push,iy,iw,ih,deep?14:9,deep?.86:.46,deep?.73:.88,deep?Math.sin(Math.PI*p)*4:0)){c.save();c.shadowColor='#55443e45';c.shadowBlur=18;c.shadowOffsetY=8;
    round(ix+push,iy,iw,ih,9,'#f2efee');c.restore();}
    const nativeCrop=f<315?null:C(preview,'.recipe');
    const [sw,sh]=nativeCrop?nativeCrop.slice(2):[352,843];
    const pad=cleanUI?0:12,s=Math.min((iw-pad)/sw,(ih-pad)/sh),cw=sw*s,ch=sh*s,cx=ix+push+(iw-cw)/2,ty=iy+(ih-ch)/2;
    ui(take,cx,ty,cw,ch,{crop:nativeCrop,mode:'stretch',r:4});
    if(f>=324&&f<342){
      const [rx,ry,rw,rh]=C(preview,'#generate'), gx=cx+(rx-nativeCrop[0])/sw*cw, gy=ty+(ry-nativeCrop[1])/sh*ch, bw=rw*s,bh=rh*s;
      const u=R(f,324,332), glow=R(f,330,333)*(1-R(f,335,341));
      alpha(glow,()=>round(gx,gy,bw,bh,6,'#bd83b733','#704e92',2));
      cursor(gx+bw*.66+36*(1-u),gy+bh*.55-85*(1-u),19-2*glow);
    }
    if(f>=293&&f<314){
      const pos=track(f,[[293,.67,.66],[297,.62,.56],[301,.55,.54],[310,.37,.54],[313,.37,.58]]);
      cursor(cx+cw*pos[0],ty+ch*pos[1],19);
    }
    if(f<300)clip(cx,ty,cw,ch,4,()=>prism(f,'ride',cx,ty,cw,ch,1-p));
    if(!cleanUI)coating(c,ix+push,iy,iw,ih,9,R(f,289,318),.56,1,false);
  });
  if(f>=343)alpha(R(f,343,349)*.34,()=>foil(f,.63,0,x,cy,viewW,vh));
}

const archiveBoxes=[[53,167,370,183],[455,167,370,183],[857,167,370,183],[53,376,370,183],[455,376,370,183],[857,376,370,183]];
function archiveTile(i,f,x,y,w,h,select=0,bend=0){
  const record=archive[i], color=record.colors;
  const reveal=R(f,393+i*.9,419+i*.6),wash=R(f,399+i,429+i);
  const r=Math.min(22,h*.23,w*.12);
  const light=R(f,401+i*1.1,453+i)*1.62-.31;
  glassBody(c,x,y,w,h,r,.9+select*.3,.77,Math.min(11,h*.075)*Math.sin(Math.PI*wash)+bend);
  const edge=elasticEdge(x,y,w,h,r,bend);
  alpha(1,()=>{
    c.clip(edge);
    alpha(.31,()=>fill(grad(x,y,x+w,y+h,[0,'#fffdf9'],[.48,'#ffffff12'],[.78,color[3]],[1,color[2]]),x,y,w,h));
    alpha(select*.52,()=>fill(grad(x,y,x+w,y+h,[0,'#f2fbf6'],[.49,'#d6eee4'],[1,'#adc9bd']),x,y,w,h));
    fill(grad(x,y,x,y+h,[0,'#ffffffa8'],[.075,'#fff5'],[.20,'#fff0'],[.79,'#fff0'],[.98,'#e5c8ff54'],[1,'#fff8']),x,y,w,h);
    if(w>84&&h>65){
      const fs=Math.min(30,h*.17,w*.074),u=R(f,411+i,419+i), margin=w*.068;
      const title=displayPair(record.zh,record.en,0,0,fs,'#211b24',w-margin*2,false);
      alpha(u*(1-R(f,463,475)),()=>{
        displayPair(record.zh,record.en,x+margin+title/2,y+h*.54+9*(1-u),fs,'#211b24',w-margin*2);
        text(record.id,x+margin,y+h*.25,Math.min(15,h*.092),'#514652',{mono:true});
      });
      const a=(w-2*margin)/5, yy=y+h*.76, sw=a*mix(.1,1,reveal);
      alpha(1-R(f,471,485),()=>color.forEach((cs,k)=>{const xx=x+margin+k*a;round(xx,yy,Math.max(0,sw-2),h*.11,2,cs);}));
    }
    const beam=x+w*(wash*1.8-.42);
    if(wash>0&&wash<1)alpha((1-wash)*.7,()=>fill(grad(beam-55,y,beam+55,y+h*.15,[0,'#ffe6e100'],[.5,'#fffff19f'],[1,'#dbf0ff00']),x,y,w,h));
  });
  c.strokeStyle=grad(x,y,x+w*.7,y+h,[0,'#ffffff'],[.40,'#fff9'],[.67,'#9a84a37d'],[1,'#fffa']);c.lineWidth=1.6;c.stroke(edge);
  alpha(1,()=>{c.clip(edge);coating(c,x,y,w,h,r,light,.85,i,true);});
}
export function archiveBoard(f){
  const t=R(f,397,421), end=R(f,439,451), pan=R(f,435,460)+(cadence12?.085*gesture(f,393,460):0);
  fill(grad(0,35,W,H,[0,'#d8d3e2'],[.38,'#ece3dc'],[.68,'#e3dfec'],[1,'#bfb9cf']));stageLight(c,'#e9e4ea',.98);
  const beam=R(f,396,470);
  fill(grad(125+560*beam,130,590+560*beam,680,[0,'#a39fb300'],[.48,'#b6b2dc62'],[.62,'#fff2d988'],[1,'#efe8e800']));
  if(f<408)linkStreak(f);
  alpha(t*(1-end),()=>displayPair('参考档案','Reference Archive',640-80*pan,93-17*pan,41,studioInk('#242128'),720));
  for(const [i,target] of archiveBoxes.entries()){
    const [on,...seed]=calendarBarSeeds[i];
    const reveal=R(f,Math.min(on,393+i*.8)-1,404+i*1.15), seat=R(f,399+i,426+i), exit=R(f,453+i*.68,465+i*.57);
    if(reveal<=0)continue;
    if(i===1&&f>=447)continue;
    const [tx,ty,w,h]=archivePose(target.map((v,j)=>mix(seed[j],v,seat)),pan);
    const inset=Math.sin(seat*Math.PI)*11, kick=18*recoil(f,405+i*.9,25);
    alpha(reveal*(1-exit),()=>{
      const y=ty-inset-exit*22-kick;
      if(flexible){const at=398+i*1.1,v=R(f,at,at+19),d=i%3-1,imp=Math.sin(Math.PI*v),o=recoil(f,at+13,16);
        c.translate(tx+w/2,y+h/2);c.rotate((d||.48)*(.075*imp-.035*o));c.transform(1,.026*imp*(i%2?1:-1),-.06*imp,1,0,0);c.translate(-tx-w/2,-y-h/2);}
      archiveTile(i,f,tx+(1-seat)*-20,y,w,h,0,kick*1.42);
      if(seat<.91)eventLight(f,tx,ty-3,w,h,i,7,reveal*(1-seat)*.55);
    });
  }
  if(f>=447)guideBridge(f);
}
function archivePose([x,y,w,h],pan){
  const z=1+.59*pan;
  return [640+(x-640)*z-117*pan,356+(y-356)*z-24*pan,w*z,h*z];
}
function guideBridge(f){
  const enter=archivePose(archiveBoxes[1],R(f,435,460)+(cadence12?.085*gesture(f,393,460):0)).map((v,i)=>mix(v,waterfrontBox(f)[i],R(f,447,459)));
  const open=R(f,458,481),a=R(f,449,468), t=R(f,465,481);
  const [x,y,w,h]=enter.map((v,i)=>mix(v,[742,28,508,664][i],open));
  const gw=w, dx=x;
  alpha(1,()=>{
    if(flexible){const drag=R(f,452,469),tilt=Math.sin(Math.PI*drag),settle=recoil(f,468,13);c.translate(x+w*.8,y+h*.18);c.transform(1,.029*tilt-.012*settle,-.075*tilt+.021*settle,1,0,0);c.translate(-x-w*.8,-y-h*.18);}
    archiveTile(1,f,x,y,w,h,a,flexible?17*Math.sin(Math.PI*R(f,458,478)):0);
    clip(x,y,w,h,9,()=>{
      c.translate(0,9*(1-t));
      if(t>0&&f<474)clip(dx,y,gw,h*t,6,()=>{
        const guide=series('guide-live',f,471,548,41);
        const hh=mix(h,gw*184/650,R(f,465,474));
        const sh=hh/gw*650;
        ui(guide,dx,y,gw,hh,{crop:[0,0,650,sh],mode:'stretch',r:6});
      });
      const sweep=R(f,459,481), beam=x+w*sweep;
      if(sweep>0&&sweep<1)fill(grad(beam-80,y,beam+80,y+h,[0,'#d7ffed00'],[.5,'#f7f9ce9b'],[1,'#d5eaf000']),x,y,w,h);
    });
    alpha(1-t,()=>round(x,y,w,h,9,null,'#6d9279',2));
    const handoff=R(f,453,478);opticGlint(c,x+w*.12+w*.74*handoff,y+3,Math.min(128,w*.25),.65*Math.sin(Math.PI*handoff));
  });
}
export function guideScene(f){
  floor(.27);
  const enter=R(f,470,483), flow=gesture(f,469,535), end=R(f,520,535), bounce=recoil(f,480,22);
  if(f<482)alpha(1-enter,()=>guideBridge(f));
  const x=174-40*flow-23*end,y=169-16*flow-21*bounce,w=816+55*flow,h=w*9/16;
  const edge=elasticEdge(x,y,w,h,16,27*bounce+11*(1-enter));
  alpha(enter,()=>{
    bed(c,x,y,w,h,16,.51,'#292237');
    c.save();c.clip(edge);
    plate('P2',x,y,w,h,{mode:'cover'});
    const color=R(f,486,515);
    alpha(color,()=>plate('desktop/graded-soft',x,y,w,h,{mode:'cover'}));
    c.restore();c.lineWidth=1.6;c.strokeStyle='rgba(255,249,255,.75)';c.stroke(edge);
    fill(grad(x+63,y+h*.88,x+w-40,y+h*.17,[0,'#3b2b4a25'],[.46,'#b6d8ed00'],[1,'#fff0cb25']),x,y,w,h);
  });
  alpha(R(f,479,488)*(1-R(f,525,535)),()=>displayPair('PS 指南','Photoshop Guide',450-15*flow,107-4*flow,35,studioInk('#291f2b'),580));
  guideTools(f);
}
const path=guideData.paths[0].path.match(/-?\d+(?:\.\d+)?/g).map(Number);
const curvePoints=guideData.layers.find(l=>l.adjustment.tool==='tone-curve').adjustment.points;
const yellow=guideData.layers.find(l=>l.adjustment.tool==='hue-saturation').adjustment.ranges.yellows;
function guideTools(f){
  const inP=R(f,479,489), out=R(f,523,535), t=.78*R(f,486,498)+.22*R(f,499,521);
  alpha(inP*(1-out),()=>{
    c.translate(-32*(1-inP)+25*out,35*(1-inP)-13*recoil(f,487,22));
    const follow=R(f,499,510), X=226,Y=440,S=236,T=135;
    const lip=elasticEdge(195,404,304,206,18,16*recoil(f,486,21));
    c.fillStyle=grad(195,404,488,610,[0,'#292137e8'],[.6,'#251b35d6'],[1,'#492e51bf']);c.fill(lip);
    c.lineWidth=1.2;c.strokeStyle='#f3d9ff8e';c.stroke(lip);
    for(let i=0;i<=4;i++){const p=i/4;line([[X+p*S,Y],[X+p*S,Y+T]],'#e9d9fd34',1);line([[X,Y+p*T],[X+S,Y+p*T]],'#e9d9fd34',1);}
    const XY=(a,b)=>[X+(a-42)/224*S,Y+mix(1-(a-42)/224,(b-14)/224,t)*T];
    c.beginPath();for(let i=0;i<path.length;i+=2){const at=XY(path[i],path[i+1]);i?c.lineTo(...at):c.moveTo(...at);}
    c.lineWidth=3;c.strokeStyle='#f2d7ff';c.stroke();
    for(const p of curvePoints){const [x,y]=XY(42+p.input/255*224,238-p.output/255*224);circle(x,y,4.5,'#fff3ff','#9768a6',1.3);}
    const [px,py]=XY(42+128/255*224,238-123/255*224), cx=1016+R(f,502,519)*yellow.saturation*1.52;
    alpha(guide15?R(f,492,497):follow,()=>{
      round(914,458,268,117,15,'#f4edf5d9','#fff9',1);
      displayPair('饱和度','Saturation',1048,493,19,'#39263e',215);
      line([[938,535],[1155,535]],'#cdbbd2',4);line([[1016,535],[cx,535]],'#9460a6',4);circle(cx,535,6,'#fff5ff','#8b579a',1.5);
    });
    alpha(R(f,486,493)*(1-R(f,518,527)),()=>cursor(mix(px,cx,follow)+3,mix(py,535,follow)+6-31*Math.sin(follow*Math.PI),17));
  });
  const a=R(f,474,487)*(1-R(f,527,535)), shift=gesture(f,474,534);
  alpha(a,()=>{
    if(guide15){const x=858-11*shift,y=218-10*recoil(f,485,22),w=337,h=86;bed(c,x,y,w,h,11,.29);c.save();c.beginPath();c.roundRect(x,y,w,h,11);c.clip();c.drawImage(guide15,30,486,837,214,x,y,w,h);c.restore();return}
    const x=910-19*shift,y=228-10*recoil(f,485,22),w=306,h=w*157/650;
    bed(c,x,y,w,h,10,.38);ui(series('guide-live',f,471,548,41),x,y,w,h,{crop:[0,0,650,157],mode:'stretch',r:10});
  });
}
export function handoffWorkspace(f){
  floor(.28);
  const p=R(f,534,548),start=[742,28,508,664],target=[107,56,1066,599];
  const [x,y,w,h]=start.map((v,i)=>mix(v,target[i],p)), edge=x+w*(1-p);
  if(p<1)alpha(1-p,()=>{
    const gx=mix(111,250,p),gy=mix(153,66,p),gw=mix(871,936,p),gh=gw*9/16;
    const path=elasticEdge(gx,gy,gw,gh,12,24*Math.sin(Math.PI*p));c.clip(path);
    plate('desktop/graded-soft',gx,gy,gw,gh,{mode:'cover'});
  });
  if(p>0)clip(edge,y,w*p,h,7,()=>windowPlate('before-mode',[x,y,w,h],f));
  alpha(Math.sin(p*Math.PI),()=>line([[edge,y+4],[edge,y+h-4]],grad(edge,y,edge,y+h,[0,'#fff1d8'],[.5,'#aebbe4'],[1,'#e7a4a7']),2));
  if(f>=551)modeView(f);
}
function modeView(f){
  const z=track(f,[[551,.55],[554,.70],[559,1.48],[563,2.58],[569,2.69],[574,2.71],[578,2.73]])[0];
  const b=receipt.checks.modeClick,px=track(f,[[551,234],[554,225],[559,372],[563,539],[570,557],[578,552]])[0];
  const py=track(f,[[551,184],[554,196],[559,277],[563,343],[573,339],[578,339]])[0];
  const x=px-b.x*z,y=py-b.y*z;
  const a=R(f,551,556);
  alpha(a,()=>{
    if(!blackStage)fill('#eae3dd');
    const take=f<571?'before-mode':series('mode-flight',f,571,578,11), end=R(f,578,580);
    ui(take,x,y,1936*z,1088*z,{mode:'stretch',r:8});
    if(f>=571&&f<577){
      const [ix,iy,iw,ih]=C('before-mode','.comparison'), hold=1-R(f,573,577);
      if(hold>0)clip(x+ix*z,y+iy*z,iw*z*hold,ih*z,0,()=>ui('before-mode',x,y,1936*z,1088*z,{mode:'stretch',r:8}));
    }
    if(f>=561){const k=R(f,561,570),pulse=R(f,570,576);
      if(pulse>0)circle(px,py,12+22*pulse,null,`rgba(164,86,182,${.68*(1-pulse)})`,2.9);
      cursor(px+64*(1-k),py+80*(1-k),34-6*Math.sin(Math.PI*pulse));
    }
    if(end>0)fill(`rgba(28,28,28,${end})`);
  });
}
export function controlCloseup(f){floor(.28);modeView(f);}

export function colorSpace(f){
  const sample=Math.max(0,Math.min(118,f-680)),index=Math.round(sample),n='orbit-'+String(index).padStart(2,'0');
  const b=receipt.checks.orbit.box, p=receipt.checks.orbit.path[index];
  const grow=R(f,682,706)*.13, release=R(f,720,733)*.24,sh=b.height*(.96-grow+release-(cadence12?.031*gesture(f,682,718):0)),sw=sh*16/9;
  const x=b.x+(b.width-sw)*.51,y=b.y+(b.height-sh)*.42;
  // The grey viewer surface belongs inside the viewer, not behind the shot.
  // Keep the original drag path and camera crop, with its corners in frame.
  const retreat=gesture(f,682,737);
  const vw=blackStage?mix(1128,1062,retreat):W,vh=blackStage?vw*9/16:H;
  const vx=(W-vw)/2,vy=(H-vh)/2-11*retreat;
  const crop=blackStage?[x+b.width*.016,y+b.height*.046,sw-b.width*.032,sh-b.height*.092]:[x,y,sw,sh];
  const px=vx+(p.x-crop[0])/crop[2]*vw,py=vy+(p.y-crop[1])/crop[3]*vh;
  if(blackStage){
    c.save();c.shadowColor='#a995d341';c.shadowBlur=26;c.shadowOffsetY=6;
    round(vx,vy,vw,vh,13,'#c7c3cf');c.restore();
  }
  ui(n,vx,vy,vw,vh,{crop,mode:'stretch',r:blackStage?13:0});
  if(blackStage&&!cleanUI)round(vx+.5,vy+.5,vw-1,vh-1,13,null,'#fbf1ff8a',1.1);
  alpha(fusion?.25:.42,()=>{
    c.globalCompositeOperation='screen';
    circle(px+22,py-24,185,halo(px+22,py-24,185,'#f5c7b8a8','#f5c7b800'));
    fill(grad(px-95,py-125,px+80,py+101,[0,'#e1b1ff00'],[.47,'#b9e2ff00'],[.54,'#e5ddea45'],[.63,'#ecbaeb00'],[1,'#f5d2ba00']));
  });
  const drag=R(f,688,692)*(1-R(f,720,724));
  cursorLight(c,px+18,py-14,.36+.28*drag);
  if(deep&&drag>0){
    const band=R(f,688,723), fall=Math.sin(Math.PI*band);
    opticGlint(c,px+30+18*band,py-14,84,.20*fall,-.37);
  }
  alpha(drag*.8,()=>circle(px+4,py+5,14+4*R(f,692,721),null,'#fff8dc',1.4));
  cursor(px,py,27-3*drag);
}

export function styleScene(f){
  const p=R(f,733,741), z=gesture(f,735,790);
  if(p<1)colorSpace(f);
  const carry=gesture(f,740,792), launch=R(f,780,792);
  const ring=recoil(f,739,23), ww=mix(1048,1310,z)+28*ring,hh=ww*9/16,xx=640-ww/2-32*carry,yy=(720-hh)/2-20*carry;
  const destination=nightWindow(792);
  const box=[xx,yy,ww,hh].map((v,j)=>mix(v,destination[j],launch));
  if(p>0)alpha(1,()=>{
    c.clip(elasticEdge(mix(435,0,p),mix(202,0,p),mix(433,W,p),mix(300,H,p),13*(1-p),32*Math.sin(p*Math.PI)));
    floor(mix(.22,.27,launch));
    const [x,y,w,h]=box, swap=R(f,781,792), phase=measuredCurve(f,[[733,0],[746,1],[755,2],[764,3],[773,4],[783,6]])[0];
    const i=Math.min(5,Math.floor(phase)), q=phase-i, a=q*q*(3-2*q);
    const shell=elasticEdge(x,y,w,h,11,22*ring+17*recoil(f,783,11));
    if(!cleanUI)bed(c,x,y,w,h,11,.52*(1-swap));
    c.clip(shell);
    if(swap<1&&blackStage){
      plate(themeTake(f),x,y,w,h,{mode:'stretch'});
    }else if(swap<1){
      withContext(themeCtx,()=>{
        themeCtx.clearRect(0,0,W,H);ui('home-style-'+i,0,0,W,H,{mode:'stretch'});
        alpha(a,()=>ui('home-style-'+(i+1),0,0,W,H,{mode:'stretch'}));
        // The real native photo belt advances ~50 screenshot pixels per capture.
        // Undo that offset in each donor and replay it continuously on one belt.
        const y0=296, h0=615, beltY=y0*H/1088, beltH=h0*H/1088;
        const pos=measuredCurve(f,[[733,0],[746,-50],[755,-102],[764,-153],[773,-205],[778,-258],[783,-308]])[0];
        const drawBelt=j=>ui('home-style-'+j,(pos-beltOffsets[j])*W/1832-36,beltY,W+72,beltH,
          {crop:[0,y0,1936,h0],mode:'stretch'});
        clip(0,beltY,W,beltH,0,()=>{drawBelt(i);alpha(a,()=>drawBelt(i+1));});
      });
      c.drawImage(themeLayer,x,y,w,h);
      const at=x+w*(-.18+1.42*gesture(f,735,789));
      fill(grad(at-w*.22,y,at+w*.22,y+h*.46,[0,'#e5ccff00'],[.44,'#dfc7ff22'],[.53,'#fff8ee49'],[1,'#f0dffc00']),x,y,w,h);
    }
    alpha(swap,()=>pillarScan(f,x,y,w,h));
    if(!cleanUI){c.lineWidth=1.7;c.strokeStyle='#f5ecf97b';c.stroke(shell);}
  });
}
const nightWindow=f=>track(f,[[792,190,93,900,506],[797,169,54,942,612],[812,166,51,948,618],[817,151,41,978,638],
    [821,85,18,1110,684],[823,-18,-8,1316,740],[827,-22,-10,1324,744],[835,0,0,1280,720]]);
export function exportView(f){
  const [x,y,w,h]=nightWindow(f);
  if(f<824)floor(.27);
  const p=R(f,791,801), exit=R(f,816,825);
  if(!cleanUI&&f<823)bed(c,x,y,w,h,9*(1-exit),.46*(1-exit),'#1f233b');
  clip(x,y,w,h,9*(1-exit),()=>{
    pillarScan(f,x,y,w,h);
    alpha(R(f,792,794)*(1-R(f,794,799))*.15,()=>prism(f,'shop',x,y,w,h,.40));
    alpha(p*(1-exit),()=>{
      const k=w/948, tx=x+18*k,ty=y+(18-44*exit)*k;
      round(tx,ty,144*k,29*k,5*k,'#1d1a23bb');brandIcon(tx+4*k,ty+3*k,23*k);
      text('PARITONE',tx+31*k,ty+15*k,14*k,'#fbf7f4',{weight:650});
      const mw=292*k,mh=mw*exportRatio, mx=x+w-mw-18*k+exit*112, my=y+h-mh-21*k+57*exit;
      cleanModal(mx,my,mw,mh,f,807,811,817);
    });
  });
  if(!cleanUI&&f<823)coating(c,x,y,w,h,9*(1-exit),R(f,792,822),.68*(1-exit),2,false);
}
const exportCrop=receipt.shots['export-native'].crop;
export const exportRatio=exportCrop[3]/exportCrop[2];
export function cleanModal(x,y,w,h,f=-1,start=952,press=959,done=965){
  const r=w*.039;
  contactShadow(c,x,y,w,h,r);
  if(!cleanUI&&!glassBody(c,x,y,w,h,r,.69,.86)){c.save();c.shadowColor='#271d3855';c.shadowBlur=w*.05;c.shadowOffsetY=w*.022;
  round(x,y,w,h,r,'#f9f7fa');c.restore();}
  // Trim the captured backdrop and use the exact glass panel only.
  ui('export-native',x,y,w,h,{crop:[5,5,exportCrop[2]-10,exportCrop[3]-10],mode:'stretch',r});
  if(!cleanUI)coating(c,x,y,w,h,r,R(f,start-5,done+6),.88,2,false);
  if(f>=done){
    const b=receipt.shots['export-end'].boxes['dialog[open]'];
    const q=R(f,done-1,done+3);
    alpha(q,()=>{
      round(x+w*.032,y+h*.744,w*.287,h*.155,10,'#86bd9c19','#74a28b90',1.05);
      ui('export-end',x+w*.035,y+h*.927-h*.016*(1-q),w*.133,h*.048,{crop:[b.x+24,b.y+307,85,16],mode:'stretch'});
    });
  }
  if(f>=start&&f<=done+4){
    const p=R(f,start,press), push=R(f,press-1,press+1)*(1-R(f,press+1,press+5));
    const bx=x+w*.055,by=y+h*.742,bw=w*.263,bh=h*.14;
    alpha(push,()=>round(bx,by,bw,bh,8,'#79509129','#9668a6',1.65));
    cursor(mix(x+w*.42,bx+bw*.57,p),mix(y+h*.61,by+bh*.54,p),mix(w*.037,w*.029,push));
  }
  if(!cleanUI)round(x+.65,y+.65,w-1.3,h-1.3,r,null,'#c3b6cb',1.35);
}

export function recentWindows(f){
  floor(.3);
  const items=[[series('scan-live',f,1089,1107,52),1087,1107,960,540,-1],[series('orbit',f,1035,1153,119),1101,1116,1040,585,1],[series('guide-live',f,1108,1128,41),1110,1127,452,591,-1],[series('scan-dark',f,1121,1148,26),1121,1153,1120,630,1]];
  for(const [i,[n,start,end,w,h,dir]] of items.entries()){
    const p=R(f,start,start+4), q=R(f,end-4,end+1), z=R(f,start+2,start+7), bounce=Math.sin(Math.PI*p)*13;
    if(!p||q>=1)continue;
    const travel=(f-start)/(end-start),s=mix(.88,1.04,z)-.10*q+.037*Math.sin(travel*2.4);
    const x=640-w*s/2+dir*((1-p)*181+q*145-bounce-(cadence12?100:40)*travel),y=360-h*s/2+(1-p)*38-q*17-(cadence12?24:15)*travel;
    const thermal=i===3?R(f,1142,1147):0, dissolve=i===3?R(f,1146,1151):q;
    alpha(p*(1-dissolve),()=>{
      c.translate(x+w*s/2,y+h*s/2);c.rotate(dir*(.033*(1-p)-.012*travel-.014*q));
      if(flexible){const push=Math.sin(Math.PI*p),land=recoil(f,start+3,7);c.transform(1,dir*.025*push,-dir*(.105*push-.048*land+.055*q),1,0,0);c.translate(dir*18*land,-8*land);}
      const box=[-w*s/2,-h*s/2,w*s,h*s];
      windowPlate(n,box,f,{light:(1-z)*.18});
      if(thermal>0)laser('desktop/'+n,f,...box,{amount:thermal,heat:.32,warp:.22,r:8});
    });
  }
}

export function wallPhoto(n,box,f,i){
  const [x,y,w,h]=box,r=deep?Math.min(27,w*.10,h*.19):Math.min(13,w*.045,h*.12), bw=Math.min(w,h)*(deep?.006:.012);
  if(!deep||f>=81||!bed(c,x,y,w,h,r,.56,'#18131f'))round(x,y,w,h,r,'#211b26');
  const pan=R(f,57+i*.7,82+i*.6),internal=new URLSearchParams(location.search).has('motion20')?R(f,50,57)*(1-R(f,71,81)):0,travel=Math.max(0,Math.min(1,(f-50)/31)),zoom=.013+.032*pan+.109*internal;
  clip(x+bw,y+bw,w-2*bw,h-2*bw,r*.84,()=>plate(n,x+bw-w*zoom*((i%2?.75:.28)+internal*(i%2?-1:1)*(travel-.5)*.75),y+bw-h*zoom*(.45+.23*travel*internal),w-2*bw+w*zoom,h-2*bw+h*zoom));
  clip(x,y,w,h,r,()=>{
    const k=R(f,53+i*.6,65+i),s=R(f,83+i*.4,98+i*.2), xx=x+w*(s*1.55-.30);
    fill(grad(x,y,x+w*.11,y+h,[0,'#fbf0fc60'],[.12,'#ffffff00'],[.79,'#ffffff00'],[1,'#30203663']),x,y,w,h);
    if(s>0&&s<1)alpha(Math.sin(Math.PI*s)*.5,()=>fill(grad(xx-w*.24,y,xx+w*.24,y+h*.1,[0,'#f5c9ed00'],[.4,'#fed8fc88'],[.57,'#cdeaff99'],[1,'#fbc29600']),x,y,w,h));
    if(i<5&&h>110)alpha(k*.82,()=>{
      const yy=y+8, rr=Math.min(3.6,bw*.75);for(let j=0;j<3;j++)circle(x+12+9*j,yy,rr,['#df9aa8','#ead2b7','#b8d9d8'][j]);
    });
  });
  round(x+.6,y+.6,w-1.2,h-1.2,r,null,'#f9f0f29e',1.25);
  const turn=R(f,81,99),arrival=R(f,52+i*.4,70+i);
  coating(c,x,y,w,h,r,i%2?1.24-1.63*turn:-.29+1.65*turn,.65+.29*Math.sin(Math.PI*arrival),i%4);
}
