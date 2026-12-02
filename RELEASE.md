# PARITONE 1.0.0 发布仓库说明

## 这份仓库包含什么

- 当前公开产品版本为 **1.0.0**，包含批量输出核验、草稿恢复及导出修复。[Windows 安装包](https://github.com/halcyoneye/PARITONE/releases/tag/v1.0.0)对应 `v1.0.0` 标签；`main` 包含后续仓库维护。产品版本以 `package.json` 的 `version` 为准。
- 随附 Electron、界面、原生组件的源码，npm 和 Rust 锁定文件，运行图片、字体、图标、构建及测试脚本，以及已有的第三方许可和来源文件。
- 源码树含宣传制作脚本和回归测试样本。安装包、便携版、依赖缓存及本机桌面用户资料均单独保存。字体候选脚本保留，四款本机候选字体不附带，也不纳入正式打包。

## 从干净副本构建

按 [README.md](README.md) 准备 Windows x64、Node.js、Git、Rust MSVC 工具链和 Visual Studio Build Tools。首次构建需要下载锁定的依赖与 Electron 头文件。以下命令在仓库根目录的 PowerShell 中运行：

```powershell
npm ci
npm run check:regression
npm run build
npm run desktop:run
```

`npm run desktop:pack` 构建安装版和便携版到 `release/current/`，同时核对解包后的内容是否来自同一次构建。源码仓库不需要提交这些生成文件。

## 附加测试及外部数据

- 自动化指南测试 `npm run check:ps-guide` 自带合成输入，无需 Photoshop 或用户照片。
- 可选桌面指南回归（构建后）：默认使用 `tests/fixtures/ps-guide/`，也可将 `PARITONE_PS_GUIDE_AUDIT_DATA` 指向自备样本根目录。样本根目录应含 `fixtures/A-portrait.png`、`fixtures/B-portrait-cool.png`、`fixtures/X-unmatched-mono.png` 和 `results/C-native-stack.png`。用 `npx --no-install electron scripts/check-ps-guide-desktop.mjs` 运行。该脚本在隔离资料目录中导入已有样本，不操作 Photoshop；它不替代 Photoshop 实机验收。
- 本机字体候选回归（非正式版本）：先用 `node scripts/build-local-typography.mjs` 按脚本提示传入四份自备原字体，再用 `npx --no-install electron scripts/check-local-typography.mjs` 运行。该检查需要上述样本目录中的 A、B 两张图；可另设 `PARITONE_TYPOGRAPHY_RAW_FIXTURE` 为 RAW 检查使用的 DNG 文件。测试输出在 `.build/`。

## 对外发布前

- 确认应用自身的授权声明：`package.json` 原有 `MIT` 声明已保留，但源仓库没有根 `LICENSE`，应由权利人确认并补上。保留第三方已有声明；公开前另行核对随包图片、字体和品牌素材的分发授权，尤其是 OPAQUE 来源图集。四款本机候选字体不在本次发布范围。
- 在目标 Windows 上检查实际安装和启动，验证导入、仿色、保存和导出；若发布签名版本，另外验证签名。本文件不把源码构建或单元测试等同于实机放行。
- Photoshop 26.0.0 的历史照片验收未达到既定 18/24 门槛；Photoshop 27.x 未验证。不得把本次仓库整理视为这些验收通过。
