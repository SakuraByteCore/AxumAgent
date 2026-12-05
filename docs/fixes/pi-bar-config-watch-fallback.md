# 状态栏首次配置保存未刷新

## 问题与根因

当代理配置目录在启动时尚不存在，`pi-bar` 回退到 `watchFile`。首次保存若早于 Node 执行第一次异步 `stat`，首个样本就是保存后的文件，状态栏收不到创建通知，仍显示 `Off`。该回退逻辑由 `b419d520d321d0e06b9ae7a4600123894203b247` 引入，最早包含于 `v0.1.30`。缺目录用例在并发回归中失败；用 `UV_THREADPOOL_SIZE=1` 占用线程池，独立复现了缺少创建通知。

## 修改与验证

保持已有目录的 `fs.watch` 路径。回退路径同步记录初始文件状态，以 250 ms 间隔检查文件状态变化；会话关闭时停止定时器。界面和配置格式不变。

Termux / Node.js 24：`UV_THREADPOOL_SIZE=1 node --test test/pi-bar.test.js` 通过 46 项，覆盖目录已存在和启动时不存在两种情况。首次保存后显示 `Fast`；原子替换后显示 `Ultrafast`；关闭后重新显示 `Off`；会话结束后不再刷新。未在 Windows、macOS 或独立 Linux 主机复测。

## 回退

仅撤销 `plugin/pi-bar/index.ts` 中的轮询回退修复，重启 `axum code`。不修改 `axum.json` 或会话文件。回退会重新暴露首次保存未刷新问题。
