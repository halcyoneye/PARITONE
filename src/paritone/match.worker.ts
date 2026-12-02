import {
  matchImages,
  MatchPreparationCache,
  applyLut,
  measureFilmLut,
  toCube,
  fromCube,
  type MatchOptions,
} from "../core/color/match";
import type { RgbImage } from "../core/color/statistics";
import { ENGINE_VERSION } from "../core/engine-version";

let frames: { source: RgbImage; reference: RgbImage | null } | undefined;
let preparation: MatchPreparationCache | undefined;

self.onmessage = (
  event: MessageEvent<{
    source?: RgbImage;
    reference?: RgbImage | null;
    options: MatchOptions;
    cube?: string;
    measureFilm?: boolean;
  }>,
) => {
  try {
    const { options, cube } = event.data;
    if (event.data.source) {
      frames = { source: event.data.source, reference: event.data.reference ?? null };
      preparation = frames.reference ? new MatchPreparationCache() : undefined;
    }
    if (!frames) throw new Error("缺少仿色照片");
    const {source, reference} = frames;
    const fit =
      reference && !cube ? matchImages(source, reference, options, preparation) : null;
    const lut = cube ? fromCube(cube) : fit?.lut;
    if (!lut) throw new Error("无法读取色彩转换数据");
    const divisor=source.maxValue??255;
    const rgba = new Uint8ClampedArray(source.width * source.height * 4);
    for (let i = 0, p = 0; i < source.data.length; i += 3, p += 4) {
      const value = applyLut(
        lut,
        source.data[i] / divisor,
        source.data[i + 1] / divisor,
        source.data[i + 2] / divisor,
      );
      rgba[p] = Math.round(value.r * 255);
      rgba[p + 1] = Math.round(value.g * 255);
      rgba[p + 2] = Math.round(value.b * 255);
      rgba[p + 3] = Math.round((source.alpha?.[i/3]??1)*255);
    }
    self.postMessage(
      {
        rgba,
        width: source.width,
        height: source.height,
        cube: cube || toCube(lut, "PARITONE"),
        measurements: event.data.measureFilm ? measureFilmLut(source,lut) : undefined,
        parameters: fit
          ? {
              ...options,
              intent: fit.parameters.intent,
              fittedEngine: ENGINE_VERSION,
              transfer: fit.parameters.transfer,
              diagnostics:{sourceSamples:fit.parameters.source.sampleCount,referenceSamples:fit.parameters.reference.sampleCount,neutralShare:fit.parameters.reference.neutralShare,sourceSpan:fit.parameters.source.L.quantile(.98)-fit.parameters.source.L.quantile(.02),referenceSpan:fit.parameters.reference.L.quantile(.98)-fit.parameters.reference.L.quantile(.02)},
              toneStrength: fit.parameters.toneStrength,
              styleStrength: fit.parameters.styleStrength,
              chromaStrength: fit.parameters.chromaStrength,
              neutralProtection: fit.parameters.neutralProtection,
              effectiveHueShift: fit.parameters.effectiveHueShift,
              modelHueShift: fit.parameters.modelHueShift,
              lutHueShift: fit.parameters.lutHueShift,
              matchDetails: fit.parameters.matchDetails,
              familyPolicies: fit.parameters.familyPolicies.map(
                (policy) => ({
                  name: policy.name,
                  status: policy.status,
                  hueShift: Math.round(policy.hueShift * 10) / 10,
                  confidence: Math.round(policy.confidence * 100) / 100,
                }),
              ),
              skinPolicy: fit.parameters.skinPolicy,
              chromaGain: fit.parameters.chromaGain,
              sourceClippedHigh: fit.parameters.sourceClippedHigh,
              sourceClippedLow: fit.parameters.sourceClippedLow,
              guideMetrics: {
                sourceL: [0.1, 0.25, 0.5, 0.75, 0.9].map((q) => fit.parameters.source.L.quantile(q)),
                referenceL: [0.1, 0.25, 0.5, 0.75, 0.9].map((q) => fit.parameters.toneReference.L.quantile(q)),
                sourceQuantiles: [0, 0.01, 0.05, 0.1, 0.25, 0.5, 0.75, 0.9, 0.95, 0.99, 1].map((q) => fit.parameters.source.L.quantile(q)),
                referenceQuantiles: [0, 0.01, 0.05, 0.1, 0.25, 0.5, 0.75, 0.9, 0.95, 0.99, 1].map((q) => fit.parameters.toneReference.L.quantile(q)),
                sourceHue: fit.parameters.source.dominantHue,
                referenceHue: fit.parameters.reference.dominantHue,
                sourceChroma: fit.parameters.source.medianChroma,
                referenceChroma: fit.parameters.reference.medianChroma,
                sourceA: fit.parameters.source.a.quantile(0.5),
                referenceA: fit.parameters.reference.a.quantile(0.5),
                sourceB: fit.parameters.source.b.quantile(0.5),
                referenceB: fit.parameters.reference.b.quantile(0.5),
                colorFamilies: Object.fromEntries(Object.entries(fit.parameters.reference.colorFamilies).map(([name, referenceFamily]) => [name, {
                  sourceShare: fit.parameters.source.colorFamilies[name]?.share ?? 0,
                  referenceShare: referenceFamily.share,
                  sourceHue: fit.parameters.source.colorFamilies[name]?.meanHue ?? 0,
                  referenceHue: referenceFamily.meanHue,
                  sourceChroma: fit.parameters.source.colorFamilies[name]?.meanChroma ?? 0,
                  referenceChroma: referenceFamily.meanChroma,
                }])),
              },
            }
          : null,
      },
      { transfer: [rgba.buffer] },
    );
  } catch (error) {
    self.postMessage({
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
