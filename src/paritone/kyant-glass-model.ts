/* Copyright 2025 Kyant
 * SPDX-License-Identifier: Apache-2.0
 * Port of internal/Shaders.kt and effects/Lens.kt at 65ab177e90e5c1d8c62e70cf7755841982da65f6.
 * PARITONE changes: CPU geometry in CSS pixels and defined degenerate normals.
 */
export type Radii = readonly [number, number, number, number];
export type Lens = { height: number; amount: number; depth: boolean; dispersion: boolean };

// Dispersion offset, followed by upstream RGBA weights.
export const SPECTRUM = [
  [1, 1 / 3.5, 0, 0, 1 / 7],
  [2 / 3, 1 / 3.5, 1 / 7, 0, 1 / 7],
  [1 / 3, 1 / 3.5, 1 / 3.5, 0, 1 / 7],
  [0, 0, 1 / 3.5, 0, 1 / 7],
  [-1 / 3, 0, 1 / 3.5, 1 / 3, 1 / 7],
  [-2 / 3, 0, 0, 1 / 3, 1 / 7],
  [-1, 1 / 7, 0, 1 / 3, 1 / 7],
] as const;

function normal(x: number, y: number) {
  const length = Math.hypot(x, y);
  return length ? [x / length, y / length] : [0, 0];
}

export function roundedField(x: number, y: number, w: number, h: number, radii: Radii) {
  const hw = w / 2, hh = h / 2;
  const cx = x - hw, cy = y - hh;
  const r = radii[cx >= 0 ? (cy <= 0 ? 1 : 2) : cy <= 0 ? 0 : 3];
  const u = Math.abs(cx) - (hw - r), v = Math.abs(cy) - (hh - r);
  const sd = Math.hypot(Math.max(u, 0), Math.max(v, 0)) - r + Math.min(Math.max(u, v), 0);
  const gr = Math.min(r * 1.5, hw, hh);
  const a = Math.abs(cx) - (hw - gr), b = Math.abs(cy) - (hh - gr);
  const [gx, gy] = a >= 0 || b >= 0
    ? normal(Math.max(a, 0), Math.max(b, 0))
    : a >= b ? [1, 0] : [0, 1];
  return { sd, nx: Math.sign(cx) * gx, ny: Math.sign(cy) * gy, cx, cy, hw, hh };
}

export function lensVector(field: ReturnType<typeof roundedField>, lens: Lens) {
  const { sd, nx, ny, cx, cy, hw, hh } = field;
  if (lens.height <= 0 || lens.amount <= 0 || -sd >= lens.height) return [0, 0, 0];
  const x = 1 + Math.min(sd, 0) / lens.height;
  // Lens.kt passes the negative amount to AGSL: sample toward the interior.
  const d = -(1 - Math.sqrt(1 - x * x)) * lens.amount;
  const [rx, ry] = lens.depth ? normal(cx, cy) : [0, 0];
  const [gx, gy] = normal(nx + rx, ny + ry);
  return [d * gx, d * gy, lens.dispersion ? (cx * cy) / (hw * hh) : 0];
}

export function highlight(field: ReturnType<typeof roundedField>, ambient: boolean, angle = Math.PI / 4, falloff = 1) {
  const d = field.nx * Math.cos(angle) + field.ny * Math.sin(angle);
  return { white: !ambient || d >= 0, intensity: Math.abs(d) ** falloff };
}
