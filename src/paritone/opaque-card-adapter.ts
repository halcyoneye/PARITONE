import {
  onOpaqueContextChange,
  opaqueRendererState,
  renderOpaqueCover,
  renderOpaquePanel,
  type OpaqueFrame,
} from "./opaque-material-renderer";

type Entry = {
  surface: HTMLElement;
  image?: HTMLImageElement;
  frame?: OpaqueFrame;
  signature: string;
  frameSignature?: string;
  nearViewport?: boolean;
  abort: AbortController;
  sourceObserver?: MutationObserver;
};
const entries = new Map<HTMLElement, Entry>();
const pending = new Set<Entry>();
// Keep only detached, static panel bitmaps; never cache user photographs here.
const panelCache = new Map<string, OpaqueFrame>();
const panelBudget = 4 * 1024 * 1024; // RGBA pixels, about 16 MiB.
let panelPixels = 0;
let scheduled = 0;
let resize: ResizeObserver | undefined;
let intersect: IntersectionObserver | undefined;
let theme: MutationObserver | undefined;
const contextListener = onOpaqueContextChange((lost) => {
  if (lost) for (const key of panelCache.keys()) takePanel(key)?.dispose();
  for (const entry of entries.values()) {
    entry.surface.classList.remove("ptcm-image-ready");
    entry.surface.dataset.opaqueState = lost ? "context-lost" : "pending";
    entry.signature = "";
    if (lost) entry.frameSignature = undefined;
    if (!lost) enqueue(entry);
  }
});
void contextListener; // One listener for this deferred application module, never one per card.

const pixels = ({ canvas }: OpaqueFrame) => canvas.width * canvas.height;
function takePanel(key: string) {
  const frame = panelCache.get(key);
  if (!frame) return;
  panelCache.delete(key);
  panelPixels -= pixels(frame);
  return frame;
}
function retireFrame(entry: Entry) {
  const { frame, frameSignature } = entry;
  if (!frame) return;
  if (
    entry.image ||
    !frameSignature ||
    opaqueRendererState.lost ||
    pixels(frame) > panelBudget
  ) {
    frame.dispose();
    return;
  }
  takePanel(frameSignature)?.dispose();
  panelCache.set(frameSignature, frame);
  panelPixels += pixels(frame);
  for (const key of panelCache.keys()) {
    if (panelPixels <= panelBudget) break;
    takePanel(key)?.dispose();
  }
}

function schedule() {
  if (pending.size && !scheduled && !document.hidden)
    scheduled = requestAnimationFrame(flush);
}
function enqueue(entry: Entry) {
  if (!entries.has(entry.surface)) return;
  if (!entry.image && !entry.nearViewport) return;
  pending.add(entry);
  schedule();
}

function flush() {
  scheduled = 0;
  let renderedPanel = false;
  for (const entry of pending) {
    pending.delete(entry);
    const { surface, image } = entry;
    if (!surface.isConnected || (image && !image.isConnected)) {
      releaseOpaqueCard(surface);
      continue;
    }
    if (
      image
        ? !image.complete || !image.naturalWidth || !image.naturalHeight
        : !entry.nearViewport
    )
      continue;
    // Hidden home remains mounted while other routes run. Render on its next
    // intersection/resize, never continuously while hidden or offscreen.
    if (!surface.checkVisibility()) continue;
    const style = getComputedStyle(image ?? surface);
    const width = parseFloat(style.width),
      height = parseFloat(style.height);
    if (!width || !height) continue;
    const ratio = Math.min(devicePixelRatio || 1, 2);
    const position = style.objectPosition;
    const tint = (
      style.getPropertyValue("--opaque-panel-tint") ||
      style.getPropertyValue("--card-tint")
    ).trim();
    const signature = [
      image ? "photo" : (surface.dataset.archiveId ?? "panel"),
      image ? image.currentSrc || image.src : tint,
      width,
      height,
      ratio,
      position,
    ].join("|");
    if (signature === entry.signature) continue;
    const cached = image ? undefined : takePanel(signature);
    if (!image && !cached && renderedPanel) {
      pending.add(entry);
      break;
    }
    try {
      if (!image && !cached) renderedPanel = true;
      const frame =
        cached ??
        (image
          ? renderOpaqueCover(image, width, height, position, ratio)
          : renderOpaquePanel(tint, width, height, ratio));
      frame.canvas.dataset.opaqueSize = `${width},${height}`;
      frame.canvas.className = "ptcm-render";
      frame.canvas.setAttribute("aria-hidden", "true");
      if (entry.frame) entry.frame.canvas.replaceWith(frame.canvas);
      else if (image) image.after(frame.canvas);
      else surface.prepend(frame.canvas);
      retireFrame(entry);
      entry.frame = frame;
      entry.frameSignature = entry.signature = signature;
      surface.dataset.opaqueState = "ready";
      surface.classList.add("ptcm-image-ready");
    } catch {
      surface.classList.remove("ptcm-image-ready");
      surface.dataset.opaqueState = opaqueRendererState.lost
        ? "context-lost"
        : "unavailable";
    }
  }
  schedule();
}

function observers() {
  theme ??= new MutationObserver(() => {
    // Image pixels stay unchanged; only theme-colored panel textures need refreshing.
    for (const entry of entries.values()) if (!entry.image) enqueue(entry);
  });
  theme.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme", "data-accent-palette"],
  });
  resize ??= new ResizeObserver((records) => {
    for (const { target } of records) {
      const entry = entries.get(target as HTMLElement);
      if (entry) enqueue(entry);
    }
  });
  intersect ??= new IntersectionObserver((records) => {
    for (const { target, isIntersecting } of records) {
      const entry = entries.get(target as HTMLElement);
      if (!entry) continue;
      if (!entry.image) entry.nearViewport = isIntersecting;
      if (isIntersecting) enqueue(entry);
    }
  });
}

export function attachOpaqueCard(surface: HTMLElement) {
  const image = surface.querySelector<HTMLImageElement>(":scope > img");
  if (!image) return;
  let entry = entries.get(surface);
  if (entry?.image !== image) {
    if (entry) releaseOpaqueCard(surface);
    entry = { surface, image, signature: "", abort: new AbortController() };
    entries.set(surface, entry);
    const target = entry;
    entry.sourceObserver = new MutationObserver(() => {
      target.surface.classList.remove("ptcm-image-ready");
      target.surface.dataset.opaqueState = "pending";
      target.signature = "";
      enqueue(target);
    });
    entry.sourceObserver.observe(image, {
      attributes: true,
      attributeFilter: ["src", "srcset"],
    });
    image.addEventListener(
      "load",
      () => {
        target.signature = "";
        enqueue(target);
      },
      { signal: entry.abort.signal },
    );
    image.addEventListener("error", () => releaseOpaqueCard(surface), {
      signal: entry.abort.signal,
    });
    observers();
    resize!.observe(surface);
    intersect!.observe(surface);
    surface.dataset.opaqueState = "pending";
  }
  enqueue(entry);
}

export function attachOpaquePanel(surface: HTMLElement) {
  if (
    !surface.isConnected ||
    !getComputedStyle(surface).getPropertyValue("--card-tint").trim()
  )
    return;
  if (!entries.has(surface)) {
    entries.set(surface, {
      surface,
      signature: "",
      abort: new AbortController(),
    });
    observers();
    resize!.observe(surface);
    intersect!.observe(surface);
    surface.dataset.opaqueState = "pending";
  }
  enqueue(entries.get(surface)!);
}

export function releaseOpaqueCard(surface: HTMLElement) {
  const entry = entries.get(surface);
  if (!entry) return;
  pending.delete(entry);
  entries.delete(surface);
  entry.abort.abort();
  entry.sourceObserver?.disconnect();
  resize?.unobserve(surface);
  intersect?.unobserve(surface);
  entry.frame?.canvas.remove();
  retireFrame(entry);
  surface.classList.remove("ptcm-image-ready");
  delete surface.dataset.opaqueState;
  if (!entries.size) {
    theme?.disconnect();
    theme = undefined;
    resize?.disconnect();
    resize = undefined;
    intersect?.disconnect();
    intersect = undefined;
    cancelAnimationFrame(scheduled);
    scheduled = 0;
  }
}

export function releaseOpaqueCards(root: HTMLElement) {
  for (const surface of entries.keys())
    if (surface === root || root.contains(surface) || !surface.isConnected)
      releaseOpaqueCard(surface);
}

export function opaqueCardStats() {
  return {
    entries: entries.size,
    pending: pending.size,
    scheduled: !!scheduled,
    ...opaqueRendererState,
  };
}
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible")
    for (const entry of entries.values()) enqueue(entry);
});
