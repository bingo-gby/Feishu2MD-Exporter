import https from 'https';
import fs from 'fs';
import { execSync } from 'child_process';
import path from 'path';
import os from 'os';

const version = 'v2.4.5';
let platform = os.platform();
let arch = os.arch();

// Map Node.js platform/arch to feishu2md release names
if (platform === 'win32') platform = 'windows';
if (platform === 'darwin') platform = 'darwin';
if (platform === 'linux') platform = 'linux';

if (arch === 'x64') arch = 'amd64';
if (arch === 'arm64') arch = 'arm64';

const ext = platform === 'windows' ? 'zip' : 'tar.gz';
const filename = `feishu2md-${version}-${platform}-${arch}.${ext}`;
const url = `https://github.com/Wsine/feishu2md/releases/download/${version}/${filename}`;
const targetFile = `feishu2md.${ext}`;

// Check if the binary already exists and works
const binaryName = platform === 'windows' ? 'feishu2md.exe' : 'feishu2md';
const binaryPath = path.join(process.cwd(), binaryName);

let needsDownload = true;
if (fs.existsSync(binaryPath)) {
  try {
    // Try running it to see if it's the correct architecture
    execSync(`"${binaryPath}" --version`, { stdio: 'ignore' });
    console.log(`feishu2md binary already exists and works. Skipping download.`);
    needsDownload = false;
  } catch (e) {
    console.log(`Existing feishu2md binary is invalid or wrong architecture. Re-downloading...`);
  }
}

if (!needsDownload) {
  process.exit(0);
}

console.log(`Downloading feishu2md for ${platform}-${arch}...`);
const file = fs.createWriteStream(targetFile);
https.get(url, (response) => {
  if (response.statusCode === 302) {
    https.get(response.headers.location, (res) => {
      res.pipe(file);
      file.on('finish', () => {
        file.close();
        try {
          if (ext === 'tar.gz') {
            execSync(`tar -xzf ${targetFile} ${binaryName}`);
          } else {
            execSync(`unzip -o -j ${targetFile} ${binaryName}`);
          }
          fs.unlinkSync(targetFile);
          console.log('feishu2md downloaded and extracted.');
        } catch (e) {
          console.error('Error extracting feishu2md:', e.message);
        }
      });
    });
  } else {
    console.error('Failed to download feishu2md, status code:', response.statusCode);
  }
}).on('error', (err) => {
  console.error('Error downloading feishu2md:', err.message);
});
