import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { realpathSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { captureBuildInputs, writeBuildIdentity } from './lib/build-identity.mjs';

try {
  const root=realpathSync(fileURLToPath(new URL('..',import.meta.url)));
  assert.equal(realpathSync(process.cwd()),root,'Run the build from this checkout');
  const baseline=captureBuildInputs(root);
  const started = performance.now(), stages = [];
  // The desktop sources import the generated engine, including on the first build.
  for(const [entry,...args] of [['node_modules/typescript/bin/tsc'],['scripts/build-processing.mjs'],['node_modules/typescript/bin/tsc','-p','tsconfig.desktop.json'],['node_modules/vite/bin/vite.js','build'],['scripts/check-entry-budget.mjs'],['scripts/build-raw.mjs'],['scripts/build-filmcraft.mjs'],['scripts/build-window-caption.mjs']]) {
    const start = performance.now();
    await new Promise((accept,reject)=>{
      const child=spawn(process.execPath,[entry,...args],
        {cwd:root,stdio:'inherit',windowsHide:true});
      child.on('error',reject);
      child.on('exit',(code,signal)=>code===0?accept():reject(new Error(`${entry} failed (${code ?? signal})`)));
    });
    stages.push({entry, elapsedMs: Math.round(performance.now()-start)});
    console.log(entry + ': ' + stages.at(-1).elapsedMs + ' ms');
  }
  const report=writeBuildIdentity(root,baseline);
  mkdirSync(join(root,'.build'),{recursive:true});
  writeFileSync(join(root,'.build','build-timings.json'),JSON.stringify({ sourceSha256:report.sourceSha256, stages, elapsedMs:Math.round(performance.now()-started) },null,2));
  console.log(`Build identity recorded: ${report.sourceSha256} (${report.sourceFiles.length} inputs)`);
} catch(error) {
  console.error('FAIL production build:',error.message);
  process.exitCode=1;
}
