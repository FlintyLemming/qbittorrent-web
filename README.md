# qbittorrent-web

一个轻量的 qBittorrent WebUI，界面风格沿用 [openlist-web](https://github.com/FlintyLemming/openlist-web)：白色画布、
浅灰蓝侧栏、紧凑的 28px 行高、顶部下划线标签页，完整支持暗色主题、中英双语和手机布局。

基于 SolidJS + TypeScript + Vite，直接调用 qBittorrent Web API v2，兼容 qBittorrent 4.6 – 5.3（Web API 2.9 – 2.16）。

![种子列表（浅色）](docs/screenshots/torrents.png)

![种子列表（深色）](docs/screenshots/torrents-dark.png)

<p align="center"><img src="docs/screenshots/mobile-dark.png" alt="手机布局" width="320"></p>

## 功能

- **种子**：状态／分类／标签／跟踪器筛选，可排序、可调列宽和自选列的种子列表，多选与右键菜单，底部详情面板
  （常规、跟踪器、用户、HTTP 源、内容文件树与优先级），拖放 .torrent 文件或粘贴磁力链接即可添加
- **操作**：开始／停止／强制开始／删除、设置保存位置、重命名、分类与标签、速度与分享率限制、队列、按顺序下载、
  重新校验与汇报、复制磁力链接、导出 .torrent、全局限速与备用速度
- **RSS**：订阅与文件夹、文章阅读、自动下载规则编辑与匹配预览
- **搜索**：多任务搜索标签页、结果筛选与下载、搜索插件管理
- **日志**：常规日志与封禁 IP 日志、统计信息
- **设置**：按 qBittorrent 选项分组的完整偏好设置

## 安装为 qBittorrent 的替代 WebUI

1. 下载 Release 中的 `qbittorrent-web-<版本>.zip`（或自行 `pnpm package` 打包）并解压，得到 `qbittorrent-web/public/…`。
2. qBittorrent「选项 → Web UI」中勾选「使用备用 Web UI」，文件位置选解压出的 `qbittorrent-web` 文件夹。
3. 刷新浏览器即可。

WebUI 全部放在 `public/` 下，未登录时由 qBittorrent 直接提供，并在页面内完成登录。

## 开发

```bash
pnpm install
```

连接真实的 qBittorrent（默认 `http://localhost:8080`，开发服务器会改写 Origin／Referer 以通过 CSRF 校验）：

```bash
QBT_BACKEND=http://192.168.1.10:8080 pnpm dev
```

不需要 qBittorrent，使用内置的模拟后端（账号 `admin`，密码 `adminadmin`）：

```bash
pnpm dev:mock
```

模拟后端默认表现为 qBittorrent 5.3（Web API 2.16.2）。模拟旧版本以检查兼容性，例如 4.6（Web API 2.9）；5.0 用 `2.11.2`，5.2 用 `2.15.1`：

```bash
QBT_MOCK_API=2.9.3 pnpm dev:mock
```

其他命令：

```bash
pnpm typecheck
```

```bash
pnpm test
```

```bash
pnpm build
```

```bash
pnpm package
```

用模拟数据重新生成 README 截图（需要先运行 `pnpm dev:mock`，使用本机的 Chrome）：

```bash
pnpm screenshots http://localhost:5173
```

架构、各模块的约定和界面规范见 [docs/DESIGN.md](docs/DESIGN.md)。

## 许可

MIT
