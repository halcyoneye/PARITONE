import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { taskStore } from "../desktop/task-store.mjs";
test("progress replays committed revisions only; legacy bytes and immutable recipe survive", async () => {
  const dir = await mkdtemp(join(tmpdir(), "paritone-replay-"));
  const items = Array.from({ length: 6 }, (_, n) => ({
    id: "i" + n,
    name: "input",
    path: "input",
    state: "waiting",
  }));
  const task = {
    id: "t",
    mode: "fixed",
    spec: { format: "png" },
    state: "paused",
    output: dir,
    cube: "x".repeat(970460),
    items,
  };
  const original = JSON.stringify([task]);
  await writeFile(join(dir, "tasks.json"), original);
  let bytes = 0;
  const store = taskStore(dir, { published: (f, b) => (bytes += b) });
  assert.deepEqual((await store.load()).tasks, [task]);
  await store.save(task);
  task.state = "running";
  await store.save(task);
  for (const i of items) {
    i.state = "running";
    await store.save(task, [i]);
    i.receipt = "proof";
    await store.save(task, [i]);
    i.state = "success";
    await store.save(task, [i]);
  }
  task.state = "completed";
  await store.save(task);
  await store.drain();
  assert(bytes < 3 * 1024 ** 2);
  const [sub] = await readdir(join(dir, "tasks-v2"));
  await writeFile(join(dir, "tasks-v2", sub, "interrupted.partial"), "{");
  assert.deepEqual((await taskStore(dir).load()).tasks, [task]);
  assert.equal(await readFile(join(dir, "tasks.json"), "utf8"), original);
  await writeFile(join(dir, "tasks-v2", sub, "000000000030.json"), "{}");
  const isolated=await taskStore(dir).load();
  assert.match(isolated.error,/进度缺失/);assert.deepEqual(isolated.tasks,[]);assert.equal(isolated.issues.length,1);
});
