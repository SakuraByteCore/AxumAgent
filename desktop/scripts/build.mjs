import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const desktop = fileURLToPath(new URL('../', import.meta.url));
const localGo = fileURLToPath(new URL('../.tools/go/bin/go.exe', import.meta.url));
const go = process.env.AXUM_DESKTOP_GO || (process.platform === 'win32' && existsSync(localGo) ? localGo : 'go');
const target = process.env.GOOS || ({ win32: 'windows', darwin: 'darwin', linux: 'linux' })[process.platform];
if (!['windows', 'darwin', 'linux'].includes(target)) {
  console.error('MyGo 桌面构建目标为 Windows、macOS 或 Linux；此平台可用 npm run desktop:browser。');
  process.exit(1);
}
mkdirSync(new URL('../dist/', import.meta.url), { recursive: true });
const output = `dist/axum-desktop${target === 'windows' ? '.exe' : ''}`;
const result = spawnSync(go, ['build', '-mod=readonly', '-trimpath', '-o', output, '.'], { cwd: desktop, stdio: 'inherit', timeout: 280000 });
if (result.error) console.error(result.error.message);
if (result.status === 0) console.log(`MyGo: desktop/${output}`);
process.exitCode = result.status ?? 1;
