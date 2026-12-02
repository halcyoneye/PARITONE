import {
  newProgress,
  isGuideAdjustment,
  GUIDE_VERSION,
  type GuideRecipe,
  type GuideProgress,
  type PsOperationGuide,
} from "./types.ts";
export const currentExecution = (r: GuideRecipe, p: GuideProgress) =>
  r.layers.find((l) => !p.completed.includes(l.id)) ?? null;
export function completeLayer(
  r: GuideRecipe,
  p: GuideProgress,
  id: string,
): GuideProgress {
  if (p.recipeId !== r.id || currentExecution(r, p)?.id !== id)
    throw new Error("请在当前执行位置记录完成");
  const completed = [...p.completed, id],
    next = r.layers.find((l) => !completed.includes(l.id));
  return {
    ...p,
    completed,
    viewedId: next?.id ?? null,
    finished: !next,
    scrollTop: 0,
  };
}
export function retainPrefix(
  previous: PsOperationGuide | undefined,
  next: GuideRecipe,
): GuideProgress {
  const result = newProgress(next);
  if (!previous) return result;
  for (let i = 0; i < next.layers.length; i++) {
    const old = previous.recipe.layers[i],
      fresh = next.layers[i];
    if (
      !old ||
      !previous.progress.completed.includes(old.id) ||
      JSON.stringify(old.adjustment) !== JSON.stringify(fresh.adjustment)
    )
      break;
    result.completed.push(fresh.id);
  }
  result.viewedId =
    next.layers.find((l) => !result.completed.includes(l.id))?.id ?? null;
  result.finished = result.completed.length === next.layers.length;
  return result;
}
export function isOperationGuide(v: unknown): v is PsOperationGuide {
  try {
    const s = v as PsOperationGuide,
      r = s.recipe,
      p = s.progress;
    if (
      !r ||
      r.version !== GUIDE_VERSION ||
      !Number.isInteger(r.modelVersion) ||
      r.modelVersion < 1 ||
      !Number.isFinite(r.createdAt) ||
      typeof r.id !== "string" ||
      !r.id ||
      typeof r.inputKey !== "string" ||
      typeof r.targetKey !== "string" ||
      ![8, 16].includes(r.bitDepth) ||
      r.colorSpace !== "srgb" ||
      !Array.isArray(r.layers) ||
      r.layers.length > 12 ||
      !p ||
      p.recipeId !== r.id
    )
      return false;
    if (
      !r.layers.every(
        (l) =>
          typeof l.id === "string" &&
          l.id.length > 0 &&
          typeof l.name === "string" &&
          Number.isFinite(l.gain) &&
          l.blendMode === "normal" &&
          l.opacity === 100 &&
          l.mask === "all" &&
          isGuideAdjustment(l.adjustment),
      )
    )
      return false;
    const ids = r.layers.map((l) => l.id);
    if (
      new Set(ids).size !== ids.length ||
      !Array.isArray(p.completed) ||
      new Set(p.completed).size !== p.completed.length ||
      !p.completed.every((id, i) => id === ids[i]) ||
      (p.viewedId !== null && !ids.includes(p.viewedId)) ||
      !Array.isArray(p.skipped) ||
      !p.skipped.every((v) => typeof v === "string") ||
      !Number.isFinite(p.scrollTop) ||
      p.scrollTop < 0 ||
      p.finished !== (p.completed.length === r.layers.length)
    )
      return false;
    for (const e of [r.baseline, r.error]) if (!validError(e)) return false;
    const c = s.calibration;
    if (c) {
      const im = c.image;
      if (
        typeof c.id !== "string" ||
        typeof c.fingerprint !== "string" ||
        !Number.isInteger(c.round) ||
        c.round < 1 ||
        typeof c.pending !== "boolean" ||
        !validError(c.error) ||
        !im ||
        !Number.isInteger(im.width) ||
        !Number.isInteger(im.height) ||
        im.width < 1 ||
        im.height < 1 ||
        im.width > 1800 ||
        im.height > 1800 ||
        !Number.isInteger(im.originalWidth) ||
        !Number.isInteger(im.originalHeight) ||
        im.originalWidth < im.width ||
        im.originalHeight < im.height ||
        !(im.data instanceof Float32Array) ||
        im.data.length !== im.width * im.height * 3 ||
        im.data.some((v) => !Number.isFinite(v) || v < 0 || v > 1) ||
        (im.alpha &&
          (!(im.alpha instanceof Float32Array) ||
            im.alpha.length !== im.width * im.height ||
            im.alpha.some((v) => !Number.isFinite(v) || v < 0 || v > 1))) ||
        !Array.isArray(c.history) ||
        c.history.length > 1000 ||
        !c.history.every((h) =>
          isOperationGuide({ recipe: h.recipe, progress: h.progress }),
        )
      )
        return false;
    }
    return (
      ["identity", "close", "limited", "unavailable"].includes(r.quality) &&
      ["quality", "converged", "layer-limit", "time-limit", "no-gain"].includes(
        r.stopReason,
      ) &&
      ["photoshop-26", "photoshop-27", "unverified"].includes(r.validation)
    );
  } catch {
    return false;
  }
}
function validError(e: GuideRecipe["error"]) {
  return (
    !!e &&
    [e.mean, e.p95, e.max, e.count].every(Number.isFinite) &&
    e.count > 0 &&
    e.mean >= 0 &&
    e.p95 >= 0 &&
    e.max >= 0 &&
    !!e.groups &&
    typeof e.groups === "object" &&
    Object.values(e.groups).every(
      (g) =>
        !!g &&
        [g.mean, g.p95, g.count].every(Number.isFinite) &&
        g.mean >= 0 &&
        g.p95 >= 0 &&
        g.count >= 0,
    )
  );
}
