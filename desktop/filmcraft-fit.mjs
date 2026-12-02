import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { prepareFilmCraftInputs } from "./filmcraft-input.mjs";
import { runFilmCraft } from "./filmcraft-process.mjs";
import { measureFilmLut, fromCube, toCube } from "./generated/color-engine.mjs";

const componentName = "paritone-filmcraft-core.exe";
export const FILMCRAFT_ADAPTER_VERSION = 2;

export function filmCraftExecutable(resourcesPath) {
  return resourcesPath
    ? join(resourcesPath, "native", componentName)
    : fileURLToPath(new URL(`../dist/native/${componentName}`, import.meta.url));
}

export async function filmCraftIdentity(executable) {
  const bytes = await readFile(executable).catch((error) => {
    throw new Error("FilmCraft: 组件缺失或无法读取，请重新构建或修复 PARITONE 安装", { cause: error });
  });
  return {
    id: /** @type {const} */ ("filmcraft"),
    upstreamVersion: "0.20.1",
    adapterVersion: FILMCRAFT_ADAPTER_VERSION,
    componentFingerprint: createHash("sha256").update(bytes).digest("hex"),
  };
}

export function filmCraftMeasurements(source, cube) {
  const lut = fromCube(cube);
  if (!lut) throw new Error("FilmCraft: 无法读回生成的 Cube");
  return measureFilmLut(source, lut);
}

/**
 * Compute one serialized working-space mapping for both preview and export.
 * @param {string} executable
 * @param {import('../src/core/color/statistics.ts').RgbImage} source
 * @param {import('../src/core/color/statistics.ts').RgbImage} reference
 * @param {import('../src/core/color/match.ts').MatchOptions} options
 * @param {{signal?: AbortSignal, expectedFingerprint?: string, cached?: Parameters<typeof prepareFilmCraftInputs>[3]}} [context]
 */
export async function fitFilmCraft(executable, source, reference, options, context = {}) {
  const { signal, expectedFingerprint } = context;
  signal?.throwIfAborted();
  const engine = await filmCraftIdentity(executable);
  if (expectedFingerprint !== undefined && engine.componentFingerprint !== expectedFingerprint)
    throw new Error("FilmCraft: 拟合组件已变化，请重新创建逐张拟合任务");
  signal?.throwIfAborted();
  const parameters = {
    intent: options.intent ?? "natural",
    styleStrength: options.styleStrength ?? 1,
    toneStrength: options.toneStrength ?? 0.5,
    chromaStrength: options.chromaStrength ?? 0.6,
    neutralProtection: options.neutralProtection ?? 0.35,
    warmProtection: options.warmProtection ?? 0,
    referenceRegion: options.referenceRegion ?? null,
    toneUsesWholeReference: options.toneUsesWholeReference ?? true,
  };
  const input = prepareFilmCraftInputs(source, reference, { ...parameters, pixelBudget: options.pixelBudget }, context.cached);
  const lut = await runFilmCraft(executable, { ...input, controls: parameters, signal });
  return { lut, cube: toCube(lut, "PARITONE FilmCraft", `FilmCraft/${engine.upstreamVersion}/adapter.${engine.adapterVersion}`), parameters, engine };
}
