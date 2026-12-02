import {c,fill,circle,grad,alpha,R,mix,halo,round,line,hash} from './draw.mjs';
import {track} from './measured-map.mjs';
import {inspectionAxes} from './measured-inspection.mjs';
import {stageLight,coating} from './fusion-materials.mjs';

// Screen-space timing observations. Each character is a hand-drawn vector icon state.
const layout=[
  [979,'.......P......./........R....../.......R......./......PR......./.............../...............'],
  [981,'.......P......./.......PR....../....R.RR..P..../....R.PR..R..../.....R..RP...../......PP.......'],
  [985,'......PRP....../...RR.RPR.RR.../....RRRRRR.R.../..RRR.RPRRR..../...R.R.RRRO..../......R........'],
  [989,'...R..RR.RR..../..RRR.RRY.RRR../R...RRRRRRRR.../..RRR.RRRYR.R../..RR.R.RRR..R../....R.RR..RR...'],
  [993,'...Y..YR.RY..../..YYR.RRY.YRYR./R...YRYYRYRY.R./..YYR.RRYYY.R../..RR.Y.RYR.RY../....RRRR..RR.R.'],
  [999,'...Y..YR.RY..../..YYY.YRY.YYYY./Y...YRYYYYRY.R./..YYY.YRYYY.R.R/..RR.Y.YYR.RY../....RRYR..YY.Y.'],
  [1003,'...Y..YR.RY..../..YYY.YRY.YYYY./Y...YRYYYYRY.R./..YYY.YRYYY.R.R/..YY.Y.YYR.RY../....YRYR..YY.Y.'],
  [1008,'...Y..YY.YY..../..YYY.YYY.YYYY./Y...YYYYYYYY.R./..YYY.YYYYY.Y.R/..YY.Y.YYY.RY../....YYYR..YY.Y.'],
  [1011,'...Y..YY.YY..../..YYY.YYY.YYYY./Y...YYYYYYYY.Y./..YYY.YYYYY.Y.Y/..YY.Y.YYY.YY../....YYYY..YY.Y.'],
  [1019,'......YY.Y...../..YYY.YYY.YYY../Y...YYYYYYYY.Y./..YYY.YYYYY.Y.Y/..YY.Y.YYY.YY../.....YYY.......'],
  [1023,'.............../....Y.YYY....../....YYYYYYY..../....Y.YYYY...../.....Y.YYY...../...............'],
  [1025,'.............../.............../......YYY....../......YYY....../.......YY....../...............'],
  [1027,'.............../.............../.............../.............../.............../...............'],
].map(([at,s])=>[at,s.replaceAll('/','')]);

export function shieldPath(x,y,r,color,sw){
  c.beginPath();c.moveTo(x,y-r);
  c.bezierCurveTo(x+r*.18,y-r*.88,x+r*.48,y-r*.69,x+r*.78,y-r*.62);
  c.bezierCurveTo(x+r*.81,y-r*.15,x+r*.81,y+r*.10,x+r*.70,y+r*.38);
  c.quadraticCurveTo(x+r*.50,y+r*.80,x,y+r*.99);
  c.quadraticCurveTo(x-r*.50,y+r*.80,x-r*.70,y+r*.38);
  c.bezierCurveTo(x-r*.81,y+r*.10,x-r*.81,y-r*.15,x-r*.78,y-r*.62);
  c.bezierCurveTo(x-r*.48,y-r*.69,x-r*.18,y-r*.88,x,y-r);
  c.closePath();c.strokeStyle=color;c.lineWidth=sw;c.lineJoin='round';c.stroke();
}

// Positions are hand tracked in screen space; ring and glow are separate procedural layers.
const patches=[
  [296,166,-.10,0,[[942,40,70,1],[947,106,85,.9],[954,133,62,.55],[969,-36,74,.67],[978,-18,54,.9],[985,-45,65,.94]]],
  [172,130,-.09,1,[[942,875,93,1],[948,895,96,1],[955,360,90,.83],[969,269,87,.91],[978,291,88,1],[985,277,81,.83]]],
  [187,135,-.13,1,[[942,1202,58,.05],[947,1164,83,.08],[955,937,88,.52],[969,854,91,1],[978,865,74,1],[985,881,68,.75]]],
  [236,161,.21,0,[[942,1350,54,.30],[952,1318,65,.56],[969,1222,54,.63],[978,1156,74,.98],[985,1140,74,.92]]],
  [200,118,-.16,1,[[942,190,498,.99],[948,182,505,1],[955,151,496,.80],[969,162,460,.38],[978,23,370,.91],[985,40,356,1]]],
  [229,137,.14,1,[[942,448,665,1],[948,424,659,1],[959,365,656,1],[969,312,636,1],[978,333,628,1],[985,329,625,.84]]],
  [155,126,.43,1,[[942,666,659,.73],[948,638,637,.76],[955,560,595,.78],[969,589,599,.81],[978,822,501,.42],[985,850,482,.52]]],
  [234,157,-.27,1,[[942,947,706,.79],[948,974,711,.54],[960,1017,742,.66],[975,1166,675,.52],[978,1164,655,.47],[985,1125,645,.81]]],
  [168,96,.04,0,[[942,101,706,.25],[949,94,671,.72],[955,58,689,.97],[969,43,681,.54],[978,55,702,.92],[985,70,677,.77]]],
  [198,94,.13,1,[[942,1340,412,.10],[952,1320,440,.18],[969,1192,413,.39],[978,1244,372,.69],[985,1212,413,.63]]],
];
function smear(f,w,h,turn,ring,keys,i,dark){
  const [x,y,strength]=track(f,keys), t=(f-942)*.069+i*1.42;
  alpha(strength,()=>{
    c.translate(x,y);c.rotate(turn+.085*Math.sin(t));c.scale(w*(1+.09*Math.sin(t)),h*(1+.07*Math.cos(t)));
    c.filter=`blur(${(ring?16:22)+i%3*3}px)`;
    const reverse=i===1||i===7||i===9, skew=.21*Math.sin(t*1.18), bend=.30*Math.cos(t*.76);
    if(reverse)c.scale(-1,1);
    const broad=grad(-1,-.48,.94,.30,...(dark?
      [[0,'#9b410300'],[.19,'#873600'],[.39,'#ad5103'],[.53,'#64213b'],[.68,'#075265'],[1,'#06465500']]:
      [[0,'#fab16c00'],[.19,'#ffb464'],[.38,'#f5a73d'],[.51,'#ffdaa2'],[.65,'#eab7dd'],[.81,'#b5e9f1'],[1,'#a9e9f400']]));
    c.beginPath();c.moveTo(-1.13,-.39+skew);
    c.bezierCurveTo(-.97,-.82,-.55,-1.04,.10,-.77+skew);
    c.bezierCurveTo(.41,-.67,.19,-.38+bend,.64,-.26+bend);
    c.bezierCurveTo(1.08,-.20,1.14,.54,.63,.61);
    c.bezierCurveTo(.34,.64,.20,.93+skew,-.36,.75);
    c.bezierCurveTo(-.66,.55,-.12,.30+bend,-.53,.10+bend);
    c.bezierCurveTo(-.77,.01,-1.14,.18,-1.13,-.39+skew);
    c.fillStyle=broad;c.fill();
    if(ring){
      c.beginPath();c.moveTo(-.29,-.70+skew);
      c.bezierCurveTo(-.21,-.34,.30,-.28,.23,.02+bend);
      c.bezierCurveTo(.14,.31,-.11,.39,.24,.83);
      c.bezierCurveTo(.06,.61,-.47,.49,-.23,.16+bend);
      c.bezierCurveTo(-.05,-.11,-.61,-.40,-.29,-.70+skew);
      c.fillStyle=grad(-.39,0,.32,0,[0,dark?'#08a5ac00':'#b9f5f500'],[.47,dark?'#08545e':'#b5f0f4'],[1,dark?'#06485500':'#b9f5f500']);c.fill();
    }
  });
}
export function repairLight(f,dark=false,drawGuides=true){
  fill(dark?'#1d1d1d':'#e4dfd8');
  stageLight(c,dark?'#100e18':'#e9e4e9',dark?.52:.91,dark);
  const time=dark?f-1:f;
  alpha(dark?(1-R(f,981,994))*.88:.91,()=>{
    for(const [i,box] of patches.entries())smear(time,...box,i,dark);
  });
  alpha(dark?(1-R(f,982,994))*.17:.55,()=>{
    const [x,y]=track(time,[[942,-225,48],[945,-181,65],[948,-29,80],[950,56,85],[954,99,48],[959,-136,57],[967,-223,69],[975,-57,85],[979,60,73]]);
    c.translate(x,y);c.filter='blur(33px)';
    c.beginPath();c.moveTo(-295,-216);c.bezierCurveTo(-4,-192,440,-194,421,-13);
    c.bezierCurveTo(413,56,319,108,240,82);c.bezierCurveTo(120,38,102,148,-295,148);c.closePath();
    c.fillStyle=grad(211,-21,458,110,[0,dark?'#9d4309':'#ffab48'],[.34,dark?'#5d302a':'#f3aac7'],[.60,dark?'#134655':'#a9e9f1'],[1,dark?'#13465500':'#a9e9f100']);c.fill();
  });
  if(!dark&&drawGuides&&f<950){
    const [xs,ys]=inspectionAxes(f),d=f-942;
    for(const [i,x] of xs.entries()){
      const xx=x+d*(x-640)*.003;
      alpha(.96*(1-R(f,945+i%3*.6,948+i%4*.53)),()=>line([[xx,0],[xx,720]],'#fffbecd9',1.4));
    }
    for(const [i,y] of ys.entries()){
      const yy=y+d*(y-358)*.005;
      alpha(.96*(1-R(f,944+i%4*.55,947+i%4*.68)),()=>line([[0,yy],[1280,yy]],'#ffffefde',1.35));
    }
  }
}

function mini(x,y,state,r,amount){
  const colors={Y:['#c2d580','#f0e4a3'],O:['#f7b673','#f1d1a6'],P:['#c49cce','#f3d0e5'],R:['#9facc8','#c9eaf2']};
  if(!colors[state])return;
  alpha(amount,()=>{
    const [a,b]=colors[state];c.translate(x,y);c.rotate(state==='P'?-.39:.34);
    round(-r,-r*.62,r*2,r*1.24,r*.32,grad(-r,-r,r,r,[0,b],[1,a]),'#f6f2dc99',.8);
    round(-r*.11,-r*.62,r*.16,r*1.24,0,'#25242a64');
  });
}
export function securitySignals(f){
  repairLight(f,true);
  const end=R(f,1021,1027), start=R(f,979,986);
  for(let j=0;j<6;j++)for(let i=0;i<15;i++){
    const id=i+j*15,d=Math.hypot(i-7,(j-2.5)*1.48),seed=hash(id+317);
    const x0=136+i*72,y0=178+j*72;
    const slide=R(f,1019+seed*3,1027);
    const x=mix(x0,640,slide*.84),y=mix(y0,360,slide*.84);
    alpha((.24+.37*seed)*R(f,976+d,980+d)*(1-end),()=>circle(x,y,1.5,'#a39885'));
    const at=layout.findLastIndex(row=>row[0]<=f),[lo,old]=layout[Math.max(0,at)], [hi,next]=layout[at+1]??[lo+1,old];
    const change=R(f,mix(lo,hi,.17+seed*.41),hi),a=old[id],b=next[id];
    const r=11.6*(.91+.09*start)*(1-.11*slide);
    const pulse=.73+.27*Math.pow(Math.max(0,Math.cos((f-987-d*1.7)*.20)),3), stay=(1-end)*pulse;
    if(a===b)mini(x,y,a,r,stay);
    else{mini(x,y,a,r,(1-change)*stay);mini(x,y,b,r,.93*change*stay);}
  }
  const form=R(f,1024.8,1027);
  const bridge=R(f,1037,1042);
  alpha(form,()=>{
    const size=mix(40,50,form)+2.5*R(f,1030,1041);
    circle(640,360,70,halo(640,360,70,'#cbd36514','#00000000'));
    for(let i=0;i<5;i++){
      c.save();c.translate(640,360);c.rotate((i-2)*.24*(.55+.45*form)*(1-bridge));
      alpha(1-bridge,()=>{
        round(-size*.68+i*7,-size*.61,size*1.02,size*1.22,7,['#79b6af','#c5deab','#f7d297','#e8aec4','#cfc6e4'][i],'#fdf4e4a2',1.1);
        coating(c,-size*.68+i*7,-size*.61,size*1.02,size*1.22,7,R(f,1024+i*.5,1037),.66,i);
      });c.restore();
    }
  });
  alpha(bridge,()=>round(640-mix(38,79,bridge),328,mix(76,158,bridge),64,10,'#141217','#dbb5c5a0',1));
  alpha(bridge*.82,()=>fill(grad(0,490,0,720,[0,'#858c9100'],[1,'#858c9172']),0,490,1280,230));
}
