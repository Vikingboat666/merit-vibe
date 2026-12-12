import {spawn} from 'node:child_process';
import {access,mkdir,copyFile} from 'node:fs/promises';
import {join,resolve,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

// Distributed at workbuddy-marketplace/install.mjs. Uses WorkBuddy's own installer.
const args=process.argv.slice(2);
if(args.includes('--help')) {
  console.log('node install.mjs [--no-start] [--app-dir <可选安装目录>]');
  console.log('开发辅助入口：自动发现 WorkBuddy，调用宿主自己的插件管理器；普通用户优先从 WorkBuddy 界面安装。');
  process.exit(0);
}
const appIndex=args.indexOf('--app-dir');
if(process.platform!=='win32')throw new Error('木鱼桌宠目前需要 Windows。');
let market=dirname(fileURLToPath(import.meta.url));
try{await access(join(market,'.codebuddy-plugin/marketplace.json'));}
catch{market=resolve(market,'../dist/workbuddy-marketplace');await access(join(market,'.codebuddy-plugin/marketplace.json'));}
const {locateWorkBuddy}=await import(pathToFileURL(join(market,'plugins/merit-vibe/lib/host-paths.mjs')));
const host=await locateWorkBuddy({appDir:appIndex>=0?args[appIndex+1]:undefined});
const configDir=host.configDir;
async function command(...commandArgs) {
  const child=spawn(host.file,[...host.prefix,'plugin',...commandArgs],{windowsHide:true,env:{...process.env,...host.env}});
  let out='',err='';child.stdout.on('data',b=>out+=b);child.stderr.on('data',b=>err+=b);
  const timer=setTimeout(()=>child.kill(),60000);
  const code=await new Promise((res,rej)=>{child.once('error',rej);child.once('close',res);});clearTimeout(timer);
  if(code!==0)throw new Error(`WorkBuddy 插件命令失败 (${commandArgs[0]})：${(err||out).slice(-1500)}`);
  return out;
}
await command('validate',market);
const backup=join(configDir,'merit-vibe-backups',new Date().toISOString().replace(/[:.]/g,'-'));
await mkdir(backup,{recursive:true});
for(const file of ['settings.json','plugins/installed_plugins.json','plugins/known_marketplaces.json']) {
  try{await copyFile(join(configDir,file),join(backup,file.replaceAll('/','-')));}catch(e){if(e.code!=='ENOENT')throw e;}
}
await command('marketplace','add',market);
await command('install','merit-vibe@merit-vibe-workbuddy');
await command('enable','merit-vibe@merit-vibe-workbuddy');
const installed=JSON.parse(await command('list','--json'));
const plugin=installed.find(p=>p.id==='merit-vibe@merit-vibe-workbuddy'&&p.enabled);
if(!plugin)throw new Error('WorkBuddy 未报告插件已启用，请检查插件管理页面。');
if(!args.includes('--no-start')) {
  const entry=join(market,'plugins/merit-vibe/bin/merit-vibe.mjs');
  const {main}=await import(pathToFileURL(entry));await main(['pet']);
}
console.log(JSON.stringify({installed:plugin.id,version:plugin.version,enabled:plugin.enabled,backup},null,2));
console.log('安装完成。请在 WorkBuddy 中新建任务使用；当前运行中的任务无需中断。');
console.log('管理入口：专家·技能·连接器 → 技能 → 已安装，搜索“电子木鱼”或 merit-vibe。本插件尚未上架公共市场。');
