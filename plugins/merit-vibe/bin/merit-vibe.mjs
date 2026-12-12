#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { dataHome, prepare, readJson, state, setSettings } from '../lib/core.mjs';
import { hook, settle } from '../lib/hooks.mjs';
import { claudeHook } from '../lib/adapters/claude-code.mjs';
import { resolveClaudeTarget } from '../lib/adapters/claude-targets.mjs';
import { workbuddyHook } from '../lib/adapters/workbuddy.mjs';
import { play } from '../lib/audio.mjs';
import { popupDemo } from '../lib/popup.mjs';
import { startPet, stopPet, controlPet } from '../lib/pet.mjs';
import { startServer } from '../lib/server.mjs';
import { translator, normalizeLanguage, catalogs } from '../lib/i18n.mjs';

const entry = fileURLToPath(import.meta.url);
async function running(home) {
  const info = await readJson(join(home, 'server.json'));
  if (!info || !Number.isInteger(info.port)) return null;
  try {
    const response = await fetch(`http://127.0.0.1:${info.port}/api/health`, { headers: { authorization: `Bearer ${info.token}` }, signal: AbortSignal.timeout(700) });
    if (response.ok && (await response.json()).app === 'merit-vibe') return info;
  } catch {}
  return null;
}
export async function main(args = process.argv.slice(2)) {
  const [command = 'help', arg] = args;
  const home = dataHome();
  const say=async(key,values)=>console.log((await translator(home))(key,values));
  if(command==='language'){
    if(arg!==undefined){
      const language=normalizeLanguage(arg);
      if(!language)throw new Error((await translator(home))('cli.invalidLanguage'));
      await setSettings(home,{language});
    }
    const t=await translator(home);
    const preference=t.preference==='auto'?t('language.auto'):catalogs[t.preference]?.['language.name']??t.preference;
    console.log(t(arg===undefined?'cli.languageStatus':'cli.languageChanged',{preference,language:arg===undefined?catalogs[t.language]['language.name']:preference}));
    return;
  }
  if (command === 'resolve-claude-session') {
    const target = await resolveClaudeTarget(home,arg);
    console.log(JSON.stringify({available:Boolean(target)}));
    return;
  }
  if (command === 'pet') {
    if (process.platform !== 'win32') throw new Error((await translator(home))('control.unsupportedOS'));
    await setSettings(home, { pet: true, enabled: true });
    await startPet(home, { show: true });
    const current = await readJson(join(home, 'pet-status.json'));
    await say(current?.fullScreenHidden?'cli.openFullscreen':'cli.open');
    return;
  }
  if (command === 'pet-hide') { await controlPet(home, 'hide'); await say('cli.hidden'); return; }
  if (command === 'pet-stop') { await stopPet(home); await say('cli.stopped'); return; }
  if (command === 'popup-demo') {
    console.log(await popupDemo(home, arg === undefined ? 30000 : Number(arg), (await state(home)).settings.volume, args.includes('--inspect')));
    return;
  }
  if (command === 'hook' || command === 'hook-claude' || command === 'hook-workbuddy') {
    // Hooks never alter agent control flow, and stdout must contain only valid JSON.
    try {
      let input = '';
      for await (const chunk of process.stdin) { input += chunk; if (input.length > 2 * 1024 * 1024) throw new Error('Oversized hook'); }
      await (command === 'hook-workbuddy' ? workbuddyHook : command === 'hook-claude' ? claudeHook : hook)(home, JSON.parse(input));
    } catch (e) { process.stderr.write(`merit-vibe: ${e.message}\n`); }
    process.stdout.write('{}\n');
    return;
  }
  if (command === 'settle') { await settle(home, arg); return; }
  if (command === 'status') { console.log(JSON.stringify(await state(home), null, 2)); return; }
  if (command === 'mute' || command === 'unmute') { console.log(JSON.stringify(await setSettings(home, { sound: command === 'unmute' }))); return; }
  if (command === 'volume') { console.log(JSON.stringify(await setSettings(home, { volume: Number(arg) }))); return; }
  if (command === 'demo') {
    const tokens = arg === undefined ? 30000 : Number(arg);
    if (!Number.isSafeInteger(tokens) || tokens < 0 || tokens > 1e12) throw new Error('Invalid token count');
    await prepare(home);
    await play(home, tokens, (await state(home)).settings.volume);
    const t=await translator(home);
    console.log(t('cli.demo',{tokens:t.number(tokens)}));
    return;
  }
  if (command === 'serve') {
    const existing = await running(home);
    if (existing) { console.log(`http://127.0.0.1:${existing.port}/#${existing.token}`); return; }
    const app = await startServer(home);
    console.log(app.url);
    for (const sig of ['SIGINT', 'SIGTERM']) process.once(sig, () => app.close().then(() => process.exit(0)));
    return;
  }
  if (command === 'open') {
    await prepare(home);
    let info = await running(home);
    if (!info) {
      const child = spawn(process.execPath, [entry, 'serve'], { detached: true, stdio: 'ignore', windowsHide: true, env: { ...process.env, MERIT_VIBE_HOME: home } });
      await new Promise((res, rej) => { child.once('spawn', res); child.once('error', rej); });
      child.unref();
      for (let i = 0; i < 30 && !info; i++) { await delay(100); info = await running(home); }
    }
    if (!info) throw new Error('Unable to start wooden-fish view');
    // The host skill opens this URL in its own browser panel. No forced popups.
    console.log(`http://127.0.0.1:${info.port}/#${info.token}`);
    return;
  }
  if (command === 'doctor') {
    console.log(JSON.stringify({ node: process.version, platform: process.platform, dataDirectory: home, viewer: Boolean(await running(home)),
      hookTrust: (await translator(home))('cli.doctorTrust'),
      tokenSupport: 'Codex rollout adapter; missing or reset counters are reported as unknown.' }, null, 2));
    return;
  }
  if (command === 'close') {
    const info = await running(home);
    if (info) await fetch(`http://127.0.0.1:${info.port}/api/shutdown`, { method: 'POST', headers: { authorization: `Bearer ${info.token}` }, signal: AbortSignal.timeout(1500) });
    await say('cli.serverStopped');
    return;
  }
  console.log('merit-vibe: pet | pet-hide | pet-stop | status | demo [tokens] | mute | unmute | volume 0..1 | language [auto|en|zh-Hans|zh-Hant|ja|ko] | doctor');
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch(e => { console.error(`merit-vibe: ${e.message}`); process.exitCode = 1; });
}
