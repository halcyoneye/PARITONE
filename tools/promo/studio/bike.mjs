import * as T from 'three';
import {c,fill,grad,clip,alpha,R,mix} from './draw.mjs';

const scene=new T.Scene(), cam=new T.PerspectiveCamera(37,16/9,.02,60);
const renderer=new T.WebGLRenderer({alpha:true,antialias:true,preserveDrawingBuffer:true});
renderer.setSize(960,540,false);renderer.setClearColor(0,0);
const bike=new T.Group();scene.add(bike);
const dark=new T.MeshStandardMaterial({color:0x181c1a,roughness:.65,metalness:.24});
const rubber=new T.MeshStandardMaterial({color:0x0d0e0d,roughness:.83});
const silver=new T.MeshStandardMaterial({color:0x9ca6a4,metalness:.56,roughness:.31});
const carbon=new T.MeshStandardMaterial({color:0x666d69,metalness:.59,roughness:.26});
const polished=new T.MeshStandardMaterial({color:0xcdd1cf,metalness:.36,roughness:.27});
const key=new T.DirectionalLight(0xf3f7f7,3.1), rim=new T.DirectionalLight(0xe5f4ff,2.2);
key.position.set(-1.5,5,2.1);rim.position.set(4,2,-1);scene.add(key,rim,new T.HemisphereLight(0xb2b9b8,0x484b50,1.8));
const V=a=>new T.Vector3(...a);
function part(group,geom,mat,pos){const o=new T.Mesh(geom,mat);o.position.set(...pos);group.add(o);return o;}
function tube(group,a,b,r,m,r2=r){const p=V(a),q=V(b),v=q.clone().sub(p);const o=part(group,new T.CylinderGeometry(r2,r,v.length(),9),m,p.clone().lerp(q,.5).toArray());o.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),v.normalize());return o;}
function torus(group,r,t,m,p){return part(group,new T.TorusGeometry(r,t,12,104),m,p);}
const wheels=[];
for(const x of [-.65,.69]){
  const w=new T.Group();w.position.set(x,.351,0);bike.add(w);wheels.push(w);
  torus(w,.309,.045,rubber,[0,0,0]);
  const tread=new T.InstancedMesh(new T.BoxGeometry(.023,.013,.024),rubber,168);
  const tooth=new T.Object3D();
  for(let k=0;k<168;k++){
    const a=Math.floor(k/2)*Math.PI/42+(k%2)*.025;
    tooth.position.set(.35*Math.cos(a),.35*Math.sin(a),k%2?.023:-.023);tooth.rotation.z=a-Math.PI/2;
    tooth.updateMatrix();tread.setMatrixAt(k,tooth.matrix);
  }
  w.add(tread);
  for(const z of [-.027,.027])torus(w,.280,.009,carbon,[0,0,z]);
  for(let i=0;i<36;i++){
    const a=i*Math.PI/18,b=a+((i%2===0)?-.57:.57);
    tube(w,[.032*Math.cos(b),.032*Math.sin(b),i%2?.045:-.045],[.280*Math.cos(a),.280*Math.sin(a),0],.00165,dark);
  }
  tube(w,[0,0,-.063],[0,0,.083],.024,silver);
  const n=x<0?9:1;
  for(let j=0;j<n;j++){
    const r=.128-j*.0084, num=59-3*j, shape=new T.Shape();
    for(let i=0;i<num*2;i++){
      const a=i*Math.PI/num, p=r-(i%2)*.006;
      shape[i===0?'moveTo':'lineTo'](p*Math.cos(a),p*Math.sin(a));
    }
    shape.closePath();
    for(let i=0;i<6;i++){
      const hole=new T.Path(),a=i*Math.PI/3;
      hole.absarc(r*.64*Math.cos(a),r*.64*Math.sin(a),r*.171,0,2*Math.PI,true);shape.holes.push(hole);
    }
    part(w,new T.ExtrudeGeometry(shape,{depth:.002,bevelEnabled:false,curveSegments:10}),dark,[0,0,.049+j*.0056]);
  }
}
const bb=[-.05,.38,0], seat=[-.23,.866,0], head=[.46,1.035,0], base=[.5,.85,0];
tube(bike,seat,head,.031,silver,.039);tube(bike,head,base,.043,carbon);tube(bike,base,[.135,.395,0],.052,silver,.057);tube(bike,[.135,.395,0],bb,.047,silver,.052);tube(bike,bb,seat,.034,silver);
tube(bike,[-.16,.73,.033],[.16,.602,.040],.014,carbon);tube(bike,[.160,.602,.040],[.196,.581,.041],.018,polished);
for(const side of [-1,1]){
  const z=side*.058;
  tube(bike,[-.65,.35,z],[bb[0],bb[1],z],.021,carbon,.027);tube(bike,[-.65,.35,z],[seat[0],seat[1]-.052,z],.016,silver,.024);
  tube(bike,[.69,.35,z],[.56,.76,z],.025,dark);tube(bike,[.56,.76,z],[.51,.94,z],.018,polished);
}
tube(bike,seat,[-.295,1.068,0],.019,carbon);
const saddle=part(bike,new T.SphereGeometry(1,24,12),dark,[-.322,1.073,0]);saddle.scale.set(.126,.015,.045);
tube(bike,head,[.44,1.17,0],.023,carbon);
for(const side of [-1,1]){
  tube(bike,[.44,1.17,0],[.43,1.162,side*.17],.012,silver);tube(bike,[.43,1.162,side*.17],[.39,1.175,side*.34],.013,rubber);
}
torus(bike,.074,.008,carbon,[bb[0],bb[1],.09]);
tube(bike,[-.05,.38,.105],[-.153,.306,.115],.012,polished);
tube(bike,[-.151,.306,.076],[-.151,.306,.168],.017,dark);
tube(bike,[-.65,.451,.073],[-.05,.457,.093],.005,dark);tube(bike,[-.65,.245,.073],[-.05,.307,.093],.005,dark);
const hanger=[-.601,.185,.126];tube(bike,[-.65,.35,.091],hanger,.026,dark);
torus(bike,.036,.009,dark,hanger);torus(bike,.031,.008,carbon,[-.658,.13,.127]);
tube(bike,[-.603,.185,.128],[-.658,.13,.127],.018,carbon);

function render(mode,value){
  for(const w of wheels)w.rotation.z=mode==='whole'?0:-value*.4;
  if(mode==='whole'){
    cam.fov=29;cam.position.set(.54+value*.23,1.15,4.5);cam.lookAt(0,.62,0);
  }else if(mode==='scan'){
    cam.fov=43;cam.position.set(-.346,.57,.413);cam.lookAt(-.52,.373,.021);key.intensity=4.6;
  }else{
    const out=R(value,726,733);
    cam.fov=mix(37,44,out);cam.position.set(-.495+(value-680)*.003,.499+(value-680)*.00024,.462+out*.76);
    cam.lookAt(-.604,.35,.025);
    key.intensity=mix(1.3,3.1,R(value,687,702));
  }
  if(mode==='whole')key.intensity=3.1;
  cam.updateProjectionMatrix();renderer.render(scene,cam);
  return renderer.domElement;
}
const stock=document.createElement('canvas');stock.width=960;stock.height=540;
stock.getContext('2d').drawImage(render('whole',.4),0,0);
export function bikeGraphic(x,y,w){c.drawImage(stock,x-w*.65,y-w*.368,w*1.30,w*.735);}
const showroom=[];
const stockViews=[[2.35,1.34,3.25,34,0xb8bcbb],[2.04,1.38,3.9,32,0x767979],[1.94,1.31,3.42,34,0x555856],[2.53,1.6,3.36,32,0xe5e7e4],[1.41,1.30,3.84,32,0x676b68],[1.76,1.24,3.78,35,0xdde1de],[1.24,1.41,4.01,32,0xdde1de]];
for(const [i,[x,y,z,fov,color]] of stockViews.entries()){
  bike.rotation.z=i>=5?(i===5?.20:.11):0;
  cam.position.set(x,y,z);cam.fov=fov;cam.lookAt(0,.597,0);cam.updateProjectionMatrix();
  silver.color.setHex(color);key.intensity=3.65;renderer.render(scene,cam);
  const plate=document.createElement('canvas');plate.width=960;plate.height=540;
  const ctx=plate.getContext('2d');ctx.drawImage(renderer.domElement,0,0);
  const a=ctx.getImageData(0,0,960,540).data;
  let l=960,r=0,t=540,b=0;
  for(let yy=0;yy<540;yy++)for(let xx=0;xx<960;xx++)if(a[(yy*960+xx)*4+3]>16){l=Math.min(l,xx);r=Math.max(r,xx);t=Math.min(t,yy);b=Math.max(b,yy);}
  showroom[i]={plate,l,t,w:r-l+1,h:b-t+1};
}
bike.rotation.z=0;silver.color.setHex(0x9ca6a4);
export const showroomBikeMask=index=>showroom[index];
export function showroomBike(index,x,y,w,h,frontLeft=false){
  const p=showroom[index];if(!p||p.w<1)return;
  c.save();c.translate(x+(frontLeft?w:0),y);if(frontLeft)c.scale(-1,1);
  c.drawImage(p.plate,p.l,p.t,p.w,p.h,0,0,w,h);c.restore();
}
export function bikeMacro(f,x=0,y=0,w=1280,h=720,scan=false){
  clip(x,y,w,h,2,()=>{
    fill(grad(x,y,x+w*.20,y+h,[0,'#202222'],[.39,'#686d69'],[1,'#c0c6bf']),x,y,w,h);
    c.save();c.filter=scan?'grayscale(1) contrast(1.44) brightness(1.4)':'saturate(.20) contrast(1.22)';
    const source=scan?render('scan',706):render('macro',f);
    if(scan)c.drawImage(source,210,44,540,457,x,y,w,h);
    else c.drawImage(source,x,y,w,h);
    c.restore();
    if(!scan)alpha(1-R(f,678,689),()=>fill('#030404',x,y,w,h));
  });
}
