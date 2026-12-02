<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/brand/e1-to-display-lockup-light.svg">
    <img src="public/brand/e1-to-display-lockup-dark.svg" alt="PARITONE" width="320">
  </picture>
</h1>

<p align="center"><strong>从一张参考照片，调出适合原图的配色和影调。<br>Match the color palette and tones of a reference photo.</strong></p>
<p align="center">PARITONE 1.0.0 · Windows 10 / 11 x64 · 本地照片仿色 / Local photo color matching · 原尺寸成片与 3D LUT / Full-resolution images and 3D LUTs</p>
<p align="center"><a href="https://github.com/halcyoneye/PARITONE/releases/latest"><strong>下载 Windows 安装包 / Download for Windows</strong></a> · 选择发行版中的 <code>setup.exe</code> 文件 / Choose the installer ending in <code>setup.exe</code>.</p>
<p align="center">
  <a href="#快速开始--quick-start">快速开始 / Quick Start</a> ·
  <a href="#仿色工作流--color-matching-workflow">仿色工作流 / Workflow</a> ·
  <a href="#照片与色彩--image-formats-and-color">照片与色彩 / Formats &amp; Color</a> ·
  <a href="#开发与验证--development-and-verification">开发与验证 / Development</a> ·
  <a href="#兼容性与授权--compatibility-and-licensing">兼容性与授权 / Compatibility &amp; Licensing</a>
</p>

| 原图 P2 / Source P2 | 参考 P1 / Split comparison with P1 |
| :---: | :---: |
| [![原图 P2：蓝天与云间石柱。 / Source P2: blue sky and stone pillars among the clouds.](docs/images/genshin-p2.webp)](docs/images/genshin-p2.webp) | [![参考 P1：左侧为原图，右侧为仿色结果。 / Reference P1: original on the left, matched result on the right.](docs/images/genshin-p1.webp)](docs/images/genshin-p1.webp) |
| **参考 P3 / Split comparison with P3** | **参考 P4 / Split comparison with P4** |
| [![参考 P3：右侧天空和云呈暖紫色。 / Reference P3: warm purple sky and clouds on the right.](docs/images/genshin-p3.webp)](docs/images/genshin-p3.webp) | [![参考 P4：右侧天空和阴影呈更深的蓝色。 / Reference P4: deeper blue sky and shadows on the right.](docs/images/genshin-p4.webp)](docs/images/genshin-p4.webp) |

*同一张 P2 原图，分别使用 P1、P3、P4 作为参考。四张均为 Windows 桌面实机截图，界面使用已配置的本机字体。点图可查看全尺寸。演示画面取自[《原神》视频的四个分 P](https://www.bilibili.com/video/BV1XytgzgEkW/)，仅作仿色演示，不随应用安装包分发。*

*P2 is the source image throughout; P1, P3, and P4 are used as separate references. All four screenshots were captured in the Windows desktop app with locally configured fonts. Select any image to view it at full size. The frames come from a [four-part Genshin Impact video](https://www.bilibili.com/video/BV1XytgzgEkW/) and are used for demonstration only. They are not shipped with the app.*

PARITONE 是一款桌面照片仿色工作台。导入要处理的照片和一张参考图，在同一窗口生成、微调并对比结果。满意后可导出 JPEG、PNG、16 位 TIFF 或 `.cube` LUT，也可保存项目以便继续编辑。照片分析、渲染和项目存储都在本机完成，照片和项目不会上传到服务器。

PARITONE is a desktop workspace for matching the colors of one photo to another. Import a source photo and a reference, then generate, fine-tune, and compare the result in the same window. Export as JPEG, PNG, 16-bit TIFF, or a `.cube` LUT, or save a project to continue editing later. Photo analysis, rendering, and project storage all run locally. Photos and projects are not uploaded to a server.

## 快速开始 / Quick Start

当前源码版本为 **1.0.0**。在 Windows x64 上从源码构建，需要以下工具：

The source tree is at version **1.0.0**. To build it on Windows x64, install the following tools:

| 工具 / Tool | 要求 / Requirement |
| --- | --- |
| Node.js | x64，22.18 或更高版本，含 npm。<br>x64, 22.18 or later, with npm. |
| Rust | 1.95 或更高版本，使用 `stable-x86_64-pc-windows-msvc` 工具链。<br>1.95 or later, using the `stable-x86_64-pc-windows-msvc` toolchain. |
| Visual Studio Build Tools | 安装「使用 C++ 的桌面开发」工作负载，含 MSVC x64/x86 工具与 Windows SDK。<br>Install the **Desktop development with C++** workload, including the MSVC x64/x86 tools and the Windows SDK. |
| Git for Windows · `tar.exe` | 确保能在 PowerShell 中直接运行。<br>Make sure both are available from PowerShell. |

在仓库根目录打开 PowerShell / Open PowerShell at the repository root:

```powershell
npm ci
npm run desktop
```

首次安装和构建需联网下载锁定依赖及 Electron 构建资源。`npm run desktop` 会构建并打开 Electron 桌面应用。已有普通构建时，用 `npm run desktop:run` 直接启动；需要安装版或便携版时，运行 `npm run desktop:pack`，产物在 `release/current/`。

The first install and build need an internet connection to download pinned dependencies and Electron build resources. `npm run desktop` builds and opens the Electron app. To launch an existing build, use `npm run desktop:run`. To produce installer and portable builds, run `npm run desktop:pack` and find the artifacts in `release/current/`.

## 仿色工作流 / Color Matching Workflow

英文说明括号内保留界面中的中文控件名。 / English instructions include the Chinese labels shown in the app.

1. **导入原图 A 和参考图 B。** 在「新建仿色」里选择两张照片。两张图可以是不同场景。<br>
   **Import source A and reference B.** Open New Color Match (新建仿色) and select two photos. They do not have to show the same scene.
2. **选方向，生成仿色。** 在「调整」页签选参考配色或自然风格。用明暗关系、色彩强度和中性色保护微调；需要时再选参考区域或开启暖色范围保护。<br>
   **Choose a matching mode and generate a result.** In the Adjust tab (调整), choose Reference Palette (参考配色) or Natural Style (自然风格). Fine-tune the tonal relationship, color intensity, and neutral protection. You can also select a reference region or enable warm-color protection.
3. **在导出前看清变化。** 拖动分割线检查前后差异，按住 `\` 暂看原图，或在「100% 细节」里以 25%–400% 缩放同步查看。「查看色彩关系」可将原图、参考图和结果展开成三层；用配方 A/B 保存两套参数并切换比较。<br>
   **Review the changes before exporting.** Drag the split divider for a before-and-after comparison, hold `\` to see the original, or open 100% Detail (100% 细节) for a synchronized view at 25%–400% zoom. Open View Color Relationships (查看色彩关系) to see the source, reference, and result as three layers. Use Recipe A/B to store and compare two sets of adjustments.
4. **保存项目或导出。** 在「输出」页签导出原尺寸成片、LUT、预览或调整说明，也可以打开「PS 操作指南」。调整参数后需要重新计算，过期结果不会作为新成片导出。<br>
   **Save the project or export.** In the Output tab (输出), export a full-resolution image, LUT, preview, or adjustment notes, or open the Photoshop Guide (PS 操作指南). Regenerate after changing settings; an out-of-date result cannot be exported as a new final image.

| 仿色方式 / Mode | 用在什么场合 / When to use it |
| --- | --- |
| **参考配色 / Reference Palette** | 默认。明显靠近参考图配色，允许跨色系变化，例如把暖色天空调向参考图里的青色。<br>Default. Use it for a closer palette match, including shifts across hue families, such as moving a warm sky toward the cyan of the reference. |
| **自然风格 / Natural Style** | 借用参考图的冷暖和反差，同时尽量保留物体原有的颜色。参考里没有相近颜色时，变化可能较小。<br>Borrow the reference’s color temperature and contrast while preserving the subjects’ colors where possible. Changes may be subtle when the reference lacks similar colors. |

默认使用 PARITONE 引擎，桌面工作区也可选用内置的 [FilmCraft 核心](native/filmcraft-core/README.md)。暖色范围保护按颜色工作，不做人脸识别；参考区域用于取色，影调仍参考整张图。仿色不会改变照片的构图、光位或景深，也不能找回已丢失的高光和阴影。

The workspace uses the PARITONE engine by default and also offers the bundled [FilmCraft core](native/filmcraft-core/README.md). Warm-color protection works by color range and does not detect faces. Selecting a reference region limits palette sampling, but tone is still based on the full reference. Color matching does not change composition, light direction, or depth of field, and cannot recover lost highlight or shadow detail.

### 从一张照片继续做下去 / Beyond a Single Photo

| 场景 / Task | 在 PARITONE 中怎么做 / How it works |
| --- | --- |
| **RAW 显影 / RAW Development** | 先在显影窗口预览调整。点击「应用显影」才生成 16 位底片，不会改写 RAW 原文件。<br>Preview your adjustments, then select Apply Development (应用显影) to generate a 16-bit base image. The original RAW file remains unchanged. |
| **项目与恢复 / Projects and Recovery** | 托管项目保存源照片，轻量项目只保留配方和预览，重新应用时需导入原图。恢复草稿会保留调整进度，删除的项目可在 30 天内从回收站恢复。<br>Managed projects keep the source photos. Lightweight projects keep only recipes and previews, so reimport the originals to apply a recipe again. Recovery drafts preserve edits, and deleted projects can be restored from the trash for 30 days. |
| **批量处理 / Batch Processing** | 给一组照片应用固定 LUT，或逐张拟合同一参考图。任务可暂停和重试；重启后由用户继续，恢复时核对输入和已完成输出。<br>Apply a single LUT to a group of photos, or match each photo independently to a shared reference. Jobs can be paused and retried. After restarting, resume manually; the app checks the inputs and completed outputs. |
| **在 Photoshop 继续调整 / Continue in Photoshop** | 可用「颜色查找」调整图层载入 `.cube`，也可按 PS 操作指南手动添加曲线、色相／饱和度和可选颜色，并导入 sRGB PNG/TIFF 成片进行比较。<br>Load a `.cube` into a Color Lookup adjustment layer, or follow the Photoshop Guide to add Curves, Hue/Saturation, and Selective Color layers manually. Import the exported sRGB PNG or TIFF to compare the results. |

## 照片与色彩 / Image Formats and Color

| 项目 / Item | 处理约定 / Specifications |
| --- | --- |
| **输入照片 / Input** | 解码器支持的静态 SDR RGB／灰度 JPEG、PNG、WebP、AVIF/HEIF、TIFF，以及支持的相机 RAW。单张文件上限为 512 MiB、1 亿像素；任务还受可用内存约束。<br>Supported inputs include still SDR RGB or grayscale JPEG, PNG, WebP, AVIF/HEIF, and TIFF, plus supported camera RAW formats. Limits are 512 MiB and 100 megapixels per image, subject to available memory. |
| **色彩管理 / Color Management** | 读取方向信息；有嵌入 ICC 的照片转至 sRGB，未标记的 RGB 按 sRGB 解释。预览分析最长边为 1800 px，成片按输入尺寸处理。<br>The app reads image orientation, converts images with embedded ICC profiles to sRGB, and treats untagged RGB as sRGB. Preview analysis uses a long edge of up to 1,800 px. Final images are processed at the source dimensions. |
| **JPEG** | sRGB 8 位，质量 95，4:4:4；仿色后把透明区域合成白底。<br>8-bit sRGB, quality 95, 4:4:4. Transparency is composited over white after matching. |
| **PNG / TIFF** | PNG 为 sRGB 8 位无损；TIFF 为 sRGB 16 位整数、LZW 压缩。两者均保留透明度。<br>PNG is lossless 8-bit sRGB. TIFF is 16-bit integer sRGB with LZW compression. Both preserve transparency. |
| **3D LUT** | 标准 `.cube`，默认 33³，输入域为 0–1，R 通道变化最快，并记录引擎和格式版本。<br>Standard `.cube`, 33³ by default, with an input domain of 0–1. Red changes fastest. The LUT records the engine and format version. |
| **导出元数据 / Export Metadata** | 从已有元数据中保留白名单允许的拍摄时间、设备、曝光与署名等字段；移除 GPS、旧方向标签和嵌入缩略图等。<br>Eligible fields such as capture time, equipment, exposure, and attribution are retained when present. GPS data, old orientation tags, and embedded thumbnails are removed. |

不支持多页或动画图像、CMYK、浮点图像、HDR/gain map，以及超过 16 位或存在 HDR 歧义的高位深 HEIF。16 位 TIFF 能保留处理过程的精度，但不会增加 8 位原图没有的拍摄信息。

Multipage or animated images, CMYK, floating-point images, HDR and gain maps, and high-bit-depth HEIF above 16 bits or with ambiguous HDR signaling are not supported. A 16-bit TIFF can preserve processing precision, but it cannot add detail that was absent from an 8-bit source.

## 开发与验证 / Development and Verification

以下编号用于读写已有项目和 LUT，与应用版本独立：数据库版本 7、项目结构版本 3、Cube 格式版本 2、PARITONE 仿色引擎版本 6。运行 `npm run check:regression` 可检查保存与恢复、批量输出、RAW、LUT 及指南。项目恢复、导出和批量任务的详细行为见[使用说明](docs/workflows.md)。

Storage, LUT and engine revisions are independent of the application version. Run `npm run check:regression` for the source regression suite, including project recovery, batch output, RAW processing, LUTs and the guide.

| 目录 / Directory | 内容 / Contents |
| --- | --- |
| [`src/paritone/`](src/paritone/) · [`src/core/`](src/core/) | 桌面工作区、三维查看器、共享色彩与项目逻辑。<br>Desktop workspace, 3D viewer, and shared color and project logic. |
| [`desktop/`](desktop/) · [`native/`](native/) | Electron 宿主、桌面图像处理、Windows 原生组件。<br>Electron host, desktop image processing, and native Windows components. |
| [`public/`](public/) · [`content/`](content/) | 品牌、字体、图标、示例照片与参考档案。<br>Brand assets, fonts, icons, sample photos, and the reference library. |
| [`scripts/`](scripts/) | 构建、打包、自动测试和桌面回归。<br>Build, packaging, automated tests, and desktop regression checks. |
| [宣传工程 / Promo tools](tools/promo/studio/README.md) | 宣传制作源码和素材要求，不属于桌面应用。<br>Promo production sources and asset requirements, separate from the desktop app. |

[参与开发 / Contributing](CONTRIBUTING.md) · [安全反馈 / Security](SECURITY.md) · [素材来源 / Attribution](docs/asset-inventory.md)

```powershell
npm run check:regression
npm run build
```

指南自动测试用合成输入，无需启动 Photoshop。生产构建会进行 TypeScript 检查、构建界面与原生组件，并记录输入与输出的文件校验值。Windows 打包还会核对解包后的应用文件是否来自本次构建。外部样本、桌面回归和实际安装验收见[发布说明](RELEASE.md)。

The guide tests use synthetic inputs and do not launch Photoshop. The production build checks TypeScript, builds the interface and native components, and records file checksums for inputs and outputs. Windows packaging also checks that the unpacked app matches the current build. See the [release notes (Chinese)](RELEASE.md) for external samples, desktop regression checks, and installer verification.

<details>
<summary>本机字体（可选） / Local Fonts (Optional)</summary>

默认使用随应用提供的字体。需要自备字体时，在仓库根目录用 `node scripts/build-local-typography.mjs <狸叶黑体路径> <卓健橄榄路径> <Passeggero路径> <站酷小薇路径>` 登记四份原件。之后 `npm run desktop` 会读取本机配置；字体原件和本机路径不纳入 Git 或安装包。

The app uses bundled fonts by default. To register your own copies of 狸叶黑体, 卓健橄榄, Passeggero, and 站酷小薇, run `node scripts/build-local-typography.mjs <font1-path> <font2-path> <font3-path> <font4-path>` from the repository root, passing the paths in that order. `npm run desktop` then loads the local configuration. The original font files and local paths are not committed to Git or shipped in the installer.

</details>

## 兼容性与授权 / Compatibility and Licensing

**Photoshop。** 指南模型以 Windows 简体中文 Photoshop 26.0.0、RGB 8／16 位 sRGB 输出校准。历史实机照片测试未达到既定的 18/24 放行目标；Photoshop 27.x 尚未验证。自动测试通过不能替代实机照片验收。

**Photoshop.** The guide model was calibrated against Simplified Chinese Photoshop 26.0.0 on Windows, using 8-bit and 16-bit RGB sRGB outputs. Previous tests with real photos in Photoshop did not meet the 18-of-24 release threshold. Photoshop 27.x has not been verified. Passing automated tests does not replace testing with real photos in Photoshop.

**发布与许可。** 项目元数据标注 `MIT`，仓库尚未附根 `LICENSE`；对外分发前需由权利人确认。随附组件和素材按各自的许可与来源文件记录，包括 [MiSans 字体](public/fonts/NOTICE.txt)、[示例照片](public/photography/LICENSE.txt)、[FilmCraft](native/filmcraft-core/README.md)与 [yzrt 玻璃样式](public/third-party/yzrt/NOTICE.md)。签名、安装验证与分发授权见[发布说明](RELEASE.md#对外发布前)。

**Release and licensing.** Project metadata lists `MIT`, but the repository does not yet include a root `LICENSE` file. Confirm distribution rights with the rights holder before distributing externally. Bundled components and assets have their own licensing and attribution records, including the [MiSans fonts](public/fonts/NOTICE.txt), [sample photos](public/photography/LICENSE.txt), [FilmCraft](native/filmcraft-core/README.md), and [yzrt glass styles](public/third-party/yzrt/NOTICE.md). See the [release notes (Chinese)](RELEASE.md#对外发布前) for signing, installer verification, and distribution permissions.
