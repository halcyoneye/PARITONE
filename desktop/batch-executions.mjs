import { randomUUID } from "node:crypto";

// Transition and publish use the same per-task queue. Workers never own publication.
export function batchExecutions() {
  const tails = new Map(),
    runs = new Map(),
    owners = new Map();
  function serial(task, action) {
    const job = (tails.get(task) ?? Promise.resolve()).then(action);
    const tail = job.catch(() => {});
    tails.set(task, tail);
    return job.finally(() => {
      if (tails.get(task) === tail) tails.delete(task);
    });
  }
  function begin(task, lease) {
    if (runs.has(task)) throw Error("任务仍在运行");
    const run = { id: randomUUID(), lease };
    runs.set(task, run);
    owners.set(run.id, task.id);
    return run;
  }
  async function end(task) {
    const run = runs.get(task);
    if (run) {
      runs.delete(task);
      owners.delete(run.id);
      await run.lease?.close();
    }
  }
  function requireRun(task, run) {
    if (!run || runs.get(task) !== run) throw Error("任务已取消");
  }
  return {
    begin,
    end,
    serial,
    requireRun,
    get: (task) => runs.get(task),
    owner: (id) => owners.get(id) ?? id,
    drain: () => Promise.all([...tails.values()]),
    close: () => Promise.all([...runs.keys()].map(end)),
  };
}
