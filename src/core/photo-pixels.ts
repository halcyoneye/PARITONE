/**
 * Decode a photo's pixels without stopping the frame thread.
 *
 * The work itself lives in photo-pixels.worker.ts; this is the caller's side of it. The worker is
 * started on first use and again on the entry gate, so a reader's first project pays neither for
 * starting a thread nor for the image decoder's own first-call setup in the middle of the entry.
 * Every request falls back to the main thread when a worker cannot run, and the answer has the
 * same shape either way, so no caller has to know which path it got.
 */
export type PhotoPixels = {
  /** The decoded photo at width×height; the caller owns it and closes it. */
  bitmap: ImageBitmap;
  /** RGBA pixels when a caller needs to paint the exact decoded surface, else null. */
  data: Uint8ClampedArray<ArrayBuffer> | null;
  /** Interleaved RGB pixels for the colour engine, else null. */
  rgb: Uint8ClampedArray<ArrayBuffer> | null;
  width: number;
  height: number;
  /** Post-orientation size before the analysis downscale. */
  originalWidth: number;
  originalHeight: number;
};

type WorkerReply = {
  id: number;
  bitmap?: ImageBitmap;
  data?: Uint8ClampedArray<ArrayBuffer> | null;
  rgb?: Uint8ClampedArray<ArrayBuffer> | null;
  width?: number;
  height?: number;
  originalWidth?: number;
  originalHeight?: number;
  error?: string;
};

type Waiting = {
  resolve: (pixels: PhotoPixels) => void;
  reject: (error: Error) => void;
};

/** The error a worker that cannot run produces, as opposed to one the decode itself produced. */
const WORKER_LOST = "photo-pixels-worker-lost";

let worker: Worker | null = null;
let workerUnavailable = false;
let nextRequest = 0;
const waiting = new Map<number, Waiting>();

function startWorker(): Worker | null {
  if (worker) return worker;
  if (workerUnavailable) return null;
  if (
    typeof Worker === "undefined" ||
    typeof OffscreenCanvas === "undefined" ||
    typeof createImageBitmap !== "function"
  ) {
    workerUnavailable = true;
    return null;
  }
  try {
    worker = new Worker(new URL("./photo-pixels.worker.ts", import.meta.url), {
      type: "module",
    });
  } catch {
    worker = null;
    workerUnavailable = true;
    return null;
  }
  worker.onmessage = (event: MessageEvent<WorkerReply>) => {
    const reply = event.data;
    const entry = waiting.get(reply.id);
    if (!entry) {
      reply.bitmap?.close();
      return;
    }
    waiting.delete(reply.id);
    if (reply.error || !reply.bitmap) {
      reply.bitmap?.close();
      entry.reject(new Error(reply.error ?? "无法读取照片"));
      return;
    }
    entry.resolve({
      bitmap: reply.bitmap,
      data: reply.data ?? null,
      rgb: reply.rgb ?? null,
      width: reply.width ?? reply.bitmap.width,
      height: reply.height ?? reply.bitmap.height,
      originalWidth: reply.originalWidth ?? reply.bitmap.width,
      originalHeight: reply.originalHeight ?? reply.bitmap.height,
    });
  };
  // A worker that cannot start at all — a blocked script URL, a thread the system refuses —
  // leaves the callers on the main-thread path rather than failing the open.
  worker.onerror = () => {
    workerUnavailable = true;
    worker?.terminate();
    worker = null;
    const lost = new Error(WORKER_LOST);
    for (const [, entry] of waiting) entry.reject(lost);
    waiting.clear();
  };
  return worker;
}

function ask(
  active: Worker,
  blob: Blob,
  original: { width: number; height: number } | null,
  maxEdge: number | null,
  wantData: boolean,
  wantRgb: boolean,
  preserveAlpha = false,
): Promise<PhotoPixels> {
  return new Promise((resolve, reject) => {
    const id = ++nextRequest;
    waiting.set(id, { resolve, reject });
    active.postMessage({
      id,
      blob,
      original,
      maxEdge,
      wantData,
      wantRgb,
      preserveAlpha,
    });
  });
}

/** What the worker cannot do without, done here instead: the same steps, on the frame thread. */
async function onMainThread(
  blob: Blob,
  original: { width: number; height: number } | null,
  maxEdge: number | null,
  wantData: boolean,
  wantRgb: boolean,
  preserveAlpha = false,
): Promise<PhotoPixels> {
  let bitmap: ImageBitmap;
  if (
    !original ||
    !maxEdge ||
    Math.max(original.width, original.height) <= maxEdge
  ) {
    bitmap = await createImageBitmap(blob, { imageOrientation: "from-image" });
  } else {
    const scale = maxEdge / Math.max(original.width, original.height);
    const resizeWidth = Math.max(1, Math.round(original.width * scale));
    const resizeHeight = Math.max(1, Math.round(original.height * scale));
    bitmap = await createImageBitmap(blob, {
      imageOrientation: "from-image",
      resizeWidth,
      resizeHeight,
      resizeQuality: "high",
    });
    const wanted = resizeWidth / resizeHeight;
    if (Math.abs(bitmap.width / bitmap.height / wanted - 1) > 0.02) {
      bitmap.close();
      bitmap = await createImageBitmap(blob, {
        imageOrientation: "from-image",
      });
    }
  }
  const originalWidth = original?.width ?? bitmap.width;
  const originalHeight = original?.height ?? bitmap.height;
  const scale = maxEdge
    ? Math.min(1, maxEdge / Math.max(originalWidth, originalHeight))
    : 1;
  const width = Math.max(1, Math.round(originalWidth * scale));
  const height = Math.max(1, Math.round(originalHeight * scale));
  if (!wantData && !wantRgb) {
    return {
      bitmap,
      data: null,
      rgb: null,
      width,
      height,
      originalWidth,
      originalHeight,
    };
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("无法创建画布上下文");
  if (!preserveAlpha) {
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
  }
  context.drawImage(bitmap, 0, 0, width, height);
  const rgba = context.getImageData(0, 0, width, height).data;
  const rgb = wantRgb ? rgbaToRgb(rgba) : null;
  return {
    bitmap,
    data: wantData ? rgba : null,
    rgb,
    width,
    height,
    originalWidth,
    originalHeight,
  };
}

function rgbaToRgb(rgba: Uint8ClampedArray): Uint8ClampedArray<ArrayBuffer> {
  const rgb = new Uint8ClampedArray((rgba.length / 4) * 3);
  for (let source = 0, target = 0; source < rgba.length; source += 4) {
    rgb[target++] = rgba[source];
    rgb[target++] = rgba[source + 1];
    rgb[target++] = rgba[source + 2];
  }
  return rgb;
}

/**
 * Decode a blob to the pixels the caller asked for.
 *
 * \`maxEdge\` is the longest edge the caller can use and \`original\` its post-orientation size when
 * it is known; together they let the decode happen at the size the caller wants instead of at the
 * file's own. With \`wantData\` the answer also carries the RGBA pixels the analysis fits from.
 */
export async function decodePhotoPixels(
  blob: Blob,
  original: { width: number; height: number } | null,
  maxEdge: number | null,
  wantData: boolean,
  wantRgb = false,
  preserveAlpha = false,
): Promise<PhotoPixels> {
  const active = startWorker();
  if (active) {
    try {
      return await ask(
        active,
        blob,
        original,
        maxEdge,
        wantData,
        wantRgb,
        preserveAlpha,
      );
    } catch (error) {
      if (!(error instanceof Error) || error.message !== WORKER_LOST)
        throw error;
    }
  }
  return onMainThread(
    blob,
    original,
    maxEdge,
    wantData,
    wantRgb,
    preserveAlpha,
  );
}

/**
 * Pay the pipeline's one-time costs on the gate, where a held thread cannot be seen.
 *
 * The JPEG encoder's first use is in the rail's own thumbnail (measured 2026-09-26: the first
 * \`toBlob\` of a session blocks 41-54 ms and the second 7-13 ms), and the image decoder's first
 * use is the reader's first photo. Both belong to the same few hundred milliseconds as the
 * viewer's prewarm, on the one screen the reader is not watching move.
 */
let photoPixelsWarmed = false;
export function warmPhotoPixels(): void {
  // Idempotent: every call site exists to pay the pipeline's FIRST use, and the opening's own
  // fallback copy (ARRAY_ENTRY - 1.5, on the moving cover) runs after the gate already has.
  // Measured 2026-09-26: the second run of this pass on the moving picture cost four held frames
  // of 57, 58, 64 and 82 ms inside 300 ms.
  if (photoPixelsWarmed) return;
  photoPixelsWarmed = true;
  const canvas = document.createElement("canvas");
  canvas.width = 4;
  canvas.height = 4;
  const context = canvas.getContext("2d");
  if (context) {
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, 4, 4);
  }
  canvas.toBlob(
    (blob) => {
      if (!blob) return;
      const active = startWorker();
      if (!active) return;
      ask(active, blob, null, null, true, false).then(
        (pixels) => pixels.bitmap.close(),
        () => {},
      );
    },
    "image/jpeg",
    0.6,
  );
}
