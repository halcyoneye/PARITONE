export const GLASS_VARIANTS = ["core", "tide-glass", "merge", "ordinary", "text", "choice", "icon", "danger", "surface"] as const;
export type GlassVariant = (typeof GLASS_VARIANTS)[number];

/** Explicit action identity wins over the appearance or current loading label. */
export function glassRole(button: HTMLButtonElement): GlassVariant {
  const explicit = button.dataset.glassVariant as GlassVariant | undefined;
  if (explicit && GLASS_VARIANTS.includes(explicit))
    return explicit;
  if (
    button.matches(
      ".brand,.logo,.reference-slot,.project-cover,.archive-open,.card,.home-recent",
    )
  )
    return "surface";
  if (
    button.matches(
      '.danger,[data-delete],[data-action="batch-cancel"],[value="delete"]',
    )
  )
    return "danger";
  if (button.matches(".close-button,.icon,.favorite")) return "icon";
  // Primary actions declare their identity at the producing template. These
  // defaults describe containers only: focus and ARIA state never promote a CTA.
  if (button.matches('[role="menuitem"],.og-option,.og-outline button'))
    return "text";
  if (button.matches('.segmented button,.category-tabs button,.recipe-tabs button,.layer-list button,.og-modes button,.og-compare-tabs button,.og-group-selector button'))
    return "choice";
  if (button.matches('.og-group-trigger')) return "ordinary";
  if (
    button.matches(
      '.app-header nav button,.menu-grid button,.text,.text-button,.og-link,#home-pause,.search-trigger,.menu-trigger,.card-info h2 button,.og-outline button,.og-group-list button,[role="menuitem"]',
    )
  )
    return "text";
  return "ordinary";
}
