import test from "node:test";
import assert from "node:assert/strict";
import { LUTCubeLoader } from "three/addons/loaders/LUTCubeLoader.js";
import { FloatType } from "three";
import {
  identityLut,
  toCube,
  fromCube,
  applyLut,
} from "../src/core/color/match.ts";
test("independent Cube reader preserves identity at every non-symmetric corner", () => {
  const cube = toCube(identityLut(2));
  const parsed = new LUTCubeLoader().setType(FloatType).parse(cube);
  const d = parsed.texture3D.image.data;
  for (let b = 0; b < 2; b++)
    for (let g = 0; g < 2; g++)
      for (let r = 0; r < 2; r++) {
        const i = ((b * 2 + g) * 2 + r) * 4;
        assert.deepEqual(Array.from(d.slice(i, i + 3)), [r, g, b]);
      }
});
test("asymmetric LUT survives standard interchange without channel transpose", () => {
  const lut = identityLut(3);
  for (let i = 0; i < lut.data.length; i += 3) {
    lut.data[i] *= 0.31;
    lut.data[i + 1] *= 0.67;
    lut.data[i + 2] *= 0.89;
  }
  const p = fromCube(toCube(lut))!;
  for (const rgb of [
    [1, 0, 0],
    [0, 0, 1],
    [0.21, 0.63, 0.37],
  ]) {
    const a = applyLut(lut, ...(rgb as [number, number, number])),
      b = applyLut(p, ...(rgb as [number, number, number]));
    assert.ok(
      Math.abs(a.r - b.r) < 1e-6 &&
        Math.abs(a.g - b.g) < 1e-6 &&
        Math.abs(a.b - b.b) < 1e-6,
    );
  }
});
test("mixed 1D, bad domain and invalid size fail explicitly", () => {
  const s = toCube(identityLut(2));
  assert.equal(fromCube(s + "\nLUT_1D_SIZE 2"), null);
  assert.equal(
    fromCube(s.replace("DOMAIN_MIN 0.0 0.0 0.0", "DOMAIN_MIN -1 0 0")),
    null,
  );
  assert.equal(fromCube(s.replace("LUT_3D_SIZE 2", "LUT_3D_SIZE 2x")), null);
});
