import { notify } from "./dom";

/** Only native completion may report a saved file; initiating a link is not success. */
export function downloadWithFeedback(
  button: HTMLButtonElement,
  start: () => string,
  signal: AbortSignal,
) {
  if (button.disabled || signal.aborted) return;
  let url = "", timer = 0;
  const release = () => {
    off?.();
    clearTimeout(timer);
    signal.removeEventListener("abort", release);
  };
  const off = window.paritoneDesktopHost?.onDownload?.((download) => {
    if (download.url !== url) return;
    off?.();
    if (!button.isConnected || signal.aborted) {
      release();
      return;
    }
    button.disabled = false;
    button.removeAttribute("aria-busy");
    button.dataset.state = download.state === "completed" ? "success" : download.state === "interrupted" ? "error" : "ready";
    notify(download.state === "completed" ? "文件已导出" : download.state === "cancelled" ? "已取消导出" : "导出未完成，请检查目标位置后重试");
    if (download.state === "completed") {
      timer = window.setTimeout(() => {
        if (button.isConnected) button.dataset.state = "ready";
        release();
      }, 1200);
    } else release();
  });
  signal.addEventListener("abort", release, { once: true });
  try {
    button.dataset.state = "loading";
    if (off) {
      button.disabled = true;
      button.setAttribute("aria-busy", "true");
    }
    url = start();
    if (!off) {
      release();
      button.dataset.state = "ready";
    }
  } catch (error) {
    release();
    button.disabled = false;
    button.removeAttribute("aria-busy");
    button.dataset.state = "error";
    notify(error instanceof Error ? error.message : String(error));
  }
}
