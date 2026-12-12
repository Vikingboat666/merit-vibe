import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { writeFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { intensity } from './core.mjs';
import { readFileSync } from 'node:fs';
const run = promisify(execFile);
const recording = readFileSync(new URL('../assets/audio/mokugyo.wav', import.meta.url));
// Bundled canonical mono PCM WAV, converted from the CC0 recording; see assets/audio/LICENSE.md.
if (recording.toString('ascii', 0, 4) !== 'RIFF' || recording.toString('ascii', 36, 40) !== 'data'
    || recording.readUInt16LE(20) !== 1 || recording.readUInt16LE(22) !== 1 || recording.readUInt16LE(34) !== 16) {
  throw new Error('Invalid bundled mokugyo recording');
}

// Retain the recorded strike and decay; vary loudness and pitch slightly with task size.
export function wave(tokens, volume = 0.55) {
  const { gain, energy } = intensity(tokens);
  const speed = 1 - energy * 0.12;
  const sourceCount = recording.readUInt32LE(40) / 2;
  const rate = recording.readUInt32LE(24), count = Math.floor(sourceCount / speed);
  const buffer = Buffer.alloc(44 + count * 2);
  buffer.write('RIFF'); buffer.writeUInt32LE(buffer.length - 8, 4); buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16); buffer.writeUInt16LE(1, 20); buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(rate, 24); buffer.writeUInt32LE(rate * 2, 28); buffer.writeUInt16LE(2, 32); buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36); buffer.writeUInt32LE(count * 2, 40);
  for (let i = 0; i < count; i++) {
    const position = i * speed, left = Math.floor(position), fraction = position - left;
    const a = recording.readInt16LE(44 + Math.min(left, sourceCount - 1) * 2);
    const b = recording.readInt16LE(44 + Math.min(left + 1, sourceCount - 1) * 2);
    const value = (a + (b - a) * fraction) * gain * Math.max(0, Math.min(1, volume));
    buffer.writeInt16LE(Math.round(Math.max(-32768, Math.min(32767, value))), 44 + i * 2);
  }
  return buffer;
}
export async function play(home, tokens, volume) {
  const path = join(home, `sound-${randomUUID()}.wav`);
  await writeFile(path, wave(tokens, volume), { mode: 0o600 });
  try {
    if (process.platform === 'win32') {
      await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-File', fileURLToPath(new URL('../scripts/play.ps1', import.meta.url))], {
        windowsHide: true, timeout: 6000, env: { ...process.env, MERIT_VIBE_HOME: home, MERIT_VIBE_WAV: path }
      });
    } else if (process.platform === 'darwin') await run('afplay', [path], { timeout: 6000 });
    else await run('aplay', ['-q', path], { timeout: 6000 });
  } finally { await unlink(path).catch(() => {}); }
}
