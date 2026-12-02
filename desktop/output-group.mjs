import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { link, lstat, stat, open, unlink } from 'node:fs/promises';
import { dirname, join } from 'node:path';

export const suffixes = mode => mode === 'refit' ? ['', '.cube', '.json'] : [''];
const stagePath = (output, token) => join(dirname(output), `.paritone-${token}.partial`);
const validToken = token => typeof token === 'string' && /^[a-f\d-]{36}$/.test(token);

// Exclusive reservation belongs to the host, not to the lifetime of its worker.
export async function reserveStage(output) {
  const token = randomUUID(), path = stagePath(output, token);
  const handle = await open(path, 'wx', 0o600);
  try {
    const { dev, ino } = await handle.stat({ bigint:true });
    return { token, dev:String(dev), ino:String(ino) };
  } finally { await handle.close(); }
}
export async function ownedStage(output, stage) {
  if (!validToken(stage?.token)) return null;
  const path = stagePath(output,stage.token);
  try {
    const s = await lstat(path,{bigint:true});
    return s.isFile() && s.ino !== 0n && String(s.dev) === stage.dev && String(s.ino) === stage.ino ? path : null;
  } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
}
export async function releaseStages(item) {
  for (const stage of item.stages ?? []) {
    const path = await ownedStage(item.output,stage);
    if (path) await unlink(path);
  }
}
export async function fileHash(path) {
  try {
    if (!(await lstat(path)).isFile()) throw Error('不是普通文件：'+path);
    const h = createHash('sha256');
    for await (const chunk of createReadStream(path)) h.update(chunk);
    return h.digest('hex');
  } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
}

export async function checkOutputDirectory(directory) {
  const target=join(directory,'.paritone-probe-'+randomUUID()), dest=target+'.link';
  let stage,linked=false;
  try {
    stage=await reserveStage(target);
    const source=await ownedStage(target,stage);
    if(!source)throw Error('此目录无法验证临时文件身份，请选择其他输出目录');
    await link(source,dest);linked=true;
    const s=await lstat(dest,{bigint:true});
    if(String(s.dev)!==stage.dev || String(s.ino)!==stage.ino)throw Error('此目录不支持安全发布，请选择其他输出目录');
  } catch(e) {
    const label={ENOSPC:'输出磁盘空间不足',EACCES:'输出目录权限不足',EROFS:'输出目录只读',EEXIST:'目标名称已存在',ENOENT:'输出目录不存在',EPERM:'目录拒绝创建文件或硬链接',ENOTSUP:'输出目录不支持硬链接',EOPNOTSUPP:'输出目录不支持硬链接',ENOSYS:'输出目录不支持硬链接'}[e.code];
    throw Error((label??e.message)+'；请选择支持安全发布的可写目录');
  } finally {
    if(linked){const s=await lstat(dest,{bigint:true}).catch(()=>null);if(s && String(s.ino)===stage.ino && String(s.dev)===stage.dev)await unlink(dest);}
    if(stage)await releaseStages({output:target,stages:[stage]});
  }
}

// Never unlink a published name. Complete interrupted groups only with verified
// stages and no-replace links; never infer ownership from a filename alone.
export async function inspectGroup(task, item, receipt, publish) {
  const requireDirectory = async () => {
    try { if (!(await stat(dirname(item.output))).isDirectory()) throw Error('不是目录'); }
    catch (e) { throw Object.assign(Error('输出目录暂不可用：'+e.message),{code:'OUTPUT_OFFLINE'}); }
  };
  await requireDirectory();
  const parts = suffixes(task.mode), expected = receipt?.hashes ?? [receipt?.outputHash];
  const matches = typeof receipt?.inputHash === 'string' && receipt.inputHash === item.fingerprint?.hash &&
    (task.taskVersion !== 2 || (!!task.recipeHash && receipt.context === task.recipeHash));
  const missing = [], present = [];
  for (const [n,suffix] of parts.entries()) {
    const dest = item.output + suffix, actual = await fileHash(dest);
    if (actual === null) { missing.push(n); continue; }
    if (!matches || actual !== expected[n]) throw Error('输出已改变或无法核验：'+dest);
    present.push(n);
  }
  if (!missing.length) return 'success';
  const staged = [];
  for (const n of missing) {
    const path = await ownedStage(item.output,item.stages?.[n]);
    if (path && matches && expected[n] && await fileHash(path) !== expected[n])
      throw Error('暂存输出内容已改变，已保留文件：'+path);
    if (!matches || !expected[n] || !path) {
      if (!present.length) { await requireDirectory(); return 'waiting'; }
      throw Error('输出组不完整，已保留现存文件：'+item.output);
    }
    staged.push([path,item.output + parts[n]]);
  }
  if (!publish) return 'publishing';
  for (const [from,to] of staged) {
    try {await link(from,to);} catch(e){
      if(e.code==='EEXIST')throw e;
      throw Object.assign(Error('输出发布失败，已保留暂存文件：'+e.message),{code:'OUTPUT_UNAVAILABLE'});
    }
  }
  return 'success';
}
