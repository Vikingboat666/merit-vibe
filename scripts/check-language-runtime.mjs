import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {setTimeout as delay} from 'node:timers/promises';
import {buildRelease} from './build-release.mjs';
import {commitRecord,readJson,state} from '../plugins/merit-vibe/lib/core.mjs';
import {catalogs} from '../plugins/merit-vibe/lib/i18n.mjs';

const run=promisify(execFile);
await mkdir('.runtime',{recursive:true});
const root=await mkdtemp(resolve(".runtime/language 中文 ' ")),release=await buildRelease(join(root,'release'));
const home=join(root,'data'),cli=join(release.plugin,'bin/merit-vibe.mjs'),dshCli=join(release.dsh,'bin/merit-vibe.mjs');
const report={root,status:'running',samples:[],checks:[]};
await writeFile('.runtime/language-runtime-current.json',JSON.stringify({root}));
const command=async(entry,args)=>{
  const result=await run(process.execPath,[entry,...args],{windowsHide:true,env:{...process.env,MERIT_VIBE_HOME:home},timeout:20000});
  return result.stdout;
};
const until=async(check,label)=>{const deadline=Date.now()+7000;while(Date.now()<deadline){const value=await check();if(value)return value;await delay(100);}throw Error('Timeout: '+label);};
try{
  const record={id:'b'.repeat(64),source:'codex',sessionId:'retained',turnId:'retained',title:'Retained user title',tokens:null,status:'completed',completedAt:new Date().toISOString(),merit:1};
  await commitRecord(home,record);
  const file=join(home,'records',record.id+'.json'),savedRecord=await readFile(file,'utf8');
  await command(cli,['language','en']);
  await command(cli,['pet']);
  const initial=await readJson(join(home,'pet-status.json'));
  assert.equal(initial.language,'en');assert.equal(initial.total,1);
  for(const [index,language] of ['zh-Hans','zh-Hant','ja','ko','en'].entries()){
    const output=await command(index%2?dshCli:cli,['language',language]);
    assert.ok(output.includes(catalogs[language]['language.name']));
    const status=await until(async()=>{const s=await readJson(join(home,'pet-status.json'));return s?.language===language&&s.languagePreference===language?s:null;},language);
    assert.equal(status.pid,initial.pid);assert.equal(status.total,1);
    report.samples.push({language,pid:status.pid,total:status.total});
  }
  await command(dshCli,['language','auto']);
  await until(async()=>{const s=await readJson(join(home,'pet-status.json'));return s?.languagePreference==='auto';},'automatic preference');
  await command(cli,['language','ja']);
  await until(async()=>(await readJson(join(home,'pet-status.json')))?.language==='ja','Japanese before restart');
  await command(cli,['pet-stop']);
  await until(async()=>!await readJson(join(home,'pet-status.json')),'exit');
  await command(cli,['pet']);
  const restarted=await readJson(join(home,'pet-status.json'));
  assert.equal(restarted.language,'ja');assert.notEqual(restarted.pid,initial.pid);
  assert.equal(restarted.total,1);assert.equal(restarted.unread,0);assert.equal(restarted.strikes,0);
  assert.equal(await readFile(file,'utf8'),savedRecord);
  assert.equal((await state(home)).settings.language,'ja');
  report.checks.push('Relocated market and DSH bundle share one language preference and native pet.','Five language commands update the same running PID.','Automatic system preference is accepted.','Japanese survives exit and reopen without replay or data changes.');
  report.status='passed';
}catch(error){report.status='failed';report.error=error.stack;throw error;}
finally{
  await command(cli,['pet-stop']).catch(()=>{});
  await writeFile(join(root,'acceptance.json'),JSON.stringify(report,null,2));
}
console.log(JSON.stringify(report));
