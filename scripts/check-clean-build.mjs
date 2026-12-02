// Runs the real production command twice without touching this checkout's outputs.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {cpSync,existsSync,mkdirSync,mkdtempSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {captureBuildInputs,verifyBuildIdentity} from './lib/build-identity.mjs';

const root=fileURLToPath(new URL('..',import.meta.url));
const stage=mkdtempSync(join(tmpdir(),'paritone-clean-build-'));
console.log('Stage:',stage);
const inputs=captureBuildInputs(root).sourceFiles;
for(const {path} of inputs){const dest=join(stage,path);mkdirSync(dirname(dest),{recursive:true});cpSync(join(root,path),dest);}
symlinkSync(join(root,'node_modules'),join(stage,'node_modules'),'junction');
for(const path of ['dist','.build','desktop/generated']) assert(!existsSync(join(stage,path)));
for(let n=1;n<=2;n++){
  execFileSync('cmd.exe',['/d','/c','npm.cmd run build'],{cwd:stage,stdio:'inherit',windowsHide:true});
  const id=verifyBuildIdentity(stage);
  assert.deepEqual(id.sourceFiles,inputs);
  console.log('Verified build',n,JSON.stringify({inputs:inputs.length,outputs:id.outputFiles.length,sha:id.sourceSha256}));
  if(n===1){
    execFileSync(process.execPath,[join(root,'tests/desktop/raw-shutdown/raw-check.mjs'),'--smoke'],{cwd:root,stdio:'inherit',windowsHide:true,env:{...process.env,PARITONE_STAGE:stage,PARITONE_BEFORE:''}});
  }
}
