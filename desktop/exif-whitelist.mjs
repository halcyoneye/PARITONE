// Bounded TIFF/EXIF reader. Only explicit, non-location fields can reach output.
const fields = {
  IFD0: {
    0x010e: "ImageDescription",
    0x010f: "Make",
    0x0110: "Model",
    0x0132: "DateTime",
    0x013b: "Artist",
    0x8298: "Copyright",
  },
  IFD2: {
    0x829a: "ExposureTime",
    0x829d: "FNumber",
    0x8827: "ISOSpeedRatings",
    0x9003: "DateTimeOriginal",
    0x9004: "DateTimeDigitized",
    0x9204: "ExposureBiasValue",
    0x9207: "MeteringMode",
    0x9209: "Flash",
    0x920a: "FocalLength",
    0xa405: "FocalLengthIn35mmFilm",
    0xa434: "LensModel",
  },
};
export function safeExif(input) {
  const result = {};
  if (!input) return result;
  try {
    const b = Buffer.from(input),
      base = b.subarray(0, 6).toString("ascii") === "Exif\0\0" ? 6 : 0;
    const le = b.toString("ascii", base, base + 2) === "II";
    if (!le && b.toString("ascii", base, base + 2) !== "MM") return result;
    const u16 = (o) => (le ? b.readUInt16LE(o) : b.readUInt16BE(o)),
      u32 = (o) => (le ? b.readUInt32LE(o) : b.readUInt32BE(o)),
      i32 = (o) => (le ? b.readInt32LE(o) : b.readInt32BE(o));
    if (u16(base + 2) !== 42) return result;
    function read(offset, ifd) {
      const p = base + offset;
      if (p < base || p + 2 > b.length) return;
      const count = Math.min(u16(p), 256);
      for (let i = 0; i < count; i++) {
        const e = p + 2 + i * 12;
        if (e + 12 > b.length) break;
        const tag = u16(e),
          type = u16(e + 2),
          n = u32(e + 4);
        if (tag === 0x8769 && ifd === "IFD0") {
          read(u32(e + 8), "IFD2");
          continue;
        }
        const key = fields[ifd][tag];
        if (!key || n < 1 || n > 4096) continue;
        const size = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 9: 4, 10: 8 }[type];
        if (!size) continue;
        const pos = n * size <= 4 ? e + 8 : base + u32(e + 8);
        if (pos < base || pos + n * size > b.length) continue;
        let value;
        if (type === 2)
          value = b
            .toString("utf8", pos, pos + n)
            .replace(/\0.*$/s, "")
            .replace(/[\x00-\x1f]/g, "")
            .trim();
        else if (type === 3) value = String(u16(pos));
        else if (type === 4) value = String(u32(pos));
        else if (type === 5 || type === 10) {
          const num = type === 10 ? i32(pos) : u32(pos),
            den = type === 10 ? i32(pos + 4) : u32(pos + 4);
          if (!den) continue;
          value = `${num}/${den}`;
        }
        if (value) (result[ifd] ??= {})[key] = value;
      }
    }
    read(u32(base + 4), "IFD0");
  } catch {
    /* Malformed optional metadata cannot invalidate photograph pixels. */
  }
  return result;
}

// libvips' TIFF writer omits EXIF fields. Append a replacement IFD while retaining
// all original strip/ICC offsets; never copy source GPS, thumbnails or maker notes.
export function attachTiffExif(input, exif, icc) {
  const b = Buffer.from(input);
  if (!Object.keys(exif).length && !icc) return b;
  if (b.toString("ascii", 0, 2) !== "II" || b.readUInt16LE(2) !== 42)
    throw Error("Unsupported TIFF metadata layout");
  const start = b.readUInt32LE(4),
    count = b.readUInt16LE(start),
    existing = [];
  const tags = new Set([
    ...Object.keys(fields.IFD0).map(Number),
    0x8769,
    0x8825,
    ...(icc ? [34675] : []),
  ]);
  for (let i = 0; i < count; i++) {
    const e = b.subarray(start + 2 + i * 12, start + 14 + i * 12);
    if (!tags.has(e.readUInt16LE(0))) existing.push(Buffer.from(e));
  }
  const payloads = [];
  let position = b.length + (b.length % 2);
  function append(data) {
    const offset = position;
    payloads.push({ offset, data });
    position += data.length;
    if (position % 2) position++;
    return offset;
  }
  function entry(tag, type, n, data) {
    const e = Buffer.alloc(12);
    e.writeUInt16LE(tag);
    e.writeUInt16LE(type, 2);
    e.writeUInt32LE(n, 4);
    if (data.length <= 4) data.copy(e, 8);
    else e.writeUInt32LE(append(data), 8);
    return e;
  }
  function encode(ifd) {
    const result = [];
    for (const [raw, key] of Object.entries(fields[ifd])) {
      const v = exif[ifd]?.[key];
      if (!v) continue;
      const tag = Number(raw);
      if (v.includes("/") && [0x829a, 0x829d, 0x9204, 0x920a].includes(tag)) {
        const [num, den] = v.split("/").map(Number),
          data = Buffer.alloc(8);
        if (!Number.isInteger(num) || !Number.isInteger(den) || !den) continue;
        data.writeInt32LE(num);
        data.writeInt32LE(den, 4);
        result.push(entry(tag, num < 0 ? 10 : 5, 1, data));
      } else if ([0x8827, 0x9207, 0x9209, 0xa405].includes(tag)) {
        const data = Buffer.alloc(2);
        data.writeUInt16LE(Math.max(0, Math.min(65535, Number(v) || 0)));
        result.push(entry(tag, 3, 1, data));
      } else {
        const data = Buffer.from(v + "\0", "utf8");
        result.push(entry(tag, 2, data.length, data));
      }
    }
    return result;
  }
  function ifdBuffer(entries) {
    entries.sort((a, b) => a.readUInt16LE(0) - b.readUInt16LE(0));
    const data = Buffer.alloc(2 + entries.length * 12 + 4);
    data.writeUInt16LE(entries.length);
    entries.forEach((e, i) => e.copy(data, 2 + i * 12));
    return data;
  }
  const exifEntries = encode("IFD2");
  let exifOffset;
  if (exifEntries.length) exifOffset = append(ifdBuffer(exifEntries));
  const main = [...existing, ...encode("IFD0")];
  if (icc) main.push(entry(34675, 7, icc.length, icc));
  if (exifOffset) {
    const data = Buffer.alloc(4);
    data.writeUInt32LE(exifOffset);
    main.push(entry(0x8769, 4, 1, data));
  }
  const offset = append(ifdBuffer(main)),
    out = Buffer.alloc(position);
  b.copy(out);
  for (const p of payloads) p.data.copy(out, p.offset);
  out.writeUInt32LE(offset, 4);
  return out;
}
