import { mediaCache } from './media-cache.mjs';
import {batchExecutions} from './batch-executions.mjs';
import {batchVerification, isOutputHistory, verifyBatchOutput} from './batch-verification.mjs';
import {rawIdentityLease} from './raw-identity-lease.mjs';
import {taskPresenter} from "./task-presenter.mjs";
import { taskStore } from "./task-store.mjs";
import { recoverTasks, recoverItem, needsRecovery } from "./task-ledger.mjs";
import { fileHash, suffixes, reserveStage, ownedStage, releaseStages } from './output-group.mjs';
import { processingIdentity, taskRecipe, taskRecipeHash, assertTaskImplementation } from "./processing-identity.mjs";
import {freezeInput} from './batch-input.mjs';
import {ownRawJob} from './raw-job.mjs';
import {filmOwner} from './film-worker-owner.mjs';
import {checkOutputDirectory} from './output-group.mjs';
import { app, dialog, ipcMain, utilityProcess, BrowserWindow } from "electron";
import {
  mkdir,
  writeFile,
  readFile,
  stat,
  open,
  rename,
  unlink,
} from "node:fs/promises";
import { existsSync, createReadStream } from "node:fs";
import { join, dirname, basename, extname } from "node:path";
import { createHash, randomUUID, webcrypto } from "node:crypto";
import { fileURLToPath } from "node:url";
import { couldBeRaw, rawIdentity } from "./raw-service.mjs";
import { createRawWorker } from "./raw-worker-client.mjs";
import { RAW_DEFAULTS, RAW_EXTENSIONS, normalizeRawSettings } from "./raw-settings.mjs";
import { filmCraftExecutable, filmCraftIdentity } from "./filmcraft-fit.mjs";
const here = dirname(fileURLToPath(import.meta.url));
export function installImageService(storeOptions = {}) {
  const filmCraft = filmCraftExecutable(app.isPackaged ? process.resourcesPath : undefined);
  async function validateRefitEngine(mode, recipe) {
    if (mode !== "refit" || !recipe?.resultEngine) return;
    const pinned = recipe.resultEngine;
    const actual = await filmCraftIdentity(filmCraft);
    if (pinned.id !== actual.id || pinned.upstreamVersion !== actual.upstreamVersion ||
        pinned.adapterVersion !== actual.adapterVersion || pinned.componentFingerprint !== actual.componentFingerprint)
      throw new Error("FilmCraft: 引擎实现已变，请重新生成项目并创建逐张拟合任务");
  }
  const root = join(app.getPath("userData"), "processing"),
    media = join(root, "media"),
    store = taskStore(root,storeOptions);
  const executions = batchExecutions();
  const verification = batchVerification();
  const rawService = createRawWorker(root, (requestId, progress) => {
    for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed())
      w.webContents.send('paritone:progress', {requestId:executions.owner(requestId), percent:0, ...progress});
  });
  let tasks = [];
  let active = null;
  let filmWorker = null;
  let filmOwnerState,filmFailure='';
  function retireFilm(owner){
    return owner.close().catch(e=>{filmFailure=e.message;console.error(filmFailure);throw e;}).finally(()=>{
      if(filmOwnerState===owner){filmWorker=null;filmOwnerState=null;}
    });
  }
  const queue = [];
  const cancelled = new Map();
  let pumping = false;
  let shutting = false;
  let shutdownDone = false;
  let storageError = "";
  let ledgerWarning = '', ledgerLoaded = false;
  let unknownMediaReferences = false;
  let activeBatch, processingItem;
  const closingWrites = new Set();
  const mediaReady = mkdir(media, { recursive: true });
  const ready = mediaReady.then(async () => {
    const loaded = await store.load();
    tasks = loaded.tasks;
    ledgerWarning = loaded.error;
    unknownMediaReferences = !!(loaded.issues.length || loaded.repaired);
    if (shutting) return;
    for(const t of tasks.filter(t=>['running','paused'].includes(t.state))){
      try { assertTaskImplementation(t,await processingIdentity()); } catch {if(t.state==='running'){t.state='paused';await store.save(t);}continue;}
      const prev=JSON.stringify([t.state,t.items]);await recoverTasks([t]);
      if(prev!==JSON.stringify([t.state,t.items]))await store.save(t,t.items);
    }
    if (!shutting) ledgerLoaded = true;
  }).catch(e => { ledgerLoaded = false; storageError = '任务记录无法读取或保存：'+e.message; });
  const presenter=taskPresenter();
  const notify = (task,items=[]) => {
    const update=presenter.change(task,items,storageError || ledgerWarning);
    for (const w of BrowserWindow.getAllWindows())
      if (!w.isDestroyed()) w.webContents.send("paritone:tasks", update);
  };
  const publicTask = (t) => ({
      ...t,
      reference: undefined,
      cube: undefined,
      storageError: storageError || ledgerWarning,
      items: t.items.map((i) => ({
        ...i,
        path: undefined,
        receipt: undefined,
        fingerprint: undefined,
        stages: undefined,
      })),
  });
  const publicTasks = () => tasks.map(publicTask);
  async function persist(task,items=[]) {
    if (!ledgerLoaded) throw Error(storageError || '任务记录尚未载入');
    verification.invalidate(task);
    try {await store.save(task,items);storageError='';}
    catch(e){
      storageError=e.message;
      for(const t of tasks){if(t.state==='running')t.state='paused';const token=executions.get(t);if(token)cancel(token.id);}
      await executions.close();notify();throw e;
    }
    notify(task,items);
  }
  const cache = mediaCache(media);
  const mediaPath = cache.pathFor;
  function startNext() {
    if (active || !queue.length || shutting) return;
    const task = queue.shift();
    const cooperative = task.message.action === "filmcraft-fit";
    let child;
    try {
      if(cooperative && filmOwnerState?.closing){queue.unshift(task);const old=filmOwnerState;void retireFilm(old).catch(()=>{}).then(startNext);return;}
      if(cooperative && filmFailure)throw Error(filmFailure);
      if(cooperative && !filmOwnerState){
        const group=ownRawJob('FILM');
        try{filmWorker=utilityProcess.fork(join(here,'processing-worker.mjs'),[group.name],{serviceName:'PARITONE FilmCraft'});}
        catch(e){group.close();throw e;}
        const owner=filmOwnerState=filmOwner(group,filmWorker);
        filmWorker.once('exit',()=>{void retireFilm(owner).catch(()=>{});});
      }
      child=cooperative?filmWorker:utilityProcess.fork(join(here,'processing-worker.mjs'),[],{serviceName:'PARITONE Image Processing'});
    } catch (error) { task.reject(error); queueMicrotask(startNext); return; }
    let stopped = "";
    let onClose;
    const done = new Promise((resolve) => { onClose = resolve; });
    function stop(reason) {
      if (stopped || settled) return;
      stopped = reason;
      if (cooperative) void retireFilm(filmOwnerState).then(()=>finish(false,reason),e=>{stopped=e.message;finish(false,e.message);});
      else if (!child.kill() && child.pid === undefined) child.once('spawn', killAfterSpawn);
    }
    const timeout = setTimeout(() => stop("图片任务超时"), 180000);
    function killAfterSpawn() { if (!settled && stopped) child.kill(); }
    active = { ...task, child, stop, done, cooperative };
    let settled = false;
    const finish = (ok, v, reusable = false) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      child.off('spawn',killAfterSpawn);
      active = null;
      child.off('message', onMessage);
      child.off('error', onError);
      child.off('exit', onExit);
      if (!cooperative) child.kill();
      onClose();
      ok && !stopped
        ? task.resolve(v)
        : task.reject(new Error(stopped || v || "图片任务已取消或处理进程退出"));
      startNext();
    };
    const onError = (e) => cooperative ? stop(e?.message??String(e)) : finish(false,e?.message??String(e));
    const onMessage = (r) => {
      if(stopped)return;
      if (r.progress) {
        if (stopped) return;
        for (const w of BrowserWindow.getAllWindows())
          if (!w.isDestroyed())
            w.webContents.send("paritone:progress", {
              requestId: executions.owner(task.id),
              ...r.progress,
            });
        return;
      }
      finish(r.ok, r.ok ? r.value : r.error, true);
    };
    const onExit = () => cooperative ? stop('FilmCraft 工作进程已退出') : finish(false,'图片任务已取消或处理进程退出');
    child.on('error', onError);
    child.on('message', onMessage);
    child.on('exit', onExit);
    try{child.postMessage(task.message);}catch(e){onError(e);}
  }
  function run(message, id = randomUUID(), priority = false) {
    return new Promise((resolve, reject) => {
      if (shutting || cancelled.has(id)) {
        reject(new Error("任务已取消"));
        return;
      }
      const task = { message, id, resolve, reject };
      priority ? queue.unshift(task) : queue.push(task);
      startNext();
    });
  }
  function cancel(id) {
    rawService.cancel(id);
    cancelled.set(id, Date.now());
    for (const [key, time] of cancelled)
      if (time < Date.now() - 300000) cancelled.delete(key);
    const index = queue.findIndex((t) => t.id === id);
    if (index >= 0) queue.splice(index, 1)[0].reject(new Error("任务已取消"));
    if (active?.id === id) active.stop("任务已取消");
  }

  async function prepareRaw(input, settings, saved, requestId, name = input, interactive = true, expectedFingerprint = undefined) {
    if (!await couldBeRaw(input, name)) return null;
    if (cancelled.has(requestId)) throw new Error('RAW_CANCELLED: 显影已取消');
    return rawService.run({ action: 'develop', id: requestId ?? randomUUID(), input, settings, saved, expectedFingerprint, needAnalysis: interactive }, interactive);
  }
  const importPhoto = p => cache.import(p.bytes, id => decodePhoto(p,id), () => cancelled.has(p.requestId));
  async function decodePhoto(p,id) {
    const input = mediaPath(id);
    if(p.raw?.sourceHash && p.raw.sourceHash!==id) throw new Error("RAW_SOURCE_CHANGED: 请重新导入此项目的原始 RAW 文件");
    let developed;
    if (p.baselineBytes) {
      // Saved pixels preserve the project's exact appearance across decoder upgrades.
      if (!p.raw || p.raw.sourceHash !== id || !/^[a-f0-9]{64}$/.test(p.raw.baselineHash))
        throw new Error("RAW_BASELINE: 保存的显影数据校验失败");
      if (cancelled.has(p.requestId)) throw new Error('RAW_CANCELLED: 显影已取消');
      developed=await rawService.run({ action: 'develop', id: p.requestId ?? randomUUID(), input, saved: p.raw,
        baselineBytes:p.baselineBytes, needAnalysis:true });
    } else {
      developed=await prepareRaw(input,p.settings,p.raw,p.requestId,p.name);
      if (!developed && RAW_EXTENSIONS.includes(extname(p.name ?? "").slice(1).toLowerCase()))
        throw new Error("RAW_UNSUPPORTED: 此 RAW 格式或机型暂不支持，请转换为 TIFF 后导入");
    }
    if (developed) return {...developed, mediaId:id};
    const result=await run({action:"analysis",input},p.requestId,true);
    return {...result,mediaId:id,developedMediaId:id};
  }
  async function fingerprint(path) {
    const s = await stat(path);
    if (s.size > 512 * 1024 * 1024) throw new Error("照片超过 512 MiB 限制");
    const digest = createHash('sha256');
    let bytes = 0;
    for await (const chunk of createReadStream(path)) {
      bytes += chunk.length;
      if (bytes > 512 * 1024 * 1024) throw new Error("照片超过 512 MiB 限制");
      digest.update(chunk);
    }
    return {
      size: s.size,
      mtime: s.mtimeMs,
      hash: digest.digest('hex'),
    };
  }
  async function uniqueOutput(dir, name, format, excluded = []) {
    const stem = basename(name, extname(name)).replace(
      /[<>:"/\\|?*\x00-\x1f]/g,
      "-",
    );
    const extension =
      format === "jpeg" ? "jpg" : format === "tiff" ? "tif" : "png";
    for (let n = 0; ; n++) {
      const path = join(
        dir,
        `${stem}_PARITONE${n ? "-" + n : ""}.${extension}`,
      );
      if (
        !existsSync(path) &&
        !excluded.includes(path) &&
        !existsSync(path + ".cube") &&
        !existsSync(path + ".json")
      )
        return path;
    }
  }
  async function pump() {
    if (pumping || shutting) return;
    pumping = true;
    try {
      for (const t of tasks) {
        while (t.state === "running" && !shutting) {
          const runToken = executions.get(t);
          if (!runToken) break;
          const row = t.items.find((i) => i.state === "waiting");
          if (!row) {
            await executions.serial(t,async()=>{
            if(executions.get(t)!==runToken || t.state!=='running')return;
            t.state = t.items.some((i) => ['failed','conflict'].includes(i.state))
              ? "completed-with-errors"
              : "completed";
            await persist(t);
            await executions.end(t);
            });
            break;
          }
          const i = {...row,state:'running'};
          // Worker state is private until the host commits it under this run's identity.
          const commit = async () => {
            executions.requireRun(t,runToken);
            if(!i.stages)delete row.stages;
            Object.assign(row,i);
            await persist(t,[row]);
          };
          processingItem = runToken;
          let prepared = false;
          const inputs=[];
          const check=()=>{executions.requireRun(t,runToken);if(shutting)throw Error('应用正在关闭');};
          const freeze=async(path,hash,reason=undefined)=>{const file=await freezeInput(root,path,hash,check,reason);inputs.push(file);return file;};
          try {
            await executions.serial(t,commit);
            assertTaskImplementation(t, await processingIdentity());
            const f = await freeze(i.path,i.fingerprint?.hash);
            i.fingerprint ??= {hash:f.hash,size:f.size};
            const developed=await prepareRaw(f.path,t.raw?.settings,null,runToken.id,i.path,false,t.raw?.componentFingerprint);
            if(!developed && RAW_EXTENSIONS.includes(extname(i.path).slice(1).toLowerCase())) throw new Error("RAW_UNSUPPORTED: 此 RAW 暂不支持，请转换为 TIFF");
            const input=developed ? (await freeze(mediaPath(developed.developedMediaId),developed.developedMediaId)).path : f.path;
            if (developed) i.raw=developed.raw;
            let cube = t.cube,
              parameters = t.options;
            if (t.mode === "refit") {
              const engine = t.recipe?.resultEngine;
              await validateRefitEngine(t.mode, t.recipe);
              const r = await run(
                {
                  action: engine ? "filmcraft-fit" : "fit",
                  input,
                  reference: (await freeze(mediaPath(t.reference),t.reference,'批处理参考基线校验失败，请重新创建任务')).path,
                  options: t.options,
                  processorFingerprint: t.processorFingerprint,
                  ...(engine ? { executable: filmCraft, componentFingerprint: engine.componentFingerprint,
                    cacheInput: !!developed, cacheReference: true } : {}),
                },
                runToken.id,
              );
              cube = r.cube;
              parameters = { ...r.parameters, recipe: t.recipe, processorFingerprint: t.processorFingerprint };
            }
            const output = await uniqueOutput(t.output, i.name, t.spec.format, i.preservedOutputs);
            i.output = output;
            i.receipt = join(root, "receipts", randomUUID() + ".json");
            i.stages = [];
            for (const _ of suffixes(t.mode)) i.stages.push(await reserveStage(output));
            await executions.serial(t,commit);
            if (t.mode === "refit") {
              await writeFile(await ownedStage(output,i.stages[1]), cube);
              await writeFile(await ownedStage(output,i.stages[2]), JSON.stringify(parameters,null,2));
            }
            const rendered = await run(
              {
                action: "render",
                input,
                cube,
                processorFingerprint: t.processorFingerprint,
                spec: {
                  ...t.spec,
                  output,
                  stage: i.stages[0],
                },
              },
              runToken.id,
            );
            i.processing = rendered.processing;
            const hashes = await Promise.all(i.stages.map(async s => fileHash(await ownedStage(output,s))));
            await executions.serial(t,async()=>{
            executions.requireRun(t,runToken);
            if (shutting) throw Error('应用正在关闭');
            await runToken.lease?.check();
            await mkdir(dirname(i.receipt), {recursive:true});
            await writeFile(i.receipt, JSON.stringify({inputHash:f.hash, context:t.recipeHash, hashes}), {flag:'wx'});
            prepared = true;
            await recoverItem(t,i,true);
            if(i.state==='publishing')t.state='paused';
            if (i.state === 'waiting') throw Error('未能验证临时输出');
            await commit();
            });
          } catch (e) {
            if (!prepared && i.stages) { await releaseStages(i); delete i.stages; }
            await executions.serial(t,async()=>{
              if(executions.get(t)!==runToken)return;
              if (prepared || storageError) throw e;
              i.state=t.state==='paused'||shutting?'waiting':'failed';
              i.error=e.message;
              if(/^RAW_(VERSION_CHANGED|COMPONENT):/.test(e.message))t.state='paused';
              await commit();
            });
          } finally {
            await Promise.all(inputs.map(file=>file.close()));
            processingItem = undefined;
            await executions.serial(t,async()=>{if(executions.get(t)===runToken && t.state!=='running')await executions.end(t);});
          }
        }
      }
    } finally {
      pumping = false;
      if (
        !shutting &&
        tasks.some(
          (t) =>
            t.state === "running" && executions.get(t),
        )
      )
        queueMicrotask(startPump);
    }
  }
  function startPump() {
    if (pumping || shutting) return;
    activeBatch = pump().catch(async e => {
      storageError = e.message;
      for (const t of tasks) if (t.state === 'running') t.state = 'paused';
      await executions.close();
      notify();
    });
  }
  ipcMain.handle("paritone:image", async (event, p) => {
    if (event.senderFrame !== event.sender.mainFrame || new URL(event.senderFrame.url).protocol !== "app:" || new URL(event.senderFrame.url).host !== "paritone" || new URL(event.senderFrame.url).pathname !== "/index.html")
      throw new Error("不允许的调用来源");
    await mediaReady;
    if (['tasks','task-page','task-summaries','task-revision','tasks-status','cache-clear','cache-usage'].includes(p.action) || p.action.startsWith('batch-')) {
      await ready;
      if (!ledgerLoaded && (p.action === 'cache-clear' || p.action.startsWith('batch-'))) throw Error(storageError);
    }
    const owner = BrowserWindow.fromWebContents(event.sender);
    if (p.action === "guide-analysis") {
      if (!p.bytes || !p.bytes.byteLength || p.bytes.byteLength > 512 * 1024 * 1024) throw new Error("校准文件超过 512 MiB 或为空");
      const temporary=join(root,`guide-import-${randomUUID()}.bin`);
      try {
        await writeFile(temporary,Buffer.from(p.bytes));
        const result=await run({action:"analysis",input:temporary},p.requestId,true);
        if(!["png","tiff"].includes(result.format))throw new Error("请导入 PNG 或 TIFF 无损 PS 导出图");
        return result;
      } finally {await unlink(temporary).catch(()=>{});}
    }
    if (p.action === "import") {
      return importPhoto(p);
    }
    if (p.action === 'raw-develop' || p.action === 'raw-preview') {
      const input = mediaPath(p.mediaId);
      if (cancelled.has(p.requestId)) throw new Error('RAW_CANCELLED: 显影已取消');
      if (p.raw && p.raw.sourceHash !== p.mediaId) throw new Error('RAW_SOURCE_CHANGED: 原始 RAW 文件不匹配');
      const result = await rawService.run({ action: p.action === 'raw-preview' ? 'preview' : 'develop',
        id: p.requestId ?? randomUUID(), input, saved: p.raw, settings: normalizeRawSettings(p.settings), needAnalysis: true });
      if (!result) throw new Error('RAW_UNSUPPORTED: 无法显影此 RAW');
      return p.action === 'raw-preview' ? result : { ...result, mediaId: p.mediaId };
    }
    if (p.action === "filmcraft-fit") {
      const o = p.options;
      const controls = ["styleStrength", "toneStrength", "chromaStrength", "neutralProtection", "warmProtection"];
      if (!o || (o.intent !== "palette" && o.intent !== "natural") ||
          controls.some((name) => !Number.isFinite(o[name]) || o[name] < 0 || o[name] > 1) ||
          typeof o.toneUsesWholeReference !== "boolean")
        throw new Error("FilmCraft: 仿色参数无效");
      return run({ action: "filmcraft-fit", input: mediaPath(p.source), reference: mediaPath(p.reference),
        executable: filmCraft, options: o, cacheInput: true, cacheReference: true }, p.requestId, true);
    }
    if (p.action === "cancel") {
      cancel(p.requestId);
      return true;
    }
    if (p.action === "region") {
      const source = mediaPath(p.mediaId);
      return run(
        {
          action: "render",
          input: source,
          cube: p.cube,
          spec: { format: "png", region: p.region },
        },
        p.requestId,
        true,
      );
    }
    if (p.action === "export") {
      const format = p.format;
      if (!["jpeg", "png", "tiff"].includes(format))
        throw new Error("无效导出格式");
      const choice = await dialog.showSaveDialog(owner, {
        title: "导出原尺寸照片",
        buttonLabel: "导出照片",
        filters: [{ name: format === "tiff" ? "TIFF 照片" : format === "jpeg" ? "JPEG 照片" : "PNG 照片", extensions: [format === "tiff" ? "tif" : format === "jpeg" ? "jpg" : "png"] }],
        defaultPath:
          (p.name || "PARITONE").replace(/[<>:"/\\|?*\x00-\x1f]/g, "-") +
          (p.developOnly === true ? "-显影" : "-仿色成片") +
          (format === "tiff" ? ".tif" : format === "jpeg" ? ".jpg" : ".png"),
      });
      if (choice.canceled) return { cancelled: true };
      if (shutting) throw Error('应用正在关闭');
      const exporting = (async () => {
      const stage = await reserveStage(choice.filePath);
      try { await run(
        {
          action: "render",
          input: mediaPath(p.mediaId),
          cube: p.cube,
          spec: {
            format,
            quality: 95,
            output: choice.filePath,
            stage,
            overwrite: true,
            developOnly: p.developOnly === true,
          },
        },
        p.requestId,
      );
      if (shutting || cancelled.has(p.requestId)) throw Error('导出已取消');
      await rename(await ownedStage(choice.filePath,stage), choice.filePath);
      } finally { await releaseStages({output:choice.filePath, stages:[stage]}); }
      })();
      closingWrites.add(exporting);
      try { await exporting; } finally { closingWrites.delete(exporting); }
      return { saved: true };
    }
    if(p.action==='task-revision')return presenter.revision;
    if(p.action==='task-summaries')return presenter.snapshot(tasks,storageError||ledgerWarning);
    if(p.action==='task-page'){const t=tasks.find(t=>t.id===p.id);if(!t)throw Error('任务不存在');return presenter.page(t,p.page);}
    if (p.action === "tasks") return publicTasks();
    if (p.action === 'tasks-status') return storageError || ledgerWarning;
    if (p.action === "cache-clear") {
      if(unknownMediaReferences)throw Error('存在损坏的任务记录，无法确认引用的照片；缓存已保留');
      if (active || queue.length || rawService.busy || cache.busy)
        throw new Error("请等待当前图片任务完成后清理缓存");
      return cache.clear(async () => {
      if(filmOwnerState)await retireFilm(filmOwnerState);
      const pinned = new Set([
        ...(p.keep ?? []),
        ...tasks.filter((t) => t.state !== "cancelled").map((t) => t.reference),
      ]);
      const { readdir } = await import("node:fs/promises");
      let freed = 0;
      for (const f of await readdir(media)) {
        const id = f.replace(/\.bin$/, "");
        if (!pinned.has(id)) {
          const path = mediaPath(id);
          freed += (await stat(path)).size;
          await unlink(path);
        }
      }
      return { freed };
      });
    }
    if (p.action === "cache-usage") {
      const { readdir } = await import("node:fs/promises");
      let bytes = 0;
      for (const f of await readdir(media))
        bytes += (await stat(join(media, f))).size;
      return { bytes, count: tasks.length, error: storageError || ledgerWarning };
    }
    if (p.action === "batch-create") {
      if (
        !["fixed", "refit"].includes(p.mode) ||
        !["jpeg", "png", "tiff"].includes(p.format)
      )
        throw new Error("任务参数无效");
      if (p.mode === "refit") mediaPath(p.reference);
      if (p.mode === "refit" && p.matchEngine === "filmcraft" && !p.recipe?.resultEngine)
        throw new Error("FilmCraft: 项目缺少引擎身份，请重新生成并保存后再逐张拟合");
      const recipe = taskRecipe(p.mode, p.recipe);
      await validateRefitEngine(p.mode, recipe);
      const picked = await dialog.showOpenDialog(owner, {
        title: "选择批处理照片",
        properties: ["openFile", "multiSelections"],
        filters: [
          {
            name: "照片",
            extensions: ["jpg", "jpeg", "png", "webp", "avif", "tif", "tiff", ...RAW_EXTENSIONS],
          },
        ],
      });
      if (picked.canceled) return null;
      const out = await dialog.showOpenDialog(owner, {
        title: "选择输出目录",
        properties: ["openDirectory", "createDirectory"],
      });
      if (out.canceled) return null;
      await checkOutputDirectory(out.filePaths[0]);
      const items = [];
      for (const path of picked.filePaths) {
        try {
          items.push({
            id: randomUUID(),
            name: basename(path),
            path,
            fingerprint: await fingerprint(path),
            state: "waiting",
          });
        } catch (e) {
          items.push({
            id: randomUUID(),
            name: basename(path),
            path,
            state: "failed",
            error: e.message,
          });
        }
      }
      const identity = await processingIdentity();
      const task = {
        id: randomUUID(),
        name: p.name,
        taskVersion: 2,
        raw: {settings:normalizeRawSettings(p.rawSettings ?? RAW_DEFAULTS),componentFingerprint:(await rawIdentity()).fingerprint,colorPolicy:1},
        engineVersion: recipe.engineVersion,
        recipe,
        processorFingerprint: identity.fingerprint,
        mode: p.mode,
        cube: p.cube,
        reference: p.mode === 'refit' ? p.reference : undefined,
        options: p.options,
        spec: { format: p.format, quality: 95 },
        output: out.filePaths[0],
        createdAt: Date.now(),
        state: "paused",
        items,
      };
      task.recipeHash=taskRecipeHash(task);
      tasks.push(task);
      try { await persist(task); } catch(e){tasks.splice(tasks.indexOf(task),1);throw e;}
      return [{id:task.id}];
    }
    const t = tasks.find((t) => t.id === p.id);
    if (!t) throw new Error("任务不存在");
    if (p.action === 'batch-verify-outputs') {
      if (!isOutputHistory(t) || shutting) return null;
      return verification.verify(t);
    }
    if (p.action === 'batch-remake-output') {
      return executions.serial(t, async () => {
        if (shutting || !isOutputHistory(t) || executions.get(t) || t.items.some(i => ['waiting','running','publishing'].includes(i.state)))
          throw Error('请先完成当前任务，再重做历史输出');
        const i = t.items.find(i => i.id === p.itemId && i.state === 'success');
        if (!i || !['missing','changed','incomplete'].includes(p.expected) ||
          verification.latest(t)?.items.find(row => row.id === i.id)?.status !== p.expected)
          throw Error('请重新核验并选择需要重做的输出');
        assertTaskImplementation(t, await processingIdentity());
        await validateRefitEngine(t.mode,t.recipe);
        await checkOutputDirectory(t.output);
        const lease = t.raw ? await rawIdentityLease(t.raw.componentFingerprint,app.isPackaged) : null;
        try {
          if (await verifyBatchOutput(t,i) !== p.expected) throw Error('输出状态已变化，请重新核验');
          if (shutting) throw Error('应用正在关闭');
          if (p.expected !== 'missing') (i.preservedOutputs ??= []).push(i.output);
          (i.preservedAttempts ??= []).push({output:i.output,receipt:i.receipt,stages:i.stages});
          delete i.output; delete i.receipt; delete i.stages;
          i.state = 'waiting'; i.error = '';
          t.state = 'running';
          executions.begin(t,lease);
          await persist(t,[i]);
          startPump();
          return true;
        } catch (error) {
          if (executions.get(t)) await executions.end(t); else await lease?.close();
          throw error;
        }
      });
    }
    if (p.action === "batch-resume") {
      return executions.serial(t,async()=>{
      if (shutting || t.state === 'running' || executions.get(t)) return false;
      await checkOutputDirectory(t.output);
      assertTaskImplementation(t, await processingIdentity());
      await validateRefitEngine(t.mode, t.recipe);
      const lease=t.raw ? await rawIdentityLease(t.raw.componentFingerprint,app.isPackaged) : null;
      executions.begin(t,lease);
      try {
      for (const item of t.items) {
        if (!needsRecovery(item))continue;
        if(item.stages?.length)await lease?.check();
        const recovery=await recoverItem(t,item,true);
        if(item.state==='publishing' || recovery==='offline'){t.state='paused';await persist(t,[item]);throw Error(item.error||'输出尚未发布');}
      }
      for (const i of t.items) if (i.state === "failed") i.state = "waiting";
      t.state = "running";
      await persist(t,t.items);
      startPump();
      return true;
      } catch(e){await executions.end(t);throw e;}
      });
    }
    if (p.action === "batch-pause") {
      return executions.serial(t,async()=>{
      t.state = "paused";
      try {await persist(t);} finally {if(processingItem!==executions.get(t))await executions.end(t);}
      return true;
      });
    }
    if (p.action === "batch-cancel") {
      return executions.serial(t,async()=>{
      t.state = "cancelled";
      for (const i of t.items) if (i.state === "waiting" || i.state === 'running') i.state = "cancelled";
      const token=executions.get(t);
      if(token)cancel(token.id);
      try {await persist(t,t.items);}finally{await executions.end(t);}
      return true;
      });
    }
    if (p.action === 'batch-retry-copy') {
      const i = t.items.find(i => i.id === p.itemId);
      if (i?.state !== 'conflict' || t.state === 'running') throw Error('仅可另存重做冲突项');
      (i.preservedOutputs ??= []).push(i.output);
      // A conflict may involve an externally edited staging file. Do not
      // remove disputed bytes when the user authorizes a separate copy.
      if (i.stages?.length) (i.preservedAttempts ??= []).push({output:i.output, receipt:i.receipt, stages:i.stages});
      delete i.output; delete i.receipt; delete i.stages;
      i.state = 'waiting'; i.error = ''; t.state = 'paused';
      await persist(t,[i]); return true;
    }
    if (p.action === "batch-relocate") {
      const i = t.items.find((i) => i.id === p.itemId);
      if (i?.state !== 'failed' || t.state === "running") throw new Error("仅可重新定位已暂停的失败项");
      const picked = await dialog.showOpenDialog(owner, {
        properties: ["openFile"],
      });
      if (!picked.canceled) {
        const f = await fingerprint(picked.filePaths[0]);
        if (i.fingerprint && f.hash !== i.fingerprint.hash)
          throw new Error("请选择与任务原始内容一致的照片");
        i.path = picked.filePaths[0];
        i.fingerprint = f;
        i.state = "waiting";
        i.error = "";
        // A relocated source is queued work, so the task is no longer finished or cancelled.
        if (t.state === "completed-with-errors" || t.state === "cancelled") t.state = "paused";
        await persist(t,[i]);
      }
      return true;
    }
    if (p.action === "batch-report") {
      const c = await dialog.showSaveDialog(owner, {
        title: "导出批处理任务报告",
        buttonLabel: "导出报告",
        filters: [{ name: "JSON 任务报告", extensions: ["json"] }],
        defaultPath: "PARITONE-task.json",
      });
      if (c.canceled) return true;
      if (shutting) throw Error('应用正在关闭');
      const bytes = Buffer.from(JSON.stringify({
        ...publicTask(t), outputVerification: verification.latest(t) ?? {state:'unchecked'},
      }, null, 2));
      const exporting = (async () => {
        const stage = await reserveStage(c.filePath);
        try {
          const temporary = await ownedStage(c.filePath, stage);
          if (!temporary) throw Error('无法验证报告临时文件');
          await writeFile(temporary, bytes, {flag: 'r+'});
          const handle = await open(temporary, 'r+');
          try {
            const identity = await handle.stat({bigint: true});
            if (String(identity.dev) !== stage.dev || String(identity.ino) !== stage.ino ||
                !(await handle.readFile()).equals(bytes)) throw Error('报告临时文件校验失败');
            await handle.sync();
          } finally {
            await handle.close();
          }
          if (await ownedStage(c.filePath, stage) !== temporary) throw Error('报告临时文件已改变');
          await rename(temporary, c.filePath);
        } finally {
          await releaseStages({output: c.filePath, stages: [stage]});
        }
      })();
      closingWrites.add(exporting);
      try { await exporting; } finally { closingWrites.delete(exporting); }
      return true;
    }
    throw new Error("未知图片服务操作");
  });
  app.on("before-quit", (event) => {
    if (shutting && !shutdownDone) { event.preventDefault(); return; }
    if (shutdownDone) return;
    // Windows may veto closing to keep an unsaved project open. Do not stop
    // their workers before that decision; window-all-closed requests quit again.
    if (BrowserWindow.getAllWindows().some(w=>!w.isDestroyed())) return;
    event.preventDefault();
    shutting = true;
    const job = active;
    job?.stop("应用正在关闭");
    for (const q of queue.splice(0)) q.reject(Error('应用正在关闭'));
    const rawClosed = rawService.close().catch(e => console.error('RAW shutdown failed:', e));
    const filmClosed=filmOwnerState?retireFilm(filmOwnerState):undefined;
    void Promise.allSettled([ready,rawClosed,filmClosed,job?.done, activeBatch, ...closingWrites]).then(async () => {
      await executions.drain();
      await executions.close();
      for(const t of tasks)if(ledgerLoaded && t.state==='running'){t.state='paused';await persist(t);}
      await store.drain();
    }).catch(e=>console.error('任务保存失败',e)).finally(()=>{shutdownDone=true;app.quit();});
  });
  app.on("will-quit", () => {
    shutting = true;
    active?.child.kill();
    filmWorker?.kill();
    for (const q of queue.splice(0)) q.reject(new Error("应用正在关闭"));
  });
  return { ready };
}
