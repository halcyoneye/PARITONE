import {frames,fps,shotAt} from './shots.mjs';
import {c,canvas,W,H,PAPER,BLANK,DARK,INK,fill,round,clip,pose,alpha,font,text,center,badge,circle,line,grad,halo,scope,hash,mix,key,R,ramp,ease,foil,floor,cursor,media} from './draw.mjs';
import {miniRows,mapUI} from './interfaces.mjs';
import {bikeGraphic,bikeMacro} from './bike.mjs';
import {openingType,openingPhrase,displayOpeningPhrase24,promptCard,connector,publishCard,brandApproach,brandTitle,ending} from './calibrated.mjs';
import {drawMeasuredMap,track} from './measured-map.mjs';
import {drawMeasuredCalendar} from './measured-calendar.mjs';
import {drawMeasuredDrivetrain} from './measured-drive.mjs';
import {measuredShop,measuredOrder,measuredEditor,shopPanel,orderPanel,detailPanel,spareBookingCard,flower} from './measured-commerce.mjs';
import {measuredRides,measuredProfile,measuredPhone,rideScreen,statsCard,toolbarStrip} from './measured-rides.mjs';
import {gridToExport,inspectionTransition,measuredGrid} from './measured-inspection.mjs';
import {inspectionLight} from './prism.mjs';
import {calendarBridge} from './calendar-motion.mjs';
import {repairLight,securitySignals} from './security-motion.mjs';
import {prism} from './prism.mjs';
import {openingFragments} from './opening-motion.mjs';
import {fileTree} from './tree-motion.mjs';
import {photoWall} from './photo-wall.mjs';
import {terminal} from './terminal-motion.mjs';
import {plate,native,pair,proof,prepareFrames} from './plates.mjs';
import {ui,homeHero,workbench,archiveBoard,guideScene,handoffWorkspace,controlCloseup,colorSpace,styleScene,exportView,recentWindows,wallPhoto,cleanModal,exportRatio} from './product-scenes.mjs';
import {displayPair} from './plates.mjs';
import {warmIntro} from './laser.mjs';
import {deep,blackStage,materialFrame,stageLight,studioInk} from './fusion-materials.mjs';
import {cadence12,gesture} from './cadence.mjs';

const motion24=new URLSearchParams(location.search).has('motion24');
const wall32=new URLSearchParams(location.search).has('wall32')?await import('./wall-motion32.mjs'):null;
const wall31=!!wall32||new URLSearchParams(location.search).has('wall31');
const wallModule=wall31||new URLSearchParams(location.search).has('wall30')?await import('./wall-motion30.mjs'):null;
const wall30=wallModule?.wall30;

await Promise.all([document.fonts.load('32px Olive','借色'),document.fonts.load('32px Passeggero','Borrow a Tone')]);

const glyphs=['/','<','>','*','/','-','\\','/','>','<','/','/','–','>','/','/'];
function glyphField(f,first=23,last=52,max=16,gain=1){
  for(let i=0;i<max;i++){
    const at=first+(last-first)*i/max, p=R(f,at,at+4);
    const x=640+(hash(i*13+7)-.5)*1110*gain,y=360+(hash(i*13+6)-.5)*505*gain;
    alpha(p,()=>text(glyphs[i],x-17*(1-p),y,36,i%6===0?'#b65738':'#22211d',{mono:true}));
  }
}
const codeParts=['const route = await','trackDistance();','app.sync(calendar);','// connect app','[status] = ready','render(bike);','import { Map }','async function','{ source: app }','confirm(order);','routes.map((item)','rental.start();','app.connect()','background =','#f2a16d','new Route()','return response','console.log','{ calendar }','BikeFilters','publish(app);'];
function codeCloud(f,prop=1,contract=0){
  for(let i=0;i<codeParts.length;i++){
    const col=(i%4),row=Math.floor(i/4), x=57+col*308+hash(i+4)*85,y=86+row*106+hash(i+33)*43;
    const posx=mix(x,635,contract),posy=mix(y,359,contract);
    alpha(prop*(.48+.52*hash(i+2)),()=>{
      const ty=y+14;
      text(codeParts[i],posx,posy,13+i%4*3,i%5===0?'#8c4f24':'#443b34',{mono:true});
      text('// '+['preview','update status','session ready','connect module'][i%4],posx+8,posy+13,9,'#b08b71',{mono:true});
      if(i%3===0){circle(posx-9,posy-1,5,'#e6a242');line([[posx-12,posy+6],[posx+45,posy+6]],'#f3b989',.8);}
      if(i%4===1)circle(posx+130,ty-contract*(y-360),4,'#35302b');
    });
  }
}
function question(f){
  if(f<44){openingType(f);return;}
  openingFragments(f);
  if(motion24&&f>=49.5){
    const b=openingPhotoBox(f);
    alpha(R(f,49.5,52),()=>{
      if(wall31){wallModule.cleanPhoto(2,...b);return;}
      wallPhoto('wall-2',b,f,2);
      clip(...b,17,()=>prism(182+(f-50)*.3,'ride',...b,.83*(1-R(f,50,61))));
    });
  }
  openingPhrase(f);
  if(f>=50&&!motion24)foil(f,R(f,49,52)*.79,0,89,545,530,194);
}
const openingPhotoBox=f=>[key(f,[[50,89],[52,89],[58,101]]),key(f,[[50,545],[52,545],[58,460]]),key(f,[[50,530],[52,530],[58,481]]),key(f,[[50,194],[52,194],[58,270]])];
function fragments(f){
  const carry=new URLSearchParams(location.search).has('motion20');
  const wall=wall32?wall32.referenceWall(f):wall30?wall30(f):f>=81?photoWall(f):null;
  const blend=(a,b,delay,phase)=>{
    const t=R(f,78+delay,83+delay),d=R(f,82,99),lift=1-R(f,52+phase,58+phase);
    return a.map((v,i)=>mix(v,b[i],t)+(i===0?d*(640-b[0]-b[2]/2)*.28:i===1?lift*9+d*(360-b[1]-b[3]/2)*.26:0));
  };
  const product=blend([-100,-33,689,309],[251,155,542,319],.05,0);
  const orderBox=blend([785,-20,638,341],[662,139,449,302],.52,0);
  const phone=blend([-42,396,263,565],[269,272,186,316],.63,1);
  const map=blend([89,545,330,207],[454,437,309,225],.27,-4);
  if(motion24){
    const photo=openingPhotoBox(f),d=R(f,60,80);
    for(let j=0;j<4;j++)map[j]=mix(photo[j],map[j],d);
    if(f<72){phone[0]+=26*(1-R(f,66,72));phone[1]-=20*(1-R(f,66,72));}
  }else if(f>=53&&f<(carry?81:78)){const q=R(f,53,58)*(carry?1-R(f,72,81):1);map[0]+=q*161;map[1]+=q*18;map[2]-=q*68;map[3]+=q*43;}
  const shop=blend([711,416,667,442],[688,372,409,270],.3,2);
  if(carry&&f<81){const v=Math.max(0,(f-50)/31),pull=v*(1-v)*4,lead=1-R(f,74,81);for(const [k,box] of [product,orderBox,phone,map,shop].entries()){const x=box[0]+box[2]/2-640,y=box[1]+box[3]/2-360,depth=[1,.72,.64,.88,1.13][k];const carryPull=motion24&&k===3?pull*R(f,52,55):pull;box[0]+=x*.12*depth*carryPull;box[1]+=y*.105*depth*carryPull;box[2]*=1+.034*depth*carryPull*lead;box[3]*=1+.034*depth*carryPull*lead}}
  const layer=(box,from,to,i,draw)=>{
    const tint=1-R(f,from+2,from+8),out=R(f,94+i*.35,99.4);
    const exit=i===1||i===3?R(f,96.8,100.3):R(f,98.8,101);
    const strength=(motion24?(i===2?1:i===3?R(f,53.1,53.7):i===0?R(f,51.8,54.8):i===1?R(f,52.5,55.3):R(f,from-1,to)):R(f,from-1,to))*(1-exit);
    const paint=()=>{
      wallPhoto('wall-'+i,box,f,i);
      clip(...box,carry?Math.min(27,box[2]*.10,box[3]*.19):2,()=>{
        if(motion24&&(i===0||i===1)){
          const [x,y,w,h]=box,p=R(f,i===0?52:54,i===0?59:66);
          alpha(.68*(1-p),()=>fill(grad(x,y,x+w*.5,y+h,[0,'#b76fc944'],[.7,'#715bc234'],[1,'#120c20a0']),x,y,w,h));
          alpha(.54*Math.sin(Math.PI*p),()=>line([[x+w*.08,y+h*p],[x+w*.92,y+h*p]],'#ffe4fa',1.4));
        }else prism(i===2&&motion24?182+(f-50)*.3:182+i*.92+(f-from)*.3,i%2?'shop':'ride',...box,motion24&&i===2?.83*(1-R(f,50,61)):Math.max(tint*.72,out*.87));
      });
    };
    if(wall)wall.layer(i,box,strength,[190,107,144,48,109][i],paint);else alpha(strength,paint);
  };
  {
    const extraDrift=1-R(f,80,85);
    const extra=(i,box,opacity,z)=>{
      const paint=()=>wallPhoto('wall-'+i,box,f,i);
      wall?wall.layer(i,box,opacity,z,paint):alpha(opacity,paint);
    };
    extra(5,[258-25*extraDrift,24-35*extraDrift,220,408],R(f,78,82)*(1-R(f,96,99.4)),58,spareBookingCard);
    extra(6,[1112+74*extraDrift,102-12*extraDrift,145,204],R(f,80,84)*(1-R(f,95.8,99.8)),-45,(...a)=>statsCard(...a,1090));
    extra(7,[826+17*extraDrift,89-19*extraDrift,181,37],R(f,80,84)*(1-R(f,96,99)),96,(x,y)=>badge('Lights  of  Parental Suite',x,y,{w:181,h:37,size:13,r:6,bg:'#211e23'}));
    extra(8,[63-52*extraDrift,433+10*extraDrift,184,39],R(f,81,85)*(1-R(f,96,100)),252,(x,y)=>badge('Rent for  62$     ↳',x,y,{w:184,h:39,fg:'#181618',bg:'#f3eee6',size:20}));
    layer(shop,54,57,3,()=>shopPanel(...shop,221));
    if(!motion24)layer(phone,54,58,4,()=>rideScreen(...phone,f<74?485+Math.max(0,f-60)*.75:Math.min(520,498+(f-74)*2.5)));
    layer(map,50,52,2,()=>clip(...map,3,()=>{
      const [x,y,w,h]=map;
      fill(grad(x,y,x+w,y+h,[0,'#e8d7ab'],[.27,'#f2e6ce'],[.68,'#cec394'],[1,'#eee0bc']),x,y,w,h);
      c.save();c.translate(x,y);c.scale(w/309,h/226);
      const route=new Path2D('M -8 114 C 17 106 31 107 43 106 L 55 145 Q 75 167 106 157 L 135 149 Q 159 143 199 142 C 207 141 201 114 210 108 L 244 86 L 278 82 Q 296 78 282 99 Q 282 107 312 98');
      c.lineCap='round';c.lineJoin='round';c.strokeStyle='#a97842';c.lineWidth=3.5;c.stroke(route);circle(209,108,4,'#28a8e9','#fbf4ec',1.4);c.restore();
    }));
    layer(orderBox,51,52,1,()=>{
      if(f<65){fill('#b9bbb5',...orderBox);return;}
      orderPanel(...orderBox,799);
    });
    layer(product,51,52,0,()=>detailPanel(...product,737));
    if(motion24)layer(phone,56,58,4,()=>{});
    wall?.finish();
  }
  if(motion24&&f<57){
    c.save();
    const visible=[[map,52],[product,51.8],[orderBox,52.5],[shop,53.1],[phone,55]];
    for(const [[x,y,w,h],at] of visible){
      if(f<at)continue;
      const mask=new Path2D();mask.rect(0,0,W,H);mask.roundRect(x,y,w,h,Math.min(17,w/2,h/2));
      c.clip(mask,'evenodd');
    }
    openingFragments(f);c.restore();
  }
  else openingFragments(f);
  if(motion24){
    const m=Math.round(f*60/25);
    if(m<161){displayOpeningPhrase24(f);return;}
    const words=m<171?['色彩匹配','Color Matching']:['仿色','Matching'];
    const handoff=R(m,171,179);
    alpha(1-R(m,177,185),()=>displayPair(...words,640-27*handoff,360-8*handoff,35,studioInk('#1b171a'),850));return;
  }
  alpha(1-R(f,69,77),()=>{const q=new URLSearchParams(location.search).has('motion21')?Math.max(0,Math.min(1,(f-50)/27)):0;c.save();c.translate(640,362);const z=1-.18*q;c.scale(z,z);displayPair('参考仿色','Color Matching',-10*R(f,67,75)-12*q,-13*q,40,studioInk(INK),515);c.restore()});
}
function store(f){
  alpha(R(f,178,182),()=>homeHero(f));
  if(f<190)promptCard(f,1-R(f,183,190));
}
const trailContours=[
  new Path2D('M -146 65 C 17 60 112 110 225 105 S 402 56 539 91 C 692 127 434 159 493 204 C 514 219 538 216 553 239 C 566 260 375 258 349 279 C 311 310 330 323 294 341 C 223 373 128 354 52 349 L -142 357'),
  new Path2D('M 699 391 C 782 366 862 320 957 318 C 1041 319 1080 399 1055 449 C 1034 492 1097 500 1151 523 C 1233 568 1272 590 1341 607'),
];
function trail(f){
  media(0,0,W,H,BLANK);
  proof(0,0,W,H,1,true,'P2','M3',f);
  const p=R(f,317,347), [x,y]=track(f,[[317,639.5,360],[320,641,359],[325,647,358],[331,651,357],[337,649,357],[342,643,359],[347,639.5,360]]);
  for(let i=0;i<6;i++){
    c.save();c.translate(-80*p+i*31,-30+i*15);c.scale(1+i*.045,1+i*.025);
    c.strokeStyle=`rgba(194,175,133,${.07+i*.025})`;c.lineWidth=1.1;c.stroke(trailContours[0]);c.restore();
    c.save();c.translate(-68*p+i*51,103*p-i*8);c.strokeStyle=`rgba(166,151,114,${.17+i*.036})`;c.lineWidth=1.25;c.stroke(trailContours[1]);c.restore();
  }
  c.save();c.beginPath();c.moveTo(mix(-49,61,p),733);c.bezierCurveTo(mix(200,280,p),mix(613,587,p),mix(453,473,p),mix(543,469,p),x,y);
  c.strokeStyle=grad(0,710,x,y,[0,'#eea35a98'],[.61,'#f68b2bd2'],[1,'#ff8b18']);c.lineWidth=mix(16,10,p);c.filter=`blur(${mix(4.2,1.6,p)}px)`;c.stroke();c.restore();
  circle(x,y,mix(11.65,12.15,p),'#299fe1','#fffbea',3.45);
}
function events(f){
  const cards=[[381,332,622,76,391],[192,527,193,76,391],[684,110,198,78,393],[181,168,377,82,395],[820,462,226,78,397],[124,602,174,66,399],[970,273,93,54,405],[370,616,83,59,406],[663,469,98,57,407]];
  for(const [i,[x,y,w,h,s]] of cards.entries()){
    const enter=R(f,s-1,s+3),fade=i<5?1-R(f,401+i,411+i):1, d=R(f,404,415);
    alpha(enter*fade,()=>{
      c.save();c.filter=`blur(${mix(13,6,d)}px)`;
      round(x+mix(-38,17,enter),y+18*d,w*(.57+.43*enter),h,7,grad(x,y,x+w,y,[0,i%2===0?'#e4a7e4':'#c5ccf5'],[.5,'#ec97d3'],[.72,'#f3a85d'],[1,'#f6c98a77']));
      c.restore();
    });
  }
}
function github(f){
  if(f===559){measuredRides(f);return;}
  const [top,ox,z]=track(f,[[560,195,-2967,4.05],[563,200,-2944,4.02],[570,196,-2924,4.00],[578,197,-2917,4]]);
  fill(grad(0,0,420,490,[0,'#ddd8d3'],[.7,'#e7e2de'],[1,'#eae5e1']));
  fill(grad(0,451,1080,720,[0,'#a7b9c6'],[.39,'#9eb3c3'],[1,'#809db0']),0,447,W,273);
  toolbarStrip(ox,top,1190*z,64*z,R(f,562,563.7));
  const [x,y]=track(f,[[560,598,536],[561,579,485],[563,557,408],[566,552,398],[571,548,403],[576,538,395],[578,566,396]]);
  cursor(x,y,81);
}
function reprise(f){
  if(f<1151)recentWindows(f);
  const bits=R(f,1147,1151)*(1-R(f,1159,1164));
  if(f<1154)alpha(R(f,1148,1151),()=>openingFragments(f,true));
  for(let i=0;i<21;i++){
    const hue=i%4, x=636+(hash(i*13+7)-.5)*970,y=357+(hash(i*13+6)-.5)*489;
    const p=R(f,1150+i%3*.55,1162), tint=R(f,1151,1157);
    const color=tint<.42?(hue===2?studioInk('#ad6346','#ffbb92'):studioInk('#3a362f','#e5daee')):['#9d7cbe','#91bad8','#d98e55','#b68bd1'][hue];
    const side=x<640?-1:1;
    alpha(bits*(.75-.35*tint)*(.71+.29*hash(i+7)),()=>{
      c.translate(mix(x,640+side*17,p),mix(y,358+side*5,p));c.rotate(side*.34*p);
      text(glyphs[i%glyphs.length],0,0,mix(33,12,p),color,{mono:true});
    });
  }
  brandApproach(f);
}

function order(f){
  const s=mix(1,1.08,R(f,814,823));
  floor(.15);
  pose(640,360,s,()=>{
    clip(-468,-295,936,590,4,()=>{
      media(-468,-295,936,590,'#8c8a80');
      fill(grad(0,-295,0,295,[0,'#ebe3d5'],[.24,'#ccbeb0'],[.48,'#9f998d'],[1,'#77746a']),-468,-295,936,590);
      badge('TRAILHEAD',-449,-279,{w:113,h:23,size:10});
      badge('CONFIRMED',328,-280,{w:117,h:24,size:10,bg:f<802?'#ce9cdb':'#efa945',fg:INK});
      alpha(R(f,792,798),()=>text('Order ✿ Complete',-431,-153,121,'#fffdf5',{space:-6}));
      badge('View order',270,259,{w:149,h:25,bg:f<806?'#efeee9':f<814?'#e7a95f':'#3e3930',fg:f<814?INK:'#fff',size:10});
      scope(430,271,11);
      if(f<799)foil(f,.24*(1-R(f,792,799)),0,-468,-295,936,590);
    });
  });
}
function pov(f){
  exportView(f);
}
function scan(f){
  inspectionTransition(f);
}
function grid(f){
  foil(f,1-R(f,889,900),2);
  const intro=R(f,892,904);
  alpha(intro,()=>{
    for(let i=0;i<=16;i++)line([[i*80,0],[i*80,720]],'#faf8ee',1.15);
    for(let j=0;j<=9;j++)line([[0,j*80],[1280,j*80]],'#fffdf3',1.15);
    for(let j=0;j<12;j++)for(let i=0;i<21;i++)if(hash(i+j*21+32)>.67)circle(i*64,j*64,hash(i+j*21)>.90?5:2.2,'#fffff5aa');
  });
  alpha(R(f,898,907),()=>{
    clip(593,77,539,527,3,()=>{
      if(f>=904)bikeMacro(705,593,77,539,527,true);
      foil(f,1-R(f,903,911),0,593,77,539,527);
      for(let i=0;i<6;i++)line([[593+i*95,77],[593+i*95,605]],'#e3e7e577',1);
      for(let j=0;j<6;j++)line([[593,77+j*89],[1132,77+j*89]],'#e3e7e577',1);
    });
  });
  alpha(R(f,909,916),()=>{
    round(-14,279,185,173,9,'#1b1b1a');
    for(let i=0;i<4;i++)line([[0,306+i*28],[160,306+i*28]],'#948c7744');
    line([[0,376],[27,344],[54,355],[88,359],[116,399],[143,373],[163,373]],'#cab47b',1.7);
    bikeMacro(710,158,118,144,112,true);
    text('+39%',250,341,39,'#2e2c26',{space:-1});
    text('6/8',249,492,27,'#2f2c25');circle(315,493,17,'#191815');
    text('2.8',1212,47,55,'#2e2c28');
    round(485,-24,135,146,9,'#171715');miniRows(494,12,117,5,19);
    badge('Overview',1110,678,{w:152,h:33,fg:'#fff9e8',size:17});
  });
}
function softColor(x,y,rx,ry,a,color,opacity,ring=false){
  c.save();c.translate(x,y);c.rotate(a);c.scale(rx,ry);
  if(ring){
    const fog=c.createRadialGradient(0,0,0,0,0,1);
    fog.addColorStop(0,color);fog.addColorStop(.17,'#dcdad800');fog.addColorStop(.43,'#c7eef755');fog.addColorStop(.59,'#c8edf380');fog.addColorStop(.68,'#e9badd92');fog.addColorStop(.80,'#f5ad587e');fog.addColorStop(1,'#f7bc7f00');
    alpha(opacity,()=>circle(0,0,1,fog));
  }else alpha(opacity,()=>circle(0,0,1,halo(0,0,1,color,`${color}00`)));
  c.restore();
}
function fix(f){
  repairLight(f,false,false);
  const gridExit=R(f,940,947);
  if(blackStage&&f<946.3)gridToExport(f);
  else if(!blackStage&&gridExit<1)alpha(1-gridExit,()=>{
    c.translate(-52*gridExit,23*gridExit);c.scale(1+.07*gridExit,1+.07*gridExit);
    c.filter=`blur(${6+gridExit*13}px)`;
    measuredGrid(941);
  });
  const [p,oy]=track(f,[[942,.96,-3],[947,.97,-1],[952,.98,0],[960,.993,0],[968,1,0],[978,1.004,0]]);
  const settle=R(f,942,948), drape=1-R(f,942,949);
  const w=575,h=w*exportRatio;
  const q=R(f,941,951), out=R(f,973,980);
  pose(mix(750,640,q),mix(408,360,q)+oy-27*out,p*(.28+.72*q-.055*out),()=>{
    alpha((.77+.23*q)*(1-out*.83),()=>{
      c.filter=`blur(${2*drape}px)`;
      cleanModal(-w/2,-h/2,w,h,f);
      c.filter='none';
    });
    clip(-w/2,-h/2,w,h,14,()=>alpha((1-settle)*.74,()=>{
      c.translate(39*settle,-15*settle);c.filter=`blur(${4+settle*10}px)`;
      fill(grad(-w/2,-h/2,w/2,h/2,[0,'#efd1d8'],[.31,'#bed4ed'],[.62,'#a2cef7'],[.92,'#b0daf0'],[1,'#b0daf000']),-w/2,-h/2,w,h);
    }));
  });
}

function shield(x,y,r,color,sw){
  c.beginPath();c.moveTo(x,y-r);c.lineTo(x+r*.72,y-r*.65);c.lineTo(x+r*.70,y+.09*r);c.quadraticCurveTo(x+r*.53,y+r*.72,x,y+r);c.quadraticCurveTo(x-r*.53,y+r*.72,x-r*.70,y+.09*r);c.lineTo(x-r*.72,y-r*.65);c.closePath();c.strokeStyle=color;c.lineWidth=sw;c.stroke();
}
function signals(f){
  fill(DARK);foil(f,(1-R(f,979,988))*.10,2);const p=R(f,985,1005),out=R(f,1020,1027);
  if(f>=1027){
    const sz=mix(41,51,R(f,1027,1031));circle(640,360,68,halo(640,360,68,'#b0b24c25','#00000000'));shield(640,360,sz,'#ccd280',9);return;
  }
  for(let j=0;j<7;j++)for(let i=0;i<15;i++){
    const id=i+j*15, q=hash(id+94), d=Math.hypot(i-7,(j-3)*1.8);
    if(q<.36||R(f,982+d*1.6,991+d*1.6)<.01)continue;
    const x=640+(i-7)*93*mix(1,.25,out), y=360+(j-3)*73*mix(1,.28,out);
    alpha((.27+.68*p)*R(f,982+d*1.6,991+d*1.6)*(1-out*.58),()=>{
      if(q>.72&&f<1002+id*.11)line([[x-13,y+11],[x,y-11],[x+13,y+11]],'#6c282f',3,true,'#57212666');
      else shield(x,y,12,mix(0,1,out)>.25?'#d0d486':'#909053',2.7);
    });
  }
}
function profiles(f){
  floor(1);
  pose(193,56,1,()=>{
    clip(0,0,894,608,5,()=>{
      fill('#131413',0,0,894,608);media(67,0,827,211,'#353633');
      clip(460,0,429,206,0,()=>alpha(.32,()=>bikeGraphic(755,151,670)));
      for(let i=0;i<17;i++)circle(23,28+i*33,6,i%4===0?'#d0864c':'#51534e');
      round(80,136,62,62,5,'#a1614a');
      text('Jessica Martinez',165,155,40,'#f3efea',{space:-1});text('Rider Profile',165,186,15,'#bbb7af');
      badge('New Ride',794,18,{bg:'#eda744',fg:INK,size:12});
      for(let i=0;i<4;i++){
        round(78,230+i*75,153,65,4,'#21221f');text(['403.6','324','8.8','21'][i],89,251+i*75,22,'#e7e6df');text(['Distance','Total Rides','Avg. Speed','This Month'][i],89,274+i*75,12,'#a9a79e');
      }
      for(let i=0;i<5;i++)alpha(R(f,1089+i,1094+i),()=>{
        const yy=232+i*65;round(245,yy,439,59,5,'#222321');media(253,yy+6,55,48,'#4c4c46');
        text(['Presidio Heights','Ocean Beach','Coastal Trail','West Point','Mountain Pass'][i],325,yy+25,18,'#eeebe3');text('Activity · Complete',325,yy+45,12,'#9c9a8f');
      });
      miniRows(704,231,167,12,26);
    });
  });
}
export function frame(f){
  const {id}=shotAt(cadence12?Math.floor(f+1e-9):f);
  c.setTransform(canvas.width/W,0,0,canvas.height/H,0,0);c.globalAlpha=1;c.globalCompositeOperation='source-over';c.filter='none';fill(PAPER);
  materialFrame(f);
  stageLight(c,'#eee9ea');
  if(!deep&&(id==='prompt'||(id==='store'&&f<188)))stageLight(c,'#11101a',.99*R(f,145,152)*(1-R(f,178,188)),true);
  switch(id){
    case 'question':question(f);break;
    case 'assemble':fragments(f);break;
    case 'intro':brandTitle(f,id);break;
    case 'outro':if(f<=1164)reprise(f);brandTitle(f,id);break;
    case 'prompt':promptCard(f,1);break;
    case 'store':store(f);break;
    case 'tree':fileTree(f);break;
    case 'map':case 'trail':workbench(f);break;
    case 'connect':if(f<357)workbench(f);alpha(1,()=>{const p=gesture(f,352,400),q=gesture(f,376,391);if(cadence12){c.translate(640+(p-.5)*25-18*q,360+(.5-p)*7-8*q);c.scale(1+.11*q,1+.11*q);c.translate(-640,-360);}connector(f);});break;
    case 'events':case 'calendar':archiveBoard(f);break;
    case 'phone':guideScene(f);break;
    case 'rides':handoffWorkspace(f);break;
    case 'github':controlCloseup(f);break;
    case 'terminal':terminal(f);break;
    case 'drivetrain':
      if(f<=679){fill('#050508');terminal(f);fill(`rgba(0,0,4,${R(f,673,678)*.95})`);}
      else {colorSpace(f);fill(`rgba(0,0,4,${1-R(f,679,697)})`);}
      break;
    case 'editor':styleScene(f);break;
    case 'order':exportView(f);break;
    case 'pov':pov(f);break;
    case 'scan':scan(f);break;
    case 'grid':measuredGrid(f);break;
    case 'fix':fix(f);break;
    case 'signals':securitySignals(f);break;
    case 'publish':publishCard(f);break;
    case 'profiles':case 'calendarRecap':case 'mapRecap':case 'launch':recentWindows(f);break;
    case 'reprise':reprise(f);break;
    case 'tagline':ending(f);break;
    default:throw Error(id);
  }
}
window.film={frame,prepareFrames,image(f,lossless=false){frame(f);return canvas.toDataURL(lossless?'image/png':'image/jpeg',.99).split(',')[1];}};
if(new URLSearchParams(location.search).has('play')){
  const start=performance.now();let last=-1;
  async function next(now){const f=Math.floor((now-start)*fps/1000)%frames;if(f!==last){await prepareFrames([f]);frame(f);last=f;}requestAnimationFrame(next);}
  requestAnimationFrame(next);
}else frame(0);
