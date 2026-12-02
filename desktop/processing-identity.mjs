import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import sharp from "sharp";
import { ENGINE_VERSION } from "./generated/color-engine.mjs";

// The semantic version is the colour engine's own, so it cannot drift from it.
// The fingerprint additionally pins the actual loaded processing implementation.
export const PROCESSING_ENGINE_VERSION = ENGINE_VERSION;
export async function processingIdentity() {
  const files = ["image-processing.mjs", "image-service.mjs", "processing-worker.mjs", "processing-identity.mjs",
    "sample-precision.mjs", "icc-matrix.mjs", "profile-presence.mjs", "generated/color-engine.mjs", "output-group.mjs", "media-cache.mjs", "batch-input.mjs", "raw-job.mjs", "film-worker-owner.mjs",
    "rgb-jpeg-js.mjs", "vendor/jpeg-js-rgb/encoder.cjs", "vendor/jpeg-js-rgb/VENDOR.json",
    "exif-whitelist.mjs", "task-ledger.mjs", "task-store.mjs", "task-presenter.mjs", "raw-service.mjs", "raw-settings.mjs", "raw-worker.mjs", "raw-worker-client.mjs",
    "filmcraft-fit.mjs", "filmcraft-input.mjs", "filmcraft-process.mjs", "filmcraft-cache.mjs", "batch-executions.mjs", "raw-identity-lease.mjs"];
  const sources = {};
  for (const file of files)
    sources[file] = createHash("sha256").update(await readFile(new URL(file, import.meta.url))).digest("hex");
  const description = { schemaVersion: 1, engineVersion: PROCESSING_ENGINE_VERSION,
    sources, codecs: sharp.versions };
  return { ...description, fingerprint: createHash("sha256").update(JSON.stringify(description)).digest("hex") };
}

export function taskRecipe(mode, supplied = {}) {
  if (supplied?.resultEngine !== undefined) {
    const { id, upstreamVersion, adapterVersion, componentFingerprint } = supplied.resultEngine ?? {};
    if (id !== "filmcraft" || typeof upstreamVersion !== "string" ||
        !/^\d+\.\d+\.\d+$/.test(upstreamVersion) || !Number.isSafeInteger(adapterVersion) || adapterVersion < 1 ||
        !/^[a-f0-9]{64}$/.test(componentFingerprint))
      throw new Error("FilmCraft: 缺少可验证的引擎身份");
    return { engineVersion: undefined, cubeVersion: mode === "refit" ? 2 : supplied.cubeVersion,
      colorSpace: "srgb", resultEngine: { id, upstreamVersion, adapterVersion, componentFingerprint } };
  }
  if (mode === "refit") return { engineVersion: PROCESSING_ENGINE_VERSION, cubeVersion: 2, colorSpace: "srgb" };
  const version = value => Number.isInteger(value) && value > 0 ? value : undefined;
  return { engineVersion: version(supplied?.engineVersion), cubeVersion: version(supplied?.cubeVersion),
    colorSpace: supplied?.colorSpace === "srgb" ? "srgb" : undefined };
}

export function taskRecipeHash(task) {
  return createHash("sha256").update(JSON.stringify({mode:task.mode,spec:task.spec,recipe:task.recipe,options:task.options,cube:task.cube,reference:task.reference,raw:task.raw,processorFingerprint:task.processorFingerprint})).digest("hex");
}
export function assertTaskImplementation(task, identity) {
  if(task.taskVersion===2) {
    if(!task.raw || !/^[a-f0-9]{64}$/.test(task.raw.componentFingerprint) || !/^[a-f0-9]{64}$/.test(task.recipeHash))
      throw new Error("任务版本不受支持：RAW 配方缺失，请重新创建任务");
    if(task.recipeHash!==taskRecipeHash(task)) throw new Error("任务配方已更改，请重新创建任务");
  }
  if (task.taskVersion === 1 || task.taskVersion === 2) {
    if (task.processorFingerprint !== identity.fingerprint)
      throw new Error("图片处理实现已变，请使用保存的项目重新创建任务");
    if (task.mode === "refit" && !task.recipe?.resultEngine && task.engineVersion !== identity.engineVersion)
      throw new Error("拟合引擎版本已变，请重新创建任务");
    return;
  }
  // Old fixed tasks have an exact Cube to preserve. Their engineVersion=2 was
  // a task-book marker and cannot establish the identity of a refitting engine.
  if (task.taskVersion !== undefined || task.engineVersion !== 2)
    throw new Error("任务版本不受支持，请重新创建任务");
  if (task.mode !== "fixed")
    throw new Error("旧逐张拟合任务未记录引擎实现，请重新创建任务");
}
