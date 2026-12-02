import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ENGINE_VERSION,PROJECT_SCHEMA,DATABASE_VERSION} from '../src/core/project-repository.ts';
import {identityLut,toCube} from '../src/core/color/match.ts';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sharp from 'sharp';
import {deflateSync,crc32} from 'node:zlib';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {build} from 'esbuild';
test('published version descriptions match runtime fields separately',()=>{
  const text=readFileSync(new URL('../README.md',import.meta.url),'utf8');
  const cube=toCube(identityLut(2)).match(/PARITONE_CUBE_VERSION (\d+)/)[1];
  for (const [label,value] of [['数据库版本',DATABASE_VERSION],['项目结构版本',PROJECT_SCHEMA],['Cube 格式版本',cube],['PARITONE 仿色引擎版本',ENGINE_VERSION]])assert.match(text,new RegExp(label+' '+value+'(?![0-9])'));
});
test('8-bit PNG render preserves alpha and identity RGB; damaged PNG profiles refuse import',async t=>{
  // Run the actual desktop renderer even in a fresh checkout with no generated engine.
  const dir=await mkdtemp(join(tmpdir(),'pt-png-reg-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const root=new URL('..',import.meta.url);const bundle=join(dir,'render.mjs');
  await build({entryPoints:[fileURLToPath(new URL('desktop/image-processing.mjs',root))],bundle:true,platform:'node',format:'esm',outfile:bundle,plugins:[{name:'local-runtime',setup(b){
    b.onResolve({filter:/^sharp$/},()=>({path:import.meta.resolve('sharp'),external:true}));
    b.onResolve({filter:/generated\/color-engine\.mjs$/},()=>({path:fileURLToPath(new URL('src/core/color/match.ts',root))}));
  }}]});
  const {render,inspect}=await import(pathToFileURL(bundle));const codes=[0,1,127,128,254,255],src=Buffer.alloc(256*6*4);
  for(let x=0;x<256;x++)for(let y=0;y<6;y++)src.set([x,255-x,(x*17)%256,codes[y]],(y*256+x)*4);
  const file=join(dir,'ramp.png');await sharp(src,{raw:{width:256,height:6,channels:4}}).png().toFile(file);
  for(const flip of [false,true]){const lut=identityLut(2);if(flip)for(let i=0;i<lut.data.length;i+=3)lut.data[i]=1-lut.data[i];const q=await render(file,toCube(lut),{format:'png'});const actual=await sharp(q.bytes).raw().toBuffer();for(let i=0;i<src.length;i++)assert.equal(actual[i],flip&&i%4===0?255-src[i]:src[i]);}
  const plain=await readFile(file);const data=Buffer.concat([Buffer.from('qa\0\0'),deflateSync(Buffer.from('bad audit profile'))]);const tag=Buffer.concat([Buffer.from('iCCP'),data]),len=Buffer.alloc(4),crc=Buffer.alloc(4);len.writeUInt32BE(data.length);crc.writeUInt32BE(crc32(tag));const bad=join(dir,'bad.png');await writeFile(bad,Buffer.concat([plain.subarray(0,33),len,tag,crc,plain.subarray(33)]));await assert.rejects(inspect(bad),/ICC 配置损坏/);
});
