// Run with the installed DSH Electron/Node runtime, against an isolated profile.
import {dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {randomUUID} from 'node:crypto';
const installed=resolve(process.argv[2]);
const base=join(dirname(process.execPath),'resources/app.asar/dsh/node_modules/@deepseek-ai');
const {Context}=await import(pathToFileURL(join(base,'cordis/lib/index.js')));
const {default:SessionStore}=await import(pathToFileURL(join(base,'dsh-session/lib/index.js')));
const {default:SessionProjections}=await import(pathToFileURL(join(base,'dsh-session-projection/lib/index.js')));
const {default:AgentRegistry}=await import(pathToFileURL(join(base,'dsh-agent/lib/index.js')));
const {default:ToolsService}=await import(pathToFileURL(join(base,'dsh-tools/lib/index.js')));
const completion=await import(pathToFileURL(join(installed,'adapters/deepseek-harness.mjs')));
const management=await import(pathToFileURL(join(installed,'adapters/dsh-management-entry.mjs')));
const {state,readJson}=await import(pathToFileURL(join(installed,'lib/core.mjs')));
const {translator,languages}=await import(pathToFileURL(join(installed,'lib/i18n.mjs')));
const home=process.env.MERIT_VIBE_HOME,ctx=new Context();
const before=(await state(home)).total;
ctx.reflect.provide('systemPrompt',{tools(){}});
try {
  ctx.plugin(ToolsService);ctx.plugin(SessionStore);ctx.plugin(SessionProjections);ctx.plugin(AgentRegistry);
  const modernRegistry=typeof AgentRegistry.prototype.roots!=='function';
  if(modernRegistry){
    const {default:Subagents}=await import(pathToFileURL(join(base,'dsh-subagent/lib/index.js')));
    // Ownership checks do not perform filesystem work or start a subagent provider.
    ctx.reflect.provide('workingDirectory',{});
    await ctx.plugin(Subagents);
  }
  ctx.plugin(completion);ctx.plugin(management);await delay(100);
  const tool=ctx.get('tools').get('merit_vibe_control');assert.ok(tool);
  await tool.execute({action:'open'});
  assert.equal((await readJson(join(home,'pet-status.json')))?.visible,true);
  const session=ctx.get('sessions').create('release-native-acceptance-'+randomUUID());
  assert.ok(ctx.get('agents'),'The installed SDK must activate the real agent registry');
  const agent={id:session.id,session,ctx};
  await ctx.get('agents').register(agent);
  function complete(target){
    target.append('turn/start',{turn:1});
    target.append('assistant/attempt',{turn:1,usage:{totalTokens:120}});
    target.append('turn/end',{turn:1,reason:{kind:'completed'}});
  }
  if(modernRegistry){
    assert.equal(ctx.get('subagents').rootOf(agent),agent);
    const child=ctx.get('sessions').create('release-delegate-'+randomUUID(),{meta:{origin:'subagent'}});
    const delegate={id:child.id,session:child,ctx};
    await ctx.get('agents').register(delegate);
    assert.throws(()=>ctx.get('subagents').rootOf(delegate),{code:'UNAUTHORIZED'});
    complete(child);
  }
  complete(session);
  let gainVisible=false;
  for(let n=0;n<75;n++){
    const pet=await readJson(join(home,'pet-status.json'));
    gainVisible ||= pet?.gainVisible && pet.strikes===1 && pet.lastStrikeSource==='deepseek-harness';
    const diagnostics=await readJson(join(home,'dsh-status.json'));
    if(gainVisible&&diagnostics?.delivered===1)break;
    await delay(100);
  }
  assert.equal((await state(home)).total,before+1);
  assert.ok(gainVisible,'A completed root turn should produce native strike feedback');
  assert.equal(await readJson(join(home,'diagnostic.json')),null);
  const diagnostics=await readJson(join(home,'dsh-status.json'));
  assert.equal(diagnostics.lastError,null);
  assert.equal(diagnostics.rootStarts,1);
  assert.equal(diagnostics.delivered,1);
  await tool.execute({action:'hide'});
  for(const language of languages){
    await tool.execute({action:'language',language});
    const t=await translator(home);
    assert.ok((await tool.execute({action:'status'})).toLowerCase().includes(t('merit.word').toLowerCase()));
  }
  await tool.execute({action:'language',language:'auto'});
  console.log(JSON.stringify({installedBundle:true,nativeSessionEvents:true,nativeManagementTool:true,modernRegistry,detachedDelegateIgnored:modernRegistry,total:(await state(home)).total}));
}finally{await ctx.fiber.dispose();}
