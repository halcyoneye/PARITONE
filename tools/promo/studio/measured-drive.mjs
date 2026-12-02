import {proof} from './plates.mjs';
import {c,fill,grad,circle,line,alpha,cursor,hash,R,mix} from './draw.mjs';
import {track} from './measured-map.mjs';

const path=s=>new Path2D(s);
const stays={
  far:path('M 544 369 C 615 222 840 65 1050 -43 L 1110 -40 C 938 76 726 209 599 384 Z'),
  main:path('M 562 364 C 575 331 595 304 619 284 C 743 184 919 71 1071 -20 L 1192 -21 C 1074 77 914 142 807 229 C 761 259 720 285 686 328 C 667 349 664 356 686 355 L 1243 301 Q 1266 292 1284 284 L 1322 372 Q 1307 406 1254 409 L 621 403 C 574 403 558 392 562 364 Z'),
  spec:path('M 572 350 Q 594 313 640 280 C 814 149 995 43 1086 -16 L 1145 -16 C 994 75 830 178 657 291 Q 605 317 572 350 Z'),
  lowerStay:path('M 561 361 Q 591 327 617 310 Q 692 279 746 247 Q 829 208 878 167 Q 829 221 750 262 Q 672 301 609 348 Z'),
  edge:path('M 677 351 C 836 339 1114 321 1234 307 Q 1264 301 1297 284 L 1300 298 Q 1279 311 1240 316 L 686 359 Z'),
  post:path('M 1151 320 C 1163 260 1186 187 1202 109 L 1212 28 L 1229 -16 L 1293 -13 C 1282 71 1262 184 1238 311 Z'),
  derailleur:path('M 553 385 C 589 370 630 383 640 428 L 732 448 Q 770 482 772 524 L 747 562 L 713 579 L 650 552 L 603 535 L 584 493 L 544 470 Q 530 438 553 385 Z'),
  lower:path('M 622 526 Q 645 507 736 549 C 749 558 722 602 703 620 L 656 743 L 596 752 Q 612 679 631 623 C 637 598 618 573 622 526 Z'),
  lowerHole:path('M 680 570 Q 701 571 710 579 Q 697 608 674 637 Q 674 609 680 570 Z'),
};
function paint(shape,color){c.fillStyle=color;c.fill(shape);}
function ellipse(x,y,rx,ry,rot,style,sw){c.beginPath();c.ellipse(x,y,rx,ry,rot,0,Math.PI*2);if(sw){c.strokeStyle=style;c.lineWidth=sw;c.stroke();}else{c.fillStyle=style;c.fill();}}
function cog(cx,cy,rx,ry,count,turn,level){
  const p=new Path2D();
  for(let i=0;i<count*6;i++){
    const a=i*Math.PI/(count*3)+turn,t=[1,1,.96,.93,.93,.96][i%6];
    const x=cx+rx*t*Math.cos(a),y=cy+ry*t*Math.sin(a);
    p[i?'lineTo':'moveTo'](x,y);
  }
  p.closePath();
  for(let i=0;i<12;i++){
    const a=i*Math.PI/6+turn*.87+.1*level;
    p.moveTo(cx+rx*.72*Math.cos(a)+rx*.08,cy+ry*.72*Math.sin(a));
    p.ellipse(cx+rx*.72*Math.cos(a),cy+ry*.72*Math.sin(a),rx*(.061+hash(i+level*13)*.038),ry*.116,a+.56,0,2*Math.PI);p.closePath();
  }
  c.fillStyle=grad(cx-rx,cy-ry,cx+rx,cy+ry,[0,'#1f2120'],[.2,'#050605'],[.53,'#020202'],[.78,'#080908'],[1,'#1a1e1c']);c.fill(p,'evenodd');
}
function chain(x1,y1,x2,y2,theta){
  line([[x1,y1],[x2,y2]],'#070807',8);
  const length=Math.hypot(x2-x1,y2-y1),a=Math.atan2(y2-y1,x2-x1);
  for(let d=(theta*11)%12;d<length;d+=12){
    const x=x1+d*Math.cos(a),y=y1+d*Math.sin(a);
    ellipse(x,y,7.2,4.5,a,'#131613');
    ellipse(x+1,y-1,4.3,2.3,a,'#4b514b',.8);
  }
}

export function drawMeasuredDrivetrain(f){
  const fade=track(f,[[677,0],[679,.022],[680,.077],[682,.27],[685,.71],[689,.94],[694,.98],[702,1]])[0];
  const [z,tx,ty]=track(f,[[677,1.06,-32,-3],[685,1.025,-15,-3],[694,1.012,-8,-1],[702,1,0,0],[716,.97,22,3],[724,.938,43,9],[726,.89,64,26],[727,.81,105,52],[728,.72,138,83],[729,.64,166,112],[730,.53,189,148],[731,.40,249,207],[732,.29,293,267]]);
  fill(grad(0,0,0,720,[0,'#202222'],[.11,'#323434'],[.25,'#4b4e4d'],[.50,'#7d837e'],[.63,'#959b95'],[.77,'#a7afa7'],[.92,'#b6bfb6'],[1,'#bec6bd']));
  c.save();
  c.translate(tx,ty);c.scale(z,z);
  if(f>=728)c.filter=`blur(${(f-727)*.92}px)`;
  const cx=563,cy=359,turn=(f-702)*.0051;
  const wx=mix(514,471,R(f,722,729)), rx=mix(641,630,R(f,722,729)), ry=mix(840,794,R(f,724,732));
  c.save();c.beginPath();c.ellipse(wx,cy,rx,ry,-.08,0,Math.PI*2);c.clip();
  c.translate(cx,cy);c.rotate(turn*.09);c.translate(-cx,-cy);
  proof(-16,-14,1312,748,mix(.80,.24,R(f,685,716)),true,'P2','M3',f);
  c.restore();
  const shine=R(f,685,699)*(1-.55*R(f,706,717));
  alpha(shine*.24,()=>ellipse(wx,cy,rx-48,ry-47,-.08,grad(1050,28,1170,648,[0,'#ffffff00'],[.4,'#eac3f0'],[.68,'#c6e9f8'],[1,'#b0b9b300']),15));
  c.restore();
  alpha(1-fade,()=>fill('#000'));
  if(f>=691){
    const [x,y]=track(f,[[691,611,399],[694,613,411],[702,746,374],[708,788,369],[716,926,365],[724,1004,368],[727,942,397],[732,737,504]]);
    alpha(1-R(f,730,733),()=>cursor(x,y,mix(25,38,R(f,695,702))));
  }
}
