# Feishu2MD Exporter

[English Documentation](README_en.md)

这是一个图形化的飞书文档导出工具，支持通过 Web 或 Tauri 桌面端将飞书文档转换为纯净的 Markdown 文件。基于 [feishu2md](https://github.com/Wsine/feishu2md) 核心，补充了自动链接解析、图片相对路径、清理冗余标题、文件名与双链修复功能。

## 功能特性

- **图形化界面**：基于 React 和 Tailwind 构建，支持深浅色主题切换。
- **导出日志流**：支持查看实时导出进度和日志输出。
- **自动化后处理**：
  - 🖼️ **图片本地化**：自动提取文档图片至与 Markdown 文件同级的指定本地目录（如 `static`），并修正 Markdown 中的相对路径。
  - 📝 **清理冗余标题（可选）**：移除飞书文档导出时默认生成的重复 H1 标题。
  - 🔗 **文件名与双链修复（可选）**：将无规则的 Token 文件名替换为真实的文档标题，并自动同步替换所有相互引用的内部链接。
- **多资产支持**：支持导出单篇文档 (Docs)、文件夹 (Folders) 和知识库 (Wikis)，应用会自动判断链接格式并下载。
- **配置方式**：服务端支持通过环境变量注入凭证，桌面端可通过设置页面配置。

## 使用指南

首次使用前，需要配置飞书 API 凭证以获取文档读取权限。

### 1. 配置飞书应用凭证

1. 登录 [飞书开发者后台](https://open.feishu.cn/app)。
2. 点击 **创建企业自建应用**。
3. 进入 **权限管理**，开通以下应用身份权限：
   - `docs:document.media:download` (下载云文档中的图片和附件)
   - `docx:document:readonly` (查看新版文档)
   - `drive:drive:readonly` (查看、评论和下载云空间中所有文件)
   - `wiki:wiki:readonly` (查看知识库)
4. 创建版本并点击 **申请发布** 使权限生效。
5. 在 **凭证与基础信息** 页面获取 `APP ID` 和 `APP SECRET`。
6. 进入本应用的设置页面填入凭证。

### 2. 导出流程
1. 确认待导出的飞书文档、文件夹或知识库权限，已设置为“互联网上获得链接的人可阅读”。
2. 复制目标页面的 URL（注意：知识库需点击“分享知识库”并复制分享链接）。
3. 将链接粘贴至应用输入框并点击导出。默认保存至用户的下载目录，也可以指定其他目录。

## 开发与构建

服务器部署仅需 Node.js。Tauri 依赖仅用于构建桌面客户端。

### Web 部署
```bash
npm install
npm run dev

# 生产环境构建与启动
npm run build
npm start
```

### Tauri 桌面端构建
```bash
npm run tauri:dev

# 常规构建 (Windows / Linux / macOS)
npm run tauri:build

# macOS 构建并安装到应用目录
npm run tauri:build:mac
```

## 环境变量 (.env)

服务端部署支持以下环境变量配置：

```env
FEISHU_APP_ID=your_app_id
FEISHU_APP_SECRET=your_app_secret

# 访问安全码，用于公网部署时的权限校验
ACCESS_CODE=your_secret_passcode
```

## 致谢
核心的下载机制基于 [Wsine/feishu2md](https://github.com/Wsine/feishu2md) 实现。
