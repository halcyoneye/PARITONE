import { colorsFromPixels } from './presentation-colors';
import { previewBrightness } from './home-scan-model';

export type HomePreview = { colors: string[]; brightness: [number, number, number]; width: number; height: number; sampleGrid: number; texels: string[] };
const samples = new Map<string, Promise<HomePreview>>();
/** URL includes the preview version (fresh blob URL or immutable bundled path). */
export function sampleHomePreview(url: string): Promise<HomePreview> {
  const existing = samples.get(url);
  if (existing) { samples.delete(url); samples.set(url, existing); return existing; }
  const pending = (async () => {
    if (!url) throw new Error('没有预览图');
    const image = new Image(); image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 64;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('无法读取预览像素');
    ctx.drawImage(image, 0, 0, 64, 64);
    const pixels = ctx.getImageData(0, 0, 64, 64).data;
    const brightness = previewBrightness(pixels);
    // Decode once. The dissolving front uses actual spatial photo colors too.
    const texels = Array.from({ length: 64 * 64 }, (_, i) => {
      const n = i * 4;
      return pixels[n + 3] < 128 ? '' : `rgb(${pixels[n]} ${pixels[n + 1]} ${pixels[n + 2]})`;
    });
    return { colors: colorsFromPixels(pixels), brightness, width: image.naturalWidth, height: image.naturalHeight, sampleGrid: 64, texels };
  })();
  samples.set(url, pending);
  while (samples.size > 24) samples.delete(samples.keys().next().value!);
  void pending.catch(() => { if (samples.get(url) === pending) samples.delete(url); });
  return pending;
}
