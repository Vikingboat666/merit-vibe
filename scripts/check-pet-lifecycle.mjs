import assert from 'node:assert/strict';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { commitRecord, eventKey, readJson, settings, state } from '../plugins/merit-vibe/lib/core.mjs';
import { publishCompletion, normalizeEvent } from '../plugins/merit-vibe/lib/events.mjs';
import { startPet, stopPet } from '../plugins/merit-vibe/lib/pet.mjs';

await mkdir('.runtime',{recursive:true});
const home=await mkdtemp(resolve(".runtime/pet-lifecycle 中文 ' "));
const cli=resolve('plugins/merit-vibe/bin/merit-vibe.mjs');
async function command(action) {
  const child=spawn(process.execPath,[cli,action],{windowsHide:true,env:{...process.env,MERIT_VIBE_HOME:home}});
  let out='',err='';child.stdout.on('data',b=>out+=b);child.stderr.on('data',b=>err+=b);
  const code=await new Promise((res,rej)=>{child.once('error',rej);child.once('exit',res)});
  assert.equal(code,0,err);return out;
}
async function until(test) {
  for(let n=0;n<65;n++){const result=await test();if(result)return result;await delay(100);}
  throw new Error('Pet lifecycle condition timed out');
}
const status=()=>readJson(join(home,'pet-status.json'));
const original={id:eventKey('lifecycle','history'),source:'codex',toolName:'Codex',sessionId:'history',title:'保留的历史提醒',status:'completed',tokens:100,merit:1,completedAt:new Date().toISOString()};
await commitRecord(home,original);await writeFile(join(home,'pet-inbox.json'),JSON.stringify([original]));
const report={home,checks:[]};
try {
  await command('pet');const first=await status();
  await delay(2500);
  assert.equal((await status()).pid,first.pid);assert.ok((await status()).trayVisible);
  report.checks.push('CLI exited; independent native pet remained alive');
  await command('pet-hide');
  assert.equal((await status()).visible,false);assert.equal((await status()).trayVisible,true);
  await startPet(home);assert.equal((await status()).visible,false,'automatic task startup must not undo manual hiding');
  const completed={source:'deepseek-harness',sessionId:'hidden-task',turnId:'one',title:'收起时完成',status:'completed',tokens:100,completedAt:new Date().toISOString()};
  assert.equal(await publishCompletion(home,completed,{silent:true}),true);
  await until(async()=>{const s=await status();return s?.total===2&&s.unread===2&&s.strikes===1});
  report.checks.push('hidden mode retained tray, heartbeat, new merit and unread tracking');
  await command('pet');assert.equal((await status()).pid,first.pid);assert.equal((await status()).visible,true);
  await command('pet-stop');await until(async()=>(await status())===null);
  assert.equal((await settings(home)).enabled,false);
  await startPet(home);assert.equal(await status(),null,'automatic startup must not undo explicit exit');
  const paused={...completed,turnId:'paused',completedAt:new Date().toISOString()};
  assert.equal(await publishCompletion(home,paused),false);assert.equal((await state(home)).total,2);
  await commitRecord(home,normalizeEvent(paused));
  const legacyEnv={...process.env,MERIT_VIBE_WAV:join(home,'not-a-real-sound.wav')};delete legacyEnv.MERIT_VIBE_HOME;
  await promisify(execFile)('powershell.exe',['-NoProfile','-NonInteractive','-File',resolve('plugins/merit-vibe/scripts/play.ps1')],{windowsHide:true,env:legacyEnv,timeout:5000});
  await command('pet');const resumed=await status();
  assert.notEqual(resumed.pid,first.pid);assert.equal(resumed.unread,2);assert.equal(resumed.strikes,0);assert.equal(resumed.total,2,'native pet must exclude paused records written by an older host');
  assert.equal(await publishCompletion(home,{...paused,completedAt:new Date().toISOString()},{silent:true}),false);
  assert.equal((await state(home)).total,2);
  report.checks.push('exit paused delivery; reopen retained history and unread without replay or backfill');
  await writeFile(join(home,'acceptance.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify(report,null,2));
} finally {await stopPet(home);await until(async()=>(await status())===null);}
