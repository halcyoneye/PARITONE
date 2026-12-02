export interface StoredPhoto {
  blob: Blob;
  assetId?: string;
  mediaId?: string;
  developedMediaId?: string;
  raw?: import("./raw-types.ts").RawPhoto;
  bitDepth?: number;
  profile?: string;
  width: number;
  height: number;
  /** Original file name, shown when reviewing a project. */
  name: string;
}

export type PsGuideRating = "feasible" | "limited" | "high-risk";

export type PsGuidePhase = "prepare" | "tone" | "color" | "local" | "review";

export interface PsGuideAction {
  order: number;
  text: string;
  control?: string;
}

export interface PsGuideParameter {
  label: string;
  value: string;
  range?: string;
  unit?: string;
  adjustmentDirection?: string;
  sourceMetric?: string;
}

export interface PsGuideDiagram {
  kind:
    | "layers"
    | "levels"
    | "curves"
    | "rgb-curves"
    | "color-balance"
    | "hue-saturation"
    | "selective-color"
    | "channel-mixer"
    | "mask"
    | "compare";
  before: Record<string, unknown>;
  after: Record<string, unknown>;
  animation: { durationMs: number; pauseMs: number; loop: boolean };
}

export interface PsGuideTrigger {
  label: string;
  reason: string;
}

export interface PsGuideObservation {
  focus: string;
  compare: string;
  correction: string;
}

export interface PsGuideStep {
  id: string;
  phase?: PsGuidePhase;
  title: string;
  tool: string;
  panelLocation?: string;
  objective?: string;
  action: string;
  actions?: PsGuideAction[];
  settings: string[];
  parameters?: PsGuideParameter[];
  rationale: string;
  check: string;
  checks?: string[];
  trigger?: PsGuideTrigger;
  observation?: PsGuideObservation;
  branch?: boolean;
  diagram?: PsGuideDiagram;
  completed: boolean;
}

export interface PsGuideSnapshot {
  key: string;
  recipeVersion?: number;
  rating: PsGuideRating;
  recommendation?: string;
  reasons: string[];
  limitations: string[];
  steps: PsGuideStep[];
}

/**
 * What the user wants from the reference: `natural` carries its warmth,
 * contrast and colour tendency while every object keeps its own colour;
 * `palette` takes its palette, so a colour may move into another family.
 */
export type MatchIntent = "natural" | "palette";

export interface MatchRecipe {
  rawDevelop?: Partial<Record<"source" | "reference", import("./raw-types.ts").RawSettings>>;
  styleStrength: number;
  intent: MatchIntent;
  toneStrength: number;
  chromaStrength: number;
  neutralProtection: number;
  warmProtection: number;
  toneUsesWholeReference: boolean;
  referenceRegion: { x: number; y: number; width: number; height: number } | null;
}

export interface StoredProject {
  /** Inputs used for the stored LUT. Absent on historical or unfitted results. */
  resultRecipe?: MatchRecipe;
  rawRecipes?: Partial<Record<"source"|"reference", import("./raw-types.ts").RawRecipe>>;
  variants?: Record<
    string,
    {
      rawDevelop?: Partial<Record<"source"|"reference", import("./raw-types.ts").RawSettings>>;
      styleStrength?: number;
      /** Absent in variants saved before the intent existed: read as natural. */
      intent?: MatchIntent;
      toneStrength: number;
      chromaStrength: number;
      neutralProtection: number;
      warmProtection: number;
      toneUsesWholeReference?: boolean;
      referenceRegion: {
        x: number;
        y: number;
        width: number;
        height: number;
      } | null;
    }
  >;
  resultStale?: boolean;
  matchEngine?: import("./match-engine.ts").MatchEngine;
  resultEngine?: import("./match-engine.ts").FilmCraftEngineIdentity;
  schemaVersion?: number;
  engineVersion?: number;
  cubeVersion?: number;
  colorSpace?: "srgb";
  migration?: "pending" | "ready";
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  /**
   * `managed` keeps a copy of both photos inside the app. `reference` keeps only
   * the result, leaving the photos where the user put them. The product offers both
   * because a managed copy is safe but costs disk, while a reference costs nothing
   * but breaks if the original moves.
   */
  mode: "managed" | "reference";
  source: StoredPhoto | null;
  reference: StoredPhoto | null;
  /** Adobe Cube text, so the LUT can be re-exported without re-fitting. */
  lut: string;
  /** Split before/after PNG, so the review view needs no re-fit either. */
  preview: Blob | null;
  /**
   * Legacy wire format: current editable controls plus measurements from the last fit.
   * The controls are not evidence of the inputs that produced an older LUT.
   *
   * Stored so a reopened project can show its own numbers instead of re-measuring them, which
   * is the same reason the cube and the preview are kept. The two clipping figures are the
   * exception: they are measurements of the source photo's pixels, so they are optional and a
   * project saved before this field existed simply reports one row fewer rather than a zero it
   * did not measure.
   */
  parameters: {
    filmCraftMeasurements?: import("./match-engine.ts").FilmCraftMeasurements;
    styleStrength?: number;
    /**
     * Absent in projects saved before the intent existed. Those were fitted by
     * an engine that never moved a colour out of its family, which is what
     * `natural` means, so they are read as natural.
     */
    intent?: MatchIntent;
    /**
     * The engine that computed the stored cube and preview. `engineVersion`
     * on the project also preserves provenance; ordinary saves do not stamp
     * old or unknown results with the current version.
     */
    fittedEngine?: number;
    /**
     * How much of the distance to the reference the fit removed, 0-1, measured
     * on the baked table. Optional: a project saved before it existed reports
     * one row fewer rather than a zero it did not measure.
     */
    transfer?: {
      colourGap: number;
      toneGap: number;
      colourClosure: number;
      toneClosure: number;
    };
    effectiveHueShift?: number;
    chromaGain?: number;
    toneStrength: number;
    chromaStrength: number;
    neutralProtection: number;
    warmProtection?: number;
    toneUsesWholeReference?: boolean;
    referenceRegion?: {
      x: number;
      y: number;
      width: number;
      height: number;
    } | null;
    diagnostics?: {
      sourceSamples: number;
      referenceSamples: number;
      neutralShare: number;
      sourceSpan: number;
      referenceSpan: number;
    };
    /** Optional for projects saved before sample-level fit diagnostics. */
    matchDetails?: import("./color/match.ts").MatchDetails;
    sourceClippedHigh?: number;
    sourceClippedLow?: number;
    guideMetrics?: {
      sourceL: number[];
      referenceL: number[];
      sourceHue: number;
      referenceHue: number;
      sourceChroma: number;
      referenceChroma: number;
      sourceA: number;
      referenceA: number;
      sourceB: number;
      referenceB: number;
      sourceQuantiles?: number[];
      referenceQuantiles?: number[];
      colorFamilies?: Record<
        string,
        {
          sourceShare: number;
          referenceShare: number;
          sourceHue: number;
          referenceHue: number;
          sourceChroma: number;
          referenceChroma: number;
        }
      >;
    };
  };
  psGuide?: PsGuideSnapshot;
  /** Additive guide protocol; old guides remain readable. No project-wide migration. */
  psOperationGuide?: import("./ps-guide/types.ts").PsOperationGuide;
}

/** Index entry kept in localStorage so listing does not open the database. */
export interface ProjectSummary {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  mode: StoredProject["mode"];
  thumbnail: string | null;
  preview?: Blob | null;
  bytes?: number;
  hasLut?: boolean;
  resultStale?: boolean;
  migration?: "pending" | "ready";
}

export interface Usage {
  count: number;
  bytes: number;
}
