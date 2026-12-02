# 源码与素材登记 / Asset inventory

项目维护者确认，PARITONE 现有素材已获准按下表所述用途使用。本表记录来源、署名和使用位置；第三方素材和组件仍按各自的条款使用。下表按[打包配置](../electron-builder.yml)区分应用资源、文档示例和本机素材：Vite 会复制 `public/`，原生资源另行收集，具体内容以对应版本的安装包为准。

| 类别 | 来源与使用位置 | 随包范围与署名说明 |
| --- | --- | --- |
| 项目源码及内容 | [项目元数据](../package.json)标注 `MIT`；[档案内容](../content/archives.json)也在源码内。 | 仓库未附根 `LICENSE`。项目元数据中的代码许可不替代第三方内容、字体、图片或依赖各自的许可。 |
| 字标和应用图标 | [品牌文件](../public/brand/)、[应用图标](../public/icons/)和 [Fusion 图标](../public/fusion/brand.svg)。 | 用于应用界面、安装图标、README 和项目宣传。 |
| MiSans 与 distill 字体 | [MiSans 声明](../public/fonts/NOTICE.txt)列出许可、上游包和分片哈希；[distill 字体](../public/fonts/distill/)附 IBM Plex Mono、Inter、Newsreader 的 OFL。 | 随应用提供并保留许可与署名。四款自备候选字体仅供本机选用，不随包。 |
| Fusion 字体 | [字体目录](../public/fusion/fonts/)列出 `pinter-500`、`pinter-600`、`pinter-tight-700` 和 `source-serif-italic`。 | 用于 Fusion 界面。保留[上游字体说明](../public/fusion/fonts/VECTIS-FONT-LICENSES.txt)；其中列出的是上游名称，并非当前目录的逐文件对照表。 |
| 示例照片 | [照片清单](../public/photography/sources.json)逐项记录文件、来源 URL 和哈希。 | 随应用提供；[Unsplash 说明](../public/photography/LICENSE.txt)对应这份清单，不涵盖下列 OPAQUE 图集。 |
| OPAQUE 图集 | [图集清单](../public/photography/opaque/sources.json)记录原图来源、裁切区域和哈希；[首页示例](../src/paritone/home-examples.ts)引用其裁切图。 | 已获准用于 PARITONE 首页展示，并随应用分发。 |
| Fusion 示例、画作预设和音频 | [Fusion 示例](../public/fusion/)含两张 JPG；[画作预设](../public/presets/)为 SVG；[应用音频](../public/audio/)含三段 OGG。 | 作为应用资源分发；预设目录的 README 提供取材建议。 |
| 涂鸦、贴纸、UI 图标与玻璃样式 | [三幅涂鸦](../public/fusion/doodles/)附 MIT 许可、来源与修订号；[贴纸 PNG](../public/fusion/stickers/)单独存放。 | 保留 [Tabler 图标](../src/paritone/icons/LICENSE-tabler.txt)、[Android glass](../public/third-party/android-liquid-glass/LICENSE.txt) 的声明，以及 [yzrt 样式来源](../public/third-party/yzrt/NOTICE.md)和 [GPL v2 文本](../public/third-party/yzrt/LICENSE)。 |
| README 演示截图 | [四张实机截图](images/)及所用视频的来源见[项目首页](../README.md)。 | 用于公开文档展示，不随应用安装包分发。 |
| RAW 和 FilmCraft | [PhotoCraft 来源](../native/vendor/photocraft-raw/UPSTREAM.json)、[锁定依赖](../native/raw-helper/Cargo.lock)、[LibRaw 来源及双许可](../native/vendor/libraw/UPSTREAM.json)、[FilmCraft 来源和许可](../native/filmcraft-core/README.md)。 | [RAW 构建](../scripts/build-raw.mjs)和 [LibRaw 构建](../scripts/build-libraw.mjs)收集依赖声明和相关源码；打包时按实际分发的 DLL、可执行文件和链接依赖保留对应文件。 |
| JPEG 编码、Electron 与 npm 模块 | [JPEG 编码器来源](../desktop/vendor/jpeg-js-rgb/VENDOR.json)、[编码器许可](../desktop/vendor/jpeg-js-rgb/LICENSE)和 [npm 锁文件](../package-lock.json)。 | 按实际分发的运行时和模块保留第三方声明；仅用于开发的工具不计入随包组件。 |

新增或替换素材时，登记文件、来源或创作记录、适用许可、署名、使用位置和是否随包。私人照片、内部日志及授权通信不作为公开附件提交。
