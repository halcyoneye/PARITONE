import { $, notify, escapeHtml, confirmAction } from "./dom";
import { UserPreferences, type Preferences } from "./preferences";
import { fixedZoomSteps, normalizeInterfaceZoom } from "./interface-zoom";
import { ACCENT_PALETTES, COMMON_PALETTE_COUNT, DEFAULT_ACCENT_PALETTE, accentPalette, isAccentPalette } from "./accent-palettes.ts";
import { controlIcon } from "./control-icons";
import { version as productVersion } from "../../package.json";
import "./settings-accent.css";
import {
  usageTotal,
  storageBreakdown,
  trashProjects,
  restoreProject,
  permanentlyDelete,
  formatBytes,
} from "./projects";
export function mountSettings(
  host: HTMLElement,
  prefs: UserPreferences,
  changed: () => void,
  keepMedia: () => string[] = () => [],
) {
  const abort = new AbortController();
  let alive = true;
  host.innerHTML = `<section class="settings page"><div class="page-heading"><div><span class="eyebrow">YOUR SPACE / YOUR PACE</span><h1 class="task-title">偏好设置</h1><div class="editorial-title" aria-hidden="true">Make it <em>yours.</em></div><p>偏好设置 · 舒适地感受色彩</p></div></div><div class="settings-grid"><section class="settings-panel"><span class="eyebrow">01 / APPEARANCE</span><h2>外观与动效</h2><label class="setting-row"><span><strong>界面主题</strong><small>照片保留原始显示，不应用界面主题滤镜</small></span><select id="theme" aria-label="界面主题"><option value="light">浅色工作室</option><option value="dark">深色工作室</option></select></label><label class="setting-row"><span><strong>减少动态效果</strong><small>停止持续动画，页面切换直接呈现</small></span><input type="checkbox" id="reduced"></label><label class="setting-row"><span><strong>三维画质</strong><small>只影响三维画面，不降低照片或文字清晰度</small></span><select id="quality" aria-label="三维画质"><option value="low">轻量</option><option value="medium">均衡</option><option value="high">精细</option></select></label><label class="setting-row"><span><strong>首页动画帧率</strong><small>30 帧可降低持续渲染开销</small></span><select id="frame-rate" aria-label="动画帧率"><option value="60">60 帧</option><option value="30">30 帧</option></select></label></section><section class="settings-panel"><span class="eyebrow">02 / SOUND</span><h2>声音与氛围</h2><label class="setting-row"><span><strong>操作音效</strong><small>轻柔的按钮反馈</small></span><input type="checkbox" id="sound"></label><label class="setting-row"><span><strong>背景音乐</strong><small>暗流 · 随创作流动</small></span><input type="checkbox" id="music"></label><label class="setting-row"><span><strong>音乐音量</strong></span><input type="range" id="music-volume" min="0" max="100" aria-label="音乐音量"></label></section><section class="settings-panel storage-panel"><span class="eyebrow">03 / LOCAL LIBRARY</span><h2>本地项目库</h2><p id="usage">正在读取存储用量…</p><p>完整项目包含照片、色彩方案和预览。轻量项目只保存方案与预览。项目保存在这台电脑中。</p><div id="storage-details"></div><p id="cache-usage"></p><button class="text" id="cache-clear">清理闲置处理缓存</button><div class="storage-recovery"><h3>回收站 · 保留 30 天</h3><ul id="trash-list"></ul></div><p class="settings-note">快捷键：Ctrl + N 新建 · Ctrl + S 保存 · Ctrl + K 搜索 · Esc 返回</p></section></div></section>`;
  const versionNote = document.createElement("p");
  versionNote.className = "settings-note";
  versionNote.textContent = `PARITONE ${productVersion}`;
  $(".storage-panel", host).append(versionNote);
  if (window.paritoneDesktopHost?.setInterfaceZoom) {
    const zoomRow = document.createElement("label");
    zoomRow.className = "setting-row";
    zoomRow.innerHTML = `<span><strong>界面缩放</strong><output id="interface-zoom-current"></output></span><select id="interface-zoom"><option value="auto">自动适应</option>${fixedZoomSteps.map((step) => `<option value="${step}">${step}%</option>`).join("")}</select>`;
    $("#theme", host).closest(".setting-row")?.after(zoomRow);
    const select = $<HTMLSelectElement>("#interface-zoom", zoomRow);
    const actual = document.documentElement.dataset.interfaceZoom;
    if (actual) $<HTMLOutputElement>("#interface-zoom-current", zoomRow).value = `当前 ${actual}%`;
    select.value = String(prefs.values.interfaceZoom);
    select.addEventListener("change", () => {
      update({ interfaceZoom: normalizeInterfaceZoom(Number(select.value)) });
      select.value = String(prefs.values.interfaceZoom);
    }, { signal: abort.signal });
  }
  const sourceRow = document.createElement('label');
  sourceRow.className = 'setting-row';
  sourceRow.innerHTML = '<span><strong>首页展示我的项目照片</strong><small>默认展示示例摄影。开启后展示最近的本机项目，无项目时仍显示示例摄影。仅影响首页，项目库始终可用。</small></span><input type="checkbox" id="home-project-photos">';
  $("#frame-rate", host).closest('.setting-row')!.after(sourceRow);
  $<HTMLInputElement>("#home-project-photos", host).checked = prefs.values.homeProjectPhotos;
  $("#home-project-photos", host).addEventListener('change', () => update({homeProjectPhotos: $<HTMLInputElement>("#home-project-photos", host).checked}), {signal: abort.signal});
  $<HTMLSelectElement>("#theme", host).value = prefs.values.colorTheme;
  const accents = document.createElement("fieldset");
  accents.className = "accent-picker";
  const swatch = ([id, name, light, dark]: (typeof ACCENT_PALETTES)[number]) =>
    `<label class="accent-option" style="--swatch-light:${light[0]};--swatch-light-glass:${light[2]};--swatch-dark:${dark[0]};--swatch-dark-glass:${dark[2]}">
      <input type="radio" name="accent-palette" value="${id}">
      <span class="accent-tile"><span class="accent-chip" aria-hidden="true"></span><span>${name}</span><span class="accent-check" aria-hidden="true">${controlIcon("check", true)}</span></span>
    </label>`;
  accents.innerHTML = `<legend>界面强调色</legend>
    <div class="accent-grid">${ACCENT_PALETTES.slice(0, COMMON_PALETTE_COUNT).map(swatch).join("")}</div>
    <details class="accent-more"><summary>更多配色</summary>
      <div class="accent-grid">${ACCENT_PALETTES.slice(COMMON_PALETTE_COUNT).map(swatch).join("")}</div>
    </details>
    <div class="accent-footer"><span class="accent-current" role="status"></span><button type="button" id="accent-reset" class="text">恢复默认</button></div>`;
  $("#theme", host).closest(".setting-row")!.after(accents);
  const more = $<HTMLDetailsElement>(".accent-more", accents);
  const accentRadios = [...accents.querySelectorAll<HTMLInputElement>('input[name="accent-palette"]')];
  function syncAccentSelection() {
    for (const radio of accentRadios) radio.checked = radio.value === prefs.values.accentPalette;
    const current = $(".accent-current", accents);
    const label = `当前：${accentPalette(prefs.values.accentPalette)[1]}`;
    if (current.textContent !== label) current.textContent = label;
  }
  syncAccentSelection();
  more.open = more.querySelector("input:checked") !== null;
  accents.addEventListener("change", (event) => {
    const radio = event.target;
    if (!(radio instanceof HTMLInputElement) || !radio.checked || !isAccentPalette(radio.value)) return;
    update({ accentPalette: radio.value });
    syncAccentSelection();
  }, { signal: abort.signal });
  $("#accent-reset", accents).addEventListener("click", () => {
    if (prefs.values.accentPalette === DEFAULT_ACCENT_PALETTE) return;
    update({ accentPalette: DEFAULT_ACCENT_PALETTE });
    syncAccentSelection();
  }, { signal: abort.signal });
  $<HTMLSelectElement>("#quality", host).value = prefs.values.quality;
  for (const key of ["reduced", "sound", "music"] as const)
    $<HTMLInputElement>("#" + key, host).checked = prefs.values[key];
  $<HTMLInputElement>("#music-volume", host).value = String(
    Math.round(Number(prefs.values.musicVolume ?? 0.25) * 100),
  );
  function update(patch: Partial<Preferences>) {
    try {
      prefs.update(patch);
      changed();
    } catch (e) {
      notify("设置未能保存：" + String(e));
    }
  }
  for (const key of ["reduced", "sound", "music"] as const)
    $("#" + key, host).addEventListener(
      "change",
      () => update({ [key]: $<HTMLInputElement>("#" + key, host).checked }),
      { signal: abort.signal },
    );
  $("#theme", host).addEventListener(
    "change",
    () =>
      update({
        colorTheme: $<HTMLSelectElement>("#theme", host).value as
          "light" | "dark",
      }),
    { signal: abort.signal },
  );
  $("#quality", host).addEventListener(
    "change",
    () =>
      update({
        quality: $<HTMLSelectElement>("#quality", host).value as
          "low" | "medium" | "high",
      }),
    { signal: abort.signal },
  );
  $("#music-volume", host).addEventListener(
    "input",
    () =>
      update({
        musicVolume: +$<HTMLInputElement>("#music-volume", host).value / 100,
      }),
    { signal: abort.signal },
  );
  $<HTMLSelectElement>("#frame-rate", host).value = String(
    prefs.values.frameRate,
  );
  $("#frame-rate", host).addEventListener(
    "change",
    () =>
      update({
        frameRate: +$<HTMLSelectElement>("#frame-rate", host).value as 30 | 60,
      }),
    { signal: abort.signal },
  );
  $("#cache-clear", host).addEventListener(
    "click",
    async () => {
      try {
        await window.paritoneDesktopHost?.image?.({
          action: "cache-clear",
          keep: keepMedia(),
        });
        await refresh();
      } catch (e) {
        notify(String(e));
      }
    },
    { signal: abort.signal },
  );
  async function refresh() {
    try {
      const native = window.paritoneDesktopHost?.image;
      if (native) {
        const cache = await native({ action: "cache-usage" });
        if (alive)
          $("#cache-usage", host).textContent =
            `处理缓存 ${formatBytes(cache.bytes)} · ${cache.count} 个批处理记录${cache.error ? " · " + cache.error : ""}`;
      } else $("#cache-clear", host).hidden = true;
      const [u, b, trash] = await Promise.all([
        usageTotal(),
        storageBreakdown(),
        trashProjects(),
      ]);
      if (!alive) return;
      $("#usage", host).textContent =
        `${u.count} 个项目 · ${formatBytes(u.bytes)}`;
      $("#storage-details", host).textContent =
        `共享原照片 ${formatBytes(b.assets)} · 项目预览 ${formatBytes(b.previews)} · 恢复草稿 ${b.drafts} 份 · 回收站 ${b.trash} 项`;
      $("#trash-list", host).innerHTML = trash.length
        ? trash
            .map(
              (t) =>
                `<li><div class="recovery-info"><strong>${escapeHtml(t.project.name)}</strong><small>删除于 ${new Date(t.deletedAt).toLocaleDateString()}</small></div><div class="recovery-actions"><button class="text" data-restore="${escapeHtml(t.id)}">恢复</button><button class="text danger" data-purge="${escapeHtml(t.id)}">彻底删除</button></div></li>`,
            )
            .join("")
        : "<li>回收站为空</li>";
    } catch (e) {
      if (alive) $("#usage", host).textContent = String(e);
    }
  }
  $("#trash-list", host).addEventListener(
    "click",
    async (ev) => {
      const b = (ev.target as Element).closest<HTMLElement>("button");
      if (!b) return;
      try {
        if (b.dataset.restore) await restoreProject(b.dataset.restore);
        if (b.dataset.purge) {
          const answer = await confirmAction(
            "彻底删除项目？",
            "项目和未被其他项目使用的照片将永久移除。",
            [
              { key: "cancel", label: "保留" },
              { key: "delete", label: "彻底删除" },
            ],
          );
          if (answer !== "delete") return;
          await permanentlyDelete(b.dataset.purge);
        }
        await refresh();
      } catch (e) {
        notify(String(e));
      }
    },
    { signal: abort.signal },
  );
  void refresh();
  return () => {
    alive = false;
    abort.abort();
  };
}
