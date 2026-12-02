import {native,proof,pair} from './plates.mjs';
import {c,fill,round,clip,circle,text,line,grad,alpha,mix,R,ramp} from './draw.mjs';

export function track(f,keys){
  for(let i=1;i<keys.length;i++)if(f<=keys[i][0]){
    const a=keys[i-1],b=keys[i],p=ramp(f,a[0],b[0]);
    return a.slice(1).map((v,j)=>mix(v,b[j+1],p));
  }
  return keys.at(-1).slice(1);
}

// Screen-space spline control points for separately drawn elevation bands.
const hills=[
  [728,144,'M 575 -55 C 659 -100 842 -65 897 19 C 897 61 948 76 967 117 C 990 177 929 231 864 268 C 801 305 778 350 723 384 C 672 416 623 402 587 369 C 552 333 506 359 481 340 C 441 306 511 281 519 255 C 538 215 481 207 433 229 L 425 174 C 503 184 571 166 586 136 C 613 87 555 83 543 41 Z'],
  [531,675,'M 245 625 C 376 585 473 545 545 476 C 597 426 686 439 752 400 C 827 354 889 311 963 301 C 1037 288 1143 291 1333 267 C 1392 272 1428 401 1309 395 C 1207 396 1137 388 1034 381 C 974 379 913 390 878 447 C 829 519 883 567 813 623 C 749 675 740 704 694 766 C 624 874 391 891 277 835 C 191 796 198 668 245 625 Z'],
  [1086,80,'M 895 8 C 902 50 950 62 983 82 C 1025 107 1010 147 992 177 C 953 229 943 260 980 266 C 1012 270 1063 248 1106 236 L 1141 -23 Z'],
  [1096,596,'M 1168 459 C 1113 425 1021 417 975 439 C 925 465 917 516 951 545 C 987 573 936 619 901 657 L 842 715 L 1188 740 Z'],
].map(([x,y,d])=>[x,y,new Path2D(d)]);
const palette=['#ecdfc2','#e8d9b9','#e4d1aa','#dfcc9f','#d9cc9b','#d6c898','#d2c394','#cebf90','#cbbb88','#c9b887'];
const route=new Path2D('M 440 454 C 465 445 473 444 483 444 C 505 445 529 452 557 455 L 585 449 C 600 444 606 438 610 424 C 619 397 626 376 640 359 L 688 317 Q 695 312 734 298 L 801 293 C 811 289 819 301 814 312 L 799 338 C 795 344 807 352 818 351 L 861 338 Q 871 335 881 339 L 944 357 Q 953 361 963 357 L 1122 314');
const introRoute=new Path2D('M 389 349 C 401 350 403 372 411 405 C 413 427 464 469 504 457 L 552 443 C 594 430 613 446 658 451 C 679 451 691 442 705 438 C 717 433 718 402 734 387 C 763 350 801 309 855 297 C 874 291 903 289 912 294 C 923 298 896 328 899 341 C 900 352 929 354 941 343');
const recapRoute=new Path2D('M 169 282 L 197 295 L 429 465 L 490 478 L 589 448 L 665 457 L 700 448 L 714 438 L 736 380 L 750 363 L 791 325 L 834 307 L 903 302 Q 910 302 913 314 L 893 346 Q 890 353 907 357 L 963 342 L 1040 361 L 1119 340');
const mainDot=[[289,704,439],[291,676,435],[296,646,422],[299,637,412],[303,632,400],[306,631,390],[309,631,380],[312,634,371],[316,640,360]];
const recapDot=[[1113,740,370],[1118,750,362],[1123,759,353]];

export function measuredFloor(){
  fill(grad(0,0,0,720,[0,'#e8e3df'],[.27,'#e7e2dd'],[.50,'#ebe2dc'],[.64,'#f1e2d6'],[.75,'#f6e1cf'],[.83,'#ebddc9'],[.92,'#cdd2ca'],[1,'#b4c8cb']));
}

function sidebar(f,x,density,recap){
  round(x,58,273,603,6,'#030303');
  if(recap)round(x+44,64,225,591,4,'#141414');
  for(let i=0;i<4;i++)circle(x+21+6*Math.cos(Math.PI/4+i*Math.PI/2),80+6*Math.sin(Math.PI/4+i*Math.PI/2),5.4,'#bcbabd');
  circle(x+21,80,4.5,'#060606');
  text('Build your Route',x+53,82,21,'#dbd8d6');
  text('Customize your adventure',x+53,102,10.3,'#aaa5a0');
  const gate=(at,y,h,paint)=>{
    const t=recap?1:R(f,at-1,at+1.4);
    if(t<=0)return;
    clip(x+4,y,266,h*t,0,()=>{c.translate(0,5*(1-t));alpha(.56+.44*t,paint);});
  };
  {
    const icons=['⌂','♧','□','◫','◧','▥','◀'];
    for(let i=0;i<icons.length;i++){
      const y=[120,152,184,226,269,302,333][i];
      gate([290,291,292,293,295,296,297][i],y-12,24,()=>{
        circle(x+21,y,10.5,i===1?'#ff9e32':'#272727');text(icons[i],x+21,y,11,i===1?'#19120c':'#777',{align:'center'});
      });
    }
    for(const [i,y] of [117,291,341].entries())gate([291,293,295][i],y-2,6,()=>line([[x+44,y],[x+269,y]],'#222',1));
    gate(292,127,18,()=>text('Location',x+53,134,10,'#b8b5ae',{mono:true}));
    for(const [i,s] of ['Golden Gate Bridge Vista Point','Fort Baker Overlook','Sausalito Waterfront','Marin Headlands Viewpoint'].entries()){
      const y=147+i*27.5;
      gate([292,293,294,295][i],y-3,29,()=>{
        if(i>0)line([[x+60,y-4],[x+60,y+12]],'#303030',1.5);
        circle(x+60,y+12,i===3?6:3.5,i===3?'#2ba9ee':'#4a4948');
        round(x+70,y,192,24,2,'#202020');text(s,x+77,y+12,8.75,'#bab7b3');
      });
    }
    gate(296,261,16,()=>{circle(x+60,268,6,'#373737');text('+',x+60,268,9,'#dcd9d6',{align:'center'});text('Add destination',x+76,268,9,'#777');});
    gate(291.4,300,34,()=>{
      text('Distance',x+53,308,10,'#aaa49a',{mono:true});
      const length=recap?149:track(f,[[292,37],[293,77],[295,97],[299,111],[301,116],[305,109]])[0];
      round(x+53,321,209,9,5,'#313131');round(x+53,321,length,9,5,'#ff9425');circle(x+52+length,325.5,3.4,'#fff0ca');
    });
    gate(295,349,116,()=>{
    text('Route Options',x+53,357,10,'#bcb7b1',{mono:true});text('Clear',x+261,357,8,'#8b867e',{mono:true,align:'right'});
    for(let j=0;j<2;j++){
      const xx=x+53+j*110;
      text(j?'Add':'Avoid',xx,376,9,'#85837e',{mono:true});
      for(let i=0;i<3;i++){const y=394+22.7*i;round(xx+2,y-3.5,7.5,7.5,2,null,'#464341');text((j?['Scenic Route','Challenge','Lanes']:['Hills','Traffic','Climbs'])[i],xx+15,y,8.7,'#7f7b74');}
    }
    });
    gate(297,466,89,()=>{
    text('Elevation',x+53,473,10,'#b3aca5',{mono:true});
    for(const [i,s] of ['Gradual climb','Steep descent','Rolling hills','Easy return'].entries()){
      const xx=x+53+i%2*106,y=486+Math.floor(i/2)*27.5;
      round(xx,y,102,24,2,'#212121');text(s,xx+8,y+12,8.8,'#aaa7a3');
    }
    });
    gate(299,600,54,()=>{
    text('⚙',x+21,615,16,'#777',{align:'center'});text('◩',x+21,641,14,'#777',{align:'center'});
    round(x+53,616,177,33,9,'#484848');text('Build Route',x+64,633,9,'#f2f2f2');
    circle(x+245,633,17,'#24a9ef');text('→',x+245,633,17,'#0a2736',{align:'center'});
    });
  }
}

function movingRoute(f,x,y){
  const [dx,dy,end,morph]=track(f,[[289,0,0,951,0],[291,-31,-1,972,.10],[293,-57,-1,1081,.59],
    [296,-90,-2,1113,.89],[299,-99,-3,1120,1],[316,-99,-3,1120,1]]);
  const p=new Path2D();p.moveTo(387+dx,357+dy);
  p.quadraticCurveTo(405+dx,364+dy,405+dx,377+dy);
  p.bezierCurveTo(407+dx,399+dy,405+dx,429+dy,430+dx,452+dy);
  p.quadraticCurveTo(484+dx,471+dy,495+dx,467+dy);
  p.quadraticCurveTo(574+dx,444+dy,591+dx,440+dy);
  p.bezierCurveTo(624+dx,439+dy,664+dx,456+dy,679+dx,448+dy);
  const [ax,ay,bx,by]=[740+dx,361+dy,793+dx,317+dy];
  if(x<725+dx){
    p.quadraticCurveTo(mix(679+dx,x,.66),y+4,x,y);
    p.bezierCurveTo(Math.max(x+3,717+dx),y-12,731+dx,378+dy,ax,ay);
    p.quadraticCurveTo(767+dx,333+dy,bx,by);
  }else{
    p.quadraticCurveTo(705+dx,445+dy,714+dx,428+dy);
    p.quadraticCurveTo(730+dx,380+dy,x,y);
    p.quadraticCurveTo(767+dx,334+dy,bx,by);
  }
  p.quadraticCurveTo(808+dx,308+dy,838+dx,300+dy);p.lineTo(902+dx,296+dy);
  p.quadraticCurveTo(916+dx,295+dy,913+dx,310+dy);
  p.lineTo(897+dx,338+dy);p.quadraticCurveTo(890+dx,348+dy,914+dx,352+dy);
  p.quadraticCurveTo(934+dx,347+dy,mix(951,869,morph),mix(342,337,morph));
  if(morph>0){
    p.quadraticCurveTo(mix(951,899,morph),mix(342,343,morph),mix(951,947,morph),mix(342,358,morph));
    p.quadraticCurveTo(mix(951,954,morph),mix(342,360,morph),end,mix(342,315,morph));
  }
  return p;
}

export function drawMeasuredMap(f,recap=false){
  measuredFloor();
  const [x]=recap?track(f,[[1113,176],[1123,173]]):track(f,[[289,122],[291,154],[296,180],[299,186],[303,188],[309,188],[316,188]]);
  const [dotX,dotY]=track(f,recap?recapDot:mainDot);
  const terrain=recap?1:R(f,289,299);
  clip(x-5,recap?49:54,recap?930:914+(188-x),recap?624:613,5,()=>{
    fill('#efe5ce');
    alpha(1-terrain,()=>{
      c.fillStyle='#e9dab9';c.fill(new Path2D('M 390 430 C 497 441 473 535 681 469 C 752 441 834 370 946 363 C 1017 361 1016 307 1099 308 L 1105 492 C 1008 489 974 539 984 585 C 1007 620 921 641 879 681 L 388 720 Z'));
    });
    alpha(recap?1:.43+.57*terrain,()=>{
      c.save();
      if(recap)c.transform(1.01,0,-.01,1.02,-19,2);
      else c.translate((x-188)*.45,0);
      for(const [j,[cx,cy,shape]] of hills.entries()){
        for(let i=0;i<palette.length;i++){
          const grow=recap?1:R(f,289+i*1.32+j*.24,291+i*1.6+j*.46);
          if(grow<=0)continue;
          const s=1-i*.071;
          c.save();c.translate(cx,cy);c.scale(s,s);c.translate(-cx,-cy);
          c.globalAlpha*=grow;c.fillStyle=palette[i];c.fill(shape);c.strokeStyle=i<3?'#c7b887':'#b8ac78';c.lineWidth=.8/s;c.stroke(shape);
          if(i===1){c.strokeStyle='#988751';c.setLineDash([5,3]);c.stroke(shape);}
          c.restore();
        }
      }
      c.restore();
    });
    function strokePath(path,a){
      alpha(a,()=>{
        c.lineCap='round';c.lineJoin='round';c.strokeStyle='#74441a';c.lineWidth=6;c.stroke(path);
        c.strokeStyle='#ffb662';c.lineWidth=3.8;c.stroke(path);
        c.strokeStyle='#6f411a';c.lineWidth=1.15;c.stroke(path);
      });
    }
    strokePath(recap?recapRoute:movingRoute(f,dotX,dotY),1);
    alpha(R(f,289,298)*.87,()=>proof(x+268,recap?49:54,recap?662:646+(188-x),recap?624:613,recap?.50:.78,false));
    strokePath(recap?recapRoute:movingRoute(f,dotX,dotY),.85);
  });
  c.save();if(recap){c.translate(0,-5.4);c.scale(1,1.016);}
  round(x,58,273,603,6,'#242224');
  if(recap)round(x+44,64,225,591,4,'#e9e5ec');
  const capture=()=>native('pair-clean',x+4,62,265,595,{region:'controls',base:'#f5f3f6'});
  const reveal=(at,y,h)=>{
    const t=recap?1:R(f,at-1,at+1.4);
    if(t>0)clip(x+4,y,265,h*t,0,()=>{c.translate(0,5*(1-t));alpha(.56+.44*t,capture);});
  };
  clip(x+4,62,265,56,3,capture);
  for(const [at,y,h] of [[290,118,33],[291,151,27],[292,178,42],[293,220,51],[295,271,82],[296,353,106],[297,459,198]])reveal(at,y,h);
  c.restore();
  circle(dotX,dotY,recap?6.1:5.5,'#2aa5eb','#f8f4e8',recap?2.8:2.4);
}
