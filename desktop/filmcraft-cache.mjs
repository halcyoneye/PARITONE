import { stat } from 'node:fs/promises';
import { basename } from 'node:path';
import { analysis } from './image-processing.mjs';

export class FilmCraftFrameCache {
  constructor(limit = 128 * 1024 ** 2) {
    this.limit = limit;
    this.bytes = 0;
    this.entries = new Map();
  }
  get(key) {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.value;
  }
  set(key, value, bytes) {
    if (!key || bytes > this.limit) return value;
    const previous = this.entries.get(key);
    if (previous) { this.entries.delete(key); this.bytes -= previous.bytes; }
    while (this.bytes + bytes > this.limit) {
      const [oldest, item] = this.entries.entries().next().value;
      this.entries.delete(oldest);
      this.bytes -= item.bytes;
    }
    this.entries.set(key, { value, bytes });
    this.bytes += bytes;
    return value;
  }
  async frame(path, appMedia, signal) {
    const keyFor = async () => {
      if (!appMedia || !/^[a-f0-9]{64}.bin$/.test(basename(path))) return '';
      const info = await stat(path, { bigint: true });
      return [path, info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].join(':');
    };
    const key = await keyFor();
    signal?.throwIfAborted();
    const hit = key && this.get('pixels:' + key);
    if (hit) return { key, pixels: hit };
    const { pixels } = await analysis(path, { withPreview: false });
    signal?.throwIfAborted();
    if (key && key !== await keyFor()) throw new Error('FilmCraft: 分析期间媒体发生变化');
    return { key, pixels: this.set(key && 'pixels:' + key, pixels, pixels.data.byteLength + pixels.alpha.byteLength) };
  }
  linear(key, bounds, create) {
    if (!key) return create();
    const id = ['rgba', key, bounds.x0, bounds.y0, bounds.x1, bounds.y1].join(':');
    const hit = this.get(id);
    if (hit) return hit;
    const result = create();
    return this.set(id, result, result.px.byteLength);
  }
}
