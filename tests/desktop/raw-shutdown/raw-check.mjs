import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtemp,mkdir,writeFile,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import electron from 'electron';
const before=!!process.env.PARITONE_BEFORE;
const profile=await mkdtemp(join(tmpdir(),'paritone-raw-close-')),root=join(profile,'processing');
await mkdir(join(root,'media'),{recursive:true});
const ledger=JSON.stringify([{id:'kept',state:'completed',mode:'fixed',spec:{format:'png'},output:profile,items:[]}]);
const fixtures=[[join(root,'tasks.json'),ledger],[join(root,'media','a'.repeat(64)+'.bin'),'saved baseline'],[join(profile,'kept.png'),'existing export']];
for(const [f,bytes] of fixtures)await writeFile(f,bytes);
for(const mode of process.argv.includes('--smoke')?['restart']:before?['ignore']:['idle','normal','ignore','ack','helper','orphan','restart']){
 const run=spawnSync(electron,[fileURLToPath(new URL('./raw-desktop.mjs',import.meta.url))],{windowsHide:true,stdio:'inherit',env:{...process.env,TEST_PROFILE:profile,TEST_NODE:process.execPath,TEST_RAW_MODE:mode},timeout:70000});
 assert.equal(run.status,0,run.error?.message);const out=JSON.parse(await readFile(join(profile,'result-'+mode+'.json'),'utf8'));
 console.log(JSON.stringify(out));
 for(const pid of out.ids||[])assert.throws(()=>process.kill(pid,0),{code:'ESRCH'});
 for(const [f,bytes] of fixtures)assert.equal(await readFile(f,'utf8'),bytes);
 if(before)assert(out.ms>=5500);else if(['ignore','ack','helper'].includes(mode))assert(out.ms>=2900&&out.ms<5000);else assert(out.ms<(mode==='orphan'?5000:3000));
}
console.log('Verified process exit and persisted bytes:',profile);
