import {c,grad,alpha,clip,R,mix} from './draw.mjs';
import {brandIcon,plate} from './plates.mjs';
import {coating} from './fusion-materials.mjs';

// The two masks use the actual fold-symbol paths and viewBox.
const faces=[
  [new Path2D('M6 19H62V109H18Q6 109 6 97Z'),[.96,.35,0,.87,1,-4],'#ffc977','#a73351'],
  [new Path2D('M67 19H110Q122 19 122 31V109H67Z'),[.94,-.49,0,.87,3,51.7],'#c5a0fa','#50328d'],
];
export function foldPhotoCorners(i,x,y,d,f,start){
  const settle=R(f-start,-6,8), press=1-settle, s=i?1:-1;
  const hinge=mix(.72,.94,settle)+.06*Math.sin(Math.PI*settle);
  const matrix=new DOMMatrix().translate(x,y).scale(d/128).translate(s*12*press,-s*4*press)
    .rotate(-s*.115*press*180/Math.PI).scale(hinge/.94,1).translate(-64,-64).multiply(new DOMMatrix(faces[i][1]));
  const left=i?67:6, right=i?122:62;
  return [[left,19],[right,19],[left,109],[right,109]].map(([u,v])=>{
    const point=matrix.transformPoint(new DOMPoint(u,v));return [point.x,point.y];
  });
}
export function fold(x,y,d,f,start,{photo=false,outro=false}={}){
  const t=f-start, settle=R(t,outro?-7:-6,8), press=1-settle;
  if(settle>=1){brandIcon(x-d/2,y-d/2,d);return;}
  c.save();c.translate(x,y);c.scale(d/128,d/128);
  for(const [i,[path,matrix,hi,lo]] of faces.entries()){
    const s=i?1:-1,hinge=mix(.72,.94,settle)+.06*Math.sin(Math.PI*settle);
    c.save();c.translate(s*(outro?66:12)*press,-s*(outro?17:4)*press);c.rotate(-s*(outro?.36:.115)*press);c.scale(hinge/.94,1);c.translate(-64,-64);
    c.transform(...matrix);c.clip(path);
    c.fillStyle=grad(8,20,89,109,[0,hi],[.58,i?'#ad87e9':'#f18965'],[1,lo]);c.fillRect(0,0,128,128);
    if(photo)alpha(.87*press,()=>plate(i?'wall-3':'wall-0',i?66:6,16,58,96,{r:0}));
    if(outro)alpha(.79*press,()=>plate(i?'wall-1':'wall-4',i?66:6,16,58,96));
    const x0=mix(-36,148,settle);
    alpha(Math.sin(settle*Math.PI)*.81,()=>{c.fillStyle=grad(x0-34,16,x0+28,91,[0,'#fff4d000'],[.48,'#fff4e6'],[1,'#c3a7f300']);c.fillRect(0,14,128,98);});
    coating(c,i?67:6,19,i?55:56,90,0,i?1.12-settle*1.28:settle*1.28-.16,.67*press,i);
    c.restore();
  }
  c.restore();
  alpha(R(t,1,8),()=>brandIcon(x-d/2,y-d/2,d));
}
