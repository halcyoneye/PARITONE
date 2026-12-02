import { randomUUID, webcrypto } from "node:crypto";
import { stat, open, rename, unlink } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileHash } from "./output-group.mjs";

// One writer per content ID. Staging outside media keeps enumeration and GC away from partial files.
export function mediaCache(directory) {
  const pending = new Map();
  let readers = 0,
    clearing = false;
  const pathFor = (id) => {
    if (typeof id !== "string" || !/^[a-f0-9]{64}$/.test(id))
      throw Error("无效的照片 ID");
    return join(directory, id + ".bin");
  };
  async function ensure(id, bytes) {
    if (pending.has(id)) return pending.get(id);
    const job = (async () => {
      const file = pathFor(id);
      const info = await stat(file).catch((e) => {
        if (e.code !== "ENOENT") throw e;
        return null;
      });
      if (
        info?.size === bytes.byteLength &&
        (await fileHash(file)) === id
      )
        return false;
      const temp = join(
        dirname(directory),
        "media-" + randomUUID() + ".partial",
      );
      const handle = await open(temp, "wx");
      try {
        try {
          await handle.writeFile(bytes);
          await handle.sync();
        } finally {
          await handle.close();
        }
        if ((await fileHash(temp)) !== id) throw Error("照片缓存写入校验失败");
        await rename(temp, file);
        return true;
      } finally {
        await unlink(temp).catch((e) => {
          if (e.code !== "ENOENT") throw e;
        });
      }
    })();
    pending.set(id, job);
    try {
      return await job;
    } finally {
      if (pending.get(id) === job) pending.delete(id);
    }
  }
  return {
    pathFor,
    get busy() {
      return readers > 0 || clearing;
    },
    async clear(work) {
      if (readers || clearing) throw Error("请等待当前图片任务完成后清理缓存");
      clearing = true;
      try {
        return await work();
      } finally {
        clearing = false;
      }
    },
    async import(bytes, decode, cancelled = () => false) {
      if (
        !ArrayBuffer.isView(bytes) ||
        !bytes.byteLength ||
        bytes.byteLength > 512 * 1024 ** 2
      )
        throw Error("照片超过 512 MiB 限制");
      if (clearing) throw Error("照片缓存正在清理，请稍后重试");
      readers++;
      try {
        const id = Buffer.from(
          await webcrypto.subtle.digest("SHA-256", bytes),
        ).toString("hex");
        if (cancelled()) throw Error("任务已取消");
        await ensure(id, bytes);
        if (cancelled()) throw Error("任务已取消");
        return await decode(id);
      } finally {
        readers--;
      }
    },
  };
}
