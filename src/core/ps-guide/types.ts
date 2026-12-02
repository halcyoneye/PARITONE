/** Versioned, numeric guide protocol. UI prose is never a parameter source. */
export const GUIDE_VERSION = 4;
export const MODEL_VERSION = 2;
export const TOOLS = [
  "tone-curve",
  "rgb-curves",
  "hue-saturation",
  "selective-color",
] as const;
export type GuideTool = (typeof TOOLS)[number];
export type GuideMode = "brief" | "detailed";
export type CurvePoint = { input: number; output: number };
export type ColorRange =
  "reds" | "yellows" | "greens" | "cyans" | "blues" | "magentas";
export type SelectiveRange = ColorRange | "whites" | "neutrals" | "blacks";
export type GuideAdjustment =
  | { tool: "tone-curve"; points: CurvePoint[] }
  | {
      tool: "rgb-curves";
      channels: Record<"red" | "green" | "blue", CurvePoint[]>;
    }
  | {
      tool: "hue-saturation";
      colorize: false;
      ranges: Partial<
        Record<
          "master" | ColorRange,
          { hue: number; saturation: number; lightness: number }
        >
      >;
    }
  | {
      tool: "selective-color";
      method: "relative";
      ranges: Partial<
        Record<
          SelectiveRange,
          { cyan: number; magenta: number; yellow: number; black: number }
        >
      >;
    };

export interface GuideError {
  mean: number;
  p95: number;
  max: number;
  count: number;
  groups: Record<string, { mean: number; p95: number; count: number }>;
}
export interface GuideLayer {
  id: string;
  name: string;
  adjustment: GuideAdjustment;
  blendMode: "normal";
  opacity: 100;
  mask: "all";
  gain: number;
}
export interface GuideRecipe {
  version: typeof GUIDE_VERSION;
  modelVersion: number;
  id: string;
  inputKey: string;
  targetKey: string;
  projectToken: string;
  bitDepth: 8 | 16;
  colorSpace: "srgb";
  layers: GuideLayer[];
  baseline: GuideError;
  error: GuideError;
  quality: "identity" | "close" | "limited" | "unavailable";
  stopReason:
    "quality" | "converged" | "layer-limit" | "time-limit" | "no-gain";
  validation: "photoshop-26" | "photoshop-27" | "unverified";
  createdAt: number;
}
export interface GuideProgress {
  recipeId: string;
  viewedId: string | null;
  completed: string[];
  skipped: string[];
  scrollTop: number;
  finished: boolean;
}
export interface GuideAnalysisImage {
  width: number;
  height: number;
  originalWidth: number;
  originalHeight: number;
  data: Float32Array;
  alpha?: Float32Array;
}
export interface GuideCalibration {
  id: string;
  round: number;
  fingerprint: string;
  image: GuideAnalysisImage;
  error: GuideError;
  history: { recipe: GuideRecipe; progress: GuideProgress }[];
  /** Imported result is being reviewed; existing layers must not be applied to it again. */
  pending: boolean;
}
export interface PsOperationGuide {
  recipe: GuideRecipe;
  progress: GuideProgress;
  calibration?: GuideCalibration;
}
export type GuideCommand =
  | { type: "adopt-preview" | "confirm-import"; key: string }
  | {
      type:
        | "generate"
        | "cancel"
        | "refresh"
        | "export-lut"
        | "save"
        | "attach"
        | "legacy";
    }
  | { type: "view"; layerId: string | null }
  | { type: "complete" | "skip"; layerId: string }
  | { type: "scroll"; scrollTop: number }
  | { type: "mode"; mode: GuideMode }
  | { type: "copy"; layerId: string | null }
  | { type: "import"; bytes: ArrayBuffer; name: string }
  | { type: "refine" | "discard-import" };

const record = (x: unknown): x is Record<string, unknown> =>
  !!x && typeof x === "object" && !Array.isArray(x);
const number = (x: unknown, min: number, max: number): x is number =>
  typeof x === "number" && Number.isInteger(x) && x >= min && x <= max;
const curves = (x: unknown): x is CurvePoint[] =>
  Array.isArray(x) &&
  x.length >= 2 &&
  x.length <= 9 &&
  x.every(
    (p, i) =>
      record(p) &&
      number(p.input, 0, 255) &&
      number(p.output, 0, 255) &&
      (!i || (p.input > x[i - 1].input && p.output >= x[i - 1].output)),
  ) &&
  x[0].input === 0 &&
  x.at(-1).input === 255;
export function isGuideAdjustment(x: unknown): x is GuideAdjustment {
  if (!record(x)) return false;
  if (x.tool === "tone-curve") return curves(x.points);
  if (x.tool === "rgb-curves")
    return (
      record(x.channels) &&
      ["red", "green", "blue"].every((k) =>
        curves(x.channels && (x.channels as Record<string, unknown>)[k]),
      )
    );
  if (!record(x.ranges) || Object.keys(x.ranges).length === 0) return false;
  const hue = [
    "master",
    "reds",
    "yellows",
    "greens",
    "cyans",
    "blues",
    "magentas",
  ];
  if (x.tool === "hue-saturation")
    return (
      x.colorize === false &&
      Object.entries(x.ranges).every(
        ([k, v]) =>
          hue.includes(k) &&
          record(v) &&
          number(v.hue, -180, 180) &&
          number(v.saturation, -100, 100) &&
          number(v.lightness, -100, 100),
      )
    );
  if (x.tool === "selective-color")
    return (
      x.method === "relative" &&
      Object.entries(x.ranges).every(
        ([k, v]) =>
          [...hue.slice(1), "whites", "neutrals", "blacks"].includes(k) &&
          record(v) &&
          ["cyan", "magenta", "yellow", "black"].every((p) =>
            number(v[p], -100, 100),
          ),
      )
    );
  return false;
}
export const isGuideMode = (x: unknown): x is GuideMode =>
  x === "brief" || x === "detailed";
export const newProgress = (r: GuideRecipe): GuideProgress => ({
  recipeId: r.id,
  viewedId: r.layers[0]?.id ?? null,
  completed: [],
  skipped: [],
  scrollTop: 0,
  finished: r.layers.length === 0,
});
