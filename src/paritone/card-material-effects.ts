export { sampleHomePreview as describePreview } from './home-preview';
import { attachOpaqueCard, attachOpaquePanel } from "./opaque-card-adapter";
export { releaseOpaqueCard as releaseCardMaterial, opaqueCardStats } from "./opaque-card-adapter";
export { opaqueContextElement } from "./opaque-material-renderer";

/** Presentation only. The actual OPAQUE shader renders from the decoded preview. */
export function applyCardMaterial(surface: HTMLElement, colors?: string[]) {
  if (!surface.isConnected) return;
  if (!surface.classList.contains('ptcm-photo')) {
    surface.classList.add('ptcm-photo');
    for (const kind of ['glow', 'edge']) {
      const layer = document.createElement('span');
      layer.className = 'ptcm-' + kind;
      layer.setAttribute('aria-hidden', 'true');
      surface.append(layer);
    }
  }
  if (colors) for (const [i, name] of ['--ptcm-a', '--ptcm-b'].entries()) {
    const color = colors[i + 1];
    if (/^#[0-9a-f]{6}$/i.test(color)) surface.style.setProperty(name, color);
  }
  if (surface.matches(".archive-card")) attachOpaquePanel(surface);
  else attachOpaqueCard(surface);
}

export function decorateArchives(content: HTMLElement) {
  content.querySelectorAll<HTMLElement>(".archive-card").forEach(card => applyCardMaterial(card));
}

export function tintProject(card: Element | undefined, colors?: string[]) {
  const cover=card?.querySelector<HTMLElement>('.project-cover');
  if(cover)applyCardMaterial(cover,colors);
}
export function decorateProjects(content: HTMLElement, sampled: Map<string,string[]>) {
  content.querySelectorAll<HTMLElement>('[data-project]').forEach(card=>tintProject(card,sampled.get(card.dataset.project!)));
}

