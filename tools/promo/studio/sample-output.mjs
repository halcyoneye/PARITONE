import { lstat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export async function samplePaths(directory, frames, extension) {
  if (frames.some(f => !Number.isSafeInteger(f) || f < 0) || new Set(frames).size !== frames.length)
    throw Error('Sample frames must be distinct nonnegative integers');
  const paths = frames.map(f => join(directory, `f${String(f).padStart(4,'0')}.${extension}`));
  for (const path of paths) {
    try { await lstat(path); } catch (e) { if (e.code === 'ENOENT') continue; throw e; }
    throw Error(`Sample already exists: ${path}`);
  }
  return paths;
}
export const writeSample = (path, bytes) => writeFile(path,bytes,{flag:'wx'});
