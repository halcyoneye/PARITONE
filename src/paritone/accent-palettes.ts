export const DEFAULT_ACCENT_PALETTE = "paritone-purple";
export type ColorTheme = "light" | "dark";
type PaletteColors = readonly [primary: string, focus: string, glass: string];

// Display order: eight common presets, then four additional presets.
export const ACCENT_PALETTES = [
  [DEFAULT_ACCENT_PALETTE, "PARITONE 紫", ["#70518F", "#765293", "#A180B5"], ["#BDA5D8", "#D2B8EC", "#BB99CE"]],
  ["cobalt", "钴蓝", ["#365DA2", "#3156A5", "#7384D3"], ["#9DB8F3", "#B6CCFF", "#A1A9F0"]],
  ["peacock", "孔雀青", ["#286268", "#24747B", "#59A6A0"], ["#86CAC9", "#A6E2DF", "#81CFC4"]],
  ["fir", "冷杉绿", ["#385D4C", "#3B6B54", "#72A287"], ["#9FC8B0", "#B6DFC5", "#9DC8AD"]],
  ["amber", "琥珀金", ["#795018", "#875A19", "#C99A53"], ["#E7BD7A", "#F3D19A", "#E2B978"]],
  ["terracotta", "陶土铜", ["#854D3D", "#904F3A", "#C0826E"], ["#E2A590", "#F4BCA8", "#DDA48D"]],
  ["wineberry", "酒莓红", ["#793B58", "#894064", "#AD6C90"], ["#D59BB5", "#EAB2CF", "#D397B6"]],
  ["graphite", "石墨灰", ["#505050", "#595959", "#919191"], ["#B9B9B9", "#D3D3D3", "#B6B6B6"]],
  ["deep-sea", "深海蓝", ["#315A73", "#2E6380", "#6794AF"], ["#9CBED5", "#B1D5EB", "#91B9D2"]],
  ["moss", "苔藓橄榄", ["#535D37", "#5B692D", "#9EA86B"], ["#B8C593", "#D1DBA9", "#C1CD98"]],
  ["smoke-rose", "烟玫瑰", ["#765362", "#805C6E", "#B58D9C"], ["#CCA9B7", "#E4C2D1", "#CBA6B7"]],
  ["silver-blue", "银蓝灰", ["#4A596C", "#4D6076", "#8D9EB3"], ["#AEBBCD", "#C6D3E2", "#AFBDD0"]],
] as const satisfies readonly (readonly [id: string, label: string, light: PaletteColors, dark: PaletteColors])[];

export const COMMON_PALETTE_COUNT = 8;
export type AccentPalette = (typeof ACCENT_PALETTES)[number][0];
const palettes = new Map(ACCENT_PALETTES.map((palette) => [palette[0], palette]));

export function isAccentPalette(value: unknown): value is AccentPalette {
  return typeof value === "string" && palettes.has(value as AccentPalette);
}

export function normalizeAccentPalette(value: unknown): AccentPalette {
  return isAccentPalette(value) ? value : DEFAULT_ACCENT_PALETTE;
}

export function accentPalette(id: AccentPalette) {
  return palettes.get(id) ?? ACCENT_PALETTES[0];
}

export function applyAccentPalette(root: HTMLElement, id: AccentPalette, theme: ColorTheme) {
  const palette = accentPalette(id);
  const [primary, focus, glass] = palette[theme === "dark" ? 3 : 2];
  const values = {
    "--palette-primary": primary,
    "--palette-focus": focus,
    "--palette-glass": glass,
    "--palette-deep": palette[2][0],
  };
  for (const [key, value] of Object.entries(values)) {
    if (id === DEFAULT_ACCENT_PALETTE) root.style.removeProperty(key);
    else if (root.style.getPropertyValue(key) !== value) root.style.setProperty(key, value);
  }
  if (root.dataset.accentPalette !== id) root.dataset.accentPalette = id;
}
