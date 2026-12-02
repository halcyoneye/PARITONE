import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import electron from "electron";
import {verifyBuildIdentity} from "./lib/build-identity.mjs";
import {
  buildLocalTypography,
  sourceConfig,
} from "./build-local-typography.mjs";

try {
  verifyBuildIdentity(process.cwd());
  const hasLocalFonts = existsSync(sourceConfig);
  if (hasLocalFonts) {
    await buildLocalTypography();
  } else {
    console.log(
      "No local font sources configured; opening PARITONE with its bundled fonts.",
    );
  }

  const child = spawn(electron, [".", ...process.argv.slice(2)], {
    stdio: "inherit",
    env: {
      ...process.env,
      PARITONE_LOCAL_TYPOGRAPHY: hasLocalFonts ? "desktop" : "0",
    },
  });
  process.exitCode = await new Promise((done, reject) => {
    child.once("error", reject);
    child.once("exit", (code) => done(code ?? 1));
  });
} catch (error) {
  console.error(`Could not start PARITONE desktop: ${error.message}`);
  process.exitCode = 1;
}
