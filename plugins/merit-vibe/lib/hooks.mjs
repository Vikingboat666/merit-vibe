import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeFile, unlink } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { prepare, eventKey, atomicJson, readJson, settings } from './core.mjs';
import { inspectTurn, codexContext, codexCompletion, codexTitle } from './adapters/codex.mjs';
import { publishCompletion } from './events.mjs';
import { startPet } from './pet.mjs';

export async function hook(home, input) {
  if (typeof input.session_id !== 'string' || typeof input.turn_id !== 'string') return;
  const id = eventKey(input.session_id, input.turn_id);
  await prepare(home);
  const activePath = join(home, 'active', `${id}.json`);
  if (input.hook_event_name === 'UserPromptSubmit') {
    await atomicJson(activePath, { id, ...codexContext(input), startedAt: new Date().toISOString() });
    if ((await settings(home)).pet && process.platform === 'win32') {
      try { await startPet(home); } catch {}
    }
  } else if (input.hook_event_name === 'Interrupt') {
    await unlink(activePath).catch(() => {});
  } else if (input.hook_event_name === 'Stop') {
    if (await readJson(join(home, 'records', `${id}.json`))) return;
    const pendingPath = join(home, 'pending', `${id}.json`);
    // Every stop may be followed by another hook continuing the turn. A short-lived
    // worker waits for task_complete AFTER this hook returns, never blocks Codex.
    await atomicJson(pendingPath, {
      id, session: input.session_id, turn: input.turn_id,
      projectName: codexContext(input).projectName || (await readJson(activePath))?.projectName || '',
      transcript: typeof input.transcript_path === 'string' ? input.transcript_path : null,
      observedAt: new Date().toISOString()
    });
    const child = spawn(process.execPath, [fileURLToPath(new URL('../bin/merit-vibe.mjs', import.meta.url)), 'settle', id], {
      detached: true, stdio: 'ignore', windowsHide: true,
      env: { ...process.env, MERIT_VIBE_HOME: home }
    });
    await new Promise((resolve, reject) => { child.once('spawn', resolve); child.once('error', reject); });
    child.unref();
  }
}

export async function settle(home, id, options = {}) {
  if (!/^[a-f0-9]{64}$/.test(id)) throw new Error('Invalid event id');
  const pendingPath = join(home, 'pending', `${id}.json`);
  const input = await readJson(pendingPath);
  if (!input) return;
  const timeout = options.timeout ?? 20000;
  let info;
  const deadline = Date.now() + timeout;
  do {
    if (await readJson(join(home, 'records', `${id}.json`))) return;
    info = await inspectTurn(input.transcript, input.turn);
    if (info.completed || info.aborted) break;
    await delay(options.interval ?? 400);
  } while (Date.now() < deadline);
  if (info.completed && !info.aborted) {
    input.title = await codexTitle(input.session);
    await publishCompletion(home, codexCompletion(input, info), options);
  } else if (!info.aborted) {
    await atomicJson(join(home, 'diagnostic.json'), { at: new Date().toISOString(), message: '收到结束钩子，但尚未确认本轮结束，本次没有增加功德。可能是其他钩子继续了任务，或会话记录格式不兼容。' });
  }
  await unlink(join(home, 'active', `${id}.json`)).catch(() => {});
  await unlink(pendingPath).catch(() => {});
}
