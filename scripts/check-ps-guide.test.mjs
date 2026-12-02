import assert from "node:assert/strict";
import { test } from "node:test";
import { isClose } from "../src/core/ps-guide/acceptance.ts";
import { generateGuide } from "../src/core/ps-guide/fit.ts";
import { compareImported, highlightReview, previewPixels, referenceReview } from "../src/core/ps-guide/images.ts";
import { IDENTITY_POINTS } from "../src/core/ps-guide/models.ts";
import { isOperationGuide, completeLayer, retainPrefix } from "../src/core/ps-guide/progress.ts";
import { isGuideCommand } from "../src/core/ps-guide/protocol.ts";
import { guideComparison } from "../src/core/ps-guide/review.ts";
import { copyRecipe, describeLayer, layerRows } from "../src/core/ps-guide/text.ts";
import { newProgress } from "../src/core/ps-guide/types.ts";

const cube = `LUT_3D_SIZE 2\n${Array.from({ length: 8 }, (_, i) => [i & 1, (i >> 1) & 1, i >> 2].join(" ")).join("\n")}`;
const rgb = (data, alpha) => ({ width: data.length / 3, height: 1, data: Float32Array.from(data), maxValue: 1, alpha: alpha && Float32Array.from(alpha) });
const a = rgb([0.2, 0.4, 0.8, 0.2, 0.5, 1, 0.3, 0.4, 0.6]);
const toTop = { tool: "rgb-curves", channels: { red: IDENTITY_POINTS, green: IDENTITY_POINTS, blue: [{ input: 0, output: 0 }, { input: 200, output: 255 }, { input: 255, output: 255 }] } };
const tone = { tool: "tone-curve", points: IDENTITY_POINTS };
const hsl = { tool: "hue-saturation", colorize: false, ranges: { master: { hue: -3, saturation: 1, lightness: 0 } } };
const selective = { tool: "selective-color", method: "relative", ranges: { whites: { cyan: -8, magenta: -1, yellow: 2, black: 0 } } };
const fitSource = rgb(Array.from({ length: 64 }, (_, i) => [i / 63, (63 - i) / 63, 0.4]).flat());
const generated = generateGuide({ cube, source: fitSource, bitDepth: 8, projectToken: "test", inputKey: "a+t", targetKey: "t" });
const recipe = { ...generated, layers: [tone, toTop, hsl, selective].map((adjustment, i) => ({ id: `l${i}`, name: `layer ${i}`, gain: 1, blendMode: "normal", opacity: 100, mask: "all", adjustment })) };

test("both modes and copied recipe preserve Photoshop fields, signs and preparation", () => {
  for (const mode of ["brief", "detailed"]) {
    const [curve, channels, hue, color] = recipe.layers.map((l) => describeLayer(l, mode));
    assert.match(curve.action, /0 和 255 端点，只填「输出」/);
    assert.match(channels.action, /红、绿、蓝.*一个调整层.*RGB 主曲线保持默认/);
    assert.match(hue.action, /关闭「着色」，不动范围带边界/);
    assert.deepEqual(layerRows(recipe.layers[2]).map((r) => r.value), ["关闭", "-3", "+1", "0"]);
    assert.match(color.action, /相对.*四个百分比框.*不转 CMYK/);
    assert.deepEqual(layerRows(recipe.layers[3]).map((r) => r.value), ["相对（Relative）", "-8%", "-1%", "+2%", "0%"]);
    assert.match(copyRecipe(recipe, mode), /打开原图 A.*转换为配置文件.*穿透/s);
    assert.match(copyRecipe(recipe, mode, null, true), /打开导出 C 时使用的 PSD/);
    assert.match(curve.defaults, /100% · 全白蒙版 · 不剪贴/);
  }
});

test("calibration keeps the exact existing group and overall acceptance boundaries", () => {
  const e = { mean: 2, p95: 5, groups: { color: { count: 16, mean: 2.5 } } };
  const b = { groups: { color: { mean: 2.2 } } };
  assert.equal(isClose(e, b), true);
  assert.equal(isClose({ ...e, p95: 5.01 }, b), false);
  assert.equal(isClose({ ...e, mean: 2.01 }, b), false);
  assert.equal(isClose(e, { groups: {} }), false);
  assert.equal(isClose({ ...e, groups: { color: { count: 15, mean: 20 } } }, b), true);
  assert.equal(compareImported(a, a, cube).error.mean, 0);
});

test("reference review separates grayscale/color and missing or transparent data", () => {
  const t = previewPixels(a, cube, []).target;
  const mono = rgb([0.4, 0.4, 0.4, 0.7, 0.7, 0.7]);
  assert.equal(referenceReview(mono, t), "gray-mismatch");
  assert.equal(referenceReview(mono, previewPixels(mono, cube, []).target), "clear");
  assert.equal(referenceReview(a, t), "clear");
  assert.equal(referenceReview(undefined, t), "unavailable");
  assert.equal(referenceReview(rgb([1, 0, 0], [0]), t), "unavailable");
});

test("only an increase over both the preceding result and T triggers highlighter", () => {
  const r = highlightReview(a, cube, [tone, toTop, tone], 8);
  assert.deepEqual(r, [[], [{ channel: 2, previous: 1/3, current: 2/3, target: 1/3 }], []]);
  assert.deepEqual(highlightReview(a, cube, [toTop], 16), [r[1]]);
  assert.deepEqual(highlightReview(a, cube, [toTop], 8, rgb([0,0,1, 0,0,1, 0,0,1])), [[]]);
  assert.deepEqual(highlightReview(rgb([...a.data], [0, 1, 1]), cube, [toTop], 8), [[]]);
  assert.equal(highlightReview(rgb([1,1,1], [0]), cube, [toTop], 8), undefined);
  const whiteTarget = `LUT_3D_SIZE 2\n${Array(8).fill("1 1 1").join("\n")}`;
  assert.deepEqual(highlightReview(a, whiteTarget, [toTop], 8), [[]]);
});

test("comparison falls back without a stale actual or difference and never scores B", () => {
  const images = { source: "a", reference: "b", target: "t", previews: ["p0", "p1"], actual: "c" };
  assert.equal(guideComparison({ images }, "actual", 1).second.src, "c");
  assert.equal(guideComparison({ images }, "difference", 1).overlay, "t");
  assert.deepEqual(guideComparison({ images }, "reference", 1).first, { kind: "reference", src: "b" });
  assert.equal(guideComparison({ images: { ...images, actual: undefined } }, "reference", 1).second.src, "t");
  assert.equal(guideComparison({ images: { ...images, actual: undefined } }, "difference", 1).mode, "predicted");
  assert.equal(guideComparison({ images: { source: "a", previews: [] } }, "difference", 0).mode, "source");
  assert.equal(guideComparison({ images: { previews: [] } }, "actual", 0).mode, undefined);
  assert.equal(guideComparison({ images, guide: { calibration: { pending: true } } }, "predicted", 1).mode, "source");
});

test("old saved scheme remains valid; unchanged recorded prefix survives a skip", () => {
  const saved = { recipe: { ...recipe, validation: "photoshop-26" }, progress: completeLayer(recipe, newProgress(recipe), "l0") };
  assert.equal(isOperationGuide(saved), true);
  assert.equal(generated.validation, "unverified");
  const next = { ...recipe, id: "next", layers: [recipe.layers[0], ...recipe.layers.slice(2)] };
  assert.deepEqual(retainPrefix(saved, next).completed, ["l0"]);
  assert.equal(retainPrefix(saved, next).viewedId, "l2");
  assert.equal(isGuideCommand({ type: "adopt-preview", key: "valid" }), true);
  assert.equal(isGuideCommand({ type: "confirm-import" }), false);
});
