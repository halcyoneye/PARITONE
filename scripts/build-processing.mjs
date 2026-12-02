import { build } from "esbuild";
await build({
  entryPoints: ["src/core/color/match.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  banner: {
    js: "// @ts-nocheck -- generated bundle; checked by the native processing tests instead.",
  },
  outfile: "desktop/generated/color-engine.mjs",
});
