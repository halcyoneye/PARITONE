import {c,text,round,circle,line,grad,clip,alpha,R,mix,ramp,hash} from './draw.mjs';
import {studioInk} from './fusion-materials.mjs';

const motion24=new URLSearchParams(location.search).has('motion24');

// Hand-laid fragments at the beats where the punctuation turns into code.
const sparse=[
  [257,131,'fitToneCurve(',0,0,'ring'],[284,215,'const field',0,0],[342,268,'toneStats',1,3],
  [934,80,'sourceSamples',0,0],[912,141,'>',0,0,'dotR'],[769,215,'1.0',2,0],
  [1002,217,'clamp(',0,0,'pair'],[194,365,'(L) => clamp(',0,0,'pinkR'],[820,422,'{ const',0,0,'pink'],
  [913,463,'NATURAL_HUE_CAP',1,0,'dot'],[900,626,'referenceStats',0,0,'dot'],[303,563,'0, 100',0,0],
  [216,500,'>',0,0],[444,518,'=',0,0],[536,537,'',0,0,'ring'],[821,518,'/',0,0],
  [1091,366,'<',0,0],[273,627,'-',0,1],[213,210,'-',2,0],[308,240,':',0,0],
  [272,81,'>',0,0],[638,100,'/',1,0],[986,365,'-',0,0],[1077,500,'>',0,0],[921,565,':',2,0],
  [200,466,'referenceRegion',1,1,'pink'],[352,593,'toneStrength',2,2],
];
const dense=[
  [128,77,'const toneCurve',2,0,'orange'],[130,52,'>',0,0],[-5,179,'const referenceStats',0,0],
  [374,178,'clamp',0,0],[335,204,'sourceSamples,',2,0,'pair'],[216,229,'fitToneCurve(',2,0,'dot'],
  [154,307,'/',0,0,'box'],[29,344,'analyzeLightness',2,0,'orangeR'],[165,373,'sourceStats,',2,0],
  [33,397,'<',0,0],[22,450,'referenceSamples,',0,0,'dotR'],[27,482,'options.referenceRegion',2,0],
  [59,515,'toneStats',0,0,'box'],[411,540,'=',0,0],[139,620,'settings.toneStrength',0,0],
  [264,651,'0, 100',2,0,'pairL'],[238,680,'const fullToneCurve',0,0,'box'],
  [984,132,'const field',0,0],[966,108,'>',0,0],[819,189,'buildPaletteField(',2,0],
  [1045,178,'referenceSamples',2,1],[1006,229,'-',0,0,'dotR'],
  [824,455,'toneStats',0,0],[925,455,'?? true',2,0,'box'],[829,494,'/',0,0],
  [827,532,'(L) => clamp(',2,0],[1186,534,'>',0,0,'box'],
  [941,562,'fullToneCurve(L)',0,0,'orange'],[824,604,':',2,0],[1180,627,'',0,0,'ring'],
];
function fragment(row,i,age,gain,contract,late){
  const inks=[studioInk('#292621','#d9d5e5'),'#d790bf',studioInk('#d88134','#ffc183')];
  const [x,y,label,tone,delay,mark]=row;
  if(age<delay)return;
  const t=age-delay;
  const dx=(hash(i*43+9)-.5)*24,dy=(hash(i*73+8)-.5)*17;
  const settle=t>=4?0:Math.exp(-t*.88)*Math.cos(t*1.65);
  const size=(late?21:22)*(1-.38*contract);
  const X=mix(x,640,contract*.44), nearTitle=!contract&&x<942&&x+label.length*size*.61+35>337&&Math.abs(y-360)<47;
  const Y=(nearTitle?(y<=360?(motion24?298:310):(motion24?420:414)):mix(y,360,contract*.36))-(motion24&&!contract&&y>525?24:0);
  alpha(gain*(tone===1?.67:tone===2?.85:.96),()=>{
    c.translate(X+dx*settle,Y+dy*settle);c.scale(1+.06*settle,1-.04*settle);
    const morph=R(t,0,2), ink=inks[tone];
    if(motion24&&!contract){
      const shown=label.slice(0,Math.ceil(label.length*R(t,-.4,3.3)));
      if(y>525){c.shadowColor='#110b1a';c.shadowBlur=5;}
      if(t<2.7&&shown){alpha(.36*(1-morph),()=>{c.filter='blur(1.25px)';text(shown,-8,2,size,ink,{mono:true});});}
      text(shown,0,0,size,y>525?'#faf3fc':ink,{mono:true});
      c.shadowBlur=0;
    }else if(t<2&&tone){
      c.filter=`blur(${mix(.95,0,morph)}px)`;
      text(label,2,0,size,grad(0,0,Math.max(28,label.length*size*.6),0,[0,ink],[.56,ink],[1,tone===1?'#eaadc8':'#f1b585']),{mono:true});
      c.filter='none';
    }else text(label,0,0,size,ink,{mono:true});
    const end=label.length*size*.55;
    switch(mark){
      case 'dot':circle(-9,0,8.5,inks[0]);break;
      case 'ring':circle(-17,0,8.6,null,inks[0],1.25);break;
      case 'dotR':circle(end+15,0,8.7,inks[0]);break;
      case 'pink':circle(-13,0,8.9,'#de83b9');break;
      case 'pinkR':circle(end+9,0,8.9,'#de83b9');break;
      case 'orange':circle(-31,0,7.5,'#ec9129');circle(-13,0,6.6,null,inks[0],1.25);break;
      case 'orangeR':circle(end+13,0,7.3,'#ed972a');circle(end+31,0,6.2,null,inks[0],1.25);break;
      case 'pair':circle(end+6,0,8.4,inks[0]);circle(end+26,0,8.1,i%2?null:inks[0],inks[0],1.2);break;
      case 'pairL':circle(-31,0,7.2,inks[0]);circle(-11,0,6.8,null,inks[0],1.2);break;
      case 'box':if(motion24&&label==='toneStats')round(end+18,-9,15,18,1.5,null,'#de8c45',1.4);else round(-5,-10,Math.max(18,end+9),20,1.5,null,tone?'#de8c45':'#49413a',1.4);break;
    }
  });
}

export function openingFragments(f,tail=false){
  const densePhase=tail?f<1151:f>=49;
  const set=densePhase?dense:sparse;
  const age=tail?f-(densePhase?1148:1151):f-(densePhase?49:44);
  const contract=tail?(.49+.08*R(f,1148,1153)):0;
  for(const [i,row] of set.entries()){
    if(motion24&&!tail&&f>=52){
      const gain=1-R(f,52,56.8);
      if(gain>0)fragment(row,i,age,gain,0,true);
      continue;
    }
    if(!tail&&f>=52){
      const [x,y]=row;
      if(y<433||x<767||f>57)continue;
      const q=R(f,52,57);
      alpha(1-q,()=>{c.translate(20*q,-5*q);fragment(row,i,age,1,0,true);});
    }else{
      fragment(row,i,age,1,contract,densePhase);
    }
  }
  if(!tail&&f>=48&&f<52){
    alpha(R(f,47,50),()=>line([[195,511],[348,514]],'#d9bad654',2));
  }
}
