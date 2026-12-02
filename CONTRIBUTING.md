# 参与 PARITONE

默认开发分支是 `main`。下载安装包请到 [Releases](https://github.com/halcyoneye/PARITONE/releases/latest)；复现某次发布请检出对应标签。当前产品版本为 **1.0.0**。

## 开发与验证

1. 按[快速开始](README.md#快速开始--quick-start)准备 Windows x64 工具链，从 `main` 新建工作分支。
2. 在干净副本依次运行 `npm ci`、`npm run check:regression`、`npm run build`。需要打开桌面应用时再运行 `npm run desktop:run`。回归测试不需要操作 Photoshop。
3. 提交时写明改动原因、测试环境、通过和未验证项。[Windows 自动检查](.github/workflows/windows-source.yml)会在 `main` 的推送和以它为目标的 PR 上运行完整回归及构建。安装包验收见[发布说明](RELEASE.md)。

## 反馈与审查

普通故障请使用[故障模板](.github/ISSUE_TEMPLATE/bug_report.md)，提供最小复现。不要上传私人照片、项目文件、凭据或未脱敏日志。敏感问题见[安全反馈](SECURITY.md)。提交前按 [PR 清单](.github/pull_request_template.md)自查；新增素材请更新[来源记录](docs/asset-inventory.md)。
