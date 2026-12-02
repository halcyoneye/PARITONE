/** Display identities are separate from rendering order and PS step numbers. */
export const PHOTO_IDENTITIES = {
  source: { number: "01", label: "原始照片", english: "ORIGINAL" },
  reference: { number: "02", label: "参考照片", english: "REFERENCE" },
  result: { number: "03", label: "仿色结果", english: "RESULT" },
} as const;

export function previewIdentity(
  mode: string,
  hasSource: boolean,
  hasResult: boolean,
  state: { busy?: boolean; stale?: boolean; error?: boolean } = {},
) {
  const split = mode === "split" && hasSource && hasResult;
  const showingResult = hasResult && (!hasSource || mode === "result");
  const identity = PHOTO_IDENTITIES[showingResult ? "result" : "source"];
  const resultStatus = hasResult
    ? state.busy ? "正在更新" : state.stale ? "等待更新" : state.error ? "上次结果" : ""
    : "";
  const suffix = resultStatus ? ` · ${resultStatus}` : "";
  return {
    title: !hasSource && !hasResult ? "照片预览" : split ? "原图与仿色结果对比" + suffix : identity.label + (showingResult ? suffix : ""),
    caption: split ? "01 原图 / 03 结果" + suffix : !hasSource && !hasResult ? "等待导入原图" : identity.number + " / " + identity.english + (showingResult ? suffix : ""),
    showSource: hasSource && !showingResult,
    showResult: hasResult && (split || showingResult),
    resultStatus,
  };
}

export function batchProgress(items: readonly { state: string }[]) {
  const success = items.filter(i => i.state === "success").length;
  const failed = items.filter(i => i.state === "failed").length;
  const conflicts = items.filter(i => i.state === 'conflict').length;
  const processed = success + failed + conflicts;
  return { total: items.length, success, failed, processed, remaining: items.length - processed,
    description: `已处理 ${processed}/${items.length} · 成功 ${success} · 失败 ${failed}` + (conflicts ? ` · 冲突 ${conflicts}` : '') };
}

export function guideLayerDisplayName(name: string) {
  return name.replace(/^\s*\d{1,2}\s+/, "");
}

export function guideCalibrationReadFailure(error: string) {
  if (!/remote method ['"]paritone:image['"]/i.test(error)) return null;
  if (/unsupported image format|pngload|tiffload|corrupt|decode/i.test(error)) {
    return "无法解码这张校准照片。请重新导出未缩放、未裁切的 PNG 或 TIFF，再导入校准。";
  }
  return "校准照片读取失败。请确认文件可打开，再重新导入；现有方案仍可查阅。";
}

/** Keep filesystem and IPC diagnostics out of the primary export status. */
export function exportFailureMessage(error: unknown) {
  const text = String(error).toLowerCase();
  if (/enospc|no space left|disk full|磁盘空间/.test(text))
    return "输出磁盘空间不足。请释放空间或重新选择保存位置后重试。";
  if (/eacces|eperm|permission denied|access is denied|拒绝访问/.test(text))
    return "没有写入输出文件夹的权限。请检查文件夹权限，或重新选择保存位置后重试。";
  if (/enoent|no such file|cannot find|找不到/.test(text))
    return "找不到源照片或输出文件夹。请确认文件与磁盘仍可用后重试。";
  if (/unable to open for write|write error|unable to write|vipsjpeg|vipsforeign|\.partial/.test(text))
    return "无法写入输出文件夹。请确认磁盘可用、文件夹可写，或重新选择保存位置后重试。";
  return "照片导出没有成功。请查看技术详情，确认照片与保存位置后重试。";
}
