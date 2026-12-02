# 源码与素材登记 / Asset inventory

本文记录默认分支的组件来源，不是统一授权书。下表的“随包”是按[打包配置](../electron-builder.yml)推断的预期范围：Vite 会复制 `public/`，原生资源另行收集，是否在当前界面显示并不是排除依据。发布时以实际包内文件为准。

| 类别 | 源码中的证据与预期去向 | 发布前要确认什么 |
| --- | --- | --- |
| 项目源码及内容 | [项目元数据](../package.json) 标注 MIT；仓库没有根 LICENSE。[档案内容](../content/archives.json)也在源码内。 | 权利人决定代码授权范围、署名和内容权属；不把依赖、文章、图片或品牌纳入推定的 MIT 授权。 |
| 字标和应用图标 | [品牌文件](../public/brand/)、[应用图标](../public/icons/)及 [Fusion 图标](../public/fusion/brand.svg) 用于界面、安装图标或 README。 | 图形和名称须由权利人确认能否随包及用于对外宣传。 |
| MiSans 与 distill 字体 | [MiSans 声明](../public/fonts/NOTICE.txt)列出字体许可、上游包及分片哈希；[distill 字体](../public/fonts/distill/)附 IBM Plex Mono、Inter、Newsreader 的 OFL。预期随包。 | 按实际字体保留许可与署名；四款自备候选字体属于本地可选资源，打包配置应继续排除。 |
| Fusion 字体 | [目录与实际文件](../public/fusion/fonts/)含 `pinter-500`、`pinter-600`、`pinter-tight-700` 和 `source-serif-italic`；[已有说明](../public/fusion/fonts/VECTIS-FONT-LICENSES.txt)列的是 Helvetica Neue Light 和 Source Serif 4，文件名与格式不逐项对应。 | 当前说明不能覆盖所有实际文件。按文件补齐来源、字体身份和许可，或取得授权后替换。 |
| 示例照片 | [照片清单](../public/photography/sources.json)逐项记录文件、来源 URL 和哈希；同目录的 [Unsplash 说明](../public/photography/LICENSE.txt)适用于该清单。预期随包。 | 逐项核对文件与清单，勿将这份说明套用到子目录或其他照片。 |
| OPAQUE 图集 | [图集清单](../public/photography/opaque/sources.json)记录来源图、裁切区域和哈希；[首页示例](../src/paritone/home-examples.ts)直接使用。预期随包。 | 来源与哈希不能证明再分发权；在权利人确认前，阻塞含该图集的公开交付。 |
| Fusion 示例、画作预设和音频 | [Fusion](../public/fusion/)含两张示例 JPG；[画作预设](../public/presets/)实际为 SVG，其 README 提供的是取材建议；[音频](../public/audio/)含三段 OGG。位于公共资源目录，预期随包。 | 对照实际文件补齐创作或来源证明；不要把取材建议当成授权。 |
| 涂鸦、贴纸、UI 图标与玻璃样式 | [三幅涂鸦](../public/fusion/doodles/)附 MIT 许可、来源与修订号；[贴纸 PNG](../public/fusion/stickers/)另存。[Tabler](../src/paritone/icons/LICENSE-tabler.txt)、[Android glass](../public/third-party/android-liquid-glass/LICENSE.txt)有声明；[yzrt 说明](../public/third-party/yzrt/NOTICE.md)指向实际使用的 CSS 与 [GPL v2 文本](../public/third-party/yzrt/LICENSE)。 | 核对贴纸与原图的衍生关系及署名。对照实际合并方式评估 yzrt 的分发义务，不能用项目 MIT 字段代替。 |
| README 演示截图 | [四张实机截图](images/)和视频来源见[项目首页](../README.md)。文档目录不在安装包文件清单，但公开源码也会公开截图。 | 对外展示视频帧及画面的权利独立确认，或改用自有、可分发的演示素材。 |
| RAW 和 FilmCraft | [PhotoCraft 来源](../native/vendor/photocraft-raw/UPSTREAM.json)、[锁定依赖](../native/raw-helper/Cargo.lock)、[LibRaw 来源及双许可](../native/vendor/libraw/UPSTREAM.json)、[FilmCraft 来源和许可](../native/filmcraft-core/README.md)。[RAW 构建](../scripts/build-raw.mjs)与 [LibRaw 构建](../scripts/build-libraw.mjs)收集依赖声明和相关源码。 | 核对最终 DLL、可执行文件、所需源码及 notices 是否配套，特别是 LibRaw/X3F 与 Cargo 实际链接依赖。 |
| JPEG 编码、Electron 与 npm 模块 | [JPEG 编码器来源](../desktop/vendor/jpeg-js-rgb/VENDOR.json)、[许可](../desktop/vendor/jpeg-js-rgb/LICENSE)与 [npm 锁文件](../package-lock.json)。 | 锁文件不是许可证；按实际分发文件保留运行时和第三方通知，不把开发工具一概当成已随包组件。 |

新增素材时登记：实际文件、来源或创作记录、可核实的许可、使用位置、是否随包、尚需谁确认。不能确认时标为待确认；内部日志、原始私人照片、私有路径和授权通信不作为公开附件提交。
