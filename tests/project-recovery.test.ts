import "fake-indexeddb/auto";
import test from "node:test";
import assert from "node:assert/strict";
import {
  clearAll,
  saveProject,
  loadProject,
  pageProjects,
  saveDraft,
  readDraft,
  clearDraft,
  removeProject,
  restoreProject,
  permanentlyDelete,
  collectAssets,
  trashProjects,
  expireTrash,
  storageBreakdown,
  type StoredProject,
} from "../src/core/project-repository.ts";
const photo = {
  blob: new Blob([new Uint8Array(8192)]),
  width: 40,
  height: 20,
  name: "photo.png",
};
const p = (id: string, time = 1): StoredProject => ({
  id,
  name: id,
  createdAt: time,
  updatedAt: time,
  mode: "managed",
  source: photo,
  reference: photo,
  lut: "cube",
  preview: null,
  parameters: {
    effectiveHueShift: 0,
    chromaGain: 1,
    toneStrength: 0.5,
    chromaStrength: 0.6,
    neutralProtection: 0.35,
  },
});
test("paged summaries omit original blobs, filter across pages, order newest first", async () => {
  await clearAll();
  for (let i = 0; i < 35; i++) await saveProject(p("photo-" + i, i));
  const a = await pageProjects(30),
    b = await pageProjects(30, 30);
  assert.equal(a.items.length, 30);
  assert.equal(a.more, true);
  assert.equal(b.items.length, 5);
  assert.equal(b.more, false);
  assert.equal(a.items[0].id, "photo-34");
  assert.ok(!("source" in a.items[0]));
  const f = await pageProjects(30, 0, "photo-3");
  assert.equal(f.items.length, 6);
  const fav = await pageProjects(30, 0, "", new Set(["photo-1"]));
  assert.deepEqual(
    fav.items.map((x) => x.id),
    ["photo-1"],
  );
});
test("immutable assets are shared across saves/drafts; runtime pixel data is not persisted", async () => {
  await clearAll();
  const a = p("one");
  Object.assign(a.source!, {
    url: "blob:runtime",
    pixels: { data: new Float32Array(30) },
  });
  a.psGuide = {
    key: "draft-guide-v1",
    rating: "feasible",
    reasons: ["影调色彩差异适中"],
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
  await saveProject(a);
  await saveProject({ ...a, updatedAt: 2 });
  await saveDraft({ ...a, name: "draft" });
  const b = await storageBreakdown();
  assert.equal(b.assets, 8192);
  const d = await readDraft();
  assert.equal(d?.project.source?.blob.size, 8192);
  assert.equal(d?.project.psGuide?.steps[0].completed, true);
  assert.ok(!("pixels" in d!.project.source!));
  assert.ok(!("url" in d!.project.source!));
  await clearDraft();
});
test("failed transaction preserves previous project and summary", async () => {
  await clearAll();
  await saveProject(p("safe"));
  const bad = {
    ...p("safe"),
    name: "should rollback",
    parameters: { ...p("safe").parameters, invalid: () => {} },
  };
  await assert.rejects(saveProject(bad));
  assert.equal((await loadProject("safe"))?.name, "safe");
  assert.equal((await pageProjects()).items[0].name, "safe");
});

test('draft replacement keeps other owners and rolls back both assets and inventory on failure',async()=>{
  await clearAll();const a=p('shared');await saveProject(a);await removeProject(a.id);await saveDraft(a);
  const next={...a,source:null,reference:{...photo,blob:new Blob(['new'])}};await saveDraft(next);
  assert.equal((await storageBreakdown()).assets,8195);
  await assert.rejects(saveDraft({...next,name:(()=>{}) as unknown as string,reference:{...photo,blob:new Blob(['invalid'])}}));
  assert.equal((await storageBreakdown()).assets,8195);assert.equal(await (await readDraft())!.project.reference!.blob.text(),'new');
  await restoreProject('shared');assert.equal((await loadProject('shared'))?.source?.blob.size,8192);
});

for (const purge of ['manual', 'expiry', 'restore']) test(`same-id trash ${purge} preserves the replacement`, async () => {
  await clearAll();
  await saveProject(p('one'));
  await removeProject('one');
  await saveProject({ ...p('one'), name:'replacement', source:{...photo,blob:new Blob(['new'])} });
  if (purge === 'expiry') {
    const now = Date.now;
    try { Date.now = () => now() + 31 * 86400000; await expireTrash(); } finally { Date.now = now; }
  } else if (purge === 'manual') await permanentlyDelete('one');
  else {
    await restoreProject('one');
    const copy = (await pageProjects()).items.find(i => i.id !== 'one');
    assert.match(copy?.name ?? '', /恢复副本/);
    assert.equal((await loadProject(copy!.id))?.source?.blob.size,8192);
  }
  assert.equal(await (await loadProject('one'))?.source?.blob.text(), 'new');
});
test("trash restore and permanent removal preserve assets referenced by a draft or another project", async () => {
  await clearAll();
  await saveProject(p("one"));
  await saveProject(p("two"));
  await saveDraft(p("draft"));
  await removeProject("one");
  assert.equal(await loadProject("one"), null);
  assert.equal((await trashProjects()).length, 1);
  await restoreProject("one");
  assert.ok(await loadProject("one"));
  await removeProject("one");
  await permanentlyDelete("one");
  assert.ok(await loadProject("two"));
  await removeProject("two");
  await permanentlyDelete("two");
  assert.equal((await storageBreakdown()).assets, 8192);
  assert.ok((await readDraft())?.project.source?.blob);
  await clearDraft();
  await collectAssets();
  assert.equal((await storageBreakdown()).assets, 0);
});
