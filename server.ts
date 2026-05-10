import express from 'express';
import { createServer as createViteServer } from 'vite';
import { exec, spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import os from 'os';
import archiver from 'archiver';
import { v4 as uuidv4 } from 'uuid';
import dotenv from 'dotenv';
import { EventEmitter } from 'events';
import https from 'https';

dotenv.config();

const app = express();
const PORT = 3000;

app.use(express.json());

app.get('/api/config', (req, res) => {
  res.json({
    needAccessCode: !!process.env.ACCESS_CODE,
    hasAppCredentials: !!(process.env.FEISHU_APP_ID && process.env.FEISHU_APP_SECRET)
  });
});

// ============================================================
// Feishu API helpers (for fallback when feishu2md fails)
// ============================================================
const FEISHU_BASE = 'https://open.feishu.cn/open-apis';

async function feishuApiRequest(method: string, apiPath: string, token: string, body?: any, params?: Record<string, string>): Promise<any> {
  const url = new URL(`${FEISHU_BASE}${apiPath}`);
  if (params) {
    Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
  }
  const headers: Record<string, string> = { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' };
  console.log('[DEBUG] API request:', method, url.toString());
  const resp = await fetch(url.toString(), { method, headers, body: body ? JSON.stringify(body) : undefined });
  const data = await resp.json();
  console.log('[DEBUG] API response status:', resp.status, 'code:', (data as any)?.code);
  return data;
}

async function getAppAccessToken(appId: string, appSecret: string): Promise<string> {
  console.log('[DEBUG] getAppAccessToken called with appId:', appId ? `${appId.substring(0, 10)}...` : 'NULL');
  try {
    const resp = await fetch(`${FEISHU_BASE}/auth/v3/app_access_token/internal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ app_id: appId, app_secret: appSecret }),
    });
    const data = await resp.json() as any;
    console.log('[DEBUG] token response:', JSON.stringify(data).substring(0, 200));
    return data.app_access_token;
  } catch (e: any) {
    console.log('[DEBUG] getAppAccessToken error:', e.message);
    return '';
  }
}

interface WikiDoc {
  objToken: string;
  title: string;
  type: string;
  path: string;
}

async function listWikiDocs(token: string, spaceId: string, parentNode?: string, prefix = ''): Promise<WikiDoc[]> {
  const docs: WikiDoc[] = [];
  let pageToken = '';
  while (true) {
    const params: Record<string, string> = { page_size: '50' };
    if (parentNode) params.parent_node_token = parentNode;
    if (pageToken) params.page_token = pageToken;
    const data = await feishuApiRequest('GET', `/wiki/v2/spaces/${spaceId}/nodes`, token, undefined, params);
    console.log('[DEBUG] listWikiDocs response:', JSON.stringify(data).substring(0, 500));
    if (data.code !== 0) break;
    const nodes = data.data?.items || [];
    for (const n of nodes) {
      const objToken = n.obj_token || '';
      const title = n.title || 'untitled';
      const objType = n.obj_type || '';
      const nodeToken = n.node_token || '';
      const cur = prefix ? `${prefix}/${title}` : title;
      if ((objType === 'docx' || objType === 'doc') && objToken) {
        docs.push({ objToken, title, type: objType, path: cur });
      }
      const children = await listWikiDocs(token, spaceId, nodeToken, cur);
      docs.push(...children);
    }
    if (!data.data?.has_more) break;
    pageToken = data.data?.page_token || '';
  }
  return docs;
}

interface ApiDocResult {
  markdown: string;
  imageTokens: string[];
}

async function downloadDocViaApi(token: string, docId: string, title: string): Promise<ApiDocResult | null> {
  const allBlocks: any[] = [];
  let pageToken = '';
  while (true) {
    const params: Record<string, string> = { page_size: '500', document_revision_id: '-1' };
    if (pageToken) params.page_token = pageToken;
    const data = await feishuApiRequest('GET', `/docx/v1/documents/${docId}/blocks`, token, undefined, params);
    if (data.code !== 0) return null;
    allBlocks.push(...(data.data?.items || []));
    if (!data.data?.has_more) break;
    pageToken = data.data?.page_token || '';
  }
  if (!allBlocks.length) return null;

  const blockMap = new Map(allBlocks.map((b: any) => [b.block_id, b]));
  const ordered: any[] = [];
  const walk = (bid: string) => {
    const b = blockMap.get(bid);
    if (!b) return;
    ordered.push(b);
    for (const cid of b.children || []) walk(cid);
  };
  walk(allBlocks[0].block_id);

  const imageTokens: string[] = [];
  const lines = [`# ${title}`, ''];
  for (const b of ordered) {
    lines.push(...blockToMdLines(b));
    if (b.block_type === 19 && b.image?.token) {
      imageTokens.push(b.image.token);
    }
  }
  return { markdown: lines.join('\n'), imageTokens };
}

async function downloadImage(token: string, imageToken: string, savePath: string): Promise<boolean> {
  try {
    const resp = await fetch(`https://open.feishu.cn/open-apis/drive/v1/medias/${imageToken}/download`, {
      headers: { 'Authorization': `Bearer ${token}` },
    });
    if (!resp.ok) return false;
    const buffer = Buffer.from(await resp.arrayBuffer());
    fs.mkdirSync(path.dirname(savePath), { recursive: true });
    fs.writeFileSync(savePath, buffer);
    return true;
  } catch {
    return false;
  }
}

function runFeishu2md(feishu2mdPath: string, docUrl: string, outDir: string, tempDir: string, timeoutMs: number, emitter?: EventEmitter): Promise<boolean> {
  return new Promise((resolve) => {
    const args = ['dl', '-o', outDir, docUrl];
    const child = spawn(feishu2mdPath, args, {
      cwd: outDir,
      env: { ...process.env, HOME: tempDir, XDG_CONFIG_HOME: tempDir },
    });

    const killTimer = setTimeout(() => {
      child.kill('SIGKILL');
      emitter?.emit('log', '  ⏰ feishu2md timeout');
    }, timeoutMs);

    let stderr = '';
    child.stdout.on('data', () => {});
    child.stderr.on('data', (data) => { stderr += data.toString(); });

    child.on('close', (code) => {
      clearTimeout(killTimer);
      if (code !== 0 && stderr) {
        emitter?.emit('log', `  ⚠️ feishu2md error: ${stderr.trim().split('\n')[0]}`);
      }
      resolve(code === 0);
    });
  });
}

function extractText(elements: any[]): string {
  return elements.map(el => {
    const tr = el.text_run || {};
    let content = tr.content || '';
    const style = tr.text_element_style || {};
    if (style.bold) content = `**${content}**`;
    if (style.italic) content = `*${content}*`;
    if (style.inline_code) content = `\`${content}\``;
    const link = style.link;
    if (link?.url) content = `[${content}](${decodeURIComponent(link.url)})`;
    return content;
  }).join('');
}

function blockToMdLines(block: any): string[] {
  const bt = block.block_type;
  const headingMap: Record<number, string> = { 3: 'heading1', 4: 'heading2', 5: 'heading3', 6: 'heading4', 7: 'heading5', 8: 'heading6' };
  const prefixMap: Record<number, string> = { 3: '#', 4: '##', 5: '###', 6: '####', 7: '#####', 8: '######' };

  if (bt === 2) return [extractText(block.text?.elements || [])];
  if (headingMap[bt]) return [`${prefixMap[bt]} ${extractText(block[headingMap[bt]]?.elements || [])}`];
  if (bt === 12) return [`- ${extractText(block.bullet?.elements || [])}`];
  if (bt === 13) return [`1. ${extractText(block.ordered?.elements || [])}`];
  if (bt === 14) {
    const langMap: Record<number, string> = { 15: 'c', 16: 'cpp', 20: 'java', 21: 'javascript', 22: 'python', 25: 'rust', 29: 'shell', 30: 'sql', 32: 'typescript' };
    const lang = langMap[block.code?.style?.language] || '';
    return [`\`\`\`${lang}`, extractText(block.code?.elements || []), '```'];
  }
  if (bt === 15) return [`> ${extractText(block.quote?.elements || [])}`];
  if (bt === 17) {
    const done = block.todo?.style?.done ? 'x' : ' ';
    return [`- [${done}] ${extractText(block.todo?.elements || [])}`];
  }
  if (bt === 18) return ['---'];
  if (bt === 19) return [`![image](${block.image?.token || ''})`];
  return [];
}

function safePath(p: string): string {
  return p.replace(/[<>:"|?*]/g, '_').split('/').map(s => s || '_').join(path.sep);
}

interface ExportTask {
  id: string;
  emitter: EventEmitter;
  tempDir: string;
  outDir: string;
  zipPath: string;
}

const tasks = new Map<string, ExportTask>();

app.post('/api/export', async (req, res) => {
  const { url, accessCode, appId: reqAppId, appSecret: reqAppSecret, insertFirstHeading, renameToHeading, imageFolder = 'static' } = req.body;
  const outputDir = req.body.outputDir || process.env.OUTPUT_DIR;
  console.log('[DEBUG] outputDir:', outputDir);
  if (process.env.ACCESS_CODE && accessCode !== process.env.ACCESS_CODE) {
    return res.status(401).json({ error: 'Invalid Access Code. Please check your settings.' });
  }

  if (!url) {
    return res.status(400).json({ error: 'URL is required' });
  }

  const appId = process.env.FEISHU_APP_ID || reqAppId;
  const appSecret = process.env.FEISHU_APP_SECRET || reqAppSecret;
  console.log('[DEBUG] appId:', appId ? `${appId.substring(0, 10)}...` : 'NULL');
  console.log('[DEBUG] appSecret:', appSecret ? `${appSecret.substring(0, 5)}...` : 'NULL');

  if (!appId || !appSecret) {
    return res.status(500).json({ error: 'Feishu App ID and App Secret are not configured. Please set them in Settings.' });
  }

  const taskId = uuidv4();
  const tempDir = path.join(os.tmpdir(), `feishu2md-${taskId}`);
  const outDir = path.join(tempDir, 'out');
  const zipPath = path.join(os.tmpdir(), `feishu-export-${taskId}.zip`);
  const emitter = new EventEmitter();

  tasks.set(taskId, { id: taskId, emitter, tempDir, outDir, zipPath });

  // Cleanup task and zip file after 10 minutes
  setTimeout(() => {
    try {
      if (fs.existsSync(zipPath)) {
        fs.rmSync(zipPath, { force: true });
      }
    } catch (e) {
      console.error('Failed to cleanup zip file:', e);
    }
    tasks.delete(taskId);
  }, 10 * 60 * 1000);

  res.json({ taskId });

  // Run the export process in the background
  (async () => {
    try {
      fs.mkdirSync(tempDir, { recursive: true });
      fs.mkdirSync(outDir, { recursive: true });

      const binaryName = os.platform() === 'win32' ? 'feishu2md.exe' : 'feishu2md';
      const feishu2mdPath = path.resolve(process.cwd(), binaryName);
      
      try {
        if (os.platform() !== 'win32') {
          fs.chmodSync(feishu2mdPath, 0o755);
        }
      } catch (e) {
        console.warn('Failed to chmod feishu2md:', e);
      }

      const stripAnsi = (str: string) => str.replace(/\x1B\[\d+m/g, '');

      emitter.emit('log', '⚙️ Configuring feishu2md...');
      // Step 1: Configure feishu2md
      const configCmd = `"${feishu2mdPath}" config --appId ${appId} --appSecret ${appSecret}`;
      await new Promise((resolve, reject) => {
        exec(configCmd, { env: { ...process.env, HOME: tempDir, XDG_CONFIG_HOME: tempDir } }, (error, stdout, stderr) => {
          if (error) {
            emitter.emit('log', `❌ Config Error: ${stripAnsi(stderr)}`);
            reject(error);
          } else {
            resolve(stdout);
          }
        });
      });

      // Step 2: Get doc list, then download each doc with feishu2md (per-doc timeout), API fallback for failures
      const isWiki = url.includes('/wiki/space') || url.includes('/wiki/settings');
      const isFolder = url.includes('/folder/');
      const isSingleDoc = !isWiki && !isFolder;

      let feishu2mdCount = 0;
      let apiCount = 0;

      if (isSingleDoc) {
        // Single document — just use feishu2md directly
        emitter.emit('log', '🚀 Downloading single document...');
        const ok = await runFeishu2md(feishu2mdPath, url, outDir, tempDir, 30_000, emitter);
        if (ok) {
          feishu2mdCount = 1;
          emitter.emit('log', '✅ Downloaded via feishu2md');
        } else {
          emitter.emit('log', '⚠️ feishu2md failed, trying API fallback...');
          // Extract doc ID from URL for API fallback
          const docIdMatch = url.match(/\/(?:docx|doc)\/([a-zA-Z0-9]+)/);
          if (docIdMatch) {
            const fallbackAppId = process.env.FEISHU_APP_ID || appId;
            const fallbackAppSecret = process.env.FEISHU_APP_SECRET || appSecret;
            const apiToken = await getAppAccessToken(fallbackAppId, fallbackAppSecret);
            const result = await downloadDocViaApi(apiToken, docIdMatch[1], 'document');
            if (result) {
              const filePath = path.join(outDir, `${docIdMatch[1]}.md`);
              fs.writeFileSync(filePath, result.markdown, 'utf8');
              for (const imgToken of result.imageTokens) {
                await downloadImage(apiToken, imgToken, path.join(outDir, 'static', `${imgToken}.png`));
              }
              apiCount = 1;
              emitter.emit('log', '✅ Downloaded via API fallback');
            }
          }
        }
      } else {
        // Wiki space or folder — get doc list, try feishu2md per doc
        const spaceIdMatch = url.match(/\/wiki\/(?:space|settings)\/(\d+)/);
        if (!spaceIdMatch) {
          emitter.emit('error', '无法识别知识库 ID，请检查链接格式。');
          return;
        }
        const spaceId = spaceIdMatch[1];
        const fallbackAppId = process.env.FEISHU_APP_ID || appId;
        const fallbackAppSecret = process.env.FEISHU_APP_SECRET || appSecret;
        const apiToken = await getAppAccessToken(fallbackAppId, fallbackAppSecret);

        emitter.emit('log', `🔍 Scanning wiki space ${spaceId}...`);
        const allDocs = await listWikiDocs(apiToken, spaceId);
        emitter.emit('log', `📋 Found ${allDocs.length} docs, starting download...`);

        for (let i = 0; i < allDocs.length; i++) {
          const doc = allDocs[i];
          const docUrl = `https://my.feishu.cn/docx/${doc.objToken}`;
          emitter.emit('log', `[${i + 1}/${allDocs.length}] ${doc.path}`);

          // Create subdirectory for this doc's path
          const parts = doc.path.split('/');
          const safeParts = parts.map(p => p.replace(/[<>:"|?*]/g, '_') || '_');
          const docDir = path.join(outDir, ...safeParts.slice(0, -1));
          fs.mkdirSync(docDir, { recursive: true });

          // Try feishu2md first (15s timeout per doc)
          const ok = await runFeishu2md(feishu2mdPath, docUrl, docDir, tempDir, 15_000, emitter);
          if (ok) {
            feishu2mdCount++;
            continue;
          }

          // feishu2md failed — use API fallback
          emitter.emit('log', `  ↳ feishu2md failed, trying API...`);
          const result = await downloadDocViaApi(apiToken, doc.objToken, doc.title);
          if (result) {
            const filePath = path.join(outDir, ...safeParts) + '.md';
            fs.mkdirSync(path.dirname(filePath), { recursive: true });
            // Replace image tokens with local paths and download images
            let md = result.markdown;
            for (const imgToken of result.imageTokens) {
              const imgFilename = `${imgToken}.png`;
              const imgRelPath = `./static/${imgFilename}`;
              md = md.replace(new RegExp(`!\\[image\\]\\(${imgToken}\\)`, 'g'), `![image](${imgRelPath})`);
              await downloadImage(apiToken, imgToken, path.join(path.dirname(filePath), 'static', imgFilename));
            }
            fs.writeFileSync(filePath, md, 'utf8');
            apiCount++;
          }
        }

        emitter.emit('log', `📊 Done: ${feishu2mdCount} via feishu2md, ${apiCount} via API`);
      }

      emitter.emit('log', '📝 Processing markdown files...');

      // Step 2.5: Fix absolute image paths in Markdown files and handle First Heading
      try {
        const removeFirstHeading = insertFirstHeading === false;
        const shouldRename = renameToHeading === true;

        const fileMappings = new Map<string, string>(); // absolute old path -> absolute new path
        const oldFilenameToNewFilename = new Map<string, string>(); // old filename -> new filename

        // Pass 1: Collect mappings
        function collectMappings(dir: string) {
          const files = fs.readdirSync(dir);
          for (const file of files) {
            const fullPath = path.join(dir, file);
            const stat = fs.statSync(fullPath);
            
            if (stat.isDirectory()) {
              collectMappings(fullPath);
            } else if (file.endsWith('.md')) {
              const content = fs.readFileSync(fullPath, 'utf8');
              const headingMatch = content.match(/^#\s+(.+)$/m);
              let newFilename = file;
              
              if (headingMatch) {
                const headingText = headingMatch[1].trim();
                const sanitizedHeading = headingText.replace(/[<>:"/\\|?*\x00-\x1F]/g, '_');
                
                if (sanitizedHeading) {
                  newFilename = `${sanitizedHeading}.md`;
                  
                  let finalFilename = newFilename;
                  let counter = 1;
                  const mappedNewPaths = Array.from(fileMappings.values());
                  while (finalFilename !== file && (fs.existsSync(path.join(dir, finalFilename)) || mappedNewPaths.includes(path.join(dir, finalFilename)))) {
                    finalFilename = `${sanitizedHeading} (${counter}).md`;
                    counter++;
                  }
                  newFilename = finalFilename;
                }
              }
              
              fileMappings.set(fullPath, path.join(dir, newFilename));
              if (newFilename !== file) {
                oldFilenameToNewFilename.set(file, newFilename);
              }
            }
          }
        }

        // Detect the actual static folder name used by feishu2md
        const possibleStaticNames = ['static', 'resources', 'assets', 'images', '图片'];
        let detectedStaticName = 'static';
        for (const name of possibleStaticNames) {
          if (fs.existsSync(path.join(outDir, name))) {
            detectedStaticName = name;
            break;
          }
        }
        
        function findFileRecursively(dir: string, filename: string): string | null {
          if (!fs.existsSync(dir)) return null;
          const files = fs.readdirSync(dir);
          for (const file of files) {
            const fullPath = path.join(dir, file);
            if (fs.statSync(fullPath).isDirectory()) {
              const found = findFileRecursively(fullPath, filename);
              if (found) return found;
            } else if (file === filename) {
              return fullPath;
            }
          }
          return null;
        }
        
        emitter.emit('log', `📂 Detected source image folder: ${detectedStaticName}`);

        // Pass 2: Process files
        function processMarkdownFiles(dir: string) {
          const files = fs.readdirSync(dir);
          for (const file of files) {
            const fullPath = path.join(dir, file);
            const stat = fs.statSync(fullPath);
            
            if (stat.isDirectory()) {
              processMarkdownFiles(fullPath);
            } else if (file.endsWith('.md')) {
              let content = fs.readFileSync(fullPath, 'utf8');
              
              // Fix image paths: Ensure all images point to ./<imageFolder>/ and exist locally
              const targetStaticFolderName = imageFolder;
              const globalStaticDir = path.join(outDir, detectedStaticName);
              const localStaticDir = path.join(dir, targetStaticFolderName);

              const fixPath = (originalPath: string) => {
                // Decode URL encoding (e.g., %20 -> space)
                let decodedPath = originalPath;
                try {
                  decodedPath = decodeURIComponent(originalPath);
                } catch (e) {
                  // Ignore decode errors
                }

                // Handle markdown title: path "title"
                const firstSpace = decodedPath.indexOf(' ');
                let cleanPath = decodedPath;
                let titlePart = '';
                if (firstSpace !== -1 && (decodedPath.includes('"') || decodedPath.includes("'"))) {
                  cleanPath = decodedPath.substring(0, firstSpace);
                  titlePart = decodedPath.substring(firstSpace);
                }

                const filename = path.basename(cleanPath.replace(/\\/g, '/'));
                const ext = path.extname(filename).toLowerCase();
                const imageExts = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp'];

                // Check if it's a local image (not a URL)
                const isLocal = !cleanPath.startsWith('http') && !cleanPath.startsWith('https') && !cleanPath.startsWith('data:');
                const isImage = imageExts.includes(ext) || cleanPath.includes('static') || cleanPath.includes(detectedStaticName);

                if (isLocal && isImage) {
                  const newPath = `./${targetStaticFolderName}/${filename}${titlePart}`;
                  
                  // Ensure local static directory exists
                  if (!fs.existsSync(localStaticDir)) {
                    try {
                      fs.mkdirSync(localStaticDir, { recursive: true });
                    } catch (e) {
                      console.error(`Failed to create local static dir: ${localStaticDir}`, e);
                    }
                  }
                  
                  // Try to find the source file
                  let srcPath = cleanPath;
                  // 1. Try as is (absolute or relative to process.cwd)
                  if (!fs.existsSync(srcPath) || fs.statSync(srcPath).isDirectory()) {
                    // 2. Try relative to the current markdown file
                    srcPath = path.resolve(dir, cleanPath);
                  }
                  // 3. Try in the global static directory
                  if (!fs.existsSync(srcPath) || fs.statSync(srcPath).isDirectory()) {
                    srcPath = path.join(globalStaticDir, filename);
                  }
                  // 4. Fallback: Search recursively in outDir
                  if (!fs.existsSync(srcPath) || fs.statSync(srcPath).isDirectory()) {
                    const found = findFileRecursively(outDir, filename);
                    if (found) {
                      srcPath = found;
                    }
                  }
                  
                  // If we found the source, copy it to local static dir
                  if (fs.existsSync(srcPath) && !fs.statSync(srcPath).isDirectory()) {
                    const destPath = path.join(localStaticDir, filename);
                    if (path.resolve(srcPath) !== path.resolve(destPath)) {
                      try {
                        fs.copyFileSync(srcPath, destPath);
                      } catch (copyErr) {
                        console.error(`Failed to copy image ${filename}:`, copyErr);
                      }
                    }
                  }
                  return newPath;
                }
                return originalPath;
              };

              const escapeRegExp = (str: string) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

              // Replace in Markdown syntax: ![alt](path)
              // Using a more robust regex that handles nested parentheses and titles
              content = content.replace(/(!\[.*?\]\()([^)]+?)(\))/g, (match, prefix, imgPath, suffix) => {
                return prefix + fixPath(imgPath) + suffix;
              });

              // Replace in HTML syntax: <img src="path">
              content = content.replace(/(<img\s+[^>]*src=["'])([^"']+?)(["'])/g, (match, prefix, imgPath, suffix) => {
                return prefix + fixPath(imgPath) + suffix;
              });
              
              if (shouldRename) {
                // Fix inter-document links
                for (const [oldName, newName] of oldFilenameToNewFilename.entries()) {
                  content = content.replace(new RegExp(`\\]\\((\\.?/?)` + escapeRegExp(oldName) + `\\)`, 'g'), `]($1${newName})`);
                }
              }
              
              // Handle First Heading removal
              if (removeFirstHeading) {
                content = content.replace(/^#\s+.*(?:\r?\n)*/m, '');
              }
              
              const newFullPath = shouldRename ? (fileMappings.get(fullPath) || fullPath) : fullPath;
              fs.writeFileSync(fullPath, content, 'utf8');
              
              if (shouldRename && newFullPath !== fullPath) {
                fs.renameSync(fullPath, newFullPath);
                emitter.emit('log', `📝 Renamed: ${file} -> ${path.basename(newFullPath)}`);
              }
            }
          }
        }

        if (shouldRename) {
          collectMappings(outDir);
        }
        processMarkdownFiles(outDir);

        // Clean up the original global static folder if we used a custom name
        // (Since all required images have been copied to their respective local folders)
        if (imageFolder !== detectedStaticName) {
          function containsMarkdownFiles(dir: string): boolean {
            try {
              if (!fs.existsSync(dir)) return false;
              const files = fs.readdirSync(dir);
              for (const file of files) {
                const fullPath = path.join(dir, file);
                if (fs.statSync(fullPath).isDirectory()) {
                  if (containsMarkdownFiles(fullPath)) return true;
                } else if (file.toLowerCase().endsWith('.md')) {
                  return true;
                }
              }
            } catch (e) {}
            return false;
          }

          function cleanupOldStaticDirs(dir: string) {
            if (!fs.existsSync(dir)) return;
            const files = fs.readdirSync(dir);
            for (const file of files) {
              const fullPath = path.join(dir, file);
              if (fs.statSync(fullPath).isDirectory()) {
                if (file === detectedStaticName) {
                  if (!containsMarkdownFiles(fullPath)) {
                    try {
                      fs.rmSync(fullPath, { recursive: true, force: true });
                    } catch (e) {}
                  } else {
                    cleanupOldStaticDirs(fullPath);
                  }
                } else {
                  cleanupOldStaticDirs(fullPath);
                }
              }
            }
          }
          cleanupOldStaticDirs(outDir);
        }
      } catch (e) {
        emitter.emit('log', `⚠️ Warning: Failed to process markdown files: ${e}`);
        console.error('Failed to process markdown files:', e);
      }

      emitter.emit('log', '📦 Zipping files...');
      
      // Check if outDir is empty
      const checkEmptyDir = (dir: string): boolean => {
        const files = fs.readdirSync(dir);
        if (files.length === 0) return true;
        for (const file of files) {
          const fullPath = path.join(dir, file);
          if (fs.statSync(fullPath).isDirectory()) {
            if (!checkEmptyDir(fullPath)) return false;
          } else {
            return false;
          }
        }
        return true;
      };

      if (checkEmptyDir(outDir)) {
        throw new Error('No files were downloaded. Please check the URL and permissions.');
      }

      // If outputDir is specified, copy files directly instead of zipping
      if (outputDir) {
        const targetDir = outputDir;
        fs.mkdirSync(targetDir, { recursive: true });

        function copyRecursive(src: string, dest: string) {
          const entries = fs.readdirSync(src, { withFileTypes: true });
          for (const entry of entries) {
            const srcPath = path.join(src, entry.name);
            const destPath = path.join(dest, entry.name);
            if (entry.isDirectory()) {
              fs.mkdirSync(destPath, { recursive: true });
              copyRecursive(srcPath, destPath);
            } else {
              fs.copyFileSync(srcPath, destPath);
            }
          }
        }

        copyRecursive(outDir, targetDir);
        const fileCount = fs.readdirSync(outDir).length;
        emitter.emit('log', `✅ Export complete! ${fileCount} items saved to ${targetDir}`);
        emitter.emit('complete');
        return;
      }

      // Zip and stream for browser download
      const output = fs.createWriteStream(zipPath);
      const archive = archiver('zip', { zlib: { level: 9 } });

      await new Promise<void>((resolve, reject) => {
        output.on('close', () => resolve());
        archive.on('error', reject);
        archive.pipe(output);
        archive.directory(outDir, false);
        archive.finalize();
      });

      emitter.emit('log', '✅ Export complete! Preparing download...');

      // Stream the zip file in chunks to avoid string length limits and multi-instance issues
      const stream = fs.createReadStream(zipPath, { highWaterMark: 1024 * 1024 }); // 1MB chunks

      stream.on('data', (chunk: Buffer) => {
        emitter.emit('chunk', chunk.toString('base64'));
      });
      
      stream.on('end', () => {
        emitter.emit('complete');
      });
      
      stream.on('error', (err) => {
        emitter.emit('error', `Failed to stream file: ${err.message}`);
      });

    } catch (error: any) {
      console.error('Export failed:', error);
      emitter.emit('error', error.message || 'Failed to export document. Please check the URL and try again.');
    } finally {
      // Cleanup temp dir (keep zipPath for download)
      try {
        fs.rmSync(tempDir, { recursive: true, force: true });
      } catch (e) {
        console.error('Failed to cleanup temp dir:', e);
      }
    }
  })();
});

app.get('/api/export/stream/:taskId', (req, res) => {
  const task = tasks.get(req.params.taskId);
  if (!task) {
    return res.status(404).end();
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  const onLog = (msg: string) => res.write(`event: log\ndata: ${JSON.stringify(msg)}\n\n`);
  const onChunk = (data: string) => res.write(`event: chunk\ndata: ${JSON.stringify(data)}\n\n`);
  const onComplete = () => {
    res.write(`event: complete\ndata: {}\n\n`);
    res.end();
  };
  const onError = (err: string) => {
    res.write(`event: error\ndata: ${JSON.stringify(err)}\n\n`);
    res.end();
  };

  task.emitter.on('log', onLog);
  task.emitter.on('chunk', onChunk);
  task.emitter.on('complete', onComplete);
  task.emitter.on('error', onError);

  req.on('close', () => {
    task.emitter.off('log', onLog);
    task.emitter.off('chunk', onChunk);
    task.emitter.off('complete', onComplete);
    task.emitter.off('error', onError);
  });
});

app.get('/api/export/download/:taskId', (req, res) => {
  const task = tasks.get(req.params.taskId);
  if (!task) {
    return res.status(404).send('Task not found or already downloaded');
  }

  res.download(task.zipPath, 'feishu-export.zip', (err) => {
    if (err) {
      console.error('Download error:', err);
    }
    // Do not delete the file immediately here, as browsers might make multiple requests
    // (e.g. Range requests, download managers, Safari).
    // The file will be cleaned up by the timeout set during task creation.
  });
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
