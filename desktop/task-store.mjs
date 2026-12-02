import {
  mkdir,
  open,
  rename,
  readFile,
  readdir,
  unlink,
} from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import { join } from "node:path";
import { readLedger, validTask } from "./task-ledger.mjs";

const key = (id) => createHash("sha256").update(id).digest("hex");
const fileName = (n) => String(n).padStart(12, "0") + ".json";
async function atomic(file, text) {
  const tmp = file + "." + randomUUID() + ".partial",
    h = await open(tmp, "wx");
  try {
    try {
      await h.writeFile(text);
      await h.sync();
    } finally {
      await h.close();
    }
    await rename(tmp, file);
  } finally {
    await unlink(tmp).catch((e) => {
      if (e.code !== "ENOENT") throw e;
    });
  }
}
// A published revision is one complete transaction, including multi-item changes.
// Snapshots bound replay cost and never replace the immutable original recipe.
export function taskStore(root, { published = (_file, _bytes) => {} } = {}) {
  const dir = join(root, "tasks-v2"),
    revisions = new Map();
  let tail = Promise.resolve();
  const write = async (file, text) => {
    await atomic(file, text);
    published(file, Buffer.byteLength(text));
  };
  async function load() {
    const old = await readLedger(join(root, "tasks.json")),
      all = new Map(old.tasks.map((t) => [t.id, t]));
    const issues = [],
      legacyByKey = new Map(old.tasks.map((t) => [key(t.id), t.id]));
    await mkdir(dir, { recursive: true });
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (!entry.isDirectory() || !/^[a-f0-9]{64}$/.test(entry.name)) continue;
      try {
        const folder = join(dir, entry.name),
          names = await readdir(folder);
        if (!names.includes("base.json")) {
          if (names.some((n) => n.endsWith(".json")))
            throw Error("任务配方缺失");
          continue;
        }
        const task = JSON.parse(
          await readFile(join(folder, "base.json"), "utf8"),
        );
        if (!validTask(task) || key(task.id) !== entry.name)
          throw Error("任务配方损坏，原文件已保留");
        let rev = 0;
        const indices = new Map(task.items.map((it, i) => [it.id, i]));
        if (names.includes("snapshot.json")) {
          const s = JSON.parse(
            await readFile(join(folder, "snapshot.json"), "utf8"),
          );
          if (
            !Number.isSafeInteger(s.rev) ||
            s.rev < 1 ||
            s.items?.length !== indices.size ||
            !s.items.every((i) => indices.has(i.id))
          )
            throw Error("任务快照损坏");
          task.items = s.items;
          task.state = s.state;
          rev = s.rev;
          indices.clear();
          task.items.forEach((it, i) => indices.set(it.id, i));
        }
        for (const n of names.filter((n) => /^\d{12}\.json$/.test(n)).sort()) {
          const seq = Number(n.slice(0, -5));
          if (seq <= rev) continue;
          if (seq !== rev + 1) throw Error("任务进度缺失，原文件已保留");
          const delta = JSON.parse(await readFile(join(folder, n), "utf8"));
          task.state = delta.state;
          for (const item of delta.items) {
            if (!indices.has(item.id)) throw Error("未知的任务照片");
            task.items[indices.get(item.id)] = item;
          }
          rev = seq;
        }
        if (!validTask(task)) throw Error("任务进度损坏，原文件已保留");
        revisions.set(task.id, rev);
        all.set(task.id, task);
      } catch (error) {
        const id = legacyByKey.get(entry.name);
        if (id) all.delete(id);
        issues.push({
          key: entry.name,
          id,
          message: String(error.message || error),
        });
      }
    }
    return {
      ...old,
      issues,
      tasks: [...all.values()],
      error: [
        old.error,
        ...issues.map((i) => `已隔离任务 ${i.id || i.key}：${i.message}`),
      ]
        .filter(Boolean)
        .join("；"),
    };
  }
  function save(task, items = []) {
    const folder = join(dir, key(task.id));
    // Freeze mutable progress at enqueue time; do not serialize the Cube on updates.
    const base = revisions.has(task.id) ? null : JSON.stringify(task);
    const delta = JSON.stringify({ state: task.state, items });
    const snapshot =
      (revisions.get(task.id) + 1) % 256 === 0
        ? JSON.stringify({ state: task.state, items: task.items })
        : null;
    const job = tail.then(async () => {
      if (!revisions.has(task.id)) {
        await mkdir(folder, { recursive: true });
        await write(join(folder, "base.json"), base);
        revisions.set(task.id, 0);
        return;
      }
      const rev = revisions.get(task.id) + 1;
      await write(join(folder, fileName(rev)), delta);
      revisions.set(task.id, rev);
      if (snapshot) {
        await write(
          join(folder, "snapshot.json"),
          '{"rev":' + rev + "," + snapshot.slice(1),
        );
        for (const n of await readdir(folder))
          if (/^\d{12}\.json$/.test(n) && Number(n.slice(0, -5)) <= rev)
            await unlink(join(folder, n));
      }
    });
    tail = job.catch(() => {});
    return job;
  }
  return { load, save, drain: () => tail };
}
