import { readFile, stat } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileHash, suffixes } from './output-group.mjs';

export const isOutputHistory = task => ['completed', 'completed-with-errors'].includes(task.state);
const sha256 = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const online = async output => stat(dirname(output)).then(s => s.isDirectory(), () => false);

export async function verifyBatchOutput(task, item) {
  if (typeof item.output !== 'string' || !item.output) return 'unverifiable';
  if (!await online(item.output)) return 'offline';
  const receipt = typeof item.receipt === 'string' && await readFile(item.receipt, 'utf8')
    .then(text => JSON.parse(text)).catch(() => null);
  const parts = suffixes(task.mode);
  const hashes = receipt?.hashes ?? [receipt?.outputHash];
  if (!sha256(receipt?.inputHash) || receipt.inputHash !== item.fingerprint?.hash ||
      (task.taskVersion === 2 && (!sha256(task.recipeHash) || receipt.context !== task.recipeHash)) ||
      !Array.isArray(hashes) || hashes.length !== parts.length || !hashes.every(sha256)) return 'unverifiable';
  let missing = 0, changed = false;
  for (const [i, suffix] of parts.entries()) {
    try {
      const actual = await fileHash(item.output + suffix);
      if (actual === null) missing++;
      else if (actual !== hashes[i]) changed = true;
    } catch (error) {
      if (error.code) return await online(item.output) ? 'unverifiable' : 'offline';
      changed = true; // A non-regular entry is not an output we may replace.
    }
  }
  if (missing && !await online(item.output)) return 'offline';
  if (changed) return 'changed';
  return missing === parts.length ? 'missing' : missing ? 'incomplete' : 'verified';
}

export function batchVerification() {
  const latest = new WeakMap(), pending = new WeakMap();
  let queue = Promise.resolve();
  return {
    latest: task => latest.get(task),
    invalidate(task) { latest.delete(task); pending.delete(task); },
    verify(task) {
      if (pending.has(task)) return pending.get(task);
      const job = queue.then(async () => {
        const items = [];
        for (const item of task.items) {
          if (pending.get(task) !== job) return null;
          if (item.state === 'success') items.push({ id:item.id, status:await verifyBatchOutput(task,item) });
        }
        if (pending.get(task) !== job || !isOutputHistory(task)) return null;
        const result = { state:'checked', checkedAt:Date.now(), items };
        latest.set(task,result);
        return result;
      });
      // Read one task at a time even when several details panels are opened.
      queue = job.then(() => {}, () => {});
      pending.set(task,job);
      void job.finally(() => { if (pending.get(task) === job) pending.delete(task); }).catch(() => {});
      return job;
    },
  };
}
