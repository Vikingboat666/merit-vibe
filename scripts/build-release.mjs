import {access,cp,mkdir,readFile,writeFile,unlink} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';

const workspace=resolve(fileURLToPath(new URL('..',import.meta.url)));
export async function buildRelease(output=resolve(workspace,'dist/release')) {
  const {version}=JSON.parse(await readFile(join(workspace,'package.json'),'utf8'));
  const license=join(workspace,'LICENSE');
  const licensed=await access(license).then(()=>true,error=>{if(error.code==='ENOENT')return false;throw error;});
  const source=join(workspace,'plugins/merit-vibe');
  const plugin=join(output,'plugins/merit-vibe'),dsh=join(output,'dsh');
  const json=async(path,data)=>{await mkdir(resolve(path,'..'),{recursive:true});await writeFile(path,JSON.stringify(data,null,2)+'\n')};
  const info={name:'merit-vibe',version,description:'电子木鱼 · Merit Vibe wooden-fish companion. Task completion, merit and reminders. 简体中文、繁體中文、English、日本語、한국어.',author:{name:'Merit Vibe'}};
  for(const target of [plugin,dsh]) {
    await mkdir(target,{recursive:true});
    for(const dir of ['bin','lib','scripts','assets','adapters','skills'])await cp(join(source,dir),join(target,dir),{recursive:true});
  }
  // Each host gets its own hook file. No default hooks/hooks.json that another host could load.
  await mkdir(join(plugin,'hooks'),{recursive:true});
  await cp(join(source,'hooks/hooks.json'),join(plugin,'hooks/codex.json'));
  await unlink(join(plugin,'hooks/hooks.json')).catch(e=>{if(e.code!=='ENOENT')throw e});
  for(const [host,env,adapter,events] of [
    ['claude','CLAUDE_PLUGIN_ROOT','hook-claude',['SessionStart','UserPromptSubmit','Stop','SessionEnd']],
    ['workbuddy','CODEBUDDY_PLUGIN_ROOT','hook-workbuddy',['SessionStart','UserPromptSubmit','FinalStop','StopFailure','SessionEnd']]
  ]) {
    const command=`node -e "import(require('node:url').pathToFileURL(require('node:path').join(process.env.${env},'bin','merit-vibe.mjs')).href).then(m=>m.main(['${adapter}']))"`;
    await json(join(plugin,'hooks',host+'.json'),{hooks:Object.fromEntries(events.map(event=>[event,[{hooks:[{type:'command',command,timeout:10}]}]]))});
  }
  const codex=JSON.parse(await readFile(join(source,'.codex-plugin/plugin.json'),'utf8'));
  await json(join(plugin,'.codex-plugin/plugin.json'),{...codex,version,hooks:'./hooks/codex.json'});
  await json(join(plugin,'.claude-plugin/plugin.json'),{...info,hooks:'./hooks/claude.json'});
  await json(join(plugin,'.codebuddy-plugin/plugin.json'),{...info,hooks:'./hooks/workbuddy.json',keywords:['电子木鱼','木鱼','功德','任务提醒']});
  await json(join(output,'.agents/plugins/marketplace.json'),{name:'merit-vibe',owner:{name:'Merit Vibe'},plugins:[{name:'merit-vibe',source:{source:'local',path:'./plugins/merit-vibe'},policy:{installation:'AVAILABLE',authentication:'ON_INSTALL'},category:'Productivity'}]});
  for(const host of ['claude','codebuddy'])await json(join(output,`.${host}-plugin/marketplace.json`),{name:'merit-vibe',owner:{name:'Merit Vibe'},plugins:[{...info,source:'./plugins/merit-vibe'}]});
  await json(join(dsh,'package.json'),{
    name:'dsh-merit-vibe',version,type:'module',description:info.description,author:'Merit Vibe',
    main:'adapters/deepseek-harness.mjs',
    exports:{'.':'./adapters/deepseek-harness.mjs','./navigation':'./adapters/dsh-navigation-entry.mjs','./management':'./adapters/dsh-management-entry.mjs','./client':'./adapters/dsh-client.js'},
    files:['bin','lib','scripts','assets','adapters','skills','cordis.patch.yml','README.md','THIRD-PARTY-NOTICES.md'],
    engines:{node:'>=20',dsh:'>=0.2.1-rc.5 <0.2.2 || >=0.2.2-rc.1 <0.3.0'},
    dsh:{bundle:{patch:'./cordis.patch.yml'},client:{platform:'web',inject:['@deepseek-ai/dsh-client-ui-workspace']}}
  });
  await writeFile(join(dsh,'cordis.patch.yml'),'- insert:\n    - id: merit-vibe\n      name: dsh-merit-vibe\n    - id: merit-vibe-navigation\n      name: dsh-merit-vibe/navigation\n    - id: merit-vibe-management\n      name: dsh-merit-vibe/management\n');
  const client=await readFile(join(dsh,'adapters/dsh-client.js'),'utf8');
  await writeFile(join(dsh,'adapters/dsh-client.js'),client.replace("id:'dsh-merit-vibe-navigation'","id:'dsh-merit-vibe'"));
  const instructions=(await readFile(join(workspace,'RELEASE-INSTALL.md'),'utf8')).replaceAll('0.6.0',version);
  await writeFile(join(output,'README.md'),instructions);
  await writeFile(join(plugin,'README.md'),instructions);
  await writeFile(join(dsh,'README.md'),instructions);
  for(const target of [output,plugin,dsh]) {
    await cp(join(workspace,'THIRD-PARTY-NOTICES.md'),join(target,'THIRD-PARTY-NOTICES.md'));
    if(licensed)await cp(license,join(target,'LICENSE'));
  }
  return {output,version,plugin,dsh};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))console.log(JSON.stringify(await buildRelease(process.argv[2]&&resolve(process.argv[2])),null,2));
