# Orca Research

A Windows research workspace built on [Orca](https://github.com/stablyai/orca). One repository per project, multiple research tracks per project, and multiple agent sessions per track. The interface is primarily in Chinese. This is an independent community project.

**Orca Research** 把一个 Git 仓库作为一个项目。每个项目可以有多条研究主线，每条主线可以关联多个 Agent 会话。你可以从「待我处理」回到需要输入的任务，也可以切回 Orca 原生工作区。

| 工作范围 | 使用方式 |
| --- | --- |
| 项目 | 关联已有的 Git 仓库，按工作目录组织研究 |
| 主线 | 右键主线可新建会话、连接云端、编辑、切换阶段、排序或归档 |
| 最近活跃主线 | 按最近活动时间跨项目排列，排除已归档主线 |
| 会话 | 展开「会话」查看待处理、进行中、全部会话和云对话 |
| Codex Cloud | 从本机仓库新建云对话，或通过会话 UUID 或链接接续对话 |

收起研究导航后仍可通过图标进入「项目总览」和「最近活跃主线」。侧栏底部的「更多工具」包含归档、更新和原生工作区入口。研究版在关闭自动更新 Agent CLI 时仅定期检查 Codex，启动本机会话时按所选工具检查，打开头像选择器时再检测图片生成能力。

### Gemini 和 Antigravity

「新建会话 → Gemini 对话」使用执行主机上的 Antigravity 登录和原生 Chat。安装了独立 Gemini CLI 时也可选择「Gemini CLI 对话」。无法启动原生聊天时会提示检查安装和登录。

「云对话 → 连接云端」可使用本机已登录的 Antigravity CLI 新建或接续远程代理对话。需要支持 Remote Agents 的 Windows 版 agy 和相应的账户权限。消息由本机交互式 CLI 转发，界面显示本次打开后收发的内容。停止接收后远程任务可能继续运行。Gemini 网页对话和 Antigravity 远程项目也可在 Orca 浏览器中打开，主线可绑定 Google 对话链接。

### Codex Cloud

使用已登录且支持云对话的 Windows 版 Codex。选择「Codex 云对话」后填写云环境 ID。也可在安装目录下的 `Research/research-cloud-environments.json` 保存常用环境，格式为包含 `id` 和 `name` 字符串的对象数组。无需在文件中填写凭据。仓库不包含预置环境、项目、会话或账户。

可分别选择模型、思考强度和速度。快速模式可能消耗更多额度，选择标准并发送下一条即可关闭。指定设置后通过 Codex Cloud 会话接口接收实时文字和进度，断流后同步历史。支持预览会话中的云端视频。未指定设置时，对话面板通过 `codex exec --cloud` 和 `codex exec resume --cloud` 发送消息。本机未提交的改动不会自动上传。打开已有会话时，安装了读取器的版本会按会话 ID 自动加载历史，支持分页、刷新、重试和消息去重。主线保存账号摘要，消息正文留在窗口内存里。读取器仅支持其能验证的个人 Codex 登录。受管工作区、定制网络端点或无读取器时可使用「Codex 历史」终端。停止本地接收后，云端任务仍可能运行。重试前请先核对云端状态。

### 启用云历史读取器

从仓库根目录运行以下 PowerShell 命令。需安装 Rust MSVC 工具链、Visual Studio C++ 生成工具及固定版 Codex 源码所需的依赖。脚本将 [读取器源码](cloud-reader/src/main.rs) 和锁文件复制到独立目录，下载并校验固定提交的 Codex 源码。不要指定来历不明的读取器，它可以使用本机 Codex 登录。

```powershell
$buildRoot = Join-Path $env:LOCALAPPDATA 'OrcaReaderBuild'
node research/build.cjs node.exe scripts/prepare-cloud-reader.cjs $buildRoot
if ($LASTEXITCODE) { throw 'Source preparation failed' }
$manifest = Join-Path $buildRoot 'cloud-reader/Cargo.toml'
$target = Join-Path $buildRoot 'target'
node research/build.cjs cargo.exe build --locked --manifest-path $manifest --target-dir $target -j 2
if ($LASTEXITCODE) { throw 'Reader build failed' }
$env:ORCA_RESEARCH_PACKAGE_READER = Join-Path $target 'debug/orca-cloud-reader.exe'
$env:ORCA_RESEARCH_PACKAGE_READER_SHA256 = (Get-FileHash $env:ORCA_RESEARCH_PACKAGE_READER).Hash.ToLowerInvariant()
```

在同一 PowerShell 窗口继续安装或运行更新。打包时校验读取器的 SHA-256 并复制到应用的 resources/bin 目录。未指定这两个变量时不会打包读取器。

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
- 构建成功后会检查定制文件的类型并验证隐藏启动。看到「已就绪」后，完全退出再从快捷方式重开。切换程序前会将资料复制到 backups 目录。回退前退出研究版，运行 **Rollback Orca Research.lnk**。该入口切换应用版本，保留现有资料。请自行保管历史备份。
- 仅检查升级条件可在安装目录运行 `node Tools/update.cjs --preflight`。更新器会保留工作副本、日志和历史构建。保留 active.json 引用的版本和需要恢复的资料，定期检查空间。

## 源码与自动同步

[upstream.json](upstream.json) 锁定官方稳定版标签和完整提交。仓库维护新增源码、[接入补丁](scripts/integration.patch)和侧栏接入脚本。全新源码目录可用以下命令生成，不需要用户配置或模型凭据。

```sh
node scripts/prepare.cjs ../orca-research-source
cd ../orca-research-source
node research/build.cjs pnpm.exe install --frozen-lockfile --ignore-scripts
node research/build.cjs pnpm.exe run build:electron-vite
node research/build.cjs node research/check-types.cjs
```

以上命令适用于 Windows x64。若 pnpm.exe 不在 PATH，请用其完整路径。安装和更新中的构建步骤、上述手动命令均通过 Windows 作业对象限制整个构建进程树。每次只运行一个受管构建，内存上限取 6 GiB 和启动时可用物理内存减 6 GiB 的较小值。预算不足 2 GiB 时默认拒绝启动，运行期间可用内存低于 4 GiB 会停止构建。环境变量 `BUILD_MAX_MIB` 可进一步调低上限。失败后不会切换版本。直接调用上游命令会绕过这些限制。

本机只检查相对官方版本改动的 TypeScript 文件。完整界面类型检查由 [PR 验证工作流](.github/workflows/validate.yml) 在 GitHub 执行。Linux 上可直接执行 pnpm 命令。

[同步工作流](.github/workflows/sync.yml) 每天 UTC 04:23 检查稳定版，支持从 Actions 手动运行。版本未变时只核对标签与提交。发现更新后，在只读任务中应用改动并完成 Linux 构建、静态检查和界面类型检查。全部通过后，单独的写入任务仅在同步分支更新版本文件并开草稿 PR。合并前需审查上游差异，并验证 Windows 安装与启动。冲突或验证失败时保留 main，不自动使用模型解决。派生仓库需要允许 GitHub Actions 创建 PR。

GitHub 工作流不读取用户电脑、调用 Codex 或分发可执行文件。仓库版本变更与本地更新相互独立。维护者修改更新脚本后，已有安装不会自动替换 Tools 目录。

## License

[MIT](LICENSE). Based on [stablyai/orca](https://github.com/stablyai/orca), copyright © 2026 Lovecast Inc. Original modifications © 2026 Orca Research contributors. Third-party tools and the downloaded distribution retain their own licenses. See [security and data handling](SECURITY.md).
