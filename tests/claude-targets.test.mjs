import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { validClaudeSession, claudeTargetKey, resolveClaudeTarget, rememberClaudeTarget } from '../plugins/merit-vibe/lib/adapters/claude-targets.mjs';
const id='22222222-2222-4222-8222-222222222222';
async function fixture() {
  await mkdir('.runtime/tests',{recursive:true});
  const home=await mkdtemp(resolve('.runtime/tests/claude-target-'));
  return {home,host:join(home,'claude-host'),cwd:join(home,'project')};
}
test('Claude navigation accepts only UUIDs and cannot turn a notification into a command/path',async()=>{
  const {home,host}=await fixture();
  for(const bad of ['../secret','x & calc.exe',id+' --print hi',undefined,'']) {
    assert.equal(validClaudeSession(bad),false);
    await assert.rejects(resolveClaudeTarget(home,bad,host),/Invalid Claude session/);
  }
  assert.equal(claudeTargetKey(id.toUpperCase()),claudeTargetKey(id));
});
test('Legacy Claude navigation recovers only one exact host transcript and never keeps conversation content',async()=>{
  const {home,host,cwd}=await fixture();
  const folder=join(host,'projects','encoded-project');
  await mkdir(folder,{recursive:true});await mkdir(cwd);
  const rows=[{type:'user',sessionId:id,cwd,message:'private prompt'},
    {sessionId:'another',cwd:home},{sessionId:id,cwd:home,isSidechain:true}];
  await writeFile(join(folder,id+'.jsonl'),rows.map(JSON.stringify).join('\n'));
  const target=await resolveClaudeTarget(home,id,host);
  assert.equal(target.cwd,cwd);assert.equal(target.binding,null);
  const saved=await readFile(join(home,'claude-targets',claudeTargetKey(id)+'.json'),'utf8');
  assert.equal(saved.includes('private prompt'),false);
  await rememberClaudeTarget(home,{hook_event_name:'SessionEnd',session_id:id,cwd});
  assert.ok(JSON.parse(await readFile(join(home,'claude-targets',claudeTargetKey(id)+'.json'),'utf8')).endedAt);
});
test('Ambiguous, foreign-session and relative transcript cwd cannot create a resume target',async()=>{
  const {home,host}=await fixture();
  const a=join(host,'projects','one'),b=join(host,'projects','two');
  await mkdir(a,{recursive:true});await mkdir(b,{recursive:true});
  await writeFile(join(a,id+'.jsonl'),JSON.stringify({sessionId:id,cwd:'relative'}));
  assert.equal(await resolveClaudeTarget(home,id,host),null);
  await writeFile(join(a,id+'.jsonl'),JSON.stringify({sessionId:'foreign',cwd:home}));
  assert.equal(await resolveClaudeTarget(home,id,host),null);
  await writeFile(join(a,id+'.jsonl'),JSON.stringify({sessionId:id,cwd:home}));
  await writeFile(join(b,id+'.jsonl'),JSON.stringify({sessionId:id,cwd:home}));
  assert.equal(await resolveClaudeTarget(home,id,host),null);
});
