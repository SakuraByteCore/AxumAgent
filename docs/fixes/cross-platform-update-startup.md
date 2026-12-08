# 跨平台更新与冷启动

## 问题与根因

`1b22c9d34cfe27bfb2aaf0d8d6034f9956f4237e`（首个包含该提交的标签为 `v0.1.30`）加入了两个有平台限制的快路径：`axum update` 只在 Android/Linux 尝试复用依赖，且使用 GNU tar 专有选项；`axum code` 首次安装只在 Android/Termux 使用锁文件。各平台已有的热启动缓存不受这两处限制影响。

## 修复

- `axum update` 接受 GNU tar 和 BSD tar（含 Windows `tar.exe`）。从 main 更新时，只有全局包位置、依赖图和安装状态均符合条件才复用依赖。依赖变更、指定版本或不满足快路径条件时仍由 npm 安装；激活失败时保留原回滚机制。
- `axum code` 为 Windows 和 Linux/macOS 提供匹配各自打包集的锁文件，首启优先执行 `npm ci`。包清单不匹配、使用自定义 npm 扩展或锁定安装失败时保留 `npm install` 路径。热启动继续复用缓存，不改变平台扩展名单。

## 验证与回退

- Termux、Node 24、npm 11：构建、106 项定向测试及打包清单检查通过。交付审计从带空格的隔离全局前缀运行真实 `axum update`，仅把下载替换为本地 tarball。命令从 `1.2.3` 更新到 `1.2.4`，依赖目录 inode 未变，未调用 `npm install`，无更新暂存目录残留。定向测试覆盖依赖变化、归档拒绝及更新回滚。
- 在 Termux 模拟 Windows/Linux 平台选择：真实 `axum code --version` 冷启动执行 `npm ci`，热启动未重装。故障注入验证 Windows 分支在 `npm ci` 失败后清理临时产物，回退到 `npm install`，仍输出 Pi `1.7.0`。模拟器初次缺少 `npm.cmd`，补上指向真实 npm 的临时入口后复测通过；不涉及仓库回滚。未验证 Windows/macOS 原生执行或耗时。
- 如需绕过更新快路径，直接用 `npm install -g` 安装目标 Axum tarball。如需撤销本次代码变更，恢复更新和锁文件选择逻辑即可；无需清空 Pi 缓存或用户配置。
