import { spawnSync, spawn } from 'node:child_process';
import { mkdir, mkdtemp } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import assert from 'node:assert/strict';

// Use a disposable Codex profile: never change the user's plugin list or hook trust.
await mkdir('.runtime', { recursive: true });
const home = await mkdtemp(resolve('.runtime/codex-smoke-'));
const run = args => {
  const result = spawnSync('codex', args, { encoding: 'utf8', windowsHide: true, env: { ...process.env, CODEX_HOME: home }, timeout: 30000 });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${args.join(' ')} failed: ${result.stderr}\n${result.stdout}`);
  console.log(result.stdout.trim());
  return result.stdout;
};
run(['plugin', 'marketplace', 'add', resolve('.'), '--json']);
run(['plugin', 'add', 'merit-vibe@merit-vibe-local', '--json']);
run(['plugin', 'list', '--json']);
const child = spawn('codex', ['app-server'], { env: { ...process.env, CODEX_HOME: home }, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
let diagnostics = '';
child.stderr.on('data', b => diagnostics += b);
const pending = new Map();
let nextId = 1;
const lines = createInterface({ input: child.stdout });
lines.on('line', line => {
  try {
    const message = JSON.parse(line), p = pending.get(message.id);
    if (p) { pending.delete(message.id); clearTimeout(p.timer); message.error ? p.reject(new Error(JSON.stringify(message.error))) : p.resolve(message.result); }
  } catch {}
});
function rpc(method, params) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`${method} timed out`)); }, 15000);
    pending.set(id, { resolve, reject, timer });
    child.stdin.write(JSON.stringify({ id, method, params })+'\n');
  });
}
try {
  await rpc('initialize', { clientInfo: { name:'merit_vibe_test',version:'0.1.0' }, capabilities: { experimentalApi:true } });
  child.stdin.write(JSON.stringify({method:'initialized'})+'\n');
  const result = await rpc('hooks/list', { cwds:[resolve('.')] });
  const hooks = result.data.flatMap(x=>x.hooks).filter(x=>x.pluginId?.startsWith('merit-vibe@'));
  if (!hooks.length) {
    console.log(JSON.stringify(await rpc('plugin/read',{pluginName:'merit-vibe',marketplacePath:resolve('.claude-plugin/marketplace.json')})));
    console.log(diagnostics);
  }
  assert.equal(hooks.length,3,`Expected 3 plugin hooks: ${JSON.stringify(result)}`);
  assert.ok(hooks.every(h=>h.trustStatus==='untrusted'));
  console.log('Codex loaded all 3 hooks; user trust remains required.');
  const skills = await rpc('skills/list',{cwds:[resolve('.')],forceReload:true});
  assert.ok(skills.data.some(entry=>entry.skills.some(s=>s.name==='merit-vibe:merit-vibe')),'Codex must discover the management skill');
  console.log('Codex discovered the merit-vibe skill.');
} finally { lines.close(); child.stdin.end(); child.kill(); }
console.log(`Isolated Codex profile: ${home}`);
