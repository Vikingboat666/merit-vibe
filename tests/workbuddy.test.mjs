import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {inspectWorkBuddy,workbuddyHook} from '../plugins/merit-vibe/lib/adapters/workbuddy.mjs';
import {state} from '../plugins/merit-vibe/lib/core.mjs';
const session='44444444-4444-4444-8444-444444444444',generation='0123456789abcdef0123456789abcdef';
async function fixture(){await mkdir('.runtime/tests',{recursive:true});const home=await mkdtemp(resolve('.runtime/tests/workbuddy-'));return{home,path:join(home,'transcript.jsonl')};}
const user=(request=generation)=>({type:'message',id:'user',role:'user',sessionId:session,content:'private prompt',providerData:{conversationRequestId:request,startsNewUserRequest:true}});
const response=(id,total,request=generation)=>({type:'message',role:'assistant',sessionId:session,status:'completed',content:'private answer',providerData:{conversationRequestId:request,messageId:id,usage:{totalTokens:total,inputTokensDetails:[{cached_tokens:999}],outputTokensDetails:[{reasoning_tokens:888}]}}});
test('WorkBuddy uses real title and sums unique response totals only in this generation',async()=>{
  const{home,path}=await fixture();const rows=[user('old'),response('old',9999,'old'),user(),{type:'ai-title',sessionId:session,aiTitle:'完成接口验收'},response('one',100),response('one',100),response('two',200)];
  await writeFile(path,rows.map(JSON.stringify).join('\n'));
  assert.deepEqual(await inspectWorkBuddy(path,session,generation),{title:'完成接口验收',tokens:300,hasResponse:true});
  const input={hook_event_name:'FinalStop',session_id:session,generation_id:generation,final_stop_reason:'completed',transcript_path:path,cwd:'D:\\projects\\my-app'};
  const options={silent:true,noPet:true};
  await Promise.all([workbuddyHook(home,input,options),workbuddyHook(home,input,options)]);
  const result=await state(home);assert.equal(result.total,1);assert.equal(result.records[0].tokens,300);assert.equal(result.records[0].source,'workbuddy');assert.equal(result.records[0].toolName,'WorkBuddy');
  assert.equal(JSON.stringify(result.records).includes('private'),false);assert.equal(result.records[0].projectName,'my-app');
});
test('WorkBuddy only awards final successful root generations, never intermediate Stop, child, failure, cancel or incomplete identity',async()=>{
  const{home}=await fixture(),base={session_id:session,generation_id:generation,final_stop_reason:'completed'};
  const ignored=[{hook_event_name:'Stop'},{hook_event_name:'SubagentStop'},{hook_event_name:'StopFailure'},{hook_event_name:'SessionStart'},{hook_event_name:'SessionEnd'},
    {hook_event_name:'FinalStop',final_stop_reason:'cancelled'},{hook_event_name:'FinalStop',final_stop_reason:'error'},
    {hook_event_name:'FinalStop',agent_id:'child'},{hook_event_name:'FinalStop',is_truncation_recovery:true},
    {hook_event_name:'FinalStop',generation_id:undefined},{hook_event_name:'FinalStop',session_id:'not-a-real-session'}];
  for(const change of ignored)assert.equal(await workbuddyHook(home,{...base,...change},{silent:true,noPet:true}),false);
  assert.equal((await state(home)).total,0);
  assert.equal(await workbuddyHook(home,{...base,hook_event_name:'FinalStop'},{silent:true,noPet:true}),true);
  assert.equal((await state(home)).records[0].tokens,null);
});
test('WorkBuddy missing, malformed or unrelated usage stays unknown; host custom title overrides generated title',async()=>{
  const{path}=await fixture();
  await writeFile(path,[user(),{type:'ai-title',sessionId:session,aiTitle:'AI 标题'},{type:'custom-title',sessionId:session,customTitle:'用户标题'},response('one',undefined)].map(JSON.stringify).join('\n'));
  assert.deepEqual(await inspectWorkBuddy(path,session,generation),{title:'用户标题',tokens:null,hasResponse:true});
  await writeFile(path,[user('other'),response('one',50,'other')].map(JSON.stringify).join('\n'));
  assert.equal((await inspectWorkBuddy(path,session,generation)).tokens,null);
  await writeFile(path,[user(),response('one',50),'malformed'].map(r=>typeof r==='string'?r:JSON.stringify(r)).join('\n'));
  assert.equal((await inspectWorkBuddy(path,session,generation)).tokens,null);
});
