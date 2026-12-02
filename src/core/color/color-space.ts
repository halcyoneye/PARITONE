// Colour-space primitives for the Paritone matching engine.
//
// Everything downstream works in CIELAB (D65, 2° observer) because the product
// separates colour from tone: L* carries the tonal structure while a*/b* carry
// chroma, and ΔE00 is defined in this space so acceptance can be quantified.
//
// V1 assumes sRGB input. Encoded sRGB values are converted through the inverse
// transfer function before any mixing, because averaging encoded RGB is wrong.

/** sRGB (IEC 61966-2-1) to linear RGB. */
export function srgbToLinear(value: number): number {
  const v = value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  return v;
}

/** Linear RGB back to encoded sRGB. */
export function linearToSrgb(value: number): number {
  const v = value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055;
  return v;
}

/** Linear sRGB to XYZ, D65 white point. */
const LINEAR_TO_XYZ = [
  [0.4124564, 0.3575761, 0.1804375],
  [0.2126729, 0.7151522, 0.072175],
  [0.0193339, 0.119192, 0.9503041],
] as const;

/** XYZ to linear sRGB, D65 white point. */
const XYZ_TO_LINEAR = [
  [3.2404542, -1.5371385, -0.4985314],
  [-0.969266, 1.8760108, 0.041556],
  [0.0556434, -0.2040259, 1.0572252],
] as const;

/** D65 reference white, matching the matrices above. */
const WHITE = { x: 0.95047, y: 1, z: 1.08883 } as const;

const EPSILON = 216 / 24389;
const KAPPA = 24389 / 27;

const f = (t: number) => (t > EPSILON ? Math.cbrt(t) : (KAPPA * t + 16) / 116);
const fInverse = (t: number) => {
  const cubed = t ** 3;
  return cubed > EPSILON ? cubed : (116 * t - 16) / KAPPA;
};

export interface Lab {
  L: number;
  a: number;
  b: number;
}

/** Encoded sRGB triple (0–1 each) to CIELAB. */
export function srgbToLab(r: number, g: number, b: number): Lab {
  const lr = srgbToLinear(r);
  const lg = srgbToLinear(g);
  const lb = srgbToLinear(b);
  const x = LINEAR_TO_XYZ[0][0] * lr + LINEAR_TO_XYZ[0][1] * lg + LINEAR_TO_XYZ[0][2] * lb;
  const y = LINEAR_TO_XYZ[1][0] * lr + LINEAR_TO_XYZ[1][1] * lg + LINEAR_TO_XYZ[1][2] * lb;
  const z = LINEAR_TO_XYZ[2][0] * lr + LINEAR_TO_XYZ[2][1] * lg + LINEAR_TO_XYZ[2][2] * lb;
  const fx = f(x / WHITE.x);
  const fy = f(y / WHITE.y);
  const fz = f(z / WHITE.z);
  return { L: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz) };
}

/** CIELAB back to encoded sRGB. Values are not clipped here. */
export function labToSrgb({ L, a, b }: Lab): { r: number; g: number; b: number } {
  const fy = (L + 16) / 116;
  const fx = fy + a / 500;
  const fz = fy - b / 200;
  const x = fInverse(fx) * WHITE.x;
  const y = fInverse(fy) * WHITE.y;
  const z = fInverse(fz) * WHITE.z;
  const lr = XYZ_TO_LINEAR[0][0] * x + XYZ_TO_LINEAR[0][1] * y + XYZ_TO_LINEAR[0][2] * z;
  const lg = XYZ_TO_LINEAR[1][0] * x + XYZ_TO_LINEAR[1][1] * y + XYZ_TO_LINEAR[1][2] * z;
  const lb = XYZ_TO_LINEAR[2][0] * x + XYZ_TO_LINEAR[2][1] * y + XYZ_TO_LINEAR[2][2] * z;
  return { r: linearToSrgb(lr), g: linearToSrgb(lg), b: linearToSrgb(lb) };
}

/** Chroma in CIELAB. */
export const chroma = ({ a, b }: Lab) => Math.hypot(a, b);

/** Hue angle in degrees, 0–360. */
export const hueAngle = ({ a, b }: Lab) => {
  const degrees = (Math.atan2(b, a) * 180) / Math.PI;
  return degrees < 0 ? degrees + 360 : degrees;
};

export const clamp01 = (value: number) => (value < 0 ? 0 : value > 1 ? 1 : value);
export const clamp = (value: number, min: number, max: number) =>
  value < min ? min : value > max ? max : value;

/**
 * CIE ΔE2000 colour difference. Used to quantify how far a mapping lands from
 * its target, so acceptance is a number rather than an impression.
 */
export function deltaE2000(first: Lab, second: Lab): number {
  const { L: L1, a: a1, b: b1 } = first;
  const { L: L2, a: a2, b: b2 } = second;
  // Identical colours are exactly zero: the formula below evaluates every
  // delta to zero and takes sqrt(0), so the shortcut cannot change a result.
  // It matters because the baked lattice clamps large regions onto the same
  // corner values, and those edges are re-measured on every relaxation pass.
  if (L1 === L2 && a1 === a2 && b1 === b2) return 0;
  const C1 = Math.hypot(a1, b1);
  const C2 = Math.hypot(a2, b2);
  const Cbar = (C1 + C2) / 2;
  const Cbar7 = Cbar ** 7;
  const G = 0.5 * (1 - Math.sqrt(Cbar7 / (Cbar7 + 25 ** 7)));
  const a1p = (1 + G) * a1;
  const a2p = (1 + G) * a2;
  const C1p = Math.hypot(a1p, b1);
  const C2p = Math.hypot(a2p, b2);

  // Inlined hue angles: the helper closure was allocated twice per call, which
  // dominated the profile once the relaxation sweep became the hot path.
  let h1p: number;
  if (a1p === 0 && b1 === 0) h1p = 0;
  else {
    const degrees1 = (Math.atan2(b1, a1p) * 180) / Math.PI;
    h1p = degrees1 < 0 ? degrees1 + 360 : degrees1;
  }
  let h2p: number;
  if (a2p === 0 && b2 === 0) h2p = 0;
  else {
    const degrees2 = (Math.atan2(b2, a2p) * 180) / Math.PI;
    h2p = degrees2 < 0 ? degrees2 + 360 : degrees2;
  }

  const dLp = L2 - L1;
  const dCp = C2p - C1p;
  let dhp = 0;
  if (C1p * C2p !== 0) {
    dhp = h2p - h1p;
    if (dhp > 180) dhp -= 360;
    else if (dhp < -180) dhp += 360;
  }
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin((dhp * Math.PI) / 360);

  const Lbarp = (L1 + L2) / 2;
  const Cbarp = (C1p + C2p) / 2;
  let hbarp: number;
  if (C1p * C2p === 0) hbarp = h1p + h2p;
  else {
    hbarp = (h1p + h2p) / 2;
    if (Math.abs(h1p - h2p) > 180) hbarp += h1p + h2p < 360 ? 180 : -180;
  }

  const T =
    1 -
    0.17 * Math.cos(((hbarp - 30) * Math.PI) / 180) +
    0.24 * Math.cos((2 * hbarp * Math.PI) / 180) +
    0.32 * Math.cos(((3 * hbarp + 6) * Math.PI) / 180) -
    0.2 * Math.cos(((4 * hbarp - 63) * Math.PI) / 180);

  const dTheta = 30 * Math.exp(-(((hbarp - 275) / 25) ** 2));
  const Cbarp7 = Cbarp ** 7;
  const Rc = 2 * Math.sqrt(Cbarp7 / (Cbarp7 + 25 ** 7));
  const Sl = 1 + (0.015 * (Lbarp - 50) ** 2) / Math.sqrt(20 + (Lbarp - 50) ** 2);
  const Sc = 1 + 0.045 * Cbarp;
  const Sh = 1 + 0.015 * Cbarp * T;
  const Rt = -Math.sin((2 * dTheta * Math.PI) / 180) * Rc;
  const dLTerm = dLp / Sl;
  const dCTerm = dCp / Sc;
  const dHTerm = dHp / Sh;

  return Math.sqrt(
    dLTerm ** 2 + dCTerm ** 2 + dHTerm ** 2 + Rt * dCTerm * dHTerm,
  );
}
