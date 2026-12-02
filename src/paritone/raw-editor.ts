import type { MatchSession, Slot } from "./session.ts";
import type { RawSettings } from "../core/raw-types.ts";
import { controlIcon } from "./control-icons.ts";
import { confirmAction } from "./dom.ts";
import { rawErrorMessage } from "../core/raw-errors.ts";
import "./raw-editor.css";

const defaults: RawSettings = {
  whiteBalance: "as-shot",
  exposure: 0,
  temperature: 0,
  tint: 0,
  highlights: 0,
  shadows: 0,
};
export function openRawEditor(
  host: HTMLElement,
  session: MatchSession,
  slot: Slot,
  trigger: HTMLElement,
) {
  if (!session.state[slot]?.raw) return;
  const dialog = document.createElement("dialog");
  dialog.className = "recipe-dialog raw-editor";
  dialog.setAttribute("aria-labelledby", "raw-title");
  dialog.innerHTML = `<header class="detail-head"><h2 id="raw-title">${slot === "source" ? "原图" : "参考图"} · RAW 显影</h2><button class="close-button" aria-label="关闭 RAW 显影">${controlIcon("close", true)}</button></header><div class="dialog-content"><img class="raw-preview" alt="当前 RAW 显影预览"><p class="raw-camera"></p><fieldset><legend>基础显影</legend><label>白平衡<select data-setting="whiteBalance" aria-label="RAW 白平衡"><option value="as-shot">拍摄时</option><option value="auto">自动</option></select></label><div class="raw-fields"></div></fieldset><p>冷暖、色调是相对于所选白平衡的偏移值，不是开尔文色温。</p><p class="raw-status" role="status" aria-live="polite"></p><div class="raw-actions"><button class="pill accent" data-apply>应用显影 ${controlIcon("check", true)}</button><button class="pill secondary" data-reset>恢复默认显影</button><button class="text" data-cancel>取消当前显影</button></div><details><summary>显影信息与提示</summary><pre class="raw-warnings"></pre><button class="text" data-update>使用当前版本重新显影</button><p>升级显影组件后，可主动更新。重新显影可能改变颜色，现有仿色需要重新生成。</p></details><p>Cube 不包含 RAW 显影设置。需要复用相同底图时，请导出“仅 RAW 显影”的 TIFF。</p></div>`;
  const q = <T extends HTMLElement>(s: string) => dialog.querySelector<T>(s)!;
  const body = q(".dialog-content");
  const previewPanel = document.createElement("div");
  previewPanel.className = "raw-preview-panel";
  previewPanel.append(q(".raw-preview"), q(".raw-camera"));
  const controls = document.createElement("section");
  controls.className = "raw-controls";
  controls.setAttribute("aria-label", "显影参数与说明");
  controls.append(...body.childNodes);
  body.append(previewPanel, controls);
  const fields: [
    keyof Omit<RawSettings, "whiteBalance">,
    string,
    number,
    number,
  ][] = [
    ["exposure", "曝光（EV）", 5, 0.1],
    ["temperature", "冷暖", 100, 1],
    ["tint", "色调", 100, 1],
    ["highlights", "高光", 100, 1],
    ["shadows", "阴影", 100, 1],
  ];
  for (const [key, label, limit, step] of fields) {
    const row = document.createElement("label");
    row.className = "raw-field";
    row.innerHTML = `<span>${label}</span><input type="range" data-setting="${key}" min="${-limit}" max="${limit}" step="${step}" aria-label="RAW ${label}"><input type="number" data-number="${key}" min="${-limit}" max="${limit}" step="${step}" aria-label="RAW ${label}数值">`;
    q(".raw-fields").append(row);
  }
  let applied = structuredClone(session.state[slot]!.raw!.settings);
  let desired = structuredClone(applied), timer = 0, pending = "", draftUrl = "";
  let alive = true, committing = false, confirming = false, cancelled = false;
  let status = "显影预览已就绪";
  const dirty = () => JSON.stringify(desired) !== JSON.stringify(applied);
  function show() {
    const photo = session.state[slot];
    if (!alive || !photo?.raw) return;
    const img = q<HTMLImageElement>(".raw-preview");
    const url = draftUrl || photo.url;
    if (img.src !== url) img.src = url;
    q(".raw-status").textContent = status;
    q<HTMLFieldSetElement>("fieldset").disabled = committing;
    q<HTMLButtonElement>("[data-apply]").disabled = committing || !dirty();
    q<HTMLButtonElement>("[data-reset]").disabled = committing;
    q<HTMLButtonElement>("[data-cancel]").disabled = !(committing && !cancelled) && !pending && !timer;
    q<HTMLButtonElement>("[data-update]").disabled = committing || dirty();
  }
  function cancelPreview() {
    clearTimeout(timer);
    timer = 0;
    const requestId = pending;
    pending = "";
    if (requestId) void window.paritoneDesktopHost?.image?.({ action: "cancel", requestId }).catch(() => {});
  }
  function clearDraftImage() {
    if (draftUrl) URL.revokeObjectURL(draftUrl);
    draftUrl = "";
  }
  function sync(settings: RawSettings) {
    q<HTMLSelectElement>('[data-setting="whiteBalance"]').value =
      settings.whiteBalance;
    for (const [key] of fields) {
      q<HTMLInputElement>(`[data-setting="${key}"]`).value = String(
        settings[key],
      );
      q<HTMLInputElement>(`[data-number="${key}"]`).value = String(
        settings[key],
      );
    }
  }
  sync(desired);
  async function preview() {
    timer = 0;
    if (!alive || committing || !dirty()) return;
    const requestId = pending = crypto.randomUUID();
    status = "正在显影预览…";
    show();
    try {
      const blob = await session.previewRaw(slot, { ...desired }, requestId);
      if (!alive || pending !== requestId) return;
      const url = URL.createObjectURL(blob);
      const probe = new Image();
      probe.src = url;
      try { await probe.decode(); }
      catch (error) { URL.revokeObjectURL(url); throw error; }
      if (!alive || pending !== requestId) { URL.revokeObjectURL(url); return; }
      clearDraftImage();
      draftUrl = url;
      status = "预览已更新，尚未应用";
    } catch (error) {
      if (alive && pending === requestId) status = rawErrorMessage(error) ?? String(error);
    } finally {
      if (alive && pending === requestId) { pending = ""; show(); }
    }
  }
  function schedulePreview() {
    cancelPreview();
    if (dirty()) {
      status = "等待更新预览…";
      timer = window.setTimeout(() => void preview(), 150);
    } else {
      clearDraftImage();
      status = "显影预览已就绪";
    }
    show();
  }
  async function commit(update = false) {
    if (committing || (!update && !dirty()) || (update && dirty())) return;
    cancelPreview();
    committing = true;
    cancelled = false;
    status = "正在应用全尺寸显影…";
    show();
    try {
      const ok = update ? await session.updateRawComponent(slot) : await session.developRaw(slot, { ...desired });
      if (!alive) return;
      if (ok) {
        applied = { ...session.state[slot]!.raw!.settings };
        desired = { ...applied };
        sync(desired);
        clearDraftImage();
        status = "显影已应用";
      } else status = cancelled ? "已取消显影，保留上一次画面。" : session.state.error || "显影未应用，可重试";
    } catch (error) {
      status = rawErrorMessage(error) ?? String(error);
    } finally {
      committing = false;
      show();
    }
  }
  dialog.addEventListener("input", (ev) => {
    const input = ev.target as HTMLInputElement;
    const key = (input.dataset.setting ??
      input.dataset.number) as keyof RawSettings;
    if (!key) return;
    if (key === "whiteBalance")
      desired.whiteBalance = input.value as RawSettings["whiteBalance"];
    else {
      if (!input.validity.valid || input.value === "") return;
      desired[key] = Number(input.value);
      const other = q<HTMLInputElement>(
        input.dataset.number
          ? `[data-setting="${key}"]`
          : `[data-number="${key}"]`,
      );
      other.value = input.value;
    }
    schedulePreview();
  });
  q("[data-reset]").onclick = () => {
    desired = { ...defaults };
    sync(desired);
    schedulePreview();
  };
  q("[data-apply]").onclick = () => void commit();
  q("[data-cancel]").onclick = () => {
    cancelPreview();
    if (committing) { cancelled = true; session.cancel(); }
    status = "已取消显影，保留上一次画面。";
    show();
  };
  q("[data-update]").onclick = () => void commit(true);
  async function requestClose() {
    if (committing || confirming) return;
    if (!dirty()) { dialog.close(); return; }
    confirming = true;
    try {
      const result = await confirmAction("放弃未应用的显影？", "已应用的照片和参数不会改变。", [
        { key: "keep", label: "继续编辑", autofocus: true },
        { key: "discard", label: "放弃改动", emphasis: "danger" },
      ]);
      if (alive && result === "discard") dialog.close();
    } finally { confirming = false; }
  }
  q(".close-button").onclick = () => void requestClose();
  dialog.addEventListener("cancel", (event) => { event.preventDefault(); void requestClose(); });
  const off = session.subscribe((s) => {
    const photo = s[slot];
    if (!photo?.raw) {
      dialog.close();
      return;
    }
    q(".raw-camera").textContent = [
      photo.raw.metadata.make,
      photo.raw.metadata.model,
      `${photo.width} × ${photo.height} · 16 位 sRGB`,
    ]
      .filter(Boolean)
      .join(" · ");
    q(".raw-warnings").textContent =
      photo.raw.warnings.join("\n") || "无额外提示";
    show();
  });
  dialog.addEventListener(
    "close",
    () => {
      alive = false;
      cancelPreview();
      clearDraftImage();
      if (committing) session.cancel();
      off();
      dialog.remove();
      if (trigger.isConnected) trigger.focus();
    },
    { once: true },
  );
  host.append(dialog);
  dialog.showModal();
}
