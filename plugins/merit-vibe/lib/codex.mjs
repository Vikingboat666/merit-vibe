import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { stat } from 'node:fs/promises';

function total(info) {
  const n = info?.total_token_usage?.total_tokens;
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
}

// Codex rollout JSONL is a version-sensitive compatibility adapter, NOT a stable API.
// Only lifecycle IDs and numeric usage are read; no prompt or code is persisted.
export async function inspectTurn(path, turnId) {
  const result = { found: false, completed: false, aborted: false, tokens: null, reason: 'usage-unavailable' };
  if (!path) return { ...result, reason: 'transcript-unavailable' };
  let latest = null, baseline = null, end = null, inTurn = false, invalid = false;
  let stream;
  try {
    const start = Math.max(0, (await stat(path)).size - 32 * 1024 * 1024);
    stream = createReadStream(path, { encoding: 'utf8', start });
    const lines = createInterface({ input: stream, crlfDelay: Infinity });
    let skipPartial = start > 0;
    for await (const line of lines) {
      if (skipPartial) { skipPartial = false; continue; }
      let row;
      try { row = JSON.parse(line); } catch { continue; }
      if (row.type !== 'event_msg') continue;
      const p = row.payload;
      if (p?.type === 'task_started') {
        inTurn = p.turn_id === turnId;
        if (inTurn) { result.found = true; baseline = latest; end = null; }
      } else if (p?.type === 'token_count') {
        const n = total(p.info);
        if (n !== null) {
          if (inTurn) {
            // A reset (e.g. compaction/version change) makes a cumulative delta unsafe.
            if (latest !== null && n < latest) invalid = true;
            if (baseline === null) {
              const last = p.info?.last_token_usage?.total_tokens;
              // First request of a genuinely new session: no inherited usage to subtract.
              if (Number.isSafeInteger(last) && last === n) baseline = 0;
            }
            end = n;
          }
          latest = n;
        }
      } else if (p?.type === 'task_complete' && p.turn_id === turnId) {
        result.completed = true;
        break;
      } else if (['turn_aborted', 'task_failed', 'turn_failed'].includes(p?.type) && p.turn_id === turnId) {
        result.aborted = true;
        break;
      }
    }
    if (result.found && !invalid && baseline !== null && end !== null && end >= baseline) {
      result.tokens = end - baseline;
      result.reason = 'codex-rollout-cumulative-delta';
    } else if (invalid) result.reason = 'counter-reset';
  } catch (e) {
    result.reason = e.code === 'ENOENT' ? 'transcript-unavailable' : 'transcript-unreadable';
  } finally { stream?.destroy(); }
  return result;
}
