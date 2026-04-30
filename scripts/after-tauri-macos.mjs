/**
 * After `tauri build` on macOS:
 * 1) Copy the built .app from bundle/macos to /Applications (ditto, preserves app bundle)
 * 2) Open the app (prefers the copy in /Applications if present)
 *
 * Set TAURI_INSTALL_APP=0 to skip copy.
 * Set TAURI_OPEN_APP=0 to skip opening.
 * Set TAURI_OPEN_ONLY=1 to only open the build .app (no /Applications copy).
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');

if (process.platform !== 'darwin') {
  console.log('after-tauri-macos: skipped (not macOS).');
  process.exit(0);
}

const macosDir = path.join(
  root,
  'src-tauri',
  'target',
  'release',
  'bundle',
  'macos',
);

if (!fs.existsSync(macosDir)) {
  console.error('after-tauri-macos: bundle directory not found:', macosDir);
  console.error('Run `npm run tauri:build` first.');
  process.exit(1);
}

const apps = fs
  .readdirSync(macosDir)
  .filter((f) => f.endsWith('.app') && !f.startsWith('.'));
if (apps.length === 0) {
  console.error('after-tauri-macos: no .app under', macosDir);
  process.exit(1);
}
if (apps.length > 1) {
  console.warn(
    'after-tauri-macos: multiple .app found, using the first:',
    apps[0],
  );
}

const appName = apps[0];
const appSrc = path.join(macosDir, appName);
const appDest = path.join('/Applications', appName);

const openOnly = process.env.TAURI_OPEN_ONLY === '1';
const doInstall = !openOnly && process.env.TAURI_INSTALL_APP !== '0';
const doOpen = process.env.TAURI_OPEN_APP !== '0';

if (doInstall) {
  try {
    execFileSync('ditto', [appSrc, appDest], { stdio: 'inherit' });
    console.log('after-tauri-macos: installed to', appDest);
  } catch (err) {
    console.warn(
      'after-tauri-macos: ditto to /Applications failed. You may need to allow Terminal/Cursor, or set TAURI_INSTALL_APP=0 and open the build .app only.',
    );
    console.warn(String(err));
  }
}

if (doOpen) {
  const toOpen = doInstall && fs.existsSync(appDest) ? appDest : appSrc;
  execFileSync('open', [toOpen], { stdio: 'inherit' });
  console.log('after-tauri-macos: opened', toOpen);
}
