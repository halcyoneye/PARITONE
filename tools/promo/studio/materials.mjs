import {createReadStream} from 'node:fs';
import {readFile,stat} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
export async function verifyMaterials(root, includeMasters=false){
 const manifest=JSON.parse(await readFile(new URL('./materials.json',import.meta.url),'utf8'));
 for(const row of manifest.files){
   if(!includeMasters && row.role==='conform')continue;
   const path=resolve(root,row.path);
   if((await stat(path)).size!==row.bytes)throw Error('Material size changed: '+path);
   const hash=createHash('sha256');for await(const chunk of createReadStream(path))hash.update(chunk);
   if(hash.digest('hex')!==row.sha256)throw Error('Material hash changed: '+path);
 }
 return root;
}
