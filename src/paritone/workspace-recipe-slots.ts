import { controlIcon } from "./control-icons";
import { $, notify } from "./dom";
import type { MatchSession, SessionState } from "./session";

const slots = ["A", "B"] as const;
type Slot = (typeof slots)[number];

export function mountRecipeSlots(
  tools: HTMLElement,
  session: MatchSession,
  compute: () => void,
  signal: AbortSignal,
) {
  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.id = "open-recipe-slots";
  trigger.className = "pill compact secondary";
  trigger.setAttribute("popovertarget", "recipe-slots");
  trigger.setAttribute("aria-controls", "recipe-slots");
  trigger.setAttribute("aria-expanded", "false");
  trigger.innerHTML = `配方 A/B ${controlIcon("chevron", true)}`;
  const panel = document.createElement("div");
  panel.id = "recipe-slots";
  panel.setAttribute("popover", "auto");
  panel.setAttribute("role", "group");
  panel.setAttribute("aria-labelledby", trigger.id);
  panel.innerHTML = `<div class="recipe-slot-list">${slots
    .map(
      (name) =>
        `<div class="recipe-slot-row" data-recipe-slot="${name}" role="group" aria-labelledby="recipe-slot-${name}-state"><span class="recipe-slot-state" id="recipe-slot-${name}-state"></span><div class="recipe-slot-actions"><button type="button" class="pill compact secondary" data-slot-action="apply">应用</button><button type="button" class="pill compact secondary" data-slot-action="save"></button></div></div>`,
    )
    .join(
      "",
    )}</div><div class="recipe-slot-confirm" hidden><p id="recipe-slot-question" role="status"></p><div class="recipe-slot-actions"><button type="button" class="pill compact secondary" data-slot-action="cancel">取消</button><button type="button" class="pill compact secondary" data-slot-action="confirm" aria-describedby="recipe-slot-question"></button></div></div>`;
  tools.append(trigger, panel);
  const list = $(".recipe-slot-list", panel);
  const confirmation = $(".recipe-slot-confirm", panel);
  const cancel = $<HTMLButtonElement>('[data-slot-action="cancel"]', panel);
  const confirm = $<HTMLButtonElement>('[data-slot-action="confirm"]', panel);
  const entries = slots.map((name) => {
    const row = $(`[data-recipe-slot="${name}"]`, list);
    const status = $(".recipe-slot-state", row);
    const apply = $<HTMLButtonElement>('[data-slot-action="apply"]', row);
    const save = $<HTMLButtonElement>('[data-slot-action="save"]', row);
    apply.setAttribute("aria-label", `应用配方 ${name}`);
    return { name, status, apply, save };
  });
  let pending: Slot | undefined;
  let projectId = session.state.id;
  let source = session.state.source?.blob;
  let reference = session.state.reference?.blob;
  const sameProjectPhotos = (state: SessionState) =>
    projectId === state.id &&
    source === state.source?.blob &&
    reference === state.reference?.blob;
  const isOpen = () => panel.matches(":popover-open");
  function position() {
    if (!isOpen()) return;
    const anchor = trigger.getBoundingClientRect();
    const { clientWidth: width, clientHeight: height } =
      document.documentElement;
    const margin = 8;
    if (
      !trigger.getClientRects().length ||
      anchor.bottom <= 0 ||
      anchor.top >= height
    ) {
      panel.hidePopover();
      return;
    }
    const right = Math.max(
      margin,
      Math.min(
        width - panel.offsetWidth - margin,
        anchor.right - panel.offsetWidth,
      ),
    );
    const below = height - anchor.bottom - 2 * margin;
    const above = anchor.top - 2 * margin;
    panel.style.maxHeight = "";
    const fitsBelow = below >= panel.offsetHeight || below >= above;
    panel.style.maxHeight = `${Math.max(1, fitsBelow ? below : above)}px`;
    panel.style.left = `${right}px`;
    panel.style.top = `${fitsBelow ? anchor.bottom + margin : anchor.top - panel.offsetHeight - margin}px`;
  }
  function showList() {
    pending = undefined;
    list.hidden = false;
    confirmation.hidden = true;
  }
  function closeAndFocus() {
    if (isOpen()) panel.hidePopover();
    trigger.focus({ preventScroll: true });
  }
  function update(state: SessionState) {
    if (!sameProjectPhotos(state)) {
      projectId = state.id;
      source = state.source?.blob;
      reference = state.reference?.blob;
      if (isOpen()) panel.hidePopover();
      showList();
    }
    for (const { name, status, apply, save } of entries) {
      const saved = session.hasVariant(name);
      status.textContent = `${name} · ${saved ? "已保存" : "未保存"}`;
      apply.disabled = !saved;
      save.textContent = saved ? "覆盖" : "保存当前配方";
      save.setAttribute(
        "aria-label",
        saved ? `覆盖配方 ${name}` : `保存当前配方到 ${name}`,
      );
    }
  }
  function store(name: Slot) {
    const replacing = session.hasVariant(name);
    if (replacing && pending !== name) return;
    session.saveVariant(name);
    closeAndFocus();
    notify(replacing ? `已覆盖配方 ${name}` : `已保存配方 ${name}`);
  }
  for (const { name, apply, save } of entries) {
    apply.addEventListener(
      "click",
      async () => {
        if (!session.hasVariant(name)) return;
        closeAndFocus();
        const project=session.projectToken;
        const outcome=await session.useVariant(name);
        if(signal.aborted || project!==session.projectToken)return;
        if(outcome==='failed'){notify(session.state.error || '配方未应用');return;}
        if(outcome!=='applied')return;
        compute();
        notify(`已应用配方 ${name}`);
      },
      { signal },
    );
    save.addEventListener(
      "click",
      () => {
        if (!session.hasVariant(name)) {
          store(name);
          return;
        }
        pending = name;
        $("#recipe-slot-question", panel).textContent =
          `用当前配方覆盖 ${name}？`;
        confirm.textContent = `确认覆盖 ${name}`;
        list.hidden = true;
        confirmation.hidden = false;
        position();
        cancel.focus();
      },
      { signal },
    );
  }
  function cancelOverwrite() {
    const previous = entries.find((entry) => entry.name === pending);
    showList();
    position();
    previous?.save.focus();
  }
  cancel.addEventListener("click", cancelOverwrite, { signal });
  confirm.addEventListener(
    "click",
    () => {
      if (
        pending &&
        session.hasVariant(pending) &&
        sameProjectPhotos(session.state)
      )
        store(pending);
    },
    { signal },
  );
  panel.addEventListener(
    "beforetoggle",
    (event) => {
      const opening = (event as ToggleEvent).newState === "open";
      trigger.setAttribute("aria-expanded", String(opening));
      if (!opening) showList();
    },
    { signal },
  );
  panel.addEventListener(
    "toggle",
    () => {
      if (!isOpen()) return;
      position();
      const first = entries[0];
      (first.apply.disabled ? first.save : first.apply).focus({
        preventScroll: true,
      });
    },
    { signal },
  );
  panel.addEventListener(
    "keydown",
    (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      if (pending) cancelOverwrite();
      else closeAndFocus();
    },
    { signal },
  );
  window.addEventListener("resize", position, { signal });
  document.addEventListener(
    "scroll",
    (event) => {
      if (event.target !== panel) position();
    },
    { capture: true, signal },
  );
  signal.addEventListener(
    "abort",
    () => {
      if (isOpen()) panel.hidePopover();
    },
    { once: true },
  );
  return { trigger, isOpen, update };
}
