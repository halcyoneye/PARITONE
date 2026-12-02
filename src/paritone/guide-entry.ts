import "./style.css";
import "./brand-foundation.css";
import "./brand-controls.css";
import "./brand-identity.css";
import "./distill-theme.css";
import "./glass-buttons.css";
import { PREFERENCES_KEY, UserPreferences } from "./preferences.ts";

// Both windows share the existing preferences storage; no second settings writer.
new UserPreferences();
window.addEventListener("storage", (event) => {
  if (event.storageArea === localStorage && (event.key === PREFERENCES_KEY || event.key === null)) {
    new UserPreferences();
  }
});
import "../core/desktop.ts";
import { mountOperationGuide } from "./operation-guide-view.ts";
import type { GuideSnapshot } from "../core/ps-guide/protocol.ts";
const bridge = window.paritoneDesktopHost?.guide,
  host = document.querySelector<HTMLElement>("#guide-root")!;
if (!bridge) {
  host.textContent = "请从 PARITONE 工作区打开 图层操作指南。";
} else {
  let snapshot: GuideSnapshot | null = null;
  const listeners = new Set<(s: GuideSnapshot) => void>();
  const accept = (s: GuideSnapshot) => {
    snapshot = s;
    listeners.forEach((f) => f(s));
  };
  bridge.onSnapshot(accept);
  const view = mountOperationGuide(host, {
    subscribe: (fn) => {
      listeners.add(fn);
      if (snapshot) fn(snapshot);
      return () => {
        listeners.delete(fn);
      };
    },
    send: (e) => bridge.command(e),
    pin: (value) => bridge.pin(value),
    back: () => void bridge.back?.(),
  });
  bridge.onCapture?.(() => view.capture());
  void bridge.getSnapshot().then((s) => {
    if (s) accept(s);
  });
}
