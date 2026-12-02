import test from 'node:test';
import assert from 'node:assert/strict';
import {writeFile,readFile,mkdtemp,readdir,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {freezeInput} from '../desktop/batch-input.mjs';
import {checkOutputDirectory} from '../desktop/output-group.mjs';
import {DATABASE_VERSION} from '../src/core/project-repository.ts';
import {build} from 'esbuild';
import {RAW_DEFAULTS} from '../desktop/raw-settings.mjs';
import {registerHooks} from 'node:module';
import {verifyMaterials} from '../tools/promo/studio/materials.mjs';
import {spawnSync} from 'node:child_process';
test('Windows packaging invokes the actual identity verifier, including paths with spaces', {skip:process.platform!=='win32'},async()=>{
 const script=await readFile(new URL('../scripts/pack-desktop.ps1',import.meta.url),'utf8');
 const line=script.split(/\r?\n/).findLast(l=>l.startsWith('node '));assert.ok(line);
 const temp=await mkdtemp(join(tmpdir(),'paritone verifier '));
 const source=`$PSScriptRoot='${process.cwd().replaceAll("'","''")}\\scripts'\nSet-Location -LiteralPath '${temp.replaceAll("'","''")}'\n${line}\nexit $LASTEXITCODE`;
 const r=spawnSync('powershell.exe',['-NoProfile','-EncodedCommand',Buffer.from(source,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true});
 assert.notEqual(r.status,0);assert.match(r.stderr,/Build provenance missing/);
});
test('preflight distinguishes unsupported links, permission, disk full and collisions without touching neighbours',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'publish-fault-'));await writeFile(join(dir,'keep'),'untouched');
 const mock='data:text/javascript,'+encodeURIComponent(`export * from 'node:fs/promises';export async function link(){throw Object.assign(Error('injected'),{code:globalThis.__linkFailure});}`);
 const hook=registerHooks({resolve:(s,c,next)=>s==='node:fs/promises'&&c.parentURL?.includes('output-group.mjs?probe')?{url:mock,shortCircuit:true}:next(s,c)});
 try{const {checkOutputDirectory}=await import('../desktop/output-group.mjs?probe');for(const [code,msg] of [['ENOTSUP',/不支持硬链接/],['EACCES',/权限不足/],['ENOSPC',/磁盘空间不足/],['EEXIST',/名称已存在/]]){
   globalThis.__linkFailure=code;await assert.rejects(checkOutputDirectory(dir),msg);assert.deepEqual(await readdir(dir),['keep']);
 }assert.equal(await readFile(join(dir,'keep'),'utf8'),'untouched');}finally{hook.deregister();delete globalThis.__linkFailure;}
});
test('promo preflight rejects missing and same-length substituted assets',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'materials-fault-'));const manifest=JSON.parse(await readFile(new URL('../tools/promo/studio/materials.json',import.meta.url)));
 const first=manifest.files.find(x=>x.role==='render');const path=join(dir,first.path);
 await assert.rejects(verifyMaterials(dir),e=>e.code==='ENOENT'&&e.path===path);
 await mkdir(join(path,'..'),{recursive:true});await writeFile(path,Buffer.alloc(first.bytes));await assert.rejects(verifyMaterials(dir),/Material hash changed/);
});
test('snapshot owns independent bytes; changed and cancelled inputs never leave a partial',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'batch-freeze-')),path=join(dir,'original');await writeFile(path,'red');
 const red=createHash('sha256').update('red').digest('hex'),s=await freezeInput(dir,path,red,()=>{});
 await writeFile(path,'blue');assert.equal(await readFile(s.path,'utf8'),'red');assert.equal(s.hash,red);await s.close();
 await assert.rejects(freezeInput(dir,path,red,()=>{}),/更改/);
 await assert.rejects(freezeInput(dir,path,null,()=>{throw Error('cancelled');}),/cancelled/);
 assert.deepEqual(await readdir(dir),['original']);await checkOutputDirectory(dir);assert.deepEqual(await readdir(dir),['original']);
 await assert.rejects(checkOutputDirectory(join(dir,'missing')),/目录不存在/);
});
test('documented database version matches the active open version',async()=>assert.match(await readFile(new URL('../README.md',import.meta.url),'utf8'),new RegExp('数据库版本 '+DATABASE_VERSION+'、项目结构版本 3')));
test('RAW history commits only on success; an obsolete undo cannot overwrite the replacement session',async()=>{
 const src=await build({entryPoints:['src/paritone/session.ts'],bundle:true,format:'esm',write:false});
 let fail=false,gate;
 globalThis.window={setTimeout,paritoneDesktopHost:{image:async r=>{
   if(r.action==='cancel')return true;if(gate)await gate;if(fail)throw 'temporary decoder error';
   return {width:1,height:1,preview:new Uint8Array(4),pixels:{width:1,height:1,data:new Uint8Array(3)},mediaId:'test',developedMediaId:'test-dev',baselineBytes:new Uint8Array([r.settings?.exposure??0]),raw:{settings:r.settings??RAW_DEFAULTS}};
 }}};
 const {MatchSession}=await import('data:text/javascript;base64,'+Buffer.from(src.outputFiles[0].contents).toString('base64'));
 const s=new MatchSession(false);await s.import('source',new Blob(['test']),'raw.dng');await s.developRaw('source',{...RAW_DEFAULTS,exposure:1});
 const check=(u,r,e)=>{assert.equal(s.canUndo,u);assert.equal(s.canRedo,r);assert.equal(s.state.source.raw.settings.exposure,e);};
 fail=true;assert.equal(await s.undo(),false);check(true,false,1);
 fail=false;assert.equal(await s.undo(),true);check(false,true,0);
 fail=true;assert.equal(await s.redo(),false);check(false,true,0);
 fail=false;assert.equal(await s.redo(),true);check(true,false,1);
 let release;gate=new Promise(r=>release=r);const pending=s.undo();assert.equal(await s.undo(),false);s.cancel();release();assert.equal(await pending,false);check(true,false,1);
 gate=new Promise(r=>release=r);const obsolete=s.undo();s.reset();release();assert.equal(await obsolete,false);assert.equal(s.state.source,null);assert.equal(s.canRedo,false);
});
test('RAW variant failure, cancellation, no-op and repeated application preserve history',async()=>{
 const src=await build({entryPoints:['src/paritone/session.ts'],bundle:true,format:'esm',write:false});
 let fault=false,gate;globalThis.window={setTimeout,paritoneDesktopHost:{image:async r=>{
   if(r.action==='cancel')return true;if(gate)await gate;if(fault)throw 'variant decode failure';
   return {width:1,height:1,preview:new Uint8Array(4),pixels:{width:1,height:1,data:new Uint8Array(3)},mediaId:'test',baselineBytes:new Uint8Array([r.settings?.exposure??0]),raw:{settings:r.settings??RAW_DEFAULTS}};
 }}};
 const {MatchSession}=await import('data:text/javascript;base64,'+Buffer.from(src.outputFiles[0].contents).toString('base64'));
 const s=new MatchSession(false);await s.import('source',new Blob(['sample']),'raw.dng');await s.developRaw('source',{...RAW_DEFAULTS,exposure:1});s.saveVariant('A');await s.undo();
 const original=s.state.source;fault=true;const outcome=await s.useVariant('A');while(s.state.loading.source)await new Promise(r=>setImmediate(r));assert.equal(s.canRedo,true);assert.equal(s.canUndo,false);assert.equal(s.state.source,original);assert.equal(outcome,'failed');
 fault=false;let release;gate=new Promise(r=>release=r);const pending=s.useVariant('A');assert.equal(await s.useVariant('A'),'busy');s.cancel();release();assert.equal(await pending,'cancelled');assert.equal(s.canRedo,true);assert.equal(s.state.source,original);
 gate=null;assert.equal(await s.useVariant('A'),'applied');assert.equal(await s.useVariant('A'),'unchanged');assert.equal(await s.undo(),true);assert.equal(s.state.source.raw.settings.exposure,0);assert.equal(s.canUndo,false);
 gate=new Promise(r=>release=r);const obsolete=s.useVariant('A');s.reset();release();assert.equal(await obsolete,'cancelled');assert.equal(s.state.source,null);
});
