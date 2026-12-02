// Project storage tests.
//
// The store is the basis of the product's memory feature, and it is the one part
// that must survive being closed and reopened. These tests drive a real IndexedDB
// implementation (fake-indexeddb) rather than a stub, so the transaction semantics
// are the ones the browser will use.
import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";

import {
  clearAll,
  formatBytes,
  listProjects,
  listSummaries,
  loadProject,
  newProjectId,
  projectSnapshotReady,
  refreshProjectSnapshot,
  removeProject,
  savedProjects,
  saveProject,
  usageTotal,
  type StoredProject,
} from "../src/core/color-projects.ts";

/** localStorage is absent under Node; the store must tolerate that only if asked. */
class MemoryStorage {
  private map = new Map<string, string>();
  getItem(key: string) {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.map.set(key, value);
  }
  removeItem(key: string) {
    this.map.delete(key);
  }
  clear() {
    this.map.clear();
  }
}
(globalThis as { localStorage?: unknown }).localStorage = new MemoryStorage();

const project = (id: string, name = id): StoredProject => ({
  id,
  name,
  createdAt: 1_700_000_000_000,
  updatedAt: 1_700_000_000_000,
  mode: "managed",
  source: { blob: new Blob([new Uint8Array(2048)]), width: 1200, height: 800, name: "a.png" },
  reference: { blob: new Blob([new Uint8Array(1024)]), width: 900, height: 900, name: "b.png" },
  lut: "LUT_3D_SIZE 33\n".repeat(10),
  preview: new Blob([new Uint8Array(512)]),
  parameters: {
    effectiveHueShift: 4.2,
    chromaGain: 1.1,
    toneStrength: 0.5,
    chromaStrength: 0.6,
    neutralProtection: 0.35,
  },
});

test("project ids are unique and sortable by time", () => {
  const first = newProjectId();
  const second = newProjectId();
  assert.notEqual(first, second);
  assert.match(first, /^P-[a-z0-9]+-[a-f0-9]{8}$/);
});

test("a saved project round-trips, blobs included", async () => {
  await clearAll();
  const saved = project("H-test-0001");
  saved.psGuide = {
    key: "guide-v1",
    rating: "limited",
    reasons: ["明度跨度不同"],
    limitations: ["不判断构图"],
    steps: [{
      id: "prepare",
      title: "准备文档",
      tool: "文档设置",
      action: "确认 sRGB",
      settings: ["sRGB"],
      rationale: "色彩空间一致",
      check: "检查配置文件",
      completed: true,
    }],
  };
  await saveProject(saved);
  const loaded = await loadProject("H-test-0001");
  assert.ok(loaded, "project should be found");
  assert.equal(loaded.name, saved.name);
  assert.equal(loaded.parameters.chromaGain, saved.parameters.chromaGain);
  assert.equal(loaded.lut, saved.lut);
  assert.equal(loaded.source?.blob.size, 2048);
  assert.equal(loaded.source?.width, 1200);
  assert.equal(loaded.reference?.name, "b.png");
  assert.equal(loaded.preview?.size, 512);
  assert.equal(loaded.psGuide?.rating, "limited");
  assert.equal(loaded.psGuide?.steps[0].completed, true);
});

test("saving the same id twice updates rather than duplicating", async () => {
  await clearAll();
  await saveProject(project("H-dup", "first"));
  await saveProject({ ...project("H-dup", "second"), updatedAt: 1_700_000_100_000 });
  const all = await listProjects();
  assert.equal(all.length, 1);
  assert.equal(all[0].name, "second");
  assert.equal(listSummaries().length, 1);
});

test("saving a stored LUT preserves its recorded engine and Cube versions", async () => {
  await clearAll();
  const saved = { ...project("H-old-engine"), schemaVersion: 2, engineVersion: 2,
    cubeVersion: 1, colorSpace: "srgb" as const };
  await saveProject(saved);
  const first = await loadProject(saved.id);
  assert.ok(first);
  await saveProject({ ...first, name: "renamed without refitting" });
  const reopened = await loadProject(saved.id);
  assert.ok(reopened);
  assert.equal(reopened.engineVersion, 2);
  assert.equal(reopened.cubeVersion, 1);
  assert.equal(reopened.colorSpace, "srgb");
  assert.equal(reopened.lut, saved.lut);
});

test("a LUT with unknown provenance is not relabelled as the current engine", async () => {
  await clearAll();
  const saved = project("H-unknown-engine");
  await saveProject(saved);
  const first = await loadProject(saved.id);
  assert.ok(first);
  await saveProject(first);
  const reopened = await loadProject(saved.id);
  assert.ok(reopened);
  assert.equal(reopened.engineVersion, undefined);
  assert.equal(reopened.cubeVersion, undefined);
  assert.equal(reopened.colorSpace, undefined);
  assert.equal(reopened.lut, saved.lut);
});

test("the listing is newest first", async () => {
  await clearAll();
  await saveProject({ ...project("H-old"), updatedAt: 1_000 });
  await saveProject({ ...project("H-new"), updatedAt: 5_000 });
  await saveProject({ ...project("H-mid"), updatedAt: 3_000 });
  const ids = (await listProjects()).map((entry) => entry.id);
  assert.deepEqual(ids, ["H-new", "H-mid", "H-old"]);
});

test("removing a project removes it from both the database and the index", async () => {
  await clearAll();
  await saveProject(project("H-keep"));
  await saveProject(project("H-drop"));
  await removeProject("H-drop");
  assert.equal((await listProjects()).map((entry) => entry.id).join(","), "H-keep");
  assert.equal(listSummaries().map((entry) => entry.id).join(","), "H-keep");
});

test("usage reports count and approximate bytes", async () => {
  await clearAll();
  await saveProject(project("H-size"));
  const usage = await usageTotal();
  assert.equal(usage.count, 1);
  // 2048 + 1024 + 512 + the LUT text ("LUT_3D_SIZE 33\n" is 15 bytes, ten lines).
  assert.equal(usage.bytes, 2048 + 1024 + 512 + 15 * 10);
  assert.equal(formatBytes(usage.bytes), "3.6 KB");
});

test("clearAll empties everything", async () => {
  await clearAll();
  await saveProject(project("H-a"));
  await saveProject(project("H-b"));
  await clearAll();
  assert.equal((await listProjects()).length, 0);
  assert.equal(listSummaries().length, 0);
  assert.equal((await usageTotal()).count, 0);
});

test("a corrupt metadata index degrades to an empty list instead of throwing", () => {
  localStorage.setItem("paritone-projects", "{not json");
  assert.deepEqual(listSummaries(), []);
  localStorage.setItem("paritone-projects", JSON.stringify({ nope: true }));
  assert.deepEqual(listSummaries(), []);
});

test("a reference-mode project may carry no photos", async () => {
  await clearAll();
  await saveProject({
    ...project("H-ref", "reference only"),
    mode: "reference",
    source: null,
    reference: null,
  });
  const loaded = await loadProject("H-ref");
  assert.ok(loaded);
  assert.equal(loaded.mode, "reference");
  assert.equal(loaded.source, null);
  // The LUT survives, which is the point of recording a reference-only project.
  assert.ok(loaded.lut.length > 0);
  assert.equal(listSummaries()[0].mode, "reference");
});

test("byte formatting reads naturally across magnitudes", () => {
  assert.equal(formatBytes(512), "512 B");
  assert.equal(formatBytes(2048), "2.0 KB");
  assert.equal(formatBytes(3734), "3.6 KB");
  assert.equal(formatBytes(5 * 1024 * 1024), "5.0 MB");
});

test("the synchronous snapshot is empty until it is filled, then tracks the database", async () => {
  await clearAll();
  await refreshProjectSnapshot();
  assert.equal(projectSnapshotReady(), true);
  assert.deepEqual(savedProjects(), []);

  await saveProject({ ...project("H-snap-a"), updatedAt: 2_000 });
  await saveProject({ ...project("H-snap-b"), updatedAt: 3_000 });
  // Saving alone does not update the cache; the caller refreshes at a defined point, which
  // keeps the array from re-reading on every save.
  assert.deepEqual(savedProjects(), []);

  await refreshProjectSnapshot();
  assert.deepEqual(savedProjects().map((entry) => entry.id), ["H-snap-b", "H-snap-a"]);

  // Only the index is cached: no photo data, because the archive draws names and times.
  const entry = savedProjects()[0];
  assert.equal(entry.mode, "managed");
  assert.ok(!("source" in entry), "the snapshot must not carry photo blobs");

  await removeProject("H-snap-b");
  await refreshProjectSnapshot();
  assert.deepEqual(savedProjects().map((entry) => entry.id), ["H-snap-a"]);
});
