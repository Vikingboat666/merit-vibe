import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { claudeHook, inspectClaude } from '../plugins/merit-vibe/lib/adapters/claude-code.mjs';
import { createHarnessObserver } from '../plugins/merit-vibe/adapters/deepseek-harness.mjs';
import { state } from '../plugins/merit-vibe/lib/core.mjs';
import { publishCompletion } from '../plugins/merit-vibe/lib/events.mjs';
import { setTimeout as delay } from 'node:timers/promises';

async function temp(){await mkdir('.runtime/tests',{recursive:true});return mkdtemp(resolve('.runtime/tests/adapters-'));}
test('Claude Stop tolerates delayed transcript flush without counting previous prompts or duplicated content blocks', async()=>{
  const home=await temp(), path=join(home,'delayed.jsonl');
  const user={type:'user',sessionId:'s',promptId:'current'};
  await writeFile(path,JSON.stringify(user)+'\n');
  const completion=claudeHook(home,{hook_event_name:'Stop',session_id:'s',prompt_id:'current',transcript_path:path},{silent:true,noPet:true,noNavigation:true});
  await delay(75);
  const assistant={type:'assistant',sessionId:'s',message:{id:'response',stop_reason:'end_turn',usage:{input_tokens:20,output_tokens:10,cache_read_input_tokens:5}}};
  await writeFile(path,[user,assistant,assistant].map(JSON.stringify).join('\n'));
  assert.equal(await completion,true);
  const result=await state(home);
  assert.equal(result.total,1); assert.equal(result.records[0].tokens,35);
});
test('Claude sums unique responses in the requested prompt, not content blocks or previous rounds', async()=>{
  const home=await temp(), path=join(home,'transcript.jsonl');
  const assistant=(id,n,stop='tool_use')=>({type:'assistant',sessionId:'s',message:{id,stop_reason:stop,usage:{input_tokens:n,output_tokens:10,cache_read_input_tokens:20,cache_creation_input_tokens:5}}});
  const rows=[{type:'custom-title',sessionId:'s',customTitle:'修复测试'}, {type:'user',sessionId:'s',promptId:'old'},assistant('old',999),{type:'user',sessionId:'s',promptId:'p'},assistant('one',100),assistant('one',100),assistant('two',200,'end_turn')];
  await writeFile(path, rows.map(JSON.stringify).join('\n'));
  assert.deepEqual(await inspectClaude(path,'s','p'),{title:'修复测试',tokens:370});
  assert.equal((await inspectClaude(path,'s','absent')).tokens,null);
  const input={hook_event_name:'Stop',session_id:'s',prompt_id:'p',transcript_path:path,cwd:'D:\\projects\\app'};
  const options={silent:true,noPet:true,noNavigation:true};
  await Promise.all([claudeHook(home,input,options),claudeHook(home,{...input,stop_hook_active:true},options)]);
  for(const event of ['StopFailure','SubagentStop','SessionStart','SessionEnd']) await claudeHook(home,{...input,hook_event_name:event},options);
  await claudeHook(home,{...input,prompt_id:undefined},options);
  assert.equal((await state(home)).total,1);
  assert.equal((await state(home)).records[0].toolName,'Claude Code');
  await claudeHook(home,{...input,prompt_id:'next',transcript_path:undefined},options);
  assert.equal((await state(home)).total,2);
  assert.equal((await state(home)).records.find(r=>r.turnId==='next').tokens,null);
});
test('Harness observes only live successful root turns, isolates sessions, sums usage without cache double counting', async()=>{
  const home=await temp();
  const observe=createHarnessObserver(e=>publishCompletion(home,e,{silent:true}),s=>s.title,s=>!s.isChild);
  const session={id:'s',header:{cwd:'/work/app',parentSession:'fork-origin'},title:'完成接口'};
  const other={id:'other',header:{}};
  const emit=(s,type,data,seq=1)=>observe(s,{type,data,seq});
  emit(session,'turn/start',{turn:1});emit(other,'turn/start',{turn:1});
  emit(session,'assistant/message',{turn:1,usage:{totalTokens:300,cacheReadTokens:200}},2);
  emit(session,'assistant/message',{turn:1,usage:{totalTokens:300}},2);
  emit(session,'assistant/attempt',{turn:1,usage:{totalTokens:10}},3);
  await emit(session,'turn/end',{turn:1,reason:{kind:'completed'}},4);
  await emit(session,'turn/end',{turn:1,reason:{kind:'completed'}},4);
  emit(other,'assistant/message',{turn:1},2);
  await emit(other,'turn/end',{turn:1,reason:{kind:'completed'}},3);
  for(const kind of ['aborted','error','blocked','max-tokens','forked']) {
    emit(session,'turn/start',{turn:2}); emit(session,'assistant/message',{turn:2,usage:{totalTokens:20}},5);
    await emit(session,'turn/end',{turn:2,reason:{kind}},6);
  }
  const child={id:'child',header:{parentSession:'s'},isChild:true};
  emit(child,'turn/start',{turn:1});emit(child,'assistant/message',{turn:1,usage:{totalTokens:20}},2);await emit(child,'turn/end',{turn:1,reason:{kind:'completed'}},3);
  const result=await state(home); assert.equal(result.total,2);
  assert.equal(result.records.find(r=>r.sessionId==='s').tokens,310);
  assert.equal(result.records.find(r=>r.sessionId==='other').tokens,null);
});
