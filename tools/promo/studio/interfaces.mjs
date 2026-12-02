import {c,W,H,PAPER,BLANK,INK,fill,round,clip,pose,alpha,text,center,badge,circle,line,grad,scope,hash,mix,R,ramp,foil,cursor,media,floor} from './draw.mjs';

const orange='#f0a23a', blue='#39a6e7', muted='#a3a19e', dark='#121212';
export function miniRows(x,y,w,n,step=23,seed=1){
  for(let i=0;i<n;i++){
    if(i%3===0)fill('#191a19',x,y+i*step,w,step-2);
    line([[x+9,y+i*step+step-1],[x+w-8,y+i*step+step-1]],'#ffffff16');
    circle(x+12,y+i*step+step*.47,2.4,i%4===0?orange:'#626660');
    fill(i%3===0?'#72726e':'#494b48',x+23,y+i*step+step*.42,Math.min(w*.69,30+hash(i+seed)*w*.46),1.7);
  }
}
function viewport(cx,cy,w,h,fn,r=5){
  round(cx-w/2,cy-h/2,w,h,r,'#1b1b1a');
  clip(cx-w/2+1,cy-h/2+1,w-2,h-2,r-1,()=>{c.translate(cx-w/2,cy-h/2);c.scale(w/1000,h/660);fn();});
}
export function storefront(cx,cy,w,h,f,graphic){
  viewport(cx,cy,w,h,()=>{
    media(0,0,1000,406,'#73736e');
    fill(grad(0,0,0,406,[0,'#10101022'],[.62,'#10101000'],[1,'#101010ef']),0,0,1000,406);
    badge('TRAILHEAD',13,11,{h:33,w:160,size:12,bg:f<205?'#d69ae4':'#141414'});
    badge('RENT A BIKE',803,11,{h:31,w:83,fg:'#30200d',bg:f<205?'#ded4f1':'#f4a341',size:10});
    badge('MY RIDES',916,12,{h:25,w:72,size:10});
    text('Your next adventure ✿ awaits.',-230+102*R(f,204,225),345,116,'#fcfbf5',{space:-6,weight:400});
    fill('#151515',0,398,1000,262);
    fill('#579fcc',13,386,7,7);text('Best Sellers',26,390,12,'#e6e3df',{mono:true});
    const labels=['Gravel Bikes','BMX Bikes','Dirt Bikes','Mountain','Road Bikes'];
    const edges=[8,163,321,487,853,993];
    for(let i=0;i<5;i++){
      const x=edges[i], w=edges[i+1]-x-5;
      clip(x,405,w,256,7,()=>{
        fill(grad(x,405,x+140,655,[0,i===3?'#535353':'#3c3c3c'],[.56,'#303030'],[1,'#1b1b1b']),x,405,w,257);
        c.save();c.translate(x+w*.53,657);c.rotate(-.15);c.filter='grayscale(1) brightness(1.3)';
        alpha(.94,()=>graphic?.(-w*.44,0,w*(i===3?2.75:4.1)));c.restore();
        text(labels[i],x+8,423,21,'#f4f3ef',{weight:500});
        if(i===3)text('Bikes',x+8,444,19,'#f4f3ef');
        text(['Great for rough terrain','Great for rough terrain','Built for speed','Conquers any terrain','Maximum performance'][i],x+8,i===3?465:445,9,'#adadad');
      });
    }
    badge('Ask anything...',463,634,{w:112,h:17,bg:'#3e4144',size:9});scope(575,642,7);
  });
}

const route=[[-35,400],[35,396],[95,379],[153,404],[190,379],[213,343],[247,312],[293,299],[365,291],[441,250],[515,233],[557,242],[518,294],[538,313],[592,289],[660,310],[738,288]];
function routePath(points,stroke,w){
  c.beginPath();c.moveTo(...points[0]);
  for(let i=1;i<points.length-1;i++)c.quadraticCurveTo(...points[i],(points[i][0]+points[i+1][0])/2,(points[i][1]+points[i+1][1])/2);
  c.lineTo(...points.at(-1));c.lineWidth=w;c.strokeStyle=stroke;c.lineCap='round';c.stroke();
}
export function mapUI(x,y,w,h,f,recap=false){
  viewport(x,y,w,h,()=>{
    const p=R(f,289,303);
    clip(290,0,710,660,0,()=>{
      c.translate(280,0);
      fill(grad(0,0,660,660,[0,'#f4e7c9'],[.49,'#e7dab3'],[1,'#e8e4bd']),0,0,730,660);
      for(let i=0;i<9;i++){
        const j=i*10;
        c.beginPath();c.moveTo(367+j,0);c.bezierCurveTo(468+j,145,584+j,119,561+j,203);c.bezierCurveTo(509+j,333,446+j,328,559+j,460);c.bezierCurveTo(650+j,546,614+j,587,536+j,660);c.strokeStyle=i===3?'#fbf0d9':'#fbf2db47';c.lineWidth=i===3?17:3;c.stroke();
      }
      circle(488,54,222,grad(220,190,558,0,[0,'#d9d8a000'],[1,'#c6cb8a80']));
      circle(274,530,289,grad(168,371,420,666,[0,'#c3c68400'],[1,'#c7cb8b94']));
      for(const [cx,cy,rx,ry] of [[222,77,201,201],[71,589,258,222],[613,459,220,131]]){
        for(let j=1;j<14;j++){
          const s=.17+j*.073; c.beginPath();
          for(let k=0;k<=128;k++){
            const a=k*Math.PI/64, p=s*(1+.13*Math.sin(3*a+.4)+.071*Math.cos(5*a-1.2));
            c[k?'lineTo':'moveTo'](cx+rx*p*Math.cos(a),cy+ry*p*Math.sin(a));
          }
          c.closePath();c.strokeStyle=j%3===0?'#f8ecc875':'#f2e8cb60';c.lineWidth=j%3===0?1.7:1.05;c.stroke();
        }
      }
      for(let i=0;i<27;i++){
        const px=hash(i+16)*735,py=hash(i+65)*660;
        text(i%4===0?'NORTH RIDGE':i%5===0?'HIGHLAND LOOP':'·',px,py,i%4===0?9:7,'#8c806043',{mono:true});
      }
      routePath(route,'#f9eac98b',14);routePath(route,'#8d6136',5.6);
      if(f>=309){const q=R(f,309,316);alpha(.68,()=>scope(mix(160,213,q),mix(395,344,q),mix(3,5,q)));}
      badge('−    +',652,611,{w:48,h:30,size:13,bg:'#fbf4de',fg:INK});
    });
    fill('#090909',0,0,289,660);text('Build your Route',35,26,21,'#f0eee6',{weight:500});
    for(let i=0;i<9;i++){circle(19,27+i*27,5,i===1?orange:'#4d504e');}
    alpha(p,()=>{
      text('ROUTE PLANNER',38,56,11,'#afaaa2',{space:1});
      text('Start location',38,90,12,'#a9a7a2');round(35,111,234,34,6,'#1b1a1a');text('Ocean Beach Trail',48,129,14,'#f4f0e6');
      text('Destination',38,168,12,'#a9a7a2');round(35,187,234,34,6,'#1b1a1a');text('North Ridge',48,205,14,'#f4f0e6');
      badge('Generate route',35,250,{w:114,h:25,bg:'#c78642',fg:'#211809',size:12});
      miniRows(34,295,234,11,25);
      round(30,624,238,26,8,'#292a29');text('Ask about your route',43,637,10,'#a7a7a2');scope(268,637,11);
    });
  },1);
}

const eventData=[
  [26,185,116,44,'Alex Rivera','Trail Bike','lime'],[134,220,175,42,'Sarah Chen','Gravel bike','cream'],
  [228,281,237,44,'Marcus Johnson','Full-suspension','orange'],[525,179,132,44,'Lisa Tran','Road bike','blue'],
  [497,392,161,42,'Michael Lee','Mountain bike','lime'],[674,314,151,43,'Amelia Adams','City bike','cream'],
  [102,437,203,42,'Jordan Park','Weekend rental','cream'],[367,456,121,42,'Sam Price','Gravel bike','blue'],
  [24,362,152,41,'Ethan James','Trail Bike','lime'],[663,394,135,43,'Bike fitting','Studio','cream'],
];
const eventColors={orange:['#ff9a31','#c65d12'],lime:['#d1ed8d','#8cae2e'],blue:['#b6ddf6','#5296c4'],cream:['#f2e0be','#b9a571']};
function eventCard(d,local){
  const [x,y,w,h,name,model,k]=d;const [color,ink]=eventColors[k];
  round(x,y,w,h,4,color);fill(ink,x,y+2,2,h-4);
  text(name,x+8,y+13,12,'#27251d',{weight:500});text(model,x+w-8,y+13,9,ink,{align:'right'});
  text('09:00 AM – 01:00 PM',x+8,y+30,9,'#4a4334');
  if(local>0)clip(x,y,w,h,4,()=>alpha(local,()=>fill(grad(x,y,x+w,y,[0,'#7dd5f660'],[.55,'#f092efb8'],[1,'#ff9a32f5']),x,y,w,h)));
}
function calendarBody(f,part){
  const enter=part==='full'?R(f,415,431):1;
  fill('#f8f5ee',0,0,1280,720);
  alpha(enter,()=>{
    fill('#191715',0,0,177,720);
    text('Trailhead Rentals',20,34,16,'#ebe5db',{weight:600});
    for(const [i,word] of ['Overview','Reservations','Rentals','Bike inventory','Customers','Calendar','Reports','Team','Settings'].entries()){
      if(i===5)round(13,89+i*38,151,31,4,'#34302b');
      circle(25,104+i*38,3,i===5?orange:'#726d65');text(word,39,104+i*38,13,i===5?'#f9f5e9':'#a4a097');
    }
    miniRows(12,482,152,7,29,36);
    text('Bike Rental Status',198,47,35,'#2b2620',{weight:500});
    text('Track availability and upcoming bookings.',200,76,14,'#80776a');
    badge('Today',1046,87,{h:26,size:13});
    line([[198,105],[1247,105]],'#ded7cb');
  });
  pose(199,116,1,()=>{
    for(let i=0;i<7;i++){
      const x=122*i;fill(i===0?'#eee5fb':'#fbf8f1',x,0,119,42);
      text(String(22+i+((part==='orange'||part==='full')?0:7)),x+23,69,54,'#282522',{space:-2});
      text(['Mon','Tue','Wed','Thu','Fri','Sat','Sun'][i],x+14,25,12,'#898073');
      line([[x,42],[x,603]],'#e4ddd0');
    }
    for(let i=0;i<7;i++)line([[0,111+i*70],[850,111+i*70]],'#e9e2d8');
    for(let i=0;i<eventData.length;i++){
      if(i===2&&(part==='blue'||part==='lime'))continue;
      const d=eventData[i];alpha(R(f,413+i*.27,419+i*.48),()=>eventCard(d,(1-R(f,429+i*.63,438+i*.46))*.94));
    }
    if(part==='blue')eventCard([334,284,156,44,'Cameron Lewis','Road','blue'],0);
    if(part==='lime')eventCard([320,284,184,44,'Brandon White','Trail','lime'],0);
  });
  fill('#f5f1e9',1062,130,218,590);text('Upcoming',1084,154,19,'#312d25');
  for(let i=0;i<8;i++){
    line([[1084,170+i*47],[1253,170+i*47]],'#e0d6c8');
    text(eventData[i][4],1084,184+i*47,12,'#60584b');text('Reservation',1084,203+i*47,10,'#9f9586');
  }
}
export function calendar(f,recap=false){
  if(recap){floor(1);c.save();c.translate(180,45);c.scale(.72,.85);calendarBody(441,'full');c.restore();return;}
  const part=f<443?'full':f<451?'orange':f<458?'blue':'lime';
  if(part==='full'){calendarBody(f,part);return;}
  const s=part==='orange'?2.63:part==='blue'?2.64:2.36,target=part==='orange'?545:611;
  pose(640-target*s,380-419*s,s,()=>calendarBody(441,part));
  clip(0,0,W,48,0,()=>{
    fill('#f7f1e8',0,0,W,45);
    for(let i=0;i<7;i++)text(String((part==='orange'?22:part==='blue'?14:7)+i),130+i*214,7,83,'#23211e',{align:'center',space:-2});
  });
}

export function ridePhone(f){
  const complete=f>=505, start=R(f,466,475), s=mix(.73,1,start);fill('#f7f4ef');
  const sweep=R(f,481,496)*(1-R(f,509,519));
  foil(f,sweep*.86,1,0,200,1280,600);
  pose(640,362,s,()=>{
    clip(-130,-284,260,568,11,()=>{
      media(-130,-284,260,568,'#989a91');
      if(!complete)clip(-130,-284,260,568,11,()=>foil(f,1-R(f,471,481),0,-130,-284,260,568));
      fill(grad(0,-213,0,270,[0,'#1d1e1900'],[.46,'#10130c1f'],[1,'#13130ed9']),-130,-284,260,568);
      badge('Ocean Beach',-119,-274,{w:78,h:22,size:10});
      badge('↗',97,-272,{w:23,h:32,size:12});badge('•',97,-235,{w:23,h:29,size:12});
      if(!complete){
        text('Waterfront',-112,-202,31,'#faf7ec',{space:-1});
        text('AVERAGE SPEED',-108,72,10,'#e1ded2',{space:1});
        text(f<490?'5.6':f<497?'5.7':'5.8',-109,108,45,'#f7f5ed',{space:-1.3});
        text('ELAPSED TIME',-108,153,10,'#dedbcf',{space:1});
        text(f<478?'0:07:23':f<496?'0:07:24':'0:07:25',-109,188,42,'#fcf9f0',{space:-1.3});
      }else{
        fill('#161714',-130,-10,260,294);
        round(-109,12,23,23,6,null,'#d6de83');text('✓',-98,23,14,'#dadd91',{align:'center'});
        text('Ride',-110,63,40,'#fdf9eb',{space:-1.8});text('Complete',-110,101,38,'#fdf9eb',{space:-2});
        miniRows(-112,133,224,4,23,7);
      }
      badge(complete?'View Ride Summary':'Pause ride',-117,244,{w:232,h:28,bg:orange,fg:'#2a200f',size:11});
      if(!complete)circle(111,258,19,'#161411');
    });
  });
}

export function toolbar(x,y,w,h){
  fill('#faf9f8',x,y,w,h);line([[x,y+h],[x+w,y+h]],'#d8d7d4');
  text('Workspace',x+16,y+h*.51,h*.29,'#656562');text('Preview',x+94,y+h*.51,h*.29,INK);
  text('◈    ∿    ‹/›',x+w-232,y+h*.51,h*.43,'#333331',{mono:true});
  badge('Share',x+w-125,y+h*.17,{bg:'#fff',border:'#ddd',fg:INK,h:h*.65,size:h*.32,w:52});
  badge('Publish',x+w-66,y+h*.17,{h:h*.65,size:h*.29,w:57});
}
export function rides(f){
  floor(.75);const z=mix(1,1.08,R(f,551,558));
  pose(640,360,z,()=>{
    clip(-641,-269,1180,789,5,()=>{
      toolbar(-641,-269,1180,64);
      media(-641,-205,1180,226,'#879eaa');
      text('My Rides',-605,-100,84,'#fdfcf4',{space:-3});
      text('Keep track of every adventure.',-600,-34,19,'#e8eceb');
      for(let i=0;i<3;i++)circle(430+i*34,-176,14,'#111');
      fill('#151615',-641,20,1180,440);
      for(const [i,s] of ['Location','Distance','Duration','Status'].entries())text(s,-615+i*282,52,20,'#c0b6a3',{weight:500});
      for(const [i,s] of ['Ocean Beach Trail','Presidio Forest','West Ridge Loop','River Park'].entries()){
        const y=82+i*102;fill(i%2===0?'#20201f':'#181918',-628,y,1155,92);media(-612,y+11,91,69,'#464644');
        text(s,-502,y+33,27,'#e9e7df');text('June '+(22-i)+', 2026',-502,y+62,15,'#938f86');
        text(`${24-i*3}.8 km / ${15-i*2}.4 miles`,-331,y+46,14,'#b9b5ab',{mono:true});
        text(`0${i+1} h  16 m`,-52,y+46,16,'#b4b0a7',{mono:true});
        circle(241,y+46,5,'#c6cd7c');text('Completed',258,y+46,15,'#d2d1c7');
      }
    });
  });
}
export function editor(f,graphic){
  floor(.7);fill('#f4f2ef',27,49,1225,631);
  const enlarge=R(f,782,791);
  clip(27,49,1225,509,3,()=>{
    fill('#fbfaf8',27,49,389,509);line([[415,49],[415,558]],'#e5e3de');
    glowItem(47,74);text('Trailhead',71,74,14,'#36312b',{weight:600});
    text('Edit',363,74,13,'#5b5650');
    const notes=['Show bike details on the rental page','Bike model and booking options','Update the product card image','Change tire and suspension settings'];
    for(let i=0;i<4;i++){
      if(i<1)round(123,117+i*66,257,50,6,'#edeef0');
      text(notes[i],i===0?134:57,141+i*66,12,'#57534c');
      fill('#ddd8cf',i===0?134:57,152+i*66,135+i*14,1.3);
    }
    badge('Save',54,422,{h:24,size:11});
    fill('#eae8e3',416,49,620,509);
    media(417,50,615,505,'#c1c0b6');
    fill(grad(0,50,0,260,[0,'#f2f1eb'],[1,'#e7e4dc00']),417,50,615,210);
    text('TRAILHEAD',435,78,12,'#211e1b',{weight:600});text('Velocity Racer',435,119,31,'#22211d',{space:-1});
    text('All-terrain rental bike',436,151,15,'#625e54');
    const flash=R(f,742,751)*(1-R(f,764,772));
    alpha(1-flash*.64,()=>graphic?.(741,348,mix(891,1260,enlarge)));
    if(flash>0)alpha(flash*.31,()=>fill(grad(449,240,919,570,[0,'#d2f2f900'],[.66,'#e5f9ff90'],[1,'#fff3b000']),417,232,615,322));
    fill('#121311',1034,49,218,509);
    text('Velocity Racer',1051,90,21,'#f8f5ed');text('Performance Series',1051,115,12,'#b4b0a6');
    badge('Rent bike',1050,141,{bg:'#bc7831',size:12});miniRows(1048,198,184,11,27,25);scope(1228,537,12);
  });
  for(const [i,s] of ['Design','Data','Settings'].entries())text(s,52+i*90,581,14,'#6e685f');
  badge('↑',373,649,{h:24,w:24,size:14});
}
function glowItem(x,y){circle(x,y,8,'#eb9e57');text('≈',x,y,10,'#fdf6e9',{align:'center'});}
