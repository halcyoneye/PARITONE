import sharp from "sharp";
import { freemem } from "node:os";
import { completionReceipt } from "./task-ledger.mjs";
import { reserveStage, ownedStage, releaseStages } from './output-group.mjs';
import { safeExif, attachTiffExif } from "./exif-whitelist.mjs";
import { analysisPrecision } from "./sample-precision.mjs";
import { matrixProfile, grayProfile, convertMatrixPixels } from "./icc-matrix.mjs";
import {containerHasProfile} from './profile-presence.mjs';
import { encodeRgbJpeg, quantizeOpaqueRgba16 } from "./rgb-jpeg-js.mjs";
sharp.concurrency(1);
sharp.cache({ memory: 128, files: 0, items: 100 });
import {
  stat,
  link,
  rename,
  readFile,
  writeFile,
} from "node:fs/promises";
import {
  matchImages,
  fromCube,
  toCube,
  applyLut,
  ENGINE_VERSION,
} from "./generated/color-engine.mjs";
export { ENGINE_VERSION };
export const MAX_PIXELS = 100_000_000,
  MAX_BYTES = 512 * 1024 * 1024;
const formats = new Set(["jpeg", "png", "webp", "avif", "heif", "tiff"]);
function validateEmbeddedProfile(metadata) {
  if (!metadata.icc) return;
  const bytes = Buffer.from(metadata.icc);
  const invalid = () => new Error("照片的 ICC 配置损坏或与像素通道不相容，请先转换为有效的 sRGB 照片");
  if (bytes.length < 132 || bytes.toString("ascii", 36, 40) !== "acsp") throw invalid();
  const size = bytes.readUInt32BE(0), count = bytes.readUInt32BE(128);
  if (size < 132 || size > bytes.length || count < 1 || count > Math.floor((size - 132) / 12)) throw invalid();
  const colourSpace = bytes.toString("ascii", 16, 20);
  if (["srgb", "rgb", "rgb16"].includes(metadata.space) && colourSpace !== "RGB ") throw invalid();
  if (["b-w", "grey16"].includes(metadata.space) && colourSpace !== "GRAY") throw invalid();
  for (let i = 0; i < count; i++) {
    const at = 132 + i * 12, offset = bytes.readUInt32BE(at + 4), length = bytes.readUInt32BE(at + 8);
    if (length < 8 || offset < 132 + count * 12 || offset > size || length > size - offset) throw invalid();
  }
}
/** @param {{size:number,data:Float32Array}} lut */
function isIdentityGrid(lut) {
  const levels = Array.from({length:lut.size}, (_, i) => Math.fround(Number((i / (lut.size - 1)).toFixed(6))));
  let i = 0;
  for (const r of levels) for (const g of levels) for (const b of levels) {
    if (lut.data[i++] !== r || lut.data[i++] !== g || lut.data[i++] !== b) return false;
  }
  return true;
}

export async function inspect(input) {
  const s = await stat(input);
  if (s.size > MAX_BYTES) throw new Error("照片超过 512 MiB 限制");
  const m = await sharp(input, { limitInputPixels: MAX_PIXELS }).metadata();
  if (
    !formats.has(m.format) ||
    m.pages > 1 ||
    !["srgb", "rgb", "rgb16", "b-w", "grey16"].includes(m.space) ||
    !!m.gainMap ||
    (m.format === "heif" && m.bitsPerSample > 8) ||
    m.depth === "float" ||
    m.depth === "double" ||
    m.bitsPerSample > 16
  )
    throw new Error("仅支持静态 SDR RGB/灰度 JPEG、PNG、WebP、AVIF、TIFF");
  if (!m.width || !m.height || m.width * m.height > MAX_PIXELS)
    throw new Error("照片超过 1 亿像素限制");
  if (!m.icc && await containerHasProfile(input,m.format)) throw new Error('照片的 ICC 配置损坏或与像素通道不相容，请先转换为有效的 sRGB 照片');
  validateEmbeddedProfile(m);
  const estimated = m.width * m.height * (m.depth === "ushort" ? 32 : 18);
  if (estimated > Math.min(2 * 1024 ** 3, freemem() * 0.5))
    throw new Error("当前可用内存不足以安全处理这张照片，请关闭其他应用后重试");
  return {
    ...m,
    width:
      m.autoOrient?.width ??
      ([5, 6, 7, 8].includes(m.orientation) ? m.height : m.width),
    height:
      m.autoOrient?.height ??
      ([5, 6, 7, 8].includes(m.orientation) ? m.width : m.height),
    profile: m.icc ? "ICC → sRGB" : "未标记 RGB，按 sRGB 解释",
  };
}
// Raw RGB16 defaults to P3 in Sharp. Supply an explicit source profile for
// untagged 16-bit files, which PARITONE defines as sRGB, before any transform.
let srgbProfile;
async function pipeline(input, metadata) {
  let source = input;
  const m = metadata ?? (await inspect(input));
  const isGray = ["b-w", "grey16"].includes(m.space);
  if ((!m.icc && (m.depth === "ushort" || isGray)) || m.icc) {
    srgbProfile ??= (async () => {
      const b = await sharp({
        create: { width: 1, height: 1, channels: 3, background: "black" },
      })
        .withIccProfile("srgb")
        .png()
        .toBuffer();
      return (await sharp(b).metadata()).icc;
    })();
  }
  const targetIcc = srgbProfile ? await srgbProfile : null;
  const fromMatrix = m.icc && targetIcc && !Buffer.from(m.icc).equals(targetIcc) && ["srgb", "rgb", "rgb16"].includes(m.space)
    ? matrixProfile(m.icc) : null;
  const fromGray = isGray && m.icc ? grayProfile(m.icc) : null;
  const fromProfile = fromMatrix ?? fromGray;
  const toMatrix = fromProfile ? matrixProfile(targetIcc) : null;
  if ((!m.icc && (m.depth === "ushort" || isGray)) || (fromProfile && toMatrix)) {
    const nativeEight = m.depth === "uchar";
    const decoder = sharp(input, { limitInputPixels: MAX_PIXELS, ignoreIcc: true })
      .autoOrient()
      .keepIccProfile();
    // Colourspace promotion does not preserve every encoded 8-bit sample.
    // Read native codes and expand the exact [0,255] endpoints before ICC.
    if (!nativeEight) decoder.toColourspace("rgb16");
    const pixels = await decoder
      .raw({ depth: nativeEight ? "uchar" : "ushort" })
      .toBuffer({ resolveWithObject: true });
    const values = nativeEight ? Uint16Array.from(pixels.data, x => x * 257) : new Uint16Array(
      pixels.data.buffer,
      pixels.data.byteOffset,
      pixels.data.byteLength / 2,
    );
    if (fromProfile && toMatrix) convertMatrixPixels(values, pixels.info.channels, fromProfile, toMatrix);
    const tiff = await sharp(values, {
      raw: {
        width: pixels.info.width,
        height: pixels.info.height,
        channels: pixels.info.channels,
      },
    })
      .toColourspace("rgb16")
      .tiff({ compression: "lzw" })
      .toBuffer();
    source = attachTiffExif(
      tiff,
      safeExif(
        m.exif ?? (m.format === "tiff" ? await readFile(input) : undefined),
      ),
      targetIcc,
    );
  } else if (isGray && m.icc) {
    // Sharp normally promotes gray to RGB before applying the output profile.
    // Apply the embedded GRAY profile while the surface is still gray, then
    // materialize the RGB result so later analysis/render colourspace options
    // cannot move that transform behind the promotion again.
    source = await sharp(input, { limitInputPixels: MAX_PIXELS, ignoreIcc: true })
      .autoOrient()
      .toColourspace(m.depth === "ushort" ? "grey16" : "b-w")
      .withIccProfile("srgb")
      .tiff({ compression: "lzw" })
      .toBuffer();
  }
  // Sharp first transforms embedded RGB16 to its internal P3 working profile.
  // Skip that preliminary transform: withIccProfile below still reads the
  // embedded source profile, giving one direct source-ICC -> sRGB transform.
  return sharp(source, { limitInputPixels: MAX_PIXELS, sequentialRead: true, ignoreIcc: true })
    .autoOrient()
    .withIccProfile("srgb");
}
export async function analysis(input, { withPreview = true } = {}) {
  const m = await inspect(input);
  const base = await pipeline(input, m);
  const { data, info } = await base
    .clone()
    .resize({
      width: 1800,
      height: 1800,
      fit: "inside",
      withoutEnlargement: true,
      kernel: "lanczos3",
    })
    .ensureAlpha()
    .toColourspace("rgb16")
    .raw({ depth: "ushort" })
    .toBuffer({ resolveWithObject: true });
  const values = new Uint16Array(
    data.buffer,
    data.byteOffset,
    data.byteLength / 2,
  );
  const rgb = new Float32Array(info.width * info.height * 3),
    alpha = new Float32Array(info.width * info.height);
  for (let p = 0, i = 0; p < alpha.length; p++, i += 4) {
    alpha[p] = values[i + 3] / 65535;
    for (let c = 0; c < 3; c++) rgb[p * 3 + c] = values[i + c] / 65535;
  }
  const preview = withPreview ? await base
    .clone()
    .resize({
      width: 1800,
      height: 1800,
      fit: "inside",
      withoutEnlargement: true,
      kernel: "lanczos3",
    })
    .png()
    .toBuffer() : null;
  return {
    width: m.width,
    height: m.height,
    bitDepth: m.bitsPerSample ?? (m.depth === "ushort" ? 16 : 8),
    profile: m.profile,
    format: m.format,
    orientation: m.orientation ?? 1,
    hasAlpha: m.hasAlpha,
    preview: preview ? new Uint8Array(preview) : undefined,
    pixels: {
      data: rgb,
      alpha,
      width: info.width,
      height: info.height,
      maxValue: 1,
      precision: analysisPrecision(m, info, sharp.versions),
    },
  };
}
export function fitResult(source, reference, options) {
  const fit = matchImages(source, reference, options);
  return {
    cube: toCube(fit.lut, "PARITONE"),
    parameters: {
      ...options,
      styleStrength: fit.parameters.styleStrength,
      intent: fit.parameters.intent,
      fittedEngine: ENGINE_VERSION,
      transfer: fit.parameters.transfer,
      effectiveHueShift: fit.parameters.effectiveHueShift,
      chromaGain: fit.parameters.chromaGain,
      matchDetails: fit.parameters.matchDetails,
      skinPolicy: fit.parameters.skinPolicy,
      sourceClippedHigh: fit.parameters.sourceClippedHigh,
      sourceClippedLow: fit.parameters.sourceClippedLow,
      diagnostics: {
        sourceSamples: fit.parameters.source.sampleCount,
        referenceSamples: fit.parameters.reference.sampleCount,
        neutralShare: fit.parameters.reference.neutralShare,
        sourceSpan:
          fit.parameters.source.L.quantile(0.98) -
          fit.parameters.source.L.quantile(0.02),
        referenceSpan:
          fit.parameters.reference.L.quantile(0.98) -
          fit.parameters.reference.L.quantile(0.02),
      },
    },
  };
}
/**
 * @param {string} input
 * @param {string} cube
 * @param {{format?: string, quality?: number, region?: {x: number, y: number, width: number, height: number}, output?: string, stage?: {token:string, dev:string, ino:string}, completion?: {file: string, inputHash: string, context?:string}, overwrite?: boolean, developOnly?: boolean, onProgress?: (progress: {stage: string, percent: number}) => void}} [options]
 */
export async function render(
  input,
  cube,
  {
    format = "tiff",
    quality = 95,
    region,
    output,
    completion,
    overwrite = false,
    stage,
    developOnly = false,
    onProgress = () => {},
  } = {},
) {
  onProgress({ stage: "decode", percent: 0 });
  const m = await inspect(input);
  const lut = developOnly ? null : fromCube(cube);
  if (!developOnly && !lut) throw new Error("无效的标准 LUT");
  if (!["jpeg", "png", "tiff"].includes(format))
    throw new Error("不支持的导出格式");
  // Preserve the published conversion for graded photos without an alpha channel.
  // Straight alpha and ungraded PNGs need exact codes (including hidden RGB).
  const exactPng = format === 'png' && (m.hasAlpha || !lut || isIdentityGrid(lut));
  const nativePng = exactPng && !m.icc && m.depth === 'uchar' && m.space === 'srgb';
  let pipe = nativePng ? sharp(input,{limitInputPixels:MAX_PIXELS,ignoreIcc:true}).autoOrient() : await pipeline(input, m);
  if (region) {
    const left = Math.max(0, Math.floor(region.x)),
      top = Math.max(0, Math.floor(region.y));
    pipe = pipe.extract({
      left,
      top,
      width: Math.min(m.width - left, Math.max(1, Math.round(region.width))),
      height: Math.min(m.height - top, Math.max(1, Math.round(region.height))),
    });
  }
  const { data, info } = await pipe
    .ensureAlpha()
    .toColourspace(nativePng ? 'srgb' : 'rgb16')
    .raw({ depth: nativePng ? 'uchar' : 'ushort' })
    .toBuffer({ resolveWithObject: true });
  const values = nativePng ? Uint16Array.from(data,x=>x*257) : new Uint16Array(
    data.buffer,
    data.byteOffset,
    data.byteLength / 2,
  );
  // One image, one mutable 16-bit surface. The renderer never receives the full surface.
  let progressBucket = -1;
  const expandTiffAlpha = format === 'tiff' && m.hasAlpha && m.depth === 'uchar';
  for (let row = 0; row < info.height; row += 64) {
    const bucket = Math.floor((row / info.height) * 18);
    if (bucket !== progressBucket) {
      progressBucket = bucket;
      onProgress({ stage: "transform", percent: 5 + bucket * 5 });
    }
    for (let y = row; y < Math.min(info.height, row + 64); y++)
      for (let x = 0; x < info.width; x++) {
        const i = (y * info.width + x) * 4;
        // RGB16 promotion can left-shift an 8-bit opacity instead of mapping
        // the full [0,255] range onto [0,65535]. No resizing precedes this loop.
        if (expandTiffAlpha) values[i + 3] = (values[i + 3] >>> 8) * 257;
        const v = lut ? applyLut(
          lut,
          values[i] / 65535,
          values[i + 1] / 65535,
          values[i + 2] / 65535,
        ) : {r:values[i]/65535,g:values[i+1]/65535,b:values[i+2]/65535};
        // Grade straight sRGB first. The JPEG background is a delivery choice,
        // so it must not pass through the photo's LUT. Composite in the same
        // encoded sRGB space as the PNG/TIFF foreground and preserve 16-bit
        // precision until the encoder; transparent hidden RGB contributes zero.
        const opacity = format === "jpeg" ? values[i + 3] / 65535 : 1;
        const white = 1 - opacity;
        values[i] = Math.round((v.r * opacity + white) * 65535);
        values[i + 1] = Math.round((v.g * opacity + white) * 65535);
        values[i + 2] = Math.round((v.b * opacity + white) * 65535);
        if (format === "jpeg") values[i + 3] = 65535;
      }
  }
  onProgress({ stage: "encode", percent: 95 });
  // Whitelist metadata, so GPS and stale orientation never leak into the output.
  const exif = safeExif(
    m.exif ?? (m.format === "tiff" ? await readFile(input) : undefined),
  );
  let encoded;
  if (exactPng) {
    const bytes = new Uint8Array(values.buffer,values.byteOffset,values.length);
    for(let i=0;i<values.length;i++)bytes[i]=Math.floor((values[i]+128)/257);
    encoded=sharp(bytes,{raw:{width:info.width,height:info.height,channels:4}}).withIccProfile('srgb');
    if(Object.keys(exif).length)encoded=encoded.withExif(exif);
    encoded=encoded.png();
  } else if (format !== 'jpeg') {
    encoded = sharp(values, {
      raw: { width: info.width, height: info.height, channels: 4 },
    }).pipelineColourspace("scrgb").withIccProfile("srgb");
    if (Object.keys(exif).length) encoded = encoded.withExif(exif);
    encoded = format === 'tiff' ? encoded.toColourspace("rgb16").tiff({ compression: "lzw" }) : encoded.toColourspace('srgb').png();
  }
  const encodeBuffer = () => format === "jpeg"
    ? encodeRgbJpeg(quantizeOpaqueRgba16(values), info.width, info.height, { quality, exif })
    : encoded.toBuffer();
  if (!output) {
    let bytes = await encodeBuffer();
    if (format === "tiff") bytes = attachTiffExif(bytes, exif);
    return {
      bytes: new Uint8Array(bytes),
      width: info.width,
      height: info.height,
    };
  }
  const reservation = stage ?? await reserveStage(output);
  const temporary = await ownedStage(output, reservation);
  if (!temporary) throw Error('临时输出已变化');
  try {
    if (format === "jpeg") await writeFile(temporary, await encodeBuffer());
    else await encoded.toFile(temporary);
    if (format === "tiff" && Object.keys(exif).length)
      await writeFile(
        temporary,
        attachTiffExif(await readFile(temporary), exif),
      );
    const check = await sharp(temporary).metadata();
    if (
      check.width !== info.width ||
      check.height !== info.height ||
      (format === "tiff" && check.depth !== "ushort")
    )
      throw new Error("导出校验失败");
    if (completion)
      await completionReceipt(
        completion.file,
        completion.inputHash,
        await readFile(temporary),
        completion.context,
      );
    if (stage) return { width: info.width, height: info.height };
    if (overwrite) await rename(temporary, output);
    else {
      await link(temporary, output);
    }
    return { width: info.width, height: info.height };
  } finally {
    if (!stage) await releaseStages({output, stages:[reservation]});
  }
}
