import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { buildRelease } from './build-release.mjs';

const run = promisify(execFile);
const workspace = fileURLToPath(new URL('..', import.meta.url));
const output = resolve(process.argv[2] || join(workspace, 'dist/release-assets'));
await mkdir(output, { recursive: true });
const work = join(workspace, '.runtime');
await mkdir(work, { recursive: true });
const stage = await mkdtemp(join(work, 'release-pack-'));
const release = await buildRelease(join(stage, 'bundle'));

const zip = `merit-vibe-marketplace-${release.version}.zip`;
await run('powershell.exe', [
  '-NoProfile', '-NonInteractive', '-File', join(workspace, 'scripts/pack-marketplace.ps1'),
  '-Marketplace', release.output, '-Output', join(stage, zip),
], { windowsHide: true });

const npm = process.env.npm_execpath || join(dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js');
const { stdout } = await run(process.execPath, [npm, 'pack', '--json', '--ignore-scripts', '--pack-destination', stage], {
  cwd: release.dsh,
  windowsHide: true,
});
const [{ filename: tgz }] = JSON.parse(stdout);
const files = [];
for (const name of [zip, tgz]) {
  const path = join(stage, name);
  const contents = await readFile(path);
  const sha256 = createHash('sha256').update(contents).digest('hex');
  files.push({ name, bytes: contents.length, sha256 });
  await copyFile(path, join(output, name));
}
await writeFile(join(output, 'SHA256SUMS.txt'), files.map(file => `${file.sha256}  ${file.name}\n`).join(''));
console.log(JSON.stringify({ version: release.version, output, files }, null, 2));
