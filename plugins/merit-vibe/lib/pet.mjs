import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { prepare, readJson, setSettings, atomicJson, settings } from './core.mjs';
import { ensureRuntime } from './runtime.mjs';
import { translator } from './i18n.mjs';
const run = promisify(execFile);
const fresh = status => status && Date.now() - Date.parse(status.heartbeat) >= 0 && Date.now() - Date.parse(status.heartbeat) < 4000;

export async function controlPet(home, action) {
  if (!['show', 'hide'].includes(action)) throw new Error('Invalid pet action');
  if (!fresh(await readJson(join(home, 'pet-status.json')))) throw new Error((await translator(home))('control.notRunning'));
  const id = randomUUID();
  await atomicJson(join(home, 'pet-control.json'), { id, action, at: new Date().toISOString() });
  for (let i = 0; i < 40; i++) {
    await delay(100);
    const status = await readJson(join(home, 'pet-status.json'));
    if (fresh(status) && status.controlId === id && (status.visible === (action === 'show') || (action === 'show' && status.fullScreenHidden && !status.hidden))) return status;
  }
  throw new Error((await translator(home))('control.actionTimeout'));
}

export async function startPet(home, { show = false } = {}) {
  if (process.platform !== 'win32') throw new Error((await translator(home))('control.unsupportedOS'));
  await prepare(home);
  if (!(await settings(home)).enabled) {
    if (show) throw new Error((await translator(home))('control.openAgain'));
    return;
  }
  const status = await readJson(join(home, 'pet-status.json'));
  if (fresh(status)) { if (show) await controlPet(home, 'show'); return; }
  const literal = value => "'" + value.replaceAll("'", "''") + "'";
  const runtime = await ensureRuntime(home);
  const script = join(runtime,'scripts/pet.ps1');
  const cli = join(runtime,'bin/merit-vibe.mjs');
  const electron = process.versions.electron ? "$env:ELECTRON_RUN_AS_NODE='1';" : '';
  const bootstrap = `${electron}$env:MERIT_VIBE_HOME=${literal(home)};$env:MERIT_VIBE_NODE=${literal(process.execPath)};$env:MERIT_VIBE_CLI=${literal(cli)};& ${literal(script)} *>> ${literal(join(home, 'pet-launch.log'))}`;
  await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-File', fileURLToPath(new URL('../scripts/launch-pet.ps1', import.meta.url)), '-EncodedBootstrap', Buffer.from(bootstrap, 'utf16le').toString('base64')], { windowsHide: true, timeout: 12000 });
  for (let i = 0; i < 70; i++) {
    await delay(100);
    const ready = await readJson(join(home, 'pet-status.json'));
    if (fresh(ready)) { if (show && !ready.visible) await controlPet(home, 'show'); return; }
  }
  throw new Error((await translator(home))('control.notReady'));
}
export async function stopPet(home) {
  await setSettings(home, { pet: false, enabled: false });
  await writeFile(join(home, 'pet-stop'), new Date().toISOString());
  for (let i = 0; i < 35; i++) {
    const status = await readJson(join(home, 'pet-status.json'));
    if (!fresh(status)) return;
    await delay(100);
  }
  throw new Error((await translator(home))('control.stopTimeout'));
}
