import {c,fill,alpha,line,circle,text,grad,R,mix,pose} from './draw.mjs';
import {track,measuredFloor} from './measured-map.mjs';
import {pair,displayPair,plate} from './plates.mjs';
import {treeWindow} from './product-scenes.mjs';
import {deep,stageLight,splitLight,studioInk,glassBody} from './fusion-materials.mjs';

const rows=[
  ['Dashboard',240,122,248,'file'],['MyRentals',240,196,254,'file'],
  ['Components',411,270,257,'folder'],['BikeFilters',548,347,264,'file'],
  ['RouteCard',548,421,266,'file'],['RouteBuilder',548,499,268,'file'],
  ['Route Planning',789,572,274,'active'],
];
const labels=[['工作台','Workspace'],['原图','Source image'],['参考','Reference'],['色调','Tone'],['色彩','Chroma'],['强度','Strength'],['前后对照','Compare']];
const detail=new URLSearchParams(location.search).has('elements-09');
const review12=new URLSearchParams(location.search).has('review-12');
const revision21=new URLSearchParams(location.search).has('motion21');
function caret(x,y,angle,col){
  c.save();c.translate(x,y);c.rotate(angle);line([[-10,-5],[0,5],[10,-5]],col,3);c.restore();
}
function codeFile(x,y,col){
  line([[x-12,y], [x-12,y-17],[x+2,y-17],[x+14,y-6],[x+14,y+15],[x+7,y+18]],col,3);
  line([[x+2,y-16],[x+2,y-7],[x+13,y-7]],col,2.6);
  line([[x-8,y+7],[x-13,y+12],[x-8,y+17]],col,3);
  line([[x-2,y+7],[x+3,y+12],[x-2,y+17]],col,3);
}
function branch(f,x,y,bottom,from,to){
  const p=R(f,from,to);
  if(p<=0)return;
  line([[x,y],[x,mix(y,bottom,p)]],grad(0,y,0,bottom,[0,'#c9c3b764'],[.74,'#d2c9bf80'],[1,'#ded8cd22']),deep?2:1.6);
}

export function fileTree(f){
  fill('#e4e0db');
  alpha(1-R(f,247,250),measuredFloor);
  stageLight(c,'#eae4e9',.86);
  alpha(R(f,246,248)*(1-R(f,251,278)),()=>fill(grad(0,0,0,720,[0,'#ffe5cd00'],[.68,'#efe4d500'],[1,'#f6e3d1aa'])));
  if(f<248){
    const [x,y,w,h]=treeWindow(f);
    const away=R(f,239,248), edge=x+w*away;
    alpha(1-away,()=>{
      c.save();c.beginPath();c.rect(edge,y,w*(1-away),h);c.clip();
      plate('desktop/workspace',x,y,w,h,{mode:'contain',r:6});c.restore();
      splitLight(c,edge,y,h,Math.sin(away*Math.PI)*.49);
      alpha(Math.sin(away*Math.PI),()=>line([[edge,y],[edge,y+h]],grad(edge,y,edge,y+h,[0,'#d68eb7'],[.42,'#f8e5be'],[1,'#8faecc']),2.4));
    });
  }
  const [dx,dy]=revision21?[-23,205-155*R(f,245,277)-7*R(f,272,288)]:track(f,[[234,-23,205],[244,-23,205],[247,-23,205],[248,-24,187],[253,-23,177],[255,-23,161],[257,-22,138],[259,-22,127],
    [264,-25,104],[269,-17,78],[274,0,53],[278,0,43],[288,0,43]]);
  const close=R(f,283,288);
  if(review12&&deep){const fade=R(f,244,261);alpha(fade,()=>fill(grad(0,260,0,720,[0,'#11111a00'],[.54,'#11111a40'],[1,'#11111a95'])));}
  pose(dx+8*close,dy,1,()=>{
    caret(109,49,-Math.PI/2*(1-R(f,247,250)),'#bab4aa');
    pair('流程','Workflow',131,50,43,studioInk('#302c26'),{max:246});
    const guides=revision21?[[108,75,601,247,256],[274,225,574,252,265],[442,300,577,257,271],[582,378,579,264,277]]:[[87,80,601,247,256],[254,130,574,248,265],[419,283,577,257,271],[560,361,579,264,277]];
    for(const [x,y,bottom,a,b] of guides)branch(f,x+(620-x)*.025*close,y,bottom-(bottom-315)*.07*close,a,b);
    for(const [i,[,x,y,at,type]] of rows.entries()){
      if(f<at)continue;
      const t=f-at, p=R(t,-1,2);
      const hot=type==='active', tone=R(t,3,6);
      const X=x+(revision21?22:7*(1-p))+(590-x)*(hot?.22:.061)*close,Y=y+(revision21?17:7)*(1-p)+(328-y)*.053*close;
      alpha(revision21?R(t,-.25,2.5):.82+.18*p,()=>{
        const soft=studioInk('#726b64','#e1dcec'),icon=hot?studioInk('#322d27','#e4f6ff'):i===0&&t<=7?(t<5?'#d7aeca':'#c69b82'):soft;
        const color=hot?studioInk('#302b25'):i===0&&t<6?grad(X+35,Y,X+270,Y,[0,'#d8aec6'],[.62,tone>.25?'#bc9ebb':'#89dbef'],[1,tone>.25?soft:'#a6e5ee']):soft;
        const dx=hot?47:43;
        const width=deep?displayPair(...labels[i],0,0,41*.76,color,390,false):0;
        if(deep&&(!detail||hot))glassBody(c,X-9,Y-25,dx+width+24,50,13,.19+.10*p,.72,Math.sin(Math.PI*p)*2,true);
        if(type==='folder')caret(X+10,Y,-Math.PI/2*(1-R(f,262.8,264.4)),icon);else codeFile(X+18,Y,icon);
        pair(...labels[i],X+dx,Y,41,color,{max:390});
      });
    }
  });
  if(f>=283){const p=R(f,283,289);circle(mix(876,934,p),mix(596,408,p),4+p*2,'#a791bb','#faf2ee',1.5);}
}
