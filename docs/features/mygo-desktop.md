# MyGo 桌面聊天

## 如何运行

在仓库目录安装 Node 依赖。使用 Go 1.27.3 或更新版本构建 MyGo 窗口：

```bash
npm install
npm run desktop:build
npm run desktop
```

Windows 使用 WebView2；macOS 使用 WKWebView；Linux 使用 WebKitGTK。构建产物位于 `desktop/dist/`，需要与仓库和 Node 运行环境一起使用，不是独立安装包。可传递交互式 Pi 启动参数，例如 `npm run desktop -- --safe`。Android/Termux 可以运行 `npm run desktop:browser`，在同一设备打开输出的本机 URL。用 `Ctrl+C` 停止预览。

在聊天输入框直接输入消息、`/` 命令或 `!` 命令。用 `Tab` 采纳补全；用 `Enter` 发送或用 `Shift+Enter` 换行。模型、设置、会话历史及扩展弹窗打开 Pi 面板。用键盘或面板按钮操作；用输入框插入中文。点击「Pi 面板」可查看原生终端视图中的额外输出。

## 技术变更

- `20eed08` 引入的 MyGo 壳启动 Pi Web。Pi Web 使用 RPC，RPC 不实现 Pi 扩展的 `ctx.ui.custom()`，不能覆盖交互终端的命令行为。
- MyGo 现在启动仓库的 `axum code` 入口。仅桌面子进程加载适配层，复用原生编辑器分发、扩展、模型配置、补全、工作目录和会话管理。不维护第二套命令白名单。Pi 的补全仍遵守当前项目的隐藏策略，隐藏命令可手动输入。
- 桌面新增私有本机 SSE 和操作端点；未变更 `axum code`、`axum chat` 或会话文件契约。终端帧适配依赖当前固定的 Pi 渲染器；升级 Pi 后执行桌面集成测试。面板渲染文本和选择样式，不模拟终端图形协议或外部终端应用。

## 验证与回退

- 桌面桥用真实 Pi 验证 `/plan`、`/settings`、`/name`、`/new`、`/resume`、`/quit`、`!!`、扩展的 `ctx.ui.custom()`，以及本地模拟模型的多段流式输出。首轮流式测试误计模型发现请求；将计数限定到 `/v1/chat/completions` 后通过。未改用线上模型。
- Chromium 验证输入框、`Tab` 补全、`Enter` 启动命令、`Escape` 退出原生设置面板及窄窗口布局。原 CLI 帮助输出对照一致；CLI、命令钩子和 Pi Web 的 44 项定向回归通过。
- 在 Android/Termux 核对固定 MyGo 源码和 Windows 交叉编译诊断。此环境没有 Go 1.27.3 的 Android 工具链，未完成正式构建及原生窗口实机验收。诊断构建使用隔离副本和 `GOEXPERIMENT=jsonv2`，不替代正式构建。
- 回退：停止桌面入口，继续使用 `npm run code` 或 `npm run chat`。无需迁移或回滚会话文件。
