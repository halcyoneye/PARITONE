import {c,W,H,PAPER,INK,fill,round,clip,alpha,circle,line,grad,halo,cursor,mix,key,R,ramp} from './draw.mjs';
import {brandIcon,displayPair} from './plates.mjs';
import {linkStreak} from './calendar-motion.mjs';
import {fold} from './fold-motion.mjs';
import {cadence12,gesture} from './cadence.mjs';
import {fusion,deep,glassBody,coating,stageLight,studioInk,opticGlint} from './fusion-materials.mjs';

const motion24=new URLSearchParams(location.search).has('motion24');

function ink(s,x,y,w,h,{color='#161412',weight=500}={}){
  if(!s||w<=0||h<=0)return;
  c.save();c.font=`${weight} 64px Arial, "Microsoft YaHei", sans-serif`;
  c.textAlign='left';c.textBaseline='alphabetic';c.letterSpacing='0px';
  const m=c.measureText(s), sx=w/(m.actualBoundingBoxLeft+m.actualBoundingBoxRight), sy=h/(m.actualBoundingBoxAscent+m.actualBoundingBoxDescent);
  c.translate(x,y);c.scale(sx,sy);c.fillStyle=typeof color==='function'?color(w/sx):color;
  c.fillText(s,m.actualBoundingBoxLeft,m.actualBoundingBoxAscent);c.restore();
}

function slash(x,y,h=40,color='#22201d',angle=.44,w=3.7){
  if(color==='#22201d'||/^#2[0-9]/.test(color))color=studioInk(color);
  c.save();c.lineCap='butt';c.beginPath();c.moveTo(x-h*angle/2,y+h/2);c.lineTo(x+h*angle/2,y-h/2);c.lineWidth=w;c.strokeStyle=color;c.stroke();c.restore();
}
function bracket(x,y,right,color='#1f1d1a',size=18){
  if(color==='#1f1d1a'||/^#2[0-9]/.test(color))color=studioInk(color);
  const d=right?1:-1;
  line([[x-size*d/2,y-size*.46],[x+size*d/2,y],[x-size*d/2,y+size*.46]],color,3.4);
}

export function openingType(f){
  if(motion24){
    const m=Math.round(f*60/25);
    if(m<15){slash(639.5,359.5,39);return;}
    if(m<34){const offset=mix(7,13,R(m,15,22));slash(639.5-offset,359.5,39);slash(639.5+offset,359.5,39);return;}
    const words=m<48?['色彩','Color']:m<89?['色彩之间','Between Colors']:m<99?['匹配','Match']:['仿色','Color Match'];
    displayPair(...words,640,360,35,studioInk('#1b171a'),850);
    const span=key(m,[[34,218],[45,241],[48,291],[88,296],[89,296],[98,298],[105,303]]);
    if(m<48){slash(640-span,360,45);slash(640+span,360,45);return;}
    bracket(640-span,360,false,'#bb79bf',40);bracket(640+span,360,true,'#ce5d36',40);
    const strokes=[
      [53,69,552,445,'#f29655',.44],[56,67,835,298,'#e3d8ed',.44],
      [60,68,861,458,'#d3c4df',.44],[63,75,453,274,'#ddcced',.44],
      [63,74,615,521,'#f1b074',.35],[72,86,442,444,'#d3c4df',.44],
      [76,105,808,234,'#d0adef',.41],[92,105,893,343,'#cfb7ed',.41],
      [96,105,385,473,'#d3c4df',.41],[98,105,532,225,'#e284aa',.38],
    ];
    for(const [a,b,x,y,col,angle] of strokes){
      const turn=a===56?key(m,[[56,.44],[58,0],[63,-.44]]):angle;
      alpha(R(m,a-1,a+1)*(1-R(m,b-1,b+1)),()=>slash(x,y,34,col,turn,3));
    }
    alpha(R(m,67,69)*(1-R(m,84,87)),()=>ink('*',858+52*R(m,73,83),398+70*R(m,73,83),24,24,{color:'#e7d6f1'}));
    alpha(R(m,87,90),()=>bracket(620,522,true,'#e2b3eb',31));
    return;
  }
  if(f<6){const p=gesture(f,0,6);slash(639.5,360-5*p,40+10*p,'#22201d',.44+.13*p);return;}
  if(f<14){const s=key(f,[[6,10],[9,14],[13,13]])+13*gesture(f,6,14);slash(639.5-s,360);slash(639.5+s,360);return;}
  const [zh,en,sz]=f<37?['色彩','Color',54]:f<41?['匹配','Match',54]:['仿色','Color Match',52];
  const p=gesture(f,14,44), w=displayPair(zh,en,640,360-9*p,sz*(1+.055*p),studioInk('#1b171a'),500), pad=key(f,[[14,44],[19,49],[20,42],[36,50],[37,37],[43,45]])+12*p;
  const rx=w/2+pad;
  if(f<20){slash(640-rx,360,39);slash(640+rx,360,39);return;}
  bracket(640-rx,360,false,f<37?'#1f1d1a':'#bb79bf');bracket(640+rx,360,true,f<37?'#1f1d1a':'#ce5d36');
  const objects=[
    [23,830,301,'/','#252320'],[23,550,445,'/','#e77438'],[26,453,300,'/','#252320'],
    [26,550,276,'/','#daaf93'],[27,846,298,'-','#262422'],[28,846,403,'*','#23211f'],
    [29,549,446,'/','#282521'],[29,723,445,'/','#262421'],[33,734,278,'/','#252320'],
    [35,731,445,'>','#262421'],[37,455,219,'/','#252320'],[37,405,285,'/','#252320'],
    [37,503,267,'<','#262421'],[37,632,204,'/','#252320'],[37,807,221,'/','#ba8bd5'],
    [37,841,285,'/','#252320'],[38,851,418,'/','#252320'],[39,633,136,'/','#e77438'],
    [40,464,496,'/','#252320'],[40,787,498,'>','#282421'],[42,306,160,'>','#252320'],
    [42,916,160,'>','#252320'],[42,307,452,'>','#252320'],[42,962,463,'>','#e67438'],
  ];
  for(const [at,x,y,s,col] of objects){
    if(f<at)continue;
    if(f>=32&&f<37&&s==='-'||f>=37&&at<29&&s==='-')continue;
    const p=R(f,at-1,at+2), x0=x+(f>=37?(x-640)*.055:0)+(1-p)*7;
    const x1=Math.abs(y-360)<70&&Math.abs(x0-640)<rx+31?640+Math.sign(x0-640)*(rx+31):x0;
    alpha(.45+.55*p,()=>{
      if(s==='/')slash(x1,y,39,col);
      else if(s==='>'||s==='<')bracket(x1,y,s==='>',col);
      else ink(s,x1-9,y-8,18,s==='*'?21:4,{color:/^#2[0-9]/.test(col)?studioInk(col):col});
    });
  }
}

export function displayOpeningPhrase24(f){
  const m=Math.round(f*60/25),words=m<111?['仿色','Color Match']:['参考仿色','Reference Color Match'];
  const size=35,color=studioInk('#1b171a');
  const w=displayPair(...words,640,360,size,color,850);
  const highlight=R(m,121,123)*(1-R(m,143,157));
  if(highlight)alpha(highlight,()=>clip(640+w/2-97,336,101,48,0,()=>displayPair(...words,640,360,size,'#ffc18a',850)));
}

export function openingPhrase(f){
  if(motion24){displayOpeningPhrase24(f);return;}
  if(f<46)displayPair('仿色','Color Match',640,360,52,studioInk('#1b171a'),500);
  else displayPair('参考仿色','Reference Color Match',640,360,52,studioInk('#1b171a'),585);
}

export function promptCard(f,a){
  const y=key(f,[[145,274.5],[150,265.8],[155,261.5],[160,259.7],[165,258.9],[178,258.3]]),x=289.7,w=675.5,h=200;
  const entry='匹配色彩  /  Match the colors';
  const part=entry.slice(0,Math.min(entry.length,10+f-145));
  alpha(a,()=>{
    const bend=deep?12*Math.exp(-.32*(f-145))*Math.sin((f-145)*1.12):0;
    if(!glassBody(c,x,y,w,h,deep?26:19,deep?1.12:.73,deep?.77:.86,bend)){c.save();c.shadowColor='#ffffff85';c.shadowBlur=9;round(x,y,w,h,19,'#fff');c.restore();}
    if(!deep)coating(c,x,y,w,h,19,R(f,145,163)*1.3-.16,.67,1,false);
    opticGlint(c,x+w*R(f,146,160),y+2,86,.52*Math.sin(Math.PI*R(f,146,160))); 
    ink('选一张参考图  /  Choose a reference image',319,y+40,535,24,{weight:500});
    c.save();c.font='500 25px Arial, "Microsoft YaHei", sans-serif';c.textAlign='left';c.textBaseline='alphabetic';
    const sx=Math.min(1,465/c.measureText(entry).width), xp=c.measureText(part).width*sx+319;
    c.translate(319,y+96.5);c.scale(sx,1);c.fillStyle='#161412';c.fillText(part,0,0);c.restore();
    if(f<=166||f>=173&&f<=182)line([[xp+3,y+73],[xp+3,y+100]],'#464240',1.25);
    const btn=key(f,[[145,53],[172,53],[174,50],[176,52],[178,53]]);
    const color=f>=172&&f<179?'#3d2019':'#121314';
    round(923.5-btn/2,y+15+(53-btn)/2,btn,btn,10,deep?grad(897,y+15,943,y+67,[0,'#4d3171'],[.5,'#6f459c'],[1,'#472355']):color);
    const bx=923.5-btn/2,by=y+15+(53-btn)/2;
    coating(c,bx,by,btn,btn,10,R(f,161,176),.74);
    if(f>=172&&f<179){clip(923.5-btn/2,y+15,btn,btn,10,()=>fill(halo(918,y+42,34,'#d47e4f88','#c4783b00')));}
    line([[912,y+42],[934,y+42],[925,y+33]],'#e0ddd6',1.65);line([[934,y+42],[925,y+51]],'#e0ddd6',1.65);
    line([[316,y+165],[337,y+165]],'#76716a',1.45);line([[326.5,y+155],[326.5,y+175]],'#76716a',1.45);
    round(927,y+153,11,17,6,null,'#a8a29b',1.55);
    c.save();c.beginPath();c.arc(932.5,y+166,8.5,0,Math.PI);c.strokeStyle='#a8a29b';c.lineWidth=1.4;c.stroke();c.restore();
    line([[932.5,y+174],[932.5,y+179]],'#a8a29b',1.4);
    if(f>=161){
      cursor(key(f,[[161,950],[166,933],[169,927],[178,928]]),key(f,[[161,364],[166,336],[169,324],[178,324]]),24);
    }
  });
  if(f>=172){
    const p=R(f,172,179);
    alpha(p*(f<179?1:.8*(1-R(f,181,187))),()=>{
      const light=f>=179?'#fff9f5':undefined;
      const sheen=fusion&&f<179;
      slash(250+3*p,495,40,light??(sheen?'#ffd1ac':'#e6814b'));slash(450+11*p,550,40,light??(sheen?'#ffd1ac':'#e6814b'));
      slash(646+25*p,602,40,sheen?'#eff8fc':light);slash(1084+16*p,285,40,sheen?'#ddd9f0':light);
      if(f<179)ink('*',898+18*p,498,21,27,sheen?{color:'#eee0f1'}:undefined);
    });
  }
}

function linkChip(f,x,y,on,s){
  c.save();c.translate(x,y);c.scale(s,s);
  const border=f<354?grad(-26,-16,27,18,[0,'#adcce0'],[.46,'#796a92'],[1,'#bd9dbf']):'#514266';
  circle(0,0,40,halo(0,0,40,'#f4f3ff7f','#f4f3ff00'));
  circle(0,0,40,halo(0,0,38,'#f4f3ff32','#f4f3ff00'));
  circle(0,0,40*.999,null,'#f4f3ff10',.5);
  circle(0,0,27.5,on?'#0b090b':PAPER,on?'#0c0b0c':border,2.9);
  c.rotate(-1.04);
  const col=on?'#eeeaf1':studioInk(f<352?'#5077a2':'#155780','#b7e7ff');
  c.beginPath();c.moveTo(1.3,-4.4);c.lineTo(-7.5,-4.4);c.bezierCurveTo(-13.5,-4.4,-13.5,4.4,-7.5,4.4);c.lineTo(-2.2,4.4);c.quadraticCurveTo(.5,4.4,2.5,2.1);
  c.moveTo(-2.5,-2.1);c.quadraticCurveTo(-.5,-4.4,2.2,-4.4);c.lineTo(7.5,-4.4);c.bezierCurveTo(13.5,-4.4,13.5,4.4,7.5,4.4);c.lineTo(-1.3,4.4);
  c.lineWidth=3.0;c.strokeStyle=col;c.lineCap='round';c.stroke();
  c.restore();
}
export function connector(f){
  const l=key(f,[[353,334],[355,332],[358,330],[364,328],[370,334],[371,342],[372,383],[377,388],[381,365],[384,361]]);
  const r=key(f,[[360,725],[371,729],[376,724],[378,715],[379,674],[381,667],[384,660]]);
  const mid=key(f,[[348,640],[371,640],[372,659],[376,662],[379,646],[381,637],[384,634]]);
  const chipMotion=(s,x,w,tw,start,settle,end)=>{
    if(f<start||f>=end+5)return;
    const age=f-start,p=R(f,start-1,start+2),q=R(f,start+2,settle),exit=R(f,end,end+5),index=Math.min(5,Math.floor(age));
    const ox=x+w/2, h=mix(50,57,p)-exit*9, width=w*(.955+.045*p)+exit*16;
    let edge=studioInk('#302822','#e8def8'), textColor=studioInk('#1e1a17');
    if(q<1){
      edge=studioInk(['#eae5d5','#d4eace','#c7f2e4','#aebcb0','#8e8279','#625c53'][index],'#cfdff5');
      textColor=studioInk(['#efe3bd','#efce76','#e6b64a','#a47c48','#775539','#544437'][index]);
    }
    const cover=exit*(w+24);
    clip(ox-width/2-10+cover,320,Math.max(0,width+23-cover),81,0,()=>{
      alpha((1-q)*p*.68,()=>{c.filter='blur(4px)';round(ox-width/2,360-h/2,width,h,18,null,edge,6);});
      round(ox-width/2,360-h/2,width,h,18,null,edge,mix(4.1,3.25,q));
      alpha(.41+.59*p,()=>{
        if(age<4)c.filter=`blur(${mix(1.5,.22,p)}px)`;
        const col=age<=2?((mw)=>grad(0,0,mw,64,[0,'#efd881'],[.52,textColor],[1,'#efad59'])):textColor;
        ink(s,ox-tw/2,349,tw,24,{color:col,weight:500});
      });
    });
  };
  chipMotion('原图 / Source',l,240,198,353,359,383);
  chipMotion('参考 / Ref.',r,205,165,359,366,387);
  alpha(1-R(f,384,388),()=>linkChip(f,mid,360,f>=372,key(f,[[348,.79],[351,.9],[354,.983],[355,1],[371,1],[372,1.02],[384,1.01]])));
  linkStreak(f);
}

const stops=[0,80,180,300,360,480,610,690,720];
const publishColors=[
  [1042,'6792a2 8eaab2 c3cdce eae3de e9e2dd ece2d9 f1e2d4 f5e1d1 f5e1d1'],
  [1045,'d8dad5 eae3de e9e2db eee1d9 efe2d8 f6e0d4 f8e1cf fae0cf f8e1cd'],
  [1050,'eae3de ece2de ede3da f3e1d6 f5e1d4 f8e1cf f1decb d9d4cd d0d2c9'],
  [1057,'ece2dc ede3da f1e2d6 f6e0d1 f6e1cd f8e1cd d0d2cd b6cacd b4c8cb'],
  [1065,'ede3dd efe2d8 f3e1d4 f8e1cd f8e1cd eedccf c0cdcd b1c9cb b1c9cb'],
  [1077,'eee3dd efe2d8 f5e1d4 f8e1cb f8e1cd eadbcd bccbcd afc7c9 b0c8ca'],
  [1088,'eee4db efe2d8 f5e1d4 f8e1cd fae0cd eadbcd bacccd afc7c9 afc7c9'],
].map(([f,col])=>[f,col.split(' ').map(x=>[0,2,4].map(i=>parseInt(x.slice(i,i+2),16)))]);
export function publishCard(f){
  const a=publishColors.findLastIndex(([at])=>at<=f), [lo,p]=publishColors[a], [hi,q]=publishColors[a+1]??[lo+1,p];
  const t=ramp(f,lo,hi);
  fill(grad(0,0,0,H,...stops.map((y,i)=>[y/H,`rgb(${p[i].map((v,j)=>Math.round(mix(v,q[i][j],t))).join(',')})`])));
  stageLight(c,'#eadfde',.82);
  const w=key(f,[[1042,158],[1045,168],[1053,176],[1079,176],[1081,168],[1086,175]]),h=key(f,[[1042,64],[1053,71],[1079,71],[1081,68],[1086,71]]);
  if(!deep)round(639.5-w/2,358.5-h/2,w,h,10,f>=1079&&f<=1082?'#1d151d':'#0d0b0e');
  else glassBody(c,639.5-w/2,358.5-h/2,w,h,12,.84,.76,0,true);
  coating(c,639.5-w/2,358.5-h/2,w,h,10,R(f,1054,1087),.78);
  ink('导出 / Export',566,348,148,23,{color:'#f1eeee'});
  if(f>=1058)cursor(key(f,[[1058,770],[1059,753],[1063,683],[1068,664],[1088,665]]),key(f,[[1058,478],[1059,449],[1063,408],[1068,391],[1088,391]]),25.5);
}

function brandMark(x,y,r,f,start){fold(x,y,r*2,f,start,{photo:start===101,outro:start===1158});}
export function brandTitle(f,mode){
  const tail=mode==='outro', start=tail?1158:101, t=f-start;
  const settle=gesture(t,15,44), departure=tail?0:gesture(t,34,44);
  c.save();
  if(cadence12){
    c.translate(640-14*departure,360-6*settle-8*departure);
    const zoom=1+.092*settle+.052*departure;
    c.scale(zoom,zoom);c.translate(-640,-360);
  }
  const r=tail?key(t,[[0,38],[1,40],[2,37],[4,37],[8,34],[14,31],[15,26],[19,26]]):key(t,[[0,80],[3,60],[6,52],[9,44],[14,40],[15,26.5],[21,27]]);
  const x=tail?key(f,[[1158,639.5],[1167,639],[1169,634.5],[1170,631.5],[1171,626.5],[1172,613.5],[1173,551],[1174,546],[1176,543],[1180,540],[1204,540],[1205,540],[1206,548.5]]):
    key(f,[[101,639.5],[110,637],[112,634],[113,630],[114,624],[115,610],[116,546.5],[117,542],[118,540],[120,540],[123,538],[139,535],[144,535]]);
  const y=tail?key(t,[[0,357],[4,360],[14,357],[15,359.5]]):key(t,[[0,359],[10,355],[14,354],[15,358],[39,358],[43,350]]);
  const visible=tail?R(t,-8,1):1;
  const labelFrame=tail?1173:116, age=f-labelFrame;
  if(motion24&&!tail&&age>=0){
    // Center the visible mark and glyph bounds before applying the camera.
    const right=key(f,[[116,570],[119,571],[123,575],[135,577],[144,577]])
      +1.16*key(f,[[116,196],[119,200],[125,198],[144,196]]);
    c.translate(640-(right+x-r*.94)/2+11*departure,0);
  }
  if(age>=0){
    const spread=R(age,0,6), fadeFront=tail?R(f,1204,1206):0;
    const tx=tail?key(f,[[1173,578],[1178,580],[1204,580],[1206,586]]):key(f,[[116,570],[119,571],[123,575],[135,577],[144,577]]);
    const tw=tail?key(f,[[1173,180],[1176,192],[1180,194],[1204,193],[1206,174]]):key(f,[[116,196],[119,200],[125,198],[144,196]]);
    clip(x+r-.5,y-31,1280,61,0,()=>ink('PARITONE',tx,y-16,tw*1.16,35,{weight:700,
      color:w=>{
        const end=mix(.48,.055,spread);
        return grad(0,0,w,0,[0,fadeFront?studioInk('#39342d83','#ded1e983'):'#eab3e4'],[end*.32,'#f5979b'],[end*.58,'#cc613d'],[end,studioInk('#171318')],[1,studioInk('#100e0e')]);
      }}));
  }
  alpha(visible,()=>brandMark(x,y,r,f,start));
  const sweep=R(t,1,13);opticGlint(c,x-r*.66+1.39*r*sweep,y-r*.18,Math.max(20,r*.83),Math.sin(Math.PI*sweep)*.83);
  c.restore();
}
export function brandApproach(f){
  if(f>=1150&&f<1158)alpha(R(f,1150,1158)*.94,()=>fold(639.5,357,76,f,1158,{outro:true}));
}

export function ending(f){
  if(f<=1206)brandTitle(f,'outro');
  if(f<1207)return;
  const i=f<1211?0:f<1223?1:f<1229?2:3;
  const [s,x,w]=[['色彩 / Color',604,140],['匹配 / Match',586,185],['仿色 / Color Match',548,274],['参考仿色 / Color Matching',497,430]][i];
  const width=key(f,[[1207,172],[1210,197],[1211,224],[1222,241],[1223,326],[1228,339],[1229,465],[1236,480]]);
  const left=640-width/2,right=640+width/2;
  const drift=i<3?(left-([592,566,522][i]))*.7:mix(3,0,R(f,1229,1236));
  const shell=1-R(f,1237.4,1242);
  if(shell>0){
    const sweep=R(f,1235,1239), cut=R(f,1239,1242), shift=5*cut;
    const stroke=f<1236?studioInk('#29241e','#dfd6f1'):grad(left,352,right,368,[0,'#a05056'],[.28,'#fa793d'],[.58,'#e27866'],[1,'#f3989e']);
    alpha(shell,()=>{
      c.filter=`blur(${Math.max(.01,1.15*cut)}px)`;
      const edge=mix(right+3,left+100,cut);
      clip(left-6,325,edge-left+7,70,0,()=>round(left-shift,333,right-left,53,20,null,stroke,3.05-.3*sweep));
    });
  }
  const warm=1-R(f,1209,1214);
  const [zh,en]=s.split(' / ');
  displayPair(zh,en,640,360,i===3?34:27,studioInk(`rgb(${Math.round(mix(22,174,warm))},${Math.round(mix(20,76,warm))},${Math.round(mix(18,24,warm))})`), i===3&&f>1242?455:right-left-27);
}
