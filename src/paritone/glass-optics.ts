/** Kyant's optical model, with Chromium's live DOM backdrop as the content shader. */
import { highlight, lensVector, roundedField, SPECTRUM, type Lens, type Radii } from "./kyant-glass-model";

const NS = "http://www.w3.org/2000/svg";
type FilterEntry = { id: string; refs: number; node: SVGFilterElement; rim: string; key: string };
const profiles = {
  button: { height: 12, amount: 24, depth: false, dispersion: false, blur: 2, saturation: 1.5, ambient: false },
  "photo-overlay": { height: 10, amount: 14, depth: true, dispersion: true, blur: 0.6, saturation: 1, ambient: true },
  "photo-label": { height: 10, amount: 14, depth: true, dispersion: false, blur: 0.6, saturation: 1, ambient: true },
  selection: { height: 8, amount: 12, depth: true, dispersion: false, blur: 2, saturation: 1.5, ambient: true },
  slider: { height: 10, amount: 14, depth: false, dispersion: true, blur: 0, saturation: 1, ambient: true },
  switch: { height: 5, amount: 10, depth: false, dispersion: true, blur: 0, saturation: 1, ambient: true },
} satisfies Record<string, Lens & { blur: number; saturation: number; ambient: boolean }>;
type Profile = keyof typeof profiles;
const cache = new Map<string, FilterEntry>();
// Keep a small LRU of detached filters so reopening the workspace does not
// rebuild or PNG-encode the same maps. Detached nodes cannot affect painting.
const warm = new Map<string, FilterEntry>();
let serial = 0;
let defs: SVGDefsElement | null = null;
function ensureDefs() {
  if (defs) return defs;
  const svg = document.createElementNS(NS, "svg");
  svg.classList.add("gb-filter-defs");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("width", "0");
  svg.setAttribute("height", "0");
  defs = document.createElementNS(NS, "defs");
  svg.append(defs);
  document.body.append(svg);
  return defs;
}
function rasterize(w: number, h: number, radii: Radii, profile: Profile) {
  const lens = profiles[profile];
  const taps = lens.dispersion ? SPECTRUM : [[0, 1, 1, 1, 1]];
  // The 8-bit SVG map encodes signed local pixel offsets centered at 128.
  const scale = lens.amount * (lens.dispersion ? 4 : 2) * (255 / 254);
  const canvas = document.createElement("canvas");
  const ratio = Math.min(2, Math.max(1, devicePixelRatio));
  const pw = canvas.width = Math.ceil(w * ratio), ph = canvas.height = Math.ceil(h * ratio);
  const ctx = canvas.getContext("2d")!;
  const maps = taps.map(() => ctx.createImageData(pw, ph));
  const rim = ctx.createImageData(pw, ph);
  for (let y = 0; y < ph; y++) {
    for (let x = 0; x < pw; x++) {
      const point = roundedField((x + 0.5) * w / pw, (y + 0.5) * h / ph, w, h, radii);
      const [dx, dy, aberration] = lensVector(point, lens);
      const i = (y * pw + x) * 4;
      for (let j = 0; j < taps.length; j++) {
        const mul = (1 + taps[j][0] * aberration) * 255 / scale;
        const rgba = maps[j].data;
        rgba[i] = 128 + mul * dx;
        rgba[i + 1] = 128 + mul * dy;
        rgba[i + 3] = 255;
      }
      const glint = highlight(point, lens.ambient);
      const coverage = Math.max(0, Math.min(1, 0.85 + point.sd * 0.6));
      rim.data[i] = rim.data[i + 1] = rim.data[i + 2] = glint.white ? 255 : 0;
      rim.data[i + 3] = 255 * (lens.ambient ? 0.38 : 0.5) * glint.intensity * coverage;
    }
  }
  const encode = (pixels: ImageData) => {
    ctx.putImageData(pixels, 0, 0);
    return canvas.toDataURL();
  };
  return { scale, taps, maps: maps.map(encode), rim: encode(rim) };
}
function append(filter: SVGFilterElement, tag: keyof SVGElementTagNameMap, attrs: Record<string, string | number>) {
  const node = document.createElementNS(NS, tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, String(value));
  filter.append(node);
  return node;
}
function acquire(
  w: number,
  h: number,
  radii: Radii,
  dpr: number,
  profile: Profile,
): FilterEntry | null {
  const key = [w, h, ...radii, dpr, profile].join(":");
  const existing = cache.get(key);
  if (existing) {
    existing.refs++;
    return existing;
  }
  if (cache.size >= 128) return null;
  const reusable = warm.get(key);
  if (reusable) {
    warm.delete(key);
    reusable.refs = 1;
    cache.set(key, reusable);
    ensureDefs().append(reusable.node);
    return reusable;
  }
  const filter = document.createElementNS(NS, "filter"),
    id = "paritone-glass-" + ++serial;
  filter.id = id;
  // The defs SVG has no viewport. Percentage feImage dimensions resolve to zero
  // there, leaving a transparent displacement map that shifts the entire backdrop.
  filter.setAttribute("filterUnits", "userSpaceOnUse");
  filter.setAttribute("x", "0");
  filter.setAttribute("y", "0");
  filter.setAttribute("width", String(w));
  filter.setAttribute("height", String(h));
  filter.setAttribute("color-interpolation-filters", "sRGB");
  const { scale, taps, maps, rim } = rasterize(w, h, radii, profile);
  const { saturation, blur } = profiles[profile];
  let source = "SourceGraphic";
  if (saturation !== 1) {
    append(filter, "feColorMatrix", { in: source, type: "saturate", values: saturation, result: "vibrant" });
    source = "vibrant";
  }
  if (blur) {
    append(filter, "feGaussianBlur", { in: source, stdDeviation: blur, edgeMode: "duplicate", result: "frost" });
    source = "frost";
  }
  // SVG adds the premultiplied color taps. The host backdrop is opaque; thus
  // alpha is 1 at every tap, as in Kyant's seven equal alpha weights.
  for (let i = 0; i < maps.length; i++) {
    append(filter, "feImage", { href: maps[i], x: 0, y: 0, width: w, height: h, preserveAspectRatio: "none", result: `map${i}` });
    append(filter, "feDisplacementMap", { in: source, in2: `map${i}`, scale, xChannelSelector: "R", yChannelSelector: "G", result: `ray${i}` });
    if (maps.length === 1) break;
    const [, r, g, b] = taps[i];
    append(filter, "feColorMatrix", { in: `ray${i}`, values: `${r} 0 0 0 0  0 ${g} 0 0 0  0 0 ${b} 0 0  0 0 0 1 0`, result: i ? `weighted${i}` : "sum0" });
    if (i) append(filter, "feComposite", { in: `sum${i - 1}`, in2: `weighted${i}`, operator: "arithmetic", k2: 1, k3: 1, result: `sum${i}` });
  }
  ensureDefs().append(filter);
  const entry = { id, refs: 1, node: filter, key, rim };
  cache.set(key, entry);
  return entry;
}
function release(entry: FilterEntry | null) {
  if (!entry) return;
  if (--entry.refs === 0) {
    entry.node.remove();
    cache.delete(entry.key);
    warm.set(entry.key, entry);
    if (warm.size > 16) warm.delete(warm.keys().next().value!);
  }
}
export function attachGlassOptics(
  button: HTMLElement,
  material: HTMLElement,
  profile: Profile = "button",
) {
  let current: FilterEntry | null = null,
    last = "",
    queued = 0,
    visible = false,
    disposed = false;
  const supported = CSS.supports(
    "backdrop-filter",
    "url(#paritone-glass-probe)",
  ) && CSS.supports("backdrop-filter", "blur(1px)");
  const root = document.documentElement;
  const opaque = matchMedia("(prefers-reduced-transparency: reduce), (forced-colors: active)");
  const disabled = () => opaque.matches || root.dataset.glassRefraction === "off";
  const fallback = (reason: string) => {
    material.style.removeProperty("--gb-refraction");
    material.style.removeProperty("--kyant-rim");
    button.dataset.glassOptics = "frosted-fallback";
    button.dataset.glassFallback = reason;
  };
  if (!supported) {
    fallback("backdrop-filter-unavailable");
    return () => {
      delete button.dataset.glassFallback;
    };
  }
  const update = () => {
    queued = 0;
    if (
      disposed ||
      !visible ||
      document.hidden ||
      !button.isConnected ||
      !button.offsetWidth ||
      disabled()
    )
      return;
    const s = getComputedStyle(button),
      w = Math.round(button.offsetWidth),
      h = Math.round(button.offsetHeight),
      radii = [
        s.borderTopLeftRadius,
        s.borderTopRightRadius,
        s.borderBottomRightRadius,
        s.borderBottomLeftRadius,
      ].map((r) => Math.min(w / 2, h / 2, r.endsWith("%") ? h * parseFloat(r) / 100 : parseFloat(r) || 0)) as unknown as Radii,
      key = [w, h, ...radii, devicePixelRatio].join(":");
    if (key === last) return;
    last = key;
    release(current);
    current = null;
    if (w * h > 96_000 || h > 256) {
      fallback("geometry-budget");
      return;
    }
    current = acquire(w, h, radii, devicePixelRatio, profile);
    if (!current) {
      fallback("filter-cache-budget");
      return;
    }
    material.style.setProperty("--gb-refraction", `url(#${current.id})`);
    material.style.setProperty("--kyant-rim", `url("${current.rim}")`);
    button.dataset.glassOptics = "svg-backdrop";
    delete button.dataset.glassFallback;
  };
  const schedule = () => {
    if (!disposed && !queued) queued = requestAnimationFrame(update);
  };
  const suspend = () => {
    release(current);
    current = null;
    last = "";
    material.style.removeProperty("--gb-refraction");
    material.style.removeProperty("--kyant-rim");
    if (button.dataset.glassOptics === "svg-backdrop")
      button.dataset.glassOptics = "suspended";
  };
  const policyChanged = () => {
    if (disabled()) {
      cancelAnimationFrame(queued);
      queued = 0;
      suspend();
      warm.clear();
      fallback(opaque.matches ? "opaque-preference" : "refraction-disabled");
    } else schedule();
  };
  const resize = new ResizeObserver(schedule);
  resize.observe(button);
  const intersection = new IntersectionObserver((entries) => {
    visible = entries.some((e) => e.isIntersecting);
    if (visible) schedule();
    else suspend();
  });
  intersection.observe(button);
  const visibility = () => {
    if (document.hidden) suspend();
    else schedule();
  };
  window.addEventListener("resize", schedule);
  document.addEventListener("visibilitychange", visibility);
  const policy = new MutationObserver(policyChanged);
  policy.observe(root, { attributes: true, attributeFilter: ["data-glass-refraction"] });
  opaque.addEventListener("change", policyChanged);
  policyChanged();
  void document.fonts.ready.then(schedule);
  return () => {
    disposed = true;
    resize.disconnect();
    intersection.disconnect();
    policy.disconnect();
    opaque.removeEventListener("change", policyChanged);
    window.removeEventListener("resize", schedule);
    document.removeEventListener("visibilitychange", visibility);
    cancelAnimationFrame(queued);
    suspend();
    delete button.dataset.glassOptics;
    delete button.dataset.glassFallback;
  };
}
export function glassOpticsStats() {
  return {
    filters: cache.size,
    references: [...cache.values()].reduce((sum, e) => sum + e.refs, 0),
    idleLoops: 0,
  };
}
