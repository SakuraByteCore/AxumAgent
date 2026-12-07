# pi-bar t/s 嵌入输入框上边框左上角 技术变更说明

## 源码启动与全局安装的状态栏一致性

- **影响**：两个入口共用扩展解析逻辑。缓存中的编译清单必须匹配当前入口源码的 SHA-256 才加载 `index.js`；不匹配时回退到 `index.ts`。保留 Codex 宽屏指标分栏、紧凑双行及 Classic。
- **根因**：`1ee4d662a4354709f754f0629795a0714f1ffbb5` 引入编译入口选择，仅判断清单中有无条目，未校验其哈希。已核查的最早受影响标签为 `v0.1.16`。在隔离缓存中改动 `pi-bar/index.ts` 后，旧解析仍选 `index.js`；修复后选源码，重新编译后恢复选择新 JS。
- **验证**：在隔离的 Windows ConPTY 中对照 `npm run code` 与从仓库归档提取的候选包入口。168 列指标分栏一致，60 列双行字段及 Fast 位置一致，四个进程正常退出。构建与 110 项解析、编译、CLI、状态栏及档位测试通过。首次合跑状态栏与档位测试触发 30 秒超时；清理继承的运行参数并隔离运行后通过，未改断言或回滚实现。
- **边界与回退**：本机全局安装与仓库的 `pi-bar` 源码哈希一致，未在用户当前窗口复现同条件下的显示差异。缓存复现证明旧编译入口缺陷，不代表已经查实该窗口使用了旧缓存。回退可 `git revert` 本次提交，无需迁移会话或配置。

## Codex 宽屏分栏

- **影响**：终端达到 161 列且全部字段放得下时，在两行内显示左侧会话状态和右侧指标。较窄的窗口或过长的字段继续使用紧凑双行；Classic 模式不变。
- **数据口径**：`PROJECT` 保留 User-Agent 简名；`TURN` 是用户消息计数；`CONTEXT LEFT` 是剩余上下文，不是任务完成率。`TOTAL COST` 来自当前会话的用量记录；`BALANCE` 是提供商返回的余额或额度，两者分开显示。
- **原因**：`13cc55c` 引入 Codex 状态栏；基线 `eebf283` 仍在第一行拼接指标，无法按参考图对齐标题和值。没有找到此前带 `METRICS` 的历史实现，也没有可核实的构建编号或任务完成率来源。
- **验证**：Windows ConPTY、Node 22.20.0、Pi 1.7.0；从隔离 `axum code` 对照 168/60 列宽、模型与推理切换、`/balance`、流式请求、恢复会话及经典编辑器。回环响应显示 `$0.05` 成本与 `$71.71` 余额，恢复后成本读回。真实 `axum web` 保存后，空闲 TUI 无需输入或重启即可更新档位。100 项定向测试与构建通过。
- **边界与回退**：未在用户现有窗口、真实提供商或原字体下核对。回退本次分栏提交并重启实例，不迁移配置或会话。


## Codex 状态栏：固定主状态与 UA 各一行

- **影响**：第二行的 UA 从最左列开始，`Off`、`Fast`、`Ultrafast` 仍靠右。宽度不足时先隐藏档位，UA 自身超宽才以 `…` 截断。第一行保留 ` · ` 间距，超宽时截断，不换行。小头像及动画已移除。Classic 模式、启动画面和实际请求头不变。
- **原因**：原先第二行按可见列宽给 UA 添加居中填充。现在去掉左侧填充，仅在完整 UA 和档位之间补空格。
- **验证**：66 项定向测试通过。54 列离线 Pi CLI 的普通和全屏模式均确认两行相邻，UA 从第 1 列开始，`Ultrafast` 结束于第 54 列。窄屏测试确认空间不足时优先保留 UA。未重启当前会话，未核对实体终端显示。
- **回退**：仅恢复 `renderCodexBar` 的 UA 居中填充及对应测试，无需迁移配置。

## 历史变更：Classic 输入框边框

### 问题
t/s（tokens-per-second）药丸原先混在主状态栏左列车中（带药丸底色）。需求：移到
输入框左上角、不带背景、嵌入输入框本体显示。

### 原因
- 第一版方案（aboveEditor 独立行）被否：用户要的是"嵌入输入框"而非独立一行。
- pi-bar 已有同型机制：`DashedBorderEditor.render()` 将 UA 标签嵌入输入框下边框
  右端（`fitUserAgentBorder`，fitBorder 模式）。t/s 采用其左对齐镜像：嵌入上边框
  左端，标签走 `borderColor` 着色回调（含 ─→╌ 改写），与边框同色、无背景。
- 上边框行恒为 `lines[0]`（观测事实：pi-tui Editor 渲染顺序 顶规线在首行），
  以"stripSgr 后与规则行可见字形全等"为守卫，非规则行（自动补全展开等场景）不嵌。

### 修改点
- `plugin/pi-bar/index.ts`：
  - 新增模块级 `tpsBorderLabel`（emitTps 写入 `${Math.round(value)} t/s`）——
    模块级因 Editor 实例由宿主工厂在扩展闭包外构建；
  - 新增 `fitTpsBorder(label, width, border)`：`fitUserAgentBorder` 的左对齐镜像，
    `╌ 42 t/s ╌╌╌…` 形态，最小间隙 1 列，窄终端右缩标签，空值退化为全宽规则线；
  - `DashedBorderEditor.render()` 重构：守卫拆为 `width <= 2 || lines.length < 2`
    与 `if (!ua)` 两级（t/s 嵌入不依赖 UA 存在）；先嵌 t/s 于 `lines[0]`（当且仅当
    其为规则行），再反向扫描嵌 UA 于底规则行（`index <= 0` 守卫语义不变）；
  - 移除第一版的 `renderTpsLine` / `setWidget("pi-bar-tps")` / shutdown 清理；
  - `DEFAULTS.left` 无 tps、`loadSettings` 过滤用户 left 列表中的 tps、
    `SACRIFICE_IDS` 无 tps —— 三者保持（t/s 不再属于主栏列车）。
  - emitTps 仍发 `pi-bar:update`（驱动 dirty→refresh→宿主重渲染管道）。
- `test/pi-bar.test.js`：tps 用例改为嵌边断言（fitTpsBorder / tpsBorderLabel /
  lines[0] 嵌入 / pi-bar-tps 零残留）；UA 嵌边用例守卫断言同步两级拆分。
- 运行时生效：全局安装 `plugin/pi-bar/index.ts` 同步本补丁，`ensureBundledPi`
  指纹变化重建缓存并编译；编译产物已验证含 `fitTpsBorder`/`lines[0]` 嵌入且
  `pi-bar-tps`/`renderTpsLine` 零命中（验证事实）。重建方式：git push main →
  `axum update`，或下次 `axum code` 启动时指纹同步自动完成。

### 预期结果
- 输入框上边框左端内嵌 ` N t/s `（无底色，与虚线边框同色，随流式每 250ms 窗口刷新，
  空闲回落 0 t/s）；下边框右端 UA 标签行为不变。
- 验证：`node --test test/pi-bar.test.js` 26/26；`npm test` 498/498 全绿（事实观测）。
- 主状态栏左列为 git-branch → thinking → context-tokens（→ 弹性 context-usage），
  无 t/s 段；无独立 aboveEditor 行。
