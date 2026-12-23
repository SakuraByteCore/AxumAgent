# Axum Agent

**把编码代理工具箱带进终端，电脑与 Android/Termux 都能用。**

[官网](https://sakurabytecore.github.io/AxumAgent/) · [快速开始](#快速开始) · [更新](#更新) · [English](./README.md) · [日本語](./README.ja.md)

Axum 将 Pi 编码内核、精选扩展、本地 Web 配置与持久记忆整合为一次安装。

> 这是官网与运行产物的公开分发仓库，开发源码和历史保持私有。安装及更新公开运行包不需要 GitHub 登录或源码仓库权限。

公开安装包仅保留运行文件、用户说明、技能与许可，不包含内部开发笔记。发布检查覆盖当前包与历史版本包，发现可识别凭据、个人本机路径或私人服务地址时阻断。重建安装包不会清除旧 Git 提交或缓存副本。

## 能做什么

- **在终端或浏览器中工作。** 在项目目录编码、恢复会话，或使用浏览器聊天界面。
- **在本地管理模型。** 用 `axum web` 配置提供商、模型、系统提示词与 Hooks。
- **先审查，再实施。** `/plan` 保持只读，方案就绪后由你批准执行。
- **保留有用的上下文。** 持久记忆、会话历史与会话内定时提示，方便继续之前的工作。
- **按需使用工具。** 运行时提供 MCP、Web 搜索、代码搜索、AST 检索、LSP 与 Node 调试；扩展按平台支持情况加载。

代码分析工具由模型按需选择，不会自动在后台运行，也不是 `/code_search` 这样的斜杠命令。可以在提示词中点名，例如「用 code_search 在 src 中查 invalidate cache」，或「用 ast_grep 找 name 为 loadConfig 的 FunctionDeclaration 节点」。

开发中的运行产物减少了停用 Hook 命令的重复筛选；关闭全部 Hooks 时，不再检查被禁用的低优先级配置。配置变更仍在下一次调用生效，权限检查与执行顺序不变。仅最新公开开发运行产物提供此改进，发行标签保留此前行为。更新后请重开终端会话，不保证模型响应或外部命令更快。

文本与 AST 目录搜索最多扫描 1000 个文件和 1000 个目录，跳过超过 128 KiB 的文件；完整格式化 JSON 最多 24 KiB，截断会明确标记。LSP 使用已有的语言服务器，不会自动安装。

## 环境要求

- Node.js **22.19.0 或更新版本**，npm **9 或更新版本**。
- Windows、macOS、Linux 终端，或 Android 上的 Termux。
- 已配置的模型提供商，以及它要求的认证信息。

<details>
<summary>Android / Termux 前置准备</summary>

先在 Termux 中安装 Node.js，再执行全局安装命令：

```sh
pkg update
pkg install nodejs-lts
node --version
npm --version
```

确认安装的版本满足上述要求。

</details>

## 快速开始

**1. 安装公开运行包。**

```sh
npm install -g https://sakurabytecore.github.io/AxumAgent/downloads/axum-latest.tgz
```

**2. 配置模型。**

```sh
axum web
```

打开 Provider 页面，填写 API 协议、Base URL、认证信息与模型并保存。模型选择规则见[配置 Provider](#配置-provider)。

**3. 打开一个已有项目目录，启动编码代理。**

```sh
axum
```

运行时使用用户缓存，重装通常可保留缓存与配置。无需克隆源码仓库，也无需本地构建。

## 常用命令

| 命令 | 用途 |
| --- | --- |
| `axum` / `axum code` | 启动终端编码代理 |
| `axum resume` | 打开历史会话选择器 |
| `axum web` | 管理本地提供商、提示词、重试与 Hooks |
| `axum versions` | 查看公开分发的版本 |
| `axum update [version]` | 更新到 main，或切换到指定发行版本 |
| `axum doctor` | 检查运行时、扩展与 MCP 配置 |
| `axum code --safe` | 不加载打包扩展，仅启动 Pi |
| `axum --help` | 查看 CLI 参数 |

全局安装也会注册 `code` 与 `pi`。`pi` 和 `axum code` 使用同一入口；`pi --version` 显示 Pi 版本，`axum --version` 显示 Axum 版本。请将 npm 全局命令目录加入 `PATH`。

最新更新修复了 `axum code` 刚进入界面时的输入停顿：启动不再打开并扫描全部文件编辑历史库，语法高亮分步加载。文件校验、撤销与高亮仍保留。执行 `axum update` 后重开 `axum code` 即可，无需清空缓存或重新配置。

终端输入框中，`Alt+O` 优化未发送草稿，不会自动发送；`Esc` 取消该优化。重复刷新复用未变化的输入显示，大量优化响应事件会让出调度，让停止操作保持响应；模型网络耗时不变。`Alt+C` 可保留草稿并继续空闲任务；繁忙、存在排队输入或处于计划模式时不续跑。

Responses 会话遇到 `invalid_encrypted_content` 时，会在请求中移除被拒绝的加密推理项并自动重试一次，保留用户指令与已完成的工具结果，不改写会话历史。HTTP 与 WebSocket 均支持；主动取消不会触发恢复。其他超时、限流或服务故障仍按原重试设置处理，不保证自动恢复。

0.1.33 已修复：`/compact` 后用量暂时未知时，百分比显示 `—%`，下一次模型回复提供用量后恢复数字。Codex 显示剩余上下文，Classic 显示已用上下文；压缩前的旧百分比会立即清除。

0.1.33 中，默认 Codex 风格输入框采用全宽灰色面板，正文上下各留一行灰色留白；空输入或单行输入占三行，多行随正文扩展。优化按钮仍在文字旁，classic 边框、补全和快捷键不变。更新后重新打开 `axum code` 加载新外观。

### 任务输出（实验性）

成功的终端任务仅折叠中间的处理过程，完整问题描述和最终回复始终可见；点击二者之间的摘要可展开或收起过程，摘要保留状态和耗时。没有中间内容或无法确定最终回复时不自动折叠。运行、失败、中止及等待确认的任务保持展开；手动展开后，后续更新及同进程会话重入不自动收回。缺少可靠结束信息的旧记录保持展开，不删除输出或模型上下文。

工具调用进一步贴近 Codex：Shell 使用 `Running` / `Ran` 标题，失败显示 `Failed`；结果首行以 `└` 引导，后续行四列缩进，不再堆叠状态标签或结果前的空行。未知工具默认显示紧凑参数，点击展开后保留完整参数与结果。专用差异、自绘工具、图片、耗时与完整输出提示保留。点击任务摘要展开中间过程，再次点击同一摘要即可收起；点击工具结果只切换该工具，不收起整个任务。完整问题与最终回复、失败/中止/确认保护不变。隔离 SDK 与真实 PTY 已验证，物理屏幕和系统剪贴板仍待验收。运行 `axum update` 后重新打开 `axum code` 或 `npm run code` 加载新显示，运行中的会话不会热更新。

0.1.33 已包含上述实验性任务输出改进，浏览器 `axum chat` 命令仍已移除。用 `axum update` 更新，`axum code` 执行任务，`axum web` 管理工作区；原有会话和配置保留，真实终端验收仍待完成。

### 任务提醒

在交互终端中，持续至少 30 秒的任务真正结束后，Axum 响铃一次；自动重试、排队输入与 `TaskCompleted` 提示词 Hook 会先执行完。打开阻塞式确认或输入界面（包括计划审查）时立即提醒。失败任务显示失败状态；按 `Esc` 主动中止不发送结束提醒。

启动前设置 `AXUM_TASK_NOTIFY=0` 可关闭提醒。用 `AXUM_TASK_NOTIFY_MIN_MS` 设置非负毫秒数，调整结束阈值；`0` 包括短任务，无效值沿用 30000。提醒不会批准任何操作。

识别到 Kitty 时发送 OSC 99 桌面通知；Ghostty、iTerm2、WezTerm 和 rxvt 发送 OSC 777，同时保留响铃。其他终端只响铃。终端与系统必须允许通知和声音、振动或视觉铃声；控制序列已发送不等于实际送达。SSH/tmux 可能需要对应终端的转发设置。本功能不覆盖 print/JSON/RPC 输出、桌面 WebView、后台子代理或 `--safe`。

### Shell 进程管理

输入 `/processes`，列出本 Axum 实例在当前工作区启动且仍存活的 shell 任务。列表显示任务 ID、仅含可执行文件名的摘要（不保留参数）、PID/PGID、启动时间和所属会话。agent 繁忙时立即显示在输入框上方，回合结束后再写入历史。

输入 `/processes stop <id>`，无需模型请求即可终止该任务已核实的进程组。发送 `SIGTERM` 后复查，两秒后仍存活且身份有效的成员使用 `SIGKILL`；其他任务继续运行。前台 server，以及普通重定向的 `command &`、`nohup command >log 2>&1 &`，在启动 shell 返回和同实例会话切换后仍可管理。

桌面端任务运行时，打开现有 **Pi 面板** 查看即时终端列表；在输入框提交同样的命令。

身份核查目前支持 Linux 和 Android/Termux；其他平台显示无法核实并拒绝终止。不收养旧孤儿进程、其他 Axum 实例、宿主重启前的任务或脱离受管进程组的 daemon。`--safe` 模式不提供此命令。

## 配置 Provider

在 `axum web` 的 **Provider** 页面：

0.1.33 将提供商偏好、规则编辑与列表操作改为按需展开。点击「高级设置」「规则」或行尾「更多操作」即可使用。保存立即显示进度，删除仍需确认；实体触屏与非 Chromium 浏览器仍待验证。

- 选择 API 协议，填写 **Base URL**、认证信息与 **Model**。端点不提供模型列表时，可手动填写模型 ID。
- OpenAI 兼容端点使用 `openai-completions`。Anthropic 原生协议使用 `anthropic-messages`，Base URL 为不带 `/v1` 的 `https://api.anthropic.com`。
- Responses 提供商默认使用 HTTP SSE；只有端点支持时，才在偏好设置中选择 WebSocket。上下文窗口与最大输出 token 数是两个独立设置。

空列表中新增的第一个提供商会成为默认项。保存其他提供商不会切换默认项或正在运行的会话；使用**设为默认**影响后续新会话。`/usemodel` 只临时切换当前会话。

Web 与终端会话须使用同一 `PI_CODING_AGENT_DIR`。支持实时刷新的连接与模型设置从后续请求生效，已经发出的请求不会被中断或重放。

## 任务进度

多步骤任务可以要求代理使用 `update_plan`。**Updated Plan** 清单显示待办（□）、正在进行（→）和已完成（✔），同时最多只有一步正在进行。`/todo` 可查看或编辑同一清单；原有 `todo` 仍支持阶段和阻塞事项。进度随会话保存，重开或分支会话时恢复。关闭 Todo 也会禁用 `update_plan`；安全模式不加载扩展。

清单只记录进度，不会自行执行任务，也不代表批准计划；它本身不增加模型请求。

0.1.33 已支持：`todo` 与 `update_plan` 的终端显示统一参考 Codex：待办使用 □，当前步骤加粗突出，完成项使用 ✔ 并淡化划线；长文本换行对齐，长清单优先显示当前工作，完整内容仍可用 `/todo` 查看。工具调用也减少重复解析和数据复制，权限检查与配置实时生效保持不变。

## 计划模式

输入 `/plan <需求>` 请求只读方案。方案就绪后审查并选择 **Approve and implement**，或执行 `/plan approve`。`/plan review` 重新打开审查菜单；`/plan cancel` 退出，不实施方案。

计划模式不授予额外写入或发布权限，批准后仍遵守正常工具权限。

## MCP 服务

MCP 已内置于运行时，不需要额外的 MCP 适配器。

```sh
axum mcp add
axum mcp list
axum mcp remove <name>
```

`add` 会引导填写 stdio 命令或 HTTP(S) 端点；会话内用 `/mcp` 查看连接状态。配置采用标准 `mcpServers` 格式，存于 `.pi/mcp.json` 或 `~/.pi/agent/mcp.json`，可用 `--project`、`--global` 明确选择作用域。

## 全局 Hooks

在 `axum web` → **Hooks** 新建受管理的 Hook 文件，保存后在命名定义中选择它。新定义默认停用，需要明确启用；保存命令不会执行命令。

`TaskCompleted` 在任务成功结束后触发，提示词 Hook 在当前会话串行执行，排队输入和恢复优先。用 ↑ / ↓ 调整同一生命周期内的顺序；已开始的链保持原顺序，后续任务使用保存后的顺序。

Web 只管理全局 Hooks。默认配置为 `~/.axumAgent/agent/hooks.json`，文件在其 `hooks/` 目录，`PI_CODING_AGENT_DIR` 可覆盖路径。可信项目 Hooks 仍可在运行时使用。删除定义保留文件，仍被引用的提示词文件不能直接删除。

## 重试设置

自动重试**默认关闭**，在 `axum web` 的重试页面启用和配置。重试针对适用的传输、过载、限流及服务器错误；上下文超长由压缩处理，不属于这项重试设置。

内置响应守卫是独立且有次数上限的中断兜底。只匹配服务返回的错误信息，不扫描已生成的回复；数字模式必须是 HTTP 状态码，而不是编号或数量。认证、权限和硬性额度不足不会自动续跑，旧配置中的宽泛模式也不能绕过此限制。瞬态恢复默认不逐次提示，但次数耗尽和投递失败仍会告警；显式设置的 `notifyOnAutoContinue: true` 保持有效。守卫配置优先级依次为 `.pi-response-guard.json`、`.pi/pi-response-guard.json`、`~/.pi/agent/extensions/pi-response-guard/config.json`。用 `errorPatterns: []` 仅关闭错误模式续跑，用 `enabled: false` 关闭守卫；不改变原生重试与压缩设置。执行 `axum update` 后重开终端会话。

## 编辑 System Prompt

在 `axum web` 的 **System Prompt** 页面编辑全局或项目的 `SYSTEM.md` / `APPEND_SYSTEM.md`。保存前显示差异，文件被外部修改时拒绝覆盖。

**`v0.1.33` 已支持：** 在「文件」下拉框选择 **当前工作区 AGENTS.md**，可编辑启动 `axum web` 时所在目录的根目录规则文件。依次使用已有的 `AGENTS.md`、`AGENTS.MD` 或 `agents.md`；均不存在时，保存会创建 `AGENTS.md`。切换文件会分别保留内存草稿；点击 **重新加载文件** 放弃修改前需要确认，文件被外部修改时拒绝旧草稿覆盖。此功能不编辑全局或父目录规则、不跟随符号链接、不改变运行时发现和信任机制，也不自动重新加载运行中会话的 AGENTS。请重新加载资源或重开会话以读取修改；已有 `AGENTS.override.md` 仍优先。小写 `agents.md` 可编辑，但运行时仍按标准大写名称发现文件。页面刷新恢复选择，不恢复未保存草稿。

保存后的规则由同一会话的后续请求读取，无需重启；项目的信任与提示词优先级仍然生效。

**0.1.32 与 main 已支持：** 同一页面可新增 `rules.md` 或其他 `.md` 规则文件，编辑、保存、重新加载和删除。全局文件位于代理目录的 `rules/` 子目录（`PI_CODING_AGENT_DIR` 可覆盖代理目录），项目文件位于 `.pi/rules/`。下拉框列出受管理的文件，并展示所选文件的绝对路径。点击 **Content（内容）右侧** 的 **插入规则引用**（规则管理区域不显示此按钮），会在提示词草稿光标处插入 `Always follow the rules defined in`，后接单引号包裹的绝对路径；需另行保存系统提示词才会应用。文件不会自动注入；删除文件后须自行移除已有引用。外部修改会阻止旧内容覆盖或删除，请重新加载后操作。此 API 不允许编辑任意路径或符号链接。

0.1.32 与 main 同样已支持：OpenAI Responses 与 Codex Responses 请求在提示词钩子处理后，对未改变的系统文本、工具定义和历史输入项进行确定性序列化。对象键及工具声明集合排序一致，文本字节和历史顺序保持原样。追加轮次保留已有输入前缀，仍发送完整历史。规则、工具、历史的实际修改及上下文压缩可能使对应前缀失效。缓存命中与写入计量由提供商决定，受模型、最小前缀长度、保留期限和路由条件影响；Axum 无法保证只对新内容计费或写缓存。

## 更新

```sh
axum update
axum versions
axum update 0.1.33
```

不指定版本时，`update` 安装从 main 构建的运行包；`0.1.33` 或 `v0.1.33` 选择对应发行包。更新在 Pages 部署和 CDN 缓存刷新后生效。

旧客户端若仍访问 GitHub 源码归档地址，请用[快速开始中的安装命令](#快速开始)重新安装；无需克隆私有源码，也无需清空配置。

## 可选功能

- **额外扩展：** `axum install <pkg>`、`axum uninstall <pkg>` 管理用户扩展，注册项在下次启动时加载；兼容性取决于扩展本身。
- **后台 Agent：** 派发默认关闭。在启动前明确设置 `AXUM_SUBAGENT_DISPATCH=1` 后，可使用 `/spawn`、`/scout`、`/blueprint`。需要主 Agent 同等工具体验时，让主代理以 `fullTools:true` 调用 `dispatch_agent`；文件、命令、网页、MCP、代码分析、记忆和自定义工具均经父级实时审批桥执行。子任务继承当前设置与指令，不继承会话历史，也不能递归派发；默认仍为 scoped 模式。详见[子代理运行说明](docs/subagent-runtime.md)。
- **定时提示：** `CronCreate`、`CronList`、`CronDelete` 管理会话内任务，循环任务七天后过期；不是外部调度服务。
- **桌宠：** 在支持的交互终端用 `/pet` 打开，默认隐藏；`AXUM_DESKTOP_PET=0` 可禁用该命令。

## 排查问题

```sh
axum --version
axum doctor
axum code --safe
```

找不到命令时，检查 npm 全局命令目录是否在 `PATH` 中。安装时若 `pi` 报 `EEXIST`，请移除冲突包或使用独立 npm prefix，不强制覆盖。

API Key 与导出的配置备份应保持私密。反馈问题时，在 [Issues](https://github.com/SakuraByteCore/AxumAgent/issues) 提供平台、Node/npm/Axum 版本与去除敏感信息的错误。

## License

Axum Agent 使用 **FSL-1.1-ALv2**，未来 Apache License 2.0 授予以 [LICENSE](./LICENSE) 为准。公开包包含构建后的运行产物，不包含开发仓库及其历史；运行产物仍可被分析。
