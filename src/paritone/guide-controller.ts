import type { MatchSession } from "./session.ts";
import type { UserPreferences } from "./preferences.ts";
import {
  guideInputKeys,
  adjustmentKey,
  digest,
  type GenerateGuideInput,
} from "../core/ps-guide/fit.ts";
import {
  analysisImage,
  resizeImage,
  type HighlightRisk,
  type compareImported,
  type previewPixels,
} from "../core/ps-guide/images.ts";
import {
  completeLayer,
  currentExecution,
  retainPrefix,
} from "../core/ps-guide/progress.ts";
import {
  MODEL_VERSION,
  newProgress,
  type GuideCommand,
  type GuideRecipe,
  type GuideAnalysisImage,
  type PsOperationGuide,
  type GuideCalibration,
} from "../core/ps-guide/types.ts";
import { copyRecipe } from "../core/ps-guide/text.ts";
import {
  isGuideCommand,
  type GuideEnvelope,
  type GuideSnapshot,
} from "../core/ps-guide/protocol.ts";
import { decodePhotoPixels } from "../core/photo-pixels.ts";
import type { RgbImage } from "../core/color/statistics.ts";

type Job = { worker: Worker; reject: (error: Error) => void; timer: number };
const asRgb = (image: GuideAnalysisImage): RgbImage => ({
  ...image,
  maxValue: 1,
});
export class GuideController {
  private bound = "";
  private snapshot: GuideSnapshot = {
    projectToken: "",
    projectName: "",
    mode: "detailed",
    status: "idle",
    readOnly: false,
    error: "",
    notice: "",
    saveStatus: "",
    images: { previews: [] },
  };
  private listeners = new Set<(s: GuideSnapshot) => void>();
  private jobs = new Map<string, Job>();
  private urls: string[] = [];
  private serial = 0;
  private source: GuideAnalysisImage | null = null;
  private keys: { inputKey: string; targetKey: string } | null = null;
  private seenSource: unknown;
  private seenReference: unknown;
  private seenCube = "";
  private seenStale = false;
  private seenToken = "";
  private previewId = "";
  private previewRequest = 0;
  private confirming: {
    key: string;
    image: GuideAnalysisImage;
    fingerprint: string;
    name: string;
    error: GuideRecipe["error"];
  } | null = null;
  private generateAfterUpdate = false;
  constructor(
    private session: MatchSession,
    private prefs: UserPreferences,
  ) {
    session.subscribe(() => void this.sync().catch((e) => this.reportError(e)));
    const bridge = window.paritoneDesktopHost?.guide;
    bridge?.onCommand((e) => {
      void this.command(e).catch((error) => this.reportError(error));
    });

  }
  subscribe(fn: (s: GuideSnapshot) => void) {
    this.listeners.add(fn);
    fn(this.snapshot);
    return () => {
      this.listeners.delete(fn);
    };
  }
  getSnapshot() {
    return this.snapshot;
  }
  async open() {
    if (!this.bound) {
      this.bound = this.session.projectToken;
      await this.sync(true);
    }
    this.emit();
    const config = await window.paritoneDesktopHost?.guide?.open();
    this.snapshot.disabled = config?.disabled === true;
    if (this.snapshot.disabled) this.generateAfterUpdate = false;
    this.emit();
    if (
      !this.snapshot.disabled &&
      this.snapshot.status === "waiting" &&
      !this.snapshot.guide
    )
      this.generateAfterUpdate = true;
    if (
      !this.snapshot.disabled &&
      this.snapshot.status === "ready" &&
      !this.snapshot.guide &&
      !this.snapshot.task
    )
      void this.generate().catch((e) => {
        this.snapshot.error = e instanceof Error ? e.message : String(e);
        this.emit();
      });
  }
  private emit() {
    this.snapshot.mode = this.prefs.values.guideMode;
    this.snapshot.readOnly = this.bound !== this.session.projectToken;
    this.listeners.forEach((f) => f({ ...this.snapshot }));
    void window.paritoneDesktopHost?.guide
      ?.publish(this.snapshot, this.session.projectToken)
      .catch(() => {});
  }
  private reportError(error: unknown) {
    if (!String(error).includes("取消")) {
      this.snapshot.error =
        error instanceof Error ? error.message : String(error);
      this.emit();
    }
  }
  private cancelJobs() {
    this.serial++;
    for (const j of this.jobs.values()) {
      clearTimeout(j.timer);
      j.worker.terminate();
      j.reject(new Error("任务已取消"));
    }
    this.jobs.clear();
    delete this.snapshot.task;
  }
  private releaseImages() {
    for (const u of this.urls) URL.revokeObjectURL(u);
    this.urls = [];
    this.snapshot.images = { previews: [] };
    delete this.snapshot.highlights;
    delete this.snapshot.imageCalibrationId;
    this.previewId = "";
  }
  private clearConfirmation() {
    this.confirming = null;
    delete this.snapshot.confirmation;
  }
  private async sync(force = false) {
    const s = this.session.state;
    if (!this.bound) return;
    if (this.bound !== this.session.projectToken) {
      this.cancelJobs();
      this.clearConfirmation();
      this.generateAfterUpdate = false;
      this.snapshot.notice = "主窗口已切换项目。此处保留原方案供查阅。";
      this.emit();
      return;
    }
    this.snapshot.projectToken = this.bound;
    this.snapshot.projectName = s.name;
    this.snapshot.saveStatus = s.draftStatus;
    const guide = s.psOperationGuide;
    const prior = this.snapshot.guide;
    this.snapshot.guide = guide
      ? {
          recipe: guide.recipe,
          progress: guide.progress,
          calibration: guide.calibration
            ? {
                round: guide.calibration.round,
                id: guide.calibration.id,
                error: guide.calibration.error,
                fingerprint: guide.calibration.fingerprint,
                pending: guide.calibration.pending,
                history: guide.calibration.history,
              }
            : undefined,
        }
      : undefined;
    this.snapshot.legacy = s.psGuide ?? undefined;
    const changed =
      force ||
      this.seenSource !== s.source ||
      this.seenReference !== s.reference ||
      this.seenCube !== s.cube ||
      this.seenStale !== s.stale ||
      this.seenToken !== this.session.projectToken;
    if (changed) {
      this.cancelJobs();
      this.keys = null;
      this.source = null;
      this.releaseImages();
      this.clearConfirmation();
      this.snapshot.targetKey = undefined;
      this.snapshot.referenceConsent = undefined;
      this.snapshot.referenceAccepted = false;
      this.snapshot.referenceReview = s.reference ? "checking" : "unavailable";
      this.seenSource = s.source;
      this.seenReference = s.reference;
      this.seenCube = s.cube;
      this.seenStale = s.stale;
      this.seenToken = this.session.projectToken;
    }
    if (!changed && (prior?.recipe.id !== guide?.recipe.id || prior?.calibration?.id !== guide?.calibration?.id || prior?.calibration?.pending !== guide?.calibration?.pending)) {
      const reviews = prior?.recipe.id === guide?.recipe.id && guide?.calibration?.pending ? this.snapshot.highlights : undefined;
      this.releaseImages();
      this.snapshot.highlights = reviews;
      this.clearConfirmation();
    }
    this.snapshot.images.reference = s.reference?.url;
    this.snapshot.status =
      s.busy || s.loading.source || s.loading.reference
        ? "waiting"
        : s.stale
          ? "stale"
          : !s.source
            ? "missing-source"
            : !s.cube
              ? "no-result"
              : "ready";
    this.emit();
    if (changed && s.source && s.cube) {
      const token = this.serial,
        photo = s.source,
        cube = s.cube;
      this.source = analysisImage(photo.pixels, photo.width, photo.height);
      const keys = await guideInputKeys(
        asRgb(this.source),
        cube,
        photo.bitDepth === 16 ? 16 : 8,
      );
      if (token !== this.serial) return;
      this.keys = keys;
      this.snapshot.targetKey = keys.targetKey;
      if (
        guide &&
        (guide.recipe.inputKey !== keys.inputKey ||
          guide.recipe.modelVersion !== MODEL_VERSION)
      )
        this.snapshot.status = "stale";
      await this.preview();
      this.emit();
      this.maybeGenerate();
    } else if (
      !changed &&
      guide &&
      this.keys &&
      guide.recipe.inputKey !== this.keys.inputKey
    ) {
      this.snapshot.status = "stale";
      this.releaseImages();
      this.emit();
    } else if (
      guide &&
      !changed &&
      this.keys &&
      this.previewId !==
        `${guide.recipe.id}:${guide.calibration?.id ?? ""}:${guide.calibration?.pending ?? false}`
    )
      void this.preview();
    else this.maybeGenerate();
  }
  private maybeGenerate() {
    if (!this.generateAfterUpdate || this.snapshot.disabled || this.snapshot.status !== "ready" || this.snapshot.guide || this.snapshot.referenceReview === "checking" || !this.keys) return;
    this.generateAfterUpdate = false;
    void this.generate().catch((e) => this.reportError(e));
  }
  private async run<T>(
    payload: Record<string, unknown>,
    generation = false,
  ): Promise<T> {
    if (!this.keys) throw new Error("正在准备当前效果，请稍后重试");
    const id = crypto.randomUUID(),
      projectToken = this.bound,
      targetKey = this.keys.targetKey;
    const worker = new Worker(new URL("./guide.worker.ts", import.meta.url), {
      type: "module",
    });
    return new Promise((resolve, reject) => {
      const finish = (value?: unknown, error?: Error) => {
        const job = this.jobs.get(id);
        if (!job) return;
        clearTimeout(job.timer);
        worker.terminate();
        this.jobs.delete(id);
        if (this.snapshot.task?.id === id) delete this.snapshot.task;
        error ? reject(error) : resolve(value as T);
      };
      const timer = window.setTimeout(
        () =>
          finish(
            undefined,
            new Error(
              generation
                ? "方案计算超时，已有方案已保留，请重试"
                : "预览或校准计算超时，请重试",
            ),
          ),
        generation ? 65000 : 30000,
      );
      this.jobs.set(id, { worker, reject, timer });
      if (generation)
        this.snapshot.task = {
          id,
          stage: "建立源图与目标的配对样本",
          candidates: 0,
        };
      worker.onmessage = (event) => {
        if (!this.jobs.has(id)) return;
        const r = event.data;
        if (
          r.id !== id ||
          r.projectToken !== this.bound ||
          this.bound !== this.session.projectToken ||
          r.targetKey !== this.keys?.targetKey
        ) {
          finish(undefined, new Error("目标已变化，已丢弃旧任务"));
          return;
        }
        if (r.progress) {
          if (generation) {
            this.snapshot.task = { id, ...r.progress };
            this.emit();
          }
          return;
        }
        finish(r, r.error ? new Error(r.error) : undefined);
      };
      worker.onerror = (e) =>
        finish(undefined, new Error(e.message || "指南计算进程无法启动"));
      worker.postMessage({ ...payload, id, projectToken, targetKey });
      this.emit();
    });
  }
  private imageUrl(pixels: Uint8ClampedArray, width: number, height: number) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    canvas
      .getContext("2d")!
      .putImageData(
        new ImageData(new Uint8ClampedArray(pixels), width, height),
        0,
        0,
      );
    return canvas.toDataURL("image/png");
  }
  private async preview() {
    if (!this.source || !this.keys) return;
    const guide = this.session.state.psOperationGuide;
    if (
      this.session.state.stale ||
      (guide &&
        (guide.recipe.inputKey !== this.keys.inputKey ||
          guide.recipe.modelVersion !== MODEL_VERSION))
    ) {
      this.releaseImages();
      this.emit();
      return;
    }
    const previewId = `${guide?.recipe.id ?? "none"}:${guide?.calibration?.id ?? ""}:${guide?.calibration?.pending ?? false}`;
    this.previewId = previewId;
    const request = ++this.previewRequest;
    const reference = this.session.state.reference;
    const cal = guide?.calibration,
      stale = guide?.recipe.inputKey !== this.keys.inputKey;
    try {
      const r = await this.run<{
        images: ReturnType<typeof previewPixels>;
        review: NonNullable<GuideSnapshot["referenceReview"]>;
        highlights?: HighlightRisk[][];
      }>({
        kind: "preview",
        source: asRgb(this.source),
        cube: this.session.state.cube,
        adjustments:
          stale || cal?.pending
            ? []
            : (guide?.recipe.layers.map((l) => l.adjustment) ?? []),
        baseline: cal ? asRgb(cal.image) : undefined,
        reference: reference ? asRgb(analysisImage(reference.pixels, reference.width, reference.height, 480)) : undefined,
        bitDepth: guide?.recipe.bitDepth,
        reviewOriginalStack: cal?.pending && cal.round === 1 ? guide?.recipe.layers.map((l) => l.adjustment) : undefined,
      });
      if (this.previewId !== previewId || request !== this.previewRequest || this.bound !== this.session.projectToken || this.session.state.stale) return;
      const im = r.images,
        encode = (p: Uint8ClampedArray) =>
          this.imageUrl(p, im.width, im.height);
      this.snapshot.images = {
        source: encode(im.source),
        reference: reference?.url,
        target: encode(im.target),
        actual: im.actual ? encode(im.actual) : undefined,
        previews: im.previews.map(encode),
      };
      this.snapshot.referenceReview = r.review;
      if (r.review === "gray-mismatch") this.snapshot.referenceConsent ??= crypto.randomUUID();
      this.snapshot.highlights = r.highlights ?? (cal?.pending ? this.snapshot.highlights : undefined);
      this.snapshot.imageCalibrationId = im.actual ? cal?.id : undefined;
      this.emit();
      this.maybeGenerate();
    } catch (e) {
      if (this.previewId === previewId && request === this.previewRequest && this.bound === this.session.projectToken && !String(e).includes("取消")) {
        if (this.snapshot.referenceReview === "checking") this.snapshot.referenceReview = "unavailable";
        this.snapshot.error = e instanceof Error ? e.message : String(e);
        this.emit();
      }
    }
  }
  private store(guide: PsOperationGuide) {
    this.session.setOperationGuide(guide);
  }
  private async generate(skipId?: string, refine = false) {
    if (this.snapshot.disabled)
      throw new Error("新版指南生成已由内部开关暂停。已有方案可继续查阅。");
    if (this.snapshot.task) return;
    const s = this.session.state;
    if (s.busy || s.loading.source || s.loading.reference) {
      this.snapshot.notice = "当前效果正在更新，完成后可生成指南。";
      this.emit();
      return;
    }
    if (s.stale) {
      if(s.source?.raw || s.reference?.raw) throw new Error("RAW 显影已改变，请先返回工作区点击更新仿色，再生成指南");
      if (!(await this.session.match()))
        throw new Error(this.session.state.error || "当前效果更新失败");
      await this.sync(true);
    }
    if (this.snapshot.referenceReview === "checking") {
      if (!this.snapshot.guide) this.generateAfterUpdate = true;
      return;
    }
    if (!skipId && !refine && this.snapshot.referenceReview === "gray-mismatch" && !this.snapshot.referenceAccepted) return;
    if (!this.source || !this.keys || !s.source || !s.cube)
      throw new Error("请先在工作区生成效果，或重新关联源照片");
    const token = this.serial,
      old = s.psOperationGuide ?? undefined;
    const same = old?.recipe.inputKey === this.keys.inputKey;
    const calibration =
      refine || (skipId && same) ? old?.calibration : undefined;
    if (refine && !calibration) throw new Error("请先导入 实际编辑结果");
    const prefix =
      skipId && old
        ? old.recipe.layers.slice(0, old.progress.completed.length)
        : [];
    const skipped =
      skipId && old
        ? [
            ...old.progress.skipped,
            adjustmentKey(
              old.recipe.layers.find((l) => l.id === skipId)!.adjustment,
            ),
          ]
        : same
          ? (old?.progress.skipped ?? [])
          : [];
    this.snapshot.error = "";
    this.snapshot.notice = "";
    const input: GenerateGuideInput = {
      source: asRgb(this.source),
      cube: s.cube,
      projectToken: this.bound,
      bitDepth: s.source.bitDepth === 16 ? 16 : 8,
      ...this.keys,
      prefix,
      excluded: skipped,
      baseline: calibration ? asRgb(calibration.image) : undefined,
      round: calibration?.round,
    };
    try {
      const result = await this.run<{ recipe: GuideRecipe }>({ kind: "generate", input }, true);
      if (token !== this.serial) return;
      const recipe = result.recipe as GuideRecipe;
      const progress = refine ? newProgress(recipe) : retainPrefix(same ? old : undefined, recipe);
      progress.skipped = skipped;
      if (skipId) this.snapshot.notice = "已跳过这组参数。请使用重算后的步骤；可能再次出现同一种工具。";
      this.store({
        recipe,
        progress,
        calibration: calibration
          ? { ...calibration, pending: false }
          : undefined,
      });
      this.emit();
    } catch (e) {
      if (token === this.serial && !String(e).includes("取消")) {
        this.snapshot.error = e instanceof Error ? e.message : String(e);
        this.emit();
      }
    }
  }
  private async importResult(c: Extract<GuideCommand, { type: "import" }>) {
    this.snapshot.error = "";
    if (!this.source || !this.keys || !this.session.state.psOperationGuide)
      throw new Error("请先生成当前源照片的方案");
    this.clearConfirmation();
    if (!/\.(png|tif|tiff)$/i.test(c.name))
      throw new Error("请导入 PNG 或 TIFF 无损 编辑器导出图");
    const token = this.serial,
      photo = this.session.state.source!;
    const id = crypto.randomUUID();
    this.snapshot.task = {
      id,
      stage: "读取 实际编辑结果并检查同源结构",
      candidates: 0,
    };
    this.emit();
    try {
      let pixels: RgbImage, width: number, height: number;
      if (window.paritoneDesktopHost?.image) {
        const decoded = await window.paritoneDesktopHost.image({
          action: "guide-analysis",
          bytes: new Uint8Array(c.bytes),
          requestId: id,
        });
        ({ pixels, width, height } = decoded);
      } else {
        if (/\.tiff?$/i.test(c.name))
          throw new Error("浏览器验证环境只支持 PNG；TIFF 请在桌面版导入");
        const d = await decodePhotoPixels(
          new Blob([c.bytes], { type: "image/png" }),
          null,
          1800,
          true,
          true,
          true,
        );
        d.bitmap.close();
        if (!d.rgb) throw new Error("PNG 解码失败");
        width = d.originalWidth;
        height = d.originalHeight;
        pixels = { width: d.width, height: d.height, data: d.rgb };
      }
      if (token !== this.serial) return;
      if (width !== photo.width || height !== photo.height)
        throw new Error(
          `尺寸不符：需要 ${photo.width} × ${photo.height}，导入为 ${width} × ${height}。请勿裁切、缩放或旋转。`,
        );
      const image: GuideAnalysisImage = {
        ...resizeImage(pixels, this.source.width, this.source.height),
        originalWidth: width,
        originalHeight: height,
      };
      const r = await this.run<{
        comparison: ReturnType<typeof compareImported>;
      }>({
        kind: "assess",
        source: asRgb(this.source),
        actual: asRgb(image),
        cube: this.session.state.cube,
      });
      if (token !== this.serial) return;
      if (r.comparison.structure === "mismatch")
        throw new Error("图像结构与源照片明显不符，请检查照片、方向和裁切");
      const fingerprint = await digest(image.data.buffer as ArrayBuffer);
      if (token !== this.serial) return;
      const imported = {
        key: crypto.randomUUID(),
        image,
        fingerprint,
        name: c.name,
        error: r.comparison.error,
      };
      if (r.comparison.structure === "uncertain") {
        const im = await this.run<{
          images: ReturnType<typeof previewPixels>;
        }>({
          kind: "preview",
          source: asRgb(this.source),
          cube: this.session.state.cube,
          adjustments: [],
          baseline: asRgb(image),
        });
        if (token !== this.serial || this.bound !== this.session.projectToken) return;
        if (!im.images.actual) throw new Error("预览缺少校准图像");
        this.confirming = imported;
        this.snapshot.confirmation = {
          key: imported.key,
          name: c.name,
          source: this.imageUrl(
            im.images.source,
            im.images.width,
            im.images.height,
          ),
          actual: this.imageUrl(
            im.images.actual,
            im.images.width,
            im.images.height,
          ),
        };
        this.snapshot.notice =
          "结构检查无法确认。请对照照片内容、方向与边缘，再确认是否为同一张未裁切照片。";
      } else this.acceptImport(imported);
    } finally {
      if (this.snapshot.task?.id === id) delete this.snapshot.task;
      this.emit();
    }
  }
  private acceptImport(item: NonNullable<GuideController["confirming"]>) {
    const old = this.session.state.psOperationGuide!;
    const calibration: GuideCalibration = {
      id: crypto.randomUUID(),
      round: (old.calibration?.round ?? 0) + 1,
      fingerprint: item.fingerprint,
      image: item.image,
      error: item.error,
      pending: true,
      history: [
        ...(old.calibration?.history ?? []),
        { recipe: old.recipe, progress: structuredClone(old.progress) },
      ],
    };
    this.clearConfirmation();
    this.snapshot.notice =
      "已导回 Photoshop 结果 C，原操作记录已保留。";
    this.store({ ...old, calibration });
  }
  async command(envelope: GuideEnvelope) {
    const c = envelope.command;
    if (!isGuideCommand(c)) return;
    if (c.type === "attach") {
      this.cancelJobs();
      this.generateAfterUpdate = false;
      this.bound = this.session.projectToken;
      this.snapshot.error = "";
      this.snapshot.notice = "";
      await this.sync(true);
      if (
        !this.snapshot.disabled &&
        this.snapshot.status === "ready" &&
        !this.snapshot.guide
      )
        await this.generate();
      return;
    }
    if (
      envelope.projectToken !== this.bound ||
      this.bound !== this.session.projectToken
    ) {
      this.snapshot.notice = "项目已切换，请打开当前项目指南。";
      this.emit();
      return;
    }
    const guide = this.session.state.psOperationGuide;
    if (envelope.recipeId !== (guide?.recipe.id ?? null)) return;
    try {
      if (c.type === "mode") {
        this.prefs.update({ guideMode: c.mode });
        this.emit();
        return;
      }
      if (c.type === "cancel") {
        this.cancelJobs();
        this.clearConfirmation();
        this.generateAfterUpdate = false;
        this.snapshot.notice = "已取消，原方案已保留。";
        this.emit();
        return;
      }
      if (c.type === "adopt-preview") {
        if (this.snapshot.status !== "ready" || this.snapshot.disabled || this.snapshot.referenceReview !== "gray-mismatch" || this.snapshot.referenceConsent !== c.key || this.snapshot.referenceAccepted) return;
        this.snapshot.referenceAccepted = true;
        this.emit();
        await this.generate();
        return;
      }
      if (c.type === "refresh" || c.type === "generate") {
        await this.generate();
        return;
      }
      if (c.type === "save") {
        await this.session.save();
        this.snapshot.notice = "项目与指南已保存";
        this.emit();
        return;
      }
      if (c.type === "export-lut") {
        this.session.download("cube");
        return;
      }
      if (c.type === "copy" && guide) {
        await navigator.clipboard.writeText(
          copyRecipe(guide.recipe, this.prefs.values.guideMode, c.layerId, !!guide.calibration && !guide.calibration.pending),
        );
        this.snapshot.notice = "已复制操作说明，可用于查阅。";
        this.emit();
        return;
      }
      if (!guide) return;
      if (c.type === "view") {
        if (
          c.layerId !== null &&
          !guide.recipe.layers.some((l) => l.id === c.layerId)
        )
          return;
        this.store({
          ...guide,
          progress: { ...guide.progress, viewedId: c.layerId, scrollTop: 0 },
        });
        return;
      }
      if (c.type === "scroll") {
        if (guide.progress.scrollTop !== c.scrollTop)
          this.store({
            ...guide,
            progress: { ...guide.progress, scrollTop: c.scrollTop },
          });
        return;
      }
      if (this.snapshot.task) throw new Error("请等待当前任务完成，或取消任务");
      if (this.snapshot.disabled)
        throw new Error("指南现为只读查阅状态，新生成与校准已暂停");
      if (this.snapshot.status !== "ready")
        throw new Error(
          "当前方案属于旧目标。请更新效果或重新关联源照片后生成指南",
        );
      if (
        guide.calibration?.pending &&
        (c.type === "complete" || c.type === "skip")
      )
        throw new Error("已导入实际结果，请先查看差异或生成追加修正");
      if (c.type === "complete")
        this.store({
          ...guide,
          progress: completeLayer(guide.recipe, guide.progress, c.layerId),
        });
      else if (c.type === "skip") {
        if (currentExecution(guide.recipe, guide.progress)?.id !== c.layerId)
          throw new Error("只能跳过当前尚未执行的层");
        await this.generate(c.layerId);
      } else if (c.type === "import") await this.importResult(c);
      else if (c.type === "confirm-import") {
        if (this.confirming?.key === c.key) this.acceptImport(this.confirming);
      }
      else if (c.type === "discard-import") {
        this.clearConfirmation();
        this.emit();
      } else if (c.type === "refine") await this.generate(undefined, true);
    } catch (e) {
      this.snapshot.error = e instanceof Error ? e.message : String(e);
      this.emit();
    }
  }
}
