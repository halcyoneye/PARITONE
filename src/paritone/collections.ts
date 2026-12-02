import { controlIcon } from "./control-icons";
import { downloadWithFeedback } from "./download-feedback";
import archive from "../../content/archives.json";
import { matchesArchive } from "./archive-content";
import { pageProjects, removeProject, type ProjectSummary } from "./projects";
import { $, escapeHtml as e, notify, confirmAction, downloadText } from "./dom";
import { UserPreferences } from "./preferences";
import { cardMaterial } from "./card-material";
export type CollectionViewState = {query:string;onlyFavorites:boolean;category:string;loaded:number;scrollY:number};
type Actions = {
  open: (id: string) => void;
  create: () => void;
  batch: (id?: string) => void;
};

import {
  archivePalette,
  sampleImageColors,
  NEUTRAL_PALETTE,
  PALETTE_ROLES,
} from "./presentation-colors";
const previewColors = new WeakMap<Blob, Promise<string[]>>();
let exampleColors: Promise<string[]> | undefined;

function swatches(colors: string[], className: string, source = "category") {
  return `<div class="${className}" data-palette-source="${source}" role="img" aria-label="色彩摘要：${PALETTE_ROLES.join("、")}">${colors
    .map(
      (color, i) =>
        `<span title="${PALETTE_ROLES[i] ?? "取样色"} ${color}" style="--swatch:${color}"></span>`,
    )
    .join("")}</div>`;
}

export function mountCollection(
  host: HTMLElement,
  kind: "projects" | "archive",
  prefs: UserPreferences,
  actions: Actions,
  query = "",
  onlyFavorites = false,
  viewState?: Partial<CollectionViewState>,
) {
  query=viewState?.query??query;onlyFavorites=viewState?.onlyFavorites??onlyFavorites;
  const abort = new AbortController();
  let alive = true;
  let closeDetail: (() => void) | undefined;
  let projects: ProjectSummary[] = [];
  let category = viewState?.category??"全部";
  let restoring = true;
  const urls = new Map<string, string>();
  const sampled = new Map<string, string[]>();
  let emptyColors = [...NEUTRAL_PALETTE];
  const sampling = new Set<string>();
  function hydratePalettes() {
    if (!alive || kind !== "projects") return;
    projects.forEach((p) => {
      const url = urls.get(p.id),
        blob = p.preview;
      if (!url || !blob || sampling.has(p.id) || sampled.has(p.id)) return;
      sampling.add(p.id);
      let promise = previewColors.get(blob);
      if (!promise) {
        promise = sampleImageColors(url);
        previewColors.set(blob, promise);
      }
      void promise
        .then((colors) => {
          if (!alive || !projects.some((project) => project.id === p.id))
            return;
          sampled.set(p.id, colors);
          // Replace only the strip: keep keyboard focus and in-flight card interactions intact.
          const card = [
            ...content.querySelectorAll<HTMLElement>("[data-project]"),
          ].find((el) => el.dataset.project === p.id);
          const strip = card?.querySelector(".project-color-strip");
          void cardMaterial.then(m=>m.tintProject(card, colors));
          if (strip)
            strip.outerHTML = swatches(
              colors,
              "project-color-strip",
              "preview",
            );
        })
        .catch(() => {
          /* Missing/corrupt previews retain an explicit neutral fallback. */
        });
    });
  }
  host.innerHTML = `<section class="collection page"><div class="page-heading"><div><span class="eyebrow">${kind === "projects" ? "YOUR COLOR STUDIES" : "REFERENCE LIBRARY"} / PARITONE</span><h1 class="task-title">${kind === "projects" ? "我的项目" : "参考档案"}</h1><div class="editorial-title" aria-hidden="true">${kind === "projects" ? "Collected <em>feelings.</em>" : "A world of <em>color.</em>"}</div><p>${kind === "projects" ? "我的项目 · 留住每一次色彩表达" : "参考档案 · 理解色彩，找到下一次灵感"}</p></div><button data-glass-variant="core" class="pill primary" id="collection-new">新建仿色 ${controlIcon("right", true)}</button></div><div class="collection-toolbar"><label class="search-field"><span>搜索</span><input type="search" id="collection-search" placeholder="${kind === "projects" ? "项目名称" : "标题、正文或关键词"}" value="${e(query)}" aria-label="搜索${kind === "projects" ? "项目" : "档案"}"></label><label class="favorite-filter"><input type="checkbox" id="only-favorites" ${onlyFavorites ? "checked" : ""}>只看收藏</label><span id="collection-count"></span></div>${kind === "projects" ? `<button class="pill secondary" id="batch-tasks">批处理任务 ${controlIcon("right", true)}</button>` : ""}${kind === "archive" ? `<div class="category-tabs">${["全部", ...archive.categories].map((c) => `<button data-category="${e(c)}" aria-pressed="${c === category}">${e(c)}</button>`).join("")}</div>` : ""}<div id="collection-content" class="${kind === "projects" ? "project-grid" : "archive-grid"}"><p class="empty-message">正在读取${kind === "projects" ? "项目" : "档案"}…</p></div><button class="pill secondary" id="load-more" hidden>加载更多项目 ${controlIcon("down", true)}</button></section>`;
  const content = $("#collection-content", host);
  if (kind === "archive") $(".page-heading p", host).textContent = archive.description;
  const batchEntry = host.querySelector("#batch-tasks");
  if (batchEntry) $(".collection-toolbar", host).append(batchEntry);
  host
    .querySelectorAll<HTMLElement>("[data-category]")
    .forEach((button) => button.classList.add("secondary"));
  const favorite = (id: string, label: string) => {
    const active = prefs.favorites.has(id);
    const action = active ? "取消收藏" : "收藏";
    return `<button class="favorite icon" data-favorite="${e(id)}" title="${action}" aria-label="${action}：${e(label)}" aria-pressed="${active}"><span aria-hidden="true">${controlIcon("star")}</span></button>`;
  };
  let offset = 0,
    requestToken = 0;
  let hasMoreProjects = false;
  let retryReset = true;
  const loadButton = $<HTMLButtonElement>("#load-more", host);
  $("#collection-count", host).setAttribute("role", "status");
  $("#collection-count", host).setAttribute("aria-atomic", "true");
  const loadError = document.createElement("p");
  loadError.className = "inline-error";
  loadError.setAttribute("role", "alert");
  loadError.hidden = true;
  loadButton.after(loadError);
  async function load(reset = true) {
    const token = ++requestToken;
    const fromLoadButton = document.activeElement === loadButton;
    const previousCount = reset ? 0 : projects.length;
    retryReset = reset;
    content.setAttribute("aria-busy", "true");
    loadButton.disabled = true;
    loadButton.setAttribute("aria-busy", "true");
    loadButton.textContent = "正在读取项目…";
    loadError.hidden = true;
    try {
      const result = await pageProjects(
        restoring ? Math.max(30,viewState?.loaded??30) : 30,
        reset ? 0 : offset,
        $<HTMLInputElement>("#collection-search", host).value.trim(),
        $<HTMLInputElement>("#only-favorites", host).checked
          ? prefs.favorites
          : undefined,
      );
      if (!alive || token !== requestToken) return;
      if (reset) {
        offset = 0;
        projects = [];
        urls.forEach(URL.revokeObjectURL);
        urls.clear();
        sampled.clear();
        sampling.clear();
      }
      projects.push(...result.items);
      offset += result.items.length;
      hasMoreProjects = result.more;
      $("#load-more", host).hidden = !result.more;
      render();
      if (fromLoadButton) {
        const nextCard = content.querySelectorAll<HTMLElement>(".project-card")[previousCount];
        (nextCard?.querySelector<HTMLButtonElement>("[data-open]") ??
          (result.more ? loadButton : $<HTMLInputElement>("#collection-search", host))).focus();
      }
      if(restoring){restoring=false;requestAnimationFrame(()=>{if(alive)window.scrollTo({top:viewState?.scrollY??0});});}
    } catch (err) {
      if (alive && token === requestToken) {
        loadError.textContent = `项目读取失败：${String(err)}。可重试读取。`;
        loadError.hidden = false;
        loadButton.hidden = false;
        loadButton.dataset.state = "error";
      }
    } finally {
      if (alive && token === requestToken) {
        content.removeAttribute("aria-busy");
        loadButton.disabled = false;
        loadButton.removeAttribute("aria-busy");
        loadButton.innerHTML = loadError.hidden ? `加载更多项目 ${controlIcon("down", true)}` : "重试读取项目";
        if (loadError.hidden) loadButton.dataset.state = "ready";
      }
    }
  }
  loadButton.addEventListener("click", () => void load(loadError.hidden ? offset === 0 : retryReset), {
    signal: abort.signal,
  });
  host
    .querySelector("#batch-tasks")
    ?.addEventListener("click", () => actions.batch(), {
      signal: abort.signal,
    });
  function render() {
    if (!alive) return;
    const previousCovers=[...content.querySelectorAll<HTMLElement>(".project-cover,.archive-card")];
    void cardMaterial.then(m=>{for(const cover of previousCovers)m.releaseCardMaterial(cover);});
    const q = $<HTMLInputElement>("#collection-search", host)
      .value.trim()
      .toLocaleLowerCase();
    const saved = $<HTMLInputElement>("#only-favorites", host).checked;
    const unfilteredEmpty = kind === "projects" && projects.length === 0 && !q && !saved;
    host.classList.toggle("collection-empty", unfilteredEmpty);
    $<HTMLButtonElement>("#collection-new", host).hidden = unfilteredEmpty;
    const batchButton = host.querySelector<HTMLButtonElement>("#batch-tasks");
    if (batchButton) batchButton.hidden = unfilteredEmpty;
    let total = 0;
    if (kind === "projects") {
      const visible = projects.filter(
        (p) =>
          (!saved || prefs.favorites.has(p.id)) &&
          p.name.toLocaleLowerCase().includes(q),
      );
      total = visible.length;
      content.innerHTML = visible
        .map((p, i) => {
          let url = urls.get(p.id);
          const blob = p.preview;
          if (!url && blob) {
            url = URL.createObjectURL(blob);
            urls.set(p.id, url);
          }
          const date = new Date(p.updatedAt)
            .toLocaleString("zh-CN", {
              year: "numeric",
              month: "2-digit",
              day: "2-digit",
              hour: "2-digit",
              minute: "2-digit",
              hour12: false,
            })
            .replace(/-/g, "/");
          const modeLabel =
            p.mode === "managed"
              ? "完整项目 · 保留原图与参考"
              : "轻量项目 · 保留结果与 LUT";
          const statusLabel =
            p.resultStale ? '结果待更新' : p.hasLut && p.preview
              ? "LUT 与预览已就绪"
              : p.hasLut
                ? "LUT 已生成 · 预览未保存"
                : "待完成仿色";
          return `<article class="project-card" data-project="${e(p.id)}" style="--order:${Math.min(i, 8)}"><button class="project-cover" data-open="${e(p.id)}" aria-label="打开 ${e(p.name)}">${url ? `<img src="${e(url)}" alt="${e(p.name)}" loading="lazy">` : '<span class="empty-cover">Color study.</span>'}<span class="cover-arrow">${controlIcon("right", true)}</span></button>${swatches(sampled.get(p.id) ?? NEUTRAL_PALETTE, "project-color-strip", sampled.has(p.id) ? "preview" : blob ? "pending" : "unavailable")}<div class="card-info"><div><span class="eyebrow">${date} / ${e(p.mode === "managed" ? "完整项目" : "轻量项目")}</span><h2><button data-open="${e(p.id)}">${e(p.name)}</button></h2></div>${favorite(p.id, p.name)}</div><div class="card-foot"><span class="project-status"><span>${statusLabel}</span><small>${modeLabel}</small></span><button class="text" data-batch="${e(p.id)}" aria-label="批处理：${e(p.name)}" ${p.hasLut && !p.resultStale ? "" : "disabled"}>批处理</button><button class="text danger" data-delete="${e(p.id)}" aria-label="删除项目：${e(p.name)}">删除项目</button></div></article>`;
        })
        .join("");
    } else {
      const visible = archive.records.filter(
        (r) =>
          (category === "全部" || r.category === category) &&
          (!saved || prefs.favorites.has(r.id)) &&
          matchesArchive(r, q),
      );
      total = visible.length;
      content.innerHTML = visible
        .map(
          (r, i) =>
            `<article class="archive-card" data-archive-id="${e(r.id)}" style="--order:${Math.min(i, 8)};--card-tint:${archivePalette(r).surface};--archive-category:${archivePalette(r).colors[1]}"><div class="card-top"><span class="archive-index"><span class="eyebrow">${e(r.id)}</span><span class="archive-category">${e(r.category)}</span></span>${favorite(r.id, r.title)}</div>${["色彩理论", "流程", "分析"].includes(r.category) ? "" : `${swatches(archivePalette(r).colors, "archive-spectrum", "editorial")}<small class="archive-palette-note">概念配色 · 非照片取样</small>`}<button class="archive-open" data-archive="${e(r.id)}" aria-label="阅读档案：${e(r.title)}"><em>${e(r.en)}</em><h2>${e(r.title)}</h2><p>${e(r.abstract)}</p><span class="read-more">阅读档案 ${controlIcon("right", true)}</span></button></article>`,
        )
        .join("");
    }
    if (kind === "projects") {
      content.querySelectorAll<HTMLImageElement>(".project-cover img").forEach(img => {
        const fallback = () => {
          const card = img.closest<HTMLElement>(".project-card");
          const project = projects.find(p => p.id === card?.dataset.project);
          const status = card?.querySelector(".project-status > span");
          if (status) status.textContent = project?.resultStale ? '结果待更新 · 预览暂不可用' : project?.hasLut
            ? "LUT 已生成 · 预览暂不可用"
            : "待完成仿色 · 预览暂不可用";
          const empty = document.createElement("span");
          empty.className = "empty-cover";
          empty.textContent = "预览暂不可用";
          img.replaceWith(empty);
        };
        img.addEventListener("error", fallback, { once: true, signal: abort.signal });
        if (img.complete && !img.naturalWidth) fallback();
      });
      void cardMaterial.then(m=>m.decorateProjects(content, sampled));
    } else {
      void cardMaterial.then(m=>{if(alive)m.decorateArchives(content);});
    }
    hydratePalettes();
    $("#collection-count", host).textContent =
      `${kind === "projects" && hasMoreProjects ? "已显示 " : ""}${total} ${kind === "projects" ? "个项目" : "篇档案"}${kind === "projects" && hasMoreProjects ? " · 可加载更多" : ""}`;
    if (!total)
      content.innerHTML = `<div class="empty-message">${swatches(emptyColors, "empty-color-mark", "example")}<em>${q || saved || category !== "全部" ? "Nothing here, yet." : "A new beginning."}</em><h2>${q || saved || category !== "全部" ? "没有符合条件的内容" : kind === "projects" ? "还没有保存的项目" : "档案正在等待探索"}</h2><p>${q || saved || category !== "全部" ? "试试其他关键词，或关闭收藏筛选。" : kind === "projects" ? "完成一次仿色后，保存你的第一个色彩研究。" : "从分类、搜索或收藏开始，找到下一段色彩线索。"}</p><button data-glass-variant="core" class="pill primary" data-empty>${q || saved || category !== "全部" ? "清除筛选" : kind === "projects" ? `开始仿色 ${controlIcon("right", true)}` : `浏览全部档案 ${controlIcon("right", true)}`}</button></div>`;
    content
      .querySelector<HTMLButtonElement>("[data-empty]")
      ?.classList.add("primary");
    content
      .querySelectorAll<HTMLButtonElement>("[data-delete]")
      .forEach((button) => button.classList.add("text", "danger"));
    content
      .querySelectorAll<HTMLButtonElement>(".favorite")
      .forEach((button) => button.classList.add("icon"));
    content
      .querySelectorAll<HTMLButtonElement>(".read-more")
      .forEach((button) => button.classList.add("text"));
  }
  async function detail(id: string) {
    const r = archive.records.find((r) => r.id === id);
    if (!r) return;
    closeDetail?.();
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    const dialog = document.createElement("dialog");
    dialog.className = "archive-detail";
    const safeSource = /^https?:\/\//.test(r.source) ? r.source : "";
    dialog.innerHTML = `<div class="detail-head"><span class="eyebrow">${e(r.id)} / ${e(r.category)}</span><button class="close-button icon" aria-label="关闭档案">${controlIcon("close", true)}</button></div><em class="detail-en">${e(r.en)}</em><h2>${e(r.title)}</h2><p class="detail-meta">${e(r.lead)} · ${e(r.date)}</p><p class="detail-lead">${e(r.abstract)}</p><ol>${r.findings.map((f) => `<li>${e(f)}</li>`).join("")}</ol><p class="detail-context">关键词：${r.keywords.map(e).join(" · ")}</p><p class="detail-context">${e(archive.paletteNote)}${safeSource ? ` ${e(archive.readingNote)}` : ""}</p><div class="detail-actions"><button class="pill secondary" id="download-archive">导出阅读笔记 ${controlIcon("down", true)}</button>${safeSource ? `<a class="pill text" href="${e(safeSource)}" target="_blank" rel="noopener noreferrer">延伸阅读 ${controlIcon("external", true)}</a>` : ""}</div>`;
    const reading = document.createElement("div");
    reading.className = "dialog-content";
    while (dialog.children[1] && !dialog.children[1].classList.contains("detail-actions"))
      reading.append(dialog.children[1]);
    $(".detail-head", dialog).after(reading);
    dialog.setAttribute("aria-label", r.title);
    const scrollbar = window.innerWidth - document.documentElement.clientWidth;
    const previousOverflow = document.documentElement.style.overflow;
    const previousPadding = document.body.style.paddingRight;
    document.documentElement.style.overflow = "hidden";
    if (scrollbar > 0) document.body.style.paddingRight = `${scrollbar}px`;
    document.body.append(dialog);
    dialog.showModal();
    let closed = false;
    const finish = () => {
      if (closed) return;
      closed = true;
      document.documentElement.style.overflow = previousOverflow;
      document.body.style.paddingRight = previousPadding;
      dialog.remove();
      closeDetail = undefined;
      if (alive && opener?.isConnected) opener.focus({ preventScroll: true });
    };
    closeDetail = () => { dialog.close(); finish(); };
    $(".close-button", dialog).addEventListener("click", closeDetail);
    $("#download-archive", dialog).addEventListener("click", () => {
      const button = $<HTMLButtonElement>("#download-archive", dialog);
      downloadWithFeedback(button, () => downloadText(
        `${r.title} / ${r.en}\n${r.id} · ${r.category}\n${r.lead} · ${r.date}\n\n${r.abstract}\n\n${r.findings.join("\n\n")}\n\n关键词：${r.keywords.join("、")}\n\n${archive.paletteNote}${safeSource ? `\n${archive.readingNote}\n延伸阅读：${safeSource}` : ""}`,
        `${r.id}-${r.title}.txt`,
      ), abort.signal);
    });
    dialog.addEventListener(
      "close",
      finish,
      { once: true },
    );
  }
  host.addEventListener(
    "click",
    async (event) => {
      const b = (event.target as Element).closest<HTMLElement>("button");
      if (!b) return;
      if (b.dataset.batch) actions.batch(b.dataset.batch);
      else if (b.dataset.open) actions.open(b.dataset.open);
      else if (b.dataset.archive) void detail(b.dataset.archive);
      else if (b.dataset.favorite) {
        try {
          const id = b.dataset.favorite;
          const hadFocus = document.activeElement === b;
          const buttons = [...content.querySelectorAll<HTMLButtonElement>("[data-favorite]")];
          const index = buttons.indexOf(b as HTMLButtonElement);
          const label = kind === "projects"
            ? projects.find((project) => project.id === id)?.name ?? "项目"
            : archive.records.find((record) => record.id === id)?.title ?? "档案";
          prefs.toggleFavorite(id);
          const active = prefs.favorites.has(id);
          const action = active ? "取消收藏" : "收藏";
          if ($<HTMLInputElement>("#only-favorites", host).checked && !active) {
            render();
            if (hadFocus) {
              const remaining = [...content.querySelectorAll<HTMLButtonElement>("[data-favorite]")];
              (remaining[Math.min(index, remaining.length - 1)]
                ?? $<HTMLInputElement>("#only-favorites", host)).focus({ preventScroll: true });
            }
          } else {
            // Keep the focused button and card: native accessibility receives
            // the changed name/state without losing focus to the document.
            b.title = action;
            b.setAttribute("aria-label", `${action}：${label}`);
            b.setAttribute("aria-pressed", String(active));
            const glyph = b.querySelector(".gb-source > span, :scope > span:not(.gb-source):not(.gb-material):not(.gb-visual)");
            if (glyph) glyph.innerHTML = controlIcon("star");
          }
          notify(`${active ? "已收藏" : "已取消收藏"}：${label}`);
        } catch (e) {
          notify(String(e));
        }
      } else if (b.dataset.category) {
        category = b.dataset.category;
        host
          .querySelectorAll("[data-category]")
          .forEach((el) =>
            el.setAttribute(
              "aria-pressed",
              String((el as HTMLElement).dataset.category === category),
            ),
          );
        render();
      } else if (b.dataset.delete) {
        const id = b.dataset.delete,
          name = projects.find((p) => p.id === id)?.name ?? "此项目";
        b.dataset.state = "loading";
        b.setAttribute("aria-busy", "true");
        b.setAttribute("disabled", "true");
        const answer = await confirmAction(
          "移入回收站？",
          `“${name}”将在回收站保留 30 天，可在偏好设置中恢复。`,
          [
            { key: "cancel", label: "保留项目" },
            { key: "delete", label: "删除项目" },
          ],
        );
        if (answer === "delete" && alive) {
          try {
            await removeProject(id);
            projects = projects.filter((p) => p.id !== id);
            const url = urls.get(id);
            if (url) URL.revokeObjectURL(url);
            urls.delete(id);
            notify("项目已移入回收站，保留 30 天");
            if (alive) {
              render();
              host.querySelector<HTMLInputElement>("#collection-search")?.focus();
            }
          } catch (e) {
            if (alive && b.isConnected) {
              b.removeAttribute("disabled");
              b.removeAttribute("aria-busy");
              b.dataset.state = "error";
              b.focus();
            }
            notify(String(e));
          }
        } else {
          b.removeAttribute("disabled");
          b.removeAttribute("aria-busy");
          b.dataset.state = "ready";
          b.focus();
        }
      } else if (b.hasAttribute("data-empty")) {
        if (qIsEmpty()) actions.create();
        else {
          $<HTMLInputElement>("#collection-search", host).value = "";
          $<HTMLInputElement>("#only-favorites", host).checked = false;
          category = "全部";
          host
            .querySelectorAll("[data-category]")
            .forEach((el) =>
              el.setAttribute(
                "aria-pressed",
                String((el as HTMLElement).dataset.category === "全部"),
              ),
            );
          if (kind === "projects") void load();
          else render();
        }
      }
    },
    { signal: abort.signal },
  );
  const qIsEmpty = () =>
    !$<HTMLInputElement>("#collection-search", host).value &&
    !$<HTMLInputElement>("#only-favorites", host).checked &&
    category === "全部";
  $("#collection-new", host).addEventListener("click", actions.create, {
    signal: abort.signal,
  });
  $("#collection-search", host).addEventListener(
    "input",
    () => (kind === "projects" ? void load() : render()),
    {
      signal: abort.signal,
    },
  );
  $("#only-favorites", host).addEventListener(
    "change",
    () => (kind === "projects" ? void load() : render()),
    {
      signal: abort.signal,
    },
  );
  if (kind === "projects") void load();
  else {render();requestAnimationFrame(()=>{if(alive)window.scrollTo({top:viewState?.scrollY??0});});}
  exampleColors ??= sampleImageColors("/fusion/source.jpg").catch(() => [
    ...NEUTRAL_PALETTE,
  ]);
  void exampleColors.then((colors) => {
    emptyColors = colors;
    if (alive) {
      const mark = content.querySelector(".empty-color-mark");
      if (mark)
        mark.outerHTML = swatches(colors, "empty-color-mark", "example");
    }
  });
  return () => {
    if(viewState)Object.assign(viewState,{query:$<HTMLInputElement>("#collection-search",host).value,onlyFavorites:$<HTMLInputElement>("#only-favorites",host).checked,category,loaded:offset,scrollY:window.scrollY});
    alive = false;
    closeDetail?.();
    abort.abort();
    const covers=[...content.querySelectorAll<HTMLElement>(".project-cover,.archive-card")];
    void cardMaterial.then(m=>{for(const cover of covers)m.releaseCardMaterial(cover);});
    urls.forEach((url) => URL.revokeObjectURL(url));
  };
}
