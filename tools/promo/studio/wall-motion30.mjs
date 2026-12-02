import * as T from 'three';
import {c,withContext,alpha,R,mix} from './draw.mjs';
import {fold,foldPhotoCorners} from './fold-motion.mjs';
import {wallPhoto} from './product-scenes.mjs';
import {plate} from './plates.mjs';
const orbit31=new URLSearchParams(location.search).has('wall31');
export function cleanPhoto(i,x,y,w,h,r=Math.min(18,w*.065,h*.09)){
  c.save();c.beginPath();c.roundRect(x,y,w,h,r);c.clip();
  // Bleed past the single silhouette, including any one-pixel source margins.
  const d=Math.max(w,h)*.015;plate('wall-'+i,x-d,y-d,w+2*d,h+2*d);c.restore();
}

// x, y, width, height in the gallery, then depth and depth-order. The two
// face photos stay on their own side of the hinge throughout the approach.
const gallery=[
  [408,181,460,239,68,8],[879,160,340,202,22,5],
  [431,562,322,173,21,4],[898,543,420,209,74,9],
  [154,468,156,261,6,6],[118,119,102,146,-90,1],
  [1168,391,89,126,-105,2],[1082,47,105,53,-120,0],[87,648,126,56,-99,3],
];
const dist=1580;let stage;
function setup(){
  const renderer=new T.WebGLRenderer({alpha:true,antialias:true,preserveDrawingBuffer:true});renderer.setSize(2560,1440,false);renderer.setClearColor(0,0);
  const camera=new T.PerspectiveCamera(2*Math.atan(360/dist)*180/Math.PI,16/9,1,6000);camera.position.z=dist;
  const scene=new T.Scene();
  const items=gallery.map((_,i)=>{
    const canvas=new OffscreenCanvas(i<5?1152:512,i<5?816:384),ctx=canvas.getContext('2d');const tex=new T.CanvasTexture(canvas);
    tex.colorSpace=T.SRGBColorSpace;tex.generateMipmaps=true;tex.minFilter=T.LinearMipmapLinearFilter;tex.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
    const mesh=new T.Mesh(new T.PlaneGeometry(1,1),new T.MeshBasicMaterial({map:tex,transparent:true,side:T.DoubleSide,depthWrite:false,toneMapped:false}));mesh.renderOrder=gallery[i][5];mesh.frustumCulled=false;scene.add(mesh);return {canvas,ctx,tex,mesh};
  });return {camera,renderer,scene,items};
}
export function wall30(f){
  const m=f*60/25;stage??=setup();const {renderer,scene,camera,items}=stage;
  for(const {mesh} of items)mesh.visible=false;
  function layer(i,box,opacity,_depth,paint){
    const hero=i===0||i===3, left=i===0;const [x,y,w,h]=box,[gx,gy,gw,gh,depth]=gallery[i];
    const gather=orbit31?R(m,188+i%3,239):R(m,170+(hero?2:i%3),237+(hero?2:i%3));const land=R(m,orbit31?211:201,242.4),arrive=R(m,131+i*.4,168+i*.6);
    const enter=i>=5?R(m,148+i,168+i):opacity;const fade=hero?1-R(m,233,242.4):1-R(m,203+i%3*2,229+i%3*2);
    if(enter*fade<.0001)return;
    const {canvas,ctx,tex,mesh}=items[i];const extra=i>=5;
    const drift=(m-156)*.155;const ox=extra?gx:mix(x+w/2,gx,arrive),oy=extra?gy:mix(y+h/2,gy,arrive);
    const aw=extra?gw:mix(w,gw,arrive),ah=extra?gh:mix(h,gh,arrive);
    // A common pivot, staggered depths and a single turn; no per-card spin.
    const orbit=R(m,156,221),yaw=orbit31?1.04*orbit:(.018+.36*gather)*arrive, co=Math.cos(yaw),si=Math.sin(yaw);
    const roll=orbit31?1.41*orbit:0, cr=Math.cos(roll),sr=Math.sin(roll);
    const cx=(ox-640+drift*arrive)*(1-.62*gather), cy=(360-oy)*(1-.56*gather);
    const zz=depth*arrive*(1-.55*gather); const sc=1-.51*gather;
    const UV=[[0,0],[1,0],[0,1],[1,1]];
    const face=i===3||(!hero&&gx>640)?1:0;
    const target=foldPhotoCorners(face,639.5,359,160+46*(1-land),f,101);
    const settle=hero?land:R(m,(orbit31?206:191)+i%3*2,238+i%3);
    const pos=mesh.geometry.attributes.position;
    UV.forEach(([u,v],j)=>{const dx=cx+(u-.5)*aw*sc,dy=cy+(.5-v)*ah*sc;
      const rx=cr*dx-sr*dy,ry=sr*dx+cr*dy;
      const wx=co*rx+si*zz, wz=co*zz-si*rx;const endz=hero?12:-18-i*2,k=1-endz/dist;
      pos.setXYZ(j,mix(wx,(target[j][0]-640)*k,settle),mix(ry,(360-target[j][1])*k,settle),mix(wz,endz,settle));});
    pos.needsUpdate=true;mesh.visible=true;mesh.material.opacity=enter*fade;
    // Crop the living photo toward portrait framing before the fold; do not squeeze a landscape onto a thin logo face.
    const ratio=mix(aw/ah,.68,settle),tw=480,th=tw/ratio;
    ctx.resetTransform();ctx.clearRect(0,0,canvas.width,canvas.height);
    const finish=extra?1:R(m,142,162);
    if(orbit31){
      ctx.setTransform(canvas.width/tw,0,0,canvas.height/th,0,0);
      withContext(ctx,()=>cleanPhoto(i,0,0,tw,th,Math.min(tw,th)*(.085-.06*settle)));
      mesh.material.depthTest=true;mesh.material.depthWrite=true;mesh.material.alphaTest=.015;
      mesh.renderOrder=0;mesh.position.z=0;mesh.geometry.computeBoundingSphere();
    }else{
      if(finish<1){ctx.setTransform(canvas.width/w,0,0,canvas.height/h,-x*canvas.width/w,-y*canvas.height/h);withContext(ctx,paint);}
      if(finish>0){ctx.setTransform(canvas.width/tw,0,0,canvas.height/th,0,0);withContext(ctx,()=>alpha(finish,()=>wallPhoto('wall-'+i,[0,0,tw,th],69,i)));}
    }
    tex.needsUpdate=true;
  }
  return {layer,finish(){renderer.render(scene,camera);c.drawImage(renderer.domElement,0,0,1280,720);
    const t=R(m,233,242.4);if(t)alpha(t,()=>fold(639.5,359,160+46*(1-R(m,201,242.4)),f,101,{photo:true}));}};
}
