import { access } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const binary = fileURLToPath(new URL(`../dist/axum-desktop${process.platform === 'win32' ? '.exe' : ''}`, import.meta.url));
try {
  await access(binary);
  const app = spawn(binary, process.argv.slice(2), { cwd: process.env.INIT_CWD || process.cwd(), stdio: 'inherit' });
  app.on('error', error => { console.error(error.message); process.exitCode = 1; });
  app.on('exit', code => { process.exitCode = code ?? 1; });
} catch {
  console.error('未找到 MyGo 构建产物。运行 npm run desktop:build，或用 npm run desktop:browser 预览。');
  process.exitCode = 1;
}
