import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const serverNodeModules = path.join(rootDir, 'server', 'node_modules');
const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';

if (!fs.existsSync(serverNodeModules)) {
  console.error(
    '[dev] Backend dependencies are missing. Run "npm run install:server" once, then re-run "npm run dev".'
  );
  process.exit(1);
}

const children = [];

function startProcess(label, args) {
  const child = spawn(npmCmd, args, {
    cwd: rootDir,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  child.on('exit', (code) => {
    if (code && code !== 0) {
      console.error(`[${label}] exited with code ${code}`);
    }
  });
  children.push(child);
  return child;
}

console.log('[dev] Starting Friend Grove React PWA (:5173) + Node.js API (:8080)...');
startProcess('api', ['run', 'dev:server']);
startProcess('web', ['run', 'dev:web']);

function shutdown() {
  for (const child of children) {
    if (!child.killed) {
      child.kill('SIGINT');
    }
  }
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
