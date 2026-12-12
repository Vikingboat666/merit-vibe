import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {commitRecord,eventKey,readJson,setSettings} from '../plugins/merit-vibe/lib/core.mjs';

// Exercise the real detached process with persisted unread messages, never user data.
const plugin=resolve(process.argv[2]||'plugins/merit-vibe');
const {startPet,stopPet}=await import(pathToFileURL(join(plugin,'lib/pet.mjs')));
await mkdir('.runtime',{recursive:true});
const home=await mkdtemp(resolve('.runtime/pet-startup-'));
const records=[1,2].map(n=>({id:eventKey('startup',String(n)),source:'codex',toolName:'Codex',
  sessionId:`startup-${n}`,title:`Startup check ${n}`,status:'completed',
  completedAt:new Date().toISOString(),tokens:n*1000,merit:1}));
for(const record of records)await commitRecord(home,record);
await writeFile(join(home,'pet-inbox.json'),JSON.stringify(records));
const status=()=>readJson(join(home,'pet-status.json'));
try{
  for(let round=1;round<=2;round++){
    await setSettings(home,{enabled:true,pet:true});
    await startPet(home);
    const first=await status();
    assert.ok(first?.visible,'Restored pet must be visible');
    for(let sample=0;sample<10;sample++){
      await delay(1000);
      const error=await readJson(join(home,'pet-error.json'));
      assert.equal(error,null,`Restored pet crashed: ${error?.error}`);
      const current=await status();
      assert.ok(current?.visible,'Restored pet disappeared');
      assert.equal(current.pid,first.pid,'Pet must retain the same process');
      assert.ok(Date.now()-Date.parse(current.heartbeat)<3000,'Heartbeat stopped');
      assert.equal(current.total,2,'Startup must preserve merit');
      assert.equal(current.unread,2,'Both unread messages must survive');
      assert.equal(current.strikes,0,'Startup must not replay old strikes');
      assert.equal(current.gainVisible,false,'Startup must not replay old merit text');
    }
    await startPet(home);
    assert.equal((await status()).pid,first.pid,'Repeated start must reuse the pet');
    await stopPet(home);
    for(let n=0;n<30&&await status();n++)await delay(100);
    assert.equal(await status(),null,'Pet should stop cleanly');
    console.log(`Round ${round}: stable heartbeat, two unread messages, single instance, no replay.`);
  }
}catch(error){
  let native=null;
  try{native=JSON.parse((await readFile(join(home,'pet-error.json'),'utf8')).replace(/^\uFEFF/,''));}catch{}
  console.error(JSON.stringify({plugin,home,error:error.message,native}));
  process.exitCode=1;
}finally{
  await stopPet(home);
}
