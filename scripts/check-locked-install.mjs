import {readFileSync,existsSync} from 'node:fs';
import path from 'node:path';
const cwd=process.cwd();
export function check(root=cwd,requireRuntime=false){
  const lock=JSON.parse(readFileSync(path.join(root,'package-lock.json'))),mismatches=[];
  const permits=(set,id)=>!set||(!set.includes('!'+id)&&(!set.some(x=>!x.startsWith('!'))||set.includes(id)));
  for(const [rel,expected] of Object.entries(lock.packages)){
    if(!rel||expected.link||!permits(expected.os,process.platform)||!permits(expected.cpu,process.arch))continue;
    const manifest=path.join(root,rel,'package.json');
    if(!existsSync(manifest)){if(!expected.optional)mismatches.push(`${rel}: missing (expected ${expected.version})`);continue;}
    const v=JSON.parse(readFileSync(manifest)).version;if(v!==expected.version)mismatches.push(`${rel}: ${v} != ${expected.version}`);
  }
  const runtime=path.join(root,'node_modules/electron/dist/version'),v=lock.packages['node_modules/electron'].version;
  if(requireRuntime||existsSync(runtime)){const actual=existsSync(runtime)?readFileSync(runtime,'utf8').trim().replace(/^v/,''):'missing';if(actual!==v)mismatches.push(`Electron runtime: ${actual} != ${v}`);}
  if(mismatches.length)throw Error(`Dependency preflight failed (${mismatches.length}):\n`+mismatches.join('\n'));
}
try{check(cwd,process.argv.includes('--runtime'));console.log('Locked dependency preflight passed');}catch(e){console.error(e.message);process.exitCode=1;}
