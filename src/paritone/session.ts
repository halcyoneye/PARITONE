import { rawErrorMessage } from "../core/raw-errors.ts";
import { decodePhotoPixels } from "../core/photo-pixels";
import {
  saveProject,
  loadProject,
  newProjectId,
  type StoredProject,
  saveDraft,
  clearDraft,
  ENGINE_VERSION,
  PROJECT_SCHEMA,
} from "./projects";
import type { StoredPhoto } from "../core/color-projects";
import type { RgbImage } from "../core/color/statistics";
import type { MatchRecipe, PsGuideSnapshot } from "../core/project-types";
import type { PsOperationGuide } from "../core/ps-guide/types.ts";
import { formatMatchDetails } from "../core/color/diagnostic-report";
import type {
  FamilyPolicy,
  MatchParameters,
} from "../core/color/match.ts";
import { summarizeTransfer } from "./transfer-summary";
import type { RawSettings, RawPhoto, RawRecipe } from "../core/raw-types.ts";
import type { MatchEngine, FilmCraftEngineIdentity } from "../core/match-engine.ts";
import type { DesktopFilmCraftFit, DesktopFilmCraftRequest } from "../core/desktop.ts";
export type Slot = "source" | "reference";
export type Photo = StoredPhoto & { url: string; pixels: RgbImage };
export type Settings = MatchRecipe;
export type SessionState = {
  id: string | null;
  name: string;
  source: Photo | null;
  reference: Photo | null;
  result: string | null;
  cube: string;
  engine: MatchEngine;
  resultEngine: FilmCraftEngineIdentity | null;
  resultRecipe: MatchRecipe | null;
  needsManualGenerate: boolean;
  parameters: StoredProject["parameters"] | null;
  psGuide: PsGuideSnapshot | null;
  psOperationGuide: PsOperationGuide | null;
  options: Settings;
  stale: boolean;
  draftStatus: string;
  busy: boolean;
  loading: Record<Slot, boolean>;
  dirty: boolean;
  error: string;
  errorKind: "import" | "match" | "open" | "";
  failedProjectId: string | null;
  mode: StoredProject["mode"];
};
type WorkerResult = {
  measurements?: import('../core/match-engine.ts').FilmCraftMeasurements;
  rgba: Uint8ClampedArray<ArrayBuffer>;
  width: number;
  height: number;
  cube: string;
  parameters: StoredProject["parameters"] | null;
  error?: string;
};
const pct = (value: number) => `${(value * 100).toFixed(2)}%`;
function recipeDescription(recipe: MatchRecipe | null) {
  if (!recipe) return "生成配方未记录";
  const region = recipe.referenceRegion;
  return [
    `仿色方式：${recipe.intent === "palette" ? "参考配色" : "自然风格"}；整体风格强度：${pct(recipe.styleStrength)}`,
    `明暗关系：${pct(recipe.toneStrength)}；色彩强度：${pct(recipe.chromaStrength)}`,
    `中性色保护：${pct(recipe.neutralProtection)}；暖色范围保护：${pct(recipe.warmProtection)}`,
    `参考区域：${region ? `左 ${pct(region.x)}，上 ${pct(region.y)}，宽 ${pct(region.width)}，高 ${pct(region.height)}` : "全图"}；影调：${recipe.toneUsesWholeReference || !region ? "全图" : "选区"}`,
  ].join("\n");
}
const initial = (): SessionState => ({
  id: null,
  name: "未命名色彩研究",
  source: null,
  reference: null,
  result: null,
  cube: "",
  engine: "paritone",
  resultEngine: null,
  resultRecipe: null,
  needsManualGenerate: false,
  parameters: null,
  psGuide: null,
  psOperationGuide: null,
  options: {
    styleStrength: 1,
    // A new study takes the reference's palette: on the projects people saved,
    // that is what they were after, and the natural intent leaves a source
    // whose colours the reference lacks almost untouched.
    intent: "palette",
    toneStrength: 0.5,
    chromaStrength: 0.6,
    neutralProtection: 0.35,
    warmProtection: 0,
    // A selection chooses colours; tone follows the whole reference unless the
    // user asks otherwise. Projects saved before this keep their own setting.
    toneUsesWholeReference: true,
    referenceRegion: null,
  },
  stale: false,
  draftStatus: "",
  busy: false,
  loading: { source: false, reference: false },
  dirty: false,
  error: "",
  errorKind: "",
  failedProjectId: null,
  mode: "managed",
});
export class MatchSession {
  constructor(private autosave = true) {}
  state = initial();
  projectToken = crypto.randomUUID();
  private listeners = new Set<(s: SessionState) => void>();
  private epoch = 0;
  private generation = 0;
  private rawCancellation = 0;
  private revision = 0;
  private slots = { source: 0, reference: 0 };
  private worker: Worker | null = null;
  private workerPair: {source: Photo; reference: Photo | null} | null = null;
  private workerTimeout = 0;
  private imports = new Set<string>();
  private settle: (value: boolean) => void = () => {};
  private resultBlob: Blob | null = null;
  private createdAt = 0;
  private pendingLegacy = false;
  private saving: Promise<string> | null = null;
  private past: Settings[] = [];
  private future: Settings[] = [];
  private historyRequest: symbol | null = null;
  private variants = new Map<string, Settings>();
  private lightRecipes: Partial<Record<Slot,RawRecipe>> = {};
  private fitRequest = "";
  private recipe(raw: RawPhoto): RawRecipe { const {baseline,baselineAssetId,preview,...recipe}=raw; return recipe; }
  private rawRecipes() { return {...this.lightRecipes,...Object.fromEntries((["source","reference"] as const).filter(slot=>this.state[slot]?.raw).map(slot=>[slot,this.recipe(this.state[slot]!.raw!)]))}; }
  private recipeVersion: Pick<StoredProject, "engineVersion" | "cubeVersion" | "colorSpace"> = {
    engineVersion: ENGINE_VERSION,
    cubeVersion: 2,
    colorSpace: "srgb",
  };
  private draftTimer = 0;
  private draftStarted = 0;
  private draftVersion?: string | number;
  private draftChain: Promise<unknown> = Promise.resolve();
  private closeDiscard?: AbortSignal;
  get canUndo() {
    return !this.historyRequest && this.past.length > 0;
  }
  get canRedo() {
    return !this.historyRequest && this.future.length > 0;
  }
  cancel() {
    this.rawCancellation++;
    for (const requestId of this.imports) void window.paritoneDesktopHost?.image?.({action:"cancel",requestId}).catch(() => {});
    this.invalidate();
    this.emit();
  }
  private snapshotProject(target: "draft" | "project" = "draft", now = Date.now()): StoredProject {
    const retainPhotos = target === "draft" || this.state.mode === "managed";
    const storedPhoto = (photo: Photo | null): StoredPhoto | null => {
      if (!retainPhotos || !photo) return null;
      const { url, pixels, ...stored } = photo;
      return stored;
    };
    return {
      id: this.state.id ?? "draft",
      name: this.state.name,
      createdAt: this.createdAt || now,
      updatedAt: now,
      mode: this.state.mode,
      source: storedPhoto(this.state.source),
      reference: storedPhoto(this.state.reference),
      rawRecipes: this.rawRecipes(),
      variants: Object.fromEntries(this.variants),
      lut: this.state.cube,
      preview: this.resultBlob,
      schemaVersion: PROJECT_SCHEMA,
      migration: this.pendingLegacy ? "pending" : undefined,
      ...this.recipeVersion,
      matchEngine: this.state.engine,
      resultEngine: this.state.resultEngine ?? undefined,
      resultRecipe: this.state.resultRecipe ?? undefined,
      resultStale: this.state.stale,
      parameters: {
        ...(this.state.parameters ?? { effectiveHueShift: 0, chromaGain: 1 }),
        ...this.state.options,
      },
      psGuide: this.state.psGuide ?? undefined,
      psOperationGuide: this.state.psOperationGuide ?? undefined,
    };
  }
  private hasRecoverableEdit() {
    return this.autosave && this.state.dirty && !!(this.state.source || this.state.reference || this.state.id);
  }
  private scheduleDraft() {
    if (this.closeDiscard || !this.hasRecoverableEdit())
      return;
    this.state.draftStatus = "恢复草稿待保存";
    if (!this.draftStarted) this.draftStarted = Date.now();
    clearTimeout(this.draftTimer);
    this.draftTimer = window.setTimeout(
      () => {
        const epoch = this.epoch,
          revision = this.revision,
          p = this.snapshotProject();
        this.draftStarted = 0;
        this.draftChain = this.draftChain
          .catch(() => {})
          .then(async () => {
            if (epoch !== this.epoch || this.closeDiscard) return;
            try {
              const version = await saveDraft(p);
              if (epoch === this.epoch) this.draftVersion = version;
              if (epoch === this.epoch && revision === this.revision) {
                this.state.draftStatus = "恢复草稿已保存";
                this.listeners.forEach((f) => f(this.state));
              }
            } catch (e) {
              this.state.draftStatus = "恢复草稿保存失败：" + String(e);
              this.listeners.forEach((f) => f(this.state));
            }
          });
      },
      Math.max(0, Math.min(2000, 10000 - (Date.now() - this.draftStarted))),
    );
  }
  /** Close-time flush also protects guide changes made in the last autosave interval. */
  async flushDraft(signal?:AbortSignal) {
    if(this.closeDiscard)throw Error('正在清理恢复草稿');
    clearTimeout(this.draftTimer);
    this.draftStarted = 0;
    if (!this.hasRecoverableEdit())
      return;
    const epoch = this.epoch,
      revision = this.revision,
      project = this.snapshotProject();
    const pending = this.draftChain
      .catch(() => {})
      .then(async () => {
        signal?.throwIfAborted();
        if (epoch !== this.epoch) return;
        try {
          const version = await saveDraft(project,signal);
          if (epoch === this.epoch) this.draftVersion = version;
          if (epoch === this.epoch && revision === this.revision)
            this.state.draftStatus = "恢复草稿已保存";
        } catch (e) {
          this.state.draftStatus = "恢复草稿保存失败：" + String(e);
          throw e;
        }
      });
    this.draftChain = pending;
    await pending;
  }
  setOperationGuide(guide: PsOperationGuide) {
    this.state.psOperationGuide = guide;
    this.state.dirty = true;
    this.revision++;
    this.emit();
  }
  undo() { return this.moveHistory(this.past,this.future); }
  redo() { return this.moveHistory(this.future,this.past); }
  private async moveHistory(from:Settings[],to:Settings[]) {
    const target=from.at(-1);
    if(!target || this.historyRequest || this.state.loading.source || this.state.loading.reference)return false;
    const previous=structuredClone(this.state.options),token=Symbol();
    this.historyRequest=token;
    try {
      if(!await this.applyOptions(target) || this.historyRequest!==token)return false;
      from.pop();to.push(previous);return true;
    } finally {if(this.historyRequest===token){this.historyRequest=null;this.emit();}}
  }
  hasVariant(name: string) {
    return this.variants.has(name);
  }
  saveVariant(name: string) {
    this.variants.set(name, structuredClone(this.state.options));
    this.state.dirty = true;
    this.revision++;
    this.emit();
  }
  async useVariant(name: string): Promise<'applied'|'unchanged'|'failed'|'cancelled'|'busy'> {
    const p = this.variants.get(name);
    if (!p) return 'failed';
    if (this.historyRequest || this.state.loading.source || this.state.loading.reference) return 'busy';
    const previous=structuredClone(this.state.options);
    if(JSON.stringify(previous)===JSON.stringify(p))return 'unchanged';
    const token=Symbol(), cancellation=this.rawCancellation,source=this.state.source?.blob,reference=this.state.reference?.blob;
    this.historyRequest=token;
    try {
      const applied=await this.applyOptions(structuredClone(p));
      if(this.historyRequest!==token || this.rawCancellation!==cancellation || source!==this.state.source?.blob || reference!==this.state.reference?.blob)return 'cancelled';
      if(!applied)return 'failed';
      this.past.push(previous);if(this.past.length>50)this.past.shift();this.future=[];
      return 'applied';
    } finally {if(this.historyRequest===token){this.historyRequest=null;this.emit();}}
  }
  resetOptions() {
    this.setOptions({...initial().options,rawDevelop:this.state.options.rawDevelop});
  }
  get optionsAreDefault() {
    const defaults = initial().options;
    return (Object.keys(defaults) as (keyof Settings)[]).every(
      key => this.state.options[key] === defaults[key],
    );
  }
  private async applyOptions(options: Settings, refresh?:Slot) {
    this.invalidate();
    const epoch=this.epoch;
    const cancellation=this.rawCancellation;
    const changed=(["source","reference"] as const).filter(slot=> {
      const p=this.state[slot], settings=options.rawDevelop?.[slot];
      return p?.raw && settings && (refresh===slot || JSON.stringify(p.raw.settings)!==JSON.stringify(settings));
    });
    if (!changed.length) {
      this.state.options=structuredClone(options); this.state.stale=!!this.state.cube;
      this.state.dirty=true; this.revision++; this.emit(); return true;
    }
    const tokens=Object.fromEntries(changed.map(slot=>[slot,++this.slots[slot]]));
    for (const slot of changed) this.state.loading[slot]=true;
    this.emit();
    const results=await Promise.allSettled(changed.map(async slot=>{
      const photo=this.state[slot]!;
      return [slot,await this.decode(photo.blob,photo.name,refresh===slot ? undefined : photo.raw,options.rawDevelop![slot],true,photo.mediaId)] as const;
    }));
    const photos=results.flatMap(r=>r.status==="fulfilled"?[r.value]:[]);
    const obsolete=epoch!==this.epoch || cancellation!==this.rawCancellation || changed.some(slot=>tokens[slot]!==this.slots[slot]);
    const failure=results.find(r=>r.status==="rejected");
    if (obsolete || failure) {
      photos.forEach(([,p])=>URL.revokeObjectURL(p.url));
      if (!obsolete && failure?.status==="rejected") {console.error(failure.reason);this.state.error=rawErrorMessage(failure.reason) ?? String(failure.reason);this.state.errorKind="import";}
    } else {
      this.releaseMatchWorker();
      for (const [slot,photo] of photos) {photo.assetId=this.state[slot]!.assetId;URL.revokeObjectURL(this.state[slot]!.url);this.state[slot]=photo;}
      this.state.options=structuredClone(options);
      this.state.stale=!!this.state.cube;
      this.state.needsManualGenerate=true;
      this.state.error=""; this.state.errorKind="";
      this.state.dirty=true; this.revision++;
    }
    if (epoch===this.epoch) {
      for (const slot of changed) if(tokens[slot]===this.slots[slot]) this.state.loading[slot]=false;
      this.emit();
    }
    return !obsolete && !failure;
  }
  async updateRawComponent(slot:Slot) {
    if (!this.state[slot]?.raw || this.state.loading[slot]) return false;
    return this.applyOptions(structuredClone(this.state.options),slot);
  }
  async previewRaw(slot: Slot, settings: RawSettings, requestId: string) {
    const photo = this.state[slot];
    const image = window.paritoneDesktopHost?.image;
    if (!photo?.raw || !photo.mediaId || !image) throw new Error("RAW 预览需要已导入的桌面照片");
    const result = await image({ action: "raw-preview", mediaId: photo.mediaId, raw: this.recipe(photo.raw), settings, requestId });
    return new Blob([result.preview], { type: "image/png" });
  }
  async developRaw(slot:Slot, settings:RawSettings) {
    if (!this.state[slot]?.raw || this.state.loading[slot]) return false;
    const previous = structuredClone(this.state.options);
    const next=structuredClone(this.state.options);
    next.rawDevelop={...next.rawDevelop,[slot]:settings};
    if (JSON.stringify(next)===JSON.stringify(this.state.options)) return true;
    if (!await this.applyOptions(next)) return false;
    this.past.push(previous);
    if (this.past.length>50) this.past.shift();
    this.future=[];
    this.emit();
    return true;
  }

  subscribe(fn: (s: SessionState) => void) {
    this.listeners.add(fn);
    fn(this.state);
    return () => {
      this.listeners.delete(fn);
    };
  }
  private emit() {
    this.scheduleDraft();
    this.listeners.forEach((fn) => fn(this.state));
  }
  private invalidate() {
    this.cancelFitRequest();
    this.generation++;
    clearTimeout(this.workerTimeout);
    if (this.state.busy) this.releaseMatchWorker();
    this.settle(false);
    this.settle = () => {};
    this.state.busy = false;
  }
  private releaseMatchWorker() {
    this.worker?.terminate();
    this.worker = null;
    this.workerPair = null;
  }
  private cancelFitRequest() {
    const requestId = this.fitRequest;
    this.fitRequest = "";
    if (requestId)
      void window.paritoneDesktopHost?.image?.({ action: "cancel", requestId }).catch(() => {});
  }
  private clearResult(keepCube = false) {
    if (this.state.result) URL.revokeObjectURL(this.state.result);
    this.state.result = null;
    this.resultBlob = null;
    if (!keepCube) {
      this.state.cube = "";
      this.state.parameters = null;
      this.state.resultEngine = null;
      this.state.resultRecipe = null;
    }
  }
  setEngine(engine: MatchEngine) {
    if (engine === this.state.engine || (this.state.busy && this.state.errorKind === "open")) return;
    this.invalidate();
    this.clearResult();
    this.state.engine = engine;
    this.state.needsManualGenerate = true;
    this.state.psGuide = null;
    this.state.psOperationGuide = null;
    this.state.stale = false;
    this.state.error = "";
    this.state.errorKind = "";
    this.state.dirty = true;
    this.revision++;
    this.emit();
  }
  async discardDraft() {
    clearTimeout(this.draftTimer);
    await this.draftChain.catch(() => {});
    if (this.draftVersion !== undefined) await clearDraft(this.draftVersion);
  }
  async finishDraftForClose(action:'save'|'discard',signal:AbortSignal,expected:string) {
    const epoch=this.epoch, revision=this.revision;
    const check=()=>{
      signal.throwIfAborted();
      if(this.closeDraftToken!==expected)throw Error('项目在确认后已变更，请重试');
    };
    check();
    if(action==='save'){
      await this.pendingSave;
      check();
      try {await this.flushDraft(signal);check();}
      catch(error){this.scheduleDraft();throw error;}
      return;
    }
    if(this.closeDiscard)throw Error('正在清理恢复草稿');
    this.closeDiscard=signal;
    clearTimeout(this.draftTimer);
    this.draftStarted=0;
    let done=false;
    try {
      await this.pendingSave?.catch(()=>{});
      await this.draftChain.catch(()=>{});
      check();
      if(this.draftVersion!==undefined)await clearDraft(this.draftVersion,signal);
      check();
      done=true;
    } finally {
      this.closeDiscard=undefined;
      if(!done||epoch!==this.epoch||revision!==this.revision)this.scheduleDraft();
    }
  }
  get closeDraftToken(){return `${this.epoch}:${this.revision}`;}
  reset() {
    this.historyRequest=null;
    clearTimeout(this.draftTimer);
    this.draftStarted = 0;
    this.past = [];
    this.future = [];
    this.variants.clear();
    this.lightRecipes={};
    this.draftVersion = undefined;
    this.invalidate();
    this.releaseMatchWorker();
    this.epoch++;
    this.projectToken = crypto.randomUUID();
    this.saving = null;
    this.revision++;
    for (const requestId of this.imports)
      void window.paritoneDesktopHost?.image?.({ action: "cancel", requestId });
    this.imports.clear();
    this.slots.source++;
    this.slots.reference++;
    for (const s of ["source", "reference"] as const)
      if (this.state[s]) URL.revokeObjectURL(this.state[s]!.url);
    this.clearResult();
    this.createdAt = 0;
    this.pendingLegacy = false;
    this.recipeVersion = { engineVersion: ENGINE_VERSION, cubeVersion: 2, colorSpace: "srgb" };
    this.state = initial();
    this.emit();
  }
  private async decode(blob: Blob, name: string, saved?:RawPhoto | RawRecipe, settings?:RawSettings, update=false, mediaId?:string): Promise<Photo> {
    const image = window.paritoneDesktopHost?.image;
    if (blob.size > 512 * 1024 * 1024) throw new Error("照片超过 512 MiB 限制");
    if (image) {
      const requestId = crypto.randomUUID();
      this.imports.add(requestId);
      let decoded;
      try {
        const recipe = saved && 'baseline' in saved ? this.recipe(saved) : saved;
        decoded = update && mediaId && settings ? await image({ action: 'raw-develop', mediaId, raw: recipe, settings, requestId }) : await image({
          action: "import",
          name, settings, raw:recipe,
          baselineBytes: !update && saved && "baseline" in saved ? new Uint8Array(await saved.baseline.arrayBuffer()) : undefined,
          bytes: new Uint8Array(await blob.arrayBuffer()),
          requestId,
        });
      } finally {
        this.imports.delete(requestId);
      }
      return {
        blob,
        name,
        width: decoded.width,
        height: decoded.height,
        mediaId: decoded.mediaId,
        bitDepth: decoded.bitDepth,
        profile: decoded.profile,
        developedMediaId:decoded.developedMediaId,
        raw:decoded.raw && decoded.baselineBytes ? {...decoded.raw,baseline:new Blob([decoded.baselineBytes],{type:"image/tiff"}),baselineAssetId: saved && "baselineAssetId" in saved && !update ? saved.baselineAssetId : undefined,preview:new Blob([decoded.preview],{type:"image/png"})} : undefined,
        url: URL.createObjectURL(
          new Blob([decoded.preview], { type: "image/png" }),
        ),
        pixels: decoded.pixels,
      };
    }
    const decoded = await decodePhotoPixels(blob, null, 1800, true, true, true);
    decoded.bitmap.close();
    if (!decoded.rgb)
      throw new Error("照片解码失败，请使用 JPEG、PNG 或 WebP 图片");
    return {
      blob,
      name,
      width: decoded.originalWidth,
      height: decoded.originalHeight,
      url: URL.createObjectURL(blob),
      pixels: {
        data: decoded.rgb,
        alpha: decoded.data
          ? Float32Array.from(
              { length: decoded.width * decoded.height },
              (_, i) => decoded.data![i * 4 + 3] / 255,
            )
          : undefined,
        width: decoded.width,
        height: decoded.height,
      },
    };
  }
  async import(slot: Slot, blob: Blob, name: string) {
    const token = ++this.slots[slot];
    this.invalidate();
    this.releaseMatchWorker();
    this.state.loading[slot] = true;
    this.state.error = "";
    this.state.errorKind = "";
    this.emit();
    try {
      const photo = await this.decode(blob, name, this.lightRecipes[slot], this.lightRecipes[slot]?.settings);
      if (token !== this.slots[slot]) {
        URL.revokeObjectURL(photo.url);
        return false;
      }
      const keepCube =
        slot === "source" &&
        this.state.mode === "reference" &&
        !this.state.reference &&
        !!this.state.cube;
      const reconnect = this.state.mode === 'reference' && !!this.state.id && !this.state[slot];
      this.invalidate();
      if (this.state[slot]) URL.revokeObjectURL(this.state[slot]!.url);
      this.state[slot] = photo;
      if (photo.raw) this.state.options.rawDevelop={...this.state.options.rawDevelop,[slot]:photo.raw.settings};
      else if(this.state.options.rawDevelop) delete this.state.options.rawDevelop[slot];
      if (slot === "reference") this.state.options.referenceRegion = null;
      this.past = [];
      this.future = [];
      if (!reconnect) this.variants.clear();
      this.clearResult(keepCube);
      if (keepCube && this.state.parameters) {
        this.state.parameters = {
          ...this.state.parameters,
          diagnostics: undefined,
          filmCraftMeasurements: undefined,
          matchDetails: undefined,
          guideMetrics: undefined,
          sourceClippedHigh: undefined,
          sourceClippedLow: undefined,
        };
      }
      this.state.dirty = true;
      this.revision++;
      if (slot === "source" && !this.state.id)
        this.state.name = name.replace(/\.[^.]+$/, "");
      return true;
    } catch (e) {
      if (token === this.slots[slot]) {
        this.state.errorKind = "import";
        const label = slot === "source" ? "原图" : "参考图";
        // Desktop IPC prefixes its error message. Show only this known,
        // actionable cause; unrelated decoder errors keep the generic message.
        this.state.error = e instanceof Error && e.message.includes("照片的 ICC 配置损坏或与像素通道不相容")
          ? `这张${label}的 ICC 配置损坏或与像素通道不相容。请先转换为有效的 sRGB 照片再导入。`
          : e instanceof Error && /RAW_|512 MiB|内存|1 亿/.test(e.message) ? rawErrorMessage(e) ?? e.message : `无法读取这张${label}。请选择支持的 RAW、JPG、PNG、WebP、AVIF 或 TIFF 文件。`;
      }
      console.error(e);
      return false;
    } finally {
      if (token === this.slots[slot]) {
        this.state.loading[slot] = false;
        this.emit();
      }
    }
  }
  setOptions(patch: Partial<Settings>) {
    if(this.historyRequest)return;
    const next = structuredClone(this.state.options);
    if (patch.rawDevelop) next.rawDevelop=structuredClone(patch.rawDevelop);
    if (typeof patch.toneUsesWholeReference === "boolean")
      next.toneUsesWholeReference = patch.toneUsesWholeReference;
    if (patch.intent === "natural" || patch.intent === "palette")
      next.intent = patch.intent;
    for (const key of [
      "styleStrength",
      "toneStrength",
      "chromaStrength",
      "neutralProtection",
      "warmProtection",
    ] as const) {
      const n = patch[key];
      if (typeof n === "number" && Number.isFinite(n))
        next[key] = Math.max(0, Math.min(1, n));
    }
    if ("referenceRegion" in patch) {
      const r = patch.referenceRegion;
      if (r && [r.x, r.y, r.width, r.height].some((n) => !Number.isFinite(n)))
        return;
      next.referenceRegion = r
        ? {
            x: Math.max(0, Math.min(0.999, r.x)),
            y: Math.max(0, Math.min(0.999, r.y)),
            width: Math.max(
              0.001,
              Math.min(1 - Math.max(0, Math.min(0.999, r.x)), r.width),
            ),
            height: Math.max(
              0.001,
              Math.min(1 - Math.max(0, Math.min(0.999, r.y)), r.height),
            ),
          }
        : null;
    }
    if (JSON.stringify(next) === JSON.stringify(this.state.options)) return;
    this.past.push(structuredClone(this.state.options));
    if (this.past.length > 50) this.past.shift();
    this.future = [];
    this.applyOptions(next);
  }
  togglePsGuideStep(id: string) {
    const step = this.state.psGuide?.steps.find((item) => item.id === id);
    if (!step) return;
    step.completed = !step.completed;
    this.state.dirty = true;
    this.revision++;
    this.emit();
  }
  rename(value: string) {
    const name = value.trim() || "未命名色彩研究";
    if (name === this.state.name) return;
    this.state.name = name;
    this.state.dirty = true;
    this.revision++;
    this.emit();
  }
  setMode(mode: StoredProject["mode"]) {
    if (mode === this.state.mode) return;
    this.state.mode = mode;
    this.state.dirty = true;
    this.revision++;
    this.emit();
  }
  match(cube?: string, manual = false): Promise<boolean> {
    if (
      (!cube && !manual && this.state.needsManualGenerate) ||
      !this.state.source ||
      this.state.loading.source ||
      this.state.loading.reference ||
      (!this.state.reference && !cube)
    )
      return Promise.resolve(false);
    this.invalidate();
    const token = this.generation;
    const savedParameters = this.state.parameters;
    const savedEngine = this.state.resultEngine;
    const savedRecipe = this.state.resultRecipe;
    const wasStale = this.state.stale;
    const options = structuredClone(this.state.options);
    this.state.busy = true;
    this.state.error = "";
    this.state.errorKind = "";
    this.emit();
    return new Promise((resolve) => {
      this.settle = resolve;
      let settled = false;
      const obsolete = () => settled || token !== this.generation;
      const finish = (ok: boolean, error?: unknown) => {
        if (obsolete()) return;
        settled = true;
        this.cancelFitRequest();
        if (error) {
          this.state.errorKind = "match";
          this.state.error =
            error instanceof Error ? error.message : String(error);
        }
        this.state.busy = false;
        clearTimeout(this.workerTimeout);
        if (!ok || !this.workerPair) this.releaseMatchWorker();
        if (this.worker) { this.worker.onmessage = null; this.worker.onerror = null; }
        this.settle = () => {};
        this.emit();
        resolve(ok);
      };
      const start = async () => {
        const source = this.state.source!;
        const reference = this.state.reference;
        let nativeResult: DesktopFilmCraftFit | undefined;
        if (!cube && this.state.engine === "filmcraft") {
          const image = window.paritoneDesktopHost?.image;
          const sourceId = source.developedMediaId ?? source.mediaId;
          const referenceId = reference?.developedMediaId ?? reference?.mediaId;
          if (!image || !sourceId || !referenceId)
            throw new Error("FilmCraft 需要 PARITONE 桌面版和已导入的两张照片");
          const requestId = crypto.randomUUID();
          this.fitRequest = requestId;
          const request: DesktopFilmCraftRequest = { action: "filmcraft-fit", source: sourceId, reference: referenceId, options, requestId };
          nativeResult = await image(request);
          if (obsolete() || this.fitRequest !== requestId) return;
          this.fitRequest = "";
          if (!nativeResult.cube) throw new Error("FilmCraft: 没有返回有效映射");
        }
        const reusable = !cube && !nativeResult;
        const samePair = reusable && this.workerPair?.source === source && this.workerPair.reference === reference;
        if (!samePair) this.releaseMatchWorker();
        const worker = this.worker ?? new Worker(
          new URL("./match.worker.ts", import.meta.url),
          { type: "module" },
        );
        this.worker = worker;
        this.workerPair = reusable ? { source, reference } : null;
        this.workerTimeout = window.setTimeout(
          () => finish(false, new Error("色彩计算超时，请重试")),
          120000,
        );
        worker.onmessage = async (event: MessageEvent<WorkerResult>) => {
          if (obsolete()) return;
          try {
            const result = event.data;
            if (result.error) throw new Error(result.error);
            if (!result.cube || (!cube && !nativeResult && result.parameters?.fittedEngine !== ENGINE_VERSION))
              throw new Error("拟合未返回完整结果或引擎版本");
            const canvas = document.createElement("canvas");
            canvas.width = result.width;
            canvas.height = result.height;
            const ctx = canvas.getContext("2d");
            if (!ctx) throw new Error("无法创建照片预览");
            ctx.putImageData(
              new ImageData(result.rgba, result.width, result.height),
              0,
              0,
            );
            const blob = await new Promise<Blob>((res, rej) =>
              canvas.toBlob(
                (b) => (b ? res(b) : rej(new Error("预览编码失败"))),
                "image/png",
              ),
            );
            if (obsolete()) return;
            this.clearResult();
            this.resultBlob = blob;
            this.state.result = URL.createObjectURL(blob);
            this.state.cube = result.cube;
            this.state.resultEngine = nativeResult?.engine ?? (cube ? savedEngine : null);
            this.state.resultRecipe = cube ? savedRecipe : options;
            if (!cube)
              this.recipeVersion = { engineVersion: nativeResult ? undefined : result.parameters!.fittedEngine, cubeVersion: 2, colorSpace: "srgb" };
            this.state.stale = cube ? wasStale : false;
            if (!cube) {
              this.pendingLegacy = false;
              this.state.needsManualGenerate = false;
            }
            this.state.parameters = nativeResult?.parameters ?? result.parameters ??
              savedParameters ?? {
                ...this.state.options,
                effectiveHueShift: 0,
                chromaGain: 1,
              };
            if (cube && savedEngine) this.state.parameters = {...this.state.parameters, filmCraftMeasurements: result.measurements};
            if (!cube) this.state.dirty = true;
            this.revision++;
            finish(true);
          } catch (e) {
            finish(false, e);
          }
        };
        worker.onerror = (e) =>
          finish(false, new Error(e.message || "色彩计算失败，请重试"));
        worker.postMessage({
          ...(!samePair ? { source: source.pixels, reference: nativeResult || cube ? null : reference?.pixels ?? null } : {}),
          options,
          cube: nativeResult?.cube ?? cube,
          measureFilm: !!(cube && savedEngine),
        });
      };
      void start().catch((e) => finish(false, e));
    });
  }
  get pendingSave() { return this.saving; }
  save(): Promise<string> {
    if (this.saving) return this.saving;
    const run = async () => {
      if (
        this.state.busy ||
        this.state.loading.source ||
        this.state.loading.reference
      )
        throw new Error("请等待照片处理完成后保存");

      if (!this.state.source && !this.state.id) throw new Error("请先导入原图");
      if (this.pendingLegacy) throw new Error("旧项目尚未重建；原记录已保留。请补齐照片并生成后保存。");
      if (this.state.mode === "reference" && !this.state.cube)
        throw new Error("轻量项目需要先生成色彩方案，或选择完整项目保存照片");
      const epoch = this.epoch,
        revision = this.revision,
        now = Date.now(),
        id = this.state.id ?? newProjectId();
      let maintenanceOk = await saveProject({ ...this.snapshotProject("project", now), id }, () => {
        if(epoch===this.epoch){this.state.id=id;this.createdAt ||= now;}
      });
      if (epoch === this.epoch) {
        this.state.id = id;
        this.createdAt = this.createdAt || now;
        if (revision === this.revision) {
          this.state.dirty = false;
          this.state.draftStatus = "";
          clearTimeout(this.draftTimer);
          if (this.autosave)
            this.draftChain = this.draftChain
              .catch(() => {})
              .then(async () => {
                if (epoch === this.epoch && revision === this.revision && this.draftVersion !== undefined)
                  await clearDraft(this.draftVersion);
              });
        }
        this.emit();
        try {await this.draftChain;} catch {maintenanceOk=false;}
        if(!maintenanceOk && epoch===this.epoch && revision===this.revision){
          this.state.draftStatus='项目已保存，清理待重试';this.emit();
        }
      }
      return id;
    };
    const pending = run().finally(() => {
      if (this.saving === pending) this.saving = null;
    });
    this.saving = pending;
    return this.saving;
  }
  async open(id: string) {
    this.reset();
    const token = this.generation;
    this.state.busy = true;
    this.state.errorKind = "open";
    this.emit();
    try {
      const project = await loadProject(id, true);
      if (token !== this.generation) return;
      await this.openStored(project);
    } catch (error) {
      if (token !== this.generation) return;
      this.state.busy = false;
      this.state.errorKind = "open";
      this.state.failedProjectId = id;
      this.state.error = `项目打开失败：${error instanceof Error ? error.message : String(error)}`;
      this.emit();
    }
  }
  async rebuildLegacyProject(project: StoredProject): Promise<StoredProject> {
    if (!project.source?.blob || !project.reference?.blob) throw new Error("重建需要原图和参考图");
    // Restore the historical input settings, never the old mapping or preview.
    await this.openStored({ ...project, lut: "", preview: null, resultEngine: undefined });
    if (this.state.error || !(await this.match(undefined, true)) || !this.resultBlob || !this.state.parameters)
      throw new Error(this.state.error || "仿色未完成");
    return {
      ...project, ...this.recipeVersion, migration: "ready", resultStale: false,
      resultEngine: this.state.resultEngine ?? undefined, resultRecipe: this.state.resultRecipe ?? undefined,
      lut: this.state.cube, preview: this.resultBlob, parameters: { ...this.state.parameters, ...this.state.options },
    };
  }
  async openStored(project: StoredProject | null, recover = false, draftVersion?: string | number) {
    this.reset();
    this.draftVersion = draftVersion;
    const token = this.generation;
    this.state.busy = true;
    this.state.errorKind = "open";
    this.emit();
    try {
      if (!project) throw new Error("项目不存在");
      this.pendingLegacy = project.migration === "pending" || (!project.schemaVersion && project.id !== "draft");
      if (token !== this.generation) return;
      const decoded = await Promise.allSettled([
        project.source
          ? this.decode(project.source.blob, project.source.name,project.source.raw)
          : Promise.resolve(null),
        project.reference
          ? this.decode(project.reference.blob, project.reference.name,project.reference.raw)
          : Promise.resolve(null),
      ]);
      const photos = decoded.map((r) =>
        r.status === "fulfilled" ? r.value : null,
      );
      const failed = decoded.find((r) => r.status === "rejected");
      if (token !== this.generation || (failed && !this.pendingLegacy)) {
        photos.forEach((p) => {
          if (p) URL.revokeObjectURL(p.url);
        });
        if (failed?.status === "rejected") throw failed.reason;
        return;
      }
      Object.assign(this.state, {
        id: recover && project.id==='draft' ? null : project.id,
        name: project.name,
        source: photos[0],
        reference: photos[1],
        cube: project.lut,
        engine: project.matchEngine === "filmcraft" ? "filmcraft" : "paritone",
        resultEngine: project.lut ? project.resultEngine ?? null : null,
        resultRecipe: project.lut && project.resultRecipe ? structuredClone(project.resultRecipe) : null,
        needsManualGenerate: !project.lut && project.matchEngine !== undefined,
        parameters: project.parameters,
        psGuide: project.psGuide ?? null,
        mode: project.mode,
        options: {
          styleStrength: project.parameters.styleStrength ?? 1,
          // A project from before the intent existed was fitted by an engine
          // that kept every colour in its family: natural.
          intent: project.parameters.intent === "palette" ? "palette" : "natural",
          toneStrength: project.parameters.toneStrength,
          chromaStrength: project.parameters.chromaStrength,
          neutralProtection: project.parameters.neutralProtection,
          warmProtection: project.parameters.warmProtection ?? 0,
          toneUsesWholeReference: project.parameters.toneUsesWholeReference ?? false,
          referenceRegion: project.parameters.referenceRegion ?? null,
        },
      });
      this.lightRecipes=project.mode==="reference" ? project.rawRecipes ?? {} : {};
      this.state.options.rawDevelop=Object.fromEntries((["source","reference"] as const).filter(slot=>this.state[slot]?.raw).map(slot=>[slot,this.state[slot]!.raw!.settings]));
      this.recipeVersion = {
        engineVersion: project.engineVersion,
        cubeVersion: project.cubeVersion,
        colorSpace: project.colorSpace,
      };
      const { isOperationGuide } = await import("../core/ps-guide/progress.ts");
      if (token !== this.generation) return;
      this.state.psOperationGuide = isOperationGuide(project.psOperationGuide)
        ? project.psOperationGuide
        : null;
      for (const slot of ["source", "reference"] as const)
        if (this.state[slot] && project[slot])
          this.state[slot]!.assetId = project[slot]!.assetId;
      this.variants = new Map(
        Object.entries(project.variants ?? {}).map(([name, saved]) => [
          name,
          {
            ...saved,
            intent: saved.intent === "palette" ? "palette" : "natural",
            styleStrength: saved.styleStrength ?? 1,
            toneUsesWholeReference: saved.toneUsesWholeReference ?? false,
          },
        ]),
      );
      this.createdAt = project.createdAt;
      if (project.preview) {
        this.resultBlob = project.preview;
        this.state.result = URL.createObjectURL(project.preview);
      }
      this.state.busy = false;
      this.state.errorKind = "";
      this.state.dirty = recover;
      this.state.stale = project.resultStale ?? false;
      if (this.pendingLegacy && (!photos[0] || !photos[1])) {
        this.state.error = "旧项目缺少可读取的原图或参考图，已保留原结果。";
        this.state.errorKind = "import";
      }
      this.emit();
      if (!project.preview && project.lut && photos[0] && !project.resultStale)
        await this.match(project.lut);
    } catch (e) {
      if (token === this.generation) {
        this.state.busy = false;
        this.state.errorKind = "open";
        this.state.failedProjectId = project?.id ?? null;
        this.state.error = `项目打开失败：${e instanceof Error ? e.message : String(e)}`;
        this.emit();
      }
    }
  }
  async exportOriginal(format: "jpeg" | "png" | "tiff") {
    if (this.state.loading.source || this.state.loading.reference || this.state.stale || !this.state.cube || !this.state.source?.mediaId)
      throw new Error("请在桌面端生成最新仿色结果");
    return window.paritoneDesktopHost!.image!({
      action: "export",
      format,
      name: this.state.name,
      mediaId: this.state.source.developedMediaId ?? this.state.source.mediaId,
      cube: this.state.cube,
      requestId: crypto.randomUUID(),
    });
  }
  download(kind: "cube" | "preview" | "report") {
    if (this.state.stale || this.state.loading.source || this.state.loading.reference) throw new Error("请更新仿色后导出");
    // The stored parameter blob is a structural subset so that projects saved by
    // earlier engines still open; the family strategy is read defensively and
    // simply omitted from a report that predates it.
    const stored = this.state.parameters as
      | (MatchParameters & { familyPolicies?: FamilyPolicy[] })
      | null;
    const familyLabel: Record<string, string> = {
      reds: "红",
      yellows: "黄",
      greens: "绿",
      cyans: "青",
      blues: "蓝",
      magentas: "洋红",
    };
    const named = (list: { name: string; hueShift?: number }[]) =>
      list
        .map((policy) =>
          policy.hueShift === undefined
            ? (familyLabel[policy.name] ?? policy.name)
            : `${familyLabel[policy.name] ?? policy.name} ${policy.hueShift > 0 ? "+" : ""}${policy.hueShift.toFixed(1)}°`,
        )
        .join("、");
    const policies = stored?.familyPolicies ?? [];
    const moved = policies.filter((policy) => policy.status === "migrated");
    const capped = policies.filter((policy) => policy.status === "capped");
    const skipped = policies.filter((policy) => policy.status === "skipped");
    const familySummary = [
      moved.length ? `迁移 ${named(moved)}` : "迁移 无",
      capped.length ? `触顶 ${named(capped)}` : null,
      skipped.length ? `跳过 ${named(skipped)}（参考无对应）` : "跳过 无",
    ]
      .filter(Boolean)
      .join("；");
    const transferSummary = summarizeTransfer(this.state.parameters);
    const transferLine = [transferSummary.line, transferSummary.advice]
      .filter(Boolean)
      .join(" ");
    const skin = stored?.skinPolicy;
    const skinSummary = skin?.version === 1 && skin.intent === this.state.resultRecipe?.intent
      ? `${skin.intent === "palette" ? "参考配色" : "自然风格"}；参考肤色样本${skin.matched ? "充足" : "不足"}；模型色相上限 ${skin.maxShift}°，色度倍率 ${skin.minGain.toFixed(2)}–${skin.maxGain.toFixed(2)}。这是颜色空间肤色带参数，并非人脸识别或最终像素的保证；与暖色范围保护分别记录。`
      : "旧结果未可靠记录此策略，重新生成后可查看。";
    const filmCraft = this.state.resultEngine;
    const measurement = this.state.parameters?.filmCraftMeasurements;
    const report = filmCraft && this.state.parameters ? [
      `${this.state.name} · FilmCraft ${filmCraft.upstreamVersion} / 适配层 ${filmCraft.adapterVersion}`,
      "sRGB SDR · 标准 Cube 2",
      `组件 SHA-256：${filmCraft.componentFingerprint}`,
      recipeDescription(this.state.resultRecipe),
      measurement ? `可见原图样本 ${measurement.samples}；编码 RGB 平均位移 ${pct(measurement.meanRgbShift)}；亮度信号变化 ${pct(measurement.meanLumaChange)}。\n近白 ${pct(measurement.nearWhiteBefore)} → ${pct(measurement.nearWhiteAfter)}；近黑 ${pct(measurement.nearBlackBefore)} → ${pct(measurement.nearBlackAfter)}。` : "没有保存像素测量。",
      "此引擎不生成 PARITONE 色族模型诊断。Cube 只包含仿色，不包含 RAW 解码或显影。",
    ].join("\n\n") : null;
    const blob =
      kind === "cube"
        ? this.state.cube
          ? new Blob([this.state.cube], { type: "text/plain;charset=utf-8" })
          : null
        : kind === "report"
          ? report ? new Blob([report], { type: "text/plain;charset=utf-8" })
          : this.state.parameters
            ? new Blob(
                [
                  `${this.state.name} — PARITONE\n\n色彩空间：sRGB SDR\n引擎：${this.state.parameters.fittedEngine ?? this.recipeVersion.engineVersion ?? "未记录"} · 标准 Cube：${this.recipeVersion.cubeVersion ?? "未记录"}\n${recipeDescription(this.state.resultRecipe)}\n色相变化：${this.state.parameters.effectiveHueShift?.toFixed(1) ?? "未测"}°（模型 ${(stored?.modelHueShift ?? this.state.parameters.effectiveHueShift)?.toFixed(1) ?? "未测"}°，LUT 峰值 ${(stored?.lutHueShift?.max ?? 0).toFixed(1)}°）${transferLine ? "\n" + transferLine : ""}\n色族策略：${familySummary}\n肤色带：${skinSummary}\n色度倍率：${this.state.parameters.chromaGain?.toFixed(3) ?? "未测"}\n高光近白比例：${((this.state.parameters.sourceClippedHigh ?? 0) * 100).toFixed(2)}%\n暗部近黑比例：${((this.state.parameters.sourceClippedLow ?? 0) * 100).toFixed(2)}%\n注意：近白与近黑是像素测量，不直接代表信息不可恢复。\n${this.state.parameters.diagnostics ? `参考有效样本：${this.state.parameters.diagnostics.referenceSamples}\n中性像素：${(this.state.parameters.diagnostics.neutralShare * 100).toFixed(1)}%\n明度跨度：原图 ${this.state.parameters.diagnostics.sourceSpan.toFixed(1)} / 参考 ${this.state.parameters.diagnostics.referenceSpan.toFixed(1)}` : ""}\n\nLUT 使用：在支持 3D LUT 的编辑器中载入本项目导出的 .cube 文件。LUT 面向 sRGB 输入。预览图最长边为 1800 像素；LUT 可应用到原始尺寸照片。`,
                ].concat([`\n\nRAW 说明：Cube 只包含显影后的仿色映射，不包含 RAW 解码、曝光或白平衡。请先使用同一显影基线；可从 PARITONE 导出不含仿色的 TIFF。`, ...(this.state.parameters.matchDetails ? ["\n\n" + formatMatchDetails(this.state.parameters.matchDetails)] : [])]),
                { type: "text/plain;charset=utf-8" },
              )
            : null
          : this.resultBlob;
    if (!blob) throw new Error("请先生成仿色结果");
    const url = URL.createObjectURL(blob),
      a = document.createElement("a");
    a.href = url;
    a.download = `${this.state.name.replace(/[<>:"/\\|?*]/g, "-")}.${kind === "cube" ? "cube" : kind === "report" ? "txt" : "png"}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    return url;
  }
  dispose() {
    this.reset();
    this.listeners.clear();
  }
}
