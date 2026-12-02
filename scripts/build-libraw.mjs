import { spawn } from "node:child_process";
import {
  cp,
  mkdir,
  readFile,
  writeFile,
  copyFile,
  readdir,
} from "node:fs/promises";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { importedDlls } from "./lib/pe-imports.mjs";
const root = resolve(".build/native/libraw"),
  vendor = resolve("native/vendor/libraw"),
  out = resolve("dist/native");
await mkdir(root, { recursive: true });
await mkdir(out, { recursive: true });
await cp(vendor, root, { recursive: true, preserveTimestamps: true });
for (const name of ["object", "bin", "lib"])
  await mkdir(join(root, name), { recursive: true });
// Keep the upstream makefile unmodified; build in an ignored directory with /MT.
const makefile = await readFile(join(root, "Makefile.msvc"), "utf8");
const configured = makefile
  .replace(" /MD ", " /MT ")
  .replace("#COPT_OPT=/arch:SSE2 /arch:AVX", "COPT_OPT=/DUSE_X3FTOOLS");
const configHash = createHash("sha256").update(configured).digest("hex");
const force =
  (await readFile(join(root, "build-config.sha256"), "utf8").catch(
    () => "",
  )) !== configHash;
await writeFile(join(root, "Makefile.paritone"), configured);
const vswhere =
  "C:/Program Files (x86)/Microsoft Visual Studio/Installer/vswhere.exe";
const vs = await new Promise((res, rej) => {
  const p = spawn(
    vswhere,
    [
      "-latest",
      "-products",
      "*",
      "-requires",
      "Microsoft.VisualStudio.Component.VC.Tools.x86.x64",
      "-property",
      "installationPath",
    ],
    { windowsHide: true },
  );
  let s = "";
  p.stdout.on("data", (b) => (s += b));
  p.on("error", rej);
  p.on("exit", (c) =>
    c === 0 && s.trim()
      ? res(s.trim())
      : rej(Error("MSVC x64 build tools required")),
  );
});
const batch = join(root, "build.cmd");
await writeFile(
  batch,
  `@echo off\r\ncall "${vs}\\VC\\Auxiliary\\Build\\vcvars64.bat"\r\nif errorlevel 1 exit /b 1\r\ncd /d "${root}"\r\nnmake /nologo ${force ? "/A " : ""}/f Makefile.paritone bin\\libraw.dll\r\nif errorlevel 1 exit /b 1\r\ncl.exe /nologo /std:c++17 /EHsc /O2 /MT /DUSE_X3FTOOLS /I. "${resolve("native/libraw-helper/main.cpp")}" lib\\libraw.lib /Fe:"bin\\paritone-libraw.exe" /Fo:"object\\paritone-helper.obj" /link /Brepro\r\nexit /b %errorlevel%\r\n`,
);
await new Promise((res, rej) => {
  const p = spawn("cmd.exe", ["/d", "/c", batch], {
    windowsHide: true,
    stdio: "inherit",
  });
  p.on("error", rej);
  p.on("exit", (c) =>
    c === 0 ? res() : rej(Error("LibRaw build failed " + c)),
  );
});
await writeFile(join(root, "build-config.sha256"), configHash);
const artifacts = [];
for (const name of ["libraw.dll", "paritone-libraw.exe"]) {
  const bytes = await readFile(join(root, "bin", name));
  const imports = importedDlls(bytes);
  if (imports.some((x) => /^(vcruntime|msvcp|concrt)/i.test(x)))
    throw Error("LibRaw must statically link CRT");
  await copyFile(join(root, "bin", name), join(out, name));
  artifacts.push({
    name,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    imports,
  });
}
const licenses = join(out, "licenses");
await mkdir(licenses, { recursive: true });
const x3fSource = await readFile(
  join(vendor, "src/x3f/x3f_utils_patched.cpp"),
  "utf8",
);
await writeFile(
  join(licenses, "libraw-X3FTOOLS-LICENSE.txt"),
  x3fSource.slice(x3fSource.indexOf("/*"), x3fSource.indexOf("*/") + 2) + "\n",
);
for (const name of [
  "COPYRIGHT",
  "LICENSE.CDDL",
  "LICENSE.LGPL",
  "UPSTREAM.json",
])
  await copyFile(join(vendor, name), join(licenses, "libraw-" + name));
// Corresponding unmodified library sources and the build recipe travel with the binary.
await cp(vendor, join(out, "libraw-source"), { recursive: true });
await copyFile(
  resolve("native/libraw-helper/main.cpp"),
  join(out, "libraw-source/paritone-helper.cpp"),
);
await copyFile(
  resolve("scripts/build-libraw.mjs"),
  join(out, "libraw-source/build-libraw.mjs"),
);
await writeFile(
  join(out, "libraw-manifest.json"),
  JSON.stringify(
    { version: "0.22.0", features: { x3f: true }, artifacts },
    null,
    2,
  ) + "\n",
);
console.log("LibRaw backend built", artifacts);
