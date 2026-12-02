import { controlIcon } from "./control-icons";
import { brandArt } from "./brand-art";
import "./style.css";
import "./studio-tools.css";

import "./brand-foundation.css";
import "./experience-overrides.css";
import "./viewport-layout.css";
import "./brand-controls.css";
import "./workspace-visual.css";
import "./redesign-layout.css";
import { installPulseRoll } from "./pulse-roll";
import { glassButtonStats } from "./glass-buttons";
import { mountDistillSource, type DistillCard } from "./distill-source";
import { bindHomeScanControls, homeScanControlsMarkup } from "./home-scan-controls";
import { createHomeContent } from "./home-content";
import "./distill-theme.css";
import "./glass-buttons.css";
import "./card-material.css";
import "./brand-identity.css";
import "./home-color-scan.css";
import "../core/desktop";
import { ParitoneNavigation, type AppMode } from "../core/navigation";
import type { MatchSession } from "./session";
import { UserPreferences } from "./preferences";
import { bindInterfaceZoom } from "./interface-zoom";
import { $, escapeHtml as e, confirmAction, notify } from "./dom";

import type { CollectionViewState } from "./collections";
import { allSummaries, loadProject } from "./projects";
import { initializeLibrary } from "./library-startup";
import { Soundscape } from "./sound";
import { matchesArchive } from "./archive-content";
import { bindWindowCaption, headerMarkup } from "./window-caption";
import { bindLiquidSelection } from "./liquid-selection";
installPulseRoll(document.body);
const prefs = new UserPreferences(),
  navigation = new ParitoneNavigation(),
  sound = new Soundscape(() => prefs.values);
let session:MatchSession;
let loadingSession:Promise<MatchSession>|undefined;
const ensureSession=()=>loadingSession??=import('./session').then(({MatchSession})=>session=new MatchSession()).catch(error=>{loadingSession=undefined;throw error;});
const desktopDrafts=window.paritoneDesktopHost?.guide;
let approvedCloseToken:string|undefined;
desktopDrafts?.onFlush(async (action,token,isAborted,onAbort) => {
  if(action==='status'){
    approvedCloseToken=undefined;
    return session?.state.dirty ? {status:'dirty',token:session.closeDraftToken} : {status:'clean'};
  }
  const controller=new AbortController();
  onAbort(()=>controller.abort());
  if(isAborted())controller.abort();
  if(action==='flush'){await session?.flushDraft(controller.signal);return {status:'ok'};}
  if(!session||!token)throw Error('缺少待关闭的草稿会话');
  await session.finishDraftForClose(action,controller.signal,token);
  approvedCloseToken=token;
  return {status:'ok'};
});
const applyInterfaceZoom = bindInterfaceZoom(prefs);
const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
const motionReduced = () => prefs.values.reduced || motionQuery.matches;
let guideController:Promise<import("./guide-controller.ts").GuideController>|null=null;
const getGuideController=()=>guideController??=(import("./guide-controller.ts").then(({GuideController})=>new GuideController(session,prefs)));

const root = $("#app");
const customCaption = !!window.paritoneDesktopHost?.caption;
document.body.toggleAttribute("data-custom-caption", customCaption);
root.innerHTML = `<div class="app-frame"><div class="app-paper">${headerMarkup(customCaption)}<main id="content"><section class="distill-home" id="home" aria-label="首页"><div class="stage"><section class="hero"><div class="hero-left"><div class="eyebrow">PARITONE / COLOR MATCHING STUDIO</div><h1>Inspired by color.<br><em>Made for your frame.</em></h1></div><div class="hero-right"><p>从参考照片中提取色彩关系，为你的照片建立新的色彩表达。照片、配方与项目，保存在这台电脑上。</p><button data-glass-variant="core" class="cta" data-action="new" data-glass-lens>开始仿色</button><button data-glass-variant="core" class="continue-home" data-action="continue" hidden>继续创作</button></div></section><div class="belt"><div class="codes"></div><div class="cards"></div><canvas class="fx" aria-hidden="true"></canvas></div><div class="scan" aria-hidden="true"><b></b><i></i></div><div class="badge"><div class="label">COLOR DECONSTRUCTION</div><div class="pillbox"><span class="num">0%</span><span class="pct">Color Scan</span></div></div><div class="transport">${homeScanControlsMarkup()}<span class="scan-transport-note" id="home-status" role="status">示例摄影 · 点击照片作为目标参考</span></div></div></section><div id="page" hidden></div></main></div></div><dialog id="menu-dialog" class="menu-dialog" aria-label="主菜单"><div class="menu-kicker"><span class="eyebrow">A NEW WAY TO FEEL COLOR</span><button class="close-button" data-close aria-label="关闭菜单">${controlIcon("close", true)}</button></div><h2 class="task-title">主菜单</h2><div class="editorial-title" aria-hidden="true">Follow your <em>feeling.</em></div><div class="menu-grid"><button data-action="new">新建仿色 <span>${controlIcon("right", true)}</span></button><button data-action="continue">继续创作 <span>${controlIcon("right", true)}</span></button><button data-go="projectLibrary">我的项目 <span>${controlIcon("right", true)}</span></button><button data-go="referenceArchive">参考档案 <span>${controlIcon("right", true)}</span></button><button data-go="batchTasks">批处理 <span>${controlIcon("right", true)}</span></button><button data-action="favorites">我的收藏 <span>${controlIcon("right", true)}</span></button><button data-go="settings">偏好设置 <span>${controlIcon("right", true)}</span></button></div><button data-glass-variant="core" class="pill dark menu-primary" data-action="continue">进入仿色工作室 ${controlIcon("right", true)}</button><footer>${brandArt()}<em>Color in motion.</em></footer></dialog><dialog id="search-dialog" class="search-dialog" aria-label="搜索项目与档案"><div class="detail-head"><span class="eyebrow">FIND YOUR NEXT FEELING</span><button class="close-button" data-close aria-label="关闭搜索">${controlIcon("close", true)}</button></div><label class="search-label" for="global-search">搜索项目与档案</label><div class="search-field"><input type="search" id="global-search" placeholder="搜索项目名称、参考档案…" aria-label="搜索项目与档案" autocomplete="off"></div><div id="search-results"></div></dialog><div id="notice" role="status" aria-live="polite"></div>`;
if (customCaption) bindWindowCaption(root.querySelector<HTMLElement>(".desktop-caption")!);
const disposeNavSelection = bindLiquidSelection($(".app-header .links", root), "nav");
window.addEventListener("unload", disposeNavSelection, { once: true });
// The brand transition is deferred and never delays the application or recovery prompts.
void import("./startup-intro").then(({ mountStartupIntro }) => mountStartupIntro(motionReduced))
  .catch(() => {
    delete document.documentElement.dataset.startupIntro;
    document.querySelector("#startup-intro")?.remove();
  });

const home = $("#home");
let distill: ReturnType<typeof mountDistillSource> | null = null;
let homeContent: ReturnType<typeof createHomeContent> | null = null;
const homeTransport = bindHomeScanControls(home, state => distill?.setTransport(state));
const homeStatus = $("#home-status"), homeContinue = $<HTMLButtonElement>(".continue-home", home);
async function useReference(card:DistillCard){
  if(replacing)return;replacing=true;
  try{
    const choice=await confirmAction(card.name,"示例摄影：以此图作为目标参考，进入工作区后选择你自己的原图。",[{key:"cancel",label:"返回首页"},{key:"reference",label:"以此图作为目标参考",emphasis:"core"}]);
    if(choice!=="reference"||!(await mayReplace()))return;
    const response=await fetch(card.imageUrl);if(!response.ok)throw new Error("示例摄影读取失败");
    const blob=await response.blob();session.reset();go("matchWorkspace");await session.import("reference",blob,card.name+".webp");
  }catch(err){notify(String(err));}finally{replacing=false;}
}
function initializeHome() {
  if (distill) return;
  const scan = mountDistillSource(home, card => {
    if (!homeContent?.canOpen(card)) return;
    if (card.kind === "project") void openProject(card.id);
    else void useReference(card);
  });
  distill = scan;
  homeContent = createHomeContent((cards, status) => {
    scan.setCards(cards);
    if (homeStatus.textContent !== status) homeStatus.textContent = status;
    homeTransport.setAvailability(scan.hasPhotos, motionReduced());
  }, scan.updatePreviews);
  scan.setTransport(homeTransport.state());
  applyPreferences();
}
root
  .querySelectorAll<HTMLElement>(".app-header nav button")
  .forEach((button) => button.classList.add("nav-link"));
root
  .querySelector<HTMLElement>('[data-action="new"].primary-cta')
  ?.classList.add("primary");
root.querySelector<HTMLElement>(".secondary-cta")?.classList.add("text");
root.querySelector<HTMLElement>(".menu-primary")?.classList.add("primary");
root
  .querySelectorAll<HTMLElement>(".close-button")
  .forEach((button) => button.classList.add("icon"));
root
  .querySelectorAll<HTMLElement>(
    '.menu-grid button[data-action="new"], .menu-grid button[data-action="continue"]',
  )
  .forEach((button) => button.classList.add("secondary"));
const page = $("#page"),
  menu = $<HTMLDialogElement>("#menu-dialog"),
  search = $<HTMLDialogElement>("#search-dialog");
for (const [triggerId, dialog] of [["open-menu", menu], ["open-search", search]] as const) {
  const trigger = $("#" + triggerId);
  trigger.setAttribute("aria-haspopup", "dialog");
  trigger.setAttribute("aria-controls", dialog.id);
  trigger.setAttribute("aria-expanded", "false");
  dialog.addEventListener("close", () => trigger.setAttribute("aria-expanded", "false"));
}
const searchStatus = document.createElement("p");
searchStatus.id = "search-status";
searchStatus.className = "search-status";
searchStatus.setAttribute("role", "status");
searchStatus.setAttribute("aria-atomic", "true");
$("#search-results").before(searchStatus);
let searchState: "idle" | "loading" | "ready" | "error" = "idle";
search.addEventListener("close", () => {
  ++searchToken;
  searchState = "idle";
  $("#search-results").removeAttribute("aria-busy");
});
const collectionViews:Record<string,Partial<CollectionViewState>>={projectLibrary:{},referenceArchive:{}};
let disposePage = () => {},
  routeToken = 0,
  replacing = true,
  deferredNewMatch = 0,
  searchToken = 0,
  query = "",
  favorites = false;
async function save(options: { silent?: boolean } = {}) {
  try {
    await session.save();
    if (!options.silent) notify("项目已保存");
  } catch (err) {
    if (!options.silent)
      notify(err instanceof Error ? err.message : String(err));
    throw err;
  }
}
async function mayReplace() {
  await ensureSession();
  try { await session.pendingSave; } catch { return false; }
  if (!session.state.dirty) return true;
  const value = await confirmAction(
    "保留这次色彩研究？",
    "当前项目有未保存的修改。你可以先保存，再开始下一次创作。",
    [
      { key: "cancel", label: "继续编辑" },
      { key: "discard", label: "放弃修改" },
      { key: "save", label: "保存并继续", emphasis: "core" },
    ],
  );
  if (value === "save") {
    try {
      if (
        session.state.busy ||
        session.state.loading.source ||
        session.state.loading.reference
      ) {
        notify("正在完成照片处理，完成后会自动保存…");
        await new Promise<void>((resolve) => {
          let off = () => {};
          let done = false;
          let timer = 0;
          const finish = () => {
            if (done) return;
            done = true;
            window.clearTimeout(timer);
            off();
            resolve();
          };
          timer = window.setTimeout(finish, 120_000);
          off = session.subscribe((state) => {
            if (
              !state.busy &&
              !state.loading.source &&
              !state.loading.reference
            )
              finish();
          });
          if (done) off();
        });
      }
      await save();
      return !session.state.dirty;
    } catch {
      return false;
    }
  }
  if (value !== "discard") return false;
  try { await session.discardDraft(); return true; }
  catch (error) { notify(String(error)); return false; }
}
function closeDialogs() {
  menu.close();
  search.close();
}
function go(mode: AppMode) {
  closeDialogs();
  if (mode === "archiveHome" && navigation.snapshot().mode === mode) {
    resetPageScroll();
    return;
  }
  navigation.open(mode);
}
function resetPageScroll() {
  $("#content").scrollLeft = 0;
  window.scrollTo({ top: 0 });
}
async function newMatch() {
  if (replacing) return;
  replacing = true;
  try {
    if (!(await mayReplace())) return;
    session.reset();
    go("newMatch");
  } finally {
    replacing = false;
  }
}
function requestNewMatch() {
  closeDialogs();
  if (!replacing) {
    void newMatch();
    return;
  }
  window.clearTimeout(deferredNewMatch);
  deferredNewMatch = window.setTimeout(() => {
    deferredNewMatch = 0;
    if (!replacing) void newMatch();
  }, 0);
}
async function openProject(id: string) {
  if (replacing) return;
  replacing = true;
  try {
    if (!(await mayReplace())) return;
    session.reset();
    go("matchWorkspace");
    await session.open(id);
  } finally {
    replacing = false;
  }
}
async function example() {
  if (replacing) return;
  replacing = true;
  try {
    if (!(await mayReplace())) return;
    session.reset();
    go("matchWorkspace");
    const source = await fetch("/fusion/source.jpg"),
      reference = await fetch("/fusion/reference.jpg");
    if (!source.ok || !reference.ok) throw new Error("示例照片暂时无法载入");
    await Promise.all([
      session.import("source", await source.blob(), "湖畔晨光.jpg"),
      session.import("reference", await reference.blob(), "柔暖晨光.jpg"),
    ]);
    if (session.state.source && session.state.reference) {
      session.rename("湖畔 · 柔暖晨光");
      await session.match();
    }
  } catch (err) {
    notify(String(err));
  } finally {
    replacing = false;
  }
}
function applyPreferences() {
  applyInterfaceZoom?.();
  const reduced = motionReduced();
  homeContent?.setProjectPhotos(prefs.values.homeProjectPhotos);
  homeTransport.setAvailability(distill?.hasPhotos ?? false, reduced);
  distill?.setReduced(reduced);
  distill?.setFrameRate(prefs.values.frameRate);
  syncHomeVisual();
  sound.apply();
}
let nativeVisible = true;
function syncHomeVisual() {
  const shown = !home.hidden && navigation.snapshot().mode === "archiveHome" && !document.hidden && nativeVisible;
  distill?.setShown(shown);
  distill?.setActive(shown && document.hasFocus());
  homeContent?.setShown(shown);
}
window.addEventListener("focus", syncHomeVisual);
window.addEventListener("blur", syncHomeVisual);
document.addEventListener("visibilitychange", syncHomeVisual);
const stopVisibility = window.paritoneDesktopHost?.onWindowVisibility?.(visible => {
  nativeVisible = visible;
  syncHomeVisual();
});
window.addEventListener('unload', () => stopVisibility?.(), { once: true });
motionQuery.addEventListener("change", applyPreferences);
let viewerSnapshot: (() => unknown) | null = null;
async function render(mode: AppMode) {
  viewerSnapshot = null;
  const token = ++routeToken;
  disposePage();
  disposePage = () => {};
  page.className = "";
  page.hidden = mode === "archiveHome";
  home.hidden = mode !== "archiveHome";
  document.body.dataset.mode = mode;
  const currentSection = ["newMatch", "matchWorkspace", "projectViewer", "psGuideAssessment", "psGuideSteps"].includes(mode)
    ? "matchWorkspace" : mode;
  for (const button of document.querySelectorAll<HTMLElement>(
    '.app-header button[data-go], .app-header nav button[data-action="continue"], #menu-dialog .menu-grid button[data-go], #menu-dialog .menu-grid button[data-action="continue"]',
  ))
    if ((button.dataset.go ?? "matchWorkspace") === currentSection)
      button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  if (mode !== "archiveHome") document.body.dataset.homeEntered = "true";
  page.innerHTML = "";
  resetPageScroll();
  if (mode === "archiveHome") {
    const noCurrentSession = !(session?.state.source || session?.state.reference || session?.state.id);
    if (homeContinue.hidden !== noCurrentSession) homeContinue.hidden = noCurrentSession;
    initializeHome();
    homeContent?.enter();
    syncHomeVisual();
    return;
  }
  syncHomeVisual();
  if (mode === "newMatch" || mode === "matchWorkspace") {
    const [{ mountWorkspace }] = await Promise.all([import("./workspace"),ensureSession()]);
    if (token !== routeToken) return;
    disposePage = mountWorkspace(page, session, {
      save: () => save({ silent: true }),
      open: (id) => void openProject(id),
      library: () => go("projectLibrary"),
      viewer: () => go("projectViewer"),
      guide: async () => {
        try {
          const controller=await getGuideController();
          await controller.open();
          if(!window.paritoneDesktopHost?.guide)go("psGuideSteps");
        } catch (err) {
          notify(err instanceof Error ? err.message : String(err));
        }
      },
    });
  } else if (mode === "psGuideAssessment" || mode === "psGuideSteps") {
    await ensureSession();
    const [{ mountOperationGuide },controller] = await Promise.all([import("./operation-guide-view.ts"),getGuideController()]);
    if (token !== routeToken) return;
    try {
      await controller.open();
      const container=document.createElement("section");page.append(container);
      disposePage=mountOperationGuide(container,{subscribe:fn=>controller.subscribe(fn),send:command=>controller.command(command),back:()=>navigation.back("matchWorkspace")});
    } catch (err) {
      navigation.replace("matchWorkspace");
      notify(err instanceof Error ? err.message : String(err));
    }
  } else if (mode === "projectLibrary" || mode === "referenceArchive") {
    page.innerHTML = '<div class="page loading-page" role="status">正在打开收藏库…</div>';
    const { mountCollection } = await import("./collections");
    if (token !== routeToken) return;
    disposePage = mountCollection(
      page,
      mode === "projectLibrary" ? "projects" : "archive",
      prefs,
      {
        open: (id) => void openProject(id),
        create: () => void newMatch(),
        batch: (id) => navigation.open("batchTasks", { selectedProjectId: id }),
      },
      query,
      favorites,
      collectionViews[mode],
    );
    query = "";
    favorites = false;
  } else if (mode === "batchTasks") {
    const { mountBatch } = await import("./batch");
    if (token !== routeToken) return;
    disposePage = mountBatch(page, navigation.snapshot().selectedProjectId, () => navigation.open("projectLibrary"));
  } else if (mode === "settings") {
    const {mountSettings}=await import("./settings");if(token!==routeToken)return;
    disposePage = mountSettings(page, prefs, applyPreferences, () =>
      [session?.state.source?.mediaId, session?.state.reference?.mediaId, session?.state.source?.developedMediaId, session?.state.reference?.developedMediaId].filter(
        (id): id is string => !!id,
      ),
    );
  } else if (mode === "projectViewer") {
    await ensureSession();if(token!==routeToken)return;
    page.innerHTML = '<div class="page loading-page">正在打开三维项目…</div>';
    try {
      const { mountViewer } = await import("./viewer");
      if (token !== routeToken) return;
      const mountedViewer = mountViewer(page, session, prefs.values, () =>
        go("matchWorkspace"),
      );
      disposePage = mountedViewer;
      viewerSnapshot = mountedViewer.snapshot;
    } catch (err) {
      console.error(err);
      if (token === routeToken) {
        page.innerHTML = `<section class="viewer page viewer-unavailable"><div class="page-heading"><div><span class="eyebrow">THE RELATION / IN THREE DIMENSIONS</span><h1>Layers of <em>feeling.</em></h1><p>${e(session.state.name)}</p></div></div><div class="viewer-fallback" role="alert"><span class="eyebrow">3D VIEW / UNAVAILABLE</span><h2>无法建立<br><em>三维视图。</em></h2><p>当前设备没有可用的 WebGL 加速。返回工作区仍可查看照片、调整参数并导出 LUT。</p><button class="pill primary" data-action="continue">返回工作区 ${controlIcon("left", true)}</button></div></section>`;
        requestAnimationFrame(() =>
          page
            .querySelector<HTMLButtonElement>(".viewer-fallback .pill")
            ?.focus(),
        );
      }
    }
  }
  if (!motionReduced())
    page.animate(
      [
        { opacity: 0, transform: "translateY(10px)" },
        { opacity: 1, transform: "translateY(0)" },
      ],
      { duration: 260, easing: "cubic-bezier(.2,.7,.2,1)" },
    );
}
navigation.subscribe((s) => {
  void render(s.mode);
});
navigation.replace("archiveHome");
document.addEventListener("click", (ev) => {
  const button = (ev.target as Element).closest<HTMLElement>("button");
  if (!button) return;
  sound.unlock();
  sound.click();
  if (button.dataset.go) go(button.dataset.go as AppMode);
  else if (button.dataset.action === "new") requestNewMatch();
  else if (button.dataset.action === "continue")
    go(
      session?.state.source || session?.state.reference || session?.state.id ? "matchWorkspace" : "newMatch",
    );
  else if (button.dataset.action === "favorites") {
    favorites = true;
    collectionViews.projectLibrary.onlyFavorites=true;
    go("projectLibrary");
  } else if (button.hasAttribute("data-close"))
    button.closest("dialog")?.close();
});
$("#open-menu").addEventListener("click", () => {
  menu.showModal();
  $("#open-menu").setAttribute("aria-expanded", "true");
  $(".menu-grid button", menu)?.focus();
});
let searchable: Awaited<ReturnType<typeof allSummaries>> = [];
let searchableArchives: (typeof import("../../content/archives.json"))["records"] = [];
async function searchOpen() {
  search.showModal();
  $("#open-search").setAttribute("aria-expanded", "true");
  $<HTMLInputElement>("#global-search").focus();
  const token = ++searchToken;
  searchState = "loading";
  searchable = [];
  searchableArchives = [];
  searchStatus.textContent = "正在读取项目与档案…";
  $("#search-results").setAttribute("aria-busy", "true");
  $("#search-results").replaceChildren();
  try {
    const [items, archiveData] = await Promise.all([allSummaries(), import("../../content/archives.json")]);
    if (token !== searchToken || !search.open) return;
    searchable = items;
    searchableArchives = archiveData.default.records;
    searchState = "ready";
    $("#search-results").removeAttribute("aria-busy");
    renderSearch();
  } catch (err) {
    if (token !== searchToken || !search.open) return;
    searchState = "error";
    $("#search-results").removeAttribute("aria-busy");
    searchStatus.textContent = "搜索内容读取失败，可重试读取。";
    $("#search-results").innerHTML = '<button class="text" data-search-retry>重试读取</button><details class="technical-error-details"><summary>技术详情</summary><pre></pre></details>';
    $("#search-results pre").textContent = String(err);
  }
}
function renderSearch() {
  if (searchState !== "ready") return;
  const q = $<HTMLInputElement>("#global-search")
    .value.trim()
    .toLocaleLowerCase();
  const matchingProjects = searchable
    .filter((p) => p.name.toLocaleLowerCase().includes(q));
  const matchingRecords = searchableArchives
    .filter((r) => matchesArchive(r, q));
  const projects = matchingProjects.slice(0, 6);
  const records = matchingRecords.slice(0, 6);
  searchStatus.textContent = matchingProjects.length + " 个项目 · " + matchingRecords.length + " 篇档案" +
    (matchingProjects.length > 6 || matchingRecords.length > 6 ? " · 每类显示前 6 项" : "");
  $("#search-results").innerHTML =
    `<span class="eyebrow">PROJECTS / 项目</span>${projects.map((p) => `<button class="text" data-search-project="${e(p.id)}"><strong>${e(p.name)}</strong><span>${controlIcon("right", true)}</span></button>`).join("") || "<p>没有匹配的项目</p>"}<span class="eyebrow">REFERENCES / 参考档案</span>${records.map((r) => `<button class="text" data-search-archive="${e(r.title)}"><strong>${e(r.title)}</strong><small>${e(r.category)}</small></button>`).join("") || "<p>没有匹配的档案</p>"}`;
}
$("#open-search").addEventListener("click", () => void searchOpen());
$("#global-search").addEventListener("input", renderSearch);
$("#search-results").addEventListener("click", (ev) => {
  const b = (ev.target as Element).closest<HTMLElement>("button");
  if (b?.hasAttribute("data-search-retry")) void searchOpen();
  else if (b?.dataset.searchProject) void openProject(b.dataset.searchProject);
  else if (b?.dataset.searchArchive) {
    query = b.dataset.searchArchive;
    // The mounted collection writes its old filters back on disposal. Give the
    // search intent its own state so that write cannot overwrite this result.
    collectionViews.referenceArchive = {query, category:"全部", onlyFavorites:false, scrollY:0};
    go("referenceArchive");
  }
});
document.addEventListener("keydown", (ev) => {
  // Let an open native picker consume Escape before page/dialog navigation.
  if (ev.defaultPrevented || ev.isComposing || document.querySelector("select:open")) return;
  const modal = document.querySelector("dialog[open]");
  if (modal) {
    if (ev.key === "Escape" && (modal === search || modal === menu)) {
      ev.preventDefault();
      (modal as HTMLDialogElement).close();
    }
    return;
  }
  if (ev.ctrlKey || ev.metaKey) {
    if (ev.key.toLowerCase() === "s") {
      ev.preventDefault();
      void save().catch(() => {});
    } else if (ev.key.toLowerCase() === "n") {
      ev.preventDefault();
      requestNewMatch();
    } else if (ev.key.toLowerCase() === "k") {
      ev.preventDefault();
      void searchOpen();
    }
  } else if (ev.key === "Escape") {
    if (page.classList.contains("photo-focus")) {
      $("#focus-photo", page).dispatchEvent(new MouseEvent("click"));
      return;
    }
    if (navigation.snapshot().mode === "projectViewer") go("matchWorkspace");
    else navigation.back("archiveHome");
  }
});
window.addEventListener("beforeunload", (ev) => {
  if(!desktopDrafts)void session?.flushDraft().catch(()=>{});
  const approved=desktopDrafts && approvedCloseToken!==undefined && approvedCloseToken===session?.closeDraftToken;
  approvedCloseToken=undefined;
  if (session?.state.dirty && !approved) {
    ev.preventDefault();
    ev.returnValue = "";
  }
});
window.addEventListener("unload", () => { distill?.destroy(); homeContent?.destroy(); });
// UI modules own their subscriptions. Diagnostics exposes snapshots, never photo buffers.
Object.assign(window, {
  paritoneDiagnostics: {
    stats: () => ({
      edition: "paritone",
      buttons: glassButtonStats(),
      mode: navigation.snapshot().mode,
      scene: distill?.snapshot() ?? null,
      homeContent: homeContent?.snapshot() ?? null,
      viewer: viewerSnapshot?.() ?? null,
      session: {
        id: session?.state.id,
        dirty: session?.state.dirty,
        busy: session?.state.busy,
        source: !!session?.state.source,
        reference: !!session?.state.reference,
        result: !!session?.state.result,
        cube: !!session?.state.cube,
        error: session?.state.error,
      },
    }),
  },
});
requestAnimationFrame(async () => {
  syncHomeVisual();
  replacing = true;
  try {
    await initializeLibrary(ensureSession, () => go("matchWorkspace"));
    prefs.favorites = new UserPreferences().favorites;
  } catch (e) {
    notify("项目库初始化失败，可重启重试：" + String(e));
  } finally {
    replacing = false;
  }
  document.body.dataset.ready = "true";
  if (motionReduced())
    document.body.dataset.homeEntered = "true";
  else
    window.setTimeout(() => {
      document.body.dataset.homeEntered = "true";
    }, 1500);
});
