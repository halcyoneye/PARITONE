import {c,round,fill,text,line,grad,alpha,R,mix} from './draw.mjs';
import {track} from './measured-map.mjs';

// The link, precursor streaks and the populated calendar use the same light-bar renderer.
const palette=[['#eab4e7','#ffad5c','#d7eafa'],['#ffe3a2','#f5a937','#f6e8d4'],['#d1e9fb','#e9b7ec','#f09649']];
export function eventLight(f,x,y,w,h,i=0,blur=7,gain=1){
  const p=.48+.21*Math.sin(f*.29+i*1.3), [l,m,r]=palette[i%3];
  alpha(gain,()=>{
    c.filter=`blur(${blur}px)`;
    round(x,y,w,h,5,grad(x,y,x+w,y+h*.36,[0,l],[Math.max(.07,p-.38),l],[p,m],[Math.min(.97,p+.32),r],[1,r]));
  });
}
export function linkStreak(f){
  const [x,y,w,h]=track(f,[[382,358,335,42,53],[384,357,326,102,69],[386,355,322,500,71],[389,352,319,523,78],[395,352,318,523,79],[400,352,312,523,77],[406,352,310,523,77]]);
  alpha(R(f,382,387)*(1-R(f,400,407)),()=>{
    const q=R(f,382,386);
    c.filter=`blur(${mix(8,12,q)}px)`;
    const m=.32+.17*R(f,389,399);
    round(x,y,w,h,6,grad(x,y,x+w,y,[0,'#eda8ca'],[m*.71,'#ffa035'],[m,'#f5b65a'],[Math.min(.95,m+.18),'#d3eef7'],[1,'#dce3ed']));
  });
}
const drifting=[
  [389,406,184,519,234,82,2],[392,405,648,120,274,78,1],[394,405,149,189,379,79,0],
  [395,406,838,422,226,82,2],[400,411,586,535,208,75,1],
];
export const calendarBarSeeds=[
  [411.5,272,258,84,49,1],[413.6,376,303,148,50,1],[406,488,365,290,57,0],
  [403.5,837,249,88,53,0],[406,193,434,181,54,2],[413,928,424,139,52,1],
  [411,826,491,197,50,2],[406,312,526,253,56,2],[405,605,525,88,50,0],
];
export const dateEntrance=[411,413.5,416.4,418.1,419.7,421.1,422.4];
export function calendarBridge(f){
  // Warm entries travel through each other at different heights, then yield to the calendar slots.
  const reveal=R(f,410,421);
  fill('#ebe7e3');linkStreak(f);
  for(const [i,[start,end,x,y,w,h,p]] of drifting.entries()){
    const a=R(f,start,start+5), b=R(f,end-4,end);
    eventLight(f,x-(1-a)*(i%2?25:10),y+8*(1-a)-b*(i%2?9:4),w*(.36+.64*a),h,p,7+3*b,a*(1-b));
  }
  for(const [i,[start,x,y,w,h,p]] of calendarBarSeeds.entries()){
    const a=R(f,start,start+3.3);
    if(f>=415)continue;
    eventLight(f,x-(1-a)*19,y+(1-a)*7,w*(.55+.45*a),h,p,9,a);
  }
  if(f>=409){
    alpha(R(f,411.5,415)*.34,()=>text('Track and plan bike rentals',200,79,14,'#a07850',{mono:true}));
    for(let i=0;i<7;i++){
      const left=mix(143,190,R(f,411,415)), x=left+i*137, a=R(f,dateEntrance[i]-.9,dateEntrance[i]+.55);
      alpha(R(f,411+i,413+i),()=>line([[x+147,149],[x+147,720]],'#bca39266',1.5));
      alpha(a,()=>text(String(22+i),x+13,194,51,'#d18f5e'));
    }
    alpha(reveal,()=>line([[200,144],[1097,144]],'#cec3b7aa',1));
  }
}
