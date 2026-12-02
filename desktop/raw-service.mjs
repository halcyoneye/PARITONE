import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile, stat, rename, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { freemem } from "node:os";
import { join, dirname, extname } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { attachTiffExif, safeExif } from "./exif-whitelist.mjs";
import {
  normalizeRawSettings,
  RAW_DEFAULTS,
  RAW_EXTENSIONS,
} from "./raw-settings.mjs";

const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
export function rawExecutable() {
  const resources = /** @type {NodeJS.Process & {resourcesPath?:string}} */ (
    process
  ).resourcesPath;
  return resources && existsSync(join(resources, "native", "paritone-raw.exe"))
    ? join(resources, "native", "paritone-raw.exe")
    : fileURLToPath(
        new URL("../dist/native/paritone-raw.exe", import.meta.url),
      );
}
export async function rawIdentity(executable = rawExecutable()) {
  const components = [];
  for (const file of [
    executable,
    join(dirname(executable), "paritone-libraw.exe"),
    join(dirname(executable), "libraw.dll"),
  ])
    components.push(
      hash(
        await readFile(file).catch(() => {
          throw new Error(
            "RAW_COMPONENT: 显影组件缺失或无法读取，请重新构建或修复 PARITONE 安装",
          );
        }),
      ),
    );
  const fingerprint = hash(JSON.stringify(components));
  return { protocol: 1, version: 1, colorPolicy: 1, fingerprint };
}
// A candidate extension only requests native recognition; it never proves RAW support.
// Some legacy sensor files have no common container signature, and media cache paths
// have no original suffix. Pass the original name when examining a cached file.
export async function couldBeRaw(input, name = input) {
  if (RAW_EXTENSIONS.includes(extname(name).slice(1).toLowerCase()))
    return true;
  const { open } = await import("node:fs/promises");
  const f = await open(input, "r");
  try {
    const b = Buffer.alloc(64);
    const { bytesRead } = await f.read(b, 0, 64, 0);
    if (bytesRead < 4) return false;
    return (
      b.toString("ascii", 0, 2) === "II" ||
      b.toString("ascii", 0, 2) === "MM" ||
      b.toString("ascii", 0, 16).startsWith("FUJIFILMCCD-RAW") ||
      b.toString("ascii", 0, 4) === "\0MRM" ||
      b.toString("ascii", 0, 4) === "FOVb" ||
      (b.toString("ascii", 4, 8) === "ftyp" &&
        /crx |CR3 /.test(b.toString("ascii", 8, 64)))
    );
  } finally {
    await f.close();
  }
}
export class RawService {
  constructor(root, executable = rawExecutable()) {
    this.root = root;
    this.executable = executable;
    this.child = null;
    this.pending = new Map();
    this.chain = Promise.resolve();
    this.cancelled = new Set();
    this.active = "";
    this.idle = null;
    this.closed = false;
    this.librawChild = null;
    this.librawReject = null;
    this.stopping = Promise.resolve();
  }
  stop(reason = "RAW_CANCELLED: 显影已取消") {
    clearTimeout(this.idle);
    this.idle = null;
    const child = this.child;
    this.child = null;
    for (const p of this.pending.values()) p.reject(new Error(reason));
    this.pending.clear();
    const other = this.librawChild;
    this.librawChild = null;
    this.librawReject?.(new Error(reason));
    this.librawReject = null;
    const exits = [child, other].filter(Boolean).map((process) => new Promise((resolve) => {
      if (process.exitCode !== null || process.signalCode !== null || !process.pid) { resolve(undefined); return; }
      process.once('close', () => resolve(undefined));
      process.kill();
    }));
    this.stopping = Promise.all([this.stopping, ...exits]).then(() => undefined);
    return this.stopping;
  }
  cancel(id) {
    this.cancelled.add(id);
    if (this.cancelled.size > 512)
      this.cancelled.delete(this.cancelled.values().next().value);
    if (this.active === id) this.stop();
  }
  close() {
    this.closed = true;
    return this.stop("RAW_CANCELLED: 应用正在关闭");
  }
  async rpc(message) {
    if (this.closed || this.cancelled.has(this.active)) throw new Error("RAW_CANCELLED: 显影已取消");
    clearTimeout(this.idle);
    if (!this.child) {
      const child = spawn(this.executable, [], {
        windowsHide: true,
        stdio: ["pipe", "pipe", "pipe"],
      });
      this.child = child;
      const lines = createInterface({ input: child.stdout });
      lines.on("line", (line) => {
        if (this.child !== child) return;
        try {
          const r = JSON.parse(line),
            p = this.pending.get(r.id);
          if (!p) return;
          this.pending.delete(r.id);
          r.ok ? p.resolve(r.value) : p.reject(new Error(r.error));
        } catch {
          this.stop("RAW_PROTOCOL: 显影组件返回无效数据");
        }
      });
      child.stderr.on("data", () => {});
      child.on("error", (e) => {
        if (this.child === child)
          this.stop(`RAW_COMPONENT: 无法运行显影组件：${e.message}`);
      });
      child.on("exit", () => {
        lines.close();
        if (this.child === child) this.stop("RAW_COMPONENT: 显影组件意外退出");
      });
    }
    const id = randomUUID();
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.child.stdin.write(
        JSON.stringify({ ...message, protocol: 1, id }) + "\n",
        (e) => {
          if (e) this.stop("RAW_COMPONENT: 无法发送显影请求");
        },
      );
    });
  }
  async photocraft(
    input,
    normalized,
    saved,
    temporary,
    memoryBudget,
    onProgress,
  ) {
    const previewPath = join(temporary, "camera.jpg");
    const info = await this.rpc({
      action: "open",
      input,
      previewOutput: previewPath,
      memoryBudget,
      sourceHash: saved?.sourceHash,
    });
    if (!info.isRaw) return null;
    let reference;
    if (!info.hasCalibration && !saved?.look) {
      if (!info.hasPreview)
        throw new Error(
          "RAW_COLOR_UNSUPPORTED: 此相机缺少可用色彩标定，请先转换为 TIFF",
        );
      const pm = await sharp(previewPath).metadata();
      let pipe = sharp(previewPath, { limitInputPixels: 100_000_000 });
      // Honor the JPEG's own orientation first, otherwise the RAW's orientation.
      const orientation =
        pm.orientation && pm.orientation !== 1
          ? pm.orientation
          : info.orientation;
      pipe = pipe.autoOrient();
      if ((!pm.orientation || pm.orientation === 1) && orientation !== 1) {
        if ([2, 5, 7].includes(orientation)) pipe = pipe.flop();
        if (orientation === 4) pipe = pipe.flip();
        if (orientation === 3) pipe = pipe.rotate(180);
        if ([5, 6].includes(orientation)) pipe = pipe.rotate(90);
        if ([7, 8].includes(orientation)) pipe = pipe.rotate(270);
      }
      if (pm.icc || !info.previewAdobeRgb) pipe = pipe.withIccProfile("srgb");
      const r = await pipe
        .resize(1600, 1600, { fit: "inside", withoutEnlargement: true })
        .toColourspace("srgb")
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      const path = join(temporary, "reference.rgb");
      await writeFile(path, r.data);
      if (!pm.icc && info.previewAdobeRgb)
        await this.rpc({
          action: "convert-preview",
          input: path,
          output: path,
        });
      reference = { path, width: r.info.width, height: r.info.height };
    }
    onProgress({ stage: "raw-develop" });
    const output = join(temporary, "srgb.rgb"),
      iccOutput = join(temporary, "srgb.icc");
    const developed = await this.rpc({
      action: "develop",
      sourceHash: info.sourceHash,
      settings: normalized,
      look: saved?.look,
      reference,
      output,
      iccOutput,
      memoryBudget,
    });
    return { info, developed, output, iccOutput };
  }
  async libraw(input, settings, saved, temporary, memoryBudget, onProgress) {
    if ((await stat(input)).size > 512 * 1024 ** 2)
      throw new Error("RAW_LIMIT: file exceeds 512 MiB");
    const sourceHash = hash(await readFile(input));
    if (this.closed || this.cancelled.has(this.active)) throw new Error("RAW_CANCELLED: 显影已取消");
    if (saved?.sourceHash && saved.sourceHash !== sourceHash)
      throw new Error("RAW_SOURCE_CHANGED: input hash differs");
    const output = join(temporary, "libraw.rgb"),
      iccOutput = join(temporary, "libraw.icc");
    onProgress({ stage: "raw-decode" });
    const result = await new Promise((resolve, reject) => {
      const child = spawn(
        join(dirname(this.executable), "paritone-libraw.exe"),
        [
          input,
          output,
          settings.whiteBalance,
          String(settings.temperature),
          String(settings.tint),
          String(settings.exposure),
          String(settings.highlights),
          String(settings.shadows),
          String(memoryBudget),
        ],
        { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] },
      );
      this.librawChild = child;
      this.librawReject = reject;
      let stdout = "",
        stderr = "";
      child.stdout.on("data", (b) => {
        stdout += b;
        if (stdout.length > 1024 * 1024)
          this.stop("RAW_PROTOCOL: response exceeds limit");
      });
      child.stderr.on("data", (b) => {
        stderr = (stderr + b).slice(-4096);
      });
      child.on("error", () => {
        if (this.librawChild === child) {
          this.librawChild = null;
          this.librawReject = null;
          reject(new Error("RAW_COMPONENT: LibRaw backend is unavailable"));
        }
      });
      child.on("close", (code) => {
        if (this.librawChild !== child) return;
        this.librawChild = null;
        this.librawReject = null;
        if (code !== 0) {
          reject(
            new Error(
              /RAW_[A-Z_]+:/.test(stderr)
                ? stderr.trim()
                : "RAW_DECODE: LibRaw backend stopped",
            ),
          );
          return;
        }
        try {
          resolve(JSON.parse(stdout));
        } catch {
          reject(new Error("RAW_PROTOCOL: invalid LibRaw response"));
        }
      });
    });
    if (!result.isRaw) return null;
    if (
      !Number.isInteger(result.width) ||
      !Number.isInteger(result.height) ||
      result.width <= 0 ||
      result.height <= 0 ||
      result.width * result.height > 100_000_000 ||
      result.previewFallback !== false
    )
      throw new Error("RAW_PROTOCOL: invalid LibRaw dimensions");
    onProgress({ stage: "raw-develop" });
    await this.rpc({ action: "profile", output: iccOutput });
    return {
      info: { ...result, sourceHash, format: "LibRaw RAW", hasPreview: false },
      developed: { ...result, look: null },
      output,
      iccOutput,
    };
  }
  async develop(
    input,
    settings = RAW_DEFAULTS,
    saved = null,
    requestId = randomUUID(),
    onProgress = (_progress) => {},
    previewOnly = false,
    expectedFingerprint = undefined,
  ) {
    const normalized = normalizeRawSettings(settings);
    const work = async () => {
      await this.stopping;
      if (this.closed || this.cancelled.has(requestId))
        throw new Error("RAW_CANCELLED: 显影已取消");
      this.active = requestId;
      const temporary = join(this.root, "raw-temporary", randomUUID());
      await mkdir(temporary, { recursive: true });
      const timer = setTimeout(
        () =>
          this.stop(
            "RAW_TIMEOUT: RAW 显影超过 180 秒，请重试或使用其他工具转换",
          ),
        180000,
      );
      try {
        const identity = await rawIdentity(this.executable);
        if (
          (expectedFingerprint !== undefined && expectedFingerprint !== identity.fingerprint) ||
          (saved?.componentFingerprint && saved.componentFingerprint !== identity.fingerprint)
        )
          throw new Error(
            "RAW_VERSION_CHANGED: 显影版本已变化，请显式更新显影或使用保存的画面",
          );
        const memoryBudget = Math.floor(
          Math.min(2 * 1024 ** 3, freemem() * 0.5),
        );
        onProgress({ stage: "raw-decode" });
        const preferred = saved?.backend ?? (saved ? "photocraft" : undefined);
        if (preferred && !["photocraft", "libraw"].includes(preferred))
          throw new Error("RAW_RECIPE: unknown backend");
        let rendered;
        if (preferred === "libraw")
          rendered = await this.libraw(
            input,
            normalized,
            saved,
            temporary,
            memoryBudget,
            onProgress,
          );
        else {
          try {
            rendered = await this.photocraft(
              input,
              normalized,
              saved,
              temporary,
              memoryBudget,
              onProgress,
            );
          } catch (e) {
            if (
              preferred ||
              !/RAW_(DECODE|DEVELOP|COLOR_UNSUPPORTED):/.test(e.message)
            )
              throw e;
            rendered = await this.libraw(
              input,
              normalized,
              saved,
              temporary,
              memoryBudget,
              onProgress,
            );
            if (!rendered) throw e;
          }
          if (!rendered && !preferred)
            rendered = await this.libraw(
              input,
              normalized,
              saved,
              temporary,
              memoryBudget,
              onProgress,
            );
        }
        if (!rendered) return null;
        const { info, developed, output, iccOutput } = rendered;
        if (this.cancelled.has(requestId))
          throw new Error("RAW_CANCELLED: 显影已取消");
        const bytes = await readFile(output);
        if (
          bytes.length !== developed.width * developed.height * 6 ||
          developed.previewFallback !== false
        )
          throw new Error("RAW_PROTOCOL: 显影像素校验失败");
        const values = new Uint16Array(
          bytes.buffer,
          bytes.byteOffset,
          bytes.byteLength / 2,
        );
        if (previewOnly) {
          const { data, info: small } = await sharp(values, {
            raw: { width: developed.width, height: developed.height, channels: 3 },
          }).resize(1800, 1800, { fit: 'inside', withoutEnlargement: true })
            .toColourspace('rgb16').raw({ depth: 'ushort' }).toBuffer({ resolveWithObject: true });
          const input = new Uint16Array(data.buffer, data.byteOffset, data.byteLength / 2);
          const rgb = Buffer.allocUnsafe(input.length);
          for (let i = 0; i < input.length; i++) rgb[i] = Math.round(input[i] / 257);
          const preview = await sharp(rgb, { raw: { width: small.width, height: small.height, channels: 3 } })
            .png({ compressionLevel: 1 }).toBuffer();
          if (this.closed || this.cancelled.has(requestId)) throw new Error("RAW_CANCELLED: 显影已取消");
          return { preview: new Uint8Array(preview), width: small.width, height: small.height };
        }
        const icc = await readFile(iccOutput);
        const tiff = await sharp(values, {
          raw: {
            width: developed.width,
            height: developed.height,
            channels: 3,
          },
        })
          .toColourspace("rgb16")
          .tiff({ compression: "lzw" })
          .toBuffer();
        const exif = safeExif(await readFile(input));
        exif.IFD0 = {
          ...(info.make ? { Make: info.make } : {}),
          ...(info.model ? { Model: info.model } : {}),
          ...exif.IFD0,
        };
        const tagged = attachTiffExif(tiff, exif, icc);
        if (this.cancelled.has(requestId))
          throw new Error("RAW_CANCELLED: 显影已取消");
        const baselineHash = hash(tagged),
          cache = join(this.root, "raw-cache");
        await mkdir(cache, { recursive: true });
        const baselinePath = join(cache, baselineHash + ".tif");
        if (!existsSync(baselinePath)) {
          const tmp = join(temporary, "base.tif");
          await writeFile(tmp, tagged);
          await rename(tmp, baselinePath);
        }
        return {
          baselinePath,
          baselineBytes: new Uint8Array(tagged),
          raw: {
            schemaVersion: 1,
            backend: developed.backend ?? "photocraft",
            settings: normalized,
            sourceHash: info.sourceHash,
            componentFingerprint: identity.fingerprint,
            colorPolicy: 1,
            metadata: info,
            look: developed.look,
            wbMultipliers: developed.wbMultipliers,
            warnings: [
              ...developed.warnings,
              ...(!info.asShotAvailable && normalized.whiteBalance === "as-shot"
                ? ["文件未记录拍摄白平衡，已使用自动白平衡估计"]
                : []),
            ],
            baselineHash,
            width: developed.width,
            height: developed.height,
          },
        };
      } finally {
        clearTimeout(timer);
        await this.stopping;
        this.active = "";
        this.cancelled.delete(requestId);
        await rm(temporary, { recursive: true, force: true }).catch(() => {});
        if (!this.closed) {
          this.idle = setTimeout(() => this.stop("RAW_IDLE"), 60000);
          this.idle.unref?.();
        }
      }
    };
    const p = this.chain.then(work, work);
    this.chain = p.then(
      () => {},
      () => {},
    );
    return p;
  }
}
