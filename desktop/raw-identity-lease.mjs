import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createInterface } from "node:readline";
import { dirname, join } from "node:path";
import { rawExecutable, rawIdentity } from "./raw-service.mjs";

const changed = () =>
  Error("RAW_VERSION_CHANGED: 显影组件已变化，请重新创建任务");
export async function rawIdentityLease(
  expected,
  packaged,
  executable = rawExecutable(),
) {
  const full = async () => {
    if ((await rawIdentity(executable)).fingerprint !== expected)
      throw changed();
  };
  if (packaged && process.platform === "win32") {
    const directory = dirname(executable);
    const child = spawn(
      join(directory, "paritone-identity-guard.exe"),
      [directory],
      { stdio: ["pipe", "pipe", "ignore"], windowsHide: true },
    );
    child.on("error", () => {});
    child.stdin.on("error", () => {});
    const closed = new Promise((resolve) => child.once("close", resolve));
    const stream = createInterface({ input: child.stdout });
    const lines = stream[Symbol.asyncIterator]();
    async function next() {
      const timer = setTimeout(() => child.kill(), 5000);
      try {
        return (await lines.next()).value;
      } finally {
        clearTimeout(timer);
      }
    }
    const close = async () => {
      child.stdin.end();
      const timer = setTimeout(() => child.kill(), 1000);
      try {
        await closed;
      } finally {
        clearTimeout(timer);
      }
    };
    let greeting;
    try {
      greeting = JSON.parse(await next());
    } catch {
      /* No certified handle: retain the full digest path. */
    }
    if (
      Array.isArray(greeting?.hashes) &&
      greeting.hashes.length === 3 &&
      greeting.hashes.every(
        (h) => typeof h === "string" && /^[0-9a-f]{64}$/.test(h),
      )
    ) {
      if (
        createHash("sha256")
          .update(JSON.stringify(greeting.hashes))
          .digest("hex") !== expected
      ) {
        await close();
        throw changed();
      }
      return {
        mode: "pinned",
        bytes: greeting.bytes,
        close,
        check: async () => {
          child.stdin.write("check\n");
          if ((await next()) !== "true") throw changed();
        },
      };
    }
    await close();
  }
  await full();
  return { mode: "full", bytes: null, check: full, close: async () => {} };
}
