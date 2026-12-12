import {createReadStream} from 'node:fs';
import {createInterface} from 'node:readline';
import {join,basename,win32} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {prepare,settings,atomicJson} from '../core.mjs';
import {publishCompletion} from '../events.mjs';
import {startPet} from '../pet.mjs';

const uuid = value => typeof value==='string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
const generation = value => typeof value==='string' && /^(?:[a-f0-9]{32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i.test(value);

// WorkBuddy 5.8.2: generation_id is the host's conversationRequestId.
// Host totals include cached/reasoning subsets. Only sum unique model responses.
export async function inspectWorkBuddy(path,sessionId,generationId) {
  const empty={title:'',tokens:null,hasResponse:false};
  if (!path) return empty;
  const stream=createReadStream(path,{encoding:'utf8'});
  let title='',customTitle='',foundUser=false,invalid=false,hasResponse=false;
  const responses=new Map();
  try {
    for await(const line of createInterface({input:stream,crlfDelay:Infinity})) {
      if(!line.trim())continue;
      let row;try{row=JSON.parse(line);}catch{invalid=true;continue;}
      if(row.sessionId!==sessionId)continue;
      if(row.type==='ai-title'&&typeof row.aiTitle==='string')title=row.aiTitle;
      if(row.type==='custom-title'&&typeof row.customTitle==='string')customTitle=row.customTitle;
      if(row.type!=='message'||row.providerData?.conversationRequestId!==generationId)continue;
      if(row.role==='user'&&row.providerData?.startsNewUserRequest===true)foundUser=true;
      if(row.role!=='assistant'||row.status!=='completed')continue;
      hasResponse=true;
      const id=row.providerData?.messageId;
      if(typeof id!=='string'||!id){invalid=true;continue;}
      const total=row.providerData?.usage?.totalTokens??row.message?.usage?.total_tokens;
      responses.set(id,Number.isSafeInteger(total)&&total>=0?total:null);
    }
  }catch{invalid=true;}finally{stream.destroy();}
  const total=[...responses.values()].reduce((sum,n)=>sum+(n??0),0);
  const known=foundUser&&hasResponse&&!invalid&&responses.size>0&&[...responses.values()].every(n=>n!==null)&&Number.isSafeInteger(total);
  return {title:customTitle||title,tokens:known?total:null,hasResponse};
}

export async function workbuddyHook(home,input,options={}) {
  await prepare(home);
  // Concurrent hook processes can briefly lock this optional Windows status file.
  // Diagnostics must never turn a committed completion into a failed hook.
  const report=async outcome=>atomicJson(join(home,'workbuddy-status.json'),{
    adapterVersion:'0.1.0',at:new Date().toISOString(),event:input.hook_event_name,
    sessionId:uuid(input.session_id)?input.session_id:null,
    generationId:generation(input.generation_id)?input.generation_id:null,
    hostVersion:typeof input.version==='string'?input.version.slice(0,80):null,outcome
  }).catch(()=>{});
  if(input.hook_event_name==='UserPromptSubmit') {
    if(!input.is_internal_continuation&&!options.noPet&&process.platform==='win32'&&(await settings(home)).pet) {
      try{await startPet(home);}catch{}
    }
    await report('observed');return false;
  }
  if(input.hook_event_name!=='FinalStop'||input.final_stop_reason!=='completed'||input.agent_id||input.is_truncation_recovery
    ||!uuid(input.session_id)||!generation(input.generation_id)) {
    await report('ignored');return false;
  }
  const completedAt=new Date().toISOString();
  let info=await inspectWorkBuddy(input.transcript_path,input.session_id,input.generation_id);
  const deadline=Date.now()+1200;
  while(input.transcript_path&&info.tokens===null&&Date.now()<deadline) {
    await delay(100);info=await inspectWorkBuddy(input.transcript_path,input.session_id,input.generation_id);
  }
  const cwd=typeof input.cwd==='string'?input.cwd.replace(/[\\/]+$/,''):'';
  const delivered=await publishCompletion(home,{
    source:'workbuddy',toolName:'WorkBuddy',sessionId:input.session_id,turnId:input.generation_id,
    status:'completed',completedAt,title:info.title,
    projectName:cwd.includes('\\')?win32.basename(cwd):basename(cwd),tokens:info.tokens,
    usageSource:info.tokens===null?'unavailable':'workbuddy-generation-response-totals'
  },options);
  await report(delivered?'delivered':'duplicate');return delivered;
}
