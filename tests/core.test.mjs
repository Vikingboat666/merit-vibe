import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, mkdir, cp } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { inspectTurn } from '../plugins/merit-vibe/lib/codex.mjs';
import { commitRecord, eventKey, state, setSettings, prepare, atomicJson, intensity } from '../plugins/merit-vibe/lib/core.mjs';
import { settle, hook } from '../plugins/merit-vibe/lib/hooks.mjs';
import { wave } from '../plugins/merit-vibe/lib/audio.mjs';
import { startServer } from '../plugins/merit-vibe/lib/server.mjs';

const dir = async () => { const root = resolve('.runtime/tests'); await mkdir(root, {recursive:true}); return mkdtemp(join(root, 'case-')); };
const event = payload => JSON.stringify({ type: 'event_msg', payload });
const start = id => event({ type: 'task_started', turn_id: id });
const end = id => event({ type: 'task_complete', turn_id: id });
const usage = (n, last = n) => event({ type: 'token_count', info: { total_token_usage: { total_tokens: n, input_tokens: n - 100, cached_input_tokens: n - 200, output_tokens: 100, reasoning_output_tokens: 50 }, last_token_usage: { total_tokens: last } } });
async function log(lines) { const path = join(await dir(), 'rollout.jsonl'); await writeFile(path, lines.join('\n') + '\n'); return path; }
const cli = resolve('plugins/merit-vibe/bin/merit-vibe.mjs');
function command(args, env, input) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cli, ...args], { env: { ...process.env, ...env }, stdio: ['pipe','pipe','pipe'], windowsHide: true });
    let stdout = '', stderr = '';
    child.stdout.on('data', b => stdout += b); child.stderr.on('data', b => stderr += b);
    child.on('error', reject); child.on('close', code => resolve({ code, stdout, stderr }));
    child.stdin.end(input);
  });
}

test('per-turn totals exclude earlier turns and do not add cached/reasoning subsets twice', async () => {
  const path = await log([start('old'), usage(1000), end('old'), start('target'), usage(4000, 3000), usage(4000, 3000), usage(6500, 2500), end('target'), start('later'), usage(9000)]);
  const info = await inspectTurn(path, 'target');
  assert.equal(info.completed, true); assert.equal(info.tokens, 5500);
});
test('first session request has a verifiable zero baseline', async () => {
  assert.equal((await inspectTurn(await log([start('first'), usage(2000), end('first')]), 'first')).tokens, 2000);
});
test('inherited totals, missing usage and counter resets remain unknown', async () => {
  for (const lines of [[start('x'), usage(8000, 3000), end('x')], [start('x'), end('x')], [usage(8000), start('x'), usage(1000), end('x')]]) {
    const info = await inspectTurn(await log(lines), 'x'); assert.equal(info.tokens, null); assert.equal(info.completed, true);
  }
  assert.equal((await inspectTurn('/missing/merit.jsonl', 'x')).completed, false);
});
test('ignores malformed records and never settles a different turn', async () => {
  const info = await inspectTurn(await log(['{bad', start('x'), usage(20), end('other')]), 'x');
  assert.equal(info.completed, false);
});
test('concurrent duplicate records count exactly once, independent tasks do not overwrite', async () => {
  const home = await dir(), id = eventKey('session','turn');
  const record = { id, tokens: 100, merit: 1, completedAt: new Date().toISOString() };
  const results = await Promise.all(Array.from({ length: 16 }, () => commitRecord(home, record)));
  assert.equal(results.filter(Boolean).length, 1);
  await Promise.all(Array.from({ length: 5 }, (_, i) => commitRecord(home, { ...record, id: eventKey('session', `other-${i}`) })));
  const s = await state(home); assert.equal(s.total, 6); assert.equal(s.knownTokens, 600);
});
test('Stop waits for completion and duplicate workers cannot mint duplicate merit', async () => {
  const home = await dir(), id = eventKey('s','x'), path = await log([start('x'), usage(4000)]);
  await prepare(home); await atomicJson(join(home, 'pending', `${id}.json`), { id, session: 's', turn:'x', transcript:path });
  const jobs = [settle(home, id, { silent:true, timeout:3000, interval:30 }), settle(home, id, { silent:true, timeout:3000, interval:30 })];
  await delay(100); assert.equal((await state(home)).total, 0);
  await writeFile(path, [start('x'), usage(4000), end('x')].join('\n')+'\n');
  await Promise.all(jobs); assert.equal((await state(home)).total, 1);
});
test('aborted and continued/incomplete turns earn no merit', async () => {
  for (const aborted of [false,true]) {
    const home = await dir(), id = eventKey('s','x'); await prepare(home);
    const path = await log([start('x'), usage(4000), ...(aborted ? [event({ type:'turn_aborted', turn_id:'x' })] : [])]);
    await atomicJson(join(home, 'pending', `${id}.json`), { id, turn:'x', transcript:path });
    await settle(home, id, { silent:true, timeout:30, interval:10 });
    assert.equal((await state(home)).total, 0);
  }
});
test('real hook subprocess acknowledges immediately and background worker records once', async () => {
  const home = await dir(); await setSettings(home,{sound:false});
  const path = await log([start('x'),usage(5000),end('x')]);
  const input = JSON.stringify({hook_event_name:'Stop',session_id:'test',turn_id:'x',transcript_path:path});
  const r = await command(['hook'],{MERIT_VIBE_HOME:home},input);
  assert.equal(r.code,0); assert.deepEqual(JSON.parse(r.stdout),{});
  for(let i=0;i<50 && !(await state(home)).total;i++) await delay(50);
  assert.equal((await state(home)).total,1);
  await command(['hook'],{MERIT_VIBE_HOME:home},input);
  assert.equal((await state(home)).total,1);
  const bad = await command(['hook'],{MERIT_VIBE_HOME:home},'{');
  assert.equal(bad.code,0); assert.deepEqual(JSON.parse(bad.stdout),{});
});
test('interrupt clears activity and unsupported hooks never alter state', async () => {
  const home = await dir(), input = { session_id:'s',turn_id:'x' };
  await hook(home,{...input,hook_event_name:'UserPromptSubmit'}); assert.equal((await state(home)).active,1);
  await hook(home,{...input,hook_event_name:'Interrupt'}); assert.equal((await state(home)).active,0);
  await hook(home,{...input,hook_event_name:'SubagentStop'}); assert.equal((await state(home)).total,0);
});
test('packaged shell command works with an installed path containing spaces', async () => {
  const home=await dir(), plugin=join(home,'installed plugin');
  await cp(resolve('plugins/merit-vibe'),plugin,{recursive:true});
  const manifest=JSON.parse(await readFile(join(plugin,'.codex-plugin/plugin.json'),'utf8'));
  const config=JSON.parse(await readFile(join(plugin,manifest.hooks),'utf8'));
  const cmd=config.hooks.UserPromptSubmit[0].hooks[0].command;
  const input=JSON.stringify({hook_event_name:'UserPromptSubmit',session_id:'s',turn_id:'space-path'});
  const shell=process.platform==='win32'?'powershell.exe':'/bin/sh';
  const args=process.platform==='win32'?['-NoProfile','-NonInteractive','-Command',cmd]:['-c',cmd];
  const result=await new Promise((resolve,reject)=>{
    const child=spawn(shell,args,{windowsHide:true,env:{...process.env,PLUGIN_ROOT:plugin,MERIT_VIBE_HOME:home}});
    let out='',err='';child.stdout.on('data',b=>out+=b);child.stderr.on('data',b=>err+=b);
    child.on('error',reject);child.on('close',code=>resolve({code,out,err}));child.stdin.end(input);
  });
  assert.equal(result.code,0,result.err);assert.deepEqual(JSON.parse(result.out),{});assert.equal((await state(home)).active,1);
});
test('larger token counts yield larger visual scale and greater bounded audio amplitude', () => {
  const small=intensity(3000),large=intensity(1000000);
  assert.ok(large.scale>small.scale); assert.ok(large.gain>small.gain); assert.deepEqual(intensity(1e12),large);
  const rms=b=>{let sum=0;for(let i=44;i<b.length;i+=2)sum+=b.readInt16LE(i)**2;return Math.sqrt(sum/((b.length-44)/2));};
  const a=wave(3000),b=wave(1000000); assert.ok(rms(b)>rms(a));
  assert.equal(a.toString('ascii',0,4),'RIFF'); assert.equal(a.readUInt32LE(40),a.length-44);
  assert.equal(rms(wave(100000,0)),0);
});
test('viewer protects local state, serves assets, persists settings and demo audio never adds merit', async t => {
  const home = await dir(), app=await startServer(home); t.after(()=>app.close());
  const base=`http://127.0.0.1:${app.info.port}`, headers={authorization:`Bearer ${app.info.token}`};
  assert.equal((await fetch(base+'/api/state')).status,401);
  assert.equal((await fetch(base+'/api/state',{headers:{...headers,origin:'https://example.com'}})).status,403);
  assert.equal((await fetch(base+'/')).status,200); assert.equal((await fetch(base+'/app.js')).status,200);
  const sound=await fetch(base+'/api/sound?tokens=30000',{headers}); assert.equal(sound.status,200);
  assert.equal(Buffer.from(await sound.arrayBuffer()).toString('ascii',0,4),'RIFF');
  const update=await fetch(base+'/api/settings',{method:'POST',headers,body:JSON.stringify({sound:false,volume:.3})});
  assert.equal(update.status,200);
  const s=await (await fetch(base+'/api/state',{headers})).json(); assert.equal(s.total,0);assert.equal(s.settings.sound,false);assert.equal(s.settings.volume,.3);
  for (const body of ['null','[]','{"volume":2}','{"sound":"false"}','{"other":1}']) assert.equal((await fetch(base+'/api/settings',{method:'POST',headers,body})).status,400);
});
