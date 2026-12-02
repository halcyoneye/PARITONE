import type { GuideError } from "./types.ts";

// Shared acceptance line for a rendered guide. The host matrix and the offline
// probe must agree on this rule; lowering it is a product decision, not a tune.
export const CLOSE_MEAN = 2;
export const CLOSE_P95 = 5;
export const GROUP_MIN_COUNT = 16;
export const GROUP_TOLERANCE = 0.3;

export interface FitTuning {
  trainLimit: number;
  bucketCap: number;
  colorStrideDivisor: number;
  coordinateIncrements: number[];
  acceptMean: number;
  acceptHeldMean: number;
  acceptHeldP95: number;
  maxLayers: number;
}

// Defaults reproduce the 1.1.0 fitter exactly. Experiments pass a partial
// override; production never does.
export const DEFAULT_FIT_TUNING: FitTuning = {
  trainLimit: 900,
  bucketCap: 24,
  colorStrideDivisor: 80000,
  coordinateIncrements: [16, 8, 4, 2, 1],
  acceptMean: 0.025,
  acceptHeldMean: 0.01,
  acceptHeldP95: 0.2,
  maxLayers: 12,
};

export function isClose(error: GuideError, baseline: GuideError): boolean {
  return (
    error.mean <= CLOSE_MEAN &&
    error.p95 <= CLOSE_P95 &&
    Object.entries(error.groups).every(
      ([key, group]) =>
        group.count < GROUP_MIN_COUNT ||
        group.mean <= Math.max(CLOSE_MEAN, (baseline.groups[key]?.mean ?? 0) + GROUP_TOLERANCE),
    )
  );
}
