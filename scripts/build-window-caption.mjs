import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

if (process.platform !== "win32") process.exit(0);
const root = fileURLToPath(new URL("../", import.meta.url));
const require = createRequire(import.meta.url);
const version = require("electron/package.json").version;
const cache = join(root, ".build/native/window-caption", version);
const official = `https://artifacts.electronjs.org/headers/dist/v${version}/`;
const source = join(root, "native/window-caption/snap.cc");
const output = join(root, "dist/native");
const binary = "paritone-window-caption.node";
const exec = (file, args, options = {}) => execFileSync(file, args, { cwd: cache, windowsHide: true, ...options });
const sha = (data) => createHash("sha256").update(data).digest("hex");
mkdirSync(cache, { recursive: true });
mkdirSync(output, { recursive: true });
async function get(name) {
  const response = await fetch(new URL(name, official), { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`Electron headers: ${name} returned ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}
const receipt = join(cache, "SHASUMS256.txt");
if (!existsSync(receipt)) writeFileSync(receipt, await get("SHASUMS256.txt"));
const checksums = new Map(readFileSync(receipt, "utf8").trim().split(/\r?\n/).map(line => {
  const [hash, file] = line.trim().split(/\s+/);
  return [file, hash];
}));
async function verified(name, path) {
  const expected = checksums.get(name);
  if (!expected) throw new Error(`Missing Electron checksum for ${name}`);
  if (existsSync(path) && sha(readFileSync(path)) === expected) return;
  const bytes = await get(name);
  if (sha(bytes) !== expected) throw new Error(`Electron checksum mismatch for ${name}`);
  writeFileSync(path, bytes);
}
const archive = `node-v${version}-headers.tar.gz`;
await Promise.all([verified(archive, join(cache, archive)), verified("win-x64/node.lib", join(cache, "node.lib"))]);
const list = exec("tar.exe", ["-tf", archive], { encoding: "utf8" });
const header = list.split(/\r?\n/).find(name => name.endsWith("/include/node/node_api.h"));
if (!header) throw new Error("Electron archive has no Node-API header");
if (!existsSync(join(cache, header))) exec("tar.exe", ["-xf", archive]);
const vswhere = join(process.env["ProgramFiles(x86)"] ?? "C:/Program Files (x86)", "Microsoft Visual Studio/Installer/vswhere.exe");
const vs = exec(vswhere, ["-latest", "-products", "*", "-requires", "Microsoft.VisualStudio.Component.VC.Tools.x86.x64", "-property", "installationPath"], { encoding: "utf8" }).trim();
if (!vs) throw new Error("MSVC x64 build tools required for the custom Windows title bar");
const script = join(cache, "build.cmd");
writeFileSync(script, `@echo off\r\ncall "${vs}\\VC\\Auxiliary\\Build\\vcvars64.bat" >nul\r\nif errorlevel 1 exit /b 1\r\ncl.exe /nologo /std:c++17 /EHsc /O2 /MT /LD /I"${dirname(join(cache, header))}" "${source}" node.lib user32.lib comctl32.lib delayimp.lib /link /DELAYLOAD:node.exe /Brepro /OUT:${binary}\r\nexit /b %errorlevel%\r\n`);
const built = spawnSync("cmd.exe", ["/d", "/c", "build.cmd"], { cwd: cache, windowsHide: true, stdio: "inherit" });
if (built.status !== 0) throw built.error ?? new Error(`Window caption build failed (${built.status})`);
copyFileSync(join(cache, binary), join(output, binary));
const job = 'paritone-raw-job.node';
writeFileSync(script, `@echo off\r\ncall "${vs}\\VC\\Auxiliary\\Build\\vcvars64.bat" >nul\r\nif errorlevel 1 exit /b 1\r\ncl.exe /nologo /std:c++17 /EHsc /O2 /MT /LD /I"${dirname(join(cache, header))}" "${join(root,'native/raw-job/job.cc')}" node.lib delayimp.lib /link /DELAYLOAD:node.exe /Brepro /OUT:${job}\r\nexit /b %errorlevel%\r\n`);
exec('cmd.exe',['/d','/c','build.cmd'],{stdio:'inherit'});
copyFileSync(join(cache,job), join(output,job));
console.log(`Built custom window caption for Electron ${version}`);
