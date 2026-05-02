import React, { useState, useEffect } from 'react';
import { motion } from 'motion/react';
import { Download, FileText, Loader2, AlertCircle, CheckCircle2, Settings, X, ChevronRight, Sparkles, Sun, Moon, Monitor, Languages, HelpCircle, ArrowLeft, Info } from 'lucide-react';
import { createExportClient, defaultSavePathKey, normalizeDesktopSavePath } from './exportClient';

type Theme = 'light' | 'dark';
type Language = 'en' | 'zh';

const exportClient = createExportClient();

const translations = {
  en: {
    title: 'Feishu2MD Exporter',
    settings: 'Settings',
    accessCode: 'Access Code',
    accessCodePlaceholder: 'Enter your access code',
    accessCodeHelp: 'Required to authorize exports on this cloud deployment.',
    appId: 'Feishu App ID',
    appIdPlaceholder: 'cli_...',
    appSecret: 'Feishu App Secret',
    appSecretPlaceholder: 'Enter your app secret',
    appCredsServerHelp: 'Server already has credentials configured, but you can override them here.',
    appCredsLocalHelp: 'Required for local/desktop app. Stored securely on your device.',
    insertFirstHeading: 'Use filename as H1 title',
    insertFirstHeadingHelp: 'Inserts the document title as an H1 heading at the top. Uncheck to remove it and avoid duplicate titles.',
    renameToHeading: 'Rename files to match titles',
    renameToHeadingHelp: 'Renames the downloaded file from its URL token to the actual document title. Illegal characters are replaced with underscores. Inter-document links are automatically updated.',
    imageFolder: 'Local Image Folder',
    imageFolderPlaceholder: 'static',
    imageFolderHelp: 'Set the name of the local folder where images will be saved. This folder is created next to your Markdown file. Default: static.',
    defaultSavePath: 'Default Save Folder',
    defaultSavePathHelp: 'Desktop exports are saved into a timestamped folder inside this location.',
    chooseFolder: 'Choose Folder',
    saveSettings: 'Save Settings',
    heroTitle: 'Export Feishu Docs to Markdown',
    heroDesc: 'Convert your Feishu (Lark) docs into clean Markdown files with fully localized images.',
    docUrl: 'Document URL',
    docUrlSupport: 'Supports single docs, folders, and wiki spaces.',
    docUrlPlaceholder: 'https://domain.feishu.cn/docx/...',
    docUrlHelp: 'Ensure the document is set to "Anyone with the link can view". To export an entire wiki space, click "Share wiki space", turn on "Publish to the web", and copy that share link. (e.g. https://domain.feishu.cn/wiki/space/1234567890123456789)',
    exporting: 'Exporting...',
    exportBtn: 'Export to Markdown',
    successMsg: 'Export successful! Your download should begin shortly.',
    desktopSuccessMsg: 'Export successful! Files were saved to:',
    revealInFolder: 'Reveal in Folder',
    errorHelp: 'If you encounter errors, please check your settings and ensure the document permissions are set correctly.',
    openSourceNotice: 'Open Source Notice',
    madeBy: 'This web wrapper application was created by',
    madeBySuffix: '.',
    poweredBy: 'The core downloading functionality is powered by the excellent open-source CLI tool',
    themeToggle: 'Toggle Theme',
    helpManualTitle: 'Help Manual',
    helpBackToSettings: 'Back to Settings',
    helpIntro: 'Welcome! First time here? Follow these steps to configure the app:',
    helpStep1Title: '1. Get App Credentials',
    helpStep1Desc: (
      <>
        Log in to <a href="https://open.feishu.cn/app" target="_blank" rel="noreferrer" className="text-blue-600 dark:text-blue-400 hover:underline">Feishu Developer Console</a>, Create Custom App, and go to "Permissions & Scopes". Add the following <strong>Tenant token</strong> permissions:
        <div className="flex flex-col gap-1.5 my-3 font-mono text-xs bg-slate-50 dark:bg-slate-950/50 p-3 rounded-xl border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200">
          <span>docx:document:readonly</span>
          <span>docs:document.media:download</span>
          <span>drive:drive:readonly</span>
          <span>wiki:wiki:readonly</span>
        </div>
        After publishing the version, find your APP ID and APP SECRET in "Credentials & Basic Info" and paste them here.
      </>
    ),
    helpStep2Title: '2. Document Permissions',
    helpStep2Desc: 'Make sure the Feishu document, folder, or wiki you want to export has link sharing turned on ("Anyone with the link can view").',
    helpStep3Title: '3. Start Exporting',
    helpStep3Desc: 'Copy the URL of the document, folder, or wiki and paste it into the main page to export. Note: For wikis, you need to click "Share wiki space" and get the share link.',
    readHelpPrompt: 'First time using? Please read the Help Manual to get started!',
  },
  zh: {
    title: '飞书转 Markdown 导出器',
    settings: '设置',
    accessCode: '访问码 (Access Code)',
    accessCodePlaceholder: '请输入访问码',
    accessCodeHelp: '云端部署需要此访问码以授权导出。',
    appId: '飞书 App ID',
    appIdPlaceholder: 'cli_...',
    appSecret: '飞书 App Secret',
    appSecretPlaceholder: '请输入 App Secret',
    appCredsServerHelp: '服务器已配置凭证，但您可以在此覆盖它们。',
    appCredsLocalHelp: '本地/桌面端使用必填。安全地存储在您的设备中。',
    insertFirstHeading: '把飞书文件名作为一级标题插入',
    insertFirstHeadingHelp: '将飞书文档标题作为一级标题（H1）插入顶部。取消勾选可将其移除，避免标题重复。',
    renameToHeading: '将文件名重命名为文档标题',
    renameToHeadingHelp: '将下载的文件名从 URL Token 改为真实的文档标题。非法字符会自动替换为下划线。文档间的相互链接也会同步更新。',
    imageFolder: '图片文件夹名称',
    imageFolderPlaceholder: 'static',
    imageFolderHelp: '设置用于保存图片的本地文件夹名称。该文件夹将与 Markdown 文件放在同一目录下。默认值：static。',
    defaultSavePath: '默认保存文件夹',
    defaultSavePathHelp: '桌面端会在此位置下创建带时间戳的文件夹保存导出结果。',
    chooseFolder: '选择文件夹',
    saveSettings: '保存设置',
    heroTitle: '导出飞书文档为 Markdown',
    heroDesc: '轻松将您的飞书文档转换为干净的 Markdown 文件，并自动完成图片本地化处理。',
    docUrl: '文档链接',
    docUrlSupport: '支持单篇文档、文件夹和知识库。',
    docUrlPlaceholder: 'https://domain.feishu.cn/docx/...',
    docUrlHelp: '请确保文档权限已设置为“互联网获得链接的人可阅读”。导出整个知识库时，请点击“分享知识库” -> “将知识库发布到互联网” 并复制该分享链接，而非其中的单篇文章链接。（例：https://domain.feishu.cn/wiki/space/1234567890123456789）',
    exporting: '导出中...',
    exportBtn: '导出为 Markdown',
    successMsg: '导出成功！您的下载即将开始。',
    desktopSuccessMsg: '导出成功！文件已保存到：',
    revealInFolder: '在文件夹中显示',
    errorHelp: '如果遇到错误，请检查您的设置并确保文档权限设置正确。',
    openSourceNotice: '开源声明',
    madeBy: '此网页包装器应用由',
    madeBySuffix: ' 制作。',
    poweredBy: '核心下载功能由优秀的开源 CLI 工具提供支持',
    themeToggle: '切换主题',
    helpManualTitle: '帮助手册',
    helpBackToSettings: '返回设置',
    helpIntro: '欢迎！第一次使用？请按照以下步骤完成配置：',
    helpStep1Title: '1. 获取应用凭证',
    helpStep1Desc: (
      <>
        登录<a href="https://open.feishu.cn/app" target="_blank" rel="noreferrer" className="text-blue-600 dark:text-blue-400 hover:underline">飞书开发者后台</a>，创建企业自建应用，并进入“权限管理”页面。开通以下<strong>应用身份</strong>权限：
        <div className="flex flex-col gap-1.5 my-3 font-mono text-xs bg-slate-50 dark:bg-slate-950/50 p-3 rounded-xl border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200">
          <span>docx:document:readonly</span>
          <span>docs:document.media:download</span>
          <span>drive:drive:readonly</span>
          <span>wiki:wiki:readonly</span>
        </div>
        创建版本并发布后，在“凭证与基础信息”中找到您的 APP ID 和 APP SECRET 并填入设置中。
      </>
    ),
    helpStep2Title: '2. 文档权限',
    helpStep2Desc: '请确保你要导出的飞书文档、文件夹或知识库开启了“互联网上获得链接的人可阅读”权限。',
    helpStep3Title: '3. 开始导出',
    helpStep3Desc: '复制文档、文件夹或知识库的 URL。注意：知识库需要点击“分享知识库”并获取分享链接。',
    readHelpPrompt: '首次使用？强烈建议您先阅读帮助手册完成配置！',
  }
};

export default function App() {
  const [url, setUrl] = useState('');
  const [accessCode, setAccessCode] = useState(() => localStorage.getItem('feishu2md_access_code') || '');
  const [appId, setAppId] = useState(() => localStorage.getItem('feishu2md_app_id') || '');
  const [appSecret, setAppSecret] = useState(() => localStorage.getItem('feishu2md_app_secret') || '');
  const [insertFirstHeading, setInsertFirstHeading] = useState(() => {
    const saved = localStorage.getItem('feishu2md_insert_first_heading');
    return saved !== null ? saved === 'true' : true;
  });
  const [renameToHeading, setRenameToHeading] = useState(() => {
    const saved = localStorage.getItem('feishu2md_rename_to_heading');
    return saved !== null ? saved === 'true' : false;
  });
  const [imageFolder, setImageFolder] = useState(() => {
    return localStorage.getItem('feishu2md_image_folder') || 'static';
  });
  const [defaultSavePath, setDefaultSavePath] = useState(() => localStorage.getItem(defaultSavePathKey) || '');
  
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [outputPath, setOutputPath] = useState<string | null>(null);

  const [serverConfig, setServerConfig] = useState({ needAccessCode: false, hasAppCredentials: true, isDesktop: false, defaultSavePath: '' });
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [hasSeenHelp, setHasSeenHelp] = useState(() => {
    return localStorage.getItem('feishu2md_has_seen_help') === 'true';
  });

  // Theme and Language State
  const [theme, setTheme] = useState<Theme>(() => {
    const saved = localStorage.getItem('feishu2md_theme');
    if (saved === 'light' || saved === 'dark') return saved as Theme;
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });
  const [lang, setLang] = useState<Language>(() => (localStorage.getItem('feishu2md_lang') as Language) || 'zh');

  const t = translations[lang];

  useEffect(() => {
    exportClient.getConfig()
      .then(data => {
        setServerConfig(data);
        if (data.isDesktop) {
          const savePath = normalizeDesktopSavePath(localStorage.getItem(defaultSavePathKey), data.defaultSavePath || '');
          setDefaultSavePath(savePath);
          localStorage.setItem(defaultSavePathKey, savePath);
        }
        // Prompt if missing required config
        if (data.needAccessCode && !localStorage.getItem('feishu2md_access_code')) {
          setIsSettingsOpen(true);
        } else if (!data.hasAppCredentials && (!localStorage.getItem('feishu2md_app_id') || !localStorage.getItem('feishu2md_app_secret'))) {
          setIsSettingsOpen(true);
        }
      })
      .catch(err => console.error('Failed to fetch config:', err));
  }, []);

  // Handle Theme
  useEffect(() => {
    const root = window.document.documentElement;
    root.classList.remove('light', 'dark');
    root.classList.add(theme);
    localStorage.setItem('feishu2md_theme', theme);
  }, [theme]);

  // Handle Language
  useEffect(() => {
    localStorage.setItem('feishu2md_lang', lang);
  }, [lang]);

  const saveSettings = () => {
    localStorage.setItem('feishu2md_access_code', accessCode);
    localStorage.setItem('feishu2md_app_id', appId);
    localStorage.setItem('feishu2md_app_secret', appSecret);
    localStorage.setItem('feishu2md_insert_first_heading', String(insertFirstHeading));
    localStorage.setItem('feishu2md_rename_to_heading', String(renameToHeading));
    localStorage.setItem('feishu2md_image_folder', imageFolder || 'static');
    localStorage.setItem(defaultSavePathKey, defaultSavePath);
    if (serverConfig.isDesktop && exportClient.setDefaultSavePath && defaultSavePath) {
      void exportClient.setDefaultSavePath(defaultSavePath);
    }
    if (!imageFolder) setImageFolder('static');
    setIsSettingsOpen(false);
    setShowHelp(false);
  };

  const openHelp = () => {
    setShowHelp(true);
    setHasSeenHelp(true);
    localStorage.setItem('feishu2md_has_seen_help', 'true');
  };

  const chooseDefaultSavePath = async () => {
    if (!exportClient.chooseDefaultSavePath) return;
    const selected = await exportClient.chooseDefaultSavePath(defaultSavePath);
    if (selected) {
      setDefaultSavePath(selected);
    }
  };

  const [logs, setLogs] = useState<string[]>([]);
  const [taskId, setTaskId] = useState<string | null>(null);

  const handleExport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!url) return;

    setIsLoading(true);
    setError(null);
    setSuccess(false);
    setOutputPath(null);
    setLogs([]);
    setTaskId(null);

    try {
      const result = await exportClient.startExport(
        { url, accessCode, appId, appSecret, insertFirstHeading, renameToHeading, imageFolder: imageFolder || 'static', defaultSavePath },
        {
          onTaskId: setTaskId,
          onLog: (message) => setLogs((prev) => [...prev, message]),
        },
      );
      setSuccess(true);
      setIsLoading(false);
      setOutputPath(result.outputPath || null);
      setUrl('');
    } catch (err: any) {
      if (err.message?.includes('Access Code') || err.message?.includes('App ID') || err.message?.includes('App Secret')) {
        setIsSettingsOpen(true);
      }
      setError(err.message || 'An unexpected error occurred');
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 font-sans text-slate-900 dark:text-slate-100">
      {/* Header */}
      <header className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 sticky top-0 z-10">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 bg-blue-600 rounded-lg flex items-center justify-center">
              <FileText className="w-5 h-5 text-white" />
            </div>
            <span className="font-semibold text-lg tracking-tight">{t.title}</span>
          </div>
          <div className="flex items-center gap-2 sm:gap-4">
            {/* Language Toggle */}
            <button
              onClick={() => setLang(lang === 'en' ? 'zh' : 'en')}
              className="p-2 text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full transition-colors flex items-center gap-1.5"
              title="Toggle Language"
            >
              <Languages className="w-5 h-5" />
              <span className="text-sm font-medium hidden sm:inline-block">{lang === 'en' ? 'EN' : '中'}</span>
            </button>

            {/* Theme Toggle */}
            <button
              onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
              className="p-2 text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full transition-colors"
              title={t.themeToggle}
            >
              {theme === 'light' ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
            </button>

            {/* Settings Button */}
            <button
              onClick={() => setIsSettingsOpen(true)}
              className="p-2 text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full transition-colors"
              title={t.settings}
            >
              <Settings className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      {/* Settings Modal */}
      {isSettingsOpen && (
        <div 
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center z-50 p-4"
          onClick={() => setIsSettingsOpen(false)}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-white dark:bg-slate-900 rounded-2xl shadow-xl w-full max-w-md p-6 relative border border-slate-200 dark:border-slate-800"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => { setIsSettingsOpen(false); setShowHelp(false); }}
              className="absolute top-4 right-4 p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
            
            {showHelp ? (
              <>
                <h2 className="text-xl font-semibold mb-6 text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <HelpCircle className="w-5 h-5" />
                  {t.helpManualTitle}
                </h2>
                <div className="space-y-6 text-sm">
                  <p className="text-slate-600 dark:text-slate-300 bg-blue-50 dark:bg-blue-900/30 p-3 rounded-lg border border-blue-100 dark:border-blue-800">
                    {t.helpIntro}
                  </p>
                  <div className="space-y-2">
                    <h3 className="font-semibold text-slate-800 dark:text-slate-200">{t.helpStep1Title}</h3>
                    <div className="text-slate-600 dark:text-slate-400 leading-relaxed">{t.helpStep1Desc}</div>
                  </div>
                  <div className="space-y-2">
                    <h3 className="font-semibold text-slate-800 dark:text-slate-200">{t.helpStep2Title}</h3>
                    <p className="text-slate-600 dark:text-slate-400 leading-relaxed">{t.helpStep2Desc}</p>
                  </div>
                  <div className="space-y-2">
                    <h3 className="font-semibold text-slate-800 dark:text-slate-200">{t.helpStep3Title}</h3>
                    <p className="text-slate-600 dark:text-slate-400 leading-relaxed">{t.helpStep3Desc}</p>
                  </div>
                  <button
                    onClick={() => setShowHelp(false)}
                    className="w-full flex items-center justify-center gap-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-100 py-2.5 rounded-xl transition-colors font-medium mt-4"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    {t.helpBackToSettings}
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="flex items-center justify-between mb-6">
                  <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <Settings className="w-5 h-5" />
                    {t.settings}
                  </h2>
                  <button
                    onClick={openHelp}
                    className="mr-8 p-1.5 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded-full transition-colors flex items-center gap-1.5"
                    title={t.helpManualTitle}
                  >
                    <HelpCircle className="w-5 h-5" />
                    <span className="text-sm font-medium hidden sm:inline-block">{t.helpManualTitle}</span>
                  </button>
                </div>

                {!hasSeenHelp && (
                  <motion.div 
                    initial={{ opacity: 0, y: -10 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="mb-6 bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 p-3 rounded-xl flex items-start gap-2.5 border border-blue-100 dark:border-blue-800/50 cursor-pointer hover:bg-blue-100 dark:hover:bg-blue-900/50 transition-colors"
                    onClick={openHelp}
                  >
                    <Info className="w-5 h-5 shrink-0 mt-0.5" />
                    <div className="text-sm font-medium pr-2">{t.readHelpPrompt}</div>
                  </motion.div>
                )}
            
            <div className="space-y-5">
              {serverConfig.needAccessCode ? (
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">{t.accessCode}</label>
                  <input
                    type="password"
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    value={accessCode}
                    onChange={(e) => setAccessCode(e.target.value)}
                    className="w-full px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-shadow"
                    placeholder={t.accessCodePlaceholder}
                  />
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">{t.accessCodeHelp}</p>
                </div>
              ) : (
                <>
                  <div>
                    <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">{t.appId}</label>
                    <input
                      type="text"
                      autoComplete="off"
                      autoCorrect="off"
                      autoCapitalize="off"
                      spellCheck={false}
                      value={appId}
                      onChange={(e) => setAppId(e.target.value)}
                      className="w-full px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-shadow"
                      placeholder={t.appIdPlaceholder}
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">{t.appSecret}</label>
                    <input
                      type="password"
                      autoComplete="off"
                      autoCorrect="off"
                      autoCapitalize="off"
                      spellCheck={false}
                      value={appSecret}
                      onChange={(e) => setAppSecret(e.target.value)}
                      className="w-full px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-shadow"
                      placeholder={t.appSecretPlaceholder}
                    />
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {serverConfig.hasAppCredentials ? t.appCredsServerHelp : t.appCredsLocalHelp}
                  </p>
                </>
              )}
              
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                <label className="flex items-start gap-3 cursor-pointer group">
                  <div className="flex items-center h-6">
                    <input
                      type="checkbox"
                      checked={insertFirstHeading}
                      onChange={(e) => setInsertFirstHeading(e.target.checked)}
                      className="w-4 h-4 text-blue-600 rounded border-slate-300 dark:border-slate-700 dark:bg-slate-900 focus:ring-blue-500 transition-colors cursor-pointer"
                    />
                  </div>
                  <div className="flex flex-col">
                    <span className="text-sm font-medium text-slate-700 dark:text-slate-300 group-hover:text-slate-900 dark:group-hover:text-slate-100 transition-colors">
                      {t.insertFirstHeading}
                    </span>
                    <span className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                      {t.insertFirstHeadingHelp}
                    </span>
                  </div>
                </label>
              </div>

              <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                <label className="flex items-start gap-3 cursor-pointer group">
                  <div className="flex items-center h-6">
                    <input
                      type="checkbox"
                      checked={renameToHeading}
                      onChange={(e) => setRenameToHeading(e.target.checked)}
                      className="w-4 h-4 text-blue-600 rounded border-slate-300 dark:border-slate-700 dark:bg-slate-900 focus:ring-blue-500 transition-colors cursor-pointer"
                    />
                  </div>
                  <div className="flex flex-col">
                    <span className="text-sm font-medium text-slate-700 dark:text-slate-300 group-hover:text-slate-900 dark:group-hover:text-slate-100 transition-colors">
                      {t.renameToHeading}
                    </span>
                    <span className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                      {t.renameToHeadingHelp}
                    </span>
                  </div>
                </label>
              </div>

              <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">{t.imageFolder}</label>
                <input
                  type="text"
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  value={imageFolder}
                  onChange={(e) => {
                    const val = e.target.value.replace(/[<>:"/\\|?*\x00-\x1F]/g, '');
                    setImageFolder(val);
                  }}
                  className="w-full px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-shadow"
                  placeholder={t.imageFolderPlaceholder}
                />
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">
                  {t.imageFolderHelp}
                </p>
              </div>

              {serverConfig.isDesktop && (
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">{t.defaultSavePath}</label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      autoComplete="off"
                      autoCorrect="off"
                      autoCapitalize="off"
                      spellCheck={false}
                      value={defaultSavePath}
                      onChange={(e) => setDefaultSavePath(e.target.value)}
                      className="min-w-0 flex-1 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-shadow"
                    />
                    <button
                      type="button"
                      onClick={chooseDefaultSavePath}
                      className="px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                    >
                      {t.chooseFolder}
                    </button>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">
                    {t.defaultSavePathHelp}
                  </p>
                </div>
              )}

              <button
                onClick={saveSettings}
                className="w-full bg-blue-600 text-white py-2.5 rounded-xl hover:bg-blue-700 transition-colors font-medium mt-2"
              >
                {t.saveSettings}
              </button>
            </div>
            </>
            )}
          </motion.div>
        </div>
      )}

      {/* Main Content */}
      <main className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
          className="text-center mb-12"
        >
          <h1 className="text-4xl font-bold tracking-tight text-slate-900 dark:text-slate-100 mb-4">
            {t.heroTitle}
          </h1>
          <p className="text-lg text-slate-600 dark:text-slate-400 max-w-2xl mx-auto">
            {t.heroDesc}
          </p>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.1 }}
          className="bg-white dark:bg-slate-900 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-800 p-6 sm:p-8"
        >
          <form onSubmit={handleExport} className="space-y-6">
            <div>
              <label htmlFor="url" className="flex items-baseline gap-2 text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                {t.docUrl}
                <span className="text-xs font-normal text-slate-400 dark:text-slate-500">{t.docUrlSupport}</span>
              </label>
              <input
                type="url"
                id="url"
                required
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                placeholder={t.docUrlPlaceholder}
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                className="w-full px-4 py-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-shadow"
                disabled={isLoading}
              />
              <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
                {t.docUrlHelp}
              </p>
            </div>

            {error && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                className="bg-red-50 dark:bg-red-900/30 text-red-700 dark:text-red-400 p-4 rounded-xl flex items-start gap-3 border border-red-100 dark:border-red-900/50"
              >
                <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                <div className="text-sm">{error}</div>
              </motion.div>
            )}

            {success && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                className="bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400 p-4 rounded-xl flex items-start gap-3 border border-emerald-100 dark:border-emerald-900/50"
              >
                <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
                <div className="text-sm">
                  {outputPath ? (
                    <div className="space-y-2">
                      <div>{t.desktopSuccessMsg}</div>
                      <div className="font-mono break-all">{outputPath}</div>
                      {exportClient.revealPath && (
                        <button
                          type="button"
                          onClick={() => exportClient.revealPath?.(outputPath)}
                          className="text-emerald-800 dark:text-emerald-300 underline underline-offset-2"
                        >
                          {t.revealInFolder}
                        </button>
                      )}
                    </div>
                  ) : (
                    t.successMsg
                  )}
                </div>
              </motion.div>
            )}

            {logs.length > 0 && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                className="bg-slate-900 dark:bg-slate-950 text-slate-300 dark:text-slate-400 p-4 rounded-xl font-mono text-xs overflow-y-auto max-h-64 space-y-1 border border-slate-800"
              >
                {logs.map((log, index) => (
                  <div key={index} className="break-words">{log}</div>
                ))}
              </motion.div>
            )}

            <button
              type="submit"
              disabled={isLoading || !url}
              className="w-full flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-6 py-3.5 rounded-xl font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isLoading ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  {t.exporting}
                </>
              ) : (
                <>
                  <Download className="w-5 h-5" />
                  {t.exportBtn}
                </>
              )}
            </button>
          </form>
        </motion.div>

        {/* Instructions */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.5, delay: 0.2 }}
          className="mt-12 text-sm text-slate-500 dark:text-slate-400 text-center"
        >
          <p>
            {t.errorHelp}
          </p>
        </motion.div>

        {/* Open Source Notice */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.5, delay: 0.3 }}
          className="mt-16 border-t border-slate-200 dark:border-slate-800 pt-8 pb-24"
        >
          <details className="group w-full">
            <summary className="flex items-center justify-center gap-1 cursor-pointer text-sm text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 select-none list-none [&::-webkit-details-marker]:hidden">
              <ChevronRight className="w-4 h-4 transition-transform group-open:rotate-90" />
              {t.openSourceNotice}
            </summary>
            <div className="mt-4 text-sm text-slate-500 dark:text-slate-400 text-center leading-relaxed bg-slate-100/50 dark:bg-slate-800/50 p-4 rounded-xl border border-slate-200 dark:border-slate-800">
              {t.madeBy} <a href="https://github.com/bakabakamio/Feishu2MD-Exporter" target="_blank" rel="noreferrer" className="font-medium text-slate-900 dark:text-slate-100 hover:text-blue-600 dark:hover:text-blue-400 hover:underline transition-all">bakamio</a>{t.madeBySuffix}<br/>
              {t.poweredBy} <a href="https://github.com/Wsine/feishu2md" target="_blank" rel="noreferrer" className="font-medium text-slate-900 dark:text-slate-100 hover:text-blue-600 dark:hover:text-blue-400 hover:underline transition-all">Wsine/feishu2md</a>.
            </div>
          </details>
        </motion.div>
      </main>

      {/* Fixed Footer */}
      <footer className="fixed bottom-0 w-full py-4 bg-slate-50/80 dark:bg-slate-950/80 backdrop-blur-md border-t border-slate-200/60 dark:border-slate-800/60 z-10">
        <div className="flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
          Made with <Sparkles className="w-4 h-4 text-blue-500 fill-blue-500/20 mx-1.5" /> by 
          <a href="https://mojo-mojo.vercel.app/" target="_blank" rel="noreferrer" className="font-medium text-slate-900 dark:text-slate-100 hover:text-blue-600 dark:hover:text-blue-400 hover:underline transition-all mx-1.5">
            bakamio
          </a>
          <span className="ml-1">&copy; {new Date().getFullYear()}</span>
        </div>
      </footer>
    </div>
  );
}
