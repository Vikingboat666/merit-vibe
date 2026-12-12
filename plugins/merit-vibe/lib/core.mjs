import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile, rename, readdir, open, unlink, stat } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { languageChoices, translator } from './i18n.mjs';

export const defaults = { sound: true, volume: 0.55, enabled: true, language: 'auto' };
export const dataHome = () => resolve(process.env.MERIT_VIBE_HOME || join(homedir(), '.merit-vibe'));
export const eventKey = (session, turn) => createHash('sha256').update(JSON.stringify(['codex', session, turn])).digest('hex');
export async function readJson(file, fallback = null) {
  try { return JSON.parse(await readFile(file, 'utf8')); }
  catch (e) { if (e.code === 'ENOENT' || e instanceof SyntaxError) return fallback; throw e; }
}
export async function atomicJson(file, value) {
  const tmp = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(tmp, JSON.stringify(value, null, 2), { mode: 0o600 });
    // Windows readers can briefly deny replacement while a snapshot is open.
    for (let attempt = 0; ; attempt++) {
      try { await rename(tmp, file); return; }
      catch (error) {
        if (!['EPERM', 'EACCES', 'EBUSY'].includes(error.code) || attempt >= 5) throw error;
        await delay(25 * 2 ** attempt);
      }
    }
  } finally { await unlink(tmp).catch(() => {}); }
}
export async function prepare(home) {
  await Promise.all(['records', 'active', 'pending'].map(d => mkdir(join(home, d), { recursive: true, mode: 0o700 })));
}
export async function settings(home) { return { ...defaults, ...await readJson(join(home, 'settings.json'), {}) }; }
export function recordEnabled(record, config) {
  const at = Date.parse(record.completedAt);
  if (!Number.isFinite(at)) return false;
  if (config.pausedSince && at >= Date.parse(config.pausedSince)) return false;
  return !(config.pausedIntervals || []).some(interval => at >= Date.parse(interval.from) && at < Date.parse(interval.to));
}
// Serialize lifecycle changes with completion commits across the four host processes.
export async function withStateLock(home, action) {
  await prepare(home);
  const path = join(home, 'state.lock'), deadline = Date.now() + 8000;
  let lock;
  while (!lock) {
    try { lock = await open(path, 'wx'); await lock.writeFile(JSON.stringify({ pid: process.pid })); }
    catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const owner = await readJson(path);
      let abandoned = false;
      if (Number.isInteger(owner?.pid)) {
        try { process.kill(owner.pid, 0); } catch (e) { abandoned = e.code === 'ESRCH'; }
      } else { abandoned = await stat(path).then(s => Date.now() - s.mtimeMs > 30000, () => false); }
      if (abandoned) { await unlink(path).catch(() => {}); continue; }
      if (Date.now() > deadline) throw new Error((await translator(home))('control.settingsBusy'));
      await delay(20);
    }
  }
  try { return await action(); } finally { await lock.close(); await unlink(path).catch(() => {}); }
}
export async function setSettings(home, patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('Settings must be an object');
  if (Object.keys(patch).some(k => !['sound', 'volume', 'pet', 'enabled', 'language'].includes(k))) throw new Error('Unknown setting');
  if ('language' in patch && !languageChoices.includes(patch.language)) throw new Error('Unsupported language preference');
  if ('enabled' in patch && typeof patch.enabled !== 'boolean') throw new Error('enabled must be boolean');
  if ('pet' in patch && typeof patch.pet !== 'boolean') throw new Error('pet must be boolean');
  if ('sound' in patch && typeof patch.sound !== 'boolean') throw new Error('sound must be boolean');
  if ('volume' in patch && (!Number.isFinite(patch.volume) || patch.volume < 0 || patch.volume > 1)) throw new Error('volume must be between 0 and 1');
  return withStateLock(home, async () => {
    const previous = await settings(home);
    const next = { ...previous, ...patch };
    const now = new Date().toISOString();
    if (patch.enabled === false && previous.enabled !== false) next.pausedSince = now;
    if (patch.enabled === true && previous.enabled === false) {
      next.enabledSince = now;
      if (previous.pausedSince) next.pausedIntervals = [...(previous.pausedIntervals || []), {from:previous.pausedSince,to:now}];
      delete next.pausedSince;
    }
    await atomicJson(join(home, 'settings.json'), next);
    return next;
  });
}
export function intensity(tokens) {
  const known = Number.isSafeInteger(tokens) && tokens >= 0;
  const energy = known ? Math.min(1, Math.log10(1 + tokens / 1000) / 3) : 0.12;
  return { energy, scale: 0.75 + energy * 0.65, gain: 0.16 + energy * 0.5, frequency: 820 - energy * 360 };
}
export async function commitRecord(home, record) {
  if (!/^[a-f0-9]{64}$/.test(record.id) || (record.tokens !== null && (!Number.isSafeInteger(record.tokens) || record.tokens < 0))) throw new Error('Invalid record');
  await prepare(home);
  const file = join(home, 'records', `${record.id}.json`);
  try { await writeFile(file, JSON.stringify(record), { flag: 'wx', mode: 0o600 }); return true; }
  catch (e) { if (e.code === 'EEXIST') return false; throw e; }
}
export async function state(home) {
  await prepare(home);
  const config = await settings(home);
  const records = (await Promise.all((await readdir(join(home, 'records'))).filter(f => /^[a-f0-9]{64}\.json$/.test(f)).map(f => readJson(join(home, 'records', f))))).filter(record => record && recordEnabled(record, config));
  records.sort((a, b) => b.completedAt.localeCompare(a.completedAt));
  const active = (await Promise.all((await readdir(join(home, 'active'))).filter(f => f.endsWith('.json')).map(f => readJson(join(home, 'active', f))))).filter(Boolean);
  const done = new Set(records.map(r => r.id));
  const day = new Date().toLocaleDateString('en-CA');
  return {
    total: records.length,
    today: records.filter(r => new Date(r.completedAt).toLocaleDateString('en-CA') === day).length,
    knownTokens: records.reduce((n, r) => n + (r.tokens ?? 0), 0),
    records: records.slice(0, 30),
    active: active.filter(r => !done.has(r.id) && Date.now() - Date.parse(r.startedAt) < 6 * 3600000).length,
    settings: config,
    diagnostic: await readJson(join(home, 'diagnostic.json'))
  };
}
