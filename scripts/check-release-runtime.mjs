import assert from 'node:assert/strict';
import {readFile,writeFile,mkdtemp,readdir} from 'node:fs/promises';
import {join,resolve,dirname} from 'node:path';
import {execFile,spawn} from 'node:child_process';
import {promisify} from 'node:util';
import {setTimeout as delay} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {locateWorkBuddy} from '../plugins/merit-vibe/lib/host-paths.mjs';
import {setSettings,state,readJson} from '../plugins/merit-vibe/lib/core.mjs';

const run=promisify(execFile),{root}=JSON.parse(await readFile('.runtime/release-git-current.json','utf8'));
const installation=JSON.parse(await readFile(join(root,'acceptance.json'),'utf8'));
assert.ok(Object.values(installation.hosts).every(host=>installation.archive?host.installedVersion==='0.6.0':host.updatedVersion==='0.6.1'));
const home=await mkdtemp(join(root,'merit-'));
const report={root,home,fixtureEvents:true,checks:[],status:'running'};
const save=()=>writeFile(join(root,'runtime-acceptance.json'),JSON.stringify(report,null,2));
const clients={};
for(const [name,host] of Object.entries(installation.hosts))clients[name]=join(host.updatedPath??host.installPath,'bin/merit-vibe.mjs');
await setSettings(home,{enabled:true,pet:false,sound:Boolean(installation.archive),volume:0.15});
async function cli(path,args,input) {
  const child=spawn(process.execPath,[path,...args],{windowsHide:true,env:{...process.env,MERIT_VIBE_HOME:home,CODEX_HOME:installation.hosts.codex.config},stdio:['pipe','pipe','pipe']});
  let out='',err='';child.stdout.on('data',b=>out+=b);child.stderr.on('data',b=>err+=b);
  child.stdin.end(input===undefined?'':JSON.stringify(input));
  const code=await new Promise((res,rej)=>{child.once('error',rej);child.once('exit',res)});
  assert.equal(code,0,err);assert.equal(err,'');return out;
}
async function until(check) {for(let n=0;n<100;n++){const result=await check();if(result)return result;await delay(100);}throw Error('Runtime acceptance timed out');}
const status=()=>readJson(join(home,'pet-status.json'));
async function finishTask(name,action,event,expectedTotal){
  const source=name==='claude'?'claude-code':name;
  let sample;
  const strike=until(async()=>{
    sample=await status();
    return sample?.total===expectedTotal&&sample.strikes===expectedTotal&&sample.lastStrikeSource===source;
  }).catch(error=>{
    throw new Error(`${name} strike not observed: ${JSON.stringify({total:sample?.total,strikes:sample?.strikes,source:sample?.lastStrikeSource,fullScreenHidden:sample?.fullScreenHidden})}`,{cause:error});
  });
  const [result]=await Promise.all([cli(clients[name],[action],event),strike]);
  assert.equal(result.trim(),'{}');
  assert.equal(await readJson(join(home,'diagnostic.json')),null);
}
let sharedCli;
try {
  await cli(clients.codex,['pet']);const initial=await status();assert.ok(initial?.trayVisible);
  const runtimes=(await readdir(join(home,'runtime'))).filter(name=>!name.startsWith('.'));
  assert.equal(runtimes.length,1);sharedCli=join(home,'runtime',runtimes[0],'bin/merit-vibe.mjs');
  assert.ok(initial.visible);
  assert.equal(initial.total,0);
  const codexLog=join(root,'codex-fixture.jsonl'),turn='release-turn';
  const codexSession='11111111-1111-4111-8111-111111111111';
  await writeFile(join(installation.hosts.codex.config,'session_index.jsonl'),JSON.stringify({id:codexSession,thread_name:'验收专用 Codex 任务'})+'\n');
  await writeFile(codexLog,[
    {type:'event_msg',payload:{type:'task_started',turn_id:turn}},
    {type:'event_msg',payload:{type:'token_count',info:{total_token_usage:{total_tokens:100},last_token_usage:{total_tokens:100}}}},
    {type:'event_msg',payload:{type:'task_complete',turn_id:turn}}
  ].map(JSON.stringify).join('\n'));
  const codex={hook_event_name:'Stop',session_id:codexSession,turn_id:turn,transcript_path:codexLog,cwd:root};
  await finishTask('codex','hook',codex,1);
  const claudeLog=join(root,'claude-fixture.jsonl'),claudeSession='release-claude';
  await writeFile(claudeLog,[
    {type:'custom-title',sessionId:claudeSession,customTitle:'验收专用 Claude 任务'},
    {type:'user',sessionId:claudeSession,promptId:'release-prompt'},
    {type:'assistant',sessionId:claudeSession,message:{id:'reply',stop_reason:'end_turn',usage:{input_tokens:20,output_tokens:10}}}
  ].map(JSON.stringify).join('\n'));
  const claude={hook_event_name:'Stop',session_id:claudeSession,prompt_id:'release-prompt',transcript_path:claudeLog,cwd:root};
  await finishTask('claude','hook-claude',claude,2);
  const wbLog=join(root,'workbuddy-fixture.jsonl'),wbSession='33333333-3333-4333-8333-333333333333',generation='0123456789abcdef0123456789abcdef';
  await writeFile(wbLog,[
    {type:'ai-title',sessionId:wbSession,aiTitle:'验收专用 WorkBuddy 任务'},
    {type:'message',role:'user',sessionId:wbSession,providerData:{conversationRequestId:generation,startsNewUserRequest:true}},
    {type:'message',role:'assistant',status:'completed',sessionId:wbSession,providerData:{messageId:'reply',conversationRequestId:generation,usage:{totalTokens:70}}}
  ].map(JSON.stringify).join('\n'));
  const wb={hook_event_name:'FinalStop',session_id:wbSession,generation_id:generation,final_stop_reason:'completed',transcript_path:wbLog,cwd:root};
  await finishTask('workbuddy','hook-workbuddy',wb,3);
  assert.equal((await state(home)).total,3);
  await cli(clients.codex,['hook'],codex);await cli(clients.claude,['hook-claude'],claude);await cli(clients.workbuddy,['hook-workbuddy'],wb);
  await delay(300);assert.equal((await state(home)).total,3);
  await until(async()=>{const s=await status();return s?.total===3&&s.unread===3});
  report.checks.push('Installed Codex/Claude/WorkBuddy completion fixtures each added one merit and triggered one native strike.');
  for(const name of ['claude','workbuddy']){
    const {startPet}=await import(pathToFileURL(join(dirname(clients[name]),'../lib/pet.mjs')));
    await startPet(home);assert.equal((await status()).pid,initial.pid);
  }
  report.checks.push('All installed host copies reuse the same native pet PID.');
  const codexEnv={...process.env,CODEX_HOME:installation.hosts.codex.config};
  await run('codex',['plugin','remove','merit-vibe@merit-vibe','--json'],{windowsHide:true,env:codexEnv,timeout:20000});
  assert.equal((await status()).pid,initial.pid);await cli(sharedCli,['pet-hide']);
  await cli(sharedCli,['status']);
  report.checks.push('Removing the launching host leaves the shared pet and its control runtime usable.');
  await cli(clients.workbuddy,['pet-stop']);assert.equal(await status(),null);assert.equal((await state(home)).total,3);
  await cli(clients.claude,['pet']);const reopened=await status();assert.ok(reopened.pid!==initial.pid);assert.equal(reopened.unread,3);assert.equal(reopened.strikes,0);
  await cli(clients.claude,['pet-hide']);
  const wbHost=await locateWorkBuddy({configDir:installation.hosts.workbuddy.config});
  await run(wbHost.file,[...wbHost.prefix,'plugin','uninstall','merit-vibe@merit-vibe'],{windowsHide:true,env:{...process.env,...wbHost.env},timeout:30000});
  await run('claude',['plugin','uninstall','merit-vibe@merit-vibe'],{windowsHide:true,env:{...process.env,CLAUDE_CONFIG_DIR:installation.hosts.claude.config},timeout:20000});
  assert.equal((await status()).pid,reopened.pid);
  await cli(sharedCli,['pet-stop']);assert.equal(await status(),null);assert.equal((await state(home)).total,3);
  report.checks.push('After uninstalling all three host plugins, the shared Exit action still works and merit/unread are retained.');
  report.status='passed';await save();console.log(JSON.stringify({root,checks:report.checks,status:report.status}));
}catch(error){report.status='failed';report.error=error.message;await save();console.error(JSON.stringify({root,error:error.message.slice(0,1800)}));process.exitCode=1;}
finally{if(sharedCli)await cli(sharedCli,['pet-stop']).catch(()=>{});}
