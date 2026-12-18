# Orca Research

A Windows research workspace built on [Orca](https://github.com/stablyai/orca). One repository per project, multiple research tracks per project, and multiple agent sessions per track. The interface is primarily in Chinese. This is an independent community project.

**Orca Research** 把一个 Git 仓库作为一个项目。每个项目可以有多条研究主线，每条主线可以关联多个 Agent 会话。你可以从「待我处理」回到需要输入的任务，也可以切回 Orca 原生工作区。

| 工作范围 | 使用方式 |
| --- | --- |
| 项目 | 关联已有的 Git 仓库，按工作目录组织研究 |
| 主线 | 记录目标、下一步和研究笔记，归档时保留关联 |
| 会话 | 启动或关联终端、Codex、Claude、Gemini 等本机已配置工具 |
| Codex Cloud | 从本机仓库新建云会话，通过历史选择器或 UUID 恢复 |

云端入口调用本机 CLI 的 `codex --cloud` 和 `codex resume --cloud`。需要已登录、支持这些参数的 Codex CLI。仓库不包含任何预置项目、云端会话或账户。研究记录保存在独立的本机资料目录。

## 安装 Windows x64 版

需要 Git、Node.js 24、pnpm 12.18.0、7-Zip 和系统 PowerShell。建议使用较短的安装路径，预留数 GB 磁盘空间和足够的构建内存。遇到 GitHub 匿名 API 限流时可使用已登录的 GitHub CLI。安装使用当前用户权限，先审查源码和依赖。

从本仓库根目录在 PowerShell 运行以下命令。若已安装对应版本 pnpm，可跳过第一行。

```powershell
npm install --global pnpm@12.18.0
node scripts/install.cjs
```

默认安装到 `%LOCALAPPDATA%\OrcaResearch`。可提前设置 `ORCA_RESEARCH_HOME` 为仓库之外的新目录。工具从 PATH 和标准安装位置查找，也可以用 `ORCA_RESEARCH_PNPM`、`ORCA_RESEARCH_CODEX` 指定对应的 exe 文件。安装器不会覆盖已有目录。若依赖问题中断安装，先解决依赖，再选择新的安装目录重试。

构建会下载固定的官方源码和匹配的 Windows 安装包，校验发布包散列值、签名与版本，提取运行时并重新打包研究版。产物是本地修改版，官方签名仅用于验证下载的原始包。安装成功后，在安装目录打开 **Orca Research.lnk**。可将此快捷方式复制到桌面。

## 更新和回退

- 点击工作台左下角「用 Codex 更新」或运行 **Update Orca Research.lnk**。有新版本时才调用本机 Codex，使用自己的登录和额度。需要支持 `exec --ephemeral --sandbox workspace-write` 的 Codex CLI 和可用的 Windows 沙箱。
- 执行器在独立源码副本里合并上游。模型按[中文模板](research/UPDATE_PROMPT.md)审查兼容性和处理冲突。安装后使用 Tools 目录里的模板。若冲突超出支持范围、模型未确认、构建或验证失败，当前启动版本保持不变。
- 构建成功后会验证更新相关文件、界面类型和隐藏启动。看到「已就绪」后，完全退出再从快捷方式重开。切换程序前会将资料复制到 backups 目录。回退前退出研究版，运行 **Rollback Orca Research.lnk**。该入口切换应用版本，保留现有资料。请自行保管历史备份。
- 仅检查升级条件可在安装目录运行 `node Tools/update.cjs --preflight`。更新器会保留工作副本、日志和历史构建。保留 active.json 引用的版本和需要恢复的资料，定期检查空间。

## 源码与自动同步

[upstream.json](upstream.json) 锁定官方稳定版标签和完整提交。仓库维护新增源码、[接入补丁](scripts/integration.patch)和侧栏接入脚本。全新源码目录可用以下命令生成，不需要用户配置或模型凭据。

```sh
node scripts/prepare.cjs ../orca-research-source
cd ../orca-research-source
pnpm install --frozen-lockfile --ignore-scripts
pnpm run build:electron-vite
```

[同步工作流](.github/workflows/sync.yml) 每天 UTC 04:23 检查稳定版，支持从 Actions 手动运行。版本未变时只核对标签与提交。发现更新后，在只读任务中应用改动并完成 Linux 构建、静态检查和界面类型检查。全部通过后，单独的写入任务仅在同步分支更新版本文件并开草稿 PR。合并前需审查上游差异，并验证 Windows 安装与启动。冲突或验证失败时保留 main，不自动使用模型解决。派生仓库需要允许 GitHub Actions 创建 PR。

GitHub 工作流不读取用户电脑、调用 Codex 或分发可执行文件。仓库版本变更与本地更新相互独立。维护者修改更新脚本后，已有安装不会自动替换 Tools 目录。

## License

[MIT](LICENSE). Based on [stablyai/orca](https://github.com/stablyai/orca), copyright © 2026 Lovecast Inc. Original modifications © 2026 Orca Research contributors. Third-party tools and the downloaded distribution retain their own licenses. See [security and data handling](SECURITY.md).
