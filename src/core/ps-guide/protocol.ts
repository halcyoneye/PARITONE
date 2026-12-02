import type {
  GuideMode,
  GuideCommand,
  PsOperationGuide,
  GuideRecipe,
  GuideProgress,
} from "./types.ts";
import type { PsGuideSnapshot } from "../project-types.ts";
import type { HighlightRisk } from "./images.ts";

export interface GuideSnapshot {
  projectToken: string;
  projectName: string;
  mode: GuideMode;
  guide?: {
    recipe: GuideRecipe;
    progress: GuideProgress;
    calibration?: {
      round: number;
      id: string;
      error: PsOperationGuide["recipe"]["error"];
      fingerprint: string;
      pending: boolean;
      history: { recipe: GuideRecipe; progress: GuideProgress }[];
    };
  };
  legacy?: PsGuideSnapshot;
  status:
    "idle" | "waiting" | "stale" | "missing-source" | "no-result" | "ready";
  readOnly: boolean;
  disabled?: boolean;
  task?: { id: string; stage: string; candidates: number };
  error: string;
  notice: string;
  saveStatus: string;
  targetKey?: string;
  referenceReview?: "checking" | "unavailable" | "clear" | "gray-mismatch";
  referenceAccepted?: boolean;
  referenceConsent?: string;
  highlights?: HighlightRisk[][];
  imageCalibrationId?: string;
  images: {
    source?: string;
    reference?: string;
    target?: string;
    actual?: string;
    previews: string[];
  };
  confirmation?: { key: string; name: string; source: string; actual: string };
  pinned?: boolean;
}
export interface GuideEnvelope {
  projectToken: string;
  recipeId: string | null;
  command: GuideCommand;
}
export interface GuideBridge {
  open: () => Promise<{ disabled: boolean }>;
  getSnapshot: () => Promise<GuideSnapshot | null>;
  publish: (
    snapshot: GuideSnapshot,
    currentProjectToken: string,
  ) => Promise<void>;
  command: (envelope: GuideEnvelope) => Promise<void>;
  pin: (value: boolean) => Promise<boolean>;
  back?: () => Promise<void>;
  onSnapshot: (callback: (snapshot: GuideSnapshot) => void) => () => void;
  onCommand: (callback: (envelope: GuideEnvelope) => void) => () => void;
  onFlush: (callback: (action:'flush'|'status'|'save'|'discard',token:string|undefined,
    isAborted:()=>boolean,onAbort:(cancel:()=>void)=>void) => Promise<{status:'ok'|'clean'|'dirty';token?:string}>) => () => void;
  onCapture?: (callback: () => GuideEnvelope | null) => () => void;
}
export function isGuideCommand(v: unknown): v is GuideCommand {
  if (!v || typeof v !== "object") return false;
  const c = v as Record<string, unknown>;
  if (
    [
      "generate",
      "cancel",
      "refresh",
      "export-lut",
      "save",
      "attach",
      "legacy",
      "refine",
      "discard-import",
    ].includes(c.type as string)
  )
    return true;
  if (c.type === "view" || c.type === "copy")
    return (
      c.layerId === null ||
      (typeof c.layerId === "string" && c.layerId.length < 200)
    );
  if (c.type === "complete" || c.type === "skip")
    return typeof c.layerId === "string" && c.layerId.length < 200;
  if (c.type === "adopt-preview") return typeof c.key === "string" && c.key.length <= 36;
  if (c.type === "confirm-import") return typeof c.key === "string" && c.key.length <= 36;
  if (c.type === "mode") return c.mode === "brief" || c.mode === "detailed";
  if (c.type === "scroll")
    return (
      typeof c.scrollTop === "number" &&
      Number.isFinite(c.scrollTop) &&
      c.scrollTop >= 0 &&
      c.scrollTop < 1e7
    );
  return (
    c.type === "import" &&
    c.bytes instanceof ArrayBuffer &&
    c.bytes.byteLength > 0 &&
    c.bytes.byteLength <= 512 * 1024 * 1024 &&
    typeof c.name === "string" &&
    c.name.length < 1024
  );
}
