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

在仓库 **Settings → Pages** 选择 **GitHub Actions**，使用 GitHub 的静态 HTML 部署模板，将 `actions/upload-pages-artifact` 的 `path` 改为 `./site`，保留模板所需的 Pages 权限与部署任务。先确认工作流和发布授权，再提交并运行工作流。

也可以将 `site/` 中的静态文件发布到独立 Pages 分支的根目录，然后使用 **Deploy from a branch**。这两种方法都不在本次本地预览中自动执行。

`serve.mjs` 和本说明不属于浏览器运行依赖；发布时保留它们也不影响页面，但可以仅上传 `index.html`、`styles.css`、`app.js`、`theme.js`、`assets/` 和 `.nojekyll`。

## 页面交互

- 主题跟随系统；手动切换时，仅在当前浏览器保存主题偏好。
- 产品演示支持会话、任务规划与记忆标签；任务可以调整顺序、暂停或继续，不会调用真实代理。
- 安装平台可以用鼠标、触摸、方向键和 Home / End 切换。
- 复制命令使用 Clipboard API；不允许复制时，选中命令并提示手动复制。
- 不加载第三方字体、分析脚本或外部资源；不收集或保存凭据。
