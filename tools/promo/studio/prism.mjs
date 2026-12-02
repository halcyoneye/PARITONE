import {c,alpha,fill,mix,R,clamp,grad,circle,halo,foil} from './draw.mjs';

// Independent gradients and masks inspired by EffectCraft's displacement and glow stack.
const tw=480,th=270;
const plate=new OffscreenCanvas(tw,th), pc=plate.getContext('2d');
const image=pc.createImageData(tw,th);
const cyan=[165,230,248], sky=[205,249,247], orange=[255,151,53];
const amber=[255,181,64], edge=[255,245,197], pink=[243,172,224], blue=[175,189,240];
const ease=x=>{x=clamp(x);return x*x*(3-2*x);};
let last='';
export function prism(f,style,x=0,y=0,w=1280,h=720,opacity=1){
  if(opacity<=0)return;
  const tag=`${f}:${style}`;
  if(tag!==last){
    const out=image.data,s=Math.sin,z=Math.cos;
    const start=style==='shop'?179:style==='ride'?466:835,t=(f-start)*.045;
    const drift=R(f,835,848),turn=R(f,845,875),warm=R(f,181,191);
    for(let j=0,k=0;j<th;j++){
      const v=(j+.5)/th;
      for(let i=0;i<tw;i++,k+=4){
        const u=(i+.5)/tw;
        const flow=s(6.6*u-5*v+t*.38),ripple=s(12*u+10.1*v-t*.52);
        const detail=s(44*u+22*v+t*.9)*z(27*v-7*u)+.32*s(94*u-49*v+t*.46);
        const X=u+.025*s(v*8.4+.65*s(u*7+t*.33))+ripple*.012+.007*detail;
        const Y=v+.041*flow+.018*s(u*21+v*15-t*.38)+.010*ripple+.008*detail;
        let d,bias=0;
        if(style==='scan'){
          const horizon=.425-.20*(X-.38)**2-.31*Math.max(0,X-.57);
          const front=horizon-Y;
          const left=(.24-.19*drift)+.22*Y-X;
          const right=X-(mix(.96,.46,R(f,835,842))+.13*turn+.57*Y);
          const ridge=.030+.014*flow-Math.abs(Y-horizon-.027+.016*turn);
          const stem=(.063+.14*(Y-.55))-Math.abs(X-.485+.030*s(Y*13-t*.23));
          const lower=Math.max(Math.min(Y-.60+.06*s(X*26+t),stem)*1.38,Math.min(Y-.57-.07*flow,X-.87+.19*(Y-.57)),Math.min(Y-.68+.10*s(X*14),.10-X)*.7);
          d=Math.max(Math.min(front,right),Math.min(front,left),ridge,lower)+.009*detail;
          bias=ease(1-Math.abs(Y-.48)*3.8)*.22;
        }else if(style==='shop'){
          const front=.09+.97*warm+.12*s(5.8*X+t*.5)-.07*z(10*X-4*Y);
          const strand=.07-Math.abs(X-.58-.12*s(Y*8+t*.7));
          const bloom=.07+.18*warm-Math.abs(Y-.71-.12*s(9*X-t));
          d=Math.max(front-Y-.28,strand-.22+warm*.20,bloom-.37+warm*.30);
          bias=(1-warm)*(.13+.12*z(Y*6+X*9));
        }else{
          const center=.36+.21*s(X*2.1-.3)+.09*(1-X)-.2*Y*X;
          d=.15-Math.abs(Y-center-.035*t+.04*flow);
        }
        const a=ease((d+.195)*4.6),b=ease((d+.04)*8),g=ease((d+.028)*17),h=ease((d-.013)*15);
        const shade=flow*.44+ripple*.24+s(38*X+24*Y+t*.8)*.11+detail*.18;
        const tint=.41+.37*s(8*X+5*Y-t*.20),glint=(g-h)*.62;
        const pinkHaze=style==='shop'?ease(.5+.53*s(X*12+Y*5+t*.93))*(1-warm)*.46:0;
        for(let ch=0;ch<3;ch++){
          let rgb=mix(cyan[ch],sky[ch],tint);
          rgb=mix(rgb,blue[ch],bias);
          rgb=mix(rgb,pink[ch],Math.max(pinkHaze,a*.94));rgb=mix(rgb,amber[ch],b*.38);
          rgb=mix(rgb,edge[ch],glint);rgb=mix(rgb,orange[ch],h*(.87+.1*shade));
          out[k+ch]=rgb+shade*(ch===0?9:12)+(((i*131+j*179)%23)/23-.5)*1.15;
        }
        out[k+3]=255;
      }
    }
    pc.putImageData(image,0,0);last=tag;
  }
  alpha(opacity,()=>{c.imageSmoothingQuality='high';c.drawImage(plate,x,y,w,h);});
}

export function inspectionLight(f,opacity){
  const strength=.17+.13*R(f,840,851)+.38*R(f,873,888)+.32*R(f,891,897);
  const shift=R(f,835,844);
  const sharp=opacity*strength;
  const soft=sharp<1?opacity*(1-strength)/(1-sharp):0;
  alpha(soft,()=>{
    fill('#b9e8f4');foil(f,.46,2);
    for(const [x,y,rx,ry,angle,color] of [
      [mix(113,416,shift),88,400,203,.17,'#a8f1f9'],[mix(450,995,shift),111,420,171,-.35,'#ffae32'],
      [mix(835,12,shift),159,261,102,.24,'#ffb141'],[371,41,294,185,-.12,'#b2f8fc'],
      [mix(460,670,shift),585,254,199,.42,'#ffaf4e'],[252,527,270,155,-.42,'#94e9fa'],
      [mix(1200,1053,shift),649,327,117,-.46,'#ffa34e'],[996,385,335,191,-.28,'#a6effa'],
    ])alpha(.86,()=>{
      c.translate(x,y);c.rotate(angle);c.scale(rx,ry);
      circle(0,0,1,halo(0,0,1,color,`${color}00`));
    });
  });
  prism(f,'scan',0,0,1280,720,sharp);
  // Keep the effect's crossing and rising light separate from the blank footage plate.
  alpha(opacity*.78*R(f,831,835)*(1-R(f,888,897)),()=>{
    const v=R(f,835,873), slip=9*Math.sin((f-834)*.24), y=304-33*v;
    c.beginPath();c.moveTo(-30,y-37);
    c.bezierCurveTo(188,y+1,359,y+83,642,y+19+slip);
    c.bezierCurveTo(748,y+2+slip,931,y-47,1129,y-67);c.lineTo(1315,y-83);
    c.lineCap='round';c.filter='blur(7px)';c.strokeStyle=grad(0,y,1280,y-25,[0,'#e1a1d0'],[.22,'#ffcc86'],[.47,'#ffbf74'],[.66,'#fcda98'],[.82,'#ffe2cc'],[1,'#f097c2']);
    c.lineWidth=20+11*v;c.stroke();c.filter='blur(2px)';c.lineWidth=4.3;c.strokeStyle='#ffecbead';c.stroke();
    c.filter='blur(11px)';c.beginPath();c.moveTo(645+5*v,788);c.bezierCurveTo(649+slip,603,638+slip,466,643,y+21+slip);
    c.strokeStyle=grad(640,y,653,746,[0,'#ffeccc66'],[.19,'#f5afd6'],[.62,'#c9f3f0'],[1,'#ffa850c8']);c.lineWidth=33+9*v;c.stroke();
  });
}

export function rideSweep(f){
  const t=R(f,477,497),drift=R(f,493,519);
  const rise=mix(769,462,t),tilt=mix(136,514,R(f,480,491));
  alpha(R(f,472,486)*(1-.38*R(f,496,506))*(1-R(f,506,526)),()=>{
    c.save();c.filter=`blur(${mix(13,27,drift)}px)`;
    const p=new Path2D();p.moveTo(-80,rise+36);
    p.bezierCurveTo(320,rise+26,700,rise-tilt*.36,930,rise-tilt*.52);
    p.bezierCurveTo(1080,rise-tilt*.6,1212,rise-tilt*.96,1360,rise-tilt*1.12);
    p.lineTo(1360,806);p.lineTo(-80,806);p.closePath();
    c.fillStyle=grad(0,rise+155,1060,rise-tilt*.28,[0,'#d7fae9'],[.26,'#a6e4f8'],[.44,'#d2d0f4'],[.60,'#ade3ef'],[.81,'#c7f7f6'],[1,'#cde9ed']);c.fill(p);c.restore();
  });
  alpha(R(f,492,500)*(1-R(f,505,519)),()=>{
    const shift=205*drift,y=503+90*drift;
    c.save();c.filter='blur(17px)';c.beginPath();c.moveTo(-108,y+1);
    c.bezierCurveTo(95,y-116,231+shift,y-91,413+shift,y-62);
    c.bezierCurveTo(495+shift,y-23,434+shift,y+22,314+shift,y+62);
    c.bezierCurveTo(194+shift,y+109,148,y+187,-108,y+239);c.closePath();
    c.fillStyle=grad(0,y+118,386+shift,y-56,[0,'#d3bef0'],[.21,'#f099bc'],[.37,'#ff9e38'],[.54,'#ffb945'],[.63,'#fff1bb'],[.74,'#a2e8f2'],[1,'#d4f5f5']);c.fill();c.restore();
  });
  alpha(R(f,469,490)*(1-R(f,513,529))*.49,()=>{
    for(let i=0;i<16;i++){
      const y=309+i*22+9*Math.sin(i*12.5),x=-61+i%4*33;
      fill(grad(x,0,1279,0,[0,'#eac9bf00'],[.22,i%2?'#e4c7c842':'#f6c7a94a'],[.56,'#d4d1eb18'],[.8,'#a1e8ed37'],[1,'#cbf6ef00']),x,y,1360,2+i%3);
    }
  });
}
