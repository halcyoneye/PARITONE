import {native,plate,proof,pair,brandIcon} from './plates.mjs';
import {c,fill,round,clip,circle,text,line,grad,alpha,R,mix,badge,foil,cursor} from './draw.mjs';
import {measuredFloor,track} from './measured-map.mjs';
import {showroomBike,showroomBikeMask} from './bike.mjs';
import {prism} from './prism.mjs';

const paper='#efeded', orange='#ff9c2b', blue='#26a9ed', mediaBlank='#b5b8b4';
export function flower(x,y,r,ink){
  const p=new Path2D();
  for(let i=0;i<144;i++){
    const a=i/144*Math.PI*2,rc=r*(.89+.105*Math.cos(4*(a-Math.PI/4)));
    p[i?'lineTo':'moveTo'](x+Math.cos(a)*rc,y+Math.sin(a)*rc);
  }
  p.closePath();p.moveTo(x+r*.53,y);p.arc(x,y,r*.53,0,Math.PI*2);p.closePath();
  c.fillStyle=ink;c.fill(p,'evenodd');
}
function trailride(x,y,w=142,h=30,light=false){
  if(!light)round(x,y,w,h,2,'#211f20');
  const yy=y+h*.5, xx=x+(light?8:15);
  flower(xx,yy,light?6.4:5.2,light?'#111':'#f5f2ec');
  text('trailride',xx+(light?10:7),yy,light?17:12,light?'#0d0c0b':'#f5f2ec');
  if(!light&&w>100)for(const d of [-2,2])line([[x+w-22,yy+d],[x+w-12,yy+d]],'#aaa6a3',1);
}
function navButtons(right,y,variation=0){
  badge('Rent Bikes',right-169,y,{w:72,h:26,r:2,bg:variation?'#e6b1d9':orange,fg:'#342013',size:10});
  badge('Search Routes',right-91,y,{w:90,h:26,r:2,bg:variation?'#ccedf1':'#222021',fg:variation?'#4b5557':'#ded9d2',size:10});
}
function action(x,y,w,label,bg='#424242',s=1){
  round(x,y,w-34*s,31*s,4*s,bg);
  text(label,x+9*s,y+15.5*s,10*s,bg===orange?'#3d2617':'#efebe6',{mono:label==='Rent bike'});
  circle(x+w-15.5*s,y+15.5*s,15.5*s,blue);text('→',x+w-15.5*s,y+14.5*s,18*s,'#10374b',{align:'center'});
}
function bannerType(f,launch){
  const [x,y,z]=launch?track(f,[[1124,-147,269,1],[1135,-141,273,1],[1145,-139,274,1]]):track(f,[[188,-146,274,1.04],[193,-159,274,1.03],[196,-170,268,1],[207,-243,271,1],[221,-267,271,1],[233,-275,271,1]]);
  const hi=launch||f>202?'#fffdf8':grad(0,0,874,0,[0,'#f2c5f1'],[.37,'#f9dfed'],[.72,'#f6d3ee'],[1,'#fffbdc']);
  c.save();c.translate(x,y);c.scale(z,z);
  c.shadowColor='#22182ac0';c.shadowBlur=13;c.shadowOffsetY=2;
  pair(launch?'保存你的色彩':'参考仿色',launch?'Save Your Colors':'Reference Color Match',361,0,62,hi,{max:706});
  c.restore();
}
const categories=[
  [4,129,'Gravel Bikes','Great for rough trails',0,-14,399,284,223,'#38383b'],
  [136,121,'BMX Bikes','Great for rough trails',1,-12,397,279,230,'#39393b'],
  [261,240,'Dirt Bikes','Built for speed',2,-4,375,331,255,'#555558'],
  [505,234,'Mountain Bikes','Conquers any terrain',3,12,387,336,264,'#3b3b3e'],
  [743,130,'Road Bikes','Maximum performance',4,8,401,251,213,'#39393c'],
];

// Coordinates use the settled store view at frame 221. All photos are excluded.
export function shopPanel(x,y,w,h,f,launch=false,transition={}){
  const charge=launch?R(f,1143.7,1147):R(transition.tree??0,244.3,247.15);
  const ft=launch?f-1143:(transition.tree??244)-244;
  round(x,y,w,h,8,'#080808');
  clip(x+4,y+4,w-8,h-8,4,()=>{
    c.translate(x+4,y+4);c.scale((w-8)/874,(h-8)/574);
    native(launch?'export-done':'pair-clean',0,0,874,574);
    clip(0,126,874,248,0,()=>bannerType(f,launch));
    if(!launch&&f<203)prism(181+(f-196)*.42,'shop',0,332,874,242,(1-R(f,196,203))*.48);
    if(charge>0){
      // Recolor the drawn UI by luminance, then push a different front through the hero and cards.
      alpha(charge*.94,()=>{
        c.globalCompositeOperation='color';
        fill(grad(0,0,33,574,[0,'#ff9b49'],[.15,'#47e8ee'],[.38,'#6bcaf7'],[.50,'#ffc5e5'],[.54,'#fc8148'],[.64,'#7edbf4'],[1,'#f58fc7']),0,0,874,574);
      });
      alpha(charge*.83,()=>{
        c.globalCompositeOperation='screen';
        fill(grad(0,0,12,574,[0,'#ffab59'],[.13,'#abece8'],[.41,'#7edbfb'],[.51,'#f7847b'],[.58,'#ffac87'],[.74,'#97c9f8'],[1,'#f7aff0']),0,0,874,574);
      });
      const sweep=mix(-130,251,R(ft,1,4));
      alpha(charge*.45,()=>{
        const front=new Path2D(`M -2 0 L 875 0 L 875 ${sweep-22} C 647 ${sweep+26} 508 ${sweep+127} 325 ${sweep+25} C 239 ${sweep-10} 136 ${sweep+28} -2 ${sweep+19} Z`);
        c.filter='blur(9px)';c.fillStyle=grad(0,0,0,400,[0,'#ffc770'],[.28,'#bafcf2'],[.72,'#9ddeef'],[1,'#e59ac8']);c.fill(front);
      });
      alpha(charge*.54,()=>{for(const [xx,ww] of categories)line([[xx,335],[xx+ww,335],[xx+ww,571],[xx,571],[xx,335]],'#ffab735b',2.1);});
    }
  });
  if(charge>0)round(x+1.7,y+1.7,w-3.4,h-3.4,6,null,grad(x,y,x+w,y+h,[0,`rgba(255,151,83,${charge})`],[.54,`rgba(251,221,132,${charge})`],[1,`rgba(248,146,153,${charge})`]),4.4);
}
export function measuredShop(f){
  const launch=f>=1124;
  measuredFloor();
  const [x,y,w,h]=launch?track(f,[[1124,177,51,934,623],[1136,176,50,927,623],[1141,172,50,935,623],[1145,182,53,923,623],[1147,191,62,899,592]]):track(f,[[188,34,-129,1212,950],[193,36,-102,1208,870],[195,49,-47,1182,795],[196,126,33,1028,656],[200,155,54,961,613],[207,178,62,919,595],[221,198,69,883,582],[229,203,71,898,575],[232,232,84,836,549],[233,264,94,790,521]]);
  if(launch||f>=196)shopPanel(x,y,w,h,f,launch);
  if(!launch&&f<196){
    const [left,right,top]=track(f,[[179,0,1280,0],[192,0,1280,0],[193,12,1260,0],[194,58,1217,1],[195,103,1181,7]]);
    native('pair-clean',left,top,right-left,720-top);
    prism(f,'shop',left,top,right-left,720-top,1-R(f,191,196));
    const a=R(f,184,188)*(1-R(f,192,195));
    alpha(a*.62,()=>{
      for(const [i,px,py,label] of [[0,132,54,'const app ='],[1,932,63,'async route'],[2,201,176,'express'],[3,116,466,'await'],[4,1167,470,'render'],[5,76,574,'response'],[6,950,610,'match()'],[7,475,545,'return']]){
        text(label,px,py+8*Math.sin((f-184)*.28+i),13,i%2?'#fffbe8':'#eafffb',{mono:true});
        if(i%3===0)circle(px-13,py-2,3.5,'#b9ebfc');
      }
    });
    clip(left,top,right-left,720-top,0,()=>alpha(R(f,191,193),()=>pair('参考仿色','Reference Color Match',120+track(f,[[191,2],[193,-41],[194,-99],[195,-123]])[0],track(f,[[191,610],[193,597],[194,568],[195,511]])[0],track(f,[[191,94],[193,92],[195,78]])[0],'#fff5fa',{max:1050})));
  }
}

function rightValue(s,right,y,color='#b6b2ae',size=8.5){text(s,right,y,size,color,{mono:true,align:'right'});}
function check(x,y){round(x,y-3.5,6.5,6.5,1.4,null,'#666261',.75);}
function bookingPanel(x,y,w=216,h=489){
  native('strength',x,y,w,h,{region:'controls',r:5});
}

export function detailPanel(x,y,w,h,f){
  clip(x,y,w,h,8,()=>{
    c.translate(x,y);c.scale(w/831,h/496);
    fill('#d9dcd8',0,0,831,496);
    fill(grad(0,0,0,496,[0,'#f3eee6'],[.36,'#f6f1e9'],[.69,'#d7dedb'],[1,'#d0d3ce']),0,0,611,496);
    const [bx,by,bw,bh,roll]=track(f,[[733,112,83,489,328,-.045],[742,122,85,462,333,-.015],[749,136,102,414,299,.008],[756,142,96,371,295,.011],[761,145,95,350,286,.015],[764,144,94,363,283,.009],[771,125,80,402,314,-.025],[781,116,70,461,365,-.038],[785,100,73,514,393,.02],[791,43,100,726,552,.055]]);
    const wash=R(f,745,751)*(1-R(f,770,777));
    const glint=R(f,761,765)*(1-R(f,775,778));
    clip(0,0,611,496,0,()=>{
      c.save();c.translate(bx+bw/2,by+bh*.60);c.rotate(roll);c.translate(-bx-bw/2,-by-bh*.60);
      if(wash>0)c.filter=`brightness(${1+wash*2.18}) contrast(${1-wash*.64}) saturate(${1-wash*.65})`;
      proof(bx,by,bw,bh,.51,false);c.restore();
      if(glint>.015)bikeMaterialSweep(bx,by,bw,bh,roll,f,glint);
    });
    brandIcon(12,8,26);pair('强度可调','Adjust the strength',13,58,19,'#26222b',{max:405});
    bookingPanel(611,1,214,490);
  });
}

export function spareBookingCard(x,y,w,h){bookingPanel(x,y,w,h);}

const bikeFx=new OffscreenCanvas(620,505), bikeFxCtx=bikeFx.getContext('2d');
function bikeMaterialSweep(x,y,w,h,roll,f,gain){
  // Only the silhouette of the redrawn bike receives the moving highlight.
  c.save();c.filter='none';c.translate(x+w/2,y+h*.60);c.rotate(roll);
  c.translate(-w/2,-h*.60);
  const front=track(f,[[762,-.24],[764,.30],[766,.62],[769,.83],[772,.97],[777,1.43]])[0];
  bikeFxCtx.clearRect(0,0,620,505);bikeFxCtx.globalCompositeOperation='source-over';
  bikeFxCtx.fillStyle='#fff';bikeFxCtx.fillRect(0,0,620,505);
  const gx=front*620, g=bikeFxCtx.createLinearGradient(gx-138,0,gx+127,62);
  g.addColorStop(0,'#a1ebf800');g.addColorStop(.25,'#94e5fb80');g.addColorStop(.48,'#b1ecf4ed');g.addColorStop(.58,'#fff9d1');g.addColorStop(.69,'#ffc06fe0');g.addColorStop(1,'#ffb56600');
  bikeFxCtx.globalCompositeOperation='source-in';bikeFxCtx.fillStyle=g;bikeFxCtx.fillRect(0,0,620,505);
  alpha(gain*.93,()=>c.drawImage(bikeFx,0,0,w,h));c.restore();
}

export function measuredEditor(f){
  fill(paper);
  const [xx]=track(f,[[733,423],[737,423],[742,424],[756,420],[767,424],[783,419],[791,423]]);
  detailPanel(xx,27,1254-xx,496,f);
  native('split',27,27,376,666,{region:'controls'});
  const select=1-R(f,734,739)+R(f,761.5,764)*(1-R(f,765,768));
  const bubbleX=track(f,[[733,135],[736,164],[741,194],[761,195],[764,133],[768,192],[774,194]])[0];
  alpha(.76+.24*select,()=>native('pair-clean',bubbleX,120,200,81,{region:'reference',mode:'cover',r:12}));
  const aperture=track(f,[[734,0],[736,55],[737,150],[740,142],[759,142],[763,4],[764,0],[766,103],[768,144],[772,142],[791,142]])[0];
  if(aperture>0)clip(38,284,280,23+aperture,1,()=>{
    const dy=track(f,[[735,-12],[737,1],[740,0],[761,0],[764,-9],[768,0]])[0];c.translate(0,dy);
    native('strength',38,284,280,158,{region:'controls',mode:'cover'});
  });
  if(f>=744&&f<785){const [x,y]=track(f,[[744,687,387],[752,648,318],[756,720,276],[761,746,242],[764,774,223],[770,771,227],[777,810,244],[784,820,242]]);cursor(x,y,16);}
}

export function orderPanel(x,y,w,h,f){
  clip(x,y,w,h,9,()=>{
    c.translate(x,y);c.scale(w/945,h/634);
    native('export-done',0,0,945,634);
    const light=R(f,819,822);
    const appear=(at,finish,x,y,w,h,dx,dy,draw)=>{
      const q=R(f,at,finish);if(q===0)return;
      const spring=Math.sin(q*Math.PI)*Math.exp(-1.6*q);
      clip(x,y,w,h*q,3,()=>{c.translate(dx*(1-q)-4*spring,dy*(1-q)+3*spring);alpha(.5+.5*q,draw);});
    };
    appear(792,797,17,13,150,38,-13,-11,()=>alpha(1-light*.58,()=>brandIcon(21,17,31)));
    appear(793,798,751,14,180,38,14,-11,()=>alpha(1-light*.44,()=>native('export-done',751,14,179,36,{region:'header',mode:'cover'})));
    const color=f>=797&&f<822?'#3c263f':grad(34,92,894,202,[0,'#4b5974'],[.4,'#815686'],[.73,'#a36d43'],[1,'#604645']);
    const write=(ink,symbol)=>{
      const [tx,ty,s]=track(f,[[792,86,142,1.04],[794,71,141,1.035],[796,58,139,1.025],[798,45,137,1],[803,32,137,.998],[819,27,135,1],[822,27,133,1]]);
      pair('输出','Export',tx,ty-2*light,65*s,ink,{max:297});flower(tx+347*s-3*light,ty+10-3*light,39*s,symbol);
      pair('就绪','Ready',tx+397*s-4*light,ty+1-2*light,65*s,ink,{max:495});
    };
    if(f<822)write(color,f>=797?'#dbf2fb':color);
    alpha(light,()=>write(grad(40,84,900,182,[0,'#615a84'],[.36,'#476273'],[.64,'#564862'],[1,'#345768']),'#acedef'));
    appear(793.2,802,730,482,202,145,31,34,()=>{
      const copy=R(f,794,801);
      clip(743,496,177*copy,86,0,()=>native('export',743,496,177,86,{region:'dialog',mode:'contain'}));
      const press=R(f,810,814)*(1-R(f,814,817)), reveal=R(f,797,800);
      if(reveal>0)clip(738,582,186*reveal,39,3,()=>{
        c.translate(3*press,press*1.6);
        pair('照片与 LUT','Image & LUT',831,600,17,'#30222b',{align:'center',max:176});
      });
    });
  });
}
export function measuredOrder(f){
  fill('#e8e3dd');alpha(R(f,793.2,803),measuredFloor);
  const [x,y,w,h]=track(f,[[792,237,50,870,580],[793,224,48,883,591],[796,201,48,903,586],[801,188,40,911,609],[810,179,39,936,626],[817,167,42,945,635],[819,155,38,970,648],[820,145,29,991,666],[821,134,19,1016,687],[822,94,0,1094,730]]);
  orderPanel(x,y,w,h,f);
}
