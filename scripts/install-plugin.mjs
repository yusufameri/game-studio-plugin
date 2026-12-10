import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const targetDir = path.join(os.homedir(), '.gemini', 'config', 'plugins', 'game-studio');

async function copyDir(src, dest) {
  await fs.mkdir(dest, { recursive: true });
  const entries = await fs.readdir(src, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      await copyDir(srcPath, destPath);
    } else {
      await fs.copyFile(srcPath, destPath);
    }
  }
}

await fs.mkdir(targetDir, { recursive: true });

// Remove legacy bin/ folder if present from earlier installs
await fs.rm(path.join(targetDir, 'bin'), { recursive: true, force: true });

for (const file of ['plugin.json', 'mcp_config.json', 'README.md', 'LICENSE']) {
  await fs.copyFile(path.join(root, file), path.join(targetDir, file));
}

for (const dir of ['assets', 'skills', 'rules', 'dist']) {
  await copyDir(path.join(root, dir), path.join(targetDir, dir));
}

await fs.mkdir(path.join(targetDir, 'scripts'), { recursive: true });
await fs.copyFile(
  path.join(root, 'scripts', 'game-studio-server'),
  path.join(targetDir, 'scripts', 'game-studio-server'),
);
await fs.chmod(path.join(targetDir, 'scripts', 'game-studio-server'), 0o755);

console.log(`Installed Game Studio plugin to ${targetDir}`);
