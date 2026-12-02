import type { RgbImage } from "./color/statistics.ts";

/** Shapes returned by the narrow IPC bridge in desktop/preload.cjs. */
export interface DesktopAnalysis {
  width: number;
  height: number;
  bitDepth: number;
  profile?: string;
  format: string;
  orientation: number;
  hasAlpha: boolean;
  preview: Uint8Array<ArrayBuffer>;
  pixels: RgbImage;
}
export interface DesktopImportResult extends DesktopAnalysis {
  mediaId: string;
  developedMediaId?: string;
  raw?: import("./raw-types.ts").RawRecipe;
  baselineBytes?: Uint8Array<ArrayBuffer>;
}
export interface DesktopProgress {
  requestId: string;
  stage: string;
  percent: number;
}
export interface DesktopFilmCraftFit {
  cube: string;
  parameters: import("./project-types.ts").StoredProject["parameters"];
  engine: import("./match-engine.ts").FilmCraftEngineIdentity;
}
export interface DesktopFilmCraftRequest {
  action: "filmcraft-fit";
  source: string;
  reference: string;
  options: import("./color/match.ts").MatchOptions;
  requestId: string;
}
export interface DesktopTaskItem {
  id: string;
  name: string;
  state: string;
  error?: string;
}
export interface DesktopTask {
  id: string;
  name?: string;
  state: string;
  mode: "fixed" | "refit";
  taskVersion?: number;
  engineVersion?: number;
  processorFingerprint?: string;
  recipe?: { engineVersion?: number; cubeVersion?: number; colorSpace?: string };
  spec: { format: string };
  output: string;
  items: DesktopTaskItem[];
  storageError?: string;
}

export interface TaskSummary extends Pick<DesktopTask,'id'|'name'|'state'|'mode'|'spec'|'output'>{total:number;success:number;failed:number;conflict:number}
export interface TaskUpdate {revision:number;error:string;task:TaskSummary|null}
export type OutputVerificationStatus = 'verified'|'missing'|'changed'|'incomplete'|'offline'|'unverifiable';
export interface OutputVerification {
  state: 'checked';
  checkedAt: number;
  items: {id:string;status:OutputVerificationStatus}[];
}
export const batchActions=['batch-resume','batch-pause','batch-cancel','batch-relocate','batch-retry-copy','batch-report'] as const;
export type BatchAction=typeof batchActions[number];
export interface CaptionState {
  maximized: boolean;
  fullScreen: boolean;
  nativeSnap: boolean;
  generation: number;
}

export interface CaptionRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  dpr: number;
  generation: number;
}

export interface DesktopCaption {
  getState(): Promise<CaptionState | undefined>;
  run(command: "minimize" | "toggle-maximize" | "close"): void;
  reportRect(rect: CaptionRect | null): void;
  onState(callback: (state: CaptionState) => void): () => void;
  onVisual(callback: (state: number) => void): () => void;
}

/** True only inside the packaged desktop shell, which injects this flag. */
declare global {
  interface Window {
    paritoneDesktopHost?: {
      desktop?: boolean;
      version?: string;
      caption?: DesktopCaption;
      setWindowAppearance?: (appearance: { paper: string; caption: string }) => void;
      setInterfaceZoom?: (preference: import("../paritone/interface-zoom").InterfaceZoom) => Promise<void>;
      onInterfaceZoom?: (callback: (state: import("../paritone/interface-zoom").ZoomState) => void) => () => void;
      onInterfaceZoomIntent?: (callback: (value: import("../paritone/interface-zoom").InterfaceZoom) => void) => () => void;
      onWindowVisibility?: (callback: (visible: boolean) => void) => () => void;
      isWindowVisible?: () => boolean;
      onDownload?: (callback: (download: { url: string; filename: string; state: "completed" | "cancelled" | "interrupted" }) => void) => () => void;
      guide?: import("./ps-guide/protocol.ts").GuideBridge;
      image?: {
        (request: DesktopFilmCraftRequest): Promise<DesktopFilmCraftFit>;
        (request: {
          action: "import";
          name?:string;
          raw?:import("./raw-types.ts").RawRecipe;
          baselineBytes?:Uint8Array;
          settings?:import("./raw-types.ts").RawSettings;
          bytes: Uint8Array;
          requestId?: string;
        }): Promise<DesktopImportResult>;
        (request: {
          action: "raw-develop";
          mediaId:string;
          raw?:import("./raw-types.ts").RawRecipe;
          settings:import("./raw-types.ts").RawSettings;
          requestId?:string;
        }): Promise<DesktopImportResult>;
        (request: {
          action: "raw-preview";
          mediaId: string;
          raw: import("./raw-types.ts").RawRecipe;
          settings: import("./raw-types.ts").RawSettings;
          requestId: string;
        }): Promise<{ preview: Uint8Array<ArrayBuffer>; width: number; height: number }>;
        (request: {
          action: "guide-analysis";
          bytes: Uint8Array;
          requestId?: string;
        }): Promise<DesktopAnalysis>;
        (request: {
          action: "region";
          mediaId: string;
          cube: string;
          region: { x: number; y: number; width: number; height: number };
          requestId?: string;
        }): Promise<{ bytes: Uint8Array; width: number; height: number }>;
        (request: {
          action: "cache-usage";
        }): Promise<{ bytes: number; count: number; error?: string }>;
        (request: {
          action: "export";
          developOnly?:boolean;
          format: string;
          name: string;
          mediaId?: string;
          cube: string;
          requestId?: string;
        }): Promise<{ cancelled:true; saved?:never } | { saved:true; cancelled?:never }>;
        (request: { action: "cancel"; requestId: string }): Promise<boolean>;
        (request: { action: "tasks" }): Promise<DesktopTask[]>;
        (request: { action: "tasks-status" }): Promise<string>;
        (request:{action:'task-revision'}):Promise<number>;
        (request:{action:'task-summaries'}):Promise<{revision:number;error:string;tasks:TaskSummary[]}>;
        (request:{action:'task-page';id:string;page:number}):Promise<{page:number;total:number;items:DesktopTaskItem[]}>;
        (request:{action:'cache-clear';keep:string[]}):Promise<{freed:number}>;
        (request:{action:BatchAction;id:string;itemId?:string}):Promise<boolean>;
        (request:{action:'batch-verify-outputs';id:string}):Promise<OutputVerification|null>;
        (request:{action:'batch-remake-output';id:string;itemId:string;expected:'missing'|'changed'|'incomplete'}):Promise<boolean>;
        (request:{action:'batch-create';name:string;mode:'fixed'|'refit';format:string;cube:string;rawSettings?:import('./raw-types.ts').RawSettings;reference?:string;options:import('./project-types.ts').StoredProject['parameters'];matchEngine?:import('./match-engine.ts').MatchEngine;recipe:Pick<import('./project-types.ts').StoredProject,'engineVersion'|'cubeVersion'|'colorSpace'|'resultEngine'>}):Promise<{id:string}[]|null>;
      };
      onProgress?: (callback: (progress: DesktopProgress) => void) => () => void;
      onTasks?: (callback: (tasks: TaskUpdate) => void) => () => void;
    };
  }
}
export const isDesktop =
  window.paritoneDesktopHost?.desktop === true ||
  /\bElectron\//.test(navigator.userAgent);
export const desktopVersion = window.paritoneDesktopHost?.version ?? "";
if (isDesktop) document.documentElement.dataset.desktop = "true";
