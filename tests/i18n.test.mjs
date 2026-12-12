import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {catalogs,languages,normalizeLanguage,resolveLanguage,translate,translator} from '../plugins/merit-vibe/lib/i18n.mjs';
import {settings,setSettings,commitRecord,state} from '../plugins/merit-vibe/lib/core.mjs';
import {createManagementTool} from '../plugins/merit-vibe/adapters/dsh-management.mjs';

async function home(){
  await mkdir('.runtime',{recursive:true});
  return mkdtemp(resolve('.runtime/i18n-'));
}
test('five catalogs have complete keys and matching named placeholders',()=>{
  const keys=Object.keys(catalogs.en).sort();
  const placeholders=text=>[...text.matchAll(/\{(\w+)\}/g)].map(m=>m[1]).sort();
  assert.equal(languages.length,5);
  for(const language of languages){
    assert.deepEqual(Object.keys(catalogs[language]).sort(),keys,language);
    for(const key of keys){
      assert.ok(typeof catalogs[language][key]==='string'&&catalogs[language][key].trim(),language+' '+key);
      assert.deepEqual(placeholders(catalogs[language][key]),placeholders(catalogs.en[key]),language+' '+key);
    }
  }
});
test('locale aliases, Chinese scripts, system selection and explicit preference resolve predictably',()=>{
  for(const [input,expected] of Object.entries({'EN_us':'en','zh-CN':'zh-Hans','zh-SG':'zh-Hans','zh-TW':'zh-Hant','zh-HK':'zh-Hant','zh-Hant-HK':'zh-Hant','ja-JP':'ja','ko-KR':'ko'}))assert.equal(normalizeLanguage(input),expected);
  assert.equal(resolveLanguage('auto','ja-JP'),'ja');
  assert.equal(resolveLanguage('ko','zh-CN'),'ko');
  assert.equal(resolveLanguage('auto','fr-FR'),'en');
  assert.equal(resolveLanguage('unsupported','ja-JP'),'en');
  assert.equal(resolveLanguage(null,'zh-TW'),'zh-Hant');
});
test('missing translations fall back to English and interpolation preserves zero',()=>{
  const original=catalogs.ja['merit.today'];
  try{
    delete catalogs.ja['merit.today'];
    assert.equal(translate('ja','merit.today',{count:0}),"Today's merit 0");
  }finally{catalogs.ja['merit.today']=original;}
  assert.equal(translate('unknown','merit.gain',{count:1}),'Merit +1');
  assert.equal(translate('en','missing.key'),'missing.key');
  assert.equal(translate('en','merit.gain'),'Merit +{count}');
});
test('old settings migrate by default and language changes preserve merit and concurrent preferences',async()=>{
  const dir=await home();
  await writeFile(join(dir,'settings.json'),JSON.stringify({sound:false,volume:0.38,enabled:true}));
  assert.equal((await settings(dir)).language,'auto');
  const record={id:'a'.repeat(64),source:'codex',sessionId:'session',turnId:'turn',title:'任务名 日本語 한국어',tokens:null,status:'completed',completedAt:new Date().toISOString(),merit:1};
  await commitRecord(dir,record);
  const file=join(dir,'records',record.id+'.json'),before=await readFile(file,'utf8');
  await Promise.all([setSettings(dir,{language:'ko'}),setSettings(dir,{volume:0.2})]);
  assert.equal((await settings(dir)).language,'ko');
  assert.equal((await settings(dir)).volume,0.2);
  assert.equal((await settings(dir)).sound,false);
  assert.equal((await state(dir)).total,1);
  assert.equal(await readFile(file,'utf8'),before);
  const saved=await readFile(join(dir,'settings.json'),'utf8');
  await assert.rejects(setSettings(dir,{language:'unsupported'}));
  assert.equal(await readFile(join(dir,'settings.json'),'utf8'),saved);
});
test('shared CLI persists each language and rejects invalid values without changing saved data',async()=>{
  const dir=await home(),cli=resolve('plugins/merit-vibe/bin/merit-vibe.mjs'),run=promisify(execFile);
  for(const language of languages){
    const result=await run(process.execPath,[cli,'language',language],{windowsHide:true,env:{...process.env,MERIT_VIBE_HOME:dir},timeout:10000});
    assert.equal((await settings(dir)).language,language);
    assert.ok(result.stdout.includes(catalogs[language]['language.name']));
    const t=await translator(dir);
    assert.equal(t.language,language);
  }
  const saved=await readFile(join(dir,'settings.json'),'utf8');
  await assert.rejects(run(process.execPath,[cli,'language','invalid'],{windowsHide:true,env:{...process.env,MERIT_VIBE_HOME:dir},timeout:10000}));
  assert.equal(await readFile(join(dir,'settings.json'),'utf8'),saved);
});
test('DSH management uses the same global language and localized status',async()=>{
  const dir=await home(),tool=createManagementTool(dir);
  for(const language of languages){
    const result=await tool.execute({action:'language',language});
    assert.ok(result.includes(catalogs[language]['language.name']));
    assert.equal((await settings(dir)).language,language);
    assert.ok((await tool.execute({action:'status'})).toLowerCase().includes(translate(language,'merit.word').toLowerCase()));
  }
  await assert.rejects(tool.execute({action:'status',language:'en'}));
  await assert.rejects(tool.execute({action:'language',language:'fr'}));
});
