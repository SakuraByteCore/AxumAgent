# 默认文件工具选用提示

## 问题与根因

Hashline 已注入文件工具的参数和锚点用法，但新会话没有明确要求优先使用专用工具，模型仍会用 Python 等脚本做普通文件编辑。`7ba17a148042404d570718bf4d7ebcda19682b85` 引入的 `Focus Execution Policy` 只约束过程叙述和进度，不含文件工具优先级；最早包含该提交的发布标签为 `v0.1.27`。

## 变更与影响

在现有 `Focus Execution Policy` 补充文件工具选用规则，复用 `axum code` 启动时对 `APPEND_SYSTEM.md` 的更新。首轮优先使用 `grep`、`read`、`replace`、`insert` 和 `write`；无锚点编辑工具时用 `edit`。Shell 和脚本保留给测试、构建及专用工具无法完成的操作。不增加工具，不改变权限或自定义提示的加载顺序。

## 验证与回退

- Termux 上通过真实 `axum code` 向本地模型夹具发请求。改前首轮有 Focus 区块但缺少文件工具规则；改后，普通模式的全新配置和 `--safe` 的旧配置均在首轮收到一份新规则。旧配置里的自定义内容保留，`--safe` 仍不加载 Hashline。
- `node --test test/default-system-prompt.test.js test/pi-system-prompt-refresh.test.js`：21 项通过。夹具验证提示实际送达，不验证模型服从率或节省的耗时。
- 回退时移除 `src/default-system-prompt.js` 新增的 `File tool selection` 小节及对应测试断言。下次启动 `axum code` 会刷新托管区块，无需重置用户自定义提示。
