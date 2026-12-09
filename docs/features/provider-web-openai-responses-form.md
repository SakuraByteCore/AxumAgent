# Provider Web 原生支持 OpenAI Responses API 技术变更说明

### 问题

AxumAgent 的 pi 引擎原生支持 `openai-responses`（`pi-ai/dist/api/openai-responses.js` 与 `BUILTIN_APIS` 注册在案），但 Provider 设置 UI 将协议形态锁定为 `openai-completions` / `anthropic-messages` 两种：`API_FORMS` 缺少 Responses 条目、`normalizeApiForm` 对未知 api 抛错、前端 `setApiForm` 将未知值静默回退为 `openai-completions`、后端 `/api/models` 白名单拒绝 Responses 形态。用户此前只能手工编辑 `~/.pi/agent/models.json` 写入 `"api": "openai-responses"`，且一旦在 Web UI 重新保存即被改写丢失。

### 原因

- 事实：pi 运行时 `provider-composer.js` 的 `modelFromJson` 接受任何已注册 api id，无白名单；瓶颈完全在 AxumAgent 配置层。
- 事实：前端 `/api/models` 请求体不携带 api 字段，模型拉取走 `/v1/models`（Responses 与 Chat Completions 共用同一列表端点）。
- 推论：只需在配置/UI 层放开该形态并保证未知 api 原值透传，即可完整打通，无需触碰 pi 引擎。

### 修改点

按用户确认的方案 B / A / A 实施：

1. `src/provider-config.js`
   - `API_FORMS` 新增 `{ id: "openai-responses", labelKey: "apiShapeOpenAIResponses", fetchable: true }`。
   - `PROVIDER_PRESETS` 新增 `openai-responses` 预设（baseUrl `https://api.openai.com/v1`、contextWindow 128000、maxTokens 16384、候选 `gpt-5`/`gpt-4.1`）。
   - `normalizeApiForm` 由"未知值抛错"改为"非空原值透传、空值回退默认"（移除 `KNOWN_API_FORMS`），保证 models.json 中手写 api 值在 UI 重新保存时不被覆盖。
2. `src/provider-web.js`
   - 协议下拉静态 HTML 增加 `openai-responses` 选项。
   - 前端 `setApiForm` 改为未知 api 原值透传：动态追加 `data-custom` 下拉项显示原文，不回退改写；已知形态时清除残留自定义项。
   - `updateApiFormUi` 改为 undefined-safe（`form?.fetchable ?? false`），未知形态禁用可用性测试按钮并提示。
   - 后端 `/api/models` 门禁由单一 `openai-completions` 放开为 `openai-completions` 与 `openai-responses`。
   - i18n 三语（en/ja/zh）补齐 `apiShapeOpenAIResponses`、`presetOpenAIResponses`，并更新 `testUnsupportedForm` 文案覆盖 Responses 形态。
3. `test/provider-config.test.js`、`test/provider-web.test.js`（对称回归断言同步）
   - 未知 api 断言由 `assert.throws(/Unsupported API form/)` 改为透传等值断言。
   - 预设清单断言纳入 `openai-responses`。
   - `/api/models` 拒绝文案正则同步更新。

### 预期结果

- 验证依据：`node --check` 语法通过；`npm test` 全量 **501 pass / 0 fail**（12.6s）；`buildProvider` 冒烟验证 `openai-responses` 落盘、未知 `custom-gateway` 透传、空值回退 `openai-completions` 均符合契约。
- 运行状态：Provider 页可选 OpenAI Responses 协议与预设；保存后 `api` 原值写入 models.json；Fetch/测试按钮对 Responses 形态可用。
- 构建命令：`npm test`（node --test test/*.test.js）。
- 清理记录：无中间产物产生。

### 按提供商切换 Stream / WebSocket

`axum web` 的提供商偏好新增请求传输方式。Responses 提供商默认用 HTTP SSE（Stream）；保存 WebSocket 后，共用同一 `PI_CODING_AGENT_DIR` 且已加载此版本的 Code 和 Web Chat 从下一次请求开始切换，已经发出的请求不变。OpenAI Chat 和 Anthropic 不显示此选项；模型列表和原有可用性探针不改变。

- 两个实际使用的 Pi AI 版本都只为标准 Responses 提供 HTTP 请求入口。Axum 在已有 preload 的请求边界选路：标准 Responses 使用 WebSocket 发送同一份 Responses 请求并交还原 SDK 的事件解析器；自定义 Codex Responses 使用 SDK 自有传输。标准 Responses 的 WebSocket 连接失败不转发成 HTTP 请求。Web Chat 启动时移除继承的旧 Axum preload，避免旧 hook 抢先注册。
- 契约为兼容新增：`GET /api/config` 对 Responses 提供商增加 `transport`，`POST /api/save` 接受可选 `sse` / `websocket`，拒绝非法值及不支持协议的 WebSocket 选择。省略沿用原值，新建默认为 Stream。只有非默认值写入 `models.json`，随提供商复制、改名、备份和恢复；旧备份仍可读。
- Windows / Node 22.20.0：Chrome 打开真实 `axum web`，验证默认值、保存刷新、另一提供商隔离、切回 Stream 及 Fast 保留。实际 `axum code --safe --mode rpc` 和 `axum chat` 各在同一会话走完 SSE → WebSocket → SSE，并读回完整回答。回环服务验证了 `response.create`、缓存键、Fast 档位和出错不重放；旧版在相同请求入口只发 HTTP。补跑新传输回归、已有 Responses / Fast 和提供商设置用例。首次并行运行触发超时；旧 Codex 长连接计时器用 SDK 清理，按相关分组复测。
- 使用本地上游和假凭据，未验证外部提供商、中间代理、其他系统或 MyGo 原生窗口。不新增依赖，不更改全局安装。回退时从网页选回 Stream 即可恢复 SSE；代码回退只撤销本次传输功能改动。

### 终端状态栏：传输方式

> 改前验收契约：从 `axum code` 的真实终端观察内置 `pi-bar`。当前 Responses 提供商未设值时显示 `Stream`；同一终端空闲时从 `axum web` 保存 `WebSocket` 再保存 `Stream`，状态栏不需输入、缩放或重启即可更新。切换到未设置的另一 Responses 提供商显示其 `Stream`，切到 Chat/Anthropic 不显示传输标签。各布局只显示类型值，不加前缀，不截出半个标签；保留已有模型、Fast、UA 和宽屏指标。经典布局按其现有单行样式验证。

> 隔离验收重建：在工作区 `.tmp` 运行 `py .tmp/transport-bar-e2e.py baseline` 或 `final`。脚本以本机已有的 Pi 1.7.0 隔离缓存为依赖，创建独占配置目录和 Windows ConPTY，仅使用回环端口与假凭据，不修改全局安装或用户配置。

`pi-bar` 复用实际请求使用的提供商传输配置：状态栏显示的是保存后的选择，不是当前连接的握手状态。监听 `models.json` 和已有的 `axum.json`，保留目录监听、轮询回退和会话退出清理。空间不足时优先保留已有字段，整个传输标签移到次行或隐藏，不显示半截。

- 改前 `15544f8` 已实现请求切换，但没有向 `pi-bar` 暴露传输状态；Windows ConPTY 实测保存成功、终端无标签。改后在 Node 22.20.0 / Pi 1.7.0 的隔离会话中，用原生 `axum code` 默认扩展验证空闲保存 `Stream → WebSocket → Stream`，以及相同模型 ID 在不同提供商间切换。实测覆盖 52、118、161、172 列的 Codex 布局及 118 列的经典布局；`Fast`、UA、模型和原宽屏指标仍显示。
- 初次使用的旧测试缓存不能启动，切换到已验证的隔离 Pi 缓存后完成基线。经典布局曾触发新标签的颜色渲染错误，改为直接使用主题文字色后真实入口复测通过。
- 最终版通过 105 项定向检查，覆盖状态栏布局、文件替换和轮询回退、Fast 与请求传输回归；Chrome 隔离会话复测了网页保存、刷新与提供商隔离。

回退时只撤销状态栏新增标签、配置监听扩展和读取桥，保留 `15544f8` 的网页配置与请求传输。不改已运行的用户会话或全局安装；未验收 MyGo 原生窗口、其他操作系统或外部提供商。
