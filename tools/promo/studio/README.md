# 宣传工程：源码和素材分开交付

从完整 Git 检出运行；保留项目内 `tools/promo/flash/stage.js`、`tools/promo/flash/film-audit/round-016/src/r3.js` 和 `src/core/color/match.ts` 的相对位置，最后一项是终端镜头实际显示的源码。使用项目锁定的 npm 依赖和本机 Edge。字体、照片和视频母版已获准用于 PARITONE 宣传片的制作与发布。原始素材单独存放；清单用于校验制作输入，不授予第三方另行分发原件的权利。

在项目根目录将 `PARITONE_PROMO_ASSETS` 指向独立的普通素材目录，其中 `fonts`、`plates` 保留原相对结构，`out` 中的三份旧母版仅用于后期合成。`materials.json` 的 `render` 项是完整渲染素材集，`conform` 项是历史母版；只渲染样帧不需要母版。未设置环境变量时兼容原来素材和源码并置的布局。

```powershell
$env:PARITONE_PROMO_ASSETS = (Resolve-Path '.\tools/promo/studio').Path
node scripts/check-promo-inputs.mjs
node tools/promo/studio/render.mjs --trial=delivery-01 --frames=0,192,566 --cadence --qhd --studio-1123 --motion24 --wall32 --elements-09 --opening-11
```

试制编号必须是未使用过的小写编号；输出写入源码目录下 `out/qa`，不会写回素材。`--conform` 检查三份母版；旧 Python 合成脚本另外依赖各版本对应的 QA 帧和裁切片段，本次交付验证的是样帧复现，不等于历史成片已重制。
