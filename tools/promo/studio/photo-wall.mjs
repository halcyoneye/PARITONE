import * as T from 'three';
import {c,withContext,R,mix,key,clip,alpha,grad,round} from './draw.mjs';
import {fold,foldPhotoCorners} from './fold-motion.mjs';
import {deep,projectedAir} from './fusion-materials.mjs';

const flex=new URLSearchParams(location.search).has('flex-05');
const referenceTurn=new URLSearchParams(location.search).has('opening-11');
const review12=new URLSearchParams(location.search).has('review-12');
const detailScale=new URLSearchParams(location.search).has('elements-09')?2:1;
const distance=1550;
const revised=new URLSearchParams(location.search).has('motion21');
const motion24=new URLSearchParams(location.search).has('motion24');
let stage;
const corners=[[-.5,.5],[.5,.5],[-.5,-.5],[.5,-.5]];
function warpCard(bitmap,quad){
  const {width:w,height:h}=bitmap;
  for(const [origin,next,last,flip] of [[0,1,2,false],[3,2,1,true]]){
    const [a,b,d]=[quad[origin],quad[next],quad[last]];
    c.save();c.beginPath();c.moveTo(...a);c.lineTo(...b);c.lineTo(...d);c.closePath();c.clip();
    const s=flip?-1:1;
    c.transform(s*(b[0]-a[0])/w,s*(b[1]-a[1])/w,s*(d[0]-a[0])/h,s*(d[1]-a[1])/h,a[0],a[1]);
    c.drawImage(bitmap,flip?-w:0,flip?-h:0);c.restore();
  }
}
function makeStage(){
  const renderer=new T.WebGLRenderer({alpha:true,antialias:true,preserveDrawingBuffer:true});
  renderer.setSize(1280*detailScale,720*detailScale,false);
  renderer.setClearColor(0,0);
  const camera=new T.PerspectiveCamera(2*Math.atan(360/distance)*180/Math.PI,16/9,10,4000);
  camera.position.z=distance;
  const scene=new T.Scene(), wall=new T.Group();scene.add(wall);
  const tiles=Array.from({length:9},()=>{
    const bitmap=new OffscreenCanvas(720*detailScale,540*detailScale),ctx=bitmap.getContext('2d');
    const tex=new T.CanvasTexture(bitmap);tex.colorSpace=T.SRGBColorSpace;
    tex.minFilter=T.LinearFilter;tex.generateMipmaps=false;
    if(review12){tex.generateMipmaps=true;tex.minFilter=T.LinearMipmapLinearFilter;tex.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());}
    const plane=new T.Mesh(new T.PlaneGeometry(1,1,flex?20:1,flex?12:1),new T.MeshBasicMaterial({map:tex,transparent:true,side:T.DoubleSide,toneMapped:false,depthWrite:false}));
    wall.add(plane);return {bitmap,ctx,tex,plane};
  });
  return {renderer,camera,scene,wall,tiles};
}

// Each card keeps its own texture, parallax and occlusion while the wall turns.
export function photoWall(f){
  stage??=makeStage();
  const {renderer,camera,scene,wall,tiles}=stage;
  const yaw=key(f,[[81,0],[85,.13],[89,.31],[93,.64],[96,.97],[99,1.25],[100,1.36]]);
  const zoom=key(f,[[81,1],[85,1.025],[89,.99],[93,.95],[95,.92],[97,.80],[98,.61],[99,.45],[100,.32]]);
  wall.rotation.set(.075*R(f,82,97),yaw,-.045*R(f,85,98));
  wall.scale.setScalar(zoom);
  for(const {plane} of tiles)plane.visible=false;
  function layer(i,box,opacity,depth,paint){
    if(opacity<=0)return;
    const {bitmap,ctx,tex,plane}=tiles[i], [x,y,w,h]=box;
    ctx.resetTransform();ctx.clearRect(0,0,bitmap.width,bitmap.height);
    ctx.setTransform(bitmap.width/w,0,0,bitmap.height/h,-x*bitmap.width/w,-y*bitmap.height/h);
    const focus=deep&&i!==0&&i!==3?(i===1||i===2?1.3:2.1)*R(f,81+i%2,95):0;
    if(focus>.08)ctx.filter=`blur(${focus}px)`;
    try{withContext(ctx,()=>clip(...box,1.8,paint));}finally{ctx.filter='none';}
    tex.needsUpdate=true;
    if(flex){const pos=plane.geometry.attributes.position,phase=(f-81-i*.24)/15, pulse=Math.sin(Math.PI*Math.max(0,Math.min(1,phase))),side=(i%2?1:-1);
      for(let j=0;j<pos.count;j++){const u=pos.getX(j),v=pos.getY(j);pos.setZ(j,pulse*(36*side*u*v+42*(u*u-.083)+21*v*(1-4*u*u)));}pos.needsUpdate=true;}
    const offset=R(f,88+i%3*.7,98), t=R(f,91,99), side=i%2?1:-1;
    plane.visible=true;plane.material.opacity=opacity;
    const sweep=R(f,87,94), swing=R(f,93,98);
    const gather=R(f,96,100)*.94;
    const drift=([330,45,-64,-142,-121,-126,-150,-66,72][i]*sweep+[48,-99,12,20,105,124,-33,-51,0][i]*swing)*(1-gather);
    const cross=[-204,-88,11,0,67,121,-40,13,8][i]*sweep;
    const floorOrder=[9,8,7,5,6,1,2,3,4][i];
    plane.position.set((x+w/2-640)*(1-.15*offset)*(1-.32*gather), (360-y-h/2)*(1-.19*t), floorOrder*.11+depth*R(f,82,86)*(1-.22*t)+cross);
    const follow=referenceTurn?.58+.14*(i%3):.83+i%3*.039;
    plane.rotation.set(side*.12*offset,-yaw*follow+side*.16*t,side*.082*t);
    if(revised){const turn=R(f,81+i*.24,96),coast=1-R(f,94,101);plane.rotation.y=-yaw*(i===5?.10:i===0?.32:.22)+side*.16*turn;plane.rotation.z=side*.064*turn;plane.position.z+=(i===5?220:i===3?105:(floorOrder-5)*12)*turn*coast;}
    else if(review12){const phase=R(f,82+.43*(i%3),94),residual=1-R(f,95,100);plane.rotation.y+=phase*residual*(.28+.09*(i%3));plane.position.z+=(floorOrder-5)*6*phase*residual;}
    if(referenceTurn){const swing=R(f,84+i%3,94),land=R(f,94,100);plane.position.z+=(depth-85)*swing*(1-land)*.95;plane.position.x+=side*21*swing*(1-land);}
    plane.scale.set(w*(i===0?1-.218*sweep:1),h*(i===0?1-.11*sweep:i===5?1-.32*sweep:1),1);
    // Put the rolling cards on their measured screen paths without flattening their perspective.
    plane.position.x+=Math.cos(yaw)*drift/zoom;plane.position.z+=Math.sin(yaw)*drift/zoom;
    if(motion24){
      const m=f*60/25,hero=i===0,strip=i===8;
      const move=R(m,195,224), reveal=R(m,i===5?223:226,i===5?230:233);
      // Fixed ordering while cards overlap. The soft fold becomes a separate composited layer.
      plane.renderOrder=[7,2,3,1,9,5,0,6,8][i];
      plane.material.depthTest=false;
      if(hero){
        const initial=[plane.position.clone(),plane.rotation.clone(),plane.scale.clone()];
        moveCard(plane,key(m,[[195,531],[203,552],[214,647],[226,776],[234,810]]),key(m,[[195,295],[203,313],[214,335],[226,350],[234,360]]),
          key(m,[[195,629],[203,600],[214,535],[226,449],[234,394]]),.13+.14*move);
        const join=1-R(m,194,208);
        plane.position.lerp(initial[0],join);plane.scale.lerp(initial[2],join);
        plane.rotation.set(mix(plane.rotation.x,initial[1].x,join),mix(plane.rotation.y,initial[1].y,join),mix(plane.rotation.z,initial[1].z,join));
      }else if(strip){
        plane.material.opacity*=R(m,195,207)*(1-R(m,231,238));
        moveCard(plane,key(m,[[195,119],[211,190],[226,284],[233,323]]),key(m,[[195,493],[211,457],[226,419],[233,393]]),
          key(m,[[195,172],[226,185],[233,173]]),-.025);
      }else if(i===5||i===6){
        if(i===5)plane.material.opacity*=1-.82*move+.82*move*reveal;
        else plane.material.opacity*=.08+.92*reveal;
        if(reveal>0)moveCard(plane,i===5?185+115*reveal:122+81*reveal,i===5?258-22*reveal:367-20*reveal,i===5?188:129,i===5?-.14:.11);
      }
    }
  }
  function moveCard(plane,x,y,screenW,yawLocal){
    wall.updateMatrixWorld(true);
    const z=20,scale=1-z/distance,aspect=plane.scale.y/plane.scale.x,worldW=screenW*scale;
    plane.position.copy(wall.worldToLocal(new T.Vector3((x-640)*scale,(360-y)*scale,z)));
    plane.rotation.set(0,yawLocal-yaw,plane.rotation.z*.3);
    plane.scale.set(worldW/zoom,worldW*aspect/zoom,1);
  }
  function finish(){
    if(revised){
      wall.updateMatrixWorld(true);camera.updateMatrixWorld(true);const d=248-88*R(f,94,101),mate=R(f,98.8,101);
      for(let i=0;i<tiles.length;i++){const {plane}=tiles[i];if(!plane.visible)continue;const hero=i===0||i===3,face=i===3||(!hero&&i%2)?1:0,p=R(f,hero?92.7:90+i*.37,hero?100.4:99+i%3*.28),target=foldPhotoCorners(face,640,359,d,f,101),pos=plane.geometry.attributes.position,uv=plane.geometry.attributes.uv,inv=plane.matrixWorld.clone().invert();
        for(let j=0;j<pos.count;j++){const u=uv.getX(j),v=1-uv.getY(j),point=new T.Vector3(u-.5,.5-v,pos.getZ(j)).applyMatrix4(plane.matrixWorld),a=target[0],b=target[1],c0=target[2],xx=a[0]+u*(b[0]-a[0])+v*(c0[0]-a[0]),yy=a[1]+u*(b[1]-a[1])+v*(c0[1]-a[1]),z=hero?26:-12-i*3,k=1-z/distance;point.lerp(new T.Vector3((xx-640)*k,(360-yy)*k,z),p).applyMatrix4(inv);pos.setXYZ(j,point.x,point.y,point.z)}pos.needsUpdate=true;plane.frustumCulled=false;plane.material.opacity=hero?Math.max(plane.material.opacity,1-mate)*(1-mate):plane.material.opacity*(1-R(f,97,100));}
      renderer.render(scene,camera);
      if(motion24){
        const m=f*60/25,soft=R(m,233,241),take=R(m,246,253);
        c.save();c.filter=`blur(${24*soft}px)`;
        alpha(1-take,()=>c.drawImage(renderer.domElement,0,0,1280,720));c.restore();
        alpha(soft*(1-R(m,248,255))*.49,()=>{const g=c.createRadialGradient(640,360,16,640,360,127);g.addColorStop(0,'#d8bcff');g.addColorStop(.45,'#ad7bda9c');g.addColorStop(1,'#a376db00');c.fillStyle=g;c.fillRect(505,225,270,270);});
        alpha(Math.max(mate,take),()=>fold(640,359,d,f,101,{photo:true}));
      }else {c.drawImage(renderer.domElement,0,0,1280,720);if(mate)alpha(mate,()=>fold(640,359,d,f,101,{photo:true}));}
      for(const {plane} of tiles){const p=plane.geometry.attributes.position,uv=plane.geometry.attributes.uv;for(let j=0;j<p.count;j++)p.setXYZ(j,uv.getX(j)-.5,uv.getY(j)-.5,0);p.needsUpdate=true}return;
    }
    function project(plane){return corners.map(([x,y])=>{
      const v=new T.Vector3(x,y,0).applyMatrix4(plane.matrixWorld).project(camera);
      return [640+640*v.x,360-360*v.y];
    });}
    if(f<95){
      if(deep){
        wall.updateMatrixWorld(true);
        for(const {plane} of tiles)if(plane.visible){const p=project(plane);projectedAir(c,[p[0],p[1],p[3],p[2]],plane.material.opacity*.65,Math.abs(plane.position.z));}
      }
      renderer.render(scene,camera);c.drawImage(renderer.domElement,0,0,1280,720);return;
    }
    const reunite=R(f,95,100.8), fade=R(f,94,99.7), d=key(f,[[95,248],[98,205],[101,160]]);
    wall.updateMatrixWorld(true);
    const active=[0,3].map((id,i)=>{
      const {plane,bitmap}=tiles[id];
      const original=project(plane);
      const target=foldPhotoCorners(i,640,359,d,f,101);
      plane.visible=false;
      return [bitmap,original.map((point,j)=>point.map((value,k)=>mix(value,target[j][k],reunite)))];
    });
    renderer.render(scene,camera);
    alpha(1-fade,()=>c.drawImage(renderer.domElement,0,0,1280,720));
    const swap=R(f,99,101);
    if(deep)for(const [,p] of active)projectedAir(c,[p[0],p[1],p[3],p[2]],(1-swap)*.83,50);
    alpha(1-swap,()=>{for(const [bitmap,quad] of active.toReversed())warpCard(bitmap,quad);});
    alpha(swap,()=>fold(640,359,d,f,101,{photo:true}));
  }
  return {layer,finish};
}
