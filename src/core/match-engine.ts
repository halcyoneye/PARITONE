export type MatchEngine = "paritone" | "filmcraft";

export interface FilmCraftEngineIdentity {
  id: "filmcraft";
  upstreamVersion: string;
  adapterVersion: number;
  componentFingerprint: string;
}

export interface FilmCraftMeasurements {
  samples: number;
  meanRgbShift: number;
  meanLumaChange: number;
  nearBlackBefore: number;
  nearBlackAfter: number;
  nearWhiteBefore: number;
  nearWhiteAfter: number;
}
