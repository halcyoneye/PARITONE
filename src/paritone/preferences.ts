import { readParitoneStorage, writeParitoneStorage } from "../core/storage.ts";
import { normalizeInterfaceZoom, type InterfaceZoom } from "./interface-zoom";
import { applyAccentPalette, isAccentPalette, normalizeAccentPalette, type AccentPalette, type ColorTheme } from "./accent-palettes.ts";

export const PREFERENCES_KEY = "paritone-settings";
export interface Preferences {
  interfaceZoom: InterfaceZoom;
  frameRate: 30 | 60;
  reduced: boolean;
  quality: "low" | "medium" | "high";
  colorTheme: ColorTheme;
  accentPalette: AccentPalette;
  sound: boolean;
  music: boolean;
  guideMode: "detailed" | "brief";
  homeProjectPhotos: boolean;
  [key: string]: unknown;
}
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);

let syncedAppearance = "";
function syncWindowAppearance(root: HTMLElement, theme: ColorTheme, palette: AccentPalette) {
  const host = window.paritoneDesktopHost;
  const key = `${theme}:${palette}`;
  if (!host?.setWindowAppearance || key === syncedAppearance) return;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return;
  const styles = getComputedStyle(root);
  // Convert CSS color-mix() to the opaque sRGB hex format the native frame accepts.
  const toHex = (token: string) => {
    ctx.fillStyle = styles.getPropertyValue(token).trim();
    ctx.fillRect(0, 0, 1, 1);
    return `#${Array.from(ctx.getImageData(0, 0, 1, 1).data.subarray(0, 3),
      (channel) => channel.toString(16).padStart(2, "0")).join("")}`;
  };
  host.setWindowAppearance({ paper: toHex("--paper"), caption: toHex("--window-caption") });
  syncedAppearance = key;
}

export class UserPreferences {
  values: Preferences;
  favorites: Set<string>;
  constructor() {
    let stored: Record<string, unknown> = {},
      favorites: string[] = [];
    try {
      stored = readParitoneStorage(
        localStorage,
        PREFERENCES_KEY,
        {},
        object,
      );
      favorites = readParitoneStorage(
        localStorage,
        "paritone-saved",
        [],
        (v): v is string[] =>
          Array.isArray(v) && v.every((s) => typeof s === "string"),
      );
    } catch {}
    this.values = {
      ...stored,
      interfaceZoom: normalizeInterfaceZoom(stored.interfaceZoom),
      frameRate: stored.frameRate === 30 ? 30 : 60,
      reduced:
        typeof stored.reduced === "boolean"
          ? stored.reduced
          : matchMedia("(prefers-reduced-motion: reduce)").matches,
      quality:
        stored.fusionQuality === "high"
          ? "high"
          : stored.fusionQuality === "low"
            ? "low"
            : "medium",
      colorTheme: stored.colorTheme === "dark" ? "dark" : "light",
      accentPalette: normalizeAccentPalette(stored.accentPalette),
      sound: stored.sound === true,
      music: stored.music === true,
      guideMode: stored.guideMode === "brief" ? "brief" : "detailed",
      homeProjectPhotos: stored.homeProjectPhotos === true,
    };
    this.favorites = new Set(favorites);
    this.apply();
  }
  apply() {
    const root = document.documentElement;
    const { colorTheme, accentPalette, reduced } = this.values;
    if (root.dataset.theme !== colorTheme) root.dataset.theme = colorTheme;
    if (root.dataset.reduced !== String(reduced)) root.dataset.reduced = String(reduced);
    const motion = reduced ? "reduced" : "full";
    if (root.dataset.motion !== motion) root.dataset.motion = motion;
    applyAccentPalette(root, accentPalette, colorTheme);
    syncWindowAppearance(root, colorTheme, accentPalette);
  }
  update(patch: Partial<Preferences>) {
    if ("homeProjectPhotos" in patch && typeof patch.homeProjectPhotos !== "boolean") return;
    if ("guideMode" in patch && patch.guideMode !== "brief" && patch.guideMode !== "detailed") return;
    if ("accentPalette" in patch && !isAccentPalette(patch.accentPalette)) return;
    if ("interfaceZoom" in patch) patch = { ...patch, interfaceZoom: normalizeInterfaceZoom(patch.interfaceZoom) };
    if ("accentPalette" in patch || "interfaceZoom" in patch) {
      // Commit before applying so a failed write cannot desynchronize the two windows.
      const next = { ...this.values, ...patch };
      this.persist(next);
      Object.assign(this.values, next);
      this.apply();
      return;
    }
    Object.assign(this.values, patch);
    this.apply();
    this.persist(this.values);
  }
  private persist(values: Preferences) {
    const { quality, ...rest } = values;
    writeParitoneStorage(localStorage, PREFERENCES_KEY, {
      ...rest,
      fusionQuality: quality,
    });
  }
  toggleFavorite(id: string) {
    if (this.favorites.has(id)) this.favorites.delete(id);
    else this.favorites.add(id);
    writeParitoneStorage(localStorage, "paritone-saved", [...this.favorites]);
  }
}
