> 子任务默认使用内置 `controlled-pi`，沿用主 Agent 已配置的模型、Provider 与认证，无需 Docker、外部 CLI 或额外 API Key。每次派发都是独立的一次性任务；`manage_agent` 仅支持 `status` / `wait` / `interrupt` / `close` / `history`，不支持 `send` / `resume` / `rebase`。

# Axum Agent

<p align="center">
  <a href="./LICENSE"> <img src="https://img.shields.io/badge/license-FSL--1.1--ALv2-blue?style=flat-square" alt="License"> </a>
  <a href="https://nodejs.org"> <img src="https://img.shields.io/badge/node-%3E%3D22.19.0-green?style=flat-square" alt="Node"> </a>
  <a href="#环境要求"> <img src="https://img.shields.io/badge/runs%20on-Android%20%2F%20Termux-3ddc84?style=flat-square" alt="Runs on Android/Termux"> </a>
</p>

<div align="center">
  <h1>Axum Agent</h1>
  <p>一条命令装好的完整编码代理：Pi 本体 + 12 个精选扩展，打包同启。macOS、Linux、Windows 之外，Android/Termux 同样一等支持。</p>
</div>

> 一条 `npm install -g`（main 分支 tarball）全部就位：无需 clone、无需构建、无需逐个挑选扩展。

- **一条命令，全家桶就位** —— Pi 本体与 12 个打包扩展（快捷指令、后台 Agent、持久记忆、todo、Web 工具）同装同启；自包含运行时存于用户缓存，重装不重复首次安装流程。
- **手机上也能跑** —— 一等支持 Android/Termux：同一条命令把 Termux 变成编码代理。
- **一键后台 Agent** —— `/spawn`（独立任务）、`/scout`（独立调研）、`/blueprint`（规划模式）一键发射后台 Agent，实时进度挂件 + 结果自动回传。
- **跨会话持久记忆** —— `pi-memory` 以单个 JSON 文件持久化记忆，零原生依赖（/memory save|find|recall|clear）。
- **MCP 开箱即用** —— `axum mcp add` 添加即生效；配置格式与 Cursor、Claude Code、Codex 通用。
- **Web 配置 + 安全模式** —— Provider、重试与系统提示词设置均在本地 Web UI 完成；任何损坏的扩展都可被跳过，仅启动 Pi 本体。

- **Hooks** —— 在 `axum web` → **Hooks** 管理全局生命周期配置，并新增、修改或删除 Hook 文件。默认配置为 `~/.axumAgent/agent/hooks.json`，文件位于 `~/.axumAgent/agent/hooks/`；已有 `PI_CODING_AGENT_DIR` 覆盖优先。运行层仍支持可信项目的 `.axumAgent/hooks.json`、`.axumAgent/hooks.local.json`，但 Web 不展示项目配置。仅在对应新配置不存在时兼容读取旧 `.pi` 配置。

## 目录

- [打包运行时](#打包运行时)
- [环境要求](#环境要求)
- [快速开始](#快速开始)
- [MCP 服务](#mcp-服务)
- [配置 Provider](#配置-provider)
- [重试设置](#重试设置)
- [编辑 System Prompt](#编辑-system-prompt)
- [Doctor](#doctor)
- [更新](#更新)
- [License](#license)
- [翻译](#翻译)

## 打包运行时

本分发包含以下包，一次安装全部就位:

- `@earendil-works/pi-coding-agent`
- `pi-bar`（AxumAgent 打包分支，已并入原 pi-header）。Codex 样式状态栏自动查询 Sub2API 或 New API；`/balance` 手动刷新。New API 默认显示当前 API 令牌剩余额度，无限额度显示 `∞`；站点允许返回 `user_quota` 时显示账户余额。无需配置 provider 名称；接口不支持或权限拒绝时隐藏余额。
  - 上述接口不支持时，回退到旧版 One API 计费接口 `/v1/dashboard/billing/subscription` 与 `/v1/dashboard/billing/usage`。按美元额度减去美分用量；无限令牌标记显示 `∞`，不代表账户余额，`/balance` 会标明令牌额度。
  - 上下文百分比随每个流式增量刷新；提供商尚未上报用量时采用估算。UA 标签仅显示首个 `/` 前的内容；不含 `/` 时保留完整内容，终端宽度不足时裁剪。
  - 在 `npm run code` 中，点击输入框最左侧的 `✦`，或按 `Alt+O`，使用当前模型优化未发送的提示词。主任务运行中或已有排队消息时也可优化。优化期间锁定编辑、粘贴、历史、补全和提交。点击 `■` 或按 `Esc` 可取消优化并保留原文。成功只替换草稿，不自动发送，一次撤销可恢复原文。失败或超过 60 秒时保留草稿。Codex 和 classic 样式均支持，已有 `Alt+O` 绑定优先。
- `pi-companion`（合并自 pi-shortcuts + pi-guard：快捷指令 /plan /clear /ralph /rules /claude /plugin-create-mode + 响应守卫 + 建议旁观者 + 内置 claude-driver skill）
  - 在 `axum code` / `npm run code` 的终端输入框按 `Alt+C`，无需输入“继续”，即可续当前任务。保留未发送草稿，通过隐藏控制消息启动下一轮；原始会话记录仍保留该控制消息。繁忙、有排队输入、无任务或计划模式下不续跑；计划仍通过原审查入口批准。
  - 结束输出后靠右显示每次实际发送到空闲的总耗时，包含排队、工具、重试、恢复和人工确认等待。排队发送分别计时，快捷键续跑单独标识；中止/失败保留状态。已完成统计重入会话后仍可查看，不进入模型上下文或提示词历史。纯本地命令及撤回/未投递输入不算已完成的模型处理。
- `@narumitw/pi-goal`（所有 `/goal` 提示词——启动、目标更新、恢复、自动续跑及活动目标系统提示——均禁止模型调用 `dispatch_agent backend="controlled-pi"`，省略 `backend` 也禁止调用）。任务由主线程完成，禁止通过其他工具、别名或外部进程绕过。该规则不移除工具注册，不改变用户显式命令
  - Axum 默认自动恢复轮次阈值与重复输出阈值；阈值不构成费用硬上限。每次阈值触发只发送一条有效续跑提示。在 Agent 目录的 `pi-goal.json` 设置 `"autoResumeOnContinuationLimit": false` 或 `"autoResumeOnNoProgress": false`，可在对应阈值暂停。开关在保存、重载后保留；修改配置后重载扩展或启动新会话。token 预算与提供商额度停止规则不变。
- `pi-web-access`（Web 搜索、提取与内容整理工具：/websearch、/curator、/google-account、/search）
- `pi-hashline-edit-pro`
- `@gamaraan/todos-tool`（结构化 todo 追踪：todo 工具维护计划清单并以实时 HUD 显示在编辑器上方，另含 /todo 与 /todos-configure 命令）
- `pi-agent`（本地打包自 @giladbarnea/pi-user-agents）：后台派发默认关闭。启用后可使用 `/spawn`、`/scout`、`/blueprint`、`/dispatch` 和 `dispatch_agent` 批量派发，并查看实时进度。
- `/agent` 已禁用。`dispatch_agent` 的显式 `fullTools` 模式仍经父审批桥使用已启用工具。另支持 `outputSchema` 结果校验、11 项只读 LSP 操作、`ast`/`ast_grep`、本地 `code_search`（关键词排序或 LSP 符号查询，非向量嵌入）和 Node 断点调试。详情见 [pi-agent](plugin/pi-agent/README.md)。
- 派发入口统一为 `dispatch_agent`；`manage_agent` 仅保留 `status`、`wait`、`interrupt`、`close` 生命周期及批次管理，新增跨重启 `history` 查询。旧 `pi-subagents` 加载及 supervisor 工具已禁用。
- `pi-memory`（单 JSON 文件持久化跨会话记忆：/memory save|list|find|remove|recall|clear；零原生依赖）
- `pi-remote-control`（显式 `/remote on` 绑定当前会话，配合腾讯 OpenClaw 微信插件远程执行；[配置说明](docs/features/wechat-openclaw-control.md)）
- `@ff-labs/pi-fff`（仅桌面端：带频率排序的 FFF 文件搜索；Android 与 Windows 不包含）

## 会话定时任务

用自然语言安排任务：`CronCreate` 创建定时提示词或单次提醒，`CronList` 查看任务，`CronDelete` 取消后续调度。任务在会话空闲时触发，忙时合并错过的周期；循环任务七天后过期。恢复原会话时会载入尚有效的任务。设置 `AXUM_DISABLE_CRON=1` 可关闭调度。

## 环境要求

- **Node.js** >= 22.19.0
- **npm** >= 9
- macOS、Linux 或 Windows 终端，亦支持 Android/Termux。
- 一个 OpenAI 兼容的 API Key（或在 Web UI 中配置任意 Provider）。

## 快速开始

从 main 分支 tarball 全局安装 Axum:

```bash
npm install -g https://sakurabytecore.github.io/AxumAgent/downloads/axum-latest.tgz
```

全局安装会在 npm 全局命令目录注册 `pi`。Magpie 等工具通过 `PATH` 即可发现它，无需先启动 Axum。`pi [args...]` 与 `axum code [args...]` 共用入口，沿用 Axum 默认配置、打包扩展、配置目录和会话。`pi --version` 输出打包 Pi 的版本；`axum --version` 输出 Axum 的版本。

外部工具的 `PATH` 需包含 npm 全局命令目录；安装后重启此前打开的工具。若同一 npm prefix 已有其他包占用 `pi`，npm 会报 `EEXIST`。卸载原包或使用独立 prefix，不强制覆盖。

直接启动代理:

```bash
axum
```

在 Web 界面配置 Provider 与 System Prompt:

```bash
axum web
```

已有可用模型时，在 Axum 输入 `/skill:add-provider`，再提供去掉密钥的 OpenAI 兼容 cURL 示例，或提供 Base URL 和模型 ID。技能只添加本地配置，不修改项目代码，并分别检查模型注册与密钥就绪状态。请在启动 Axum 的环境中设置密钥变量；已打开的会话不会继承事后执行的 `export`。还没有可用模型时，先用 `axum web`。

保存提供商不会切换全局默认提供商、模型或思考强度。只有在列表为空时新增的第一个提供商会自动设为默认。要切换全局默认，请在提供商列表点击**设为默认**。

Web 与普通 `axum code` / `npm run code` 会话须使用同一 `PI_CODING_AGENT_DIR`。保存的连接设置、API 协议、模型上限与思考设置会更新当前模型；空闲时刷新已有状态显示，下一次请求使用新配置。已发出的请求不会被中断或重放。新增、克隆、导入和删除会自动刷新模型注册表。显式 `--thinking` 与临时选模继续有效；**设为默认**不会切换已经运行的会话。当前模型被删除时，请恢复提供商或明确选择可用模型，不会静默回退到同名内置提供商的凭据。`--safe` 跳过伴随扩展及其模型设置刷新。

在 `axum web` 的**导入 / 导出**标签页下载或导入 JSON 备份。备份包含全部提供商、全局提示词历史和各项目的提示词历史。如需包含会话，请先到**会话**标签页选中对应会话。导入会覆盖匹配的提供商、会话和提示词历史分组。点击已保存提供商旁的**导出**，仅下载该提供商，不含会话或提示词历史；若导出的是默认提供商，则保留默认选择。导出文件可能含有 API 密钥，请勿公开。

在浏览器中聊天（内置 pi-web 界面，与 `axum code` 共享 provider 与会话）:

```bash
axum chat
```

启动代理:

```bash
axum code
```

> 提示：在仓库检出目录里，直接运行 `node bin/axum.js code`（或全局安装的 `code` 命令）可以跳过 `npm run` 包装层，每次启动约省 0.2 秒。

若打包扩展导致启动失败，可进入安全模式启动，该模式不加载任何打包扩展:

```bash
axum code --safe
```

健康检查:

```bash
axum --version
axum doctor
```

桌宠默认不显示。在交互终端输入 `/pet` 打开。重载或切换会话后，需再次输入 `/pet` 才会显示。设置 `AXUM_DESKTOP_PET=0` 可禁用该命令。

## 安装额外扩展

```bash
axum install npm:pi-foo@1.0.0
axum uninstall pi-foo
```

`install` 复用打包集同一套缓存管线获取指定的 npm 包，记录到 `~/.axum/packages.json`（可用 `AXUM_USER_PACKAGES_FILE` 覆盖），编译其扩展入口，并在下一次 `axum code` 启动时加载。包名与打包集重复会被拒绝，这些版本由 Axum 统一管理；安装中途失败时清单会回滚到先前状态。Windows 下建议选择可安全剥离的 TypeScript 扩展（不含装饰器、enum 等内置剥离器无法处理的语法），因为 Windows 依赖内置剥离器而不是本地 `tsc`。仅加载包 `pi.extensions` 列表中的第一个入口。

## MCP 服务

MCP 支持内置于打包的 Pi 运行时（0.99+），无需安装任何扩展。添加一个服务即可使用：

```bash
axum mcp add        # 交互式：服务名、stdio 命令或 http(s) url、args、env
axum mcp list       # 列出已配置的服务
axum mcp remove <name>
```

在 `axum code` 会话内运行 `/mcp`，可查看连接状态并管理服务。

服务配置存于与 Cursor、Claude Code、Codex 通用的标准 `mcpServers` JSON 格式，写入 Pi 原生读取的位置：项目 `.pi/mcp.json` 或用户级 `~/.pi/agent/mcp.json`。项目文件存在时优先使用；`axum mcp add` 的 `--project` / `--global` 可强制指定其中一个文件。stdio 服务的命令行可携带参数：首个词作为 `command`，其余存入 `args`。`axum doctor` 会报告配置文件是否为合法 JSON，并在检测到旧版 pi-mcp-adapter 扩展残留时告警——它会替换内建的 `/mcp`。

## 全局 Hooks

打开 `axum web`，选择 **Hooks**。先新增 `task-summary.md` 等文件并保存内容，再新增命名的 `TaskCompleted` prompt Hook，选择该文件。Web 只管理全局配置和文件，并显示实际读取来源与保存路径。新增文件不会启用 Hook，保存命令不会执行命令。

`Stop` 仍是结束前的命令检查。`TaskCompleted` 表示 Axum 会话成功结束且空闲，不等同于 Claude Code 的任务标记事件或 JSON 提示词评估器。提示词在当前会话串行执行，恢复和排队的用户输入优先；Hook 自己结束不会再触发一轮。触发消息仅显示名称，结果、工具与审批正常显示。

后台扩展消息单独启动的运行不会触发 `TaskCompleted`。用户按 `Alt+C` 继续任务，或在后台运行中提交的跟进已处理时，正常结束后仍可触发。

使用 ↑ / ↓ 按钮调整同一生命周期内的 Hook，每次移动立即保存。列表按配置顺序显示，也包含停用项。运行时，启用且匹配的 Hook 依次按配置来源（全局 → 可信项目 → 项目本地）、group 顺序、group 内 handler 顺序执行。跨组移动保留每项原有 matcher 和组元数据，不支持跨生命周期排序。

首个 `TaskCompleted` 提示词投递前使用最新保存顺序。已经开始的链保持原顺序，不因换位置重复或漏执行；下一条任务使用新顺序。投递前仍检查停用、删除或修改的定义。编辑未保存字段时，取消丢弃提示可保留修改；保存遇到旧版本冲突会明确报错，不覆盖较新的配置。

```json
{"hooks":{"TaskCompleted":[{"hooks":[{"type":"prompt","name":"任务总结","promptFile":"hooks/task-summary.md"}]}]}}
```

`promptFile` 相对于实际选中的配置根；内联 `prompt` 是互斥的替代来源。默认配置为 `~/.axumAgent/agent/hooks.json`，文件位于其 `hooks/` 子目录；已有 `PI_CODING_AGENT_DIR` 覆盖二者。对应新配置优先于旧 `.pi`，新文件无效不回退。Web 写入新位置，不改写旧来源；将旧定义保存到新位置前，先在显示的目标目录创建引用文件。

点击 **保存 Hook 设置** 保存全局禁用开关；Web 新定义默认停用，需要在保存时明确勾选启用。定义中的 `enabled: false` 停用单项。文件保存会检测并发修改。删除定义会保留文件；引用中的提示词文件必须先解除引用再删。任意 shell 命令的间接引用无法可靠证明，因此仍有 command 定义时会保守阻止文件删除，不依据扩展名猜测安全性。仅支持受管理的 `.md`、`.js`、`.sh`、`.ps1` 文件，不支持任意路径或递归删除目录。

缺失或空提示词文件会明确报错。配置修改只影响后续投递，不改变已经提交的提示词。名称是展示元数据，完整提示词仍送给模型，并可能保存在原始会话记录中；不会额外授予写入、Git 或发布权限。

## 配置 Provider

从「快速开始」中的 `axum web` 的 Provider 标签页保存。

输入项:

- **API 协议**。`openai-completions`（默认）为 OpenAI 兼容协议，可用于任意兼容端点。`anthropic-messages` 走 Anthropic 原生协议（base URL 填不带 `/v1` 的 `https://api.anthropic.com`）；该端点不提供模型列表，请从预设候选选择或手动输入模型 ID。
- **Base URL**，例如 `https://api.moonshot.cn/v1`
- **API Key**
- **Model**，没有 `/models` 端点的 provider 可手动输入。
- **请求传输方式**。Responses 提供商可在「提供商 → 偏好设置」选择 **Stream**（HTTP SSE，默认）或 **WebSocket**。保存后从下一次请求生效，已运行此版本的会话无需重启。选择 WebSocket 前请确认端点支持。
- **上下文窗口**与最大输出 token 数独立。在提供商页面逐模型修改并保存，运行中的普通 `axum code` / `npm run code` 会话会更新当前模型及已有状态显示，无需重启或 `/reload`。未手动修改时，按已保存值 > `/models` 元数据 > 内置目录精确匹配 > 所选预设 > 128000 token 取值。
- **参考预设**（可选）。Anthropic（`https://api.anthropic.com`，原生协议）与 OpenAI Chat（`https://api.openai.com/v1`）一键模板，按厂商默认值填好 API 协议、base URL、提供商名、token 上限与模型候选，补上 API Key 并选择模型即可保存。

保存位置:

- `~/.pi/agent/models.json`
- `~/.pi/agent/axum.json`

保存后重新启动代理:

```bash
axum code
```

为兼容性考虑，`openai-completions` 形态的 provider 默认 `supportsDeveloperRole=false` / `supportsReasoningEffort=false`（`anthropic-messages` 形态的兼容性交给 pi-ai 处理）。

**Codex Responses 网关兼容。** `axum code` 和 `axum chat` 的所有 `openai-responses` / `openai-codex-responses` 适配器入口都发送非空的顶层 `prompt_cache_key`，优先级：`axum.json` 根字段 > SDK `sessionId` > 临时 UUID v4。保留 SDK 会话 ID 及其 UUID 版本：多轮、重试、恢复会话复用键；new/reset 新会话换键，配置固定覆盖值时除外。`cacheRetention: "none"` 仍保留此路由粘性键。这是网关兼容修复，公共 OpenAI Responses API 并非通用必填此字段。尚未执行真实线上网关验证。

将可选根字段合入 `${PI_CODING_AGENT_DIR}/axum.json`（默认 `~/.pi/agent/axum.json`），重启 `axum code` / `axum chat` 加载。省略 `prompt_cache_key` 即自动使用会话键；示例显式固定路由：

```json
{
  "prompt_cache_key": "my-gateway-route",
  "userAgent": "my-client/1.0",
  "codexHeaders": {
    "originator": "codex_cli_rs"
  }
}
```

请求头优先级：请求 `options.headers` > `model.headers` > 根字段 `codexHeaders` > 默认值。User-Agent 选择顺序：`AXUM_USER_AGENT` > 根字段 `userAgent` > `codex_cli_rs/0.125.0 (OS version; arch) TERM`，默认值使用真实系统版本、架构和终端标识；默认 `originator` 为 `codex_cli_rs`。`codexHeaders` 也支持 `OpenAI-Beta`：HTTP 默认不强加旧值 `responses=experimental`；WebSocket 保留 SDK 协议 Beta，可由配置或更高优先级请求头覆盖。

## 重试设置

在 `axum web` 的重试标签页配置 API 请求失败时的自动重试策略（启动方式见「快速开始」）。

配置项:

- **启用重试** —— 默认关闭。Pi 本体默认开启，但 Axum 要求显式启用。
- **最大重试次数** —— 默认 `3`。
- **基础退避延迟 (ms)** —— 默认 `2000`。指数退避: `baseDelayMs * 2^(attempt-1)`。

重试目标为过载、限流、服务器错误。上下文超长**不在**重试范围内（由压缩处理）。

保存位置:

- `~/.pi/agent/settings.json`

## 编辑 System Prompt

在 `axum web` 的 System Prompt 标签页编辑（启动方式见「快速开始」）。

默认:

```text
~/.pi/agent/SYSTEM.md
```

目标:

- **全局 `SYSTEM.md`** —— 默认，替换标准 prompt。
- **全局 `APPEND_SYSTEM.md`** —— 追加到标准 prompt。
- **项目 `APPEND_SYSTEM.md`** —— `<cwd>/.pi/APPEND_SYSTEM.md`。
- **项目 `SYSTEM.md`** —— `<cwd>/.pi/SYSTEM.md`。

保存前会显示 diff。若文件被外部修改则拒绝保存。

保存后，同一会话的下一次模型请求会自动使用最新规则，包括工具执行后的续轮，无需重启会话或执行 `/reload`。已经发出的请求不受影响。项目级规则继续遵循 Pi 原有的信任与优先级规则。

## 计划模式

输入 `/plan` 进入只读模式，不发起模型请求，再描述任务。输入 `/plan <需求>` 可直接进入模式，套用计划模板并发送需求。

`/plan <需求>`、`/build <需求>` 等提示词命令回显命令和用户需求，不显示展开后的模板。提示词历史只保留原始输入，不加入生成的模板内容。

- 方案就绪后，终端打开审查菜单。可用 `/plan review` 重新打开。直接发送反馈可修订方案，旧方案随即失效。
- 选择 **Approve and implement**、执行 `/plan approve`，或在后续用户输入中无缩进地单独一行发送 `[approval][/approval]`，可批准当前已就绪方案并以常规工具权限实施。标签可包含在较长输入中，但其他文字不会替换当前方案。只有直接用户输入、会话空闲且没有排队消息时才生效；没有就绪方案或会话忙碌时保持只读，引用、代码示例和扩展消息不触发批准。执行 `/plan cancel` 可退出，不执行方案。
- 计划中可读取文件，但不能编辑文件、执行大多数 Shell 命令或调用只读名单以外的工具。定时任务等到退出计划模式后再运行。恢复会话会恢复其计划状态。

只读限制作用于模型工具调用，不限制你手动运行的命令。`/blueprint` 仍单独转交方案，`/build` 保留原提示词流程。

## 自定义 `/plan` Prompt

`/plan` 支持用户级 prompt 覆盖文件：

```text
~/.pi/agent/plan-prompt.md
```

规则：

- 文件不存在时，Axum 回退到内置 `/plan` prompt。
- 文件存在时，Axum 直接使用其中内容作为 `/plan` 模板。
- 文件必须包含占位符 `{{requirement}}`，这样 Axum 才知道把用户需求插到哪里。
- 如果文件存在但为空，或不包含 `{{requirement}}`，`/plan` 会直接报错，而不是发送损坏的 prompt。

要自定义 `/plan`，请直接编辑本地文件。移除覆盖文件后恢复内置模板。

## 一键后台 Agent

默认禁止派发子代理。普通任务和 `/quick` 由主线程执行；`manage_agent` 仍可查询。需要启用时，在启动 Pi 前设置环境变量 `AXUM_SUBAGENT_DISPATCH=1`。下列派发命令需要先启用。

后台任务有三条预设命令：

```text
/spawn fix the login bug
/scout why does the build fail
/blueprint add dark mode
```

- `/spawn <任务>` —— 派发独立的一次性任务，完成后结果自动回投主会话；必须明确提供必要上下文。
- `/scout <任务>` —— 派发独立的一次性调研任务，不继承会话历史。
- `/blueprint <任务>` —— 以后台计划模式运行，完成后自动原样回投成稿方案。

预设仍支持追加参数，例如 `/spawn -m gpt-5 …`。`/agent` 只显示禁用提示，不派发任务。

## 用 `/usemodel` 切换模型

`/usemodel` 读取 `~/.pi/agent/models.json` 中配置的模型，打开交互式选择器，列出所有 provider 的所有模型并标注当前默认：

```text
/usemodel            # 打开模型选择器
```

每一项以 `provider/model` 显示，默认模型带 `  (default)` 标记。任选一个模型即可立即切换。
切换只在当前会话打开期间有效，不会把模型或思考强度保存为默认值。新会话按原有默认设置启动；恢复或分叉会话时不沿用临时选择，历史回复照常保留。要更改默认模型，请在 `/model` 中使用设为默认的操作。

支持图像的模型需在 `models.json` 声明 `"input": ["text", "image"]`。编辑提供商会保留该字段；伴随扩展会在输入与工具调用前刷新能力。图片直接交给当前模型，移除 `/vision` 备用视觉路由。

## Doctor

```bash
axum doctor
```

`doctor` 检查打包 Pi 缓存与入口点，并报告用户自装扩展的健康状态（含 MCP 配置文件是否为合法 JSON；若检测到旧版 pi-mcp-adapter 扩展会替换内建 `/mcp`，则给出告警）。

安全模式（`axum code --safe`）仅启动 Pi 本体，不加载上述打包扩展。


打包 Pi 运行时存储于用户缓存，而非 npm 全局包目录。因此重新安装 Axum 通常不会重复执行 `axum code` 的首次安装流程。

## 更新

```bash
axum update
```

从公开 GitHub Pages 下载 main 分支的安装包并重新安装 npm 全局包，不需要访问源码仓库或配置 GitHub 凭据。通常无需重新执行首次安装流程。

> 从旧源码归档安装的客户端仍使用 GitHub 源码地址，请用下方命令迁移。不再分发源码归档；公开仓库只保留官网、使用文档和重新构建的运行包，开发源码与历史保持私有。

> ```bash
> npm install -g https://sakurabytecore.github.io/AxumAgent/downloads/axum-latest.tgz
> ```

运行 `axum versions` 查看公开发布的标签，运行 `axum update 0.1.31`（也接受 `v0.1.31`）安装指定版本。main 包和版本列表在 Pages 部署成功及 CDN 缓存刷新后更新。

## License

Axum Agent 采用 **FSL-1.1-ALv2** 许可证：Functional Source License, Version 1.1, ALv2 Future License。未来许可授予为 Apache License 2.0。详见 [LICENSE](./LICENSE)。

## 翻译

- [English](./README.md)
- [日本語](./README.ja.md)
- [中文](./README.zh-CN.md)（当前）
