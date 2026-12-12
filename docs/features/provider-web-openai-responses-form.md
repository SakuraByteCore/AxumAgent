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

### 第二轮：标准 Responses 的空闲连接复用

基线：`0.1.31` / `527e187` 的 `src/responses-websocket.js` 每轮完成即关闭连接；真实回环服务连续 3 次请求建立 3 条连接。历史入口由 `15544f8` 引入，这是未做复用的性能空间，不是功能回归。
现有原生 Codex Responses 已有自己的连接机制，本次不重复实现。标准 Responses 在现有 preload 选路内租用同会话、同端点、同模型和同请求头身份的空闲连接，不改变 API 请求或自动合成 `previous_response_id`。

改前范围与保留断言：SSE→WebSocket→SSE 及其反向切换从下一次请求生效；在途请求不改道；Fast、身份头、完整 input 与调用方 continuation 原值不变；失败不重放为 HTTP。
新增状态断言：并发请求不共享在途连接；匿名请求和 `cacheRetention: none` 不复用；身份或会话变化隔离，A→B→A 只复用自己的空闲连接；取消、解析错误、失败、超时和服务器关闭后新请求能重建。
缓存只存空闲连接，最多 32 条，30 秒后回收；淘汰不影响活跃请求。缓存键使用身份摘要，不写入凭据、日志或配置。SDK 的现有 `registerSessionResourceCleanup` 负责按会话关闭连接，两个已安装 SDK 的实际清理入口均已验证。

| 测量 | 不复用 / 新连接 | 复用 | 条件 |
| --- | ---: | ---: | --- |
| 独立 helper p50 / p95 | 38.29 / 48.93ms | 1.30 / 1.72ms | 回环服务显式加入 30ms 握手延迟，各 12 次交替测量 |
| 已安装 SDK p50 / p95 | 7.94 / 16.44ms | 7.73 / 12.82ms | 无注入延迟，完整 SDK 解析，各 12 次 |
| bundled SDK p50 / p95 | 7.62 / 18.79ms | 7.51 / 16.95ms | 无注入延迟，完整 SDK 解析，各 12 次 |

复用后的 helper 26 次请求只建立 14 条连接（13 次独立请求及一条共享连接）；同会话连续 3 次请求只建立 1 条。受控握手场景显著改善，但无延迟回环的完整 SDK 中位收益很小；不能据此承诺外部提供商或完整代理任务有相同加速。

真实回归覆盖上述状态与原有 UI 保存选路：连接测试 19/19、提供商传输 3/3、协议身份 3/3；最终连同 Fast、补丁、编译邻接测试共 69/69 通过，无跳过。另外直接验证 API key、模型、提供商、端点变化及切回原身份不串用连接。
首次扩展基准时一个测试失败：测完第一个 SDK 后夹具未恢复 Stream，第二个 SDK 的首个 SSE 断言实际得到 WebSocket。修复夹具的前置恢复，没有改业务断言或放宽传输契约；随后两个 SDK 从原入口复测通过。
仅将回环服务的 `once(message)` 改为 `on(message)` 以支持标准协议同连接多轮请求，其余原断言保留。没有业务回滚。

```bash
AXUM_RESPONSES_WS_BENCH=1 node --test --test-timeout=30000 test/responses-websocket.test.js
AXUM_RESPONSES_WS_BENCH=1 node --test --test-timeout=30000 test/provider-transport.test.js
```

不改变用户使用方式，无需更新仍准确的 README。没有更新当前对话实例或全局安装；仅隔离会话加载最终实现。未测试外部提供商、TLS/代理实网、Windows/macOS 或实际 token 成本。
回退时撤销 `src/responses-websocket.js` 的连接租用及 `src/codex-responses.js` 的清理注册，保留原传输选择功能。网页选择 Stream 仍可在下一次请求恢复 SSE，不清空会话或配置。
