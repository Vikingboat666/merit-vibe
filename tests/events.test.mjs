import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { normalizeEvent, publishCompletion, completionKey } from '../plugins/merit-vibe/lib/events.mjs';
import { eventKey, state } from '../plugins/merit-vibe/lib/core.mjs';
import { codexContext, codexTitle, codexCompletion } from '../plugins/merit-vibe/lib/adapters/codex.mjs';
const event = { source:'codex', toolName:'Codex', sessionId:'session', turnId:'turn', status:'completed', completedAt:'2026-10-30T00:00:00Z', tokens:100 };
test('Codex title comes from matching session metadata and tolerates missing or malformed index', async () => {
  const home = await mkdtemp(resolve('.runtime/title-'));
  assert.equal(await codexTitle('s', home), '');
  await writeFile(join(home, 'session_index.jsonl'), ['bad', JSON.stringify({id:'s',thread_name:'旧标题'}), JSON.stringify({id:'other',thread_name:'其他任务'}), JSON.stringify({id:'s',thread_name:'修复木鱼通知'})].join('\n'));
  const title = await codexTitle('s', home);
  assert.equal(title, '修复木鱼通知');
  assert.equal(codexCompletion({session:'s',turn:'t',title}, {tokens:1}).title, title);
});
test('source namespaces separate tools and preserve legacy Codex deduplication', () => {
  assert.equal(completionKey('codex','session','turn'), eventKey('session','turn'));
  assert.notEqual(normalizeEvent(event).id, normalizeEvent({...event,source:'claude-code'}).id);
});
test('event boundary removes commands and private payload and validates usage', () => {
  const result=normalizeEvent({...event, tokens:null, title:'hello\nworld', prompt:'secret', transcript:'/private', returnTarget:'shell:malicious'});
  assert.equal(result.tokens,null); assert.equal(result.title,'hello world');
  assert.equal(result.returnTarget,null); assert.ok(!('prompt' in result)); assert.ok(!('transcript' in result));
  for(const patch of [{source:'../escape'}, {sessionId:''}, {tokens:-1}, {status:'running'}, {completedAt:'bad'}]) assert.throws(()=>normalizeEvent({...event,...patch}));
});
test('completed events earn merit once; failure and cancellation never do', async () => {
  await mkdir('.runtime/tests',{recursive:true});
  const home=await mkdtemp(resolve('.runtime/tests/events-'));
  const results=await Promise.all(Array.from({length:8},()=>publishCompletion(home,event,{silent:true})));
  assert.equal(results.filter(Boolean).length,1);
  await publishCompletion(home,{...event,source:'claude-code'},{silent:true});
  await publishCompletion(home,{...event,turnId:'failed',status:'failed'},{silent:true});
  await publishCompletion(home,{...event,turnId:'cancel',status:'cancelled'},{silent:true});
  assert.equal((await state(home)).total,2);
});
test('Codex labels use directory basename, never pretend it is the chat title', () => {
  const context=codexContext({session_id:'s',turn_id:'t',cwd:'D:\\projects\\my-app\\'});
  assert.equal(context.projectName,'my-app'); assert.equal(context.title,'');
  assert.equal(codexContext({cwd:'/home/user/app/'}).projectName,'app');
});
