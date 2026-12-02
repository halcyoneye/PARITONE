import { ENGINE_VERSION } from "./engine-version.ts";
import type {
  StoredProject,
  StoredPhoto,
  ProjectSummary,
  Usage,
} from "./project-types.ts";
export type {
  StoredProject,
  StoredPhoto,
  ProjectSummary,
} from "./project-types.ts";
export { ENGINE_VERSION };
// Schema 3 adds RAW baseline assets. Old photos and LUT provenance remain readable.
export const PROJECT_SCHEMA = 3;
export const DATABASE_VERSION = 7;
type SummaryChange = { kind: "saved" | "removed" | "restored"; id: string } | { kind: "cleared" };
const summaryChanges = new EventTarget();
export function onProjectSummariesChange(listener: (change: SummaryChange) => void) {
  const handle = (event: Event) => listener((event as CustomEvent<SummaryChange>).detail);
  summaryChanges.addEventListener("change", handle);
  return () => summaryChanges.removeEventListener("change", handle);
}
function publishSummaryChange(change: SummaryChange) {
  summaryChanges.dispatchEvent(new CustomEvent("change", { detail: change }));
}
const stores = [
  "projects",
  "assets",
  "summaries",
  "drafts",
  "trash",
  "migrations",
];
let connection: Promise<IDBDatabase> | undefined;
function database() {
  return (connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open("paritone", DATABASE_VERSION);
    req.onupgradeneeded = (event) => {
      const db = req.result;
      for (const n of stores)
        if (!db.objectStoreNames.contains(n))
          db.createObjectStore(n, { keyPath: "id" });
      const projects=req.transaction!.objectStore('projects'), trash=req.transaction!.objectStore('trash');
      const owners=req.transaction!.objectStore('migrations');
      owners.createIndex('byAsset','assetIds',{multiEntry:true});
      if(!projects.indexNames.contains('migration'))projects.createIndex('migration','migration');
      if(!trash.indexNames.contains('deletedAt'))trash.createIndex('deletedAt','deletedAt');
      if(event.oldVersion>=5){
        owners.put({id:'gc:v7'});
        if(event.oldVersion>=6)return;
        // Older trash restores could reinsert an unversioned row without the pending flag.
        const r=projects.openCursor();r.onsuccess=()=>{const c=r.result;if(c){if(!c.value.schemaVersion && c.value.migration!=='pending')c.update({...c.value,migration:'pending'});c.continue();}};
        return;
      }
      const s = req.transaction!.objectStore("summaries");
      // Derived inventory only. Rebuild all owners within this versionchange transaction.
      req.transaction!.objectStore("migrations").clear();
      if(event.oldVersion)owners.put({id:'gc:v7'});
      if (!s.indexNames.contains("updatedAt"))
        s.createIndex("updatedAt", "updatedAt");
      const r = req.transaction!.objectStore("projects").openCursor();
      r.onsuccess = () => {
        const c = r.result;
        if (c) {
          const p = c.value as StoredProject;
          if (!p.schemaVersion) {
            p.migration = "pending";
            c.update(p);
          }
          const prior = s.get(p.id);
          prior.onsuccess = () => s.put({ ...(prior.result ?? summarize(p)), resultStale: p.resultStale });
          req
            .transaction!.objectStore("migrations")
            .put(refs("project:" + p.id, p));
          c.continue();
        }
      };
      const assetsCursor = req.transaction!.objectStore("assets").openCursor();
      assetsCursor.onsuccess = () => {
        const c = assetsCursor.result;
        if (c) {
          req
            .transaction!.objectStore("migrations")
            .put({ id: "asset:" + c.key, bytes: c.value.blob.size });
          c.continue();
        }
      };
      for (const name of ["drafts", "trash"]) {
        const r = req.transaction!.objectStore(name).openCursor();
        r.onsuccess = () => {
          const c = r.result;
          if (c) {
            req
              .transaction!.objectStore("migrations")
              .put(
                refs(
                  name === "drafts" ? "draft:current" : "trash:" + c.value.id,
                  c.value.project,
                ),
              );
            c.continue();
          }
        };
      }
    };
    req.onerror = () => {
      connection = undefined;
      reject(req.error);
    };
    req.onblocked = () => {
      connection = undefined;
      reject(new Error("请关闭其他 PARITONE 窗口后重试项目库升级"));
    };
    req.onsuccess = () => {
      req.result.onversionchange = () => {
        req.result.close();
        connection = undefined;
      };
      resolve(req.result);
    };
  }));
}
async function tx<T>(
  names: string[],
  mode: IDBTransactionMode,
  work: (t: IDBTransaction) => Promise<T> | T,
  signal?: AbortSignal,
): Promise<T> {
  const db = await database();
  signal?.throwIfAborted();
  return new Promise<T>((resolve, reject) => {
    const t = db.transaction(names, mode);
    const abort = () => { try { t.abort(); } catch {} };
    const cleanup = () => signal?.removeEventListener('abort',abort);
    signal?.addEventListener('abort',abort,{once:true});
    let value: T;
    let failure: unknown;
    t.oncomplete = () => { cleanup(); if(failure)reject(failure);else resolve(value); };
    t.onabort = t.onerror = () => {
      cleanup(); reject(failure ?? signal?.reason ?? t.error ?? new Error("存储失败，请检查可用空间"));
    };
    try {
      Promise.resolve(work(t)).then(
        (v) => {
          value = v;
        },
        (e) => {
          failure = e;
          try {
            t.abort();
          } catch {
            reject(e);
          }
        },
      );
    } catch (e) {
      failure = e;
      t.abort();
    }
  });
}
function request<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
function summarize(
  p: StoredProject,
  preview: Blob | null = null,
): ProjectSummary {
  return {
    id: p.id,
    name: p.name,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    mode: p.mode,
    thumbnail: null,
    preview,
    bytes: usageOf([p]).bytes,
    hasLut: !!p.lut,
    resultStale: p.resultStale,
    migration: p.migration,
  };
}
function refs(id: string, p: StoredProject) {
  return {
    id,
    assetIds: [p.source?.assetId, p.reference?.assetId, p.source?.raw?.baselineAssetId, p.reference?.raw?.baselineAssetId].filter(
      (id): id is string => !!id,
    ),
    previewBytes: (p.preview?.size ?? 0)+(p.source?.raw?.preview?.size ?? 0)+(p.reference?.raw?.preview?.size ?? 0),
    guideBytes: (p.psOperationGuide?.calibration?.image.data.byteLength ?? 0) + (p.psOperationGuide?.calibration?.image.alpha?.byteLength ?? 0),
  };
}
const assetIds = new WeakMap<Blob, string>();
function asset(p: StoredPhoto | null) {
  if (!p) return null;
  let id = p.assetId ?? assetIds.get(p.blob);
  if (!id) {
    id = `asset-${crypto.randomUUID()}`;
    assetIds.set(p.blob, id);
  }
  const raw=p.raw ? {...p.raw} : undefined;
  if (raw) {
    raw.baselineAssetId ??= /^[a-f0-9]{64}$/.test(raw.baselineHash) ? "raw-"+raw.baselineHash : assetIds.get(raw.baseline);
    if (!raw.baselineAssetId) { raw.baselineAssetId=`asset-${crypto.randomUUID()}`; assetIds.set(raw.baseline,raw.baselineAssetId); }
  }
  return { ...p, assetId: id, raw };
}
function compact(t: IDBTransaction, p: StoredPhoto | null) {
  if (!p) return null;
  const { blob, ...meta } = p as StoredPhoto & {
    url?: string;
    pixels?: unknown;
  };
  delete meta.url;
  delete meta.pixels;
  const r = t.objectStore("assets").get(meta.assetId!);
  r.onsuccess = () => {
    if (!r.result) {
      t.objectStore("assets").put({ id: meta.assetId, blob });
      t.objectStore("migrations").put({
        id: "asset:" + meta.assetId,
        bytes: blob.size,
      });
    }
  };
  if (p.raw) {
    const {baseline,...rawMeta}=p.raw;
    meta.raw=rawMeta as typeof p.raw;
    const id=p.raw.baselineAssetId!;
    const q=t.objectStore("assets").get(id);
    q.onsuccess=()=>{if(!q.result){t.objectStore("assets").put({id,blob:baseline});t.objectStore("migrations").put({id:"asset:"+id,bytes:baseline.size});}};
  }
  return meta;
}
async function thumbnail(blob: Blob | null): Promise<Blob | null> {
  if (
    !blob ||
    typeof createImageBitmap !== "function" ||
    typeof document === "undefined"
  )
    return null;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(blob);
  } catch {
    return null;
  }
  try {
    const c = document.createElement("canvas"),
      scale = Math.min(1, 400 / Math.max(bitmap.width, bitmap.height));
    c.width = Math.max(1, Math.round(bitmap.width * scale));
    c.height = Math.max(1, Math.round(bitmap.height * scale));
    c.getContext("2d")!.drawImage(bitmap, 0, 0, c.width, c.height);
    return await new Promise<Blob | null>((resolve) =>
      c.toBlob(resolve, "image/webp", 0.78),
    );
  } finally {
    bitmap.close();
  }
}
export async function saveProject(project: StoredProject, committed?: () => void) {
  const thumb = await thumbnail(
    project.preview ?? project.source?.raw?.preview ?? project.source?.blob ?? null,
  );
  const source = asset(project.source),
    reference = asset(project.reference);
  const p = {
    ...project,
    schemaVersion: PROJECT_SCHEMA,
    // Persisting a LUT does not regenerate it. Keep its supplied provenance,
    // including unknown fields on older projects.
    migration: "ready" as const,
  };
  await tx(
    ["projects", "assets", "summaries", "migrations"],
    "readwrite",
    async (t) => {
      await request(
        t.objectStore("projects").put({
          ...p,
          source: compact(t, source),
          reference: compact(t, reference),
        }),
      );
      await request(t.objectStore("summaries").put(summarize(p, thumb)));
      await request(t.objectStore('migrations').put({id:'maintenance:asset-gc'}));
      await request(
        t
          .objectStore("migrations")
          .put(refs("project:" + p.id, { ...p, source, reference })),
      );
    },
  );
  updateIndex(summarize(p, thumb));
  committed?.();
  publishSummaryChange({ kind: "saved", id: p.id });
  try { await collectAssets(); return true; }
  catch { return false; } // The committed marker survives for the next maintenance pass.
}
export async function loadProject(id: string, viewIncompleteLegacy = false): Promise<StoredProject | null> {
  return tx(["projects", "assets"], "readonly", async (t) => {
    const p = (await request(t.objectStore("projects").get(id))) as
      StoredProject | undefined;
    if (!p) return null;
    await hydrate(t, p, viewIncompleteLegacy && (p.migration === "pending" || !p.schemaVersion));
    return p;
  });
}
// Freeze the recipe without resolving any original assets. The reference loader
// captures the same stored metadata, even if the project is edited meanwhile.
export async function loadBatchRecipe(id: string) {
  const p: StoredProject | undefined = await tx(['projects'], 'readonly', t => request(t.objectStore('projects').get(id)));
  if (!p) return null;
  const { name, lut, parameters, matchEngine, resultEngine, engineVersion, cubeVersion, colorSpace, resultStale } = p;
  const reference = p.reference;
  return { name, lut, parameters, matchEngine, resultEngine, engineVersion, cubeVersion, colorSpace, resultStale,
    rawSettings:p.source?.raw?.settings ?? p.rawRecipes?.source?.settings,
    reference: reference ? () => tx(['assets'],'readonly', async t => {
      const pair = {source:null,reference:{...reference,raw:reference.raw && {...reference.raw}}};
      await hydrate(t,pair); return pair.reference;
    }) : null };
}
async function hydrate(t: IDBTransaction, p: Pick<StoredProject,'source'|'reference'>, partial = false) {
  for (const slot of ["source", "reference"] as const) {
    const photo=p[slot];
    if (!photo) continue;
    if (!photo.blob) {
      const a=await request(t.objectStore("assets").get(photo.assetId!));
      if (!a && partial) { p[slot] = null; continue; }
      if (!a) throw new Error("项目照片缺失");
      photo.blob=a.blob;
    }
    if (photo.raw && !photo.raw.baseline) {
      const a=await request(t.objectStore("assets").get(photo.raw.baselineAssetId!));
      if (!a && partial) { p[slot] = null; continue; }
      if (!a) throw new Error("RAW 显影基线缺失，请从原文件重新显影");
      photo.raw.baseline=a.blob;
    }
  }
}
export async function pageProjects(
  limit = 30,
  offset = 0,
  query = "",
  favorites?: Set<string>,
): Promise<{ items: ProjectSummary[]; more: boolean }> {
  return tx(
    ["summaries"],
    "readonly",
    (t) =>
      new Promise((resolve) => {
        const result: ProjectSummary[] = [];
        let skipped = 0;
        const r = t
          .objectStore("summaries")
          .index("updatedAt")
          .openCursor(null, "prev");
        r.onsuccess = () => {
          const c = r.result;
          if (!c) return resolve({ items: result, more: false });
          const p = c.value as ProjectSummary;
          if (
            (!favorites || favorites.has(p.id)) &&
            p.name.toLocaleLowerCase().includes(query.toLocaleLowerCase())
          )
            if (skipped++ >= offset) {
              if (result.length === limit)
                return resolve({ items: result, more: true });
              result.push(p);
            }
          c.continue();
        };
      }),
  );
}
export async function allSummaries() {
  return tx(["summaries"], "readonly", async (t) =>
    (
      (await request(t.objectStore("summaries").getAll())) as ProjectSummary[]
    ).sort((a, b) => b.updatedAt - a.updatedAt),
  );
}
// Explicit full read for migration and audits, never used by product lists.
export async function listProjects() {
  const a = await allSummaries();
  return (await Promise.all(a.map((p) => loadProject(p.id)))).filter(
    (p): p is StoredProject => !!p,
  );
}
function updateIndex(p?: ProjectSummary, remove?: string) {
  try {
    const a = listSummaries().filter((x) => x.id !== (p?.id ?? remove));
    if (p) a.push({ ...p, preview: undefined });
    localStorage.setItem(
      "paritone-projects",
      JSON.stringify(a.sort((a, b) => b.updatedAt - a.updatedAt)),
    );
  } catch {}
}
export function listSummaries(): ProjectSummary[] {
  try {
    const a = JSON.parse(localStorage.getItem("paritone-projects") ?? "[]");
    return Array.isArray(a) ? a.filter((x) => typeof x?.id === "string") : [];
  } catch {
    return [];
  }
}
export async function removeProject(id: string) {
  let changed = false;
  await tx(["projects", "summaries", "trash", "migrations"], "readwrite", async (t) => {
    const p = await request(t.objectStore("projects").get(id));
    const s = await request(t.objectStore("summaries").get(id));
    changed = !!s;
    if (p) {
      const trash = t.objectStore("trash");
      const key = await request(trash.getKey(id)) === undefined ? id : crypto.randomUUID();
      await request(trash.add({ id: key, project: p, summary: s, deletedAt: Date.now() }));
      await request(t.objectStore("migrations").put(refs("trash:" + key, p)));
      await request(t.objectStore("migrations").delete("project:" + id));
    }
    await request(t.objectStore("projects").delete(id));
    await request(t.objectStore("summaries").delete(id));
  });
  updateIndex(undefined, id);
  if (changed) publishSummaryChange({ kind: "removed", id });
}
export async function trashProjects(): Promise<
  {
    id: string;
    project: StoredProject;
    summary: ProjectSummary;
    deletedAt: number;
  }[]
> {
  return tx(["trash"], "readonly", (t) =>
    request(t.objectStore("trash").getAll()),
  );
}
export async function restoreProject(id: string) {
  let summary: ProjectSummary | undefined;
  await tx(["trash", "projects", "summaries", "migrations"], "readwrite", async (t) => {
    const r = await request(t.objectStore("trash").get(id));
    if (!r) return;
    const p = r.project as StoredProject;
    if(!p.schemaVersion)p.migration="pending";
    if (await request(t.objectStore("projects").getKey(p.id)) !== undefined) {
      p.id = newProjectId();
      p.name += "（恢复副本）";
    }
    summary = { ...(r.summary ?? summarize(p)), id: p.id, name: p.name, resultStale: p.resultStale };
    await request(t.objectStore("projects").add(p));
    await request(t.objectStore("summaries").put(summary));
    await request(t.objectStore("migrations").put(refs("project:" + p.id, p)));
    await request(t.objectStore("migrations").delete("trash:" + id));
    await request(t.objectStore("trash").delete(id));
  });
  if (summary) {
    updateIndex(summary);
    publishSummaryChange({ kind: "restored", id: summary.id });
  }
}

export async function permanentlyDelete(id: string) {
  await tx(["trash", "migrations"], "readwrite", async (t) => {
    await request(t.objectStore("trash").delete(id));
    await request(t.objectStore("migrations").delete("trash:" + id));
  });
  await collectAssets();
}
export async function collectAssets() {
  await tx(["migrations", "assets"], "readwrite", async (t) => {
    t.objectStore('migrations').delete('maintenance:asset-gc');
    const used = new Set<string>();
    for (const r of await request(t.objectStore("migrations").getAll()))
      for (const id of r.assetIds ?? []) used.add(id);
    const r = t.objectStore("assets").openKeyCursor();
    r.onsuccess = () => {
      const c = r.result;
      if (c) {
        if (!used.has(String(c.key))) {
          t.objectStore("assets").delete(c.key);
          t.objectStore("migrations").delete("asset:" + c.key);
        }
        c.continue();
      }
    };
  });
}
export async function expireTrash() {
  const count=await tx(['trash','migrations'],'readwrite',async t=>{
    const trash=t.objectStore('trash'), owners=t.objectStore('migrations');
    const ids=await request(trash.index('deletedAt').getAllKeys(IDBKeyRange.upperBound(Date.now()-30*86400000,true)));
    for(const id of ids){trash.delete(id);owners.delete('trash:'+id);}return ids.length;
  });
  if(count || await tx(['migrations'],'readonly',t=>request(t.objectStore('migrations').getKey('maintenance:asset-gc')))) {
    try { await collectAssets(); } catch (e) {console.warn('资源清理待重试',e);}
  }
  while(await sweepLegacyOrphans()) { /* Resume from committed key, even after an interrupted startup. */ }
}
async function pruneUnused(t:IDBTransaction, ids:Iterable<IDBValidKey>) {
  const owners=t.objectStore('migrations'), byAsset=owners.index('byAsset');
  for(const id of ids) if(!await request(byAsset.count(id))){
    t.objectStore('assets').delete(id);owners.delete('asset:'+id);
  }
}
async function sweepLegacyOrphans(){
  return tx(['assets','migrations'],'readwrite',async t=>{
    const owners=t.objectStore('migrations'), pending=await request(owners.get('gc:v7'));
    if(!pending)return false;
    const keys=await request(t.objectStore('assets').getAllKeys(pending.after===undefined ? undefined : IDBKeyRange.lowerBound(pending.after,true),128));
    await pruneUnused(t,keys);
    if(keys.length<128){owners.delete('gc:v7');return false;}
    owners.put({id:'gc:v7',after:keys[keys.length-1]});return true;
  });
}
export async function saveDraft(project: StoredProject, signal?:AbortSignal) {
  const version = crypto.randomUUID();
  const source = asset(project.source),
    reference = asset(project.reference);
  await tx(["drafts", "assets", "migrations"], "readwrite", async (t) => {
    const owners=t.objectStore('migrations'), previous=await request(owners.get('draft:current'));
    const next=refs('draft:current',{...project,source,reference});
    await request(
      t.objectStore("drafts").put({
        id: "current",
        project: {
          ...project,
          source: compact(t, source),
          reference: compact(t, reference),
        },
        savedAt: Date.now(),
        version,
      }),
    );
    await request(owners.put(next));
    await pruneUnused(t,new Set<string>((previous?.assetIds ?? []).filter((id:string)=>!next.assetIds.includes(id))));
  },signal);
  return version;
}
export async function readDraft(): Promise<{
  version?: string;
  project: StoredProject;
  savedAt: number;
} | null> {
  return tx(["drafts", "assets"], "readonly", async (t) => {
    const r = await request(t.objectStore("drafts").get("current"));
    if (!r) return null;
    await hydrate(t, r.project);
    return r;
  });
}
export async function clearDraft(expected?: string | number, signal?:AbortSignal) {
  await tx(["drafts", "migrations"], "readwrite", async (t) => {
    if (expected !== undefined) {
      const current = await request(t.objectStore("drafts").get("current"));
      if ((current?.version ?? current?.savedAt) !== expected) return;
    }
    await request(t.objectStore("drafts").delete("current"));
    await request(t.objectStore("migrations").delete("draft:current"));
    if(signal)await request(t.objectStore('migrations').put({id:'maintenance:asset-gc'}));
  },signal);
  // Closing waits for the authoritative delete, not for scanning shared assets.
  if(!signal)await collectAssets();
}
export async function legacyProjects() {
  return tx(["projects"], "readonly", async (t) =>
    (await request(t.objectStore('projects').index('migration').getAll('pending'))) as StoredProject[],
  );
}
export async function purgeLegacy(id: string) {
  let changed = false;
  await tx(["projects", "summaries", "migrations"], "readwrite", async (t) => {
    changed = !!(await request(t.objectStore("summaries").getKey(id)));
    await request(t.objectStore("migrations").delete("project:" + id));
    await request(t.objectStore("projects").delete(id));
    await request(t.objectStore("summaries").delete(id));
  });
  updateIndex(undefined, id);
  if (changed) publishSummaryChange({ kind: "removed", id });
}
export const newProjectId = () =>
  `P-${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
export function usageOf(a: StoredProject[]): Usage {
  return {
    count: a.length,
    bytes: a.reduce(
      (n, p) =>
        n +
        (p.source?.blob?.size ?? 0) +
        (p.reference?.blob?.size ?? 0) +
        (p.source?.raw?.baseline?.size ?? 0) + (p.reference?.raw?.baseline?.size ?? 0) +
        (p.source?.raw?.preview?.size ?? 0) + (p.reference?.raw?.preview?.size ?? 0) +
        (p.preview?.size ?? 0) +
        (p.psOperationGuide?.calibration?.image.data.byteLength ?? 0) +
        (p.psOperationGuide?.calibration?.image.alpha?.byteLength ?? 0) +
        new Blob([p.lut]).size,
      0,
    ),
  };
}
export async function usageTotal() {
  const a = await allSummaries();
  return { count: a.length, bytes: a.reduce((n, p) => n + (p.bytes ?? 0), 0) };
}
export function formatBytes(n: number) {
  return n < 1024
    ? `${n} B`
    : n < 1048576
      ? `${(n / 1024).toFixed(1)} KB`
      : `${(n / 1048576).toFixed(1)} MB`;
}
let snapshot: ProjectSummary[] = [];
let ready = false;
export async function refreshProjectSnapshot() {
  snapshot = await allSummaries();
  ready = true;
  return snapshot;
}
export const savedProjects = () => (ready ? snapshot : []);
export const projectSnapshotReady = () => ready;
export async function clearAll() {
  await tx(stores, "readwrite", async (t) => {
    for (const n of stores) await request(t.objectStore(n).clear());
  });
  try {
    localStorage.removeItem("paritone-projects");
  } catch {}
  publishSummaryChange({ kind: "cleared" });
}

export async function storageBreakdown() {
  return tx(
    ["migrations", "summaries", "drafts", "trash"],
    "readonly",
    async (t) => {
      const inventory = await request(t.objectStore("migrations").getAll());
      const previews = inventory
        .filter((x) => x.id.startsWith("project:"))
        .reduce((n, p) => n + (p.previewBytes ?? 0) + (p.guideBytes ?? 0), 0);
      return {
        assets: inventory
          .filter((x) => x.id.startsWith("asset:"))
          .reduce((n, p) => n + p.bytes, 0),
        previews,
        drafts: await request(t.objectStore("drafts").count()),
        trash: await request(t.objectStore("trash").count()),
      };
    },
  );
}
