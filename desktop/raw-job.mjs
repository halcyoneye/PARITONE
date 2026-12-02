import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { rawExecutable } from './raw-service.mjs';

export function rawJobAddon() {
  return createRequire(import.meta.url)(join(dirname(rawExecutable()),'paritone-raw-job.node'));
}

export function ownRawJob(role='RAW') {
  const name = 'Local\\PARITONE-'+role+'-' + randomUUID();
  const native = rawJobAddon();
  const handle = native.create(name);
  return {name, active:()=>native.active(handle), terminate:()=>native.terminate(handle), close:()=>native.close(handle)};
}
