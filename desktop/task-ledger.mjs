import { readFile, writeFile, mkdir, open, link, unlink } from 'node:fs/promises';
import { dirname } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { inspectGroup, releaseStages } from './output-group.mjs';
export const digest = bytes => createHash('sha256').update(bytes).digest('hex');

const safeId = id => typeof id === 'string' && /^[a-zA-Z0-9_-]+$/.test(id);
export function validTask(t) {
  const ids = new Set();
  return safeId(t?.id) && ['paused','running','completed','completed-with-errors','cancelled'].includes(t.state) &&
    ['fixed','refit'].includes(t.mode) && ['png','jpeg','tiff'].includes(t.spec?.format) && typeof t.output === 'string' &&
    Array.isArray(t.items) && t.items.every(i => safeId(i?.id) && !ids.has(i.id) && ids.add(i.id) &&
      typeof i.name === 'string' && typeof i.path === 'string' &&
      ['waiting','running','success','failed','cancelled','publishing','conflict'].includes(i.state) &&
      (i.stages === undefined || (Array.isArray(i.stages) && i.stages.length <= 3)));
}
export async function readLedger(file) {
  let raw;
  try { raw = await readFile(file); }
  catch (e) { if (e.code === 'ENOENT') return {tasks:[], error:''}; throw e; }
  let rows;
  try { rows = JSON.parse(raw.toString('utf8')); } catch { /* Preserve the original below. */ }
  const ids = new Set();
  const tasks = Array.isArray(rows) ? rows.filter(t => validTask(t) && !ids.has(t.id) && ids.add(t.id)) : [];
  if (Array.isArray(rows) && tasks.length === rows.length) return {tasks, error:''};
  const quarantine = file+'.corrupt-'+digest(raw);
  async function verifiedCopy() {
    try { if ((await readFile(quarantine)).equals(raw)) return true; }
    catch(e){ if(e.code==='ENOENT') return false; throw e; }
    throw Error('隔离副本校验失败，原文件未改动');
  }
  if (!await verifiedCopy()) {
    const tmp=file+'.'+randomUUID()+'.partial', h=await open(tmp,'wx');
    try {
      try {await h.writeFile(raw);await h.sync();} finally {await h.close();}
      try {await link(tmp,quarantine);} catch(e){if(e.code!=='EEXIST')throw e;}
      if(!await verifiedCopy())throw Error('未能保留隔离副本');
    } finally {await unlink(tmp);}
  }
  return {tasks, repaired:true, error:'任务记录含损坏条目，已保留原文件：'+quarantine};
}
export async function recoverItem(task, item, publish = false) {
  try {
    let receipt;
    if (item.receipt) {
      try { receipt = JSON.parse(await readFile(item.receipt,'utf8')); }
      catch (e) { if (e.code !== 'ENOENT' && !(e instanceof SyntaxError)) throw e; }
    }
    item.state = item.output ? await inspectGroup(task,item,receipt,publish) : 'waiting';
    item.error = '';
    if (item.state !== 'publishing' && item.stages) {
      await releaseStages(item);
      delete item.stages;
    }
  } catch (e) {
    if(e.code==='OUTPUT_OFFLINE') {task.state='paused';item.error=e.message;return 'offline';}
    if(e.code==='OUTPUT_UNAVAILABLE') {item.state='publishing';item.error=e.message;return;}
    item.state = 'conflict';
    item.error = `${e.message}。保留现有文件，可选择另存重做。`;
  }
}
export const needsRecovery = i => ['running','publishing','success'].includes(i.state) || (['waiting','failed'].includes(i.state) && !!(i.output || i.receipt));
export async function recoverTasks(tasks, publish = false) {
  for (const t of tasks) {
    if (t.state === 'running') t.state = 'paused';
    for (const i of t.items) if (needsRecovery(i))
      await recoverItem(t,i,publish);
  }
  return tasks;
}
export async function completionReceipt(file, inputHash, bytes, context) {
  await mkdir(dirname(file), {recursive:true});
  await writeFile(file, JSON.stringify({inputHash,outputHash:digest(bytes),context}),{flag:'wx'});
}
