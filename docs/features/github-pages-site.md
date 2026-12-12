# Axum Agent 静态官网

## 范围与依据

- 新建 `site/`，参考 https://vandra.live/ 的暖纸色、深色墨迹、圆润排版、手绘设备插画和疏朗叙事，不复制其品牌、文案或产品承诺。
- 产品事实与安装命令以当前 `package.json`、`README.zh-CN.md` 和 `README.md` 为依据。网站用中文介绍 Axum Agent，保留英文命令。
- 静态 HTML/CSS/JavaScript，无新增依赖，不改现有 Agent、桌面端、配置、锁文件或工作流。首次实现仅本地交付，后续主分支推送按用户明确授权执行。
- 交付包含本地预览启动和 GitHub Pages 可部署文件，不把本地预览称为已经发布到 GitHub Pages。

## 改前验收约定

新页面无既有基线；现有项目工作区有三个无关、未跟踪的技术文档，保留不动。

| 入口与状态 | 操作及预期 | 验证 |
| --- | --- | --- |
| 首页首次进入 | 完整显示导航、标题、产品示意和真实安装入口；无脚本也可读 | 浏览器与无脚本检查 |
| 桌面及手机 | 320px、390px、1440px 下文字、按钮、插画不互相遮挡，不横向溢出 | 浏览器布局断言及截图 |
| 导航与 GitHub | 锚点到对应章节；仓库与文档指向 SakuraByteCore/AxumAgent | 点击及链接核查 |
| 安装平台选择 | 切换显示对应平台指引，A→B→A 正确恢复，其他演示不改变 | 浏览器点击断言 |
| 复制命令 | 复制准确命令；失败提供可选择的原文，不谎称成功 | 浏览器剪贴板与失败路径 |
| 主题切换 | 浅色→深色→浅色；刷新恢复选择 | 浏览器点击、重载及截图 |
| 产品演示 | 切换会话、任务、记忆；任务顺序与暂停只影响本地演示，不实际执行命令 | 浏览器点击、键盘及状态断言 |
| GitHub Pages 子路径 | 相对静态资源在根目录和 /AxumAgent/ 下均成功加载 | HTTP 与浏览器检查 |
| 本地预览 | 独占新进程，仅暴露 site/；入口实际返回最终页面 | HTTP 与进程记录 |

明确排除真实 Agent 调用、凭据存储、用户数据、付费功能、线上部署和共享服务重启。演示须明确标注，不制造真实任务已经执行的印象。

## 实现与实际验证

- `site/index.html`：中文官网，含导航、原创手绘搭档与设备图、产品演示、功能介绍、平台安装指引、仓库与文档链接。
- `site/styles.css`：暖纸色与墨色排版、橙色点缀，提供响应式和深色主题；不加载外部字体。手机插画不覆盖演示操作。
- `site/theme.js`、`site/app.js`：主题偏好、可键盘操作的标签、演示任务排序及暂停、Clipboard API 复制及失败选中原文。只保存本地主题偏好。
- `site/serve.mjs`：零依赖开发预览，只允许指定站点资源；支持根路径及 `/AxumAgent/` 模拟项目路径。拒绝访问源码、仓库文件及预览脚本。
- `site/.nojekyll` 与相对资源路径兼容纯静态 GitHub Pages。使用方式记录在 `site/README.md`，现有用户文档没有描述旧官网行为，因此无需修改。

验收入口为最终文件启动的 `http://127.0.0.1:4173/`：

| 断言 | 实际结果 | 判定 |
| --- | --- | --- |
| 首次进入 | 标题、默认会话、图片、样式及安装命令加载成功；关闭脚本仍可读 | 通过 |
| 响应式布局 | 320、390、640、900、1440px：scrollWidth = clientWidth，无越界元素或插画覆盖操作 | 通过 |
| 导航与链接 | 点击开始使用到 #start，安装区顶部落在 0–50px；本地锚点存在，仓库/文档地址来自项目声明 | 通过 |
| 平台选择 | Windows 显示 PowerShell，Android 显示 Termux 前置命令；桌面→Android→桌面恢复；不改变产品演示 | 通过 |
| 复制 | 实际剪贴板读回与文档安装命令相同；拒绝权限时选中完整命令、提示手动复制、恢复按钮 | 通过 |
| 主题 | 浅色→深色→浅色，重载保留深色选择 | 通过 |
| 演示 | 各宽度切换会话/任务/记忆，排序三次回原序、暂停/继续正确；不执行真实 Agent 任务 | 通过 |
| 键盘与触摸 | 两组标签支持方向键及 Home/End；390px 移动模式真实触摸事件完成切换与暂停，面板高度不跳变 | 通过 |
| Pages 子路径 | /AxumAgent/ 下样式、图片、脚本成功加载，复制按钮正常初始化 | 通过 |
| 预览隔离 | GET/HEAD 正常；POST 返回 405，仓库文件与源码路径返回 404 | 通过 |

- 最终浏览器验收共 21 个通过记录，零页面异常、零失败资源请求。记录：`.artifacts/site-preview/results.json`。
- 定向复验命令：`node .artifacts/site-preview/browser-check.mjs`。截图已生成：`site-1440-light.png`、`site-390-light.png`、`site-320-light.png`、`site-390-dark.png`、`site-390-touch-light.png`，均在 `.artifacts/site-preview/`。截图是浏览器实际绘制产物；本次几何与交互判定来自测量和实际输入，未把未进行的人工审美评阅称为已完成。
- 首次浏览器检查把 innerWidth 和带滚动条的内容宽度直接比较，产生 15px 的测试测量误报；根据实测修正为 scrollWidth 与 clientWidth 比较，原来的无溢出要求保持不变。页面无需为此修改；补验和最终复验均通过。
- `node --check` 检查三个 JavaScript 入口通过；HTML ID、相对资源、锚点、SVG 解析及新文件 `git diff --no-index --check` 通过。仅对本次差异检查无用代码、依赖与多余分支，未新增依赖。
- 无产品缺陷返工、无回滚；这是新功能，不适用缺陷引入版本追溯。未运行无关全库测试，未改变现有运行实例。
- 无第三方统计或网络资源依赖；未实际安装 Axum 或执行页面所示安装命令。未发布到 GitHub Pages，也未验证线上域名。

交互依据：WAI-ARIA APG Tabs Pattern（https://www.w3.org/WAI/ARIA/apg/patterns/tabs/）与 MDN Clipboard.writeText（https://developer.mozilla.org/en-US/docs/Web/API/Clipboard/writeText）。落实 `tablist/tab/tabpanel`、选择与焦点状态、即时切换、键盘方向键，以及仅在 Promise 成功后显示复制成功。

## 预览与部署

- 已启动本任务独占预览：`node site/serve.mjs`，PID `31421`，地址 http://127.0.0.1:4173/ 。已从此入口完成实际浏览器验收。
- 日志与 PID：`.artifacts/site-preview/server.log`、`.artifacts/site-preview/server.pid`。停止前先核对 PID 仍为本任务 `site/serve.mjs`，再使用 `kill 31421`。
- 重建预览：在仓库根目录运行 `node site/serve.mjs`；端口被占用时使用 `PORT=4174 node site/serve.mjs`，不要停止其他服务。
- GitHub Pages 发布方法见 `site/README.md`。上传内容为 `site/`，无需构建；通过 GitHub 静态 HTML 部署模板把 artifact path 设为 `./site`。未修改保护区工作流或更改 Pages 设置。

## 主分支交付

- 用户随后明确要求 `push主分支`，授权暂存、提交并普通推送本次交付到 `origin/main`。不包含强推、发布版本或新增部署工作流。
- 交付范围为 `site/` 中的九个新增文件及本主档的精确路径，不纳入其他三个未跟踪文档、截图、浏览器配置或日志。
- 提交身份来自 `git config`，与近期作者一致：`ymkiux <44744442+ymkiux@users.noreply.github.com>`。推送前 `HEAD` 与已获取的 `origin/main` 同步，基线 `a1bc7fe383c9130233100ca5b41aae26dcb2e13f`。
- 提交标题：`feat(site): add Vandra-inspired static landing page`。沿用最终 21 项浏览器通过记录，本轮重新执行三个 JavaScript 入口语法检查及暂存差异格式检查。
- 推送结果由最终报告中的远端 SHA 与 ahead/behind 核验确认；推送源代码不等同于 GitHub Pages 已启用或部署成功。

## 返修：补齐 GitHub Pages 线上部署

### 根因与改前范围

- 原目标包含 GitHub Pages，但初次交付只完成本地站点和主分支推送，遗漏了启用 Pages、部署工作流及公网入口验收。这是交付漏项，不是 HTML 页面缺陷。
- 已提交站点版本 `679fd1244690c60bfb10f3fbfeacc778c8421111` 未包含 Pages 工作流；部署修复前仓库 `has_pages=false`，Pages API 和公网地址均返回 404。替换 About 的 `homepage` 只更改链接，不会部署。
- 当前用户明确要求修复该部署。写入范围为 `.github/workflows/pages.yml`、`site/README.md` 和本主档；远端动作限定启用 `SakuraByteCore/AxumAgent` 的 Actions Pages、普通推送 `main` 及执行该部署。
- 保留现有 Release 与依赖更新工作流，不改 Agent 实现、锁文件、凭据、npm 发布或其他环境。既有三个未跟踪文档不暂存。
- 基线无 Pages 站点，Actions 已启用，仓库管理权限可用；不存在既有 github-pages 环境。副作用为公开发布已公开仓库中的 `site/` 静态内容；回退可撤销本次工作流提交并关闭 Pages，不覆盖既有站点。

### 部署验收断言

| 入口/状态 | 必需结果 | 证据方式 |
| --- | --- | --- |
| 工作流 | main 上 site 或本工作流变更自动触发，允许手动运行，只上传 ./site | YAML 解析、差异与 Actions 运行 |
| 权限与现场 | contents 只读，部署 job 才可写 pages/id-token；现有 CI 与用户文件不改变 | YAML 断言与精确提交清单 |
| Pages 设置 | build_type 为 workflow，HTTPS 地址为项目站点 | 远端 API 读回 |
| 部署完成 | 指定提交的部署 job 成功，不以排队/受理当完成 | Actions run/jobs 和 Pages deployment |
| 公网页面 | 首页、CSS、两份 JavaScript、SVG 均 200，内容与当前 site 文件一致 | 公网 HTTP、内容 SHA-256 比对 |
| 实际 UI | 从 HTTPS 项目入口加载页面并复验主题、平台、复制与演示；无失败资源 | 真实浏览器与既有定向断言 |
| 主分支同步 | 远端 SHA 与最终 HEAD 一致，ahead/behind 0/0 | git ls-remote、rev-list |

### 修复与结果

- 新增基于 GitHub 官方静态 HTML 模板的独立工作流；仅部署 site，无安装或构建步骤。并发部署不取消正在进行的发布，文档等无关提交不触发部署。
- 更新站点说明，明确 About 链接与 Pages 部署是不同动作，记录自动和手动部署入口。
- 部署提交 `a947361a77698eae2cb938d98ee5cf960902951b` 已普通推送到 main。Pages 已启用，API 读回 `build_type=workflow`、`https_enforced=true`，站点 https://sakurabytecore.github.io/AxumAgent/ 。
- Actions run `48961448997`（https://github.com/SakuraByteCore/AxumAgent/actions/runs/48961448997）首次运行成功，Checkout、Configure Pages、Upload site、Deploy to GitHub Pages 全部成功。部署记录 `8493557687` 的最终状态为 success，并返回上述 environment_url。
- 公网首页、CSS、app.js、theme.js、两个 SVG 全部 HTTP 200，六项 SHA-256 与本地 site 文件逐一相同；证据 `.artifacts/pages-production/http-results.json`。
- 从真实 HTTPS 项目入口完成 21 项浏览器复验，包含五种宽度、触摸、键盘、平台切换、主题重载、实际剪贴板及拒绝权限、任务排序与暂停、无脚本可读性；零页面异常与失败资源。证据 `.artifacts/pages-production/results.json` 及同目录截图。原断言未降低，只把本地模拟子路径前置改为真实项目入口。
- 本次首次部署与首次公网验收均通过，无产品返工或实际回滚；已补齐原交付的部署漏项。一次环境只读请求出现 EOF，改用环境清单完成核查，未重放写操作或影响发布。
- 现有 Release/依赖工作流、站点浏览器代码及用户三个未跟踪文档保持不变，不重启本地预览。后续仅提交本主档的实际验证记录，不触发重复部署；最终 Git 远端 SHA 与同步状态在最终报告核验。
- 公网验收无剩余必需缺口；本次未执行任何真实 Agent 安装、npm 版本发布、自定义域名设置或凭据落盘。需要回退时可撤销本次工作流提交并关闭该 Pages 站点，恢复到此前无站点的状态。


## 多语言：跟随设备语言

### 范围与改前约定

- 站点目前全中文，仓库已有中文、英文、日文文档；本次支持 `zh-CN`、`en`、`ja`。按浏览器 `navigator.languages` 优先级匹配，第一个受支持的语言生效；只有 `navigator.language` 时使用它。中文地区变体统一使用简体中文，没有支持的偏好时回退英文。
- 默认始终跟随设备/浏览器语言，不新增手动语言模式、语言持久化或 URL 分支。响应 `languagechange`；窗口重新聚焦、页面恢复和再次可见时补查，以适应浏览器通知差异。无法获得系统本身未暴露给浏览器的设置。
- 纳入所有静态文案、标题与摘要、图片替代文本、ARIA 名称、文档语言链接、平台指引、主题提示、复制结果和任务状态。命令、品牌、安装地址、功能与原交互流程保持不变。
- 现有 HTML 和动态字符串均为硬编码，不能满足自动多语言；新增本地翻译表及系统语言解析入口，原位替换文案，不增加依赖、不请求第三方翻译。
- 切换语言不得重建演示列表或重置主题、活动标签、平台、暂停状态、任务顺序、命令选区与复制结果。继续使用原 Pages 部署路径；仅修改 site 文件及本主档，不改工作流和其他产品。
- 改前基线：公网版本的 21 项浏览器检查通过。预览是本任务独占的 `node site/serve.mjs`，PID 31421，无未提交业务数据；新增资源需重启该实例才能进入白名单，按原入口恢复，不中断其他进程。

### 必需验收

| 入口与状态 | 预期与保留行为 | 验证 |
| --- | --- | --- |
| 首次进入 | 中文/英文/日文及地区变体正确匹配，未知语言回退英文；html.lang、标题、摘要及文档链接一致 | 浏览器语言前置与 DOM/链接断言 |
| 系统变化 | 中→英→日→中；languagechange、focus、pageshow、可见恢复均重新识别语言 | 浏览器事件与实际页面断言 |
| 状态保留 | 切换时保留主题、演示标签、任务顺序/暂停、平台和复制成功/失败状态 | 原入口按序操作与对照 |
| 文案覆盖 | 可见文案与可访问名称无残留中文，命令/安装地址不改变 | 翻译键覆盖与 DOM 检查 |
| 布局与交互 | 各语言在 320/390/1440px 不溢出、不遮挡；标签键盘、触摸、复制继续可用 | 定向布局测量、截图及交互 |
| 交付入口 | 本地与 Pages 子路径成功加载翻译资源；最终公网版本与交付代码一致 | HTTP、浏览器及发布记录 |

### 实现与结果

- 新增 `site/i18n.js`：中文/英文/日文翻译表、设备语言解析、系统变化监听，覆盖文案、元数据、可访问名称和各语言文档链接；不保存独立语言偏好。
- `site/app.js` 按当前语言呈现平台、主题、复制和任务消息；使用状态标记保留复制结果、任务排序和暂停，不重建页面对象。命令、路径和原功能不变。
- 预览白名单加入 i18n.js，仅正常重启已核实归属的站点实例 `31421→9757`；根目录和 /AxumAgent/ 翻译资源均 HTTP 200。其他服务未中断。
- 本地 27 项多语言检查及原有 21 项回归检查全部通过，含八组设备偏好、三语言三宽度/三面板、系统变化四入口及状态保留。证据 `.artifacts/site-i18n-local/results.json`、`.artifacts/site-i18n-regression/results.json`；多语言截图位于前一目录。
- 语法、翻译绑定、HTML ID/资源/锚点和差异格式检查通过；首次验证无产品失败或返工，无实际回滚。浏览器语言前置及事件驱动检查未改变用户设备的实际系统设置；以浏览器提供的语言为运行契约。
- 使用说明已更新到 site/README.md，根目录多语言 README 未描述此站点旧行为，不需改动。现有工作流和用户三个未跟踪文档保持不变。
- 功能提交 `186c49bb116a8f5e88774861ac24e590a0307873` 已普通推送 main，Pages run `48965070449`（https://github.com/SakuraByteCore/AxumAgent/actions/runs/48965070449）部署成功，实际网址 https://sakurabytecore.github.io/AxumAgent/ 。
- 公网入口重复完成 27 项多语言检查及 21 项保留行为回归，零页面异常与失败资源；七个静态文件 HTTP 200 且 SHA-256 与当前 site 逐一相同。证据 `.artifacts/site-i18n-production/`、`.artifacts/site-i18n-production-regression/`；全部必需断言通过，无未验收项。
- 本次上线无失败或实际回滚。需要撤销多语言时，可反向提交功能 commit 并通过现有 Pages 工作流重新发布，保留其他功能和已发布历史；后续仅提交本主档的验收记录，不触发重复部署。


## SEO：无损索引与分享优化

### 改前范围与约定

- 目前仅有标题/摘要与基础 OG 信息，缺少 canonical、hreflang、分享图片、结构化数据和 sitemap；英文/日文只在浏览器渲染后出现。原公网 27 项语言与 21 项交互检查均通过。
- 保留主页 URL、完整可见文案、DOM 交互、样式、设备语言跟随及所有独立状态。只优化元数据并新增静态语言索引入口 `/zh-CN/`、`/en/`、`/ja/`，不增加可见入口、手动语言模式或重定向。
- 明确语言 URL 必须保持该语言，保证抓取与分享内容稳定；主页继续跟随设备。此差异只适用于新语言入口，依据 Google localized versions 的独立 URL 与互相引用要求。
- 现有仅上传源文件的 Pages 链路无法生成无脚本翻译页面，因此新增零依赖站点构建，并在已授权的 `.github/workflows/pages.yml` 增加站点构建步骤，上传限定的静态输出。不修改其他工作流、Agent 或依赖/锁文件。
- 旧缓存的 i18n 脚本不识别固定语言入口，会按设备覆盖该页面语言；为 CSS/JavaScript 增加内容哈希 v 参数，保持文件名与业务接口不变，避免新 HTML 搭配旧脚本。
- 构建输出限定于新确认不存在的 `.artifacts/site-pages/`，可用 `node site/build.mjs` 重建，不纳入 Git。预览仍是本任务独占实例 PID 9757，可正常重启恢复，不覆盖业务数据。
- GitHub 项目 Pages 不控制域名根 `/robots.txt`，实测根返回 404，按 Google 规则默认允许抓取。项目内提供 robots 文件和 sitemap，但不把子目录 robots 称为已生效的域名根策略，不触碰其他仓库。
- 结构化信息仅描述已核实的 WebSite、WebPage 与 SoftwareSourceCode；不编造评分、价格、作者或排名收益。分享图片为原创静态 PNG，不引入第三方资源。

### 必需验收

| 入口/结果 | 必需预期 | 验证 |
| --- | --- | --- |
| canonical/分享 | 根与各语言 URL 自引用，OG/Twitter 图片真实可用，标题摘要与语言一致 | 源 HTML、HTTP、图片尺寸 |
| 无脚本语言页面 | 三语言静态文字、ARIA、标题与文档链接正确，命令与结构保留 | HTML 解析及无脚本浏览器 |
| 语言入口与主页 | 明确语言 URL 不被系统覆盖；主页中→英→日→中仍保留状态 | 浏览器原入口按序操作 |
| 结构化信息 | JSON 可解析，页面 URL/语言/描述与实际内容一致，无虚构评分价格 | JSON 字段核查 |
| 索引与构建 | sitemap 只列四个真实规范 URL，hreflang 双向完整；仅生成和发布站点资源 | XML、构建与工作流断言 |
| 版本缓存 | CSS/JS 的 v 参数对应内容 SHA-256 前缀，重建稳定，保持原资源路径与功能 | 哈希和浏览器加载 URL 核对 |
| 无损保留 | 原 48 项公网断言通过，三语言窄屏不遮挡，无新增可见控制或跳转 | 定向浏览器回归与结构对比 |
| 部署与恢复 | 精确提交、Pages 成功、公网与生成文件相同、预览恢复 | Git/API/HTTP/字节核验 |

### 实现与结果

- 完善 canonical、hreflang、OG/Twitter 和 WebSite/WebPage/SoftwareSourceCode JSON-LD，新增原创 1200×630 PNG 分享图。index.html 的 body 与原版本完全相同，app.js 和 styles.css 未修改，无新增可见控件。
- 零依赖构建使用原翻译表生成四个 HTML 与共享资源、sitemap、项目 robots，共 14 个可重建文件；CSS/JS 使用内容 SHA-256 前 12 位作为版本参数。重复构建确定性通过，根与三语言 body 均保持不变。工作流只增加站点构建并上传隔离输出，其他 CI 不改。
- 本地与公网均完成 18 项 SEO、27 项语言、21 项原交互验证，共 66 项全部通过；零页面异常/失败资源，13 个公开资源 HTTP 200 且 SHA-256 与构建产物一致。预览已恢复为独占 PID 31191。证据 `.artifacts/site-seo-production/`、`.artifacts/site-seo-i18n-production/`、`.artifacts/site-seo-regression-production/`。功能提交 `ba9182eda57bd0dfdc2b0e0dd14a9e2ae49d7c0d` 的 Pages run `48969139763`（https://github.com/SakuraByteCore/AxumAgent/actions/runs/48969139763）构建与部署首次成功。
- 首次产品验证无失败或实际回滚。最终汇总脚本曾误将字符串检查记录当成带 pass 字段的对象；按实际 errors/failures 格式修正读取后通过，未修改实现或原断言。回退时反向提交本次 SEO 功能并通过原 Pages 链路发布。实际收录、排名、富结果展示和 Search Console 提交未作为已验证结果；域名根 robots 404 的默认允许语义不扩展写入权限。
- 依据：https://developers.google.com/search/docs/specialty/international/localized-versions 、https://developers.google.com/search/docs/crawling-indexing/robots/robots_txt 。使用说明同步到 site/README.md，保留现有主分支交付与 Pages 发布边界。


## 回退

按所需功能提交执行反向变更，并通过原 Pages 工作流重新发布；SEO 回退对应 `ba9182eda57bd0dfdc2b0e0dd14a9e2ae49d7c0d` 及其归档。仅停止本任务独占预览进程，不影响 Agent；保留此前已发布的其他功能、用户改动和无关未跟踪文档，不删除整个 site 目录。
