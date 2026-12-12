import { basename, win32, join } from 'node:path';
import { homedir } from 'node:os';
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
export { inspectTurn } from '../codex.mjs';

// Local compatibility metadata; absence must not prevent completion delivery.
export async function codexTitle(sessionId, home = process.env.CODEX_HOME || join(homedir(), '.codex')) {
  let title = '';
  const stream = createReadStream(join(home, 'session_index.jsonl'), { encoding: 'utf8' });
  try {
    for await (const line of createInterface({ input: stream, crlfDelay: Infinity })) {
      try {
        const row = JSON.parse(line);
        if (row.id === sessionId && typeof row.thread_name === 'string') title = row.thread_name;
      } catch {}
    }
  } catch {} finally { stream.destroy(); }
  return title;
}

export function codexContext(input) {
  const cwd = typeof input.cwd === 'string' ? input.cwd.replace(/[\\/]+$/, '') : '';
  const projectName = cwd ? (cwd.includes('\\') ? win32.basename(cwd) : basename(cwd)) : '';
  return { source: 'codex', toolName: 'Codex', sessionId: input.session_id,
    turnId: input.turn_id, projectName, title: '' };
}

export function codexCompletion(pending, usage) {
  return { ...codexContext({ session_id: pending.session, turn_id: pending.turn }),
    projectName: pending.projectName || '',
    title: pending.title || '',
    status: 'completed', completedAt: pending.observedAt || new Date().toISOString(),
    tokens: usage.tokens, usageSource: usage.reason };
}
