# Feishu2MD Exporter

[中文文档](README.md)

A GUI for exporting Feishu (Lark) documents to clean Markdown, available as a web app or Tauri desktop app. It wraps the [feishu2md](https://github.com/Wsine/feishu2md) CLI and adds features like automatic link format detection, relative image paths, title cleanup, and internal link repair.

## Features

- **GUI**: Built with React and Tailwind CSS, with built-in dark mode.
- **Live Logs**: Watch the export progress and logs stream in real-time.
- **Extra Features**:
  - 🖼️ **Local Images**: Downloads images to a directory next to your Markdown files (like `static/`) and rewrites the image paths automatically.
  - 📝 **Title Cleanup (Optional)**: Strips out the duplicate H1 headings that Feishu often includes by default.
  - 🔗 **Filename & Link Repair (Optional)**: Renames URL-token filenames to their actual document titles, and fixes internal links so documents still point to each other.
- **Export Scope**: Download single documents, folders, or entire Wikis. The app automatically detects the link type.
- **Configuration**: Pass credentials via environment variables (for server deployments) or enter them in the app settings (for desktop).

## Usage

You need Feishu API credentials to let the app read your documents.

### 1. Set Up Feishu Credentials

1. Go to the [Feishu Developer Console](https://open.feishu.cn/app).
2. Click **Create Custom App**.
3. Go to **Permissions & Scopes** and add these Tenant token permissions:
   - `docs:document.media:download`
   - `docx:document:readonly`
   - `drive:drive:readonly`
   - `wiki:wiki:readonly`
4. Create a new version and click **Submit for Release** to activate the permissions.
5. Grab your `APP ID` and `APP SECRET` from the Credentials & Basic Info page.
6. Paste them into the app's settings.

### 2. Exporting
1. Make sure the document, folder, or wiki has link sharing turned on ("Anyone with the link can view").
2. Copy the URL. (For Wikis, click "Share wiki space" and copy the share link).
3. Paste the URL into the app and click export. By default, files are saved to your Downloads folder, but you can choose a different location.

## Development

You only need Node.js to run the web version. Rust and Tauri are only required if you want to build the desktop app.

### Web Deployment
```bash
npm install
npm run dev

# Production build and start
npm run build
npm start
```

### Tauri Desktop Build
```bash
npm run tauri:dev

# General build (Windows / Linux / macOS)
npm run tauri:build

# macOS build and auto-install to Applications
npm run tauri:build:mac
```

## Environment Configuration (.env)

For server deployments, configure the following variables in a `.env` file:

```env
FEISHU_APP_ID=your_app_id
FEISHU_APP_SECRET=your_app_secret

# Security passcode for public-facing deployments
ACCESS_CODE=your_secret_passcode
```

## Acknowledgements
The core downloading mechanisms are powered by [Wsine/feishu2md](https://github.com/Wsine/feishu2md).
