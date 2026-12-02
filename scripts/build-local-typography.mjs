import { createHash } from "node:crypto";
import {
  existsSync,
  lstatSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";

const checkout = realpathSync(fileURLToPath(new URL("../", import.meta.url)));
const scratch = join(checkout, ".build");
export const sourceConfig = join(checkout, ".typography-sources.local.json");
const outDir = join(scratch, "typography-local");
const fontNames = ["leeeaf.ttf", "olive.ttf", "passeggero.otf", "signs.ttf"];

export async function buildLocalTypography(sourcePaths) {
  for (const path of [scratch, outDir]) {
    if (
      existsSync(path) &&
      (!lstatSync(path).isDirectory() || realpathSync(path) !== path)
    ) {
      throw new Error(
        `Local typography output must be a real checkout directory: ${path}`,
      );
    }
  }

  const sources = sourcePaths ?? JSON.parse(readFileSync(sourceConfig, "utf8"));
  if (
    !Array.isArray(sources) ||
    sources.length !== fontNames.length ||
    sources.some((path) => typeof path !== "string" || !path.trim())
  ) {
    throw new Error(`Expected four original font paths in ${sourceConfig}`);
  }
  const originals = sources.map((path) =>
    realpathSync(resolve(checkout, path)),
  );
  const folder = "fonts/local-typography";
  const fonts = fontNames.map((name, i) => {
    const source = readFileSync(originals[i]);
    const signature = name.endsWith(".otf") ? 0x4f54544f : 0x00010000;
    if (source.length < 12 || source.readUInt32BE(0) !== signature) {
      throw new Error(
        `Expected an original ${name} font file in argument ${i + 1}`,
      );
    }
    return {
      name,
      source,
      sha256: createHash("sha256").update(source).digest("hex"),
    };
  });
  const typography = readFileSync(
    join(checkout, "src/paritone/typography-local.css"),
  );

  await build({
    mode: "local-typography",
    build: { outDir },
    plugins: [
      {
        name: "paritone-local-typography",
        enforce: "pre",
        transform(code, id) {
          if (
            !/\/src\/paritone\/(brand-foundation|distill-theme)\.css$/.test(
              id.replaceAll("\\", "/"),
            )
          )
            return;
          // The release styles own these flat declarations; do not register old faces in the candidate.
          return code.replace(/@font-face\s*\{[^{}]*\}/g, "");
        },
        transformIndexHtml: {
          order: "post",
          handler(html) {
            if (!html.includes('<html lang="zh-CN">'))
              throw new Error("Expected a PARITONE entry document");
            return html.replace(
              '<html lang="zh-CN">',
              '<html lang="zh-CN" data-local-typography>',
            );
          },
        },
        generateBundle() {
          for (const { name, source } of fonts)
            this.emitFile({
              type: "asset",
              fileName: `${folder}/${name}`,
              source,
            });
          this.emitFile({
            type: "asset",
            fileName: `${folder}/faces.css`,
            source: typography,
          });
          this.emitFile({
            type: "asset",
            fileName: `${folder}/manifest.json`,
            source: JSON.stringify(
              {
                localOnly: true,
                fonts: fonts.map(({ name, sha256, source }) => ({
                  name,
                  sha256,
                  bytes: source.length,
                })),
              },
              null,
              2,
            ),
          });
        },
      },
      {
        name: "paritone-local-typography-link",
        transformIndexHtml: {
          order: "post",
          handler() {
            return [
              {
                tag: "link",
                attrs: { rel: "stylesheet", href: `/${folder}/faces.css` },
                injectTo: "head-prepend",
              },
            ];
          },
        },
      },
    ],
  });
  if (sourcePaths)
    writeFileSync(sourceConfig, JSON.stringify(originals, null, 2) + "\n");
  console.log(`Local desktop fonts built: ${outDir}`);
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const args = process.argv.slice(2);
  if (
    realpathSync(process.cwd()) !== checkout ||
    (args.length !== 0 && args.length !== fontNames.length)
  ) {
    throw new Error(
      "From the PARITONE checkout: node scripts/build-local-typography.mjs <Leeeaf.ttf> <Olive.ttf> <Passeggero.otf> <Zcool.ttf>",
    );
  }
  await buildLocalTypography(args.length ? args : undefined);
}
