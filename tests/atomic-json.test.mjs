import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readdir,readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {atomicJson} from '../plugins/merit-vibe/lib/core.mjs';
await mkdir(resolve('.runtime'),{recursive:true});

test('a failed atomic replacement preserves the destination and removes its temporary file',async()=>{
  const home=await mkdtemp(resolve('.runtime/merit-atomic-'));
  const file=join(home,'status.json');
  await mkdir(file);
  await writeFile(join(file,'keep'),'preserved');
  await assert.rejects(atomicJson(file,{sequence:1}));
  assert.equal(await readFile(join(file,'keep'),'utf8'),'preserved');
  assert.deepEqual(await readdir(home),['status.json']);
});

test('a Windows reader briefly holding a JSON file does not lose the next snapshot',{skip:process.platform!=='win32'},async()=>{
  const home=await mkdtemp(resolve('.runtime/merit-reader-'));
  const file=join(home,'status.json');
  await atomicJson(file,{sequence:1});
  const child=spawn('powershell.exe',['-NoProfile','-NonInteractive','-Command',
    "$stream=[IO.File]::Open($env:MERIT_LOCK_FILE,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read); try { [Console]::WriteLine('locked'); [Console]::Out.Flush(); Start-Sleep -Milliseconds 180 } finally { $stream.Dispose() }"
  ],{windowsHide:true,env:{...process.env,MERIT_LOCK_FILE:file}});
  const exited=once(child,'exit');
  const ready=await Promise.race([once(child.stdout,'data').then(b=>b[0].toString()),exited.then(()=>{throw Error('Reader exited before locking')})]);
  assert.match(ready,/locked/);
  try {
    await atomicJson(file,{sequence:2});
    assert.deepEqual(JSON.parse(await readFile(file,'utf8')),{sequence:2});
    assert.deepEqual(await readdir(home),['status.json']);
  }finally{await exited;}
});
