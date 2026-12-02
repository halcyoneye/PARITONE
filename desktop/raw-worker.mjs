import { createHash, randomUUID } from 'node:crypto';
import { rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { RawService } from './raw-service.mjs';
import { rawJobAddon } from './raw-job.mjs';
import { analysis } from './image-processing.mjs';

const port = process.parentPort;
rawJobAddon().join(process.argv[4]);
const service = new RawService(process.argv[2], process.argv[3]);
const media = join(service.root, 'media');
let job;
let shutting = false;
let drained;

async function render(message, progress) {
  const { id, input, settings, saved, needAnalysis, baselineBytes, action } = message;
  if (action === 'preview') {
    const result = await service.develop(input, settings, saved, id, progress, true);
    if (!result || !('preview' in result)) throw new Error('RAW_UNSUPPORTED: 无法显影此 RAW');
    return result;
  }
  let developed;
  if (baselineBytes) {
    const bytes = Buffer.from(baselineBytes.buffer, baselineBytes.byteOffset, baselineBytes.byteLength);
    if (!saved || bytes.length > 512 * 1024 ** 2 || createHash('sha256').update(bytes).digest('hex') !== saved.baselineHash)
      throw new Error('RAW_BASELINE: 保存的显影数据校验失败');
    developed = { baselineBytes, raw: saved };
  } else developed = await service.develop(input, settings, saved, id, progress, false, message.expectedFingerprint);
  if (!developed || !('raw' in developed)) return null;
  const { raw, baselinePath } = developed;
  const developedMediaId = raw.baselineHash;
  const temporary = baselinePath ?? join(media, '..', 'raw-' + randomUUID() + '.partial');
  try {
    if (job.cancelled) throw new Error('RAW_CANCELLED: 显影已取消');
    const bytes = developed.baselineBytes;
    if (!bytes?.length || bytes.length > 512 * 1024 ** 2) throw new Error('照片超过 512 MiB 限制');
    const path = join(media, developedMediaId + '.bin');
    if (!baselinePath) await writeFile(temporary, bytes);
    const result = needAnalysis ? await analysis(temporary) : undefined;
    if (job.cancelled) throw new Error('RAW_CANCELLED: 显影已取消');
    await rename(temporary, path);
    return { raw, developedMediaId, ...(needAnalysis ? { ...result, baselineBytes: bytes } : {}) };
  } finally {
    await unlink(temporary).catch(() => {});
  }
}

port.on('message', async ({ data: message }) => {
  if (message.action === 'close') {
    shutting = true;
    if (job) job.cancelled = true;
    const idle = !job;
    drained = service.close();
    if (idle) { await drained; port.postMessage({ closed: true }); process.exit(0); }
    return;
  }
  if (message.action === 'cancel') {
    if (job?.id === message.id) { job.cancelled = true; service.cancel(message.id); }
    return;
  }
  if (job || shutting) return;
  const { id } = message;
  job = { id, cancelled: false };
  try {
    const value = await render(message, (progress) => port.postMessage({ id, progress }));
    if (job.cancelled) throw new Error('RAW_CANCELLED: 显影已取消');
    port.postMessage({ id, ok: true, value });
  } catch (error) {
    port.postMessage({ id, ok: false, error: error.message });
  } finally {
    job = null;
    if (shutting) { await drained; port.postMessage({ closed: true }); process.exit(0); }
  }
});
