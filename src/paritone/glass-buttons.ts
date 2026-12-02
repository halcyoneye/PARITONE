import "./glass-buttons.css";
import { glassRole, GLASS_VARIANTS, type GlassVariant } from "./glass-button-roles";
import { prepareControlFields, syncControlField, stepControlField } from "./control-fields";
import { prepareYzrtGlass, trackYzrtGlassLight } from "./yzrt-glass";

type Entry = {
  source: HTMLSpanElement;
  signature: string;
  autoLabel: boolean;
  generatedLabel: string;
  role: GlassVariant;
};
const entries = new Map<HTMLButtonElement, Entry>();
const roots = new Map<HTMLElement, () => void>();
let changes = 0;
const primaryRoles: readonly GlassVariant[] = GLASS_VARIANTS.slice(0, 3);

function applyRole(
  button: HTMLButtonElement,
  entry: Entry,
  role: GlassVariant,
) {
  entry.role = role;
  entry.signature = "";
  button.classList.add("gb");
  button.classList.toggle(
    "gb-primary",
    primaryRoles.includes(role),
  );
  for (const variant of primaryRoles)
    button.classList.toggle("gb-" + variant, role === variant);
  button.dataset.glassRole = role;
}

function undecorate(button: HTMLButtonElement, entry: Entry) {
  if (entry.source.parentElement === button)
    entry.source.replaceWith(...entry.source.childNodes);
  button.classList.remove(
    "gb",
    "gb-primary",
    "gb-core",
    "gb-tide-glass",
    "gb-merge",
  );
  if (
    entry.autoLabel &&
    button.getAttribute("aria-label") === entry.generatedLabel
  )
    button.removeAttribute("aria-label");
  for (const key of ["glassRole", "glassOptics", "glassKey"])
    delete button.dataset[key];
  entries.delete(button);
}

function render(button: HTMLButtonElement, entry: Entry) {
  if (
    entry.autoLabel &&
    entry.generatedLabel &&
    button.getAttribute("aria-label") !== entry.generatedLabel
  )
    entry.autoLabel = false;
  const busy = button.getAttribute("aria-busy") === "true";
  const signature = entry.source.innerHTML + ":" + busy;
  if (signature === entry.signature) return;
  entry.signature = signature;
  const label = entry.source.textContent?.replace(/\s+/g, " ").trim() || "";
  if (entry.autoLabel) {
    entry.generatedLabel = label;
    if (button.getAttribute("aria-label") !== label)
      button.setAttribute("aria-label", label);
  }
  changes++;
}

function decorate(button: HTMLButtonElement) {
  if (button.parentElement instanceof HTMLSelectElement) return;
  const previous = entries.get(button);
  if (button.matches(".app-header .brand, .desktop-caption button:not(.caption-new)")) {
    if (previous) undecorate(button, previous);
    return;
  }
  const role = glassRole(button);
  if (role === "surface") {
    if (previous) undecorate(button, previous);
    button.dataset.glassRole = role;
    return;
  }
  if (previous?.source.parentElement === button) {
    const extras = [...button.childNodes].filter((n) => n !== previous.source &&
      !(n instanceof Element && n.matches('.yzrt-glass-shell')));
    if (extras.length) previous.source.append(...extras);
    if (previous.role !== role) applyRole(button, previous, role);
    render(button, previous);
    return;
  }
  // Retire the previous controller without replacing the actual business button.
  const legacy = button.querySelector<HTMLElement>(
    ":scope > .pulse-roll-source",
  );
  const legacyNodes = legacy ? Array.from(legacy.childNodes) : null;
  button.querySelector(":scope > .button-cube")?.remove();
  if (legacyNodes) {
    legacy?.remove();
    button.append(...legacyNodes);
  }
  button.classList.remove(
    "pulse-roll-button",
    "pulse-roll-primary",
    "roll-button",
  );
  delete button.dataset.pulseRoll;
  const source = document.createElement("span");
  source.className = "gb-source";
  for (const child of [...button.childNodes]) {
    if (!(child instanceof Element && child.matches('.yzrt-glass-shell'))) source.append(child);
  }
  button.append(source);
  const entry: Entry = {
    source,
    signature: "",
    autoLabel:
      previous?.autoLabel ??
      (!button.hasAttribute("aria-label") ||
        button.dataset.pulseRollAutoLabel === "true"),
    generatedLabel: previous?.generatedLabel ?? "",
    role,
  };
  entries.set(button, entry);
  applyRole(button, entry, role);
  render(button, entry);
}

/** One delegated controller per window. Native nodes and events remain owned by the application. */
export function installGlassButtons(root: HTMLElement = document.body) {
  const existing = roots.get(root);
  if (existing) return existing;
  // An inline guide may share the main window's controller. Its render disposer must not remove that controller.
  for (const ancestor of roots.keys())
    if (ancestor.contains(root)) return () => {};
  const scan = (node: ParentNode) => {
    prepareControlFields(node);
    if (node instanceof HTMLButtonElement) decorate(node);
    node.querySelectorAll<HTMLButtonElement>("button").forEach(decorate);
    prepareYzrtGlass(node);
  };
  scan(root);
  const light = trackYzrtGlassLight(root);
  const press = (event: KeyboardEvent) => {
    if (event.key !== " " && event.key !== "Enter") return;
    const b = event.target;
    if (b instanceof HTMLButtonElement && b.classList.contains("gb"))
      b.dataset.glassKey = String(event.type === "keydown");
  };
  root.addEventListener("keydown", press);
  root.addEventListener("keyup", press);
  const input = (event: Event) => {
    if (event.target instanceof HTMLInputElement) syncControlField(event.target);
  };
  root.addEventListener("input", input);
  root.addEventListener("click", stepControlField);
  const release = () => {
    root
      .querySelectorAll('[data-glass-key="true"]')
      .forEach((b) => b.removeAttribute("data-glass-key"));
  };
  window.addEventListener("blur", release);
  root.addEventListener("focusout", release);
  const observer = new MutationObserver((records) => {
    const dirty = new Set<HTMLButtonElement>();
    for (const record of records) {
      const target =
        record.target instanceof Element
          ? record.target
          : record.target.parentElement;
      if (target?.closest('.yzrt-glass-scope,.yzrt-picker-face') ||
          (record.type === 'childList' && !record.removedNodes.length && record.addedNodes.length &&
            Array.from(record.addedNodes).every(node => node instanceof Element &&
              node.matches('.yzrt-glass-shell,.yzrt-picker-face')))) continue;
      if (target instanceof HTMLInputElement) syncControlField(target);
      const button = target?.closest<HTMLButtonElement>("button");
      if (button) dirty.add(button);
      if (record.type === "childList")
        record.addedNodes.forEach((n) => {
          if (
            n instanceof HTMLElement &&
            !n.closest(".gb-source,.yzrt-glass-scope,.yzrt-picker-face")
          )
            scan(n);
        });
    }
    dirty.forEach((b) => {
      if (b.isConnected) {
        decorate(b);
        prepareYzrtGlass(b);
      }
    });
    for (const [button, entry] of entries)
      if (!button.isConnected) undecorate(button, entry);
    light.prune();
  });
  observer.observe(root, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: [
      "disabled",
      "readonly",
      "min",
      "max",
      "step",
      "aria-busy",
      "aria-disabled",
      "aria-label",
      "aria-pressed",
      "aria-selected",
      "data-state",
      "data-glass-variant",
    ],
  });
  const dispose = () => {
    observer.disconnect();
    light.dispose();
    root.removeEventListener("keydown", press);
    root.removeEventListener("keyup", press);
    root.removeEventListener("input", input);
    root.removeEventListener("click", stepControlField);
    root.removeEventListener("focusout", release);
    window.removeEventListener("blur", release);
    for (const [b, e] of entries) if (root.contains(b)) undecorate(b, e);
    roots.delete(root);
  };
  roots.set(root, dispose);
  return dispose;
}

export function glassButtonStats() {
  return {
    buttons: entries.size,
    roots: roots.size,
    labelUpdates: changes,
    legacy: document.querySelectorAll(".button-cube,.pulse-roll-button").length,
    roles: Object.fromEntries(
      GLASS_VARIANTS.map((r) => [
        r,
        document.querySelectorAll(`[data-glass-role="${r}"]`).length,
      ]),
    ),
  };
}
