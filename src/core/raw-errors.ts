/** User-facing RAW failures; native diagnostics remain available in local logs. */
export function rawErrorMessage(error: unknown): string | null {
  const code=String(error instanceof Error ? error.message : error).match(/RAW_([A-Z_]+):/)?.[1];
  if(!code)return null;
  const messages:Record<string,string>={
    VERSION_CHANGED:'项目的显影组件版本已变化。保存的画面已保留；请在显影信息中选择“使用当前版本重新显影”，再继续调整。',
    SOURCE_CHANGED:'请选择此项目原来使用的 RAW 文件。文件内容与保存的原图不一致。',
    COLOR_UNSUPPORTED:'这张 RAW 缺少可用的相机色彩标定，暂时无法可靠显影。请先转换为带 sRGB 配置的 16 位 TIFF 后导入。',
    DECODE:'暂时无法解码此 RAW 文件的机型或压缩方式。请先转换为 16 位 TIFF 后导入。',
    UNSUPPORTED:'此 RAW 格式或机型暂不支持。请先转换为 16 位 TIFF 后导入。',
    LIMIT:'照片超过安全处理限制，或当前可用内存不足。请关闭其他应用后重试，也可先转换为较小的 TIFF。',
    TIMEOUT:'RAW 显影超时。请重试，或先转换为 16 位 TIFF 后导入。',
    CANCELLED:'已取消显影，保留上一次画面。',
    COMPONENT:'RAW 显影组件无法运行。请重新构建或修复 PARITONE 安装。',
    BASELINE:'保存的 RAW 显影数据校验失败。请重新导入原文件并显影。',
    SETTINGS:'显影参数无效，请检查曝光与各项调整的范围。',
  };
  return messages[code] ?? 'RAW 显影未能完成，已保留上一次画面。请重试，或先转换为 16 位 TIFF 后导入。';
}
