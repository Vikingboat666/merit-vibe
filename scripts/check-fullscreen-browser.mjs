// Authorized browser E2E: only a newly launched browser and a localhost fixture.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtemp,readFile,writeFile,mkdir} from 'node:fs/promises';
import {watch} from 'node:fs';
import {join,resolve} from 'node:path';
import {homedir} from 'node:os';
import {createRequire} from 'node:module';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {setTimeout as delay} from 'node:timers/promises';
import {startPet,stopPet,controlPet} from '../plugins/merit-vibe/lib/pet.mjs';
import {setSettings,readJson,state} from '../plugins/merit-vibe/lib/core.mjs';
import {publishCompletion} from '../plugins/merit-vibe/lib/events.mjs';

const require=createRequire(import.meta.url),run=promisify(execFile);
const {chromium}=require(process.env.MERIT_VIBE_PLAYWRIGHT||join(homedir(),'AppData/Roaming/npm/node_modules/playwright/index.js'));
await mkdir('.runtime',{recursive:true});
const root=await mkdtemp(resolve('.runtime/fullscreen-playwright-'));
await writeFile('.runtime/fullscreen-playwright-current.json',JSON.stringify({root}));
const report={root,at:new Date().toISOString(),fixtureEvents:true,localBrowserOnly:true,browsers:{},status:'running'};
const save=()=>writeFile(join(root,'acceptance.json'),JSON.stringify(report,null,2));
const html=await readFile(new URL('./fixtures/fullscreen.html',import.meta.url));
const server=createServer((req,res)=>{res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html)});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
let browser,activeHome,debug;
async function until(check,label,timeout=7000){const deadline=Date.now()+timeout;while(Date.now()<deadline){const value=await check();if(value)return value;await delay(100);}throw Error('Timed out: '+label);}
async function closeBrowser(){if(!browser)return;const owned=browser;browser=null;await (await owned.newBrowserCDPSession()).send('Browser.close').catch(()=>{});await owned.close().catch(()=>{});}
try {
  for(const channel of (process.argv.slice(2).length?process.argv.slice(2):['chrome','msedge'])) {
    assert.ok(['chrome','msedge'].includes(channel));
    const home=join(root,channel),result=report.browsers[channel]={checks:[],samples:[]};activeHome=home;
    await setSettings(home,{enabled:true,pet:true,sound:true,volume:0.35});
    await startPet(home);const status=()=>readJson(join(home,'pet-status.json'));
    const initial=await status();assert.equal(initial.visible,true);
    const sounds=new Set(),watcher=watch(home,(_kind,name)=>{if(name&&/^sound-.*\.wav$/.test(String(name)))sounds.add(String(name));});
    try {
      const profile=join(home,'browser-profile');
      const executable=channel==='chrome'?'C:/Program Files/Google/Chrome/Application/chrome.exe':'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
      await run('powershell.exe',['-NoProfile','-NonInteractive','-File',resolve('scripts/launch-test-browser.ps1'),'-BrowserExe',executable,'-Profile',profile,'-Url',origin+'/'],{windowsHide:true,timeout:12000});
      const portFile=join(profile,'DevToolsActivePort');
      const port=await until(async()=>{try{return (await readFile(portFile,'utf8')).split('\n')[0]}catch{return null}},'owned browser debugging port');
      browser=await chromium.connectOverCDP('http://127.0.0.1:'+port,{noDefaults:true});
      const context=browser.contexts()[0];
      await context.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
      const page=context.pages()[0]||await context.newPage();await page.goto(origin+'/');await page.bringToFront();
      assert.equal(new URL(page.url()).origin,origin);
      await page.waitForFunction(()=>document.querySelector('video').readyState>=2&&!document.querySelector('video').paused);
      const cdp=await context.newCDPSession(page),window=await cdp.send('Browser.getWindowForTarget');
      // noDefaults preserves native focus/full-screen behavior rather than page-focus emulation.
      const browserSession=await context.browser().newBrowserCDPSession();
      result.browserPid=(await browserSession.send('SystemInfo.getProcessInfo')).processInfo.find(p=>p.type==='browser')?.id;
      debug=async()=>({browserPid:result.browserPid,status:await status(),page:await page.evaluate(()=>({fullscreen:document.fullscreenElement?.tagName,focus:document.hasFocus(),visibility:document.visibilityState,screen:{width:screen.width,height:screen.height},outer:{width:outerWidth,height:outerHeight}})),bounds:await cdp.send('Browser.getWindowBounds',{windowId:window.windowId}),native:JSON.parse((await run('powershell.exe',['-NoProfile','-NonInteractive','-File',resolve('scripts/read-fullscreen-diagnostic.ps1'),'-PetProcessId',String(initial.pid),'-BrowserProcessId',String(result.browserPid)],{windowsHide:true,timeout:10000})).stdout)});
      const bounds=async value=>{await cdp.send('Browser.setWindowBounds',{windowId:window.windowId,bounds:value});await page.bringToFront();await delay(750)};
      const sample=async label=>{const value=await status();result.samples.push({label,...value,browserBounds:(await cdp.send('Browser.getWindowBounds',{windowId:window.windowId})).bounds});await save();return value;};
      await bounds({windowState:'maximized'});
      assert.equal((await sample('maximized')).fullScreenHidden,false);assert.equal((await status()).visible,true);
      result.checks.push('A real maximized browser did not hide the native pet.');
      await bounds({windowState:'normal'});
      await page.locator('#fullscreen').click();
      await page.waitForFunction(()=>document.fullscreenElement?.tagName==='VIDEO');
      await until(async()=>{const s=await status();return s?.fullScreenHidden&&!s.visible&&!s.hidden},'native video full-screen hiding');
      result.fullscreenNativeEvidence=await debug();
      assert.equal(result.fullscreenNativeEvidence.native.native.pid,result.browserPid,'Only the test browser may be the full-screen foreground');
      await page.screenshot({path:join(root,channel+'-video-fullscreen.png')});await sample('video-fullscreen');
      const event={source:'codex',toolName:'Codex',sessionId:'fullscreen-fixture-'+channel,turnId:'one',title:'全屏期间完成的验收任务',status:'completed',tokens:30000,completedAt:new Date().toISOString()};
      const soundStart=Date.now();assert.equal(await publishCompletion(home,event),true);
      await until(async()=>{const s=await status();return s?.total===1&&s.unread===1&&s.strikes===1},'completion while full-screen');
      const hidden=await sample('hidden-completion');
      assert.equal(hidden.visible,false);assert.equal(hidden.gainVisible,false);assert.equal(hidden.fullScreenHidden,true);
      assert.equal(await readJson(join(home,'diagnostic.json')),null);assert.equal(sounds.size,1);
      result.audio={completedWithoutPlaybackError:true,wavFiles:sounds.size,durationMs:Date.now()-soundStart,physicalSpeakerListening:false};
      result.checks.push('While video was full-screen, merit/unread/strike increased once, sound playback completed, and no gain animation was visible.');
      await page.evaluate(()=>document.exitFullscreen());
      await until(async()=>{const s=await status();return s?.visible&&!s.fullScreenHidden},'restore after video');
      await delay(1500);const restored=await sample('video-exited');
      assert.equal(restored.strikes,1);assert.equal(restored.unread,1);assert.equal(restored.gainVisible,false);assert.equal(sounds.size,1);
      result.checks.push('Exit restored the same native pet and unread without replaying animation or audio.');
      // Keyboard delivery is recorded separately: CDP input may not invoke browser accelerators.
      await page.keyboard.press('F11');await delay(900);
      const f11=(await cdp.send('Browser.getWindowBounds',{windowId:window.windowId})).bounds;
      result.f11Keyboard={delivered:true,windowState:f11.windowState};
      if(f11.windowState==='fullscreen') {
        await until(async()=>(await status())?.fullScreenHidden,'F11 hide');await sample('f11-keyboard');
        await page.keyboard.press('F11');await until(async()=>(await status())?.visible,'F11 exit');
        result.checks.push('F11 keyboard input entered/exited browser full-screen and hid/restored the native pet.');
      }else {
        await bounds({windowState:'fullscreen'});
        await until(async()=>(await status())?.fullScreenHidden,'browser full-screen hide');await sample('browser-fullscreen-command');
        await bounds({windowState:'normal'});await until(async()=>(await status())?.visible,'browser full-screen exit');
        result.checks.push('Native browser full-screen command hid/restored the pet; Playwright F11 did not invoke the browser accelerator.');
      }
      await controlPet(home,'hide');
      for(let n=0;n<2;n++) {
        await page.locator('#fullscreen').click();await until(async()=>(await status())?.fullScreenHidden,'hidden user enter');
        await page.evaluate(()=>document.exitFullscreen());await until(async()=>!(await status())?.fullScreenHidden,'hidden user exit');
        const s=await status();assert.equal(s.visible,false);assert.equal(s.hidden,true);
      }
      result.checks.push('Repeated full-screen transitions never reopened a manually hidden pet.');
      await page.locator('#fullscreen').click();await until(async()=>(await status())?.fullScreenHidden,'open during full-screen');
      await controlPet(home,'show');assert.equal((await status()).visible,false);assert.equal((await status()).hidden,false);
      await page.evaluate(()=>document.exitFullscreen());await until(async()=>(await status())?.visible,'open preference restored');
      assert.equal((await state(home)).total,1);assert.equal(sounds.size,1);
      result.checks.push('Open during full-screen stayed hidden until full-screen ended, without timing out.');
      await sample('finished');result.status='passed';await save();
    }catch(e){result.failure=await debug?.().catch(error=>({error:error.message}));await save();throw e;}
    finally{watcher.close();await closeBrowser();await stopPet(home);activeHome=null;}
  }
  const displays=await run('powershell.exe',['-NoProfile','-NonInteractive','-Command','Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Screen]::AllScreens.Length'],{windowsHide:true,timeout:10000});
  report.physicalMonitors=Number(displays.stdout.trim());
  assert.ok(Number.isInteger(report.physicalMonitors)&&report.physicalMonitors>0);
  report.multiMonitor='Classifier component checks only';
  report.status='passed';await save();
  console.log(JSON.stringify({root,status:report.status,browsers:Object.fromEntries(Object.entries(report.browsers).map(([name,r])=>[name,{status:r.status,checks:r.checks,f11:r.f11Keyboard}]))}));
}catch(e){report.status='failed';report.error=e.stack;await save();console.error(JSON.stringify({root,error:e.message}));process.exitCode=1;}
finally{await closeBrowser();if(activeHome)await stopPet(activeHome).catch(()=>{});await new Promise(r=>server.close(r));}
