import test from 'node:test';
import assert from 'node:assert/strict';
import {matchImages} from '../src/core/color/match.ts';
const frame=rgb=>({width:40,height:40,data:Uint8Array.from({length:4800},(_,i)=>rgb[i%3]+(Math.floor(i/3)%9)-4)});
const source=frame([185,130,115]),weak=frame([58,149,182]);
for(const [intent,matched,maxShift,minGain,maxGain] of [['natural',false,4,.9,1.1],['natural',true,12,.85,1.15],['palette',false,8,.8,1.12],['palette',true,15,.75,1.2]]){
  test('fitted skin-band model: '+intent+', matched='+matched,()=>{
    const fit=matchImages(source,matched?source:weak,{intent});
    assert.deepEqual(fit.parameters.skinPolicy,{version:1,intent,matched,maxShift,minGain,maxGain});
  });
}
