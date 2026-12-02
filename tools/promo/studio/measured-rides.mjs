import {native,pair,proof} from './plates.mjs';
import {c,fill,round,clip,circle,text,line,grad,halo,alpha,R,mix,badge,foil,cursor} from './draw.mjs';
import {measuredFloor,track} from './measured-map.mjs';
import {flower} from './measured-commerce.mjs';
import {prism,rideSweep} from './prism.mjs';
import {waterfrontBox} from './waterfront-motion.mjs';

const white='#f6f3ef', orange='#ff9b29', blue='#21a9ef', char='#1c1c1d', mono={mono:true};
function icon(label,x,y,kind='dark',size=36){
  circle(x,y,size/2,kind==='dark'?'#0a0a0b':'#272728');text(label,x,y,Math.round(size*.55),'#ebe7e2',{align:'center'});
}
function statLabel(label,x,y,w){
  round(x,y,w,19,4,'#110f0e');round(x+2,y+2,14,15,3,blue);text(label,x+20,y+9.3,11,'#f9f2e7',mono);
}
export function rideScreen(x,y,w,h,f){
  clip(x,y,w,h,16*w/268,()=>{
    c.translate(x,y);c.scale(w/268,h/582);
    fill('#c6c6bf',0,0,268,582);
    fill(grad(0,187,0,580,[0,'#9b9c9600'],[.55,'#42413a55'],[1,'#191714a8']),0,187,268,395);
    if(f<479){
      const opening=f>=466&&f<=478, t=R(f,466,478);
      prism(f,'ride',0,0,268,582,(1-R(f,468,479))*(opening?.24:1));
      if(opening)alpha(1-R(f,470,479),()=>{
        fill(grad(37,60,243,511,[0,'#b5eaf1'],[.33,'#8fdef4'],[.64,'#b1dce9'],[1,'#b4e8ee']),0,0,268,582);
        for(const [x0,y0,rx,ry,angle,col] of [[84,184,116,64,.45,'#fff0b5'],[165,232,192,55,.49,'#ff9549'],
          [211,250,176,77,.54,'#f5acb6'],[246,25,82,119,-.6,'#ffa33e'],[54,445,133,96,-.2,'#c6f5ec'],[61,549,96,76,.5,'#ffcf80']]){
          c.save();c.translate(x0+18*t,y0-31*t);c.rotate(angle);c.scale(rx,ry);circle(0,0,1,halo(0,0,1,col,`${col}00`));c.restore();
        }
      });
    }
    const q=R(f,503,505), hud=R(f,471,478), topOut=R(f,507,512);
    alpha(R(f,469,479),()=>proof(0,66,268,442,.5+.16*Math.sin((f-479)*.065),true,'P2','M3',f));
    alpha(R(f,469,476),()=>native('split',8,9,252,34,{region:'header',mode:'cover',r:7}));
    alpha(R(f,469,476)*(1-topOut),()=>pair('前后对照','Before / After',134,49-7*topOut,16,'#fff',{align:'center',max:248}));
    if(f<=504&&hud>0)clip(0,494,268,88*hud,0,()=>{
      c.translate(0,9*(1-hud));
      native('strength',0,494,268,84,{region:'controls',mode:'cover'});
    });
    if(q>0){
      const yy=track(f,[[503,582],[504,282],[505,276],[506,279],[509,278]])[0];c.save();c.translate(0,yy);
      clip(4,0,260,300,17,()=>{
        native('strength',4,0,260,300,{region:'controls',mode:'cover'});
        pair('仿色强度','Match Strength',133,24,15,'#241e2b',{align:'center',max:233});
      });
      c.restore();
    }
  });
}
export function measuredPhone(f){
  fill('#f5f0eb');rideSweep(f);
  rideScreen(...waterfrontBox(f),f);
}
const repositoryIcon=new Path2D('M 9 20 C 5 21 4 18 3 16 M 14 22 L 14 18 C 14 17 14 16 13.2 15.4 C 17 15 20 13.5 20 9 C 20 7.8 19.4 6.4 18.5 5.5 C 18.8 4.2 18.7 3.2 18.2 2 C 16.5 2 15.2 3 14 4 C 12.2 3.5 10 3.5 8 4 C 6.7 3.1 5.5 2 3.8 2 C 3.1 3.2 3.4 4.2 3.6 5.5 C 2.5 6.6 2 7.8 2 9 C 2 13.6 5 15.1 8.8 15.4 C 8 16.3 8 17.4 8 18.4 L 8 22');
export function toolbarStrip(x,y,w,h,hover=0){
  clip(x,y,w,h,5,()=>{
    c.translate(x,y);c.scale(w/1190,h/64);
    native('split',0,0,1190,64,{region:'header',mode:'cover'});
    alpha(hover*.63,()=>round(839,11,39,42,6,grad(839,0,878,62,[0,'#f2c8f36b'],[1,'#d7cdf889'])));
  });
}
const rideRows=[['Ocean Beach Trail','March 12th, 2024','24.5 km / 15.2 miles'],['Presidio Forest','April 23th, 2023','18.7 km / 11.6 miles'],['Mount Sutro','May 9th, 2024','21.7 km / 13.5 miles']];
export function measuredRides(f){
  measuredFloor();
  const [top,dx,z]=track(f,[[535,115,-18,1],[543,92,-18,1],[553,88,-12,1],[558,84,-48,1.034],[559,81,-54,1.046]]);
  c.save();c.translate(dx,top);c.scale(z,z);
  round(0,0,1190,730,10,'#fbf8f5');toolbarStrip(0,0,1189,64);
  native('split',0,64,1178,662);
  for(let i=0;i<3;i++){
    const reveal=R(f,535+i*2,541+i*2), yy=349+i*104;
    if(reveal>0)clip(947,yy,214,94*reveal,5,()=>alpha((1-reveal)*.52,()=>{
      fill(grad(947,yy,1150,yy+94,[0,'#d8c1ee'],[1,'#c6f0f8']),947-8*(1-reveal),yy+5*(1-reveal),214,94);
    }));
  }
  c.restore();
  if(f>=552){const [x,y]=track(f,[[552,827,625],[556,852,677],[558,852,625],[559,849,613]]);cursor(x,y,25);}
}

const trips=[['Pacific Heights','Mountain Trip','1 h 35 min','16.8 km','$98.87'],['Baker Beach','Coastal Path','52 min','9.4 km','$56.92'],['Mount Sutro','Mountain Trail','2 h 42 min','21.7 km','$114.62'],['Crissy Field','Field Trail','1 h 18 min','13.2 km','$73.45']];
export function statsCard(x,y,w=142,h=201,f=1099){
  clip(x,y,w,h,5,()=>{
    c.translate(x,y);c.scale(w/142,h/201);fill('#1d1d1d',0,0,142,201);fill('#292929',0,0,142,28);text('Your Stats',9,14,9,'#e0d9d2',mono);
    for(const [i,[number,units,label,ic]] of [[f<1096?'483.4':'483.6','km','Total Distance','↔'],['34','','Total Rides','♧'],['89.6','kg','Carbon Saved','◉']].entries()){
      const yy=51+57*i;
      text(number,11,yy,22,'#f8f5f0');const nw=c.measureText(number).width;
      text(units,14+nw,yy+3,11,'#eee9e4');text(label,12,yy+19,9,'#9e9690',mono);badge(ic,112,yy-13,{w:20,h:20,r:5,bg:blue,fg:'#0d2430',size:12});
    }
  });
}
export function measuredProfile(f){
  measuredFloor();
  const [x,y,w,h]=track(f,[[1089,181,53,911,613],[1096,179,54,915,614],[1103,175,53,922,616]]);
  clip(x,y,w,h,8,()=>{
    c.translate(x,y);c.scale(w/916,h/614);
    native('export-done',0,0,916,614);
    for(const [i,y0] of [286,355,424,493].entries()){
      const first=[1087,1088,1090,1091][i], r=R(f,first,first+2.3), tone=R(f,first+1,first+4.5);
      if(r<=0||tone>=1)continue;
      clip(716,y0,193,66*r,0,()=>{
        c.translate(0,10*(1-r));
        alpha(.52*(1-tone),()=>fill(grad(716-42*tone,y0,895-42*tone,y0,[0,'#d8906c'],[.46,'#d0b2be'],[1,'#f7f4f100']),716,y0,193,65));
      });
    }
  });
}
