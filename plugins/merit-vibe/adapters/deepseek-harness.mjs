import { dataHome, settings, atomicJson, prepare } from '../lib/core.mjs';
import { publishCompletion } from '../lib/events.mjs';
import { startPet } from '../lib/pet.mjs';
import { join, basename, win32 } from 'node:path';

export const name = 'merit-vibe';
export const inject = ['sessions'];

function isRootSession(ctx, session) {
  const agents = ctx.get('agents');
  // Older hosts keep the root list on the agent registry.
  if (typeof agents?.roots === 'function') return agents.roots().some(agent => agent.session === session);

  // Newer hosts keep delegation ownership in the subagent service.
  const agent = agents?.get?.(session.id);
  const subagents = ctx.get('subagents');
  if (!agent || agent.session !== session || typeof subagents?.rootOf !== 'function') return false;
  try {
    return subagents.rootOf(agent) === agent;
  } catch (error) {
    if (error?.code === 'UNAUTHORIZED') return false; // A detached delegate has no live root.
    throw error;
  }
}

// Only events observed live count; no replay awards.
export function createHarnessObserver(publish, getTitle = () => '', isRoot = () => true) {
  const sessions = new WeakMap();
  return (session, event) => {
    if (!['turn/start', 'assistant/message', 'assistant/attempt', 'turn/end'].includes(event.type)) return;
    if (!isRoot(session)) return; // use live ownership: a resumed fork can be a root
    const data = event.data;
    if (event.type === 'turn/start' && Number.isSafeInteger(data?.turn) && data.turn >= 0) {
      sessions.set(session, { turn: data.turn, tokens: 0, known: true, messages: 0, seen: new Set() });
      return;
    }
    const state = sessions.get(session);
    if (!state || data?.turn !== state.turn) return;
    if (['assistant/message', 'assistant/attempt'].includes(event.type)) {
      if (!Number.isSafeInteger(event.seq) || state.seen.has(event.seq)) return;
      state.seen.add(event.seq); state.messages++;
      const n = data.usage?.totalTokens;
      if (!Number.isSafeInteger(n) || n < 0) state.known = false;
      else state.tokens += n;
    }
    if (event.type !== 'turn/end') return;
    sessions.delete(session);
    if (data.reason?.kind !== 'completed' || !state.messages) return;
    const cwd = session.header?.cwd || '';
    let title = ''; try { title = getTitle(session) || ''; } catch {}
    return publish({
      source: 'deepseek-harness', toolName: 'DeepSeek Harness', sessionId: session.id,
      turnId: String(state.turn), title, projectName: cwd.includes('\\') ? win32.basename(cwd) : basename(cwd),
      status: 'completed', completedAt: new Date().toISOString(),
      tokens: state.known && Number.isSafeInteger(state.tokens) ? state.tokens : null,
      usageSource: state.known ? 'dsh-turn-usage-total' : 'unavailable'
    });
  };
}

export function apply(ctx) {
  const home = dataHome();
  const pending = new Set();
  const status = { version: '0.4.2', pid: process.pid, loadedAt: new Date().toISOString(), received: 0, rootStarts: 0, completed: 0, delivered: 0, lastEvent: null, lastError: null };
  let writes = Promise.resolve();
  function report() {
    const snapshot = { ...status, heartbeat: new Date().toISOString() };
    writes = writes.catch(() => {}).then(async () => { await prepare(home); await atomicJson(join(home, 'dsh-status.json'), snapshot); });
    writes.catch(() => {});
  }
  report();
  const heartbeat = setInterval(report, 5000);
  heartbeat.unref?.();
  const isRoot = session => isRootSession(ctx, session);
  const observe = createHarnessObserver(async event => {
    status.completed++;
    const delivered = await publishCompletion(home, event);
    if (delivered) status.delivered++;
    report();
    return delivered;
  },
    session => ctx.get('sessionTitle')?.get(session)?.title, isRoot);
  function track(promise) {
    const task = Promise.resolve(promise).catch(async error => {
      status.lastError = String(error?.message || error).slice(0, 400); report();
      await atomicJson(join(home, 'diagnostic.json'), { at: new Date().toISOString(), message: 'DeepSeek Harness completion delivery failed.' }).catch(() => {});
    });
    pending.add(task); task.finally(() => pending.delete(task));
  }
  ctx.on('session/event', (session, event) => {
    status.received++; status.lastEvent = event.type;
    try {
      if (event.type === 'turn/start' && isRoot(session)) {
        status.rootStarts++; report();
        track(settings(home).then(config => config.pet && process.platform === 'win32' ? startPet(home) : undefined));
      }
      const result = observe(session, event); if (result) track(result);
    } catch (error) { track(Promise.reject(error)); }
  });
  ctx.on('dispose', async () => { clearInterval(heartbeat); await Promise.allSettled([...pending]); status.stoppedAt = new Date().toISOString(); report(); await writes.catch(() => {}); });
}
