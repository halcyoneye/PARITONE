/** Versioned sensor development recipe; matching LUTs operate on its sRGB result. */
export interface RawSettings {
  whiteBalance: "as-shot" | "auto";
  exposure: number;
  temperature: number;
  tint: number;
  highlights: number;
  shadows: number;
}
export interface RawRecipe {
  schemaVersion: 1;
  backend?: "photocraft" | "libraw";
  settings: RawSettings;
  sourceHash: string;
  componentFingerprint: string;
  colorPolicy: 1;
  metadata: {
    make?: string;
    model?: string;
    format?: string;
    asShotAvailable?: boolean;
    [key: string]: unknown;
  };
  look: unknown;
  wbMultipliers: number[];
  warnings: string[];
  baselineHash: string;
  width: number;
  height: number;
}
export interface RawPhoto extends RawRecipe {
  baseline: Blob;
  baselineAssetId?: string;
  preview?: Blob;
}
