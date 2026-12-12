import { cp, mkdir, writeFile, appendFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';

const source = resolve('plugins/merit-vibe');
const claudeRoot = resolve('dist/claude-marketplace');
const claude = join(claudeRoot, 'plugins/merit-vibe');
const dsh = resolve('dist/deepseek-harness');
const navigation = resolve('dist/deepseek-harness-navigation-0.4.3');
const management = resolve('dist/deepseek-harness-management-0.5.0');
const workbuddyRoot = resolve('dist/workbuddy-marketplace');
const workbuddy = join(workbuddyRoot,'plugins/merit-vibe');
const json = async (file, value) => { await mkdir(resolve(file, '..'), {recursive:true}); await writeFile(file, JSON.stringify(value,null,2)+'\n'); };
for (const root of [claude, dsh, navigation,workbuddy,management]) {
  await mkdir(root, {recursive:true});
  for (const dir of ['bin','lib','scripts','assets','adapters','skills']) await cp(join(source,dir),join(root,dir),{recursive:true});
}
await json(join(claude,'.claude-plugin/plugin.json'), {
  name:'merit-vibe', version:'0.4.0', description:'任务结束敲木鱼，共享功德与桌面提醒。', author:{name:'Merit Vibe'}
});
const command = 'node -e "import(require(\'node:url\').pathToFileURL(require(\'node:path\').join(process.env.CLAUDE_PLUGIN_ROOT,\'bin\',\'merit-vibe.mjs\')).href).then(m=>m.main([\'hook-claude\']))"';
await json(join(claude,'hooks/hooks.json'), {hooks: Object.fromEntries(['SessionStart','UserPromptSubmit','Stop','SessionEnd'].map(event => [event,[{hooks:[{type:'command',command,timeout:10}]}]]))});
await json(join(claudeRoot,'.claude-plugin/marketplace.json'), {
  name:'merit-vibe-claude', owner:{name:'Merit Vibe'}, plugins:[{name:'merit-vibe', source:'./plugins/merit-vibe'}]
});
const workbuddyInfo={
  name:'merit-vibe',version:'0.1.1',description:'电子木鱼（Merit Vibe）：任务完成自动敲木鱼、累积功德与桌面提醒。',
  author:{name:'Merit Vibe'},keywords:['电子木鱼','木鱼','功德','任务提醒','Merit Vibe']
};
await json(join(workbuddy,'.codebuddy-plugin/plugin.json'),{...workbuddyInfo,hooks:'./hooks/hooks.json'});
const workbuddyCommand='node -e "import(require(\'node:url\').pathToFileURL(require(\'node:path\').join(process.env.CODEBUDDY_PLUGIN_ROOT,\'bin\',\'merit-vibe.mjs\')).href).then(m=>m.main([\'hook-workbuddy\']))"';
await json(join(workbuddy,'hooks/hooks.json'),{hooks:Object.fromEntries(['SessionStart','UserPromptSubmit','FinalStop','StopFailure','SessionEnd'].map(event=>[event,[{hooks:[{type:'command',command:workbuddyCommand,timeout:10}]}]]))});
await json(join(workbuddyRoot,'.codebuddy-plugin/marketplace.json'),{
  name:'merit-vibe-workbuddy',owner:{name:'Merit Vibe'},plugins:[{...workbuddyInfo,source:'./plugins/merit-vibe'}]
});
await cp(resolve('scripts/install-workbuddy.mjs'),join(workbuddyRoot,'install.mjs'));
await writeFile(join(workbuddyRoot,'README.md'), '# Merit Vibe · WorkBuddy\n\n[安装电子木鱼](https://github.com/Vikingboat666/merit-vibe/blob/main/RELEASE-INSTALL.md#workbuddy)\n');
await json(join(dsh,'package.json'), {name:'dsh-merit-vibe',version:'0.4.1',type:'module',main:'adapters/deepseek-harness.mjs',exports:'./adapters/deepseek-harness.mjs',engines:{node:'>=20'}});
await json(join(navigation,'package.json'), {name:'dsh-merit-vibe-navigation',version:'0.4.3',type:'module',main:'adapters/dsh-navigation-entry.mjs',exports:{'.':'./adapters/dsh-navigation-entry.mjs','./client':'./adapters/dsh-client.js'},dsh:{client:{platform:'web',inject:['@deepseek-ai/dsh-client-ui-workspace']}},engines:{node:'>=20'}});
await json(join(management,'package.json'),{name:'dsh-merit-vibe-management',version:'0.5.0',type:'module',main:'adapters/dsh-management-entry.mjs',exports:'./adapters/dsh-management-entry.mjs',engines:{node:'>=20'}});
await writeFile(join(dsh,'cordis.patch.yml'), '- insert:\n    - id: merit-vibe\n      name: '+JSON.stringify(join(dsh,'adapters/deepseek-harness.mjs').replaceAll('\\','/'))+'\n    - id: merit-vibe-navigation-v043\n      name: '+JSON.stringify(join(navigation,'adapters/dsh-navigation-entry.mjs').replaceAll('\\','/'))+'\n');
await appendFile(join(dsh,'cordis.patch.yml'),'- insert:\n    - id: merit-vibe-management-v1\n      name: '+JSON.stringify(join(management,'adapters/dsh-management-entry.mjs').replaceAll('\\','/'))+'\n');
console.log(JSON.stringify({claudeMarketplace:claudeRoot,claudePlugin:claude,deepseekPlugin:dsh,workbuddyMarketplace:workbuddyRoot,deepseekManagement:management},null,2));
