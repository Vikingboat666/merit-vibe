import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { writeFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { intensity, prepare } from './core.mjs';
import { wave } from './audio.mjs';
import { translator } from './i18n.mjs';
const run = promisify(execFile);

// Explicit preview only until the user accepts the visual treatment.
export async function popupDemo(home, tokens, volume, inspect = false) {
  if (process.platform !== 'win32') throw new Error((await translator(home))('control.unsupportedOS'));
  if (!Number.isSafeInteger(tokens) || tokens < 0 || tokens > 1e12) throw new Error('Invalid token count');
  await prepare(home);
  const soundPath = join(home, `preview-${randomUUID()}.wav`);
  await writeFile(soundPath, wave(tokens, volume));
  try {
    const result = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-File', fileURLToPath(new URL('../scripts/popup.ps1', import.meta.url))], {
      windowsHide: true, timeout: inspect ? 25000 : 15000,
      env: { ...process.env, MERIT_VIBE_HOME: home, MERIT_VIBE_WAV: soundPath, MERIT_VIBE_POPUP_SCALE: String(intensity(tokens).scale), MERIT_VIBE_POPUP_TOKENS: String(tokens), MERIT_VIBE_POPUP_INSPECT: inspect ? '1' : '0' }
    });
    return result.stdout.trim();
  } finally { await unlink(soundPath).catch(() => {}); }
}
