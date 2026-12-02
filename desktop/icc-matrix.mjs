// RGB matrix/shaper profiles have a direct PCS XYZ mapping. Avoid the CMM's
// optimized 3-D transform grid when that grid loses 16-bit colour precision.
// Profiles with A2B/B2A or other LUT pipelines stay with the full CMM.
import { createHash } from "node:crypto";
const cache = new Map();
const fixed = (b, at) => b.readInt32BE(at) / 65536;
function inverse(m) {
  const [a, b, c, d, e, f, g, h, i] = m, determinant = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  if (!Number.isFinite(determinant) || Math.abs(determinant) < 1e-10) return null;
  return [e*i-f*h, c*h-b*i, b*f-c*e, f*g-d*i, a*i-c*g, c*d-a*f, d*h-e*g, b*g-a*h, a*e-b*d].map(x => x / determinant);
}
function tone(tag) {
  if (!tag || tag.length < 12) return null;
  const kind = tag.toString("ascii", 0, 4);
  if (kind === "curv") {
    const n = tag.readUInt32BE(8); if (n > (tag.length - 12) / 2) return null;
    if (n === 0) return x => x;
    if (n === 1) { const gamma = tag.readUInt16BE(12) / 256; return gamma > 0 ? x => x ** gamma : null; }
    const points = Array.from({ length: n }, (_, i) => tag.readUInt16BE(12 + i * 2) / 65535);
    if (points.some((x, i) => i && x < points[i - 1])) return null;
    return x => { const p = x * (n - 1), at = Math.min(n - 2, Math.floor(p)), t = p - at; return points[at] + t * (points[at + 1] - points[at]); };
  }
  if (kind !== "para") return null;
  const type = tag.readUInt16BE(8), n = [1, 3, 4, 5, 7][type]; if (!n || tag.length < 12 + 4 * n) return null;
  const [gamma, a, b, c, d, e, f] = Array.from({ length: n }, (_, i) => fixed(tag, 12 + 4 * i));
  if (gamma <= 0 || (type > 0 && a <= 0)) return null;
  if (type === 0) return x => x ** gamma;
  if (type === 1) return x => x >= -b / a ? Math.max(0, a * x + b) ** gamma : 0;
  if (type === 2) return x => x < Math.max(0, -b / a) ? c : a * x + b > 0 ? (a * x + b) ** gamma + c : 0;
  if (type === 3) return x => x >= d ? Math.max(0, a * x + b) ** gamma : c * x;
  return x => x >= d ? a * x + b > 0 ? (a * x + b) ** gamma + e : 0 : c * x + f;
}
function parse(bytes) {
  if (bytes.length < 132 || bytes.toString("ascii", 16, 20) !== "RGB " || bytes.toString("ascii", 20, 24) !== "XYZ ") return null;
  const tags = new Map(), count = bytes.readUInt32BE(128);
  if (count > (bytes.length - 132) / 12) return null;
  for (let i = 0; i < count; i++) {
    const at = 132 + i * 12, start = bytes.readUInt32BE(at + 4), n = bytes.readUInt32BE(at + 8);
    if (start > bytes.length || n > bytes.length - start) return null;
    tags.set(bytes.toString("ascii", at, at + 4), bytes.subarray(start, start + n));
  }
  // The matrix tags are not the operative transform when LUT intent tags exist.
  if ([...tags.keys()].some(k => /^(A2B|B2A|D2B|B2D)/.test(k))) return null;
  const columns = [], decode = [], encode = [];
  for (const channel of "rgb") {
    const xyz = tags.get(channel + "XYZ"), curve = tone(tags.get(channel + "TRC"));
    if (!xyz || xyz.length < 20 || xyz.toString("ascii", 0, 4) !== "XYZ " || !curve) return null;
    columns.push([fixed(xyz, 8), fixed(xyz, 12), fixed(xyz, 16)]);
    const values = Float64Array.from({ length: 65536 }, (_, i) => curve(i / 65535));
    if (values.some((x, i) => !Number.isFinite(x) || (i && x < values[i - 1] - 1e-12))) return null;
    decode.push(values);
    // Invert the actual sampled TRC using linear interpolation. This preserves
    // the profile's table curves and avoids a rounded gamma approximation.
    const table = new Float64Array(65536); let at = 0;
    for (let i = 0; i < table.length; i++) {
      const y = i / 65535;
      while (at < 65534 && values[at + 1] < y) at++;
      const span = values[at + 1] - values[at];
      table[i] = Math.max(0, Math.min(1, (at + (span > 0 ? (y - values[at]) / span : 0)) / 65535));
    }
    encode.push(table);
  }
  const matrix = Array.from({ length: 9 }, (_, i) => columns[i % 3][Math.floor(i / 3)]), inverted = inverse(matrix);
  // Match the CMM's matrix/shaper darker-colorant black detection: retain its
  // luminance, neutralize chromaticity, and reject black above L*=50 or below 0.
  // LCMS 2.16 cmssamp.c / cmscnvrt.c define this perceptual PCS conversion.
  let blackY = matrix[3] * decode[0][0] + matrix[4] * decode[1][0] + matrix[5] * decode[2][0];
  if (blackY < 0 || blackY > (66 / 116) ** 3) blackY = 0;
  const blackPoint = [0.9642 * blackY, blackY, 0.8249 * blackY];
  return inverted ? { matrix, inverted, decode, encode, blackPoint, version: bytes.readUInt32BE(8) } : null;
}
export function matrixProfile(input) {
  const bytes = Buffer.from(input), key = createHash("sha256").update(bytes).digest("hex");
  if (cache.has(key)) return cache.get(key);
  const value = parse(bytes); if (cache.size >= 4) cache.delete(cache.keys().next().value); cache.set(key, value); return value;
}
// GRAY/XYZ shapers map one encoded sample through kTRC to the D50 PCS.
// The first column is sufficient because the normalized RGB surface repeats
// that sample. This is a source model, not an invertible RGB destination.
export function grayProfile(input) {
  const bytes = Buffer.from(input), key = createHash("sha256").update(bytes).digest("hex");
  if (cache.has(key)) return cache.get(key);
  const parseGray = () => {
    if (bytes.length < 132 || bytes.toString("ascii", 16, 24) !== "GRAYXYZ ") return null;
    const count = bytes.readUInt32BE(128), tags = new Map();
    if (count > (bytes.length - 132) / 12) return null;
    for (let i = 0; i < count; i++) {
      const at = 132 + i * 12, start = bytes.readUInt32BE(at + 4), size = bytes.readUInt32BE(at + 8);
      if (start > bytes.length || size > bytes.length - start) return null;
      tags.set(bytes.toString("ascii", at, at + 4), bytes.subarray(start, start + size));
    }
    if ([...tags.keys()].some(k => /^(A2B|B2A|D2B|B2D)/.test(k))) return null;
    const curve = tone(tags.get("kTRC"));
    if (!curve) return null;
    const values = Float64Array.from({ length: 65536 }, (_, i) => curve(i / 65535));
    if (values[0] !== 0 || values.some((x, i) => !Number.isFinite(x) || (i && x < values[i - 1] - 1e-12))) return null;
    return { matrix: [0.9642, 0, 0, 1, 0, 0, 0.8249, 0, 0], decode: [values, values, values],
      blackPoint: [0, 0, 0], version: bytes.readUInt32BE(8) };
  };
  const value = parseGray();
  if (cache.size >= 4) cache.delete(cache.keys().next().value);
  cache.set(key, value); return value;
}
export function convertMatrixPixels(values, channels, source, target) {
  const m = new Float64Array(9), offset = new Float64Array(3), white = [0.9642, 1, 0.8249];
  let scale = 1, xyzOffset = [0, 0, 0];
  // The production CMM uses perceptual intent, for which a v4 destination
  // requires black compensation. Matrix/shaper black points are neutral D50.
  if (target.version >= 0x04000000) {
    scale = (target.blackPoint[1] - 1) / (source.blackPoint[1] - 1);
    xyzOffset = white.map(x => x * (1 - scale));
    // Preserve LCMS IsEmptyLayer's conversion-layer identity tolerance.
    if (3 * Math.abs(scale - 1) + xyzOffset.reduce((s, x) => s + Math.abs(x), 0) / (1 + 32767 / 32768) < 0.002) {
      scale = 1; xyzOffset = [0, 0, 0];
    }
  }
  for (let row = 0; row < 3; row++) for (let column = 0; column < 3; column++)
    for (let k = 0; k < 3; k++) m[row * 3 + column] += target.inverted[row * 3 + k] * source.matrix[k * 3 + column] * scale;
  for (let row = 0; row < 3; row++) for (let k = 0; k < 3; k++) offset[row] += target.inverted[row * 3 + k] * xyzOffset[k];
  const [rd, gd, bd] = source.decode;
  for (let at = 0; at < values.length; at += channels) {
    const r = rd[values[at]], g = gd[values[at + 1]], b = bd[values[at + 2]];
    for (let c = 0; c < 3; c++) {
      const linear = Math.max(0, Math.min(1, m[c * 3] * r + m[c * 3 + 1] * g + m[c * 3 + 2] * b + offset[c])),
        p = linear * 65535, lo = Math.min(65534, Math.floor(p)), fraction = p - lo, table = target.encode[c];
      values[at + c] = Math.round(65535 * (table[lo] + fraction * (table[lo + 1] - table[lo])));
    }
  }
  return values;
}
