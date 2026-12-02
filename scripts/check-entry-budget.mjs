import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
const root = process.argv[2] || ".",
  dist = join(root, "dist"),
  manifest = JSON.parse(readFileSync(join(dist, ".vite/manifest.json"))),
  paths = new Set();
function visit(key) {
  const chunk = manifest[key];
  if (paths.has(chunk.file)) return;
  paths.add(chunk.file);
  for (const dep of chunk.imports || []) visit(dep);
}
visit("index.html");
const bytes = [...paths].reduce((n, p) => n + statSync(join(dist, p)).size, 0);
console.log(JSON.stringify({ bytes, budget: 122880, files: [...paths] }));
assert(bytes <= 122880, "首页静态 JS 超出 120 KiB");
