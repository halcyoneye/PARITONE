import { utilityProcess } from 'electron';
import { fileURLToPath } from 'node:url';
import { rawExecutable } from './raw-service.mjs';
import { ownRawJob } from './raw-job.mjs';

export function createRawWorker(root, onProgress) {
  const queue = [];
  let active, child, closing, owned, changed;
  let closed = false;
  const reason = 'RAW_CANCELLED: 显影已取消';
  const workerPath = fileURLToPath(new URL('./raw-worker.mjs', import.meta.url));
  function disconnected(worker, error) {
    if (child !== worker) return;
    child = null;
    if (active) active.reject(error);
    active = null;
    if (closed) changed?.();
    else { owned?.close(); owned = undefined; start(); }
  }
  function start() {
    if (closed || active || !queue.length) return;
    if (!child) {
      try {
        owned = ownRawJob();
        child = utilityProcess.fork(workerPath, [root, rawExecutable(), owned.name], { serviceName: 'PARITONE RAW' });
      } catch (error) { owned?.close(); owned = undefined; for (const task of queue.splice(0)) task.reject(error); return; }
      const worker = child;
      worker.on('message', (result) => {
        if (worker !== child) return;
        if (closed) return;
        if (!active || active.message.id !== result.id) return;
        if (result.progress) { if (!active.cancelled) onProgress(result.id, result.progress); return; }
        const task = active;
        active = null;
        if (task.cancelled || !result.ok) task.reject(new Error(task.cancelled ? reason : result.error));
        else task.resolve(result.value);
        start();
      });
      worker.on('exit', () => disconnected(worker, new Error('RAW_COMPONENT: 显影工作进程已退出')));
      worker.on('error', () => { worker.kill(); });
    }
    active = queue.shift();
    child.postMessage(active.message);
  }
  return {
    get busy() { return !!active || queue.length > 0; },
    run(message, interactive = true) {
      return new Promise((resolve, reject) => {
        if (closed) { reject(new Error(reason)); return; }
        const entry = { message, resolve, reject, cancelled: false };
        const index = interactive ? queue.findIndex(task => !task.interactive) : -1;
        if (index >= 0) queue.splice(index, 0, { ...entry, interactive });
        else queue.push({ ...entry, interactive });
        start();
      });
    },
    cancel(id) {
      for (let i = queue.length - 1; i >= 0; i--) {
        if (queue[i].message.id === id) queue.splice(i, 1)[0].reject(new Error(reason));
      }
      if (active?.message.id === id && !active.cancelled) {
        active.cancelled = true;
        child?.postMessage({ action: 'cancel', id });
      }
    },
    close() {
      if (closing) return closing;
      closed = true;
      for (const task of queue.splice(0)) task.reject(new Error(reason));
      if (active) { active.reject(new Error(reason)); active = null; }
      closing = new Promise((resolve,reject) => {
        if (!child) { resolve(undefined); return; }
        const worker = child, job = owned;
        const started = performance.now();
        let timer, forced = false;
        const finish = (error = undefined) => {
          clearTimeout(timer); changed = undefined; owned = undefined;
          job.close();
          if (error) reject(error); else resolve({forced});
        };
        const inspect = () => {
          clearTimeout(timer);
          try {
            if (!child && job.active() === 0) { finish(); return; }
            const elapsed = performance.now() - started;
            if (!forced && elapsed >= 3000) {
              forced = true;
              job.terminate();
              // Also covers shutdown before the utility joins the job.
              if (child === worker) worker.kill();
            }
            if (elapsed >= 5000) { finish(new Error('RAW_COMPONENT: 无法确认显影进程组已退出')); return; }
            timer = setTimeout(inspect, Math.min(40, (forced ? 5000 : 3000) - elapsed));
          } catch (error) { finish(error); }
        };
        changed = inspect;
        try { worker.postMessage({action:'close'}); } catch { /* bounded shutdown still owns the process */ }
        inspect();
      });
      return closing;
    },
  };
}
