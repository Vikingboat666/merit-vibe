import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {cp,mkdtemp,mkdir,readFile,writeFile,stat} from 'node:fs/promises';
import {resolve,join,sep} from 'node:path';
import {execFile,spawn} from 'node:child_process';
import {promisify} from 'node:util';
import {createInterface} from 'node:readline';
import {buildRelease} from './build-release.mjs';
import {locateWorkBuddy} from '../plugins/merit-vibe/lib/host-paths.mjs';

const run=promisify(execFile),root=await mkdtemp(resolve('.runtime/release-git 中文 '));
const repo=join(root,'source'),remote=join(root,'remote'),bare=join(remote,'merit-vibe.git');
const source=process.argv[2]==='--source'?resolve(process.argv[3]):null;
const archive=!source&&process.argv[2]?resolve(process.argv[2]):null;
if(source){
  await cp(source,repo,{recursive:true});
}else if(archive){
  await mkdir(repo,{recursive:true});
  await run('tar',['-xf',archive,'-C',repo],{windowsHide:true,timeout:30000});
}else{
  await buildRelease(repo);
}
await mkdir(remote,{recursive:true});
const report={root,hosts:{},checks:[],scope:'Isolated native marketplace installation and lifecycle'};
const save=()=>writeFile(join(root,'acceptance.json'),JSON.stringify(report,null,2));
await writeFile(resolve('.runtime/release-git-current.json'),JSON.stringify({root}));
const git=async(args,options={})=>run('git',['-c','core.longpaths=true',...args],{windowsHide:true,timeout:30000,...options});
await git(['init','-b','main',repo]);await git(['-C',repo,'add','--all']);
await git(['-C',repo,'-c','user.name=Merit Vibe Acceptance','-c','user.email=acceptance@example.invalid','commit','-m','Acceptance release 0.6.0']);
await git(['clone','--bare','--no-hardlinks',repo,bare]);await git(['--git-dir',bare,'update-server-info']);
const server=createServer((req,res)=>{
  const address=new URL(req.url,'http://localhost'),requested=decodeURIComponent(address.pathname);
  if(!resolve(remote,'.'+requested).startsWith(resolve(remote)+sep)){res.writeHead(403);res.end();return;}
  const backend=spawn('git',['http-backend'],{windowsHide:true,env:{...process.env,GIT_PROJECT_ROOT:remote,GIT_HTTP_EXPORT_ALL:'1',PATH_INFO:requested,QUERY_STRING:address.search.slice(1),REQUEST_METHOD:req.method,CONTENT_TYPE:req.headers['content-type']||'',CONTENT_LENGTH:req.headers['content-length']||'',HTTP_GIT_PROTOCOL:req.headers['git-protocol']||''},stdio:['pipe','pipe','pipe']});
  let header=Buffer.alloc(0),started=false;
  backend.stderr.on('data',()=>{});
  backend.stdout.on('data',chunk=>{
    if(started){res.write(chunk);return;}
    header=Buffer.concat([header,chunk]);
    let end=header.indexOf('\r\n\r\n'),length=4;if(end<0){end=header.indexOf('\n\n');length=2;}if(end<0)return;
    let status=200;const headers={};
    for(const line of header.subarray(0,end).toString().split(/\r?\n/)){
      const split=line.indexOf(':');if(split<0)continue;const name=line.slice(0,split),value=line.slice(split+1).trim();
      if(name.toLowerCase()==='status')status=Number(value.split(' ')[0]);else headers[name]=value;
    }
    res.writeHead(status,headers);started=true;res.write(header.subarray(end+length));header=null;
  });
  backend.on('error',()=>{if(!res.headersSent)res.writeHead(500);res.end();});
  backend.on('close',()=>{if(!started)res.writeHead(500);res.end();});req.pipe(backend.stdin);backend.stdin.on('error',()=>{});
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const url=`http://127.0.0.1:${server.address().port}/merit-vibe.git`;
const hosts={};
for(const name of ['codex','claude','workbuddy']) {
  const config=join(root,name);await mkdir(config,{recursive:true});
  hosts[name]=name==='workbuddy'?await locateWorkBuddy({configDir:config}):{file:name,prefix:[],env:{[name==='codex'?'CODEX_HOME':'CLAUDE_CONFIG_DIR']:config}};
  hosts[name].config=config;report.hosts[name]={config,stages:[]};
}
async function command(name,args) {
  const host=hosts[name];
  try {
    const result=await run(host.file,[...host.prefix,...args],{windowsHide:true,env:{...process.env,...host.env},timeout:60000,maxBuffer:4000000});
    report.hosts[name].stages.push({args,stdout:result.stdout,stderr:result.stderr});await save();return result.stdout;
  }catch(error){report.hosts[name].stages.push({args,error:error.message,stdout:error.stdout,stderr:error.stderr});await save();throw error;}
}
async function list(name) {
  const result=JSON.parse(await command(name,['plugin','list','--json']));
  return name==='codex'?result.installed:result;
}
function entry(name,items) {return items.find(row=>(row.pluginId||row.id)==='merit-vibe@merit-vibe');}
async function codexInspection() {
  const host=hosts.codex;
  const child=spawn(host.file,['app-server'],{windowsHide:true,env:{...process.env,...host.env},stdio:['pipe','pipe','pipe']});
  const pending=new Map();let id=0,diagnostics='';
  child.stderr.on('data',b=>diagnostics+=b);
  const lines=createInterface({input:child.stdout});
  lines.on('line',line=>{try{const message=JSON.parse(line),job=pending.get(message.id);if(job){pending.delete(message.id);clearTimeout(job.timer);message.error?job.reject(Error(JSON.stringify(message.error))):job.resolve(message.result);}}catch{}});
  const rpc=(method,params)=>new Promise((resolve,reject)=>{const seq=++id,timer=setTimeout(()=>reject(Error(method+' timed out')),15000);pending.set(seq,{resolve,reject,timer});child.stdin.write(JSON.stringify({id:seq,method,params})+'\n');});
  try {
    await rpc('initialize',{clientInfo:{name:'merit_release_acceptance',version:'0.6.0'},capabilities:{experimentalApi:true}});
    child.stdin.write(JSON.stringify({method:'initialized'})+'\n');
    const result=await rpc('hooks/list',{cwds:[root]});
    const hooks=result.data.flatMap(row=>row.hooks).filter(h=>h.pluginId==='merit-vibe@merit-vibe');
    assert.equal(hooks.length,3);assert.ok(hooks.every(h=>h.trustStatus==='untrusted'));
    const skills=await rpc('skills/list',{cwds:[root],forceReload:true});
    assert.ok(skills.data.some(row=>row.skills.some(skill=>skill.name==='merit-vibe:merit-vibe')));
    report.hosts.codex.hooks={count:hooks.length,trustPreserved:true,skillDiscovered:true};
    await rpc('config/value/write',{keyPath:'plugins."merit-vibe@merit-vibe".enabled',value:false,mergeStrategy:'replace',filePath:join(host.config,'config.toml'),expectedVersion:null});
    assert.equal(entry('codex',await list('codex')).enabled,false);
    await rpc('config/value/write',{keyPath:'plugins."merit-vibe@merit-vibe".enabled',value:true,mergeStrategy:'replace',filePath:join(host.config,'config.toml'),expectedVersion:null});
    assert.equal(entry('codex',await list('codex')).enabled,true);
    report.hosts.codex.nativeEnableDisable=true;
  }finally{for(const job of pending.values())clearTimeout(job.timer);lines.close();child.stdin.end();child.kill();report.hosts.codex.appServerDiagnostics=diagnostics.slice(-1500);await save();}
}
try {
  const installed=await Promise.allSettled(Object.keys(hosts).map(async name=>{
    const marketplace=archive?repo:url;
    if(name==='claude'){
      await command(name,['plugin','install','merit-vibe','--marketplace',marketplace]);
    }else{
      await command(name,['plugin','marketplace','add',marketplace]);
      await command(name,['plugin',name==='codex'?'add':'install','merit-vibe@merit-vibe']);
    }
    const item=entry(name,await list(name));assert.equal(item?.version,'0.6.0');assert.equal(item.enabled,true);
    report.hosts[name].installedVersion=item.version;
    report.hosts[name].installPath=item.installPath||join(hosts[name].config,'plugins/cache/merit-vibe/merit-vibe/0.6.0');
    await stat(join(report.hosts[name].installPath,'bin/merit-vibe.mjs'));
    console.log(`${name}: native marketplace installed 0.6.0 from ${archive?'extracted ZIP':'local Git remote'}.`);
  }));
  for(const result of installed)if(result.status==='rejected')throw result.reason;
  await codexInspection();
  for(const name of ['claude','workbuddy']){
    await command(name,['plugin','disable','merit-vibe@merit-vibe']);assert.equal(entry(name,await list(name)).enabled,false);
    await command(name,['plugin','enable','merit-vibe@merit-vibe']);assert.equal(entry(name,await list(name)).enabled,true);
    report.hosts[name].nativeEnableDisable=true;
  }
  if(!archive){
  for(const relative of ['.agents/plugins/marketplace.json','.claude-plugin/marketplace.json','.codebuddy-plugin/marketplace.json','plugins/merit-vibe/.codex-plugin/plugin.json','plugins/merit-vibe/.claude-plugin/plugin.json','plugins/merit-vibe/.codebuddy-plugin/plugin.json']){
    const path=join(repo,relative),data=JSON.parse(await readFile(path,'utf8'));
    if(data.plugins)for(const plugin of data.plugins)plugin.version='0.6.1';else data.version='0.6.1';
    await writeFile(path,JSON.stringify(data,null,2));
  }
  await writeFile(join(repo,'plugins/merit-vibe/lib/release-marker.mjs'),"export const acceptanceVersion='0.6.1';\n");
  await git(['-C',repo,'add','--all']);await git(['-C',repo,'-c','user.name=Merit Vibe Acceptance','-c','user.email=acceptance@example.invalid','commit','-m','Acceptance update 0.6.1']);
  await git(['--git-dir',bare,'fetch',repo,'main:main']);await git(['--git-dir',bare,'update-server-info']);
  const updated=await Promise.allSettled(Object.keys(hosts).map(async name=>{
    await command(name,['plugin','marketplace',name==='codex'?'upgrade':'update','merit-vibe']);
    await command(name,['plugin',name==='codex'?'add':'update','merit-vibe@merit-vibe']);
    const item=entry(name,await list(name));assert.equal(item?.version,'0.6.1');
    const path=item.installPath||join(hosts[name].config,'plugins/cache/merit-vibe/merit-vibe/0.6.1');
    await stat(join(path,'lib/release-marker.mjs'));report.hosts[name].updatedVersion=item.version;report.hosts[name].updatedPath=path;
    console.log(name+': native update reached 0.6.1.');
  }));
  for(const result of updated)if(result.status==='rejected')throw result.reason;
  }
  report.checks.push(archive?'The exact ZIP installed through a native local marketplace in all three clean profiles. Hook trust remained unchanged.':'Native Git clone, installation, hooks/skill discovery, trust preservation, enable/disable and versioned updates passed.');
  // Keep installed isolated profiles for the following event/desktop acceptance step.
  report.archive=archive;
  report.status='installation passed; runtime/removal acceptance next';
  await save();console.log(JSON.stringify({root,status:report.status}));
}catch(error){report.status='failed';report.error=error.message;await save();console.error(JSON.stringify({root,error:error.message.slice(0,1200)}));process.exitCode=1;}
finally{await new Promise(r=>server.close(r));}
