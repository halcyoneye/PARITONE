import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import fs from 'node:fs/promises';
import {registerHooks,syncBuiltinESMExports} from 'node:module';
import {tmpdir} from 'node:os';
import {join,dirname,basename} from 'node:path';

test('task report failure preserves the old file or publishes nothing; cancel and retry work',async t=>{
  const dir=await fs.mkdtemp(join(tmpdir(),'paritone-report-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const report=join(dir,'task.json'), original='{"sentinel":true}', app=new EventEmitter();
  app.getPath=()=>dir;
  const tasks=['fixed','refit'].map(mode=>({id:mode,name:mode,mode,output:dir,spec:{format:'png'},state:'completed',items:[{id:'1',name:'one.png',path:join(dir,'one.png'),state:'success'}]}));
  await fs.mkdir(join(dir,'processing'));
  await fs.writeFile(join(dir,'processing','tasks.json'),JSON.stringify(tasks));
  let handler,canceled=false,fail='',hits=0;
  globalThis.__reportWriteTestHost={app,ipcMain:{handle:(_n,f)=>{handler=f;}},dialog:{showSaveDialog:async()=>({canceled,filePath:report})},utilityProcess:{},BrowserWindow:{fromWebContents:()=>({}),getAllWindows:()=>[]}};
  const url='data:text/javascript,'+encodeURIComponent('export const {app,ipcMain,dialog,utilityProcess,BrowserWindow}=globalThis.__reportWriteTestHost');
  const hook=registerHooks({resolve:(s,c,next)=>s==='electron'?{url,shortCircuit:true}:s==='./generated/color-engine.mjs'?{url:new URL('../src/core/color/match.ts',import.meta.url).href,shortCircuit:true}:next(s,c)});
  const write=fs.writeFile,rename=fs.rename;
  const relevant=p=>dirname(p)===dir&&(p===report||basename(p).startsWith('.paritone-'));
  fs.writeFile=async(p,b,...rest)=>{if(fail==='write'&&relevant(p)){hits++;await write(p,Buffer.from(b).subarray(0,37));throw Object.assign(Error('disk full at 37'),{code:'ENOSPC'});}return write(p,b,...rest);};
  fs.rename=async(p,d)=>{if(fail==='commit'&&d===report){hits++;throw Object.assign(Error('target occupied'),{code:'EBUSY'});}return rename(p,d);};
  syncBuiltinESMExports();
  t.after(()=>{fs.writeFile=write;fs.rename=rename;syncBuiltinESMExports();hook.deregister();delete globalThis.__reportWriteTestHost;});
  await (await import('../desktop/image-service.mjs')).installImageService().ready;
  const frame={url:'app://paritone/index.html'};const send=id=>handler({senderFrame:frame,sender:{mainFrame:frame}},{action:'batch-report',id});
  for(const mode of ['fixed','refit']){
    for(const exists of [true,false])for(const failure of ['write','commit']){
      if(exists)await write(report,original);else await fs.rm(report,{force:true});
      hits=0;fail=failure;await assert.rejects(send(mode),/disk full|target occupied/);fail='';assert.equal(hits,1);
      if(exists)assert.equal(await fs.readFile(report,'utf8'),original);else await assert.rejects(fs.stat(report),{code:'ENOENT'});
      assert.deepEqual((await fs.readdir(dir)).filter(n=>n.endsWith('.partial')),[]);
    }
    await write(report,original);canceled=true;await send(mode);assert.equal(await fs.readFile(report,'utf8'),original);canceled=false;
    await send(mode);const data=JSON.parse(await fs.readFile(report,'utf8'));assert.equal(data.id,mode);assert.equal(data.mode,mode);assert.equal(data.state,'completed');assert.deepEqual(data.items.map(i=>[i.name,i.state]),[['one.png','success']]);
  }
});
