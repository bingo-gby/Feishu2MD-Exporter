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

  if (process.env.ACCESS_CODE && accessCode !== process.env.ACCESS_CODE) {
    return res.status(401).json({ error: 'Invalid Access Code. Please check your settings.' });
  }

  if (!url) {
    return res.status(400).json({ error: 'URL is required' });
  }

  const appId = reqAppId || process.env.FEISHU_APP_ID;
  const appSecret = reqAppSecret || process.env.FEISHU_APP_SECRET;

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

      emitter.emit('log', '🚀 Starting download from Feishu...');
      // Step 2: Download document using spawn for real-time logs
      const args = ['dl', '-o', outDir];
      const isFolder = url.includes('/folder/');
      const isWikiSettings = url.includes('/wiki/settings') || url.includes('/wiki/space');
      const isWikiPage = !isWikiSettings && url.includes('/wiki/');

      if (isWikiPage) {
        emitter.emit('error', '知识库导出需要使用知识库分享链接，而非其中的单篇文章链接。\n请在飞书打开知识库 → 点击左下角 "分享知识库" → 开启"将知识库发布到互联网" → 复制链接（格式为 /wiki/space/XXXXXXXX）。');
        return;
      }

      if (isFolder) {
        args.push('--batch');
      } else if (isWikiSettings) {
        args.push('--wiki');
      }
      
      let finalUrl = url;
      if (finalUrl.includes('/wiki/space/')) {
        finalUrl = finalUrl.replace('/wiki/space/', '/wiki/settings/');
      }
      args.push(finalUrl);

      await new Promise((resolve, reject) => {
        const child = spawn(feishu2mdPath, args, { 
          cwd: outDir,  // feishu2md --wiki ignores -o and uses CWD instead
          env: { ...process.env, HOME: tempDir, XDG_CONFIG_HOME: tempDir } 
        });

        child.stdout.on('data', (data) => {
          const lines = data.toString().split('\n').filter(Boolean);
          lines.forEach((line: string) => emitter.emit('log', stripAnsi(line)));
        });

        child.stderr.on('data', (data) => {
          const lines = data.toString().split('\n').filter(Boolean);
          lines.forEach((line: string) => emitter.emit('log', stripAnsi(line)));
        });

        child.on('close', (code) => {
          if (code === 0) {
            resolve(null);
          } else {
            reject(new Error(`feishu2md exited with code ${code}`));
          }
        });
      });

      emitter.emit('log', '✨ Download complete. Processing markdown files...');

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

      // Step 3: Zip the output directory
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
