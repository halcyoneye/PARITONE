/**
 * The photo pipeline's pixel work, on a thread of its own.
 *
 * Decoding a camera JPEG and getting its pixels into the shape the analysis and the viewer's
 * layers want used to happen on the frame thread: \`createImageBitmap\`'s resize handoff, the
 * draw into the analysis canvas and the read back out of it. Measured on this machine
 * (2026-09-26, the 41.6 MP source) each of those landing points was a 30-95 ms block, and they
 * landed either inside the card's rise or a second later on a rail that said 载入中…, which is
 * exactly where the reader sees a stutter. None of the work needs the frame thread, so it is
 * done here and the answer travels by transfer: an \`ImageBitmap\` for whoever wants to paint it,
 * and the \`ImageData\` buffer for the analysis, with no copy at the handover.
 */
type PixelRequest = {
  id: number;
  blob: Blob;
  maxEdge: number | null;
  original: { width: number; height: number } | null;
  wantData: boolean;
  wantRgb: boolean;
  preserveAlpha?: boolean;
};

type Reply = {
  id: number;
  bitmap?: ImageBitmap;
  data?: Uint8ClampedArray | null;
  rgb?: Uint8ClampedArray | null;
  width?: number;
  height?: number;
  originalWidth?: number;
  originalHeight?: number;
  error?: string;
};

/** The worker's own side of the global scope, spelled out so this file needs no worker lib. */
const scope = self as unknown as {
  onmessage: ((event: MessageEvent<PixelRequest>) => void) | null;
  postMessage: (message: Reply, transfer?: Transferable[]) => void;
};

scope.onmessage = (event: MessageEvent<PixelRequest>) => {
  void handle(event.data);
};

async function handle(request: PixelRequest): Promise<void> {
  try {
    const pixels = await extract(
      request.blob,
      request.original,
      request.maxEdge,
      request.wantData,
      request.wantRgb,
      request.preserveAlpha,
    );
    const reply: Reply = {
      id: request.id,
      bitmap: pixels.bitmap,
      data: pixels.data,
      rgb: pixels.rgb,
      width: pixels.width,
      height: pixels.height,
      originalWidth: pixels.originalWidth,
      originalHeight: pixels.originalHeight,
    };
    const transfer: Transferable[] = [pixels.bitmap];
    if (reply.data) transfer.push(reply.data.buffer as ArrayBuffer);
    if (reply.rgb) transfer.push(reply.rgb.buffer as ArrayBuffer);
    scope.postMessage(reply, transfer);
  } catch (error) {
    const reply: Reply = {
      id: request.id,
      error: error instanceof Error ? error.message : String(error),
    };
    scope.postMessage(reply);
  }
}

/**
 * Decode at the size the caller will actually use.
 *
 * \`createImageBitmap\` resizes as it decodes, so a 6000-pixel camera file that will be analysed
 * at 1400 never exists as a 24-megapixel bitmap anywhere. \`original\` is the post-orientation size
 * when the caller already knows it (every stored photo records it); without it the decode
 * returns the file's own size and the caller scales.
 *
 * The result is checked against the requested aspect ratio, because EXIF rotation and the resize
 * hint can disagree about which edge is which. A photo that came back rotated would be a wrong
 * result rather than a slow one, so a mismatch falls back to a plain decode.
 */
async function decodeBitmap(
  blob: Blob,
  original: { width: number; height: number } | null,
  maxEdge: number | null,
): Promise<ImageBitmap> {
  if (
    !original ||
    !maxEdge ||
    Math.max(original.width, original.height) <= maxEdge
  ) {
    return createImageBitmap(blob, { imageOrientation: "from-image" });
  }
  const scale = maxEdge / Math.max(original.width, original.height);
  const resizeWidth = Math.max(1, Math.round(original.width * scale));
  const resizeHeight = Math.max(1, Math.round(original.height * scale));
  const bitmap = await createImageBitmap(blob, {
    imageOrientation: "from-image",
    resizeWidth,
    resizeHeight,
    resizeQuality: "high",
  });
  const wanted = resizeWidth / resizeHeight;
  const got = bitmap.width / bitmap.height;
  if (Math.abs(got / wanted - 1) > 0.02) {
    bitmap.close();
    return createImageBitmap(blob, { imageOrientation: "from-image" });
  }
  return bitmap;
}

async function extract(
  blob: Blob,
  original: { width: number; height: number } | null,
  maxEdge: number | null,
  wantData: boolean,
  wantRgb: boolean,
  preserveAlpha = false,
): Promise<{
  bitmap: ImageBitmap;
  data: Uint8ClampedArray | null;
  rgb: Uint8ClampedArray | null;
  width: number;
  height: number;
  originalWidth: number;
  originalHeight: number;
}> {
  const bitmap = await decodeBitmap(blob, original, maxEdge);
  const originalWidth = original?.width ?? bitmap.width;
  const originalHeight = original?.height ?? bitmap.height;
  const scale = maxEdge
    ? Math.min(1, maxEdge / Math.max(originalWidth, originalHeight))
    : 1;
  const width = Math.max(1, Math.round(originalWidth * scale));
  const height = Math.max(1, Math.round(originalHeight * scale));
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) {
    bitmap.close();
    throw new Error("无法创建画布上下文");
  }
  // Fill first: a transparent PNG would otherwise yield black RGB values.
  if (!preserveAlpha) {
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
  }
  context.drawImage(bitmap, 0, 0, width, height);
  const rgba = context.getImageData(0, 0, width, height).data;
  return {
    bitmap,
    data: wantData ? rgba : null,
    rgb: wantRgb ? rgbaToRgb(rgba) : null,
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
