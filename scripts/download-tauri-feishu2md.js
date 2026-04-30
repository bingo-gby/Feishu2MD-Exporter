import fs from 'fs';
import https from 'https';
import os from 'os';
import path from 'path';
import { execFileSync, execSync } from 'child_process';

const version = 'v2.4.5';
const resourcesDir = path.resolve('src-tauri', 'resources');

let platform = os.platform();
let arch = os.arch();

if (platform === 'win32') platform = 'windows';
if (arch === 'x64') arch = 'amd64';

const ext = platform === 'windows' ? 'zip' : 'tar.gz';
const binaryName = platform === 'windows' ? 'feishu2md.exe' : 'feishu2md';
const binaryPath = path.join(resourcesDir, binaryName);
const archiveName = `feishu2md-${version}-${platform}-${arch}.${ext}`;
const archivePath = path.join(resourcesDir, archiveName);
const downloadUrl = `https://github.com/Wsine/feishu2md/releases/download/${version}/${archiveName}`;

fs.mkdirSync(resourcesDir, { recursive: true });

if (fs.existsSync(binaryPath)) {
  try {
    execFileSync(binaryPath, ['--version'], { stdio: 'ignore' });
    console.log(`Tauri feishu2md resource already exists: ${binaryPath}`);
    process.exit(0);
  } catch {
    console.log('Existing Tauri feishu2md resource is invalid. Re-downloading...');
    fs.rmSync(binaryPath, { force: true });
  }
}

console.log(`Downloading Tauri feishu2md resource: ${downloadUrl}`);

function download(url, destination) {
  return new Promise((resolve, reject) => {
    https.get(url, (response) => {
      if (response.statusCode && response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
        download(response.headers.location, destination).then(resolve, reject);
        return;
      }

      if (response.statusCode !== 200) {
        reject(new Error(`Download failed with status ${response.statusCode}`));
        return;
      }

      const file = fs.createWriteStream(destination);
      response.pipe(file);
      file.on('finish', () => {
        file.close(resolve);
      });
      file.on('error', reject);
    }).on('error', reject);
  });
}

await download(downloadUrl, archivePath);

if (ext === 'tar.gz') {
  execSync(`tar -xzf "${archivePath}" "${binaryName}"`, { cwd: resourcesDir, stdio: 'inherit' });
} else {
  execSync(`unzip -o -j "${archivePath}" "${binaryName}"`, { cwd: resourcesDir, stdio: 'inherit' });
}

fs.rmSync(archivePath, { force: true });

if (platform !== 'windows') {
  fs.chmodSync(binaryPath, 0o755);
}

console.log(`Tauri feishu2md resource ready: ${binaryPath}`);
