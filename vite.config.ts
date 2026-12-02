import { defineConfig } from "vite";
import { existsSync, readdirSync, rmdirSync, unlinkSync } from "node:fs";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
// Node 24.13 aborts (0xC0000409) inside fs.rm/fs.cp for some Windows paths —
// including this workspace. unlink/rmdir are unaffected, so clean the out dir
// ourselves and let Vite skip its own recursive removal.
const removeTree = (target: string) => {
  if (!existsSync(target)) return;
  for (const entry of readdirSync(target, { withFileTypes: true })) {
    const path = `${target}/${entry.name}`;
    if (entry.isDirectory()) removeTree(path);
    else unlinkSync(path);
  }
  rmdirSync(target);
};
// The browser shows a window only once it has painted a first frame, and the app bundle is a ~1 MB
// module whose evaluation blocks that frame for a few hundred ms on an integrated GPU. index.html
// carries the entry screen as static markup, so the same document can paint it first and fetch the
// module afterwards; build output hands the parsed module tag over to this loader.
const bootAfterPaint = (src: string) => `<script>
      // Paint the entry screen before evaluating the app: that first frame is what reveals the
      // window, and the bundle's evaluation would otherwise hold it back by several hundred ms.
      (function () {
        var booted = false;
        function boot() {
          if (booted) return;
          booted = true;
          var script = document.createElement("script");
          script.type = "module";
          script.crossOrigin = "anonymous";
          script.src = "${src}";
          document.head.appendChild(script);
        }
        requestAnimationFrame(function () { requestAnimationFrame(boot); });
        // PARITONE renders from requestAnimationFrame, so a document that never gets a frame is already
        // broken; this only keeps such a document from waiting on the module forever.
        setTimeout(boot, 1000);
      })();
    </script>`;
let outDir = "";
export default defineConfig({
  base: "/",
  server: {
    watch: {
      ignored: [
        "**/release/**",
        "**/verification/**",
        "**/desktop/generated/**",
      ],
    },
  },
  build: {
    emptyOutDir: true,
    manifest: true,
    rollupOptions: {
      input: {main:resolve("index.html"),guide:resolve("guide.html")},
      output: {
        manualChunks(id) {
          const normalized = id.replaceAll("\\", "/");
          if (normalized.includes("/node_modules/three/"))
            return "three-vendor";
        },
      },
    },
  },
  plugins: [
    {
      name: "clean-out-dir",
      apply: "build",
      configResolved(config) {
        outDir = resolve(config.build.outDir);
        if (outDir !== config.root) removeTree(outDir);
      },
    },
    {
      name: "boot-after-first-paint",
      apply: "build",
      transformIndexHtml: {
        order: "post",
        handler(html: string) {
          const tag =
            /<script type="module" crossorigin src="([^"]+)"><\/script>/;
          const match = tag.exec(html);
          if (!match)
            throw new Error(
              "boot-after-first-paint: no entry module tag in html",
            );
          const loader = bootAfterPaint(match[1]);
          const body = loader.replace(/^<script>|<\/script>$/g, "");
          const hash = createHash("sha256").update(body).digest("base64");
          const policy = `script-src 'self' 'sha256-${hash}';`;
          return html
            .replace(/script-src 'self';/, policy)
            .replace(tag, loader);
        },
      },
    },
  ],
});
