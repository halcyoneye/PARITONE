/** Shared by the renderer and native bridge; contains no Node/Electron dependencies. */
export const RAW_EXTENSIONS = [
  "dng",
  "cr2",
  "cr3",
  "nef",
  "nrw",
  "arw",
  "raf",
  "rw2",
  "rwl",
  "orf",
  "pef",
  "srw",
  "3fr",
  "fff",
  "crw",
  "mrw",
  "erf",
  "mef",
  "raw",
  "sr2",
  "srf",
  "x3f",
  "iiq",
  "kdc",
  "dcr",
  "mos",
  "mdc",
  "bay",
  "cap",
];
/** @typedef {{whiteBalance: "as-shot"|"auto", temperature:number, tint:number, exposure:number, highlights:number, shadows:number}} RawSettings */
/** @type {Readonly<RawSettings>} */
export const RAW_DEFAULTS = Object.freeze({
  whiteBalance: "as-shot",
  temperature: 0,
  tint: 0,
  exposure: 0,
  highlights: 0,
  shadows: 0,
});
/** @returns {RawSettings} */
export function normalizeRawSettings(value = RAW_DEFAULTS) {
  if (!value || !["as-shot", "auto"].includes(value.whiteBalance))
    throw new Error("RAW_SETTINGS: 白平衡方式无效");
  const result = { ...RAW_DEFAULTS };
  result.whiteBalance = value.whiteBalance;
  for (const name of [
    "exposure",
    "temperature",
    "tint",
    "highlights",
    "shadows",
  ]) {
    const limit = name === "exposure" ? 5 : 100;
    const v = value[name];
    if (typeof v !== "number" || !Number.isFinite(v) || Math.abs(v) > limit)
      throw new Error(`RAW_SETTINGS: ${name} 超出范围`);
    result[name] =
      name === "exposure" ? Math.round(v * 10) / 10 : Math.round(v);
  }
  return result;
}
export const rawSettingsEqual = (a, b) =>
  JSON.stringify(normalizeRawSettings(a)) ===
  JSON.stringify(normalizeRawSettings(b));
