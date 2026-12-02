import { controlIcon } from "./control-icons";

/** Refresh after programmatic value changes as well as native input events. */
export function syncControlField(input: HTMLInputElement) {
  if (input.type === "range") {
    const min = Number(input.min || 0), max = Number(input.max || 100);
    const progress = max > min ? Math.max(0, Math.min(100, (input.valueAsNumber - min) * 100 / (max - min))) : 0;
    input.style.setProperty("--control-progress", progress + "%");
  }
  if (input.type === "number" && input.parentElement?.classList.contains("number-control")) {
    input.parentElement.querySelectorAll<HTMLButtonElement>("[data-control-step]").forEach(button => {
      const limit = button.dataset.controlStep === "1" ? input.max : input.min;
      const atLimit = limit !== "" && Number.isFinite(input.valueAsNumber) &&
        (button.dataset.controlStep === "1" ? input.valueAsNumber >= Number(limit) : input.valueAsNumber <= Number(limit));
      const disabled = input.disabled || input.readOnly || atLimit;
      if (button.disabled !== disabled) button.disabled = disabled;
    });
  }
}

export function prepareControlFields(root: ParentNode) {
  const inputs = [...root.querySelectorAll<HTMLInputElement>('input[type="range"],input[type="number"]')];
  if (root instanceof HTMLInputElement) inputs.unshift(root);
  for (const input of inputs) {
    if (input.type === "number" && !input.parentElement?.classList.contains("number-control")) {
      const label = input.getAttribute("aria-label") || input.labels?.[0]?.textContent?.trim() || "数值";
      const wrapper = document.createElement("span");
      wrapper.className = "number-control";
      input.before(wrapper);
      wrapper.append(input);
      const tools = document.createElement("span");
      tools.className = "number-tools";
      for (const [step, name, icon] of [[1, "增加", "plus"], [-1, "减少", "minus"]] as const) {
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.controlStep = String(step);
        button.dataset.glassVariant = "text";
        button.setAttribute("aria-label", name + label);
        button.innerHTML = controlIcon(icon);
        tools.append(button);
      }
      wrapper.append(tools);
    }
    syncControlField(input);
  }
}

export function stepControlField(event: Event) {
  const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>("[data-control-step]") : null;
  const input = button?.closest(".number-control")?.querySelector<HTMLInputElement>('input[type="number"]');
  if (!input || !button || button.disabled || input.disabled || input.readOnly) return;
  event.preventDefault();
  const before = input.value;
  if (button.dataset.controlStep === "1") input.stepUp(); else input.stepDown();
  if (before !== input.value) {
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }
  input.focus({ preventScroll: true });
}
