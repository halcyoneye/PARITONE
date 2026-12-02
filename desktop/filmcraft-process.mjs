import { spawn } from "node:child_process";
import { endianness } from "node:os";
import { isAbsolute } from "node:path";

const HEADER_BYTES = 56;
const MAX_SIDE = 4096;
const MAX_PIXELS = 1800 * 1800;
const MAX_DIAGNOSTIC_BYTES = 2048;

function packRequest(source, reference, wholeReference, controls, size) {
  const header = Buffer.alloc(HEADER_BYTES);
  header.write("FCQ1", 0);
  header.writeUInt32LE(size, 4);
  if (controls.intent !== "natural" && controls.intent !== "palette")
    throw new Error("FilmCraft: invalid intent");
  header.writeUInt32LE(controls.intent === "palette" ? 1 : 0, 8);
  const strengths = [
    controls.styleStrength,
    controls.toneStrength,
    controls.chromaStrength,
    controls.neutralProtection,
    controls.warmProtection,
  ];
  for (const [i, value] of strengths.entries()) {
    if (!Number.isFinite(value) || value < 0 || value > 1)
      throw new Error("FilmCraft: invalid control value");
    header.writeFloatLE(value, 12 + i * 4);
  }
  const images = [source, reference, wholeReference];
  /** @type {Buffer<ArrayBufferLike>[]} */
  const packets = [header];
  for (const [i, image] of images.entries()) {
    if (i === 2 && image == null) continue;
    const { w, h, px } = image;
    if (
      ![w, h].every((n) => Number.isInteger(n) && n > 0 && n <= MAX_SIDE) ||
      w * h > MAX_PIXELS ||
      !(px instanceof Float32Array) ||
      px.length !== w * h * 4
    )
      throw new Error("FilmCraft: invalid analysis shape");
    header.writeUInt32LE(w, 32 + i * 8);
    header.writeUInt32LE(h, 36 + i * 8);
    // The requesting service owns these immutable analysis frames until close.
    const raster = endianness() === "LE"
      ? Buffer.from(px.buffer, px.byteOffset, px.byteLength)
      : Buffer.allocUnsafe(px.byteLength);
    if (endianness() !== "LE")
      for (let p = 0; p < px.length; p++) raster.writeFloatLE(px[p], p * 4);
    packets.push(raster);
  }
  return packets;
}

/**
 * Run one private FCQ1 calculation. Return PARITONE's blue-fastest Lut3D
 * layout, not the red-fastest layout of the wire format and Cube files.
 * Resolve/reject only after the child closes.
 * The owning desktop service must pass a shutdown/cancel signal and stay alive
 * until cleanup completes; stopping an intermediary worker is not cancellation.
 * @param {string} executable A trusted, application-resolved absolute path.
 * @param {{source: {w: number, h: number, px: Float32Array}, reference: {w: number, h: number, px: Float32Array}, wholeReference?: {w: number, h: number, px: Float32Array}, controls: {intent: string, styleStrength: number, toneStrength: number, chromaStrength: number, neutralProtection: number, warmProtection: number}, size?: number, timeoutMs?: number, signal?: AbortSignal}} request
 * @returns {Promise<{size: number, data: Float32Array}>}
 */
export async function runFilmCraft(
  executable,
  {
    source,
    reference,
    wholeReference,
    controls,
    size = 33,
    timeoutMs = 15_000,
    signal,
  },
) {
  if (!isAbsolute(executable))
    throw new Error("FilmCraft: expected installed component path");
  if (!Number.isInteger(size) || size < 2 || size > 65)
    throw new Error("FilmCraft: invalid lattice size");
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60_000)
    throw new Error("FilmCraft: invalid deadline");
  signal?.throwIfAborted();
  const packets = packRequest(
    source,
    reference,
    wholeReference,
    controls,
    size,
  );
  const expected = 8 + size ** 3 * 12;

  return new Promise((resolve, reject) => {
    const child = spawn(executable, [], {
      shell: false,
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
    });
    const result = Buffer.allocUnsafe(expected);
    let received = 0;
    let diagnostic = Buffer.alloc(0);
    let failure;
    let inputError;
    const stop = (error) => {
      failure ??= error;
      child.stdin.destroy();
      child.kill("SIGKILL");
    };
    const abort = () =>
      stop(signal.reason ?? new Error("FilmCraft: cancelled"));
    signal?.addEventListener("abort", abort, { once: true });
    const timeout = setTimeout(
      () => stop(new Error("FilmCraft: calculation timed out")),
      timeoutMs,
    );
    child.on("error", (error) => {
      const kind = "code" in error ? error.code : error.name;
      failure ??= new Error(
        `FilmCraft: cannot start or control the native component (${kind})`,
        { cause: error },
      );
    });
    child.stdin.on("error", (error) => {
      inputError ??= error;
    });
    child.stdout.on("error", stop);
    child.stderr.on("error", stop);
    child.stdout.on("data", (chunk) => {
      if (failure) return;
      if (received + chunk.length > expected)
        return stop(new Error("FilmCraft: oversized response"));
      chunk.copy(result, received);
      received += chunk.length;
    });
    child.stderr.on("data", (chunk) => {
      if (diagnostic.length < MAX_DIAGNOSTIC_BYTES)
        diagnostic = Buffer.concat([
          diagnostic,
          chunk.subarray(0, MAX_DIAGNOSTIC_BYTES - diagnostic.length),
        ]);
    });
    child.once("close", (code) => {
      clearTimeout(timeout);
      signal?.removeEventListener("abort", abort);
      if (failure) return reject(failure);
      if (code !== 0)
        return reject(
          new Error(
            `FilmCraft: native calculation failed (${code ?? "signal"}) ${diagnostic.toString("utf8").trim()}`,
          ),
        );
      if (
        inputError ||
        received !== expected ||
        result.toString("ascii", 0, 4) !== "FCR1" ||
        result.readUInt32LE(4) !== size
      )
        return reject(
          new Error("FilmCraft: invalid or incomplete native response"),
        );
      const data = new Float32Array(size ** 3 * 3);
      let offset = 8;
      for (let b = 0; b < size; b++) {
        for (let g = 0; g < size; g++) {
          for (let r = 0; r < size; r++) {
            const index = ((r * size + g) * size + b) * 3;
            for (let c = 0; c < 3; c++, offset += 4) {
              const value = result.readFloatLE(offset);
              if (!Number.isFinite(value) || value < 0 || value > 1)
                return reject(
                  new Error("FilmCraft: invalid native lattice value"),
                );
              data[index + c] = value;
            }
          }
        }
      }
      resolve({ size, data });
    });
    for (const part of packets) child.stdin.write(part);
    child.stdin.end();
  });
}
