import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { build } from "esbuild";

// Use the same colour engine entry that build-processing bundles. This regression
// runs even on a new checkout without desktop/generated or the native helpers.
const root = resolve(import.meta.dirname, "..");
const built = await build({
  absWorkingDir: root,
  entryPoints: ["desktop/processing-identity.mjs"],
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  plugins: [
    {
      name: "test-processing-inputs",
      setup(b) {
        b.onResolve({ filter: /^\.\/generated\/color-engine\.mjs$/ }, () => ({
          path: resolve(root, "src/core/color/match.ts"),
        }));
        b.onResolve({ filter: /^sharp$/ }, () => ({
          path: import.meta.resolve("sharp"),
          external: true,
        }));
      },
    },
  ],
});
const { assertTaskImplementation } = await import(
  "data:text/javascript;base64," +
    Buffer.from(built.outputFiles[0].contents).toString("base64")
);
const identity = { fingerprint: "b".repeat(64), engineVersion: 4 };
const hashes = {
  fixed: "503c8fde0cc38e0c2ccd0be7f7d675aa74b5f123a0b85e61449ea82ace2a1986",
  refit: "c454823574b0de5617f4576e65dc74821b9d753bba38cc0f311e0c6c04c9454e",
};
for (const mode of ["fixed", "refit"])
  test(`persisted ${mode} tasks retain existing processor and engine checks`, () => {
    const task = {
      mode,
      spec: { format: "png" },
      recipe: { engineVersion: 4, cubeVersion: 2, colorSpace: "srgb" },
      options: { toneStrength: 0.5 },
      cube: "frozen LUT",
      reference: "ref",
      raw: { componentFingerprint: "a".repeat(64) },
      processorFingerprint: identity.fingerprint,
      engineVersion: 4,
      taskVersion: 2,
      recipeHash: hashes[mode],
    };
    for (const taskVersion of [1, 2]) {
      const persisted = { ...task, taskVersion };
      assert.doesNotThrow(() => assertTaskImplementation(persisted, identity));
      assert.throws(
        () =>
          assertTaskImplementation(persisted, {
            ...identity,
            fingerprint: "c".repeat(64),
          }),
        /图片处理实现已变/,
      );
      const changedEngine = () =>
        assertTaskImplementation(persisted, { ...identity, engineVersion: 5 });
      if (mode === "fixed") assert.doesNotThrow(changedEngine);
      else assert.throws(changedEngine, /拟合引擎版本已变/);
    }
    assert.throws(
      () =>
        assertTaskImplementation(
          { ...task, options: { toneStrength: 0.9 } },
          identity,
        ),
      /任务配方已更改/,
    );
    const old = () =>
      assertTaskImplementation({ mode, engineVersion: 2 }, identity);
    if (mode === "fixed") assert.doesNotThrow(old);
    else assert.throws(old, /旧逐张拟合/);
  });
