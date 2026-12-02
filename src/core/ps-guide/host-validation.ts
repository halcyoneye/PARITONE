/** Verified by scripts/ps-guide-host*.mjs, not a claim of PS 27 support. */
export const HOST_VALIDATION = {
  modelVersion: 2,
  photoshop: "26.0.0",
  locale: "zh_CN",
  depths: [8, 16],
  cases: 80,
  meanLimit: 0.5,
  p95Limit: 1.5,
  evidence: "verification/ps-guide-rebuild-20261105/host/model-validation.json",
  pending: [
    "Photoshop 27.x",
    "24 real-photo host cases",
    "10-person usability study",
  ],
} as const;
