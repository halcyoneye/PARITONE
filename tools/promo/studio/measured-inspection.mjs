import {native,plate,proof,pair} from './plates.mjs';
import {c,fill,round,clip,circle,text,line,grad,alpha,R,mix,badge,hash} from './draw.mjs';
import {track} from './measured-map.mjs';
import {inspectionLight,prism} from './prism.mjs';
import {imageScan,pillarScan} from './laser.mjs';
import guide from './plates/desktop/guide-data.json';
import archive from './plates/desktop/archive-data.json';
import {fusion,blackStage,stageLight,coating} from './fusion-materials.mjs';
import {measuredCurve,recoil} from './cadence.mjs';
import registeredLines from './grid-lines-v08.json';

const paper='#dfdad2', white='#fffaf3';
const P=s=>new Path2D(s);
const arm=P('M 239 -64 C 220 3 192 44 148 83 C 117 113 101 157 108 195 C 117 251 120 271 87 327 C 71 352 53 370 62 396 C 71 425 105 431 121 412 C 138 391 136 366 155 321 C 180 266 205 253 242 264 C 313 287 390 322 513 374 L 542 243 C 456 207 383 194 344 147 C 309 105 316 53 349 -36 Z');
const edge=P('M 238 -40 C 232 8 171 66 148 99 C 109 141 108 184 121 231 C 133 276 106 328 81 372 C 63 402 85 431 110 416 C 78 423 68 402 87 368 C 121 309 143 270 130 222 C 117 172 124 136 153 105 C 183 75 222 29 250 -44 Z');
const armShade=P('M 242 219 C 278 238 319 253 375 269 L 550 320 L 521 397 C 418 365 362 336 299 310 L 223 280 Z');
function drawPath(p,color){c.fillStyle=color;c.fill(p);}
function disc(x,y,rx,ry,r,style,stroke=null,sw=1){
  c.beginPath();c.ellipse(x,y,rx,ry,r,0,Math.PI*2);c.fillStyle=style;c.fill();
  if(stroke){c.strokeStyle=stroke;c.lineWidth=sw;c.stroke();}
}

// Layered vector metalwork, rendered at each frame instead of embedding a macro photograph.
function metal(x,y,w,h,f,detail=false){
  clip(x,y,w,h,0,()=>{
    c.translate(x,y);c.scale(w/480,h/468);
    if(detail)c.transform(1.51,0,0,1.51,-198,-148);
    proof(-15,-12,515,493,.53,!detail);
    const t=R(f,904,930);
    alpha(.27*(1-t),()=>fill(grad(8,437,371,15,[0,'#bceaff00'],[.36,'#daf4f6'],[.64,'#fff4cd'],[1,'#f2ceea00']),-15,-12,515,493));
  });
}
const gridX= [0,173,337,488,624,744,850,945,1029,1103,1169,1228,1280];
const gridY= [0,127,236,329,405,469,520,561,595,620,642,660,674,685,695,703,710,716,720];
const x904=[0,69,154,263,419,624,777,899,1001,1087,1161,1225,1280];
const x905=[0,71,160,276,452,644,787,905,1004,1090,1162,1226,1280];
const x907=[0,75,172,310,509,671,803,914,1010,1093,1164,1226,1280];
const x912=[0,94,242,422,574,709,827,930,1020,1098,1166,1227,1280];
const y904=[0,20,46,77,118,174,260,380,470,531,576,611,638,661,678,691,703,713,720];
const y905=[0,22,50,84,129,195,300,412,488,543,584,618,644,664,681,694,705,714,720];
const y907=[0,26,59,102,162,260,375,456,516,562,598,627,650,669,684,696,706,714,720];
const y912=[0,42,102,198,306,390,458,512,557,592,622,645,664,678,689,700,709,716,720];
const scanX=[0,32,97,170,253,350,458,583,723,881,1062,1212,1280];
const scanY=[0,12,24,38,56,77,103,135,174,220,277,347,433,540,637,668,695,714,720];
const frame901x=[0,64,142,237,357,530,733,876,987,1080,1157,1223,1280];
const frame901y=[0,16,36,61,90,129,181,257,375,476,541,587,621,649,670,687,700,711,720];
const repairX=[0,186,352,501,633,751,856,950,1033,1106,1171,1229,1280];
const repairY=[0,142,257,350,424,484,533,572,603,629,649,666,680,690,699,706,711,716,720];
function looseAxes(f){
  return [measuredCurve(f,[[875,...scanX],[887,...scanX],[889,0,49,114,188,274,372,485,616,771,964,1115,1213,1280],
    [897,0,60,131,216,316,438,603,813,957,1063,1149,1220,1280],
    [900,0,63,139,231,344,499,710,865,982,1076,1156,1222,1280],[901,...frame901x],
    [902,0,66,146,244,373,566,751,884,992,1082,1159,1224,1280],
    [904,...x904],[905,...x905],[907,...x907],[912,...x912],[925,...gridX],[942,...repairX]]),
    measuredCurve(f,[[875,...scanY],[887,...scanY],[889,0,4,14,26,39,56,76,101,131,168,214,271,344,446,556,625,669,700,720],
    [897,0,12,27,45,67,95,128,171,229,315,436,526,583,623,653,676,694,708,720],
    [900,0,15,34,56,84,119,164,228,329,447,524,576,614,643,667,685,699,710,720],[901,...frame901y],
    [902,0,17,39,65,98,141,201,295,415,498,554,596,629,653,673,689,701,711,720],
    [904,...y904],[905,...y905],[907,...y907],[912,...y912],[925,...gridY],[942,...repairY]])];
}
export const inspectionAxes=looseAxes;
const panelRoad=[[899,333,110,678,287],[900,344,84,710,329],[901,357,90,876,375],[902,373,65,884,415],
  [904,419,46,1001,470],[905,452,50,1004,488],[907,509,26,1093,516],[912,574,42,1098,557],
  [919,609,103,1101,583],[925,624,127,1103,595],[941,633,142,1106,603]];
function gridStage(f){
  const [x,y]=looseAxes(f), [l,t,r,b]=measuredCurve(f,panelRoad), on=R(f,898,902);
  const register=(nodes,a,b)=>[
    ...nodes.map(v=>({v,a:1-on*(1-R(Math.min(Math.abs(v-a),Math.abs(v-b)),.5,10))})),
    {v:a,a:on,edge:true},{v:b,a:on,edge:true}
  ].filter(v=>v.a>0).sort((a,b)=>a.v-b.v);
  return {x,y,gx:register(x,l,r),gy:register(y,t,b),panel:[l,t,r-l,b-t]};
}
const tiles=[
  [4,4,6,6,880,897,.22],[9,5,10,8,881,899,.12],[2,9,4,12,881,902,.41],
  [7,8,8,11,882,898,.39],[8,12,10,14,883,901,.48],[3,13,6,14,882,904,.43],
  [11,9,12,10,883,896,.20],[1,11,2,13,889,899,.18],[10,13,11,14,892,900,.16],
];
export function inspectionTransition(f,stage=gridStage(f)){
  if(blackStage){registeredInspection(f);return;}
  fill(paper);
  stageLight(c,'#d9d4c9',.94);
  const fade=1-R(f,890,900);
  if(fade>0)alpha(fade,()=>pillarScan(f));
  const sx=stage.x, sy=stage.y;
  for(const [i,[a,b,d,e,start,end,power]] of tiles.entries()){
    const opening=R(f,start-.28,start+2), closing=R(f,end-2,end+1.5);
    if(opening<=0||closing>=1)continue;
    const x=sx[a],y=sy[b],w=sx[d]-x,h=sy[e]-y, vertical=i%3!==1;
    const span=(1-closing)*opening, rx=vertical?x:x+w*(i%2?1-span:0), ry=vertical?y+h*(i%2?0:1-span):y;
    clip(x,y,w,h,0,()=>clip(rx,ry,vertical?w:w*span,vertical?h*span:h,0,()=>{
      fill('#e0dcd5',x,y,w,h);
      const tumble=1-opening, glint=opening*(1-opening)*2.2;
      alpha(power+.28*glint,()=>imageScan(f,.07,x-w*(.48+.15*tumble),y-h*(.85+.12*closing),w*2.1,h*2.2));
      fill(grad(x,y,x+w,y+h,[0,'#fff8ed33'],[.42,'#ede7ee1c'],[1,'#cbc9c337']),x,y,w,h);
      const edgeY=ry+(i%2?h*span:0),edgeX=rx+(i%2?0:w*span);
      alpha(glint,()=>line(vertical?[[rx,edgeY],[x+w,edgeY]]:[[edgeX,ry],[edgeX,ry+h]],'#fff6db',1.3));
    }));
  }
  if(f>=875&&f<889){
    const a=R(f,875,882);
    alpha(a,()=>{
      for(const x of sx)line([[x,0],[x,720]],'#fffcf2dd',1.12);
      for(const y of sy)line([[0,y],[1280,y]],'#fffcf2eb',1.12);
      for(const [i,j,r] of [[1,4,2],[5,7,3],[9,9,6],[10,10,5],[3,14,6],[8,12,3]]){
        circle(sx[i],sy[j],r*R(f,877,888),'#fffef6');
      }
    });
  }
}
function chart(x,y,w,h,p){
  clip(x,y,w,h,5,()=>{
    fill('#2c232f',x,y,w,h);pair('曲线','Curves',x+12,y+19,22,'#f8ecf5',{max:w-24});
    const a=x+12,z=y+37,ww=w-24,hh=h-49;
    for(let i=0;i<=4;i++)line([[a+ww*i/4,z],[a+ww*i/4,z+hh]],'#5d4b61',1);
    line([[a,z+hh],[a+ww,z]],'#614e64',1);
    const pts=guide.layers.find(l=>l.adjustment.tool==='tone-curve').adjustment.points;
    const coords=pts.map(({input,output})=>[a+ww*input/255,z+hh*(1-mix(input,output,p)/255)]);
    line(coords,'#e0b2ee',2.1);for(const [cx,cy] of coords)circle(cx,cy,2.75,'#fff2ff');
  });
}
const moduleRoad=[
  [1,1,2,2,908,'detail'],[0,2,1,4,902,'curve'],[2,2,3,4,910,'paint'],
  [3,0,4,1,903,'code'],[1,4,2,6,911,'action'],[10,1,12,3,911,'file'],
  [2,6,4,8,909,'result'],[9,9,11,11,917,'result'],[0,10,2,11,908,'small'],
  [10,4,12,6,916,'ramp'],[10,7,12,8,920,'detail'],
];
function atlasTiles(f,sx,sy){
  for(const [i,[a,b,d,e,start,kind]] of moduleRoad.entries()){
    const [x,y,w,h]=[sx[a],sy[b],sx[d]-sx[a],sy[e]-sy[b]], p=R(f,start,start+6), q=R(f,935+i*.13,942+i*.17);
    if(p<=0||w<16||h<12)continue;
    const t=R(f,start+1,start+7), reveal=p*w;
    clip(x,y,reveal,h,0,()=>alpha(1-.5*q,()=>{
      c.translate(-w*.20*(1-t),0);
      if(kind==='detail')plate('P4',x,y,w*1.06,h,{crop:[1156,627,440,368],mode:'cover'});
      else if(kind==='result')plate('desktop/graded-ref',x,y,w*1.09,h,{ay:.48});
      else if(kind==='curve')chart(x,y,w+5,h,R(f,start+5,start+23));
      else if(kind==='code'){
        fill('#28212c',x,y,w+4,h);
        ['const values = {','  "--palette-primary": primary,','  "--palette-focus": focus,','  "--palette-glass": glass,','};'].forEach((s,k)=>alpha(R(f,start+k,start+k+3),()=>text(s,x+7,y+20+k*Math.min(17,h*.14),Math.min(11,w*.048),k===1?'#e8cfa4':'#e9ddee',{mono:true})));
      }else if(kind==='paint'||kind==='ramp'){
        fill('#f4eee8',x,y,w+3,h);
        const palette=archive[5].colors;
        if(kind==='paint')pair('取样色','Palette',x+9,y+25,24,'#2f2732',{max:w-18});
        const barW=(w-16)/palette.length,H=kind==='paint'?h*.30:h*.55, yy=kind==='paint'?y+h*.50:y+h*.22;
        palette.forEach((color,k)=>{const v=R(f,start+2+k,start+6+k);if(v>0)fill(color,x+8+barW*k,yy,Math.max(0,barW*v-1),H);});
      }else{
        fill(kind==='small'?'#38313b':'#f6f0eb',x,y,w+2,h);
        if(kind==='file'){
          text('.cube',x+9,y+Math.min(22,h*.23),Math.min(29,w*.22),'#2a212c',{mono:true});
          pair('色彩查找表','Color LUT',x+9,y+Math.min(55,h*.61),16,'#584857',{max:w-18});
        }else if(kind==='action'){
          pair('输出','Export',x+11,y+h*.48,23,'#2d2331',{max:w-61});
          round(x+w-39,y+h*.50-13,26,26,5,'#33273a');line([[x+w-30,y+h*.50],[x+w-19,y+h*.50],[x+w-24,y+h*.50-5]],'#fbf3fb',1.65);
        }else pair('原图','Source',x+9,y+h/2,13,'#fbf1fc',{max:w-18});
      }
      const glint=Math.sin(p*Math.PI)*.75;
      if(glint>0)alpha(glint,()=>fill(grad(x+reveal-55,y,x+reveal+14,y+h*.13,[0,'#ffdda000'],[.53,'#e5d0f5dd'],[1,'#97ddfd00']),x,y,w,h));
      coating(c,x,y,w,h,0,p*1.3-.15,.47,i%4,false);
    }));
  }
}
export function measuredGrid(f){
  if(blackStage){registeredInspection(f);return;}
  const stage=gridStage(f), {x:sx,y:sy,gx,gy,panel}=stage;
  inspectionTransition(f,stage);
  if(f>=900){
    const [x,y,w,h]=panel;
    alpha(R(f,897,901),()=>{
      fill(grad(x,y,x+18,y+h,[0,'#a5ecf5'],[.48,'#a8dff1'],[1,'#e3addc']),x,y,w,h);
      clip(x,y,w,h,0,()=>{
        c.translate(x,y);c.scale(w/500,h/300);c.filter='blur(17px)';
        const gain=R(f,900,904), dy=track(f,[[900,14],[901,9],[903,-9],[905,-16]])[0];
        const streams=[[-17,158+dy,136,195,'#eeb0db'],[209,215-dy,115,140,'#ea98c8'],[436,224+dy*.8,93,149,'#f49b93'],
          [520-105*gain,70+dy,123+35*gain,79+93*gain,'#ffc451'],[381+dy,121,140,121,'#a6fbf3']];
        for(const [j,[xx,yy,ww,hh,col]] of streams.entries())alpha(j===3?.95*gain:j===4?.83:.81,()=>{
          c.beginPath();c.moveTo(xx-ww*.45,yy+hh*.65);c.bezierCurveTo(xx-ww,yy+hh*.14,xx-ww*.44,yy-hh*.60,xx+ww*.1,yy-hh*.52);
          c.bezierCurveTo(xx+ww*.45,yy-hh*.5,xx+ww*.48,yy+hh*.06,xx+ww*.56,yy+hh*.64);c.fillStyle=col;c.fill();
        });
        alpha(gain*.75,()=>{
          c.translate(618-181*gain,60+13*gain);c.scale(170,87);
          disc(0,0,1,1,.25,grad(-.95,-.28,.41,.71,[0,'#fff0b700'],[.30,'#fff2b9d9'],[1,'#ffc261']));
        });
      });
    });
    alpha(R(f,900,904),()=>clip(x,y,w,h,0,()=>{
      const open=R(f,901,909), sw=w*1.04, sh=Math.max(h,sw*9/16), ix=x+(w-sw)*.49, iy=y+(h-sh)*.51;
      if(open<1)pillarScan(f,ix,iy,sw,sh);
      const edge=x+w*(1.27*open-.17), drift=w*.09*recoil(f,905,16);
      const mask=new Path2D();mask.moveTo(x,y);mask.lineTo(edge+w*.13,y);
      mask.bezierCurveTo(edge-w*.11+drift,y+h*.28,edge+w*.12-drift,y+h*.64,edge-w*.09,y+h);
      mask.lineTo(x,y+h);mask.closePath();
      c.save();c.clip(mask);plate('P4',ix,iy,sw,sh,{mode:'cover',ax:.55,ay:.52});c.restore();
      const flash=R(f,904,904.8)*(1-R(f,905,906));
      alpha(flash*.88,()=>{
        const lift=R(f,904,906), xx=x+w*(.78+.15*lift), yy=y+h*(.37-.13*lift);
        c.filter='blur(21px)';
        fill(grad(x,y+h*.09,x+w*.18,y+h,[0,'#b7f0f500'],[.40,'#c4ebe81b'],[.70,'#83d6e6a9'],[1,'#7ccde0d0']),x-32,y,w+66,h+31);
        disc(xx,yy,w*.27,h*.24,.43,grad(xx-w*.25,yy,xx+w*.24,yy,[0,'#ffd47a00'],[.42,'#ffc779cf'],[1,'#ffc391a0']));
        disc(x+w*.15,y+h*.99,w*.24,h*.22,.12,'#daacd5a3');
      });
    }));
  }
  const carry=R(f,897,899)*(1-R(f,904,906));
  if(carry>0)alpha(carry,()=>{
    const x=sx[2],y=sy[8],w=sx[3]-x,h=sy[9]-y;
    clip(x,y,w,h,0,()=>{
      c.filter='blur(3.2px)';
      for(const [dx,dy,shade] of [[.15,.39,'#fdf2c1'],[.37,.33,'#f9bb74'],[.63,.64,'#ffce7c'],[.81,.44,'#f7b46b']])
        disc(x+w*dx,y+h*dy,w*.19,h*.29,.4,grad(x,y,x+w,y+h,[0,'#ffffff00'],[.45,shade],[1,'#f1d0aa00']));
    });
    fill(grad(sx[1],sy[3],sx[2],sy[6],[0,'#a8dff036'],[.57,'#ccdafa93'],[1,'#c5e4ef44']),sx[1],sy[3],sx[2]-sx[1],sy[6]-sy[3]);
  });
  atlasTiles(f,sx,sy);
  if(fusion&&f>=901){
    const [x,y,w,h]=panel;
    coating(c,x,y,w,h,0,R(f,902,939)*1.25-.1,.58*R(f,901,908),2,false);
  }
  {
    const weight=mix(1.12,1.38,R(f,889,901));
    for(const {v,a} of gx)alpha(a*.85,()=>line([[v,0],[v,720]],'#fffcf2d8',weight));
    for(const {v,a} of gy)alpha(a*.86,()=>line([[0,v],[1280,v]],'#fffcf2dd',weight));
    for(const [i,j,r] of [[1,4,2],[5,7,3],[9,9,6],[10,10,5],[3,14,6],[8,12,3]]){
      alpha(1-R(f,890,898),()=>circle(sx[i],sy[j],r,'#fffef6'));
    }
    for(let j=1;j<gy.length-1;j++)for(let i=1;i<gx.length-1;i++){
      const a=i>=4&&i<=9&&j>=2&&j<=8;
      const r=a?(gx[i].edge?8.8:4.7):Math.max(1.9,Math.min(13,(gy[j+1].v-gy[j-1].v)*.061)*(i<5?1:.78));
      const grow=R(f,889+(i+j)%3,899+(i+j)%2);
      const base=f<=902?Math.min(r,.047*(gy[j+1].v-gy[j-1].v)+1.8):r;
      const inPanel=gy[j].edge&&gx[i].v>=panel[0]&&gx[i].v<=panel[0]+panel[2];
      if(grow>0)alpha(gx[i].a*gy[j].a*.73,()=>circle(gx[i].v,gy[j].v,(inPanel?(gx[i].edge?5.6:4.3):Math.min(4.8,base*.67))*grow,'#fffdf8'));
    }
  }
}

const lineTrackX=[[877,-61,12,93,184,286,402,532,681,844,1017,1198],
  [880,-13,54,131,217,315,427,552,693,850,1019,1198],
  [882,8,75,149,234,330,440,564,702,857,1025,1202],...registeredLines.map(([f,x])=>[f,...x])];
const lineTrackY=[[877,-10,7,23,42,66,95,131,174,226,289,365,457,560,630,674,700,718],
  [881,15,31,50,74,104,139,183,236,301,379,445,541,613,657,681,704,718],
  ...registeredLines.map(([f,,y])=>[f,...y])];
const refGlass=[[1,2,2,5,880.6,892.8,4],[2,9,4,12,881.0,905.4,3],[9,2,10,4,881,898,1],
  [7,5,8,8,882.1,897.8,2],[8,10,10,13,884.1,897.9,5],[9,8,10,10,890,902,2],
  [11,11,12,12,893,904,3],[7,10,8,12,894,906,1],[1,3,2,6,897,913,2]];
// A bounding edge changes grid cells only where the original does. Between
// these choices it inherits the exact same fractional coordinate as the grid.
const heroCells=[[899,4,5,6,8],[900,4,4,6,8],[901,4,4,7,8],[902,4,3,7,8],
  [903,4,3,8,8],[904,4,2,8,8],[905,4,2,8,8],[906,4,.93,9,8],
  [907,4,1,9,8],[942,4,1,9,8]];
const cellPosition=(list,v)=>{const i=Math.min(list.length-2,Math.floor(v));return mix(list[i],list[i+1],v-i);};
const registeredModules=[[0,2,1,4,902,'curve'],[0,10,1,11,902,'small'],[9,11,12,13,902,'status'],
  [3,8,4,9,906,'small'],[3,0,4,1,908,'code'],[2,2,3,4,910,'paint'],[1,4,2,5,912,'action'],
  [1,1,2,2,915,'detail'],[10,0,12,1,909,'file'],[10,2,11,3,911,'marker']];
function registeredInspection(f,layer=1){
  const at=Math.min(f,942), x=[0,...measuredCurve(at,lineTrackX),1280],y=[0,...measuredCurve(at,lineTrackY),720];
  const residual=1-R(f,940.9,944.8);
  if(f<902)alpha((1-R(f,890.5,900.1))*layer,()=>{
    if(f>885)c.filter=`blur(${R(f,885,897)*11}px)`;
    pillarScan(f);
  });
  if(f<876.5)return;
  const wire=R(f,876.5,883.5)*layer;
  for(const [a,b,d,e,start,end,hue] of refGlass){
    const open=R(f,start,start+1.4),close=1-R(f,end-2.2,end+.4);
    if(open*close<.001)continue;
    const xx=x[a],yy=y[b],ww=x[d]-xx,hh=y[e]-yy;
    if(ww<=0||hh<=0)continue;
    const colors=['#ffb455','#bceaf1','#e1a7d9','#efd2a8','#a0dbe5','#f9b77b'];
    alpha(open*close*layer,()=>clip(xx,yy,ww,hh,0,()=>{
      const k=R(f,start,end), direction=hue%2?1:-1;
      fill(grad(xx,yy,xx+ww,yy+hh,[0,'#e1dde441'],[.75,'#dadae0b7'],[1,'#b8bfcd64']),xx,yy,ww,hh);
      alpha(.73,()=>{
        c.filter=`blur(${Math.min(11,ww*.10)}px)`;
        const u=xx+ww*(.31+direction*.39*k),v=yy+hh*(.43+.13*k);
        disc(u,v,ww*.38,hh*.49,-.32,grad(u-ww*.4,v,u+ww*.36,v+hh*.4,[0,'#fff0'],[.43,colors[hue]],[1,'#fff0']));
      });
    }));
  }
  let hero;
  if(f>=899&&residual>0){
    const [a,b,d,e]=measuredCurve(f,heroCells), l=cellPosition(x,a),r=cellPosition(x,d), t=cellPosition(y,b), bottom=cellPosition(y,e);
    const w=r-l,h=bottom-t;
    hero=[l,t,r,bottom];
    alpha(R(f,898.8,900.15)*residual*layer,()=>clip(l,t,w,h,0,()=>{
      const glide=R(f,899,942), raw=R(f,904.05,906.75), bloom=R(f,900,904);
      const ax=.52+.053*glide, ay=.44+.073*glide;
      plate('P4',l,t,w,h,{mode:'cover',ax,ay});
      alpha(1-raw,()=>{
        fill(grad(l,t,l+w*.12,bottom,[0,'#93d9ee'],[.58,'#a0ddeb'],[1,'#d89bd4']),l,t,w,h);
        c.filter=`blur(${w*.08}px)`;
        disc(l+w*(.48+.46*bloom),t+h*.29,w*.29,h*.24,.16,'#ffc679');
        disc(l+w*.15,bottom-h*(.01+.23*bloom),w*.18,h*.24,.34,'#e9a7cd');
        disc(l+w*.69,t+h*(.64+.11*bloom),w*.13,h*.50,-.31,'#8fdfe8');
      });
    }));
  }
  for(const [a,b,d,e,start,kind] of registeredModules){
    const p=R(f,start-.35,start+1.65), hide=f<942?1:residual;
    if(!p||!hide)continue;
    const xx=x[a],yy=y[b],ww=x[d]-xx,hh=y[e]-yy;
    if(ww<2||hh<2)continue;
    alpha(hide*layer,()=>clip(xx,yy,ww,hh,0,()=>{
      c.translate(-ww*.56*(1-p),-hh*.24*(1-p));
      if(kind==='curve')chart(xx,yy,ww,hh,R(f,916,938));
      else if(kind==='detail')plate('P2',xx,yy,ww,hh,{mode:'cover',ax:.53,ay:.40});
      else if(kind==='paint'){
        fill('#ece5ed',xx,yy,ww,hh);
        const progression=R(f,911,928), yy0=yy+hh*.58;
        pair('色彩提取','Palette',xx+8,yy+hh*.33,Math.min(18,hh*.21),'#3b3044',{max:ww-16});
        archive[5].colors.forEach((col,i)=>round(xx+8+i*(ww-16)/5,yy0,(ww-16)/5-2,hh*.24*R(progression,i*.15,.32+i*.15),2,col));
        alpha(R(f,927,931)*.88,()=>fill(grad(xx,yy,xx+ww,yy+hh,[0,'#dfb3dd'],[.54,'#e0ccd8'],[1,'#bdd9f4']),xx,yy,ww,hh));
      }else if(kind==='action'||kind==='file'){
        fill('#eee8ef',xx,yy,ww,hh);pair(kind==='action'?'输出':'配色',kind==='action'?'Export':'Colors',xx+9,yy+hh*.51,Math.min(16,hh*.27),'#382d3a',{max:ww-18});
      }else{
        fill('#100e17',xx,yy,ww,hh);
        if(kind==='code'){
          ['applyAccentPalette(', '  root, palette, theme', ');'].forEach((s,i)=>alpha(R(f,909+i*2,912+i*2),()=>text(s,xx+6,yy+11+i*13,9,i===1?'#cbb9e5':'#e3dceb',{mono:true})));
        }else if(kind==='status'){
          const s=R(f,908,921), u=xx+12, v=yy+hh*.52;
          alpha(s,()=>{circle(u,v,Math.min(4,hh*.18),'#ffca84');text('.cube',u+10,v,Math.min(14,hh*.56),'#f4eafb',{mono:true});});
        }
      }
    }));
  }
  alpha(wire,()=>{
    for(const xx of x.slice(1,-1))line([[xx,0],[xx,720]],'#fff9f3a9',1.12);
    for(const yy of y.slice(1,-1))line([[0,yy],[1280,yy]],'#fff9f3b5',1.14);
    for(let j=1;j<y.length-1;j++)for(let i=1;i<x.length-1;i++){
      const [l,t,r,b]=hero??[-1,-1,-1,-1], xx=x[i],yy=y[j];
      const inside=xx>l+2&&xx<r-2&&yy>t+2&&yy<b-2;
      const size=Math.min((x[i+1]-x[i-1])*.052,(y[j+1]-y[j-1])*.063,13);
      const q=R(f,885.2+((i*7+j*11)%19)*.47,890.2+((i*7+j*11)%19)*.55)*residual;
      if(q>.002)alpha(.92*q,()=>circle(xx,yy,Math.max(1.1,size)*(inside?.48:1)*(.36+.64*q),'#fffaf4'));
    }
  });
}

export function gridToExport(f){registeredInspection(f,1-R(f,941.8,946.3));}

const atlasX=[0,150,283,404,521,629,758,877,1000,1095,1175,1234,1280];
const atlasY=[0,93,174,248,316,383,439,488,537,575,606,631,653,670,684,696,706,714,720];
const atlasChips=[
  [1,1,3,3,889,'still'],[1,4,3,6,895,'curve'],[0,6,2,8,900,'palette'],
  [2,8,5,10,905,'result'],[9,1,11,3,902,'file'],[10,5,12,7,912,'still'],[6,11,9,13,917,'palette'],
];
function registeredAtlas(f){
  const unfold=travel((f-879)/44,.46), settle=travel((f-902)/40,.42);
  const x=atlasX.map(v=>v+Math.sin(v/1280*Math.PI)*(-53+85*unfold+19*settle));
  const y=atlasY.map(v=>v+Math.sin(v/720*Math.PI)*(-34+63*unfold-11*settle));
  const panel=[x[3],y[2],x[9]-x[3],y[8]-y[2]];
  const [px,py,pw,ph]=panel, wash=R(f,885,905), enter=R(f,883,904), clean=R(f,898,928);
  fill(grad(0,0,1280,720,[0,'#ebe6e1'],[.46,'#d8d4dc'],[1,'#c4c5d2']));
  alpha(1-wash,()=>pillarScan(f));
  if(enter>0){
    const frame=[0,0,1280,720].map((v,i)=>mix(v,panel[i],enter)), [xx,yy,ww,hh]=frame;
    alpha(R(f,882,891),()=>clip(xx,yy,ww,hh,Math.min(6*enter,hh*.05),()=>{
      // Identical image mapping for the raw and prism layers, including the final reveal.
      const z=1+.035*settle, cw=Math.max(ww,hh*16/9)*z,ch=cw*9/16;
      const ix=xx+(ww-cw)*.57, iy=yy+(hh-ch)*.54;
      plate('P4',ix,iy,cw,ch,{mode:'stretch'});
      alpha(1-clean,()=>pillarScan(f,ix,iy,cw,ch));
    }));
    alpha(R(f,888,907)*.53,()=>round(xx,yy,ww,hh,5,null,'#fefafd',1.5));
  }
  for(const [i,[a,b,d,e,start,kind]] of atlasChips.entries()){
    const q=R(f,start,start+9);if(!q)continue;
    const xx=x[a],yy=y[b],ww=x[d]-xx,hh=y[e]-yy;
    alpha(q,()=>clip(xx,yy,ww,hh,0,()=>{
      const advance=R(f,start,start+11);
      clip(xx,yy,ww*advance,hh,0,()=>{
        if(kind==='still'||kind==='result')plate(kind==='result'?'M3':i===0?'P2':'P4',xx,yy,ww,hh,{mode:'cover',ax:.54,ay:.52});
        else if(kind==='curve')chart(xx,yy,ww,hh,advance);
        else{
          fill(grad(xx,yy,xx+ww,yy+hh,[0,'#f7f3fa'],[1,'#e2dbe9']),xx,yy,ww,hh);
          if(kind==='palette')archive[i%archive.length].colors.forEach((color,k)=>round(xx+ww*(.10+k*.16),yy+hh*.4,ww*.13,hh*.26,2,color));
          else text('.cube',xx+ww*.15,yy+hh*.54,Math.min(29,ww*.16),'#48404f',{mono:true});
        }
      });
      const lx=xx+ww*advance;
      alpha(Math.sin(Math.PI*advance)*.69,()=>line([[lx,yy],[lx,yy+hh]],'#fff8ef',1.8));
    }));
  }
  const weave=R(f,875,895), light=R(f,884,926);
  if(weave>0){
    for(const [i,v] of x.entries())alpha(weave*(.38+.30*R(f,877+i*.56,885+i*.56)),()=>line([[v,0],[v,720]],'#fffdf6c9',.85));
    for(const [i,v] of y.entries())alpha(weave*(.33+.31*R(f,879+i*.38,889+i*.38)),()=>line([[0,v],[1280,v]],'#fffdf6cb',.85));
    for(const i of [1,2,3,5,7,9,11])for(const j of [1,3,5,8,10,13,16]){
      const q=R(f,879+i*.50+j*.38,887+i*.50+j*.38), atEdge=(i===3||i===9)&&(j===2||j===8);
      alpha(q*(atEdge?.94:.67),()=>circle(x[i],y[j],atEdge?3.8:1.8,'#fffdf7'));
    }
    const sweep=px+pw*light;
    alpha(.30*Math.sin(Math.PI*light),()=>fill(grad(sweep-90,py,sweep+105,py+ph*.36,[0,'#fff0'],[.48,'#ffdcb375'],[.58,'#e7e9ff88'],[1,'#fff0']),px,py,pw,ph));
  }
}
