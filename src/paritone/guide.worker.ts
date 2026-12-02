import {
  generateGuide,
  type GenerateGuideInput,
} from "../core/ps-guide/fit.ts";
import { previewPixels, compareImported, highlightReview, referenceReview } from "../core/ps-guide/images.ts";
import type { RgbImage } from "../core/color/statistics.ts";
import type { GuideAdjustment } from "../core/ps-guide/types.ts";
type Request = { id: string; projectToken: string; targetKey: string } & (
  | { kind: "generate"; input: GenerateGuideInput }
  | {
      kind: "preview";
      source: RgbImage;
      cube: string;
      adjustments: GuideAdjustment[];
      baseline?: RgbImage;
      reference?: RgbImage;
      bitDepth?: 8 | 16;
      reviewOriginalStack?: GuideAdjustment[];
    }
  | { kind: "assess"; source: RgbImage; actual: RgbImage; cube: string }
);
self.onmessage = (event: MessageEvent<Request>) => {
  const request = event.data,
    identity = {
      id: request.id,
      projectToken: request.projectToken,
      targetKey: request.targetKey,
    };
  try {
    if (request.kind === "generate") {
      const recipe = generateGuide(request.input, (stage, candidates) =>
        self.postMessage({ ...identity, progress: { stage, candidates } }),
      );
      self.postMessage({ ...identity, recipe });
    } else if (request.kind === "assess")
      self.postMessage({
        ...identity,
        comparison: compareImported(
          request.source,
          request.actual,
          request.cube,
        ),
      });
    else {
      const images = previewPixels(
        request.source,
        request.cube,
        request.adjustments,
        request.baseline,
      );
      const review = referenceReview(request.reference, images.target);
      const reviewed = request.reviewOriginalStack ?? request.adjustments;
      const highlights = request.bitDepth && reviewed.length
        ? highlightReview(request.source, request.cube, reviewed, request.bitDepth, request.reviewOriginalStack ? undefined : request.baseline)
        : undefined;
      self.postMessage({ ...identity, images, review, highlights });
    }
  } catch (e) {
    self.postMessage({
      ...identity,
      error: e instanceof Error ? e.message : String(e),
    });
  }
};
