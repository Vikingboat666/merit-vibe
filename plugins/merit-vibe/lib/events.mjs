import { createHash } from 'node:crypto';
import { commitRecord, settings, atomicJson, readJson, withStateLock } from './core.mjs';
import { mkdir } from 'node:fs/promises';
import { play } from './audio.mjs';
import { join } from 'node:path';

export const completionKey = (source, sessionId, turnId) => createHash('sha256')
  .update(JSON.stringify([source, sessionId, turnId])).digest('hex');
const text = (value, max = 100) => typeof value === 'string'
  ? value.replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, max) : '';

// Tool-neutral boundary. Adapters must provide verified identities and outcomes.
// Unknown fields (prompts, transcript paths, arbitrary launch commands) are dropped.
export function normalizeEvent(input) {
  if (!input || !/^[a-z][a-z0-9-]{0,39}$/.test(input.source)) throw new Error('Invalid event source');
  for (const key of ['sessionId', 'turnId']) {
    if (typeof input[key] !== 'string' || !input[key].trim() || input[key].length > 256) throw new Error(`Invalid ${key}`);
  }
  if (!['completed', 'failed', 'cancelled'].includes(input.status)) throw new Error('Invalid event status');
  if (!Number.isFinite(Date.parse(input.completedAt))) throw new Error('Invalid completion time');
  const tokens = input.tokens == null ? null : input.tokens;
  if (tokens !== null && (!Number.isSafeInteger(tokens) || tokens < 0)) throw new Error('Invalid token count');
  return {
    schemaVersion: 1,
    id: completionKey(input.source, input.sessionId, input.turnId),
    source: input.source, toolName: text(input.toolName, 40) || input.source,
    sessionId: input.sessionId, turnId: input.turnId,
    title: text(input.title), projectName: text(input.projectName),
    status: input.status, completedAt: new Date(input.completedAt).toISOString(),
    tokens, usageSource: text(input.usageSource),
    // Opening a target needs a separately verified adapter implementation.
    returnTarget: null, merit: input.status === 'completed' ? 1 : 0
  };
}

export async function publishCompletion(home, input, options = {}) {
  const event = normalizeEvent(input);
  if (event.status !== 'completed') return false;
  const accepted = await withStateLock(home, async () => {
    const config = await settings(home);
    const ignoredPath = join(home, 'ignored', `${event.id}.json`);
    if (await readJson(ignoredPath)) return false;
    if (!config.enabled || (config.enabledSince && Date.parse(event.completedAt) < Date.parse(config.enabledSince))) {
      // Remember only the identity: replay after reopening must not award paused tasks.
      await mkdir(join(home, 'ignored'), { recursive: true });
      await atomicJson(ignoredPath, { id: event.id, completedAt: event.completedAt });
      return false;
    }
    return commitRecord(home, event);
  });
  if (!accepted) return false;
  const config = await settings(home);
  if (config.enabled && config.sound && !options.silent) {
    try { await play(home, event.tokens, config.volume); }
    catch { await atomicJson(join(home, 'diagnostic.json'), { at: new Date().toISOString(), message: '完成提醒已记录，但系统音频播放失败。' }); }
  }
  return true;
}
