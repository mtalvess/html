// Gera o executável único: compila o app, embute em launcher/web e faz build cruzado do Go.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: 'inherit', cwd: root, ...opts });

if (!existsSync(join(root, 'public/models/manifest.json'))) run('node', ['scripts/fetch-models.mjs']);
run('npm', ['run', 'build']);
const web = join(root, 'launcher/web');
rmSync(web, { recursive: true, force: true });
cpSync(join(root, 'dist'), web, { recursive: true });
const out = join(root, 'release');
mkdirSync(out, { recursive: true });
const targets = [
  { goos: 'windows', goarch: 'amd64', name: 'FaceTransformStudio.exe', ldflags: '-s -w -H windowsgui' },
  { goos: 'linux', goarch: 'amd64', name: 'face-transform-studio-linux', ldflags: '-s -w' },
];
for (const t of targets) {
  run('go', ['build', '-trimpath', '-ldflags', t.ldflags, '-o', join(out, t.name), '.'], {
    cwd: join(root, 'launcher'),
    env: { ...process.env, GOOS: t.goos, GOARCH: t.goarch, CGO_ENABLED: '0' },
  });
  console.log(`${t.name}: ${(statSync(join(out, t.name)).size / 1048576).toFixed(1)} MB`);
}
