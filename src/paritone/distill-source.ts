import './distill-source.css';
import { cardMaterial } from './card-material';
import { HomeScanMotion, clamp01, modulo, reveal, scanFieldOpacity, scanArrival, scanInkFront, nextScanPaint, type ScanAnchor } from './home-scan-model';
import type { HomePreview } from './home-preview';

export type DistillCard = { id: string; kind: 'example' | 'project'; name: string; imageUrl: string; role: string; moment?: string; codeName?: string };
export type DistillPreview = { id: string; url: string; preview: HomePreview | null };
export const distillPreviewKey = (id: string, url: string) => JSON.stringify([id, url]);
type InkRun = { left: number; right: number; y: number; kind: string };
const ROLES = ['SHADOW', 'SUBJECT', 'MIDTONE', 'HIGHLIGHT', 'ACCENT'];
const CODE_ROLES = ['shadow', 'subject', 'midtone', 'highlight', 'accent'];
const MAX_PARTICLES = 3200;
// Original Distill spatial lattice/hash: DSH distill-readability-hero/index.html
// drawFx + hash, also present in repository HEAD distill-source.ts. Adapted to
// preview texels, photo-space advection and reversible position-driven motion.
function cellSeed(a: number, b: number, c: number) {
  let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0;
  h = ((h ^ (h >>> 13)) * 1274126177) | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function mountDistillSource(host: HTMLElement, open: (card: DistillCard) => void) {
  const need = <T extends Element>(selector: string) => {
    const el = host.querySelector<T>(selector);
    if (!el) throw new Error('Missing distill element ' + selector);
    return el;
  };
  const belt = need<HTMLElement>('.belt'), cardsEl = need<HTMLElement>('.cards'), codesEl = need<HTMLElement>('.codes');
  const canvas = need<HTMLCanvasElement>('canvas.fx'), ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D unavailable');
  const numEl = need<HTMLElement>('.num'), pctEl = need<HTMLElement>('.pct'), scanEl = need<HTMLElement>('.scan');
  const previous = need<HTMLButtonElement>('#home-previous'), next = need<HTMLButtonElement>('#home-next');
  const hero = need<HTMLElement>('.hero'), transport = need<HTMLElement>('.transport');
  const appHeader = document.querySelector<HTMLElement>('.app-header');
  const events = new AbortController(), { signal } = events;
  let cards: ReturnType<typeof makeCard>[] = [];
  const motion = new HomeScanMotion(0);
  let canBrowse = false, shown = false;
  previous.disabled = next.disabled = true;
  let reduced = false, paused = false, focused = false, active = false, disposed = false, dragging = false;
  let speed = 1;
  let blocked = !!document.querySelector('dialog[open], #startup-intro'), hover = false, frameRate = 60;
  let raf = 0, lastTick = 0, lastPaint = 0, paintDeadline = 0, frames = 0, drawnParticles = 0, paintedOffset = NaN;
  let geometryDirty = true, checkGeometry = true, themeDirty = true, paintDirty = true;
  let geometryKey = '', measurements = 0, canvasResets = 0, previewBatches = 0;
  let pendingAnchor: ScanAnchor | undefined;
  const pendingPreviews = new Map<string, DistillPreview>();
  let cw = 1, ch = 1, top = 70, bw = 1, bh = 1, dpr = 1, staticBrowse = false, selectedIndex = 0;
  let downX = 0, lastX = 0, moved = 0, downCard: DistillCard | undefined, dragPointer: number | undefined;
  const frameTimes: number[] = [], particles = new Float32Array(MAX_PARTICLES * 4);
  let accentColor = '', contrastColor = '', band = 144, reach = 128, cellParticles = 0, accentParticles = 0;
  let outputTargets: { x: number; y: number; left: number; right: number; kind: string; arrival: number; travel: number; inkOpacity: number }[] = [];

  function textElement<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = '') {
    const el = document.createElement(tag); el.className = className; el.textContent = text; return el;
  }
  function makeCard(entry: DistillCard, key: string) {
    const life = new AbortController();
    const el = document.createElement('button'); el.className = 'card'; el.type = 'button';
    el.dataset.cardId = entry.id;
    const caption = textElement('span', 'photo-caption');
    const captionName = textElement('span', ''), captionRole = textElement('small', '');
    caption.append(captionName, captionRole); el.append(caption);

    const code = textElement('article', 'code'); code.dataset.cardId = entry.id;
    const panel = textElement('div', 'scan-archive');
    const heading = textElement('div', 'scan-archive-heading');
    const frameNumber = textElement('span', 'scan-archive-number');
    heading.append(textElement('span', 'scan-archive-kicker', 'COLOR / DECODED PREVIEW'), frameNumber);
    const title = textElement('h2', 'scan-archive-title', entry.codeName ?? 'PROJECT PREVIEW');
    const sourceRole = entry.role === '示例摄影' ? 'EXAMPLE PHOTOGRAPHY' : entry.role === '保存的结果预览' ? 'LOCAL PROJECT / SAVED RESULT PREVIEW' : entry.role === '项目缩略图' ? 'LOCAL PROJECT / THUMBNAIL' : 'LOCAL PROJECT / PREVIEW UNAVAILABLE';
    const source = textElement('p', 'scan-archive-source', sourceRole);
    const program = textElement('div', 'scan-program');
    program.setAttribute('aria-label', 'Sampled data from the current preview');
    const profile = textElement('div', 'scan-code-column');
    const spatial = textElement('div', 'scan-code-column scan-spatial-code');
    program.append(profile, spatial);
    const codeValues: HTMLElement[] = [];
    function codeRow(key: string, value: string, indent = 2, kind = 'value', column = profile) {
      const row = textElement('div', 'scan-code-row');
      const number = textElement('span', 'scan-code-number', String(profile.childElementCount + spatial.childElementCount + 1).padStart(2, '0'));
      number.setAttribute('aria-hidden', 'true');
      const content = textElement('span', 'scan-code-content');
      content.style.paddingLeft = indent + 'ch';
      const val = textElement('span', 'scan-code-' + kind, value);
      content.append(textElement('span', 'scan-code-key', key), val);
      row.append(number, content); column.append(row); return val;
    }
    codeRow('// ', 'COLOR PROFILE / PREVIEW SAMPLE', 0, 'comment');
    codeRow('const ', 'preview = {', 0, 'declaration');
    codeValues.push(codeRow('size: ', 'reading…'));
    codeRow('sample: ', '[64, 64],');
    codeRow('palette: ', '{');
    for (const role of CODE_ROLES) codeValues.push(codeRow(role + ': ', 'null,', 4, 'color'));
    codeRow('', '},');
    codeValues.push(codeRow('brightness: ', 'reading…'));
    codeRow('', '};', 0);
    codeRow('// ', 'SPATIAL RGB / PREVIEW PIXELS', 0, 'comment', spatial);
    codeRow('const ', 'pixels = [', 0, 'declaration', spatial);
    const sampleRows = Array.from({ length: 8 }, () => codeRow('', 'reading…', 2, 'pixels', spatial));
    codeRow('', '];', 0, 'value', spatial);
    const sampleLayout = codeRow('// ', 'sRGB / 64² grid', 0, 'comment', spatial);
    codeRow('// ', 'SAMPLED FROM THE SAME PREVIEW', 0, 'comment', spatial);
    const palette = textElement('ul', 'scan-palette');
    const swatches = ROLES.map(role => {
      const li = textElement('li', 'scan-color');
      const swatch = textElement('span', 'scan-swatch');
      li.append(swatch, textElement('span', 'scan-color-role', role)); palette.append(li); return { li, swatch, x: 0, y: 0 };
    });
    const luma = textElement('div', 'scan-luma');
    const lumaLabel = textElement('span', 'scan-luma-label', 'PREVIEW BRIGHTNESS');
    const lumaValues = textElement('span', 'scan-luma-values', 'DARK — / MID — / LIGHT —');
    const lumaBar = textElement('div', 'scan-luma-bar'); lumaBar.setAttribute('aria-hidden', 'true');
    const lumaParts = ['dark', 'mid', 'light'].map(part => { const el = textElement('span', 'scan-luma-' + part); lumaBar.append(el); return el; });
    luma.append(lumaLabel, lumaValues, lumaBar);
    const sampleStatus = textElement('p', 'scan-sample-status', entry.imageUrl ? 'READING PREVIEW…' : 'PREVIEW UNAVAILABLE');
    const note = textElement('p', 'scan-archive-note', entry.role === '示例摄影' ? 'EXAMPLE / CLICK PHOTO TO USE AS REFERENCE' : 'LOCAL PROJECT / CLICK PHOTO TO CONTINUE');
    const footer = textElement('div', 'scan-archive-footer'); footer.append(sampleStatus, note);
    panel.append(heading, title, source, program, palette, luma, footer); code.append(panel);
    const card = { key, el, code, panel, footer, palette, swatches, codeValues, sampleRows, sampleLayout, spatial, luma, lumaParts, lumaValues,
      sampleStatus, entry, life, caption, captionName, captionRole, frameNumber, title, source, image: null as HTMLImageElement | null,
      pixels: null as HTMLElement | null, ink: [] as InkRun[], preview: null as HomePreview | null, photoVisible: null as boolean | null,
      pixelColumns: 0, pixelPreview: null as HomePreview | null, x: 0, p: 0 };
    el.addEventListener('click', event => { if (event.detail === 0) open(card.entry); }, { signal: life.signal });
    return card;
  }

  type Card = ReturnType<typeof makeCard>;
  function updateImage(card: Card) {
    const { el, entry } = card;
    card.pixels?.remove();
    el.querySelector('.ptcm-render')?.remove();
    el.classList.remove('ptcm-image-ready');
    const image = entry.imageUrl ? new Image() : null;
    card.image = image;
    card.pixels = image ?? textElement('span', 'scan-photo-missing', '预览缺失');
    el.insertBefore(card.pixels, card.caption);
    if (image) {
      delete el.dataset.previewUnavailable;
      image.alt = entry.name; image.draggable = false;
      image.addEventListener('error', () => {
        if (card.image !== image) return;
        card.pixels = textElement('span', 'scan-photo-missing', '预览缺失');
        image.replaceWith(card.pixels); card.image = null;
        el.dataset.previewUnavailable = 'true'; card.captionRole.textContent = '预览暂不可用';
        void cardMaterial.then(m => { if (!card.image) m.releaseCardMaterial(el); });
      }, { once: true, signal: card.life.signal });
      image.src = entry.imageUrl;
    } else el.dataset.previewUnavailable = 'true';
    void cardMaterial.then(m => {
      if (disposed || card.life.signal.aborted || card.image !== image) return;
      m.releaseCardMaterial(el);
      if (image) m.applyCardMaterial(el);
    });
  }

  function setCards(data: DistillCard[]) {
    const current = new Map(cards.map(card => [card.key, card]));
    const anchor = pendingAnchor ?? motion.anchor(), anchored = cards[anchor.index];
    const selected = cards[selectedIndex];
    const counts = new Map<string, number>();
    const length = data.length ? Math.max(6, data.length) : 0;
    let dirty = cards.length !== length;
    const nextCards = Array.from({ length }, (_, index) => {
      const entry = data[index % data.length], identity = JSON.stringify([entry.kind, entry.id]);
      const copy = counts.get(identity) ?? 0;
      counts.set(identity, copy + 1);
      const key = JSON.stringify([identity, copy]);
      const existing = current.get(key);
      const card = existing ?? makeCard(entry, key);
      current.delete(key);
      const prior = card.entry;
      const changedImage = !existing || prior.imageUrl !== entry.imageUrl;
      if (changedImage || prior.name !== entry.name || prior.moment !== entry.moment || prior.role !== entry.role || prior.codeName !== entry.codeName) {
        card.entry = entry;
        card.el.setAttribute('aria-label', entry.name + ' · ' + entry.role); card.el.title = entry.name;
        card.captionName.textContent = entry.name;
        card.captionRole.textContent = [entry.role, entry.moment].filter(Boolean).join(' · ');
        card.title.textContent = entry.codeName ?? 'PROJECT PREVIEW';
        card.source.textContent = entry.kind === 'example' ? 'EXAMPLE PHOTOGRAPHY' : entry.role === '保存的结果预览' ? 'LOCAL PROJECT / SAVED RESULT PREVIEW' : entry.imageUrl ? 'LOCAL PROJECT / THUMBNAIL' : 'LOCAL PROJECT / PREVIEW UNAVAILABLE';
        if (changedImage) {
          writePreview(card, null, !!entry.imageUrl);
          updateImage(card);
        } else if (card.image) card.image.alt = entry.name;
        dirty = true;
      }
      if (cards[index] !== card) {
        card.el.dataset.scanInstance = String(index);
        card.code.setAttribute('aria-label', 'Decoded color preview / frame ' + (index + 1));
        card.frameNumber.textContent = 'FRAME_' + String(index + 1).padStart(3, '0');
        dirty = true;
      }
      return card;
    });
    if (!dirty) return;
    cancelDrag();
    for (const card of current.values()) {
      card.life.abort(); card.el.remove(); card.code.remove();
      void cardMaterial.then(m => m.releaseCardMaterial(card.el));
    }
    nextCards.forEach((card, index) => {
      if (cardsEl.children[index] !== card.el) cardsEl.insertBefore(card.el, cardsEl.children[index] ?? null);
      if (codesEl.children[index] !== card.code) codesEl.insertBefore(card.code, codesEl.children[index] ?? null);
    });
    const locate = (old: Card | undefined) => {
      if (!old) return -1;
      const exact = nextCards.indexOf(old);
      return exact >= 0 ? exact : nextCards.findIndex(c => c.entry.id === old.entry.id && c.entry.kind === old.entry.kind);
    };
    const index = locate(anchored);
    selectedIndex = Math.max(0, locate(selected));
    pendingAnchor = index >= 0 ? { index, progress: anchor.progress } : { index: 0, progress: .02 };
    const orderChanged = cards.length !== nextCards.length || nextCards.some((c, i) => c !== cards[i]);
    cards = nextCards;
    const previewKeys = new Set(cards.map(card => distillPreviewKey(card.entry.id, card.entry.imageUrl)));
    for (const key of pendingPreviews.keys()) if (!previewKeys.has(key)) pendingPreviews.delete(key);
    if (orderChanged) motion.resetCount(cards.length);
    canBrowse = data.length > 1;
    previous.disabled = next.disabled = !canBrowse;
    geometryDirty = true;
    wake();
  }

  function readTheme() {
    const style = getComputedStyle(host);
    accentColor = style.getPropertyValue('--scan-particle-accent').trim();
    contrastColor = style.getPropertyValue('--ink').trim();
    band = parseFloat(style.getPropertyValue('--scan-grain-band')) || 144;
    reach = parseFloat(style.getPropertyValue('--scan-gather-reach')) || 128;
  }
  function geometryInputs() {
    return [innerWidth, innerHeight, devicePixelRatio, host.clientWidth, hero.offsetHeight, transport.offsetHeight,
      appHeader?.offsetHeight, staticBrowse].join('|');
  }
  function measure(anchor?: ScanAnchor) {
    if (host.hidden || !cards.length) return;
    measurements++;
    const saved = anchor ?? motion.anchor(), sample = cards[0];
    // Fit readable output inside the same 3:2 rectangle as the photograph.
    // Search width rather than stretching the image or clipping the footer.
    // All cards share the largest requirement so their boundaries stay equal.
    host.style.removeProperty('--scan-fit-width');
    const baseWidth = sample.el.getBoundingClientRect().width;
    const contentHeight = () => Math.max(...cards.map(c => c.footer.offsetTop + c.footer.offsetHeight +
      parseFloat(getComputedStyle(c.panel).paddingBottom)));
    let low = baseWidth, high = Math.max(baseWidth, 840);
    host.style.setProperty('--scan-fit-width', high + 'px');
    while (contentHeight() + 1 > high * 2 / 3) {
      high += 120; host.style.setProperty('--scan-fit-width', high + 'px');
    }
    for (let i = 0; i < 10; i++) {
      const middle = (low + high) / 2;
      host.style.setProperty('--scan-fit-width', middle + 'px');
      if (contentHeight() + 1 <= middle * 2 / 3) high = middle; else low = middle;
    }
    host.style.setProperty('--scan-fit-width', Math.ceil(high) + 'px');
    host.style.setProperty('--home-nav-height', `${appHeader?.offsetHeight ?? 56}px`);
    host.style.setProperty('--home-min-top', `${hero.offsetHeight + 78}px`);
    host.style.setProperty('--home-transport-height', `${transport.offsetHeight}px`);
    for (const card of cards) {
      const columns = Math.max(2, Math.min(4, Math.floor((card.spatial.clientWidth - 28) / 76)));
      if (columns === card.pixelColumns && card.preview === card.pixelPreview) continue;
      card.pixelColumns = columns; card.pixelPreview = card.preview;
      card.sampleLayout.textContent = `${columns} × 8 / sRGB / 64² grid`;
      for (const [row, value] of card.sampleRows.entries()) {
        const tokens = Array.from({ length: columns }, (_, col) => {
          const u = Math.floor((col + .5) * 64 / columns), v = row * 8 + 4;
          const rgb = card.preview?.texels[v * 64 + u]?.match(/\d+/g);
          return textElement('span', 'scan-pixel-token', rgb ? '0x' + rgb.map(n => Number(n).toString(16).padStart(2, '0')).join('') + ',' : 'null,');
        });
        value.replaceChildren(...tokens);
      }
    }
    cw = sample.el.offsetWidth; ch = sample.el.offsetHeight; top = sample.el.offsetTop;
    const gap = Math.max(36, Math.min(68, host.clientWidth * .04));
    bw = belt.clientWidth; bh = belt.clientHeight; dpr = Math.min(2, devicePixelRatio || 1);
    motion.resize(cw, gap, Math.max(bw / 2, cw + 20), saved);
    const width = Math.round(bw * dpr), height = Math.round(bh * dpr);
    if (canvas.width !== width || canvas.height !== height) {
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      canvasResets++;
    }
    if (canvas.style.width !== bw + 'px') canvas.style.width = bw + 'px';
    if (canvas.style.height !== bh + 'px') canvas.style.height = bh + 'px';
    ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
    scanEl.style.left = motion.scanX + 'px';
    scanEl.style.top = parseFloat(getComputedStyle(belt).top) + top + 'px'; scanEl.style.height = sample.el.getBoundingClientRect().height + 'px';
    for (const card of cards) {
      const box = card.code.getBoundingClientRect();
      // Cache the complete decoded surface, including metadata and graphics.
      // All visible outputs use these same destinations and arrival mask.
      card.ink = [];
      if (!card.panel.getClientRects().length) continue;
      {
        const walker = document.createTreeWalker(card.panel, NodeFilter.SHOW_TEXT);
        let text: Node | null;
        while ((text = walker.nextNode())) {
          if (!text.textContent?.trim()) continue;
          const range = document.createRange(); range.selectNodeContents(text);
          for (const rect of range.getClientRects()) {
            if (rect.width < 1) continue;
            const parent = text.parentElement!;
            const kind = parent.closest('.scan-program') ? 'code' : parent.closest('.scan-palette') ? 'palette-label' :
              parent.closest('.scan-luma') ? 'brightness-label' : parent.closest('.scan-archive-footer') ? 'footer' : 'heading';
            card.ink.push({ left: rect.left - box.left, right: rect.right - box.left,
              y: top + rect.top + rect.height / 2 - box.top, kind });
          }
        }
      }
      for (const graphic of card.panel.querySelectorAll<HTMLElement>('.scan-swatch, .scan-luma-bar > span')) {
        const rect = graphic.getBoundingClientRect();
        if (rect.width < 1) continue;
        for (let dy = 1; dy < rect.height; dy += 4) card.ink.push({
          left: rect.left - box.left + 1, right: rect.right - box.left - 1,
          y: top + rect.top - box.top + dy, kind: graphic.classList.contains('scan-swatch') ? 'swatch' : 'brightness-bar'
        });
      }
      const panelBox = card.panel.getBoundingClientRect(), heading = card.panel.querySelector('.scan-archive-heading')!.getBoundingClientRect();
      card.ink.push({ left: heading.left - box.left, right: heading.right - box.left,
        y: top + heading.bottom - box.top - .5, kind: 'rule' });
      // Rounded frame edges are output too. Leave corner arcs out of the
      // landing map so streams never terminate outside the visible border.
      for (const y of [panelBox.top + .5, panelBox.bottom - .5]) card.ink.push({
        left: 20, right: box.width - 20, y: top + y - box.top, kind: 'frame'
      });
      for (let dy = 20; dy < panelBox.height - 20; dy += 6) for (const side of [.5, box.width - .5]) card.ink.push({
        left: side - .5, right: side + .5, y: top + panelBox.top - box.top + dy, kind: 'frame'
      });
      card.ink.sort((a, b) => a.y - b.y);
    }
    paintedOffset = NaN;
  }
  function drawFx() {
    ctx!.clearRect(0, 0, bw, bh); drawnParticles = cellParticles = accentParticles = 0; outputTargets = [];
    if (staticBrowse || reduced) return;
    const activeCard = cards.find(c => c.p > 0 && c.p < 1);
    if (!activeCard?.preview) return;
    const { x, p, preview } = activeCard, lx = motion.scanX, cut = p * cw;
    const instance = cards.indexOf(activeCard);
    const edgeFade = reveal(p, 0, .018) * (1 - reveal(p, .98, 1));
    // One photo-space lattice crosses both sides. Sampling never depends on
    // which side a cell occupies, so the seam cannot change particle identity.
    const step = Math.max(5,
      Math.ceil(Math.sqrt((band + Math.min(76, cw * .12) * 1.6) * ch * .72 / (MAX_PARTICLES * .96))));
    const scale = Math.max(cw / preview.width, ch / preview.height);
    const imageWidth = preview.width * scale, imageHeight = preview.height * scale;
    const inkColumns = new Map<number, { x: number; runs: InkRun[] }>();
    function emit(gx: number, row: number, decoded: boolean) {
      if (cellSeed(gx, row, instance) > .72) return;
      const distance = gx - cut;
      // Invert the release front to find this source cell's ink column.
      // The first 60% of the lag is a spatial lead; the remaining 40% is
      // flight. This routes particles across column gutters into real ink.
      if (decoded && !inkColumns.has(gx)) {
        const x = scanInkFront(gx, cw, .6);
        inkColumns.set(gx, { x, runs: activeCard!.ink.filter(run =>
          x >= run.left && x <= run.right && run.y >= top && run.y <= top + ch) });
      }
      const column = decoded ? inkColumns.get(gx)! : undefined;
      const inkX = column ? column.x : gx;
      const arrival = scanArrival(inkX, cw), duration = Math.max(.001, arrival - gx);
      const age = clamp01(-distance / duration);
      // A particle reaches ink at 80% of its settling interval. Only then
      // does the matching mask begin exposing that very photo-space column.
      const field = decoded ? 1 - reveal(age, .8, 1) : scanFieldOpacity(distance, band, reach);
      const alpha = field * .96 * edgeFade;
      if (alpha <= .015) return;
      const seed = cellSeed(row, gx, instance + 31);
      const sy = top + row * step + (cellSeed(gx, row + 3, instance + 13) - .5) * 3;
      const activation = 1 - clamp01(distance / band);
      const swirl = Math.sin(Math.PI * activation);
      const phase = activation * Math.PI * 2 + seed * Math.PI * 2;
      let px = x + gx + (seed - .5) * 2 + Math.sin(phase) * 18 * swirl;
      let py = sy + Math.cos(phase) * 22 * swirl;
      let destination: (typeof outputTargets)[number] | undefined;
      if (decoded) {
        // Use the same ink column for particle landing and text exposure.
        // There is no independent reveal clock and no per-frame DOM measure.
        if (x + inkX < 0) return;
        // Filter horizontal overlap once per source column, then search the
        // sorted vertical destinations. Complete output must not turn into a
        // full DOM-target scan for every particle on every frame.
        const runs = column!.runs;
        let lo = 0, hi = runs.length;
        while (lo < hi) { const mid = (lo + hi) >>> 1; if (runs[mid].y < sy) lo = mid + 1; else hi = mid; }
        const above = runs[lo - 1], below = runs[lo];
        const best = !above ? below : !below || sy - above.y <= below.y - sy ? above : below;
        if (!best) return;
        const left = x + best.left, right = x + best.right, tx = x + inkX;
        // Different flight profiles avoid a whole source column collapsing
        // into a rigid vertical stripe. All flights finish before ink starts.
        const travel = reveal(age, 0, .45 + seed * .35);
        px += (tx - px) * travel; py += (best.y - py) * travel;
        destination = {x: tx, y: best.y, left, right, kind: best.kind, arrival, travel,
          inkOpacity: reveal(cut, scanArrival(inkX, cw, .92), arrival)};
      }
      const u = Math.max(0, Math.min(63, Math.floor((gx + (imageWidth - cw) / 2) / imageWidth * 64)));
      const v = Math.max(0, Math.min(63, Math.floor((row * step + (imageHeight - ch) / 2) / imageHeight * 64)));
      const photoColor = preview.texels[v * 64 + u];
      if (!photoColor || drawnParticles >= MAX_PARTICLES) return;
      // Brand accents are decoration only; decoded values and photo pixels
      // remain unchanged. Deterministic selection survives pause and reverse.
      const accented = cellSeed(gx, row, instance + 211) < .24;
      const size = 1.7 + seed * 1.9;
      ctx!.globalAlpha = alpha * .28; ctx!.fillStyle = contrastColor;
      ctx!.fillRect(px - .55, py - .55, size + 1.1, size + 1.1);
      ctx!.globalAlpha = alpha; ctx!.fillStyle = accented ? accentColor : photoColor;
      ctx!.fillRect(px, py, size, size);
      const n = drawnParticles++ * 4;
      particles[n] = px; particles[n + 1] = py; particles[n + 2] = size; particles[n + 3] = alpha;
      if (accented) accentParticles++;
      if (destination) outputTargets.push(destination);
    }
    const rows = Math.floor(ch / step);
    for (let gx = Math.ceil(cut / step) * step; gx < Math.min(cw, cut + band); gx += step)
      for (let row = 0; row < rows; row++) emit(gx, row, false);
    cellParticles = drawnParticles;
    // Flight stretches the source field horizontally. Sub-column samples
    // compensate that loss of density, within the same fixed particle budget.
    const gatherStep = step / 4;
    for (let gx = Math.max(0, Math.ceil((cut - reach) / gatherStep) * gatherStep); gx < cut; gx += gatherStep)
      for (let row = 0; row < rows; row++) emit(gx, row, true);
    ctx!.globalAlpha = 1;
  }
  function render() {
    if (disposed || host.hidden || !cards.length) return;
    frames++; const lx = motion.scanX;
    if (host.dataset.scanStatic !== String(staticBrowse)) host.dataset.scanStatic = String(staticBrowse);
    const stacked = staticBrowse && cw * 2 + 60 > bw;
    if (host.dataset.scanStacked !== String(stacked)) host.dataset.scanStacked = String(stacked);
    const axis = (stacked ? bw / 2 : lx) + 'px';
    if (host.style.getPropertyValue('--scan-axis') !== axis) host.style.setProperty('--scan-axis', axis);
    for (const [index, card] of cards.entries()) {
      const x = motion.x(index), p = motion.progress(index), cut = p * cw;
      card.x = x; card.p = p;
      const staticSelected = staticBrowse && index === selectedIndex;
      const codeVisible = staticBrowse ? staticSelected : p > 0 && x + cw > 0 && x < bw;
      const photoVisible = staticBrowse ? staticSelected : x + cw > -32 && x < bw + 32;
      card.el.style.visibility = staticBrowse && !staticSelected ? 'hidden' : 'visible';
      const visibility = codeVisible ? 'visible' : 'hidden';
      if (card.code.style.visibility !== visibility) card.code.style.visibility = visibility;
      if (photoVisible || card.photoVisible !== false) {
        card.el.style.transform = 'translate3d(' + (stacked ? (bw - cw) / 2 : staticBrowse ? lx + 20 : x) + 'px,0,0)';
        card.el.style.clipPath = staticBrowse || p === 0 ? 'none' : 'inset(0 0 0 ' + cut + 'px round 0 20px 20px 0)';
        const mask = !staticBrowse && p > 0 && p < 1 ? 'linear-gradient(90deg,#0007 ' + cut + 'px,#000a ' + (cut + band * .28) + 'px,#000e ' + (cut + band * .65) + 'px,#000 ' + (cut + band) + 'px)' : 'none';
        card.el.style.maskImage = mask;
      }
      card.photoVisible = photoVisible;
      // Hidden output has hundreds of descendants but no visible pixels.
      // Keep its logical position above; update its DOM only on re-entry.
      const hidden = String(!codeVisible || (staticBrowse ? !staticSelected : p < .2));
      if (card.code.getAttribute('aria-hidden') !== hidden) card.code.setAttribute('aria-hidden', hidden);
      if (!codeVisible) continue;
      card.code.style.transform = 'translate3d(' + (stacked ? (bw - cw) / 2 : staticBrowse ? Math.max(20, lx - cw - 20) : x) + 'px,' + (stacked ? ch + 36 : 0) + 'px,0)';
      card.code.style.clipPath = staticBrowse ? 'none' : 'inset(0 ' + (cw - cut) + 'px 0 0)';
      const solidInk = scanInkFront(cut, cw), firstInk = scanInkFront(cut, cw, .92);
      card.panel.style.maskImage = staticBrowse || reduced || !card.preview || p === 1 ? 'none' :
        'linear-gradient(90deg,#000 ' + solidInk + 'px,transparent ' + Math.max(solidInk + .01, firstInk) + 'px)';
    }
    const current = motion.anchor();
    const crossing = cards.find(c => c.p > .00001 && c.p < .99999);
    const completed = cards.some(c => c.p === 1 && lx - c.x - cw >= -.00001 && lx - c.x - cw <= motion.gap + .00001);
    const label = staticBrowse || reduced ? '静态展示' : crossing ? 'Color Scan' : completed ? 'Palette Ready' : '等待下一张';
    const value = staticBrowse || reduced ? '—' : crossing ? Math.min(99, Math.round(crossing.p * 100)) + '%' : completed ? '100%' : '—';
    if (numEl.textContent !== value) numEl.textContent = value;
    if (pctEl.textContent !== label) pctEl.textContent = label;
    host.dataset.scanProgress = String(current.progress); host.dataset.scanIndex = String(current.index);
    drawFx(); paintedOffset = motion.offset;
  }
  function running() { return shown && active && !disposed && !paused && !reduced && !focused && !blocked && !dragging; }
  function requestFrame() {
    if (shown && !disposed && !raf) raf = requestAnimationFrame(frame);
  }
  function frame(now: number) {
    raf = 0; if (disposed || !shown) return;
    if (themeDirty) { themeDirty = false; readTheme(); }
    if (pendingPreviews.size) {
      let changed = false;
      for (const card of cards) {
        const result = pendingPreviews.get(distillPreviewKey(card.entry.id, card.entry.imageUrl));
        if (!result) continue;
        writePreview(card, result.preview);
        changed = true;
      }
      pendingPreviews.clear();
      if (changed) { previewBatches++; geometryDirty = true; }
    }
    if (geometryDirty || checkGeometry) {
      checkGeometry = false;
      if (geometryDirty || geometryKey !== geometryInputs()) {
        geometryDirty = false;
        measure(pendingAnchor);
        pendingAnchor = undefined;
        geometryKey = geometryInputs();
        measuredFonts = fontMetrics();
        paintDirty = true;
      }
    }
    if (running()) {
      if (!paintDeadline || now + .5 >= paintDeadline) {
        paintDeadline = nextScanPaint(paintDeadline, now, frameRate);
        const dt = lastTick ? (now - lastTick) / 1000 : 1 / frameRate;
        if (lastPaint) {
          frameTimes.push(now - lastPaint); if (frameTimes.length > 1500) frameTimes.shift();
        }
        lastTick = now; lastPaint = now;
        motion.advance(dt, speed * (hover ? .35 : 1));
        if (motion.offset !== paintedOffset) paintDirty = true;
      }
      requestFrame();
    }
    if (paintDirty) { paintDirty = false; render(); }
  }
  function wake(resetClock = true) {
    if (resetClock) lastTick = lastPaint = paintDeadline = 0;
    paintDirty = true;
    requestFrame();
  }
  function cancelDrag() {
    if (!dragging) return;
    const pointer = dragPointer;
    dragPointer = undefined;
    dragging = false; belt.classList.remove('drag'); downCard = undefined; moved = 0;
    if (pointer !== undefined && belt.hasPointerCapture(pointer)) belt.releasePointerCapture(pointer);
  }
  function syncBlocked() {
    const value = !!document.querySelector('dialog[open], #startup-intro');
    if (value === blocked) return;
    blocked = value;
    if (blocked) cancelDrag();
    wake();
  }
  function browse(direction: number) {
    if (!canBrowse || blocked) return;
    cancelDrag();
    const anchor = staticBrowse ? selectedIndex : motion.anchor().index;
    selectedIndex = anchor;
    do selectedIndex = modulo(selectedIndex + direction, cards.length);
    while (cards[selectedIndex].entry.id === cards[anchor].entry.id);
    motion.seek(selectedIndex, .8); staticBrowse = reduced;
    wake();
  }
  previous.addEventListener('click', () => browse(-1), { signal });
  next.addEventListener('click', () => browse(1), { signal });
  belt.addEventListener('pointerenter', () => { hover = true; }, { signal });
  belt.addEventListener('pointerleave', () => { hover = false; }, { signal });
  belt.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !cards.length || blocked) return;
    dragging = true; dragPointer = event.pointerId; moved = 0; downX = lastX = event.clientX;
    const instance = (event.target as Element).closest<HTMLElement>('[data-scan-instance]')?.dataset.scanInstance;
    downCard = instance === undefined ? undefined : cards[Number(instance)]?.entry;
    if (staticBrowse) { motion.seek(selectedIndex, .8); staticBrowse = false; }
    motion.drag(0); belt.setPointerCapture(event.pointerId); belt.classList.add('drag');
    event.preventDefault(); wake();
  }, { signal });
  belt.addEventListener('pointermove', event => {
    if (!dragging) return;
    const dx = event.clientX - lastX; lastX = event.clientX;
    moved = Math.max(moved, Math.abs(event.clientX - downX)); motion.drag(dx); render(); event.preventDefault();
  }, { signal });
  function endDrag(event: PointerEvent) {
    if (!dragging) return;
    const entry = event.type === 'pointerup' && moved < 6 ? downCard : undefined;
    cancelDrag();
    wake(); if (entry) open(entry);
  }
  belt.addEventListener('pointerup', endDrag, { signal });
  belt.addEventListener('pointercancel', endDrag, { signal });
  belt.addEventListener('lostpointercapture', () => { if (dragging) { cancelDrag(); wake(); } }, { signal });
  belt.addEventListener('wheel', event => {
    if (Math.abs(event.deltaX) <= Math.abs(event.deltaY) || blocked) return;
    staticBrowse = false; motion.drag(-event.deltaX); wake();
  }, { passive: true, signal });
  belt.addEventListener('dragstart', event => event.preventDefault(), { signal });
  belt.addEventListener('focusin', event => {
    const index = cards.findIndex(c => c.el === event.target);
    if (index < 0) return;
    focused = true; selectedIndex = index;
    if (!staticBrowse) { motion.seek(index, 0); motion.drag(20); }
    wake();
  }, { signal });
  belt.addEventListener('focusout', () => queueMicrotask(() => {
    focused = belt.contains(document.activeElement); wake();
  }), { signal });

  function writePreview(card: Card, preview: HomePreview | null, loading = false) {
      card.preview = preview; card.code.dataset.sampleState = preview ? 'ready' : loading ? 'loading' : 'unavailable';
      card.codeValues[0].textContent = preview ? `[${preview.width}, ${preview.height}],` : loading ? 'reading…' : 'null, // SAMPLE UNAVAILABLE';
      for (let i = 0; i < 5; i++) {
        card.codeValues[i + 1].textContent = preview ? '"' + preview.colors[i] + '"' + (i < 4 ? ',' : '') : 'null' + (i < 4 ? ',' : '');
      }
      card.codeValues[6].textContent = preview ? '[' + preview.brightness.join(', ') + '] // DARK / MID / LIGHT %' : loading ? 'reading…' : 'null // SAMPLE UNAVAILABLE';
      card.sampleStatus.textContent = preview ? 'PREVIEW SAMPLE / ' + preview.width + ' × ' + preview.height : loading ? 'READING PREVIEW…' : 'SAMPLE UNAVAILABLE';
      card.lumaValues.textContent = preview ? 'DARK ' + preview.brightness[0] + '% / MID ' + preview.brightness[1] + '% / LIGHT ' + preview.brightness[2] + '%' : 'DARK — / MID — / LIGHT —';
      for (const [index, swatch] of card.swatches.entries()) {
        swatch.swatch.style.backgroundColor = preview ? preview.colors[index] : '';
        swatch.li.setAttribute('aria-label', ROLES[index] + (preview ? ' ' + preview.colors[index] : ' / SAMPLE UNAVAILABLE'));
        swatch.li.title = preview ? ROLES[index] + ' ' + preview.colors[index] : 'SAMPLE UNAVAILABLE';
      }
      card.lumaParts.forEach((part, i) => { part.style.flexGrow = String(preview?.brightness[i] ?? 0); });
      if (!preview) {
        card.el.style.removeProperty('--ptcm-a'); card.el.style.removeProperty('--ptcm-b');
      } else void cardMaterial.then(m => {
        if (!disposed && !card.life.signal.aborted && card.preview === preview && card.image) m.applyCardMaterial(card.el, preview.colors);
      });
  }
  const invalidateSize = () => { checkGeometry = true; requestFrame(); };
  const resize = new ResizeObserver(invalidateSize);
  resize.observe(hero);
  resize.observe(transport);
  if (appHeader) resize.observe(appHeader);
  window.addEventListener('resize', invalidateSize, { signal });
  // Fonts loaded by another route do not invalidate the scan-card layout.
  const textMeter = document.createElement('canvas').getContext('2d');
  const fontMetrics = () => {
    if (!textMeter) return '';
    const seen = new Set<string>();
    for (const root of [hero,transport,...cards.map(c => c.panel)]) {
      const text = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      while(text.nextNode()) {
        const node=text.currentNode, value=node.textContent?.trim();
        if(!value || !node.parentElement)continue;
        const s=getComputedStyle(node.parentElement);
        textMeter.font=`${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
        const m=textMeter.measureText(value);
        seen.add(`${value}:${m.width}:${m.actualBoundingBoxAscent}:${m.actualBoundingBoxDescent}`);
      }
    }
    return [...seen].join('|');
  };
  let measuredFonts='';
  const invalidateFonts = () => { if(measuredFonts!==fontMetrics()){geometryDirty = true; requestFrame();} };
  document.fonts.addEventListener('loadingdone', invalidateFonts, { signal });
  const theme = new MutationObserver(records => {
    if (records.some(record => record.attributeName === 'data-interface-zoom')) invalidateSize();
    if (records.some(record => record.attributeName !== 'data-interface-zoom')) {
      themeDirty = true; syncBlocked(); wake(false);
    }
  });
  theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-accent-palette', 'data-startup-intro', 'data-interface-zoom'] });
  const modal = new MutationObserver(syncBlocked);
  modal.observe(document.body, { attributes: true, subtree: true, attributeFilter: ['open'] });
  // The intro clears its playing attribute before fading out. Its later removal
  // must release the blocker too, including reduced motion and early dismissal.
  // Watch only direct body children so per-frame text updates do not wake us.
  const intro = new MutationObserver(syncBlocked);
  intro.observe(document.body, { childList: true });

  return {
    get hasPhotos() { return cards.length > 0; },
    setCards,
    setShown(value: boolean) {
      if (value === shown) return;
      shown = value;
      if (!shown) {
        cancelAnimationFrame(raf); raf = 0; cancelDrag(); hover = focused = false;
      } else checkGeometry = true;
      wake();
    },
    setActive(value: boolean) {
      if (disposed || value === active) return;
      active = value;
      if (!value) cancelDrag();
      wake();
    },
    setReduced(value: boolean) {
      if (value === reduced) return;
      reduced = value; selectedIndex = motion.anchor().index; staticBrowse = value;
      host.dataset.scanReduced = String(value); invalidateSize(); wake();
    },
    setFrameRate(value: number) { if (frameRate !== value) { frameRate = value === 30 ? 30 : 60; frameTimes.length = 0; wake(); } },
    setTransport(state: { speed: number; paused: boolean }) {
      speed = state.speed;
      if (paused === state.paused) return;
      paused = state.paused;
      if (paused) motion.velocity = 0;
      wake();
    },
    updatePreviews(batch: DistillPreview[]) {
      if (disposed) return;
      for (const result of batch) {
        if (cards.some(card => card.entry.id === result.id && card.entry.imageUrl === result.url)) {
          pendingPreviews.set(distillPreviewKey(result.id, result.url), result);
        }
      }
      requestFrame();
    },
    snapshot() {
      const sorted = [...frameTimes].sort((a, b) => a - b), anchor = motion.anchor();
      return { frames, samples: frameTimes.length, frameTimes: [...frameTimes], p50FrameMs: sorted[Math.floor(sorted.length * .5)] ?? 0,
        p95FrameMs: sorted[Math.floor(sorted.length * .95)] ?? 0, active, running: running(), reduced, paused, focused, blocked, dragging, hover,
        speed, velocity: motion.velocity, offset: motion.offset, holdingMs: 0, completions: motion.completions, completionMode: 'continuous',
        work: { measurements, canvasResets, previewBatches },
        anchor: { ...anchor, id: cards[anchor.index]?.entry.id ?? '' }, cardCount: cards.length, frameRate, staticBrowse,
        geometry: { width: cw, height: ch, top, gap: motion.gap, scanX: motion.scanX }, canvas: { width: canvas.width, height: canvas.height },
        drawnParticles, cellParticles, particleCapacity: MAX_PARTICLES, particleBand: band, particlePoints: Array.from(particles.subarray(0, drawnParticles * 4)),
        outputTargets, particleSpace: 'photo', accentParticles, accentColor, gatherReach: reach, particleField: 'continuous-photo-lattice',
        inkTiming: 'particle-arrival', outputSurface: 'complete',
        cards: cards.map((c, index) => ({ id: c.entry.id, instance: index, x: c.x, cut: c.p * cw, progress: c.p, version: c.entry.imageUrl,
          inkFront: scanInkFront(c.p * cw, cw), inkStart: scanInkFront(c.p * cw, cw, .92),
          sampleState: c.code.dataset.sampleState, colors: c.preview?.colors ?? null, brightness: c.preview?.brightness ?? null })) };
    },
    destroy() {
      disposed = true; events.abort(); resize.disconnect(); theme.disconnect(); modal.disconnect(); intro.disconnect(); cancelAnimationFrame(raf);
      cancelDrag(); pendingPreviews.clear();
      for (const card of cards) { card.life.abort(); void cardMaterial.then(m => m.releaseCardMaterial(card.el)); }
      cardsEl.replaceChildren(); codesEl.replaceChildren(); canvas.width = canvas.height = 0;
    }
  };
}
