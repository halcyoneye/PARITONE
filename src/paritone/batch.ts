import { controlIcon } from "./control-icons";
import {batchActions,type TaskSummary,type DesktopTaskItem,type OutputVerification,type OutputVerificationStatus} from '../core/desktop';
const outputHistory=(t:TaskSummary)=>t.state==='completed'||t.state==='completed-with-errors';
function progress(t:TaskSummary){const processed=t.success+t.failed+t.conflict;return {processed,remaining:t.total-processed,description:`已处理 ${processed}/${t.total} · ${outputHistory(t)?'历史成功':'成功'} ${t.success} · 失败 ${t.failed}`+(t.conflict?` · 冲突 ${t.conflict}`: '')};}
import { $, escapeHtml as e, notify, confirmAction } from "./dom";
import { loadBatchRecipe } from "./projects";

export function mountBatch(host: HTMLElement, projectId?: string, onBack?: () => void) {
  const abort = new AbortController();
  let alive = true,
    project: Awaited<ReturnType<typeof loadBatchRecipe>> = null,
    reference: string | undefined;
  const api = window.paritoneDesktopHost?.image;
  host.innerHTML = `<section class="page batch-page"><div class="page-heading"><div><span class="eyebrow">COLOR / IN SERIES</span><h1 class="task-title">批处理</h1><div class="editorial-title" aria-hidden="true">A shared <em>feeling.</em></div><p>批处理 · 关闭应用后暂停，再次打开可继续</p></div></div><p id="batch-project"></p><div class="batch-form"><label>处理方式<select id="batch-mode" aria-describedby="batch-mode-help"><option value="fixed">固定项目 LUT</option><option value="refit">逐张拟合同一参考</option></select></label><label>成片格式<select id="batch-format"><option value="jpeg">JPEG 8 位</option><option value="png">PNG 8 位</option><option value="tiff">TIFF 16 位</option></select></label><button data-glass-variant="tide-glass" class="pill primary" id="batch-create" disabled>选择照片与输出目录 ${controlIcon("right", true)}</button></div><p id="batch-mode-help" class="batch-mode-help"></p><p id="batch-status" role="status" aria-live="polite" aria-atomic="true"></p><div id="task-list"></div></section>`;
  const labels: Record<string, string> = {
    paused: "已暂停",
    running: "处理中",
    completed: "完成",
    "completed-with-errors": "完成，有待处理项",
    cancelled: "已取消",
    waiting: "等待",
    success: "成功",
    conflict: "输出冲突",
    publishing: "待恢复输出",
    failed: "失败",
  };
  const back = document.createElement("button");
  back.className = "text-button batch-back";
  back.id = "batch-back";
  back.innerHTML = controlIcon("left", true) + " 返回项目库";
  $(".page-heading", host).before(back);
  const shell = $(".batch-page", host);
  shell.classList.add("batch-empty");
  const historyNote = !projectId ? $<HTMLElement>("#batch-project", host) : null;
  if (!projectId) {
    // The toolbar entry opens batch history without a project. The create form
    // can never enable there, so show a history note and keep dead controls out
    // of the tab order; creation starts from a project card instead.
    shell.classList.add("batch-history");
    historyNote!.hidden = true;
    historyNote!.textContent = "批处理记录 · 从已生成 LUT 的项目卡片选择「批处理」可新建任务";
    $<HTMLElement>(".batch-form", host).hidden = true;
  }
  back.addEventListener("click", () => onBack?.(), { signal: abort.signal });
  function focusTaskAction(id?: string, action?: string, item?: string) {
    const actions = [...host.querySelectorAll<HTMLElement>(".batch-task [data-action]:not(:disabled)")];
    const replacement = actions.find(node => node.dataset.id === id && node.dataset.action === action && node.dataset.item === item)
      ?? actions.find(node => node.dataset.id === id);
    replacement?.focus({ preventScroll: true });
  }
  function describeBatchError(raw: string) {
    const text = raw.toLowerCase();
    if (/enospc|no space left|disk full|磁盘空间/.test(text))
      return "磁盘空间不足。清理输出磁盘后再试。";
    if (/eacces|eperm|permission denied|access is denied|拒绝访问/.test(text))
      return "没有访问文件的权限。请检查源照片与输出文件夹的系统权限后重试。";
    if (/unable to open for write|write error|unable to write|vipsjpeg|vipsforeign|\.partial/.test(text))
      return "无法写入输出文件夹。请检查该磁盘是否可用、文件夹是否有写入权限，或改选其他位置。";
    if (/源照片已更改|请选择与任务原始内容一致/.test(raw))
      return "源照片已更改。请重新定位原文件后再试。";
    if (/enoent|no such file|cannot find|找不到/.test(text))
      return "找不到源照片。请用“重新定位原文件”重新选择。";
    if (/unsupported|not supported|不支持/.test(text))
      return "这张照片的格式暂不支持。请转换格式后重试。";
    return "这张照片没有处理成功。可以展开“技术详情”查看原因，或重新定位原文件后重试。";
  }
  function cleanBatchError(error: unknown) {
    // Electron IPC prefixes rejections with "Error invoking remote method '...'".
    // The dialog copy already explains the problem; do not surface that plumbing.
    return String(error)
      .replace(/^Error:\s*/, "")
      .replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/, "");
  }
  const taskStates = new Map<string, TaskSummary["state"]>();
  const pageSize = 50;
  const itemPages = new Map<string, number>();
  let latestTasks: TaskSummary[] = [];
  const technical=new Set<string>();
  const pendingPages=new WeakMap<HTMLElement,symbol>();
  const restoredDetails=new WeakSet<HTMLDetailsElement>();
  const checks=new Map<string, {pending:boolean; result?:OutputVerification; items?:Map<string,OutputVerificationStatus>; failed?:boolean}>();
  const outputLabels:Record<OutputVerificationStatus,string>={verified:'输出已核验',missing:'输出缺失',changed:'输出已变化',incomplete:'输出组不完整',offline:'输出目录不可用',unverifiable:'输出无法核验'};
  async function verifyOutputs(t:TaskSummary) {
    if(!api||!outputHistory(t)||!t.success||checks.get(t.id)?.pending)return;
    const check={pending:true} as NonNullable<ReturnType<typeof checks.get>>;
    checks.set(t.id,check);
    paint(latestTasks,t.id);
    try {
      const value=await api({action:'batch-verify-outputs',id:t.id});
      if(!alive||checks.get(t.id)!==check)return;
      if(value){check.result=value;check.items=new Map(value.items.map(({id,status})=>[id,status]));}
      else check.failed=true;
    } catch(error) {
      if(!alive||checks.get(t.id)!==check)return;
      check.failed=true; notify(cleanBatchError(error));
    } finally {
      check.pending=false;
      if(alive&&checks.get(t.id)===check)paint(latestTasks,t.id);
    }
  }
  function outputSummary(t:TaskSummary) {
    if(!outputHistory(t)||!t.success)return '';
    const check=checks.get(t.id), result=check?.result;
    const verified=result?.items.filter(i=>i.status==='verified').length;
    const message=check?.pending?'正在核验输出…':result?`输出已核验 ${verified}/${result.items.length} · ${new Date(result.checkedAt).toLocaleString('zh-CN')}`:check?.failed?'未能完成核验':'输出待核验';
    return `<span class="batch-output-status" role="status">${e(message)}</span><button class="text" data-action="batch-verify-outputs" data-id="${e(t.id)}" aria-disabled="${!!check?.pending}">${result||check?.failed?'重新核验':'核验输出'}</button>`;
  }
  async function loadPage(t:TaskSummary,content:HTMLElement,focus?:string){
    if(!api)return;const key=Symbol();pendingPages.set(content,key);const page=itemPages.get(t.id)??0;
    const initiatingFocus=document.activeElement;
    try{const slice=await api({action:'task-page',id:t.id,page});if(!alive||!content.isConnected||!content.closest('details[open]')||pendingPages.get(content)!==key)return;
    const oldFocus=content.contains(document.activeElement)?document.activeElement as HTMLElement:null;
    itemPages.set(t.id,slice.page);
    content.innerHTML=itemPage({...t,total:slice.total},slice.items,slice.page);for(const b of content.querySelectorAll<HTMLElement>('[data-action]'))b.setAttribute('aria-describedby','batch-state-'+t.id);
    if(focus && oldFocus===initiatingFocus && oldFocus)(content.querySelector<HTMLElement>('[data-action="'+focus+'"]:not(:disabled)')??content.querySelector<HTMLElement>('.batch-item-pages button:not(:disabled)'))?.focus({preventScroll:true});
    else if(oldFocus?.dataset.action)focusTaskAction(t.id,oldFocus.dataset.action,oldFocus.dataset.item);
    }catch(err){if(alive && pendingPages.get(content)===key)notify(cleanBatchError(err));}
  }
  function itemPage(t: TaskSummary,items:DesktopTaskItem[], page:number) {
    const pages = Math.max(1, Math.ceil(t.total / pageSize));
    const start = page * pageSize;
    const controls = pages > 1 ? `<div class="batch-item-pages" role="group" aria-label="文件明细分页"><button type="button" class="pill compact secondary" data-action="batch-page-prev" data-id="${e(t.id)}" ${page === 0 ? 'disabled' : ''}>上一页</button><span role="status">第 ${page + 1} / ${pages} 页 · ${start + 1}–${Math.min(start + pageSize, t.total)} 张</span><button type="button" class="pill compact secondary" data-action="batch-page-next" data-id="${e(t.id)}" ${page + 1 === pages ? 'disabled' : ''}>下一页</button></div>` : '';
    return `${controls}<ol start="${start + 1}">${items.map(i => {
      const message = i.state === 'conflict' ? '输出已变化或无法核验。原文件已保留。' : i.error ? describeBatchError(i.error) : "";
      const canRelocate = i.state === "failed" && t.state !== "running";
      const output = outputHistory(t) && i.state==='success' ? checks.get(t.id)?.items?.get(i.id) : undefined;
      const remake = output && ['missing','changed','incomplete'].includes(output)
        ? `<button class="text" data-action="batch-remake-output" data-id="${e(t.id)}" data-item="${e(i.id)}" data-expected="${output}">${output==='missing'?'重做缺失项':'另存重做'}</button>`:'';
      const detailId = `batch-tech-${i.id}`;
      return `<li class="batch-item"><div class="batch-item-head"><span class="batch-item-name">${e(i.name)}</span><span class="batch-item-state">${output ? outputLabels[output] : labels[i.state] ?? e(i.state)}</span><span class="batch-item-actions">${remake}${message && message !== i.error ? `<button class="text" data-action="batch-tech-detail" data-id="${t.id}" data-item="${i.id}" aria-expanded="${technical.has(detailId)}" aria-controls="${detailId}">${technical.has(detailId)?"收起技术详情":"技术详情"}</button>` : ""}${i.state === "conflict" && t.state !== "running" ? `<button class="text" data-action="batch-retry-copy" data-id="${e(t.id)}" data-item="${e(i.id)}">另存重做</button>` : ""}${canRelocate ? `<button class="text" data-action="batch-relocate" data-id="${t.id}" data-item="${i.id}">重新定位原文件</button>` : ""}</span></div>${i.error ? `<p class="batch-item-error" role="alert">${e(message)}</p>${message !== i.error ? `<pre class="batch-item-technical" id="${detailId}" ${technical.has(detailId)?"":"hidden"}>${e(i.error)}</pre>` : ""}` : ""}</li>`;
    }).join('')}</ol>`;
  }
  let taskAnnouncement = "";
  let storageErrorVisible = false, ledgerMessage = '';
  function paint(tasks: TaskSummary[],changed?:string) {
    if (!alive) return;
    latestTasks = tasks;
    shell.classList.toggle("batch-empty", tasks.length === 0);
    if (historyNote) historyNote.hidden = tasks.length === 0;
    const focused = host.contains(document.activeElement) ? document.activeElement as HTMLElement : null;
    const focusedId = focused?.dataset.id;
    const focusedAction = focused?.dataset.action;
    const focusedItem = focused?.dataset.item;
    const focusedDetails = focused?.closest<HTMLDetailsElement>("[data-task-details]")?.dataset.taskDetails;
    const expanded = new Set([...host.querySelectorAll<HTMLDetailsElement>("[data-task-details][open]")].map(node => node.dataset.taskDetails));
    const list=$("#task-list",host);const contentHtml=tasks.length
      ? tasks.filter(t=>!changed||t.id===changed)
          .map(
            (t) => {
              const count = progress(t);
              return `<article class="batch-task" data-task="${e(t.id)}"><header><strong>${e(t.name ?? "批处理")}</strong><span id="batch-state-${e(t.id)}">${labels[t.state] ?? e(t.state)} · ${count.description}${t.state === "cancelled" ? ` · 未处理 ${count.remaining}` : ""}</span><span>${t.mode === "fixed" ? "固定 LUT" : "逐张拟合"} · ${e(t.spec.format.toUpperCase())}</span></header><p>${e(t.output)}</p><span data-progress-id="${t.id}" role="status"></span><progress max="${t.total || 1}" value="${count.processed}" aria-label="已处理照片数（含成功与失败）" aria-valuetext="${count.description}"></progress><div>${t.state === "paused" || t.state === "completed-with-errors" ? `<button data-glass-variant="tide-glass" class="pill secondary" data-action="batch-resume" data-id="${t.id}">继续 / 重试</button>` : ""}${t.state === "running" ? `<button class="pill secondary" data-action="batch-pause" data-id="${t.id}">完成当前照片后暂停</button>` : ""}${["paused", "running"].includes(t.state) ? `<button class="text danger" data-action="batch-cancel" data-id="${t.id}">取消任务</button>` : ""}<button class="text" data-action="batch-report" data-id="${t.id}">导出任务报告</button></div>${outputSummary(t)}<details data-task-details="${e(t.id)}" ${expanded.has(t.id) ? "open" : ""}><summary>文件明细 · ${t.total} 张${t.failed>0 ? " · 有失败项" : ""}</summary><div class="batch-item-content" data-batch-items></div></details></article>`;
            },
          )
          .join("")
      : projectId
        ? '<p>选择照片、处理方式与输出目录即可创建任务。</p>'
        : `<p>暂无批处理任务。</p><button data-glass-variant="core" class="pill secondary" id="batch-empty-create">选择项目创建任务 ${controlIcon("right", true)}</button>`;
    const prior=changed?list.querySelector<HTMLElement>('[data-task="'+changed+'"]'):null;
    if(prior){prior.insertAdjacentHTML('afterend',contentHtml);prior.remove();}else if(changed && list.querySelector('[data-task]'))list.insertAdjacentHTML('beforeend',contentHtml);else list.innerHTML=contentHtml;
    for(const details of list.querySelectorAll<HTMLDetailsElement>('[data-task-details][open]'))
      if(!changed||changed===details.dataset.taskDetails)restoredDetails.add(details);
    host.querySelector("#batch-empty-create")?.addEventListener("click", () => onBack?.(), {signal: abort.signal});
    // Keep each action associated with its complete task state after repaint.
    // Restored focus then reports processed/success/failure counts together.
    for (const task of host.querySelectorAll<HTMLElement>(".batch-task")) {
      const state = task.querySelector<HTMLElement>('[id^="batch-state-"]');
      if (state) for (const action of task.querySelectorAll<HTMLElement>("[data-action], summary"))
        action.setAttribute("aria-describedby", state.id);
    }
    if (focusedId && focusedAction) {
      focusTaskAction(focusedId, focusedAction, focusedItem);
    } else if (focusedDetails) {
      [...host.querySelectorAll<HTMLDetailsElement>("[data-task-details]")]
        .find(node => node.dataset.taskDetails === focusedDetails)?.querySelector("summary")?.focus({ preventScroll: true });
    }
    const restoredFocus=document.activeElement;
    for(const t of tasks.filter(t=>expanded.has(t.id)&&(!changed||t.id===changed))){
      const content=list.querySelector<HTMLElement>('[data-task="'+t.id+'"] [data-batch-items]');
      if(!content)continue;
      const loading=loadPage(t,content), request=pendingPages.get(content);
      void loading.then(()=>{
        if(alive && content.isConnected && content.closest('details[open]') && pendingPages.get(content)===request &&
          document.activeElement===restoredFocus && focusedId===t.id && focusedAction)
          focusTaskAction(t.id,focusedAction,focusedItem);
      });
    }
    const announcements: string[] = [];
    const status = $("#batch-status", host);
    for (const task of tasks) {
      const previous = taskStates.get(task.id);
      if (previous && previous !== task.state && task.state === "running"
        && taskAnnouncement && status.textContent === taskAnnouncement) {
        status.textContent = "";
        taskAnnouncement = "";
      }
      if (previous && previous !== task.state
        && ["completed", "completed-with-errors", "cancelled"].includes(task.state)
        && task.id !== (focusedId ?? focusedDetails)) {
        announcements.push(`${task.name ?? "批处理"}：${labels[task.state]} · ${progress(task).description}`);
      }
      taskStates.set(task.id, task.state);
    }
    // Never announce historical completions when the page first opens.
    if (announcements.length) {
      taskAnnouncement = announcements.join("；");
      status.textContent = taskAnnouncement;
    }
    if (ledgerMessage) {
      const message = ledgerMessage;
      if (status.textContent !== message) status.textContent = message;
      storageErrorVisible = true;
    } else if (storageErrorVisible) {
      storageErrorVisible = false;
      if (!announcements.length) status.textContent = "任务记录已恢复保存。";
    }
  }
  let revision=-1;
  let inFlight: Promise<void> | undefined, requireSnapshot = false;
  function refresh(snapshot = true): Promise<void> {
    if (!api || !alive) return Promise.resolve();
    requireSnapshot ||= snapshot;
    if (inFlight) return inFlight;
    inFlight = (async () => {
      try {
        do {
          const full = requireSnapshot;
          requireSnapshot = false;
          if (!full && await api({action:'task-revision'}) <= revision) continue;
          if (!alive) break;
          const result = await api({action:'task-summaries'});
          if (alive && result.revision > revision) {
            if(revision>=0)checks.clear();
            revision = result.revision;
            ledgerMessage = result.error;
            paint(result.tasks);
          }
        } while (alive && requireSnapshot);
      } finally { inFlight = undefined; }
    })();
    return inFlight;
  }
  let windowVisible = window.paritoneDesktopHost?.isWindowVisible?.() ?? true;
  const check = () => { if (windowVisible && !document.hidden) void refresh(false).catch(() => {}); };
  let timer: number | undefined;
  const visibility = () => {
    window.clearInterval(timer);
    if (windowVisible && !document.hidden && api) {
      timer = window.setInterval(check, 5000);
      check();
    }
  };
  if (windowVisible && api && !document.hidden) timer = window.setInterval(check, 5000);
  const offVisibility = window.paritoneDesktopHost?.onWindowVisibility?.(visible => {
    windowVisible = visible;
    visibility();
  });
  document.addEventListener('visibilitychange', visibility, {signal:abort.signal});
  window.addEventListener('focus', check, {signal:abort.signal});
  function updateModeHelp() {
    const refit = $<HTMLSelectElement>("#batch-mode", host).value === "refit";
    const eligible = !project?.resultStale && !!project?.lut && (!refit || !!project.reference);
    $<HTMLButtonElement>("#batch-create", host).disabled = !eligible;
    $("#batch-mode-help", host).hidden = !projectId;
    $("#batch-mode-help", host).textContent = project?.resultStale ? '结果待更新，请回到工作区重新生成并保存。' : refit
      ? "逐张拟合：基于每张输入重新拟合同一参考。任务创建时固定参考照片、参数和引擎版本。RAW 使用项目显影偏移，每张分别解析白平衡。" + (!project?.reference ? " 请先在工作区导入参考照片并保存完整项目。" : "")
      : "固定项目 LUT：所有照片复用同一个项目色彩映射；任务创建时固定 LUT、参数和引擎版本。RAW 先按项目显影偏移处理，每张分别解析白平衡。";
  }
  $("#batch-mode", host).addEventListener("change", updateModeHelp, {signal: abort.signal});
  updateModeHelp();
  const off = window.paritoneDesktopHost?.onTasks?.(update=>{if(update.revision<=revision)return;if(update.revision!==revision+1||!update.task){checks.clear();void refresh().catch(err=>notify(cleanBatchError(err)));return;}revision=update.revision;ledgerMessage=update.error;const t=update.task,rows=[...latestTasks],index=rows.findIndex(x=>x.id===t.id);checks.delete(t.id);if(index<0)rows.push(t);else rows[index]=t;paint(rows,t.id);});
  $("#task-list", host).addEventListener("toggle", (event) => {
    const details = event.target;
    if (!(details instanceof HTMLDetailsElement) || !details.dataset.taskDetails) return;
    const restored=restoredDetails.delete(details);
    const content = details.querySelector<HTMLElement>("[data-batch-items]");
    if(!details.open){if(content){pendingPages.delete(content);content.replaceChildren();}return;}
    const task = latestTasks.find(t => t.id === details.dataset.taskDetails);
    if (task && content) {
      if(!restored)void verifyOutputs(task);
      if (content.isConnected && !content.firstElementChild && !pendingPages.has(content)) void loadPage(task,content);
    }
  }, { capture: true, signal: abort.signal });
  const offProgress = window.paritoneDesktopHost?.onProgress?.((p) => {
    const label = host.querySelector(`[data-progress-id="${p.requestId}"]`);
    if (alive && label) label.textContent = `当前照片 ${p.percent}%`;
  });
  $("#task-list", host).addEventListener(
    "click",
    async (ev) => {
      const b = (ev.target as Element).closest<HTMLElement>("[data-action]");
      if (!b || !api) return;
      try {
        if (b.dataset.action === 'batch-verify-outputs') {
          const task=latestTasks.find(t=>t.id===b.dataset.id);
          if(task)await verifyOutputs(task);
          return;
        }
        if (b.dataset.action === 'batch-remake-output') {
          const {id,item:itemId,expected}=b.dataset;
          if(!id||!itemId||(expected!=='missing'&&expected!=='changed'&&expected!=='incomplete'))return;
          const answer=await confirmAction(expected==='missing'?'重做缺失项？':'另存重做？',
            '仅处理此项，保留现有文件。', [{key:'back',label:'返回'},{key:'remake',label:'重做'}]);
          if(!alive)return;
          if(answer!=='remake'){
            if(document.activeElement===document.body)focusTaskAction(id,'batch-remake-output',itemId);
            return;
          }
          try {await api({action:'batch-remake-output',id,itemId,expected});await refresh();}
          catch(error){const task=latestTasks.find(t=>t.id===id);if(task)void verifyOutputs(task);throw error;}
          return;
        }
        if (b.dataset.action === "batch-page-prev" || b.dataset.action === "batch-page-next") {
          const task = latestTasks.find(t => t.id === b.dataset.id);
          const content = b.closest<HTMLElement>("[data-batch-items]");
          if (!task || !content) return;
          const delta = b.dataset.action === "batch-page-next" ? 1 : -1;
          b.focus({preventScroll:true});
          itemPages.set(task.id, Math.max(0, Math.min(Math.ceil(task.total/pageSize)-1,(itemPages.get(task.id) ?? 0) + delta)));
          await loadPage(task,content,b.dataset.action);
          return;
        }
        if (b.dataset.action === "batch-tech-detail") {
          const detail = b.closest(".batch-item")?.querySelector<HTMLElement>(".batch-item-technical");
          if (detail) {
            detail.hidden = !detail.hidden;
            if(detail.hidden)technical.delete(detail.id);else technical.add(detail.id);
            b.setAttribute("aria-expanded", String(!detail.hidden));
            b.textContent = detail.hidden ? "技术详情" : "收起技术详情";
          }
          return;
        }
        if (b.dataset.action === "batch-cancel" || b.dataset.action === "batch-relocate") {
          const cancelling = b.dataset.action === "batch-cancel";
          const answer = await confirmAction(
            cancelling ? "取消批处理任务？" : "重新定位原文件？",
            cancelling
              ? "未完成的照片将停止处理，已输出的文件会保留。"
              : "请选择与任务原始内容一致的照片，然后继续处理。",
            [
              { key: "back", label: "返回" },
              { key: cancelling ? "delete" : "continue", label: cancelling ? "取消任务" : "选择文件" },
            ],
          );
          if (!alive) return;
          // Task updates may replace the triggering button while the dialog is open.
          focusTaskAction(b.dataset.id, b.dataset.action, b.dataset.item);
          if (answer !== (cancelling ? "delete" : "continue")) return;
        }
        const action=batchActions.find(x=>x===b.dataset.action);if(!action||!b.dataset.id)return;
        await api({
          action,
          id: b.dataset.id,
          itemId: b.dataset.item,
        });
        await refresh();
      } catch (err) {
        notify(cleanBatchError(err));
      }
    },
    { signal: abort.signal },
  );
  $("#batch-create", host).addEventListener(
    "click",
    async () => {
      if (!api || !project) return;
      const b = $<HTMLButtonElement>("#batch-create", host);
      b.disabled = true;
      try {
        const mode = $<HTMLSelectElement>("#batch-mode", host).value === "refit" ? "refit" : "fixed";
        if (project.resultStale || !project.lut) throw Error('请先重新生成并保存项目');
        if (mode === 'refit' && !reference) {
          const photo = await project.reference?.();
          if (!photo) throw Error('请先在工作区导入参考并保存完整项目');
          const r = await api({action:'import',name:photo.name,raw:photo.raw,
            bytes:new Uint8Array(await photo.blob.arrayBuffer()),
            baselineBytes:photo.raw ? new Uint8Array(await photo.raw.baseline.arrayBuffer()) : undefined});
          if (!alive) return;
          reference = r.developedMediaId ?? r.mediaId;
        }
        await api({
          action: "batch-create",
          name: project.name,
          mode,
          format: $<HTMLSelectElement>("#batch-format", host).value,
          cube: project.lut,
          rawSettings: project.rawSettings,
          reference: mode === 'refit' ? reference : undefined,
          options: project.parameters,
          matchEngine: project.matchEngine,
          recipe: {
            engineVersion: project.engineVersion,
            cubeVersion: project.cubeVersion,
            colorSpace: project.colorSpace,
            resultEngine: project.resultEngine,
          },
        });
        await refresh();
      } catch (err) {
        notify(String(err));
      } finally {
        if (alive) updateModeHelp();
      }
    },
    { signal: abort.signal },
  );
  void (async () => {
    try {
      if (!api) {
        $("#batch-status", host).textContent = "批处理需要 PARITONE 桌面版。";
        return;
      }
      if (projectId) {
        project = await loadBatchRecipe(projectId);
        if (!alive) return;
        $("#batch-project", host).textContent = project
          ? `当前项目：${project.name} · 创建时冻结配方与引擎版本`
          : "项目不存在";
        if (alive) {
          updateModeHelp();
          if (!project?.lut) $("#batch-status", host).textContent = "此项目尚无可用 LUT。请返回工作区生成并保存后再创建任务。";
        }
      }
      await refresh();
    } catch (err) {
      if (alive) $("#batch-status", host).textContent = String(err);
    }
  })();
  return () => {
    alive = false;
    window.clearInterval(timer);
    offVisibility?.();
    abort.abort();
    off?.();
    offProgress?.();
  };
}
