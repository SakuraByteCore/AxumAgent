# Axum Agent 官网

零依赖的静态站点，参考 Vandra 的暖纸色、手绘插画与轻松叙事，为 Axum Agent 使用独立品牌和中文内容。

## 本地预览

在仓库根目录运行：

```sh
node site/serve.mjs
```

访问 http://127.0.0.1:4173/ 。同一服务的 http://127.0.0.1:4173/AxumAgent/ 用于检查 GitHub Pages 项目子路径。

如果需要在同一局域网的其他设备访问，显式绑定所有网卡：

```sh
HOST=0.0.0.0 PORT=4173 node site/serve.mjs
```

然后访问 `http://<运行设备的局域网地址>:4173/`。不要把此开发预览服务暴露到公网。服务只允许访问指定静态页面资源，不开放仓库目录。

## GitHub Pages

发布内容为 `site/`，不需要安装依赖或运行构建。所有页面资源使用相对路径，兼容 `https://<owner>.github.io/AxumAgent/` 和自定义域名根路径。

仓库通过 `.github/workflows/pages.yml` 发布到 https://sakurabytecore.github.io/AxumAgent/ 。在 **Settings → Pages** 中使用 **GitHub Actions** 作为构建来源。

> 将网站链接填到仓库 About 不会启用 Pages；必须先启用 Pages 并成功执行部署工作流。

推送 `main` 上的 `site/` 或该工作流变更时自动部署，也可以在 **Actions → Deploy site to GitHub Pages → Run workflow** 手动触发。工作流只上传 `site/`，不安装依赖、不构建 Agent、不发布 npm 包，也不修改既有 Release 工作流。

在 Actions 中确认运行成功后，再打开网站检查实际页面与资源。文档等无关变更不会触发重复部署。

`serve.mjs` 和本说明不属于浏览器运行依赖；发布时保留它们也不影响页面，但可以仅上传 `index.html`、`styles.css`、`app.js`、`theme.js`、`i18n.js`、`assets/` 和 `.nojekyll`。

## 页面交互

- 站点支持简体中文、English、日本語，按设备/浏览器的语言偏好优先级自动选择；中文地区变体显示简体中文，没有匹配时显示英文。
- 系统语言变化时响应 `languagechange`；重新聚焦、页面恢复或再次可见时补查。仅能跟随浏览器实际暴露的语言设置，不保存独立语言偏好，也无需手动刷新。
- 语言切换同步标题、摘要、文案、文档链接和无障碍名称，不重置主题、标签、平台、任务顺序、暂停或复制状态。
- 主题跟随系统；手动切换时，仅在当前浏览器保存主题偏好。
- 产品演示支持会话、任务规划与记忆标签；任务可以调整顺序、暂停或继续，不会调用真实代理。
- 安装平台可以用鼠标、触摸、方向键和 Home / End 切换。
- 复制命令使用 Clipboard API；不允许复制时，选中命令并提示手动复制。
- 不加载第三方字体、分析脚本或外部资源；不收集或保存凭据。
