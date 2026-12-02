import {createReadStream} from 'node:fs';
import {open,unlink} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import {join} from 'node:path';

// The original path may be rewritten between fit and render. Only workers read this copy.
export async function freezeInput(root,source,expected,check,reason='源照片已更改，请重新选择原文件') {
  const path=join(root,`batch-input-${randomUUID()}.partial`);
  const handle=await open(path,'wx',0o600),digest=createHash('sha256');
  let size=0;
  const close=()=>unlink(path);
  try {
    try {
      for await(const bytes of createReadStream(source)) {
        check();size+=bytes.length;
        if(size>512*1024**2)throw Error('照片超过 512 MiB 限制');
        await handle.writeFile(bytes);digest.update(bytes);
      }
    } finally { await handle.close(); }
    check();const hash=digest.digest('hex');
    if(expected && expected!==hash)throw Error(reason);
    return {path,hash,size,close};
  } catch(error){await close();throw error;}
}
