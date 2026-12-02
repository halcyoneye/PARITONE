// Pure display geometry for the detached PS guide window. Electron screen
// coordinates are DIPs, so this module performs clamping only, never scaling.
export const GUIDE_MIN_WIDTH = 360;
export const GUIDE_MIN_HEIGHT = 420;
export const GUIDE_DEFAULT_WIDTH = 440;
export const GUIDE_DEFAULT_HEIGHT = 720;
export const GUIDE_EDGE_MARGIN = 16;
export const GUIDE_TOP_OFFSET = 30;

const finite = (value) => Number.isFinite(value);

export function fitWindowBounds(saved, workArea, options = {}) {
  const minWidth = options.minWidth ?? GUIDE_MIN_WIDTH;
  const minHeight = options.minHeight ?? GUIDE_MIN_HEIGHT;
  const defaultWidth = options.defaultWidth ?? GUIDE_DEFAULT_WIDTH;
  const defaultHeight = options.defaultHeight ?? GUIDE_DEFAULT_HEIGHT;
  const margin = options.margin ?? GUIDE_EDGE_MARGIN;
  const topOffset = options.topOffset ?? GUIDE_TOP_OFFSET;
  const width = Math.min(workArea.width, Math.max(minWidth, finite(saved.width) ? saved.width : defaultWidth));
  const height = Math.min(workArea.height, Math.max(minHeight, finite(saved.height) ? saved.height : defaultHeight));
  const x = Math.max(workArea.x, Math.min(workArea.x + workArea.width - width, finite(saved.x) ? saved.x : workArea.x + workArea.width - width - margin));
  const y = Math.max(workArea.y, Math.min(workArea.y + workArea.height - height, finite(saved.y) ? saved.y : workArea.y + topOffset));
  return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) };
}

export function selectDisplay(displays, saved) {
  if (!displays.length) return null;
  const primary = displays.find((d) => d.isPrimary) ?? displays[0];
  if (!finite(saved.x) || !finite(saved.y)) return primary;
  const center = { x: saved.x + (finite(saved.width) ? saved.width : GUIDE_DEFAULT_WIDTH) / 2, y: saved.y + (finite(saved.height) ? saved.height : GUIDE_DEFAULT_HEIGHT) / 2 };
  return displays.find((d) => center.x >= d.bounds.x && center.x < d.bounds.x + d.bounds.width && center.y >= d.bounds.y && center.y < d.bounds.y + d.bounds.height) ?? primary;
}
