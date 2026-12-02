const clamp = x => Math.max(0, Math.min(1, x));

export function recoil(frame, contact, span, decay=4.2) {
  const u=(frame-contact)/span;
  return u>0&&u<1 ? Math.sin(3*Math.PI*u)*Math.exp(-decay*u)*(1-u) : 0;
}

// Monotone cubic interpolation through measured positions, without velocity kicks at the knots.
export function measuredCurve(frame, keys) {
  if(frame<=keys[0][0])return keys[0].slice(1);
  const j=keys.findIndex(k=>frame<=k[0]);
  if(j<1)return keys.at(-1).slice(1);
  const a=keys[j-1],b=keys[j],dt=b[0]-a[0],u=(frame-a[0])/dt;
  const tangent=(l,r)=>l*r<=0?0:2*l*r/(l+r);
  return a.slice(1).map((v,k)=>{
    k++;const d=(b[k]-v)/dt, l=keys[j-2],r=keys[j+1];
    const m0=l?tangent((v-l[k])/(a[0]-l[0]),d):0;
    const m1=r?tangent(d,(r[k]-b[k])/(r[0]-b[0])):0;
    return v+(b[k]-v)*u*u*(3-2*u)+dt*u*(1-u)*((1-u)*m0-u*m1);
  });
}

// Integrate two edge pulses and a positive cruise speed.
export function travel(u, depth=.68) {
  u=clamp(u);
  const k=6.6, peak=-Math.expm1(-k), bias=(1-depth)*.85;
  return (bias*u+depth*(-Math.expm1(-k*u)+Math.exp(k*(u-1))-Math.exp(-k))/k)/(bias+2*depth*peak/k);
}

export const beats12=[[0,52,.27],[52,101,.28],[101,145,.29],[289,357,.20],[357,391,.26],
  [391,466,.26],[466,535,.29],[679,733,.22],[733,792,.25],[792,835,.14],
  [835,889,.24],[889,942,.26],[942,978,.27],[1087,1104,.18],
  [1104,1113,.14],[1113,1124,.14],[1124,1146,.18],[1146,1201,.25]];
export const beats17=[[4.72,6.76,.23],[6.76,8.28,.18],[8.28,8.65,.13],
  [15.88,16.69,.25],[16.69,17.13,.23],[17.13,18.32,.28],
  [29.4,31.04,.18],[31.04,32.55,.22],[32.55,33.72,.17],
  [35,35.83,.20],[35.83,37.6,.28],[40.24,41.84,.19]];
export const spans12=[[0,5.80],[11.56,16.04],[15.64,21.40],[27.20,39.12],[43.52,48.04]];
export const spans17=[[4.72,8.65],[15.88,18.32],[29.4,33.72],[35,37.6],[40.24,41.84]];
export const nativeFrames=spans=>spans.flatMap(([a,b])=>Array.from({length:Math.round(60*b)-Math.round(60*a)},(_,i)=>Math.round(60*a)+i));
export function sourceMoment(t, beats) {
  const beat=beats.find(([a,b])=>a<=t&&t<b);
  if (!beat) return t;
  const [a,b,d]=beat;
  return a+(b-a)*travel((t-a)/(b-a),d);
}

export const cadence12=new URLSearchParams(globalThis.location?.search).has('cadence');
export function gesture(f,a,b){return cadence12?travel((f-a)/(b-a),.71):0;}

// Invert the editor camera clock: the Electron take plays at its own 60 Hz.
export function themeTake(f){
  let lo=733,hi=792;
  for(let i=0;i<17;i++){
    const mid=(lo+hi)/2;
    if(sourceMoment(mid,beats12)<f)lo=mid;else hi=mid;
  }
  return 'desktop/home-continuous-v1/f'+String(Math.max(0,Math.min(143,Math.round((lo+hi)*1.2)-1760))).padStart(3,'0');
}
