import { createHash, randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, readdir, access, unlink } from 'node:fs/promises';
import { join, isAbsolute } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { atomicJson, readJson } from '../core.mjs';
const run = promisify(execFile);
export const validClaudeSession = id => typeof id === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id);
export const claudeTargetKey = id => createHash('sha256').update(id.toLowerCase()).digest('hex');
const targetPath = (home,id) => join(home,'claude-targets',claudeTargetKey(id)+'.json');

export async function rememberClaudeTarget(home, input) {
  if (!validClaudeSession(input.session_id) || !isAbsolute(input.cwd || '')) return;
  const path = targetPath(home,input.session_id);
  await mkdir(join(home,'claude-targets'),{recursive:true});
  if (input.hook_event_name === 'SessionEnd') {
    const old = await readJson(path);
    if (old) await atomicJson(path,{...old,endedAt:new Date().toISOString()});
    return;
  }
  if (!['SessionStart','UserPromptSubmit','Stop'].includes(input.hook_event_name)) return;
  const probePath = join(home,'claude-targets',randomUUID()+'.probe.json');
  let binding = null;
  try {
    await run('powershell.exe',['-NoProfile','-NonInteractive','-File',fileURLToPath(new URL('../../scripts/claude-terminal.ps1',import.meta.url))],{
      windowsHide:true,timeout:3500,env:{...process.env,MERIT_CLAUDE_PROBE_PARENT:String(process.ppid),MERIT_CLAUDE_PROBE_OUTPUT:probePath}
    });
    binding = await readJson(probePath);
  } catch {} finally { await unlink(probePath).catch(()=>{}); }
  const old = await readJson(path);
  const target={
    schemaVersion:1,source:'claude-code',sessionId:input.session_id,cwd:input.cwd,
    transcriptPath:input.transcript_path || old?.transcriptPath || null,
    capturedAt:new Date().toISOString(),
    // Only identities from a verified ancestor process are accepted, never from hook fields.
    binding:binding?.processName === 'claude' ? binding : (input.hook_event_name !== 'SessionStart' ? old?.binding ?? null : null)
  };
  await atomicJson(path,target);
  if (binding?.processId && /^\d+$/.test(binding.startTicks)) {
    await atomicJson(join(home,'claude-targets',`process-${binding.processId}-${binding.startTicks}.json`),{sessionId:input.session_id});
  }
}

// Migration for notifications created before terminal binding was installed.
// Locate exactly one host-owned transcript; copy only its cwd, never prompt text.
export async function resolveClaudeTarget(home,id,claudeHome=process.env.CLAUDE_CONFIG_DIR || join(homedir(),'.claude')) {
  if (!validClaudeSession(id)) throw new Error('Invalid Claude session');
  const existing = await readJson(targetPath(home,id));
  if (existing?.source === 'claude-code' && existing.sessionId === id && isAbsolute(existing.cwd || '')) return existing;
  const projects = join(claudeHome,'projects'), matches=[];
  for (const dir of await readdir(projects,{withFileTypes:true}).catch(()=>[])) {
    if (!dir.isDirectory()) continue;
    const path=join(projects,dir.name,id+'.jsonl');
    try { await access(path); matches.push(path); } catch {}
  }
  if (matches.length !== 1) return null;
  let cwd='';
  const stream=createReadStream(matches[0],{encoding:'utf8'});
  try {
    for await (const line of createInterface({input:stream,crlfDelay:Infinity})) {
      let row; try { row=JSON.parse(line); } catch { continue; }
      if (row.sessionId===id && !row.isSidechain && isAbsolute(row.cwd || '')) cwd=row.cwd;
    }
  } finally { stream.destroy(); }
  if (!cwd) return null;
  const target={schemaVersion:1,source:'claude-code',sessionId:id,cwd,transcriptPath:matches[0],capturedAt:new Date().toISOString(),binding:null};
  await mkdir(join(home,'claude-targets'),{recursive:true});
  await atomicJson(targetPath(home,id),target);
  return target;
}
