import { createHash } from "node:crypto";

/**
 * @param {{width: number, height: number, format?: string, bitsPerSample?: number,
 * depth?: string, icc?: Uint8Array, orientation?: number, hasAlpha?: boolean}} metadata
 * @param {{width: number, height: number}} surface
 * @param {{sharp?: string, vips?: string}} versions
 * @returns {import("../src/core/color/sample-precision.ts").SamplePrecision}
 */
export function analysisPrecision(metadata, surface, versions) {
  return {
    schemaVersion: 1,
    producer: { id: "desktop-analysis", version: 1, sharp: versions.sharp ?? null, vips: versions.vips ?? null },
    source: {
      format: metadata.format ?? null,
      reportedBitsPerSample: metadata.bitsPerSample ?? null,
      decoderDepth: metadata.depth ?? null,
      embeddedIccSha256: metadata.icc ? createHash("sha256").update(metadata.icc).digest("hex") : null,
      effectiveBitDepth: "unknown",
    },
    processing: {
      sourceColorPolicy: metadata.icc ? "embedded-icc" : "assume-srgb",
      untaggedUshortSrgbPreparation: !metadata.icc && metadata.depth === "ushort",
      destination: "srgb",
      encoding: "srgb",
      orientation: { reported: metadata.orientation ?? null, operation: "autoOrient",
        width: metadata.width, height: metadata.height },
      resize: { applied: metadata.width !== surface.width || metadata.height !== surface.height,
        width: surface.width, height: surface.height, maximumWidth: 1800, maximumHeight: 1800,
        fit: "inside", withoutEnlargement: true, kernel: "lanczos3" },
      alpha: { representation: "straight", opaqueChannelAdded: !metadata.hasAlpha },
    },
    quantization: {
      stage: "analysis-raw-after-colour-management-and-resize",
      sampleType: "uint16", maximumCode: 65535, normalizedStep: 1 / 65535,
      quantizationErrorBound: "unknown",
    },
    storage: { arrayType: "Float32Array", normalizationDivisor: 65535,
      maxAbsoluteStorageError: 2 ** -25 },
    upstreamError: { decode: "unknown", colorManagement: "unknown", resampling: "unknown",
      endToEndAbsoluteError: "unknown" },
  };
}
