import { importedDlls } from "./lib/pe-imports.mjs";
import { pathToFileURL } from "node:url";
import { spawn } from "node:child_process";
import {
  mkdir,
  copyFile,
  readFile,
  writeFile,
  readdir,
} from "node:fs/promises";
import { createHash } from "node:crypto";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("..", import.meta.url));
const output = join(root, "dist/native"),
  target = join(root, ".build/native/raw");
const cargo = process.platform === "win32" ? "cargo.exe" : "cargo";
if (process.platform !== "win32")
  throw new Error("RAW desktop build currently targets Windows x64");
await mkdir(output, { recursive: true });
await new Promise((accept, reject) => {
  const p = spawn(
    cargo,
    [
      "build",
      "--release",
      "--locked",
      "--manifest-path",
      join(root, "native/raw-helper/Cargo.toml"),
      "--target-dir",
      target,
    ],
    {
      cwd: root,
      windowsHide: true,
      stdio: "inherit",
      env: { ...process.env, CARGO_NET_GIT_FETCH_WITH_CLI: "true", RUSTFLAGS:[process.env.RUSTFLAGS ?? "", "-C target-feature=+crt-static"].join(" ") },
    },
  );
  p.on("error", reject);
  p.on("exit", (code) =>
    code === 0 ? accept() : reject(new Error(`RAW build failed (${code})`)),
  );
});
await copyFile(
  join(target, "release/paritone-raw.exe"),
  join(output, "paritone-raw.exe"),
);
await copyFile(join(target,'release/paritone-identity-guard.exe'),join(output,'paritone-identity-guard.exe'));
const licenseDir = join(output, "licenses");
await mkdir(licenseDir, { recursive: true });
for (const name of ["LICENSE-MIT", "LICENSE-APACHE", "UPSTREAM.json"])
  await copyFile(
    join(root, "native/vendor/photocraft-raw", name),
    join(licenseDir, "photocraft-" + name),
  );
// Cargo's resolved source map records exactly which third-party packages are linked.
const meta = await new Promise((accept, reject) => {
  const p = spawn(
    cargo,
    [
      "metadata",
      "--locked",
      "--format-version",
      "1",
      "--manifest-path",
      join(root, "native/raw-helper/Cargo.toml"),
    ],
    { cwd: root, windowsHide: true, stdio: ["ignore", "pipe", "inherit"] },
  );
  let text = "";
  p.stdout.on("data", (b) => (text += b));
  p.on("error", reject);
  p.on("exit", (code) =>
    code === 0
      ? accept(JSON.parse(text))
      : reject(new Error("Cargo license metadata failed")),
  );
});
const dependencies = [];
for (const p of meta.packages) {
  dependencies.push({
    name: p.name,
    version: p.version,
    license: p.license,
    source: p.source,
  });
  const directory = resolve(p.manifest_path, "..");
  for (const entry of await readdir(directory))
    if (
      /^licen[sc]e(?:[.-]|$)|^copying(?:[.-]|$)|^notice(?:[.-]|$)/i.test(entry)
    ) {
      try {
        await copyFile(
          join(directory, entry),
          join(licenseDir, `${p.name}-${p.version}-${entry}`),
        );
      } catch (e) {
        if (e.code !== "EISDIR") throw e;
      }
    }
}
const bytes = await readFile(join(output, "paritone-raw.exe"));
const runtimeLibraries=importedDlls(bytes);
if(runtimeLibraries.some(name=>/^(vcruntime|msvcp|concrt)/i.test(name)))throw new Error("RAW helper must statically link the VC runtime");
await writeFile(
  join(output, "manifest.json"),
  JSON.stringify(
    {
      runtimeLibraries,
      protocol: 1,
      version: 1,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      dependencies,
    },
    null,
    2,
  ),
);
console.log(
  `RAW native component built (${bytes.length} bytes; ${dependencies.length} package notices)`,
);
await import(pathToFileURL(join(root,'scripts/build-libraw.mjs')).href);
