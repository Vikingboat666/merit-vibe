import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { setSettings, settings, state, commitRecord } from '../plugins/merit-vibe/lib/core.mjs';
import { publishCompletion, normalizeEvent } from '../plugins/merit-vibe/lib/events.mjs';
import { stopPet } from '../plugins/merit-vibe/lib/pet.mjs';
import { createManagementTool, installManagement } from '../plugins/merit-vibe/adapters/dsh-management.mjs';

const event = (source, turnId) => ({source, sessionId:'lifecycle-session',turnId,status:'completed',completedAt:new Date().toISOString(),tokens:100});
async function home() { await mkdir('.runtime/tests',{recursive:true}); return mkdtemp(resolve('.runtime/tests/lifecycle-')); }

test('exit pauses all tools, retains history and sound preference; reopening never backfills paused events', async () => {
  const dir=await home();
  await setSettings(dir,{pet:true,sound:true});
  assert.equal(await publishCompletion(dir,event('codex','before'),{silent:true}),true);
  await stopPet(dir);
  assert.equal((await settings(dir)).enabled,false);
  assert.equal((await settings(dir)).sound,true,'exit must preserve the preferred volume/sound setting');
  const paused=['codex','claude-code','workbuddy','deepseek-harness'].map(source=>event(source,'paused'));
  for(const item of paused) assert.equal(await publishCompletion(dir,item),false);
  assert.equal((await state(dir)).total,1);
  await delay(3);
  await setSettings(dir,{enabled:true,pet:true});
  for(const item of paused) {
    assert.equal(await publishCompletion(dir,item,{silent:true}),false);
    assert.equal(await publishCompletion(dir,{...item,completedAt:new Date().toISOString()},{silent:true}),false,'new timestamp must not turn a replay into a new task');
  }
  const delayed=event('codex','delayed');
  delayed.completedAt=paused[0].completedAt;
  assert.equal(await publishCompletion(dir,delayed,{silent:true}),false,'late delivery from before reopening must not backfill');
  await delay(3);
  for(const source of ['codex','claude-code','workbuddy','deepseek-harness']) assert.equal(await publishCompletion(dir,event(source,'resumed'),{silent:true}),true);
  assert.equal((await state(dir)).total,5);
});

test('concurrent lifecycle and sound settings do not overwrite each other', async () => {
  const dir=await home();
  await Promise.all([setSettings(dir,{sound:false}),setSettings(dir,{pet:false,enabled:false}),setSettings(dir,{volume:0.3})]);
  const config=await settings(dir);
  assert.equal(config.enabled,false); assert.equal(config.sound,false); assert.equal(config.volume,0.3);
  const results=await Promise.all(Array.from({length:6},(_,i)=>publishCompletion(dir,event('codex',String(i)),{silent:true})));
  assert.deepEqual(results,Array(6).fill(false));
  assert.equal((await state(dir)).total,0);
});

test('DSH management registers through host tool scope, validates actions and shares global exit state', async () => {
  const dir=await home();let registered;
  await setSettings(dir,{language:'zh-Hans'});
  installManagement({inject(dependencies,callback){assert.deepEqual(dependencies,['tools']);callback({tools:{register(tool){registered=tool;}}});}},dir);
  assert.equal(registered.name,'merit_vibe_control');
  assert.equal(registered.parameters.additionalProperties,false);
  await assert.rejects(registered.execute({action:'run',command:'evil'}));
  assert.match(await registered.execute({action:'status'}),/总功德 0/);
  await registered.execute({action:'exit'});
  assert.equal((await settings(dir)).enabled,false);
  await registered.execute({action:'unmute'});
  assert.equal((await settings(dir)).enabled,false,'changing sound must not reopen an exited pet');
  assert.equal(createManagementTool(dir).output.render({},'result')[0].text,'result');
});

test('already-loaded legacy adapters cannot award completions from a paused interval', async () => {
  const dir=await home();
  await publishCompletion(dir,event('deepseek-harness','history'),{silent:true});
  await stopPet(dir);await delay(3);
  // Emulate the old in-memory DSH writer while its ongoing tasks finish.
  await commitRecord(dir,normalizeEvent(event('deepseek-harness','legacy-paused')));
  assert.equal((await state(dir)).total,1);
  await delay(3);await setSettings(dir,{enabled:true,pet:true});
  assert.equal((await state(dir)).total,1,'reopening must keep legacy paused records excluded');
  await delay(3);await publishCompletion(dir,event('deepseek-harness','new'),{silent:true});
  assert.equal((await state(dir)).total,2);
  await stopPet(dir);await delay(3);
  await commitRecord(dir,normalizeEvent(event('workbuddy','second-pause')));
  await delay(3);await setSettings(dir,{enabled:true,pet:true});
  assert.equal((await state(dir)).total,2,'more than one pause must remain excluded');
});
