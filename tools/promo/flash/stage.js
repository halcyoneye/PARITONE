const W=1920,H=1080;
export function createStage(w,h){
 const surface=document.createElement('canvas');surface.width=w;surface.height=h;
 const gl=surface.getContext('webgl',{alpha:true,antialias:true,preserveDrawingBuffer:true,premultipliedAlpha:false});
 if(!gl)throw Error('WebGL not available');
 function shader(type,code){const s=gl.createShader(type);gl.shaderSource(s,code);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s}
 function program(v,f,uniforms){const p=gl.createProgram();gl.attachShader(p,shader(gl.VERTEX_SHADER,v));gl.attachShader(p,shader(gl.FRAGMENT_SHADER,f));gl.bindAttribLocation(p,0,'point');gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));return {p,u:Object.fromEntries(uniforms.map(s=>[s,gl.getUniformLocation(p,s)]))}}
 const light=program('attribute vec2 point; varying vec2 uv; void main(){uv=point;gl_Position=vec4(point.x*2.-1.,1.-point.y*2.,0.,1.);}',
 `precision highp float; varying vec2 uv; uniform float t; uniform float wash; uniform float sway;
 float lobe(vec2 p,vec2 o,vec2 s){vec2 d=(p-o)/s;return exp(-dot(d,d));}
 void main(){
  vec2 p=uv;
  float v=t*.88+.13*sin(t*.44);
  float a=.23+.22*sin(v*.84+sway), b=.40+.24*sin(v*1.11+sway+2.8), c=.88+.24*sin(v*.98+sway);
  float wa=1.26*lobe(p,vec2(a,.984-.035*sin(v+sway)),vec2(.36,.264));
  float wb=.86*lobe(p,vec2(b,1.023+.040*sin(v*1.17)),vec2(.33,.251));
  float wc=1.09*lobe(p,vec2(c,1.00-.025*cos(v*1.37)),vec2(.38,.281));
  float power=wa+wb+wc;
  vec3 hue=(wa*vec3(1.,.971,.899)+wb*vec3(.834,.677,1.)+wc*vec3(.704,.973,1.))/(power+.00001);
  float level=1.-exp(-2.73*pow(power,1.25));
  vec3 s=vec3(.006,.005,.009)+hue*level;
  vec3 paper=mix(vec3(.959,.966,.986),vec3(.997,.987,.999),.51+.49*sin(p.x*4.2+t));
  paper-=vec3(.00,.018,.009)*lobe(p,vec2(.62,.29),vec2(.49,.49));
  s=mix(s,paper,wash);
  float noise=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453);s+=(noise-.5)*.006;
  gl_FragColor=vec4(s,1.);
 }`, ['t','wash','sway']);
 const image=program(
 'attribute vec2 point; varying vec2 uv; uniform vec4 rect; uniform vec3 rot; uniform float curl; uniform float zoom; void main(){vec2 loc=point-.5; float cx=cos(rot.x),sx=sin(rot.x),cy=cos(rot.y),sy=sin(rot.y),cz=cos(rot.z),sz=sin(rot.z); vec3 p=vec3(loc*rect.zw,curl*(loc.x*loc.x-.14)); p=vec3(p.x,cx*p.y-sx*p.z,sx*p.y+cx*p.z); p=vec3(cy*p.x+sy*p.z,p.y,-sy*p.x+cy*p.z); p=vec3(cz*p.x-sz*p.y,sz*p.x+cz*p.y,p.z); float z=1.-p.z/1620.; vec2 q=vec2(rect.x*2./1920.-1.,1.-rect.y*2./1080.); vec2 off=vec2(p.x/960.,p.y/-540.)*zoom; gl_Position=vec4(q*z+off,0.,z);uv=point;}',
 'precision highp float; varying vec2 uv; uniform sampler2D tex; uniform vec2 sz; uniform vec4 crop; uniform vec2 fx; uniform float rad; void main(){vec2 p=uv*sz;vec2 q=abs(p-sz*.5)-(sz*.5-rad);float d=length(max(q,0.))+min(max(q.x,q.y),0.)-rad; float a=1.-smoothstep(-1.25,1.25,d); vec2 v=crop.xy+uv*crop.zw; vec4 color=texture2D(tex,v); float m=clamp(1.-fx.x*.29,0.,1.);color.rgb=clamp(color.rgb*m+vec3(.63,.59,.73)*fx.x*.14,0.,1.); float shine=pow(max(0.,1.-abs(uv.x-fx.y)*3.3),4.)*.36*step(-1.,fx.y); color.rgb=mix(color.rgb,vec3(.97,.93,1.),shine);gl_FragColor=vec4(color.rgb,a*color.a);}',
 ['rect','rot','curl','zoom','tex','sz','crop','fx','rad']);
 function mesh(n,m){const xy=[];for(let j=0;j<m;j++)for(let i=0;i<n;i++){const x=i/n,y=j/m,r=(i+1)/n,b=(j+1)/m;xy.push(x,y,r,y,r,b,x,y,r,b,x,b)}const v=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,v);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(xy),gl.STATIC_DRAW);return [v,xy.length/2]}
 const flat=mesh(1,1),plane=mesh(24,12);
 gl.viewport(0,0,w,h);gl.enableVertexAttribArray(0);
 function use(m,p){gl.useProgram(p.p);gl.bindBuffer(gl.ARRAY_BUFFER,m[0]);gl.vertexAttribPointer(0,2,gl.FLOAT,false,0,0)}
 const textures=new Map();
 function texture(bitmap,update){let slot=textures.get(bitmap);if(!slot){slot=gl.createTexture();textures.set(bitmap,slot);update=true}gl.bindTexture(gl.TEXTURE_2D,slot);if(update){gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,bitmap);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE)}return slot}
 return {
  background(t,wash=0,sway=0){use(flat,light);gl.uniform1f(light.u.t,t);gl.uniform1f(light.u.wash,wash);gl.uniform1f(light.u.sway,sway);gl.drawArrays(gl.TRIANGLES,0,flat[1]);return surface},
  project(bitmap,x,y,w,h,{rx=0,ry=0,rz=0,curl=0,zoom=1,rad=12,fx=0,shine=-2,crop=[0,0,1,1],update=false}={}){
   gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);use(plane,image);gl.activeTexture(gl.TEXTURE0);texture(bitmap,update);const u=image.u;
   gl.uniform1i(u.tex,0);gl.uniform4f(u.rect,x,y,w,h);gl.uniform2f(u.sz,w,h);gl.uniform4f(u.crop,...crop);gl.uniform3f(u.rot,rx,ry,rz);gl.uniform1f(u.curl,curl);gl.uniform1f(u.zoom,zoom);gl.uniform1f(u.rad,rad);gl.uniform2f(u.fx,fx,shine);gl.drawArrays(gl.TRIANGLES,0,plane[1]);return surface;
  }
 };
}
