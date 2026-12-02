import {c,fill,round,clip,text,font,line,grad,alpha,R,mix,hash,key} from './draw.mjs';
import {track} from './measured-map.mjs';
import matchSource from '../../../src/core/color/match.ts?raw';
import {deep,stageLight,coating,glassBody} from './fusion-materials.mjs';

const metadata='Ln 918, Col 3    Spaces: 2    UTF-8    LF    TypeScript';
function chrome(x,y,w,h,editor=false,dark=false){
  const r=new URLSearchParams(location.search).has('motion21')?Math.min(13,6+h*.018):0;
  if(deep&&editor&&!dark){
    glassBody(c,x,y,w,h,13,.24,.82,0,true);
    round(x+1,y+1,w-2,h-2,12,'#11101cc0');
  }
  coating(c,x,y,w,h,r,Math.min(.99,.21+(w-790)*.0014),.69,0,false);
  round(x,y,w,h,r,null,dark?'#151e2b':'#3c3a3a',1.05);
  if(h<130)return;
  text(editor?'src/core/color/match.ts':'PARITONE',x+22,y+(editor?28:19),editor?16:12,dark?'#1f2937':'#bbb9b8',{mono:true});
  text(metadata,x+w-18,y+h-(editor?29:16),12,dark?'#1f2937':'#888583',{align:'right',mono:true});
  if(editor)text('+  ▢  ⋮',x+w-16,y+23,21,dark?'#222b39':'#595859',{align:'right'});
}

function arrow(x,y,w,h,color,stroke){
  line([[x,y],[x+w,y]],color,stroke);
  line([[x+w-h,y-h],[x+w,y],[x+w-h,y+h]],color,stroke);
}

const steps=[[589,'L',584],[591,'LU',537],[594,'LUT',489],[597,'LUT ',489],[599,'LUT E',466],
  [601,'LUT EX',433],[603,'LUT EXP',406],[606,'LUT EXPORT',325],[608,'LUT EXPORT',325]];
const cream='#f4f0ee', bg='#1c1c1c';
const source=matchSource.split(/\r?\n/).slice(917,927);
const detail=new URLSearchParams(location.search).has('elements-09');
const revealAt=[636,639,640,644,647,650,653,656,658,661];
const syntax=(s)=>s.startsWith('//')?'#9cb295':s==='const'?'#e0a0ca':/^(fitToneCurve|buildPaletteField|clamp)$/.test(s)?'#e4cc92':/^\d+$/.test(s)?'#aad5de':'#e5e3e2';

export function terminal(f){
  const dark=f>=673;
  if(!dark){
    fill(grad(0,0,960,720,[0,'#1e1e1e'],[.54,bg],[1,'#1d1d1d']));
    for(let i=0;i<32;i++)fill(i%2?'#302d2a06':'#08070708',hash(i*7)*1280,hash(i+31)*720,95+hash(i+12)*330,1+hash(i+37)*150);
    stageLight(c,'#121019',.69*(1-.5*R(f,637,657)),true);
  }
  if(f<589){
    const x=track(f,[[579,536],[580,545],[582,555],[588,557]])[0];
    arrow(x,362,143,63,'#a0bd54',15.5);
    const palette=['#4b5913','#607474','#676d9e','#7773cf','#9484cf','#bb97d4','#d5b0da','#d8b1dd','#d9b2dd','#d9b2dd'];
    fill(palette[f-579]??'#d9b2dd',743,258,15,203);
  }else if(f<610){
    const [,s,x]=steps.findLast(([at])=>f>=at), size=f<599?148:93;
    const stem=f<599?78:48, gap=f<599?36:22;
    arrow(x-stem-gap,361,stem,stem*.46,f<599?'#8d9f52':'#788a40',f<599?7.3:4.3);
    text(s,x,361,size,cream,{space:-1.8});
    font(size);const end=x+c.measureText(s).width-1.8*s.length+5;
    fill('#f1eeee',end,361-size*.54,f<599?8:5,size*1.08);
  }else if(f<625){
    const main=R(f,615,618), size=mix(94,78,main), x=mix(399,322,main);
    const words=['Export','LUT','.cube'];font(size,500);
    const widths=words.map(w=>c.measureText(w).width),x2=x+widths[0]+23,x3=x2+widths[1]+22;
    const box=R(f,609,612),slide=R(f,616,619), enter=R(f,614,617);
    alpha(main,()=>chrome(245,308,790,105));
    arrow(x-67,361,46,21,'#8f9f52',5.5);
    const sX=(f<616?x2:x3)-4,sW=(f<616?widths[1]:widths[2])+9;
    const selection=f<616?box*(1-R(f,614,616)):slide;
    alpha(selection,()=>{
      round(sX-13,360-size*.57,sW+26,size*1.14,1,null,'#acb1bb51',1.25);
      clip(sX,360-size*.41,sW,size*.82,1,()=>fill(grad(sX,328,sX,399,[0,'#4d6c94'],[1,'#37577c']),sX,360-size*.41,sW*selection,size*.82));
    });
    text(words[0],x,361,size,cream,{weight:500});text(words[1],x2,361,size,'#f3a346',{weight:500});
    alpha(enter,()=>clip(x3,310,widths[2]*enter+3,101,0,()=>text(words[2],x3+7*(1-enter),361,size,cream,{weight:500})));
  }else if(f<639){
    const [x,y,w,h]=track(f,[[625,207,248,866,226],[632,205,244,869,232],[638,202,241,875,238]]);
    chrome(x,y,w,h);
    arrow(386,361,38,17,f===625?'#d8b9da':'#ece9e9',5.9);
    const z=R(f,632,639), k=R(f,625,628), p=R(f,631,638);
    text('Export',447-12*z,362-12*z,77-13*z,grad(447,360,625,360,[0,'#d7e1b3'],[1,'#98b443']),{weight:500});
    const word=f<631?'.cube':f<634?'toC':f<636?'toCu':f<638?'toCub':'toCube';
    text(word,746-22*z,362-12*z,77-13*z,cream,{weight:500});
    if(f>=631)alpha((1-z)*.66,()=>fill('#f3eceb',751-22*z+word.length*(39-7*z),323-9*z,3.1,68-17*z));
  }else{
    const [x,y,w,h,bx,by,size,leading]=track(f,[[639,146,138,988,447,248,277,19,32],
      [649,141,134,998,454,245,257,19,32],[657,134,133,1012,456,236,242,19,32],
      [660,111,79,1057,554,223,179,20,33],[672,110,77,1060,556,221,179,20,33],
      [680,107,76,1066,560,216,179,20,33]]);
    const fall=R(f,674.4,680.3);
    alpha(1-fall,()=>{
      chrome(x,y,w,h,true,dark);
      clip(x+20,y+56,w-40,h-111,0,()=>{
        font(size,400,true);
        const col=c.measureText('M').width;
        for(const [i,s] of source.entries()){
          const at=revealAt[i];
          if(f<at)continue;
          const yy=by+i*leading+7*(1-R(f,at,at+3));
          const pick=i===1?['fullToneCurve',642,648]:i===5?['buildPaletteField',654,659]:i===9?['clamp',664,670]:null;
          text(String(918+i),bx-66,yy,size,dark?'#192534':'#949092',{mono:true,weight:400});
          round(bx-15,yy-size*.6,1,size*1.2,0,'#4b454d');
          let xx=bx;
          if(pick){
            const [word,a,b]=pick, start=s.indexOf(word), gain=R(f,a,a+2)*(1-R(f,b-1,b));
            if(start>=0)alpha(gain,()=>fill('#3c5579',xx+start*col-2,yy-size*.60,(word.length*col+4)*R(f,a,a+2),size*1.19));
          }
          const tokens=s.trimStart().startsWith('//')?[s]:s.match(/\w+|\W+/g)??[];
          let remaining=i===0?Infinity:Math.max(0,(f-at+1)*19);
          for(const s of tokens){
            if(remaining<=0)break;
            const chunk=s.slice(0,remaining);remaining-=chunk.length;
            text(chunk,xx,yy,size,dark?'#23374d':syntax(s.trimStart()),{mono:true,weight:detail?530:400});
            xx+=chunk.length*col;
          }
        }
      });
    });
  }
}
