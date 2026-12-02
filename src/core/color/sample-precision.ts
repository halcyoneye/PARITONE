/** Provenance of the current samples, not a promise of effective source bits. */
export interface SamplePrecision {
  schemaVersion: 1;
  producer: {
    id: "desktop-analysis";
    version: 1;
    sharp: string | null;
    vips: string | null;
  };
  source: {
    format: string | null;
    /** Decoder-reported metadata; it may be inferred rather than a file tag. */
    reportedBitsPerSample: number | null;
    decoderDepth: string | null;
    embeddedIccSha256: string | null;
    effectiveBitDepth: "unknown";
  };
  processing: {
    sourceColorPolicy: "embedded-icc" | "assume-srgb";
    untaggedUshortSrgbPreparation: boolean;
    destination: "srgb";
    encoding: "srgb";
    orientation: {
      reported: number | null;
      operation: "autoOrient";
      width: number;
      height: number;
    };
    resize: {
      applied: boolean;
      width: number;
      height: number;
      maximumWidth: 1800;
      maximumHeight: 1800;
      fit: "inside";
      withoutEnlargement: true;
      kernel: "lanczos3";
    };
    alpha: { representation: "straight"; opaqueChannelAdded: boolean };
  };
  quantization: {
    stage: "analysis-raw-after-colour-management-and-resize";
    sampleType: "uint16";
    maximumCode: 65535;
    normalizedStep: number;
    /** The sample grid does not prove which quantization rounding was used. */
    quantizationErrorBound: "unknown";
  };
  storage: {
    arrayType: "Float32Array";
    normalizationDivisor: 65535;
    /** Only normalized ushort -> Float32, excluding every upstream operation. */
    maxAbsoluteStorageError: number;
  };
  upstreamError: {
    decode: "unknown";
    colorManagement: "unknown";
    resampling: "unknown";
    endToEndAbsoluteError: "unknown";
  };
}
