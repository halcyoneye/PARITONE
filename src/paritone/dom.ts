export const escapeHtml = (value: unknown) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
export const $ = <T extends Element = HTMLElement>(
  selector: string,
  root: ParentNode = document,
) => {
  const node = root.querySelector<T>(selector);
  if (!node) throw new Error(`Missing UI node ${selector}`);
  return node;
};
export function downloadText(text: string, name: string) {
  const url = URL.createObjectURL(
    new Blob([text], { type: "text/plain;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return url;
}
export function notify(text: string) {
  const node = $("#notice");
  node.textContent = text;
  node.classList.add("visible");
  clearTimeout(timer);
  timer = window.setTimeout(() => node.classList.remove("visible"), 3500);
}
let timer = 0;
export async function confirmAction(
  title: string,
  description: string,
  actions: { key: string; label: string; autofocus?: boolean; emphasis?: "core" | "ordinary" | "danger" }[],
): Promise<string> {
  const dialog = document.createElement("dialog");
  dialog.className = "confirm-dialog";
  dialog.setAttribute("aria-label", title);
  dialog.innerHTML = `<form method="dialog"><span class="eyebrow">PARITONE / A MOMENT</span><h2>${escapeHtml(title)}</h2><p>${escapeHtml(description)}</p><div class="confirm-actions">${actions.map((a) => `<button class="pill${a.key === "delete" ? " danger" : ""}" data-glass-variant="${a.emphasis ?? (a.key === "delete" ? "danger" : "ordinary")}"${a.autofocus ? " autofocus" : ""} value="${escapeHtml(a.key)}">${escapeHtml(a.label)}</button>`).join("")}</div></form>`;
  const returnFocus =
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
  document.body.append(dialog);
  dialog.showModal();
  return new Promise((resolve) =>
    dialog.addEventListener(
      "close",
      () => {
        const value = dialog.returnValue;
        dialog.remove();
        if (
          returnFocus &&
          returnFocus !== document.body &&
          returnFocus.isConnected &&
          !returnFocus.hasAttribute("disabled")
        ) {
          returnFocus.focus();
        }
        resolve(value);
      },
      { once: true },
    ),
  );
}
