import assert from "node:assert/strict";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import sharp from "sharp";
const [base, after] = process.argv.slice(2).map((x) => resolve(x));
const hash = (b) => createHash("sha256").update(b).digest("hex");
const load = (root, f) => import(pathToFileURL(join(root, "desktop", f)).href);
const results = [];
for (const root of [base, after]) {
  const { analysis, render } = await load(root, "image-processing.mjs"),
    { matchImages, toCube } = await load(root, "generated/color-engine.mjs");
  const files = ["source", "reference"].map((s) =>
    join(after, "public/fusion", s + ".jpg"),
  );
  const [a, b] = await Promise.all(
    files.map(async (p) => (await analysis(p, { withPreview: false })).pixels),
  );
  const { lut } = matchImages(a, b);
  const cube = toCube(lut, "PARITONE", "same-label");
  const output = await render(files[0], cube, { format: "png" });
  const pixels = await sharp(output.bytes).raw().toBuffer();
  results.push({
    lut: hash(Buffer.from(lut.data.buffer)),
    cube: hash(cube),
    pixels: hash(pixels),
    bytes: pixels.length,
  });
}
assert.deepEqual(results[0], results[1]);
console.log(JSON.stringify(results, null, 2));
