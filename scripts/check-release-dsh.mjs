import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir,mkdtemp,readdir} from 'node:fs/promises';
import {join,resolve,dirname} from 'node:path';
import {execFile,spawn} from 'node:child_process';
import {promisify} from 'node:util';
import {setTimeout as delay} from 'node:timers/promises';
import {buildRelease} from './build-release.mjs';
import {locateDsh} from '../plugins/merit-vibe/lib/host-paths.mjs';
import {setSettings,state,readJson} from '../plugins/merit-vibe/lib/core.mjs';

const run=promisify(execFile),root=await mkdtemp(resolve('.runtime/release-dsh 中文 '));
const release=await buildRelease(join(root,'repo')),host=await locateDsh(),config=join(root,'profile-home');
const home=join(root,'merit'),packages=join(root,'packages');
await mkdir(packages,{recursive:true});await mkdir(config,{recursive:true});
await setSettings(home,{enabled:true,pet:false,sound:true,volume:0.15});
const report={root,home,config,fixtureEvents:true,checks:[],stages:[]};
const initialTotal=(await state(home)).total;
const save=()=>writeFile(join(root,'acceptance.json'),JSON.stringify(report,null,2));
await writeFile('.runtime/release-dsh-current.json',JSON.stringify({root}));
const env={...process.env,...host.env,DSH_HOME:config,MERIT_VIBE_HOME:home};
async function command(args){try{const r=await run(host.file,[...host.prefix,...args],{windowsHide:true,env,timeout:120000,maxBuffer:4000000});report.stages.push({args,stdout:r.stdout,stderr:r.stderr});await save();return r.stdout;}catch(e){report.stages.push({args,error:e.message,stderr:e.stderr});throw e;}}
async function pack(){const npm=join(dirname(process.execPath),'node_modules/npm/bin/npm-cli.js');const r=await run(process.execPath,[npm,'pack','--json','--ignore-scripts','--pack-destination',packages],{cwd:release.dsh,windowsHide:true,timeout:30000});return join(packages,JSON.parse(r.stdout)[0].filename);}
let sharedCli,web;
try {
  const requested=process.argv[2];
  const archive=requested?(requested.startsWith('https://')?requested:resolve(requested)):await pack();
  report.archive=archive;
  await command(['plugin','--profile','web','add',archive]);
  const installed=join(config,'profiles/web/node_modules/dsh-merit-vibe');
  const initial=JSON.parse(await readFile(join(installed,'package.json'),'utf8'));assert.equal(initial.version,'0.6.0');
  assert.ok(JSON.parse(await readFile(join(config,'profiles/web/package.json'),'utf8')).dsh.profile.bundles.includes('dsh-merit-vibe'));
  report.checks.push(`Official DSH bundle installed from ${archive.startsWith('https://')?'a remote HTTPS tarball':'a local tarball'} without source-path configuration.`);
  const sdk=await run(host.file,['--expose-internals',resolve('scripts/check-dsh-installed.mjs'),installed],{windowsHide:true,env,timeout:30000,maxBuffer:2000000});
  report.sdk=sdk.stdout;assert.equal((await state(home)).total,initialTotal+1);report.checks.push('Installed bundle consumed native DSH root-session events and exposed its management tool; shared merit increased once.');
  const status=await readJson(join(home,'pet-status.json'));assert.ok(status?.trayVisible);report.petPid=status.pid;
  const runtimeFolders=(await readdir(join(home,'runtime'))).filter(n=>!n.startsWith('.'));
  // The DSH entry creates the newest content-addressed shared runtime.
  for(const folder of runtimeFolders){const candidate=join(home,'runtime',folder,'bin/merit-vibe.mjs');if((await readFile(join(home,'runtime',folder,'adapters/dsh-client.js'),'utf8')).includes("id:'dsh-merit-vibe'"))sharedCli=candidate;}
  assert.ok(sharedCli);
  const pkg=JSON.parse(await readFile(join(release.dsh,'package.json'),'utf8'));pkg.version='0.6.1';await writeFile(join(release.dsh,'package.json'),JSON.stringify(pkg,null,2));
  await command(['plugin','--profile','web','add',await pack()]);
  assert.equal(JSON.parse(await readFile(join(installed,'package.json'),'utf8')).version,'0.6.1');
  assert.equal((await readJson(join(home,'pet-status.json'))).pid,report.petPid);report.checks.push('DSH update 0.6.0 to 0.6.1 retained the shared pet process.');
  let logs='';web=spawn(host.file,[...host.prefix,'--profile','web','--no-open','--port','0'],{windowsHide:true,env,stdio:['ignore','pipe','pipe']});
  web.stdout.on('data',b=>logs+=b);web.stderr.on('data',b=>logs+=b);
  let url;for(let n=0;n<120;n++){url=logs.match(/http:\/\/127\.0\.0\.1:\d+[^\s\x1b]*/)?.[0];if(url)break;if(web.exitCode!==null)break;await delay(100);}
  assert.ok(url,'DSH host did not report a local URL');
  const first=await fetch(url,{redirect:'manual'}),cookie=first.headers.getSetCookie().map(s=>s.split(';')[0]).join('; ');
  const page=await fetch(new URL('/',url),{headers:{cookie}});assert.equal(page.status,200);assert.ok((await page.text()).includes('dsh-merit-vibe'));
  const bridge=await fetch(new URL('/merit-vibe/navigation',url),{headers:{cookie}});assert.equal(bridge.status,200);
  const attention=await fetch(new URL('/merit-vibe/attention',url),{method:'POST',headers:{cookie,origin:new URL(url).origin,'Content-Type':'application/json'},body:JSON.stringify({sessionId:null,focused:false})});assert.equal(attention.status,200);
  assert.ok(!/ClientPackageCompositionError|MissingClientBundleError|cannot resolve/i.test(logs));
  report.checks.push('Real DSH boot graph served its client bundle, authenticated navigation route and attention route.');
  const webExited=new Promise(r=>web.once('exit',r));web.kill();await webExited;web=null;
  await command(['plugin','--profile','web','remove','dsh-merit-vibe']);
  assert.ok(!JSON.parse(await readFile(join(config,'profiles/web/package.json'),'utf8')).dsh.profile.bundles.includes('dsh-merit-vibe'));
  assert.equal((await readJson(join(home,'pet-status.json'))).pid,report.petPid);
  await run(process.execPath,[sharedCli,'pet-stop'],{windowsHide:true,env:{...process.env,MERIT_VIBE_HOME:home},timeout:15000});
  assert.equal(await readJson(join(home,'pet-status.json')),null);assert.equal((await state(home)).total,initialTotal+1);
  report.checks.push('DSH removal removed the bundle layer, retained merit, and left the shared Exit action functional.');
  report.status='passed';await save();console.log(JSON.stringify({root,status:report.status,checks:report.checks}));
}catch(e){report.status='failed';report.error=e.message;await save();console.error(JSON.stringify({root,error:e.message.slice(0,1800)}));process.exitCode=1;}
finally{if(web)web.kill();await run(process.execPath,[sharedCli||resolve('plugins/merit-vibe/bin/merit-vibe.mjs'),'pet-stop'],{windowsHide:true,env:{...process.env,MERIT_VIBE_HOME:home},timeout:10000}).catch(()=>{});}
