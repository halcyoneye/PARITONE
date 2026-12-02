import profile from "../../desktop/interface-zoom.json";
import type { UserPreferences } from "./preferences";

export const fixedZoomSteps = profile.fixed;
export type InterfaceZoom = "auto" | number;
export type ZoomState = { preference: InterfaceZoom; percent: number };

export function normalizeInterfaceZoom(value: unknown): InterfaceZoom {
  return typeof value === "number" && fixedZoomSteps.includes(value) ? value : "auto";
}

export function bindInterfaceZoom(prefs: UserPreferences) {
  const host = window.paritoneDesktopHost;
  if (!host?.setInterfaceZoom) return;
  const update = () => {
    void host.setInterfaceZoom?.(prefs.values.interfaceZoom).catch((error: unknown) =>
      console.error("Interface zoom could not be applied", error));
  };
  host.onInterfaceZoomIntent?.((value) => {
    try {
      prefs.update({ interfaceZoom: normalizeInterfaceZoom(value) });
      update();
    } catch (error) {
      console.error("Interface zoom preference could not be saved", error);
    }
  });
  host.onInterfaceZoom?.(({ preference, percent }) => {
    const select = document.querySelector<HTMLSelectElement>("#interface-zoom");
    const status = document.querySelector<HTMLOutputElement>("#interface-zoom-current");
    if (select) select.value = String(preference);
    if (status) status.value = `当前 ${percent}%`;
    document.documentElement.dataset.interfaceZoom = String(percent);
  });
  update();
  return update;
}
