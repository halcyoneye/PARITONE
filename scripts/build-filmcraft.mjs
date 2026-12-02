import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { importedDlls } from "./lib/pe-imports.mjs";

if (process.platform !== "win32") throw new Error("FilmCraft desktop build requires Windows x64");
const root = fileURLToPath(new URL("..", import.meta.url));
const source = join(root, "native", "filmcraft-core");
const target = join(root, ".build", "native", "filmcraft");
const arch = "x86_64-pc-windows-msvc";
const output = join(root, "dist", "native");
const options = { cwd: root, windowsHide: true };
const compiler = spawnSync("rustc.exe", ["-vV"], { ...options, encoding: "utf8" });
if (compiler.status !== 0) throw compiler.error ?? new Error("Could not identify Rust compiler");
const build = spawnSync("cargo.exe", ["build", "--release", "--offline", "--locked", "--target", arch,
  "--target-dir", target, "--manifest-path", join(source, "Cargo.toml")], {
  ...options, stdio: "inherit", env: { ...process.env, RUSTFLAGS: "-C target-feature=+crt-static" },
});
if (build.status !== 0) throw build.error ?? new Error(`FilmCraft build failed (${build.status})`);

const name = "paritone-filmcraft-core.exe";
const binary = await readFile(join(target, arch, "release", name));
const imports = importedDlls(binary).sort();
const allowed = new Set(["api-ms-win-core-synch-l1-2-0.dll", "kernel32.dll", "ntdll.dll"]);
if (!imports.length || imports.some((entry) => !allowed.has(entry.toLowerCase())))
  throw new Error(`FilmCraft includes unexpected runtime imports: ${imports.join(", ")}`);
if (binary.length > 5 * 1024 ** 2) throw new Error("FilmCraft executable exceeds native package budget");
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const licenseDir = join(output, "licenses", "filmcraft");
await mkdir(licenseDir, { recursive: true });
for (const entry of ["LICENSE-MIT", "LICENSE-APACHE", "NOTICE", "source-map.json"])
  await copyFile(join(source, entry), join(licenseDir, entry));
await writeFile(join(output, name), binary);
await writeFile(join(output, "filmcraft-manifest.json"), JSON.stringify({
  binary: name, sha256: hash(binary), bytes: binary.length, imports,
  target: arch, compiler: compiler.stdout.trim(), protocol: "FCQ1/FCR1",
  cargoLockSha256: hash(await readFile(join(source, "Cargo.lock"))),
  licenseDirectory: "licenses/filmcraft",
}, null, 2) + "\n");
