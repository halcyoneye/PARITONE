/** Presentation-only palettes. Never persisted into a project or color recipe. */
type Bucket = { rgb: number[]; count: number; light: number; saturation: number };
export const NEUTRAL_PALETTE = ["#414840", "#82897e", "#a6aca1", "#d9dcd2", "#8c9f99"];
export const PALETTE_ROLES = ["暗部", "主体", "中间色", "高光", "强调色"];
export function colorsFromPixels(data: ArrayLike<number>, channels = 4): string[] {
  const bins = new Map<number, { sum: number[]; count: number }>();
  for (let i = 0; i + 2 < data.length; i += channels) {
    if (channels === 4 && data[i + 3] < 128) continue;
    const rgb = [data[i], data[i + 1], data[i + 2]];
    const key = (rgb[0] >> 5) * 64 + (rgb[1] >> 5) * 8 + (rgb[2] >> 5);
    const bin = bins.get(key) ?? { sum: [0, 0, 0], count: 0 };
    rgb.forEach((v, c) => bin.sum[c] += v);
    bin.count++;
    bins.set(key, bin);
  }
  const buckets: Bucket[] = [...bins.values()].map(b => {
    const rgb = b.sum.map(v => Math.round(v / b.count));
    return { rgb, count: b.count, light: rgb[0] * .2126 + rgb[1] * .7152 + rgb[2] * .0722, saturation: (Math.max(...rgb) - Math.min(...rgb)) / 255 };
  });
  if (!buckets.length) return [...NEUTRAL_PALETTE];
  const ordered = [...buckets].sort((a, b) => a.light - b.light);
  const total = ordered.reduce((n, b) => n + b.count, 0);
  const quantile = (q: number) => {
    let count = 0;
    return ordered.find(b => (count += b.count) >= total * q) ?? ordered.at(-1)!;
  };
  const subject = [...buckets].sort((a, b) => b.count - a.count)[0];
  const distance = (a: Bucket, b: Bucket) => Math.hypot(...a.rgb.map((v, i) => v - b.rgb[i]));
  // Accent must cover enough pixels to avoid mistaking a compression speck for a color.
  const accents = buckets.filter(b => b.count >= total * .012 && distance(b, subject) > 35);
  const accent = accents.sort((a, b) => b.saturation * Math.sqrt(b.count) - a.saturation * Math.sqrt(a.count))[0] ?? subject;
  return [quantile(.09), subject, quantile(.5), quantile(.93), accent].map(b => `#${b.rgb.map(v => v.toString(16).padStart(2, "0")).join("")}`);
}

export async function sampleImageColors(url: string, requireSamples = false): Promise<string[]> {
  const image = new Image();
  image.src = url;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    if (requireSamples) throw new Error("无法读取参考照片色彩");
    return [...NEUTRAL_PALETTE];
  }
  ctx.drawImage(image, 0, 0, 64, 64);
  const pixels = ctx.getImageData(0, 0, 64, 64).data;
  if (requireSamples && !pixels.some((value, index) => index % 4 === 3 && value >= 128))
    throw new Error("参考照片没有可取样的不透明像素");
  return colorsFromPixels(pixels);
}

const CATEGORY_PALETTES: Record<string, { surface: string; colors: string[] }> = {
  "案例库": { surface: "#e8d8d0", colors: ["#6c5652", "#a77b78", "#c8aaa0", "#ede0cb", "#bc8071"] },
  "色彩理论": { surface: "#d9dfe8", colors: ["#434f64", "#7a92a8", "#a5b8c7", "#e4e9e8", "#9194b2"] },
  "胶片与设备": { surface: "#dfd8e5", colors: ["#59525f", "#968699", "#b8a6ba", "#e8e0dc", "#a58488"] },
  "流程": { surface: "#dce3d6", colors: ["#49574d", "#87977c", "#b5bf9f", "#e6e8d9", "#99a99e"] },
  "分析": { surface: "#eadbdf", colors: ["#66525f", "#ac8b9a", "#d0b1b6", "#f0e5dc", "#b79eaa"] },
};
export function archivePalette(record: { category: string; en?: string; colors?: string[]; palette?: string[] }) {
  const category = CATEGORY_PALETTES[record.category] ?? CATEGORY_PALETTES["色彩理论"];
  const supplied = record.colors ?? record.palette;
  // Explicit editorial palettes describe known styles, not a hash of a record identifier.
  const style = /cool|cyan|night/i.test(record.en ?? "")
    ? { surface: "#d7e1e3", colors: ["#354954", "#718f99", "#acbdc2", "#e2e6df", "#749b9c"] }
    : /black|monochrome|\bmono\b/i.test(record.en ?? "")
      ? { surface: "#dddeda", colors: ["#303330", "#686d68", "#9a9e97", "#eeeae0", "#b4b7ae"] }
      : category;
  if (supplied?.length && supplied.every(c => /^#[0-9a-f]{6}$/i.test(c))) return { ...style, colors: supplied.slice(0, 6) };
  return style;
}
