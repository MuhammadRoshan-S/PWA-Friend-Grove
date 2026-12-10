import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(rootDir, 'dist');
const serverDistDir = path.join(rootDir, 'server', 'dist');
const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';

if (!fs.existsSync(distDir) || !fs.existsSync(serverDistDir)) {
  console.error(
    '[demo] Production build not found. Run "npm run build:all" once, then run "npm run demo".'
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

console.log('[demo] Starting Friend Grove Production PWA (:5173) + Node.js Server (:8080)...');
console.log('[demo] Tunnel command: cloudflared tunnel --protocol http2 --url http://127.0.0.1:5173');
startProcess('api', ['run', 'start:server']);
startProcess('web', ['run', 'preview']);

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
