import "fake-indexeddb/auto";
import test from "node:test";
import assert from "node:assert/strict";
import {
  clearAll,
  saveProject,
  loadProject,
  saveDraft,
  readDraft,
  clearDraft,
  removeProject,
  permanentlyDelete,
  collectAssets,
  storageBreakdown,
  type StoredProject,
} from "../src/core/project-repository.ts";
const settings = {
  whiteBalance: "as-shot" as const,
  exposure: 0,
  temperature: 0,
  tint: 0,
  highlights: 0,
  shadows: 0,
};
const recipe = {
  schemaVersion: 1 as const,
  backend: "libraw" as const,
  settings,
  sourceHash: "a".repeat(64),
  componentFingerprint: "b".repeat(64),
  colorPolicy: 1 as const,
  metadata: { model: "fixture" },
  look: null,
  wbMultipliers: [1, 1, 1],
  warnings: [],
  baselineHash: "c".repeat(64),
  width: 64,
  height: 48,
};
function fixture(): StoredProject {
  const photo = {
    blob: new Blob(["original sensor"]),
    name: "test.dng",
    width: 64,
    height: 48,
    raw: {
      ...recipe,
      baseline: new Blob(["exact developed surface"]),
      preview: new Blob(["display"]),
    },
  };
  return {
    id: "raw",
    name: "raw",
    createdAt: 1,
    updatedAt: 1,
    mode: "managed",
    source: photo,
    reference: photo,
    lut: "cube",
    preview: null,
    resultStale: true,
    rawRecipes: { source: recipe },
    parameters: {
      toneStrength: 0.5,
      chromaStrength: 0.6,
      neutralProtection: 0.35,
      effectiveHueShift: 0,
      chromaGain: 1,
    },
  };
}
test("RAW baseline is an immutable shared asset retained by drafts/trash and collected only when unreferenced", async () => {
  await clearAll();
  const p = fixture();
  await saveProject(p);
  await saveDraft(p);
  const saved = await loadProject("raw");
  assert.equal(
    await saved!.source!.raw!.baseline.text(),
    "exact developed surface",
  );
  assert.equal(await saved!.source!.blob.text(), "original sensor");
  assert.equal(saved!.resultStale, true);
  assert.equal(saved!.source!.raw!.backend, "libraw");
  assert.deepEqual(saved!.rawRecipes?.source?.settings, settings);
  const a = saved!.source!;
  assert.ok(a.raw!.baselineAssetId);
  assert.equal(a.raw!.baselineAssetId, saved!.reference!.raw!.baselineAssetId);
  assert.equal(
    (await storageBreakdown()).assets,
    p.source!.blob.size + p.source!.raw!.baseline.size,
  );
  await removeProject("raw");
  await permanentlyDelete("raw");
  await collectAssets();
  assert.equal(
    await (await readDraft())!.project.source!.raw!.baseline.text(),
    "exact developed surface",
  );
  await clearDraft();
  await collectAssets();
  assert.equal((await storageBreakdown()).assets, 0);
});
test("lightweight RAW projects retain recipes without photo assets", async () => {
  await clearAll();
  const p = fixture();
  p.mode = "reference";
  p.source = p.reference = null;
  await saveProject(p);
  const saved = await loadProject("raw");
  assert.equal(saved!.source, null);
  assert.deepEqual(saved!.rawRecipes?.source, recipe);
  assert.equal((await storageBreakdown()).assets, 0);
});
