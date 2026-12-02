import {
  legacyProjects,
  loadProject,
  saveProject,
  readDraft,
  clearDraft,
  expireTrash,
} from "./projects";
import type { MatchSession } from "./session";
import { confirmAction, notify } from "./dom";
import { writeParitoneStorage } from "../core/storage";
export async function initializeLibrary(
  session: MatchSession | (() => Promise<MatchSession>),
  onRestore?: () => void,
) {
  let rebuilt = 0;
  const failures: string[] = [];
  for (const p of await legacyProjects()) {
    const {MatchSession}=await import("./session");
    const temp = new MatchSession(false);
    try {
      // The stored row may hold only asset IDs; read both photos before fitting.
      const project = await loadProject(p.id);
      if (!project) continue;
      await saveProject(await temp.rebuildLegacyProject(project));
      rebuilt++;
    } catch (e) {
      failures.push(p.name + "：" + String(e));
    } finally {
      temp.dispose();
    }
  }
  writeParitoneStorage(localStorage, "paritone-migration-report", {
    rebuilt,
    removed: 0,
    failures,
    at: Date.now(),
  });
  await expireTrash();
  if (rebuilt || failures.length)
    notify(
      `旧项目：已重建 ${rebuilt}${failures.length ? "，保留原记录、待重试：" + failures.join("；") : ""}`,
    );
  const draft = await readDraft();
  if (!draft) return;
  const answer = await confirmAction(
    "恢复上次创作？",
    `找到 ${new Date(draft.savedAt).toLocaleString("zh-CN")} 的恢复草稿。`,
    [
      { key: "discard", label: "丢弃草稿" },
      { key: "restore", label: "恢复创作", autofocus: true, emphasis: "core" },
    ],
  );
  if (answer === "restore") {
    await (typeof session === "function" ? await session() : session).openStored(draft.project, true, draft.version ?? draft.savedAt);
    onRestore?.();
  } else if (answer === "discard") {
    // Escape closes the prompt with an empty answer. That must not count as
    // consent to delete the only recoverable copy of the work.
    await clearDraft(draft.version ?? draft.savedAt);
  }
}
