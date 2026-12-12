import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { basename, win32 } from 'node:path';
import { settings } from '../core.mjs';
import { publishCompletion } from '../events.mjs';
import { startPet } from '../pet.mjs';
import { setTimeout as delay } from 'node:timers/promises';
import { rememberClaudeTarget } from './claude-targets.mjs';

// Claude JSONL is version-sensitive. Never invent usage when the async log lags Stop.
export async function inspectClaude(path, sessionId, promptId) {
  let title = '', inPrompt = false, found = false, final = false, invalid = false;
  const requests = new Map();
  if (!path) return { title, tokens: null };
  const stream = createReadStream(path, { encoding: 'utf8' });
  try {
    for await (const line of createInterface({ input: stream, crlfDelay: Infinity })) {
      let row; try { row = JSON.parse(line); } catch { continue; }
      if (row.sessionId !== sessionId || row.isSidechain) continue;
      if (row.type === 'custom-title' && typeof row.customTitle === 'string') title = row.customTitle;
      if (row.type === 'user' && typeof row.promptId === 'string') {
        inPrompt = row.promptId === promptId;
        if (inPrompt) found = true;
      }
      if (!inPrompt || row.type !== 'assistant') continue;
      const m = row.message, u = m?.usage;
      if (!m?.id || !u) { invalid = true; continue; }
      const numbers = [u.input_tokens, u.output_tokens, u.cache_read_input_tokens ?? 0, u.cache_creation_input_tokens ?? 0];
      if (numbers.some(n => !Number.isSafeInteger(n) || n < 0)) { invalid = true; continue; }
      // One API response may be repeated across content-block rows.
      requests.set(m.id, numbers.reduce((a,b) => a+b, 0));
      final = ['end_turn', 'stop_sequence'].includes(m.stop_reason);
    }
  } catch { invalid = true; } finally { stream.destroy(); }
  const total = [...requests.values()].reduce((a,b) => a+b, 0);
  return { title, tokens: found && final && !invalid && requests.size && Number.isSafeInteger(total) ? total : null };
}

// Stop can race Claude's asynchronous transcript writer. Give this exact prompt
// a short flush window; missing/incompatible data still stays unknown.
async function inspectAfterFlush(path, sessionId, promptId) {
  const deadline = Date.now() + 1000;
  let info = await inspectClaude(path, sessionId, promptId);
  while (path && info.tokens === null && Date.now() < deadline) {
    await delay(100);
    info = await inspectClaude(path, sessionId, promptId);
  }
  return info;
}

export async function claudeHook(home, input, options = {}) {
  if (process.platform === 'win32' && !options.noNavigation) {
    try { await rememberClaudeTarget(home,input); } catch {}
  }
  if (input.hook_event_name === 'UserPromptSubmit') {
    if (!options.noPet && process.platform === 'win32' && (await settings(home)).pet) {
      try { await startPet(home); } catch {}
    }
    return false;
  }
  // StopFailure, interrupts and subagent events must never count as completed tasks.
  if (input.hook_event_name !== 'Stop') return false;
  if (typeof input.session_id !== 'string' || !input.session_id.trim()
    || typeof input.prompt_id !== 'string' || !input.prompt_id.trim()) return false;
  const completedAt = new Date().toISOString();
  const info = await inspectAfterFlush(input.transcript_path, input.session_id, input.prompt_id);
  const cwd = typeof input.cwd === 'string' ? input.cwd.replace(/[\\/]+$/, '') : '';
  return publishCompletion(home, {
    source: 'claude-code', toolName: 'Claude Code', sessionId: input.session_id,
    turnId: input.prompt_id, status: 'completed', completedAt,
    title: info.title, projectName: cwd.includes('\\') ? win32.basename(cwd) : basename(cwd),
    tokens: info.tokens, usageSource: info.tokens === null ? 'unavailable' : 'claude-transcript-request-sum'
  }, options);
}
