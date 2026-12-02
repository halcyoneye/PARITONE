import {native,plate,pair} from './plates.mjs';
import {c,fill,round,clip,text,circle,line,grad,alpha,R,mix,badge,pose} from './draw.mjs';
import {measuredFloor,track} from './measured-map.mjs';
import {calendarBarSeeds,eventLight,dateEntrance} from './calendar-motion.mjs';
import {waterfrontBox} from './waterfront-motion.mjs';

const paper='#f6f0ea', grid='#ddd5cd', chalk='#eae3da';
const colors={
  orange:['#ff9825','#e58204','#945415','#513114'], yellow:['#ffcf22','#eab606','#c59a30','#674907'],
  green:['#b6df15','#a4ce0b','#9bb821','#304a0c'], lime:['#e9ed96','#d7d980','#bdbe6d','#575825'],
  blue:['#bddcf4','#accbe3','#94aebe','#2c4554'], cyan:['#20aaf8','#148ed4','#278dbf','#093750'],
  cream:['#fbecd3','#f0dab8','#e7d7c0','#695638'],
};
const main=[
  [316,268,87,50,'Emily Rodri…','','Sun 28','lime'],[416,305,174,52,'Sarah Chen','Gate Depot','Mon 22 - Wed 24    # TB-2847','cream'],
  [521,369,283,56,'Marcus Johnson','Fort Baker Overlook','Tue 23 - Thu 25    # UG-3921','orange'],[820,267,87,50,'Lisa Thom…','','Mon 22 - Thu 25','blue'],
  [222,440,184,54,'David Park','Bridge Outlet','Sat 27 - Sun 28    # SC-4782','lime'],[919,438,175,55,'Sarah Chen','Gate Depot','Mon 22 - Wed 24    # TB-2847','cream'],
  [819,499,188,53,'James Wilson','Waterfront','Tue 23 - Wed 24    # RR-5634','lime'],[348,537,239,53,'Amanda Lee','Sunset Park','Thu 25 - Sat 27    # BB-8829','cream'],
  [620,536,87,50,'Emily Rodri…','','Sun 28','blue'],
];
const recap=[
  [372,270,233,45,'Sarah Chen','Gate Depot','Mon 22 - Wed 24    # TB-2847','orange'],[813,270,157,45,'David Park','Bridge Outlet','Sat 27 - Sun 28    # SC-4782','yellow'],
  [457,322,234,47,'Marcus Johnson','Downtown Hub','Tue 23 - Thu 25    # UG-3921','yellow'],[898,322,73,42,'Emily Rodri…','','Sun 28','green'],
  [369,377,76,43,'Lisa Thom…','','Mon 22 - Thu 25','yellow'],[457,375,160,46,'James Wilson','Waterfront','Tue 23 - Wed 24    # RR-5634','green'],
  [638,440,235,47,'Amanda Lee','Sunset Park','Thu 25 - Sat 27    # BB-8829','orange'],
];
const blueClose=[
  [-133,176,413,120,'Matthew Collins','River Bend','Mon 22 - Wed 24    # RB-6601','cream'],[-143,308,190,110,'Emily Rodri…','','Sun 28','lime'],
  [442,307,396,120,'Emily Carter','South Yard','Fri 26 - Sat 27    # LF-9302','cyan'],[322,553,416,120,'Kevin Brooks','Beacon Hill','Tue 23 - Thu 25    # SC-4782','cream'],
  [996,467,431,125,'Megan Parker','East Field','Tue 30 - Wed 31    # US-8453','cream'],[996,604,431,124,'Daniel Scott','Forest','Sun 21 - Mon 22    # FW-3091','lime'],
  [1223,75,195,110,'Nicole Ada…','','Tue 23 - Thu 25','blue'],[1223,198,297,120,'Derek Williams','Depot','Sun 28','cream'],
  [-144,481,198,120,'Kayla Hill','','Sun 28','blue'],[-144,609,198,115,'Grace Wright','','Sun 28','cream'],[654,689,197,111,'Sarah Mitc…','','Sun 28','lime'],
];
const greenClose=[
  [-133,74,412,120,'Lucas Murphy','Cliffside','Mon 22 - Wed 24    # TB-2847','cream'],[-144,207,190,110,'Emily Rodri…','','Sun 28','lime'],
  [426,282,428,170,'James Wilson','Waterfront','Tue 23 - Wed 24    # RR-5634','green'],[1002,74,198,111,'Nicole Ada…','','Mon 22 - Thu 25','blue'],
  [1225,197,330,120,'Theodore Adams','Depot','Thu 25 - Sat 27','cream'],[73,485,198,111,'Emily Rodri…','','Sun 28','lime'],
  [1002,466,441,120,'Brandon Cooper','Bridge Outlet','Mon 22 - Wed 24    # TB-2847','cream'],
  [-81,666,586,120,'Amanda Lee','Sunset Park','Thu 25 - Sat 27    # BB-8829','cream'],[775,666,418,120,'Robert King','Central Dock','Tue 23 - Wed 24','blue'],
];

function event(d,gloss=0,s=1,blur=0,variant=0){
  const [x,y,w,h,name,place,dates,k]=d,[hi,lo,edge,ink]=colors[k];
  const top=.50;
  alpha(1-gloss*.56,()=>{
    round(x,y,w,h,5*s,hi,edge,.9*s);
    round(x+1.9*s,y+h*top,w-3.8*s,h*(1-top)-2.2*s,3.5*s,lo);
    const options={orange:['结果','Result','M3'],yellow:['色调','Tone','M1'],green:['前后对照','Compare','P2'],lime:['原图','Source','P2'],blue:['参考','Reference','P3'],cyan:['仿色','Match','M3'],cream:['色彩','Color',x<350?'P4':'P1']};
    const [zh,en,img]=options[k];
    alpha(.76,()=>plate(img,x+2,y+h*.50,w-4,h*.50-2,{r:3,ay:.44}));
    pair(zh,en,x+10*s,y+Math.min(h*.25,17*s),12*s,ink,{max:w-20*s});
  });
  alpha(gloss,()=>{
    c.filter=`blur(${blur}px)`;
    const stops=variant%3===0?['#f3bc4a','#d7ebf9','#dcc6e9']:variant%3===1?['#e4c0ee','#ec9cd9','#f68c34']:['#dcbee7','#efb4c2','#ffad5c'];
    round(x,y,w,h,6,grad(x,y,x+w,y+.38*h,[0,stops[0]],[.46,stops[1]],[1,stops[2]]));
  });
}

function nav(x,y,w,h,s,opacity=1){
  alpha(opacity,()=>{
    round(x,y,w,h,s*4,'#030303');
    const ox=x+s*6, wx=w-s*20;
    round(ox,y+8*s,wx,34*s,2,'#1e1e1e');text('⌕  Search',ox+10*s,y+25*s,12*s,'#969696');
    text('⇄  Switch Store',ox+14*s,y+70*s,10*s,'#636262');
    for(const [i,n] of ['Downtown Hub','Waterfront Station','Gate Depot','Bridge Outlet','Sunset Park'].entries()){
      const yy=y+(99+i*31.6)*s;
      if(i===1)round(ox+8*s,yy-15*s,wx-5*s,31*s,4,'#202020');
      text('◫',ox+16*s,yy,13*s,'#444');text(n,ox+39*s,yy,14*s,'#b9b7b5',{space:-.23*s});
    }
    text('⇄  Switch Store',ox+14*s,y+270*s,10*s,'#646261');
    for(const [i,n] of ['Bike Rentals','Dirt Bikes','Street Bikes','BMX Bikes','Pages','Performance','Team Management','Customize'].entries()){
      const yy=y+[297,330,361,393,439,488,519,551][i]*s;
      text(i>0&&i<4?' ':'◫',ox+16*s,yy,13*s,'#474747');text(n,ox+39*s,yy,14*s,i>0&&i<4?'#646363':'#bfbdbb',{space:-.28*s});
      if(i>0&&i<4)badge('10',x+w-36*s,yy-8*s,{w:16*s,h:16*s,r:2*s,bg:'#2b2b2b',fg:'#a19f9f',size:9*s});
    }
  });
}

function dayGrid(x,y,dayW,w,h,head,digits,large=false,opacity=1,labels=null){
  const hi=large?chalk:'#e9e3dc';
  alpha(opacity,()=>{
    fill(hi,x,y,dayW,h);
    for(let i=0;i<8;i++)line([[x+i*dayW,y],[x+i*dayW,y+h]],grid,large?1.7:.95);
    line([[x,y+head],[x+w,y+head]],grid,large?1.6:1);
    for(let i=0;i<digits.length;i++){
      const xx=x+dayW*i;
      text(digits[i],xx+dayW*.10,y+head*(large?.30:.52),dayW*(large?.428:.405),'#090706',{space:-1.2});
      text((labels??['Mon','Tue','Wed','Thu','Fri','Sat','Sun'])[i]??'',xx+dayW*.89,y+head*(large?.65:.70),dayW*.081,'#8a8076',{align:'right'});
    }
  });
}

function rentalActions(x,y,w,s){
  for(const [i,t] of ['Quick Actions','Available Bikes'].entries()){
    const yy=y+i*101*s,hh=[86,186][i]*s;
    round(x,yy,w,hh,12*s,null,'#ddd6ce',1.4*s);text(t,x+14*s,yy+20*s,13*s,'#302821');
    for(let j=0;j<(i?3:1);j++){
      const rr=yy+(38+j*49)*s;line([[x,rr],[x+w,rr]],grid,s);
      circle(x+20*s,rr+21*s,8*s,i?['#eac19c','#e7c5a0','#dedd97'][j]:'#e9ded9');
      text(i?['Summit Rider','PeakSeeker Pro','Velocity Racer'][j]:'Manage Rentals',x+33*s,rr+19*s,(i?11:10.5)*s,'#534a43',{weight:i?700:400});
      if(i)text(`Available until ${['03.12.26','02.15.26','04.01.26'][j]}`,x+33*s,rr+34*s,9*s,'#898076');
    }
  }
}

function controls(x,y,w,s){
  text('January 2026',x+10*s,y+16*s,15*s,'#161010',{space:-.4*s});
  text('Jan 22, 2026 - Jan 28, 2026',x+10*s,y+38*s,13*s,'#ad9f91');
  badge('←',x+w-130*s,y+13*s,{w:31*s,h:28*s,r:7*s,bg:'#dbd6ce',fg:'#514841',size:15*s});
  badge('Today',x+w-99*s,y+13*s,{w:58*s,h:28*s,r:14*s,bg:'#0b0908',fg:'#eee8e1',size:11*s});
  badge('→',x+w-41*s,y+13*s,{w:31*s,h:28*s,r:7*s,bg:'#dbd6ce',fg:'#514841',size:15*s});
}

export function drawMeasuredCalendar(f,isRecap=false){
  if(isRecap){
    measuredFloor();
    c.save();c.translate(-.33*(f-1108),0);
    native('pair-clean',174,51,925,620,{r:6});
    for(const [i,d] of recap.entries()){
      const at=[1100,1100,1106,1103,1104,1100,1108][i];
      const float=1-R(f,at-5,at+1), shine=1-R(f,at-1,at+3);
      const [x,y,w,h]=d;
      clip(x-15,y-8,w+30,h+16,4,()=>event([x-8*float,y+5*float,w*(1-.10*float),h,...d.slice(4)],shine*.91,.79,2.4,i===6?2:i));
    }
    c.restore();return;
  }

  fill(paper);
  if(f>=443){
    if(f<451){
      const [z]=track(f,[[443,2.02],[445,2.12],[450,2.14]]);
      pose(640-662.5*z,370-396.5*z,z,()=>{
        dayGrid(307,183,101.1,840,602,77.5,['21','22','23','24','25','26','27','28'],true,1,['Mon','Tue','Wed','Thu','Fri','Sat','Sun']);
        for(const [i,d] of main.entries()){
          const rx=[316,415,521,820,276,920,820,348,619][i];
          event([rx,...d.slice(1)],0,1);
        }
      });
    }else{
      const s=f<458?track(f,[[451,.988],[452,1.023],[455,.994],[457,1.004]])[0]:track(f,[[458,1.015],[459,1.005],[462,1],[465,1.011]])[0];
      const ox=f<458?track(f,[[451,10],[453,2],[457,0]])[0]:track(f,[[458,-6],[461,0],[464,1],[465,0]])[0];
      pose(ox+640*(1-s),365*(1-s),s,()=>{
        const dg=f<458?['13','14','15','16','17','18','19']:['27','28','01','02','03','04','05'];
        dayGrid(-169,-34,230,1600,795,94,dg,true);
        for(const [i,d] of (f<458?blueClose:greenClose).entries())if(f<458||i!==2)event(d,0,2.2);
      });
      if(f>=458){
        const box=waterfrontBox(f);
        event([...box,...greenClose[2].slice(4)],0,2.2);
        alpha(R(f,464,466)*.08,()=>round(...box,11,grad(box[0],box[1],box[0]+box[2],box[1]+box[3],[0,'#98ebd8'],[.52,'#d3f2b8'],[1,'#ffca52'])));
      }
    }
    return;
  }
  const enter=R(f,412,422), solid=R(f,418,431), title=R(f,419,427);
  const [dx,dy]=track(f,[[415,-18,-7],[422,-6,-3],[434,0,0],[442,3,2]]);
  c.save();c.translate(dx,dy);
  alpha(enter,()=>{
    native('pair-clean',-12,-12,205,748,{region:'controls'});
    alpha(1-solid,()=>fill(grad(0,0,210,380,[0,'#dc8d5fbd'],[1,'#806049a0']),-12,-12,205,748));
  });
  alpha(title,()=>{
    const hue=Math.round(mix(223,12,solid)), tint=solid>.99?'#0a0706':`hsl(${hue} 38% ${mix(76,4,solid)}%)`;
    pair('导入参考','Import Reference',214,45,43,tint,{max:850});
    pair('从参考图借色','Use the colors from a reference',216,85,19,'#776b66',{max:850});
  });
  alpha(R(f,412,424),()=>{
    round(212,124,890,722,12,null,grid,1.4);line([[213,178],[1102,178]],grid,1.15);
    alpha(R(f,423,431),()=>native('pair-clean',212,124,890,54,{region:'header',mode:'cover'}));
    if(f>=425)dayGrid(212,178,127.1,889,620,79,['22','23','24','25','26','27','28']);
    alpha(R(f,419,429),()=>native('pair-clean',1122,125,148,426,{region:'reference'}));
  });
  if(f<425){
    alpha(R(f,413,421)*(1-R(f,419,426)),()=>pair('从参考图借色','Use the colors from a reference',215,85,19,'#776b66',{max:850}));
    for(let i=0;i<7;i++){
      const x=212+i*127.1, a=R(f,dateEntrance[i]-.9,dateEntrance[i]+.55),b=R(f,415+i*1.65,419+i*1.51);
      alpha(a,()=>{
        if(i===0)alpha(R(f,416,419),()=>fill(mix(0,1,b)>.9?'#e5c9ea':'#dacff3',x,178,127,79));
        line([[x,176],[x,720]],grid,1.15);
        const warm=(f<416&&i===1)||(i%3===0&&i>0);
        text(String(22+i),x+13,218,51,b>.93?'#090706':warm?'#d18f5e':'#b493cc',{space:-1.2});
      });
    }
  }
  for(const [i,d] of main.entries()){
    const [start,x,y,w,h,p]=calendarBarSeeds[i], seed=R(f,start,start+3.3), land=R(f,414,419+i*.21),g=1-R(f,422+i*.31,431+i*.24);
    const box=[mix(x-(1-seed)*19,d[0],land)-dx*(1-land),mix(y+(1-seed)*7,d[1],land)-dy*(1-land),mix(w*(.55+.45*seed),d[2],land),mix(h,d[3],land)];
    alpha(1-g,()=>event([...box,...d.slice(4)],0,1));
    eventLight(f,...box,p,mix(8.5,2.9,land),seed*g);
  }
  c.restore();
}
