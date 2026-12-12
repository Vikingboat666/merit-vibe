import {access,readFile,readdir} from 'node:fs/promises';
import {join,dirname,basename,resolve} from 'node:path';
import {homedir} from 'node:os';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const run=promisify(execFile);
const exists=async path=>{try{await access(path);return true;}catch{return false;}};

export async function registeredExecutable(scheme) {
  if(!['workbuddy','dsh'].includes(scheme))throw new Error('Unsupported host protocol');
  try {
    const {stdout}=await run('reg.exe',['query',`HKCR\\${scheme}\\shell\\open\\command`,'/ve'],{windowsHide:true,timeout:3000});
    const command=stdout.split(/REG_(?:EXPAND_)?SZ\s+/)[1]?.trim();
    const match=command?.match(/^"([^"\r\n]+\.exe)"(?:\s|$)/i);
    if(!match)return null;
    const path=match[1].replace(/%([^%]+)%/g,(_,name)=>process.env[name]||`%${name}%`);
    return await exists(path)?path:null;
  }catch{return null;}
}
export async function locateWorkBuddy({appDir,configDir=process.env.WORKBUDDY_CONFIG_DIR||process.env.CODEBUDDY_CONFIG_DIR||join(homedir(),'.workbuddy'),lookup=registeredExecutable}={}) {
  const exe=appDir?join(resolve(appDir),'WorkBuddy.exe'):await lookup('workbuddy');
  if(!exe||basename(exe).toLowerCase()!=='workbuddy.exe'||!await exists(exe))throw new Error('未找到 WorkBuddy。请先正常安装并启动一次 WorkBuddy，或从它的插件界面安装木鱼。');
  const app=dirname(exe);
  const cliPath='resources/app.asar.unpacked/cli/dist/codebuddy-lite-wb.mjs';
  let cli=join(app,cliPath);
  if(!await exists(cli)){
    // Launcher-based installations publish the active version in activation.record.
    const record=await readFile(join(app,'activation.record'),'utf8').catch(()=>null);
    const [format,,status,version]=record?.split(/\r?\n/)??[];
    if(format==='WB-ACTIVATION-1'&&status==='healthy'&&/^\d+(?:\.\d+){1,3}$/.test(version??'')){
      cli=join(app,'versions',version,cliPath);
    }
  }
  if(!await exists(cli))throw new Error('此 WorkBuddy 版本的内部命令入口不兼容。请使用应用内的第三方插件市场安装。');
  for(const home of [...new Set([configDir,join(homedir(),'.workbuddy')])]) {
    const versions=join(home,'binaries/node/versions');
    const entries=await readdir(versions,{withFileTypes:true}).catch(()=>[]);
    for(const version of entries.filter(e=>e.isDirectory()).map(e=>e.name).sort((a,b)=>b.localeCompare(a,undefined,{numeric:true}))) {
      const node=join(versions,version,'node.exe');
      if(await exists(node))return {file:node,prefix:[cli],configDir,exe,env:{WORKBUDDY_CONFIG_DIR:configDir,CODEBUDDY_CONFIG_DIR:configDir}};
    }
  }
  throw new Error('WorkBuddy 运行环境尚未准备好。请先正常启动 WorkBuddy，然后重试。');
}
export async function locateDsh({appDir,lookup=registeredExecutable}={}) {
  const exe=appDir?join(resolve(appDir),'DeepSeek Harness.exe'):await lookup('dsh');
  if(!exe||basename(exe).toLowerCase()!=='deepseek harness.exe'||!await exists(exe))throw new Error('未找到 DeepSeek Harness，请先正常安装并启动桌面应用。');
  const root=dirname(exe),archive=join(root,'resources/app.asar');
  if(!await exists(archive))throw new Error('此 DSH 桌面版本的命令入口不兼容，请使用应用内的“添加插件”。');
  return {file:exe,prefix:['--expose-internals',join(archive,'dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js')],env:{ELECTRON_RUN_AS_NODE:'1'},exe};
}
