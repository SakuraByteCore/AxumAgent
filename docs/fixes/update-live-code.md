# 旧 Code 会话内的 Axum 更新

`axum code` 从 `20eed08299e2ab0c40aaf702dfdce39104a1f269` 起将 Pi 的 Fast 加载器写入子进程的 `NODE_OPTIONS`，首个包含该提交的标签是 `v0.1.28`。从旧会话内运行 `axum update` 时，npm 和安装脚本也继承这个指向旧安装目录的路径。若目标版本移动或删除该文件，npm 已替换包之后，安装脚本会因 `ERR_MODULE_NOT_FOUND` 退出，更新失败。

更新入口现在只从 npm 子进程的环境中剔除 Axum 的旧 Fast 加载器，保留其他 `NODE_OPTIONS` 和 npm 的退出状态。复用依赖、普通安装和指定版本的更新共用清理后的环境；不改变运行中 Code 的选项，也不终止会话。

## 实测

Windows、Node 22.20.0、npm 10.9.3、Pi 1.7.0，在带空格的隔离全局前缀，通过实际 CLI、Code 的 RPC shell 和真实 npm 安装脚本验证。用本地 tarball 替代 GitHub 下载，测试包不包含与更新路径无关的 Web 依赖。故障归档改名了旧 Fast 加载器文件；没有更改本机全局安装或重启用户会话。

| 操作 | 结果 |
| --- | --- |
| 未修复版本从运行中的 Code 更新到加载器改名的包 | npm 安装脚本报 `ERR_MODULE_NOT_FOUND`，退出 1，读回 `axum 1.2.3`。 |
| 修复后从运行中的 Code 执行 `axum update`，加载器改名 | 退出 0，读回 `axum 1.2.4`；未调用 `npm install`，依赖目录未替换，无暂存目录残留。 |
| 修复后从运行中的 Code 执行 `axum update 1.2.4`，加载器改名 | 走普通 npm 安装，退出 0，读回 `axum 1.2.4`。 |
| 修复后从独立终端更新，旧 Code 保持运行 | 成功复用依赖，退出 0，读回 `axum 1.2.4`。 |
| 快路径不可用时，从运行中的 Code 执行 `axum update`，加载器改名 | Git for Windows 的 GNU tar 不接受带盘符的归档路径；回退到 npm 安装后退出 0，读回 `axum 1.2.4`。 |
| 修复后传入坏归档 | npm 报 `TAR_BAD_ARCHIVE`，退出 1，读回 `axum 1.2.3`。 |

每条路径均检查了旧 Code 会话 ID 不变、仍能执行 shell 命令，以及新 Code 可读到 Pi `1.7.0`。合入远端基线 `56703bc` 后，首次快路径测试发现 Windows 自带 BSD tar 即使设置 `LC_ALL=C` 也会输出本地化月份，原解析器只接受三个英文字母。现只放宽月份列，保留原归档路径和条目校验；Windows 原生 BSD tar 快路径和回退用例复测通过。

未验证 Linux、Android 或 macOS 实机、GitHub 正式下载和本机全局部署。回退可用 `git revert` 撤销本次提交，不需要清空 Pi 缓存或用户配置。仍使用未修复 CLI 时，可从不继承旧预加载的独立终端运行 `axum update`，无需关闭旧会话。
