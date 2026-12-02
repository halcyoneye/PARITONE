const selector = [
  // A card can be a native button for keyboard access without being a visual
  // button. Its visible action chip (read-more / cover-arrow) gets the glass.
  'button:not(select > button, .app-header .brand, .archive-open, .project-cover)', 'select:not([multiple])', 'a.pill',
  '.compare-handle', '.photo-badge', '.cover-arrow', '.reference-change', '.read-more',
].join(',');

function element(className: string) {
  const node = document.createElement('i');
  node.className = className;
  return node;
}

export function createYzrtGlassShell() {
  const shell = element('yzrt-glass-shell yzrt-glass-scope');
  shell.setAttribute('aria-hidden', 'true');
  const fx = element('yzrt-glass-fx fx-layer');
  fx.append(element('box'));
  shell.append(fx);
  return shell;
}

export function trackYzrtGlassLight(root: HTMLElement) {
  const controller = new AbortController();
  const { signal } = controller;
  const html = document.documentElement;
  const staticGlass = matchMedia('(prefers-reduced-motion: reduce), (prefers-reduced-transparency: reduce), (forced-colors: active)');
  const enabled = () => !staticGlass.matches && html.dataset.reduced !== 'true' && html.dataset.motion !== 'reduced';
  const disabled = ':disabled, [aria-disabled="true"], [aria-busy="true"]';
  let face: HTMLElement | undefined;
  let host: HTMLElement | undefined;
  let pending: PointerEvent | undefined;
  let frame = 0;
  const fading = new Map<HTMLElement, number>();

  const clear = (shell: HTMLElement) => {
    shell.style.removeProperty('--glass-hit-x');
    shell.style.removeProperty('--glass-hit-y');
  };
  const releaseFace = (fade = true) => {
    if (face && fade) {
      const shell = face;
      // Keep the glint at the last hit point until the 120ms exit has faded.
      fading.set(shell, window.setTimeout(() => { clear(shell); fading.delete(shell); }, 160));
    } else if (face) clear(face);
    face = host = undefined;
  };
  const cancelFrame = () => {
    cancelAnimationFrame(frame);
    frame = 0;
    pending = undefined;
  };
  const reset = () => {
    cancelFrame();
    releaseFace(false);
    for (const [shell, timer] of fading) {
      clearTimeout(timer);
      clear(shell);
    }
    fading.clear();
  };
  const paint = () => {
    frame = 0;
    const event = pending;
    pending = undefined;
    const target = event?.target instanceof Element ? event.target.closest<HTMLElement>('[data-yzrt-glass]') : null;
    if (!event || !target || !root.contains(target) || !enabled() || target.matches(disabled)) return releaseFace();
    const group = target.parentElement;
    const surface = target instanceof HTMLButtonElement && group?.matches('[data-liquid-selection-ready]:not([data-liquid-selection="nav"])')
      ? target.matches('[aria-selected="true"], [aria-pressed="true"]')
        && group.querySelector<HTMLElement>(':scope > .liquid-selection:not([data-glass-moving])')
      : target;
    const next = surface && surface.querySelector<HTMLElement>(':scope > .yzrt-glass-shell, :scope > .yzrt-picker-face > .yzrt-glass-shell');
    if (!next) return releaseFace();
    const { left, top, width, height } = next.getBoundingClientRect();
    if (!width || !height) return releaseFace();
    if (face !== next) {
      releaseFace();
      clearTimeout(fading.get(next));
      fading.delete(next);
    }
    face = next;
    host = target;
    const percent = (offset: number, size: number) => `${Math.round(Math.max(0, Math.min(1, offset / size)) * 100)}%`;
    face.style.setProperty('--glass-hit-x', percent(event.clientX - left, width));
    face.style.setProperty('--glass-hit-y', percent(event.clientY - top, height));
  };

  root.addEventListener('pointermove', (event) => {
    if (event.pointerType !== 'mouse' || !enabled()) return;
    if (!face && !(event.target instanceof Element && event.target.closest('[data-yzrt-glass]'))) return;
    pending = event;
    if (!frame) frame = requestAnimationFrame(paint);
  }, { signal, passive: true });
  root.addEventListener('pointerout', (event) => {
    if (event.pointerType !== 'mouse') return;
    const current = host ?? (pending?.target instanceof Element ? pending.target.closest('[data-yzrt-glass]') : null);
    if (current && !(event.relatedTarget instanceof Node && current.contains(event.relatedTarget))) {
      cancelFrame();
      releaseFace();
    }
  }, { signal, passive: true });
  root.addEventListener('pointercancel', reset, { signal });
  window.addEventListener('blur', reset, { signal });
  window.addEventListener('scroll', reset, { signal, capture: true, passive: true });
  staticGlass.addEventListener('change', reset, { signal });
  const preferences = new MutationObserver(reset);
  preferences.observe(html, { attributes: true, attributeFilter: ['data-reduced', 'data-motion'] });

  return {
    prune() {
      if (host && (!face?.isConnected || !root.contains(host) || host.matches(disabled) ||
        (face.parentElement?.classList.contains('liquid-selection') && !host.matches('[aria-selected="true"], [aria-pressed="true"]')))) reset();
    },
    dispose() {
      reset();
      preferences.disconnect();
      controller.abort();
    },
  };
}

export function prepareYzrtGlass(node: ParentNode) {
  const prepare = (host: Element) => {
    if (!(host instanceof HTMLElement) || host.closest('.yzrt-glass-scope')) return;
    let parent = host;
    if (host instanceof HTMLSelectElement) {
      const existing = host.querySelector<HTMLButtonElement>(':scope > button');
      if (existing) parent = existing;
      else {
        const button = document.createElement('button');
        button.type = 'button';
        button.append(document.createElement('selectedcontent'));
        host.prepend(button);
        parent = button;
      }
      parent.classList.add('yzrt-picker-face');
    }
    if (parent.querySelector(':scope > .yzrt-glass-shell')) return;

    host.setAttribute('data-yzrt-glass', '');
    parent.prepend(createYzrtGlassShell());
  };
  if (node instanceof HTMLElement && node.matches(selector)) prepare(node);
  node.querySelectorAll(selector).forEach(prepare);
}
