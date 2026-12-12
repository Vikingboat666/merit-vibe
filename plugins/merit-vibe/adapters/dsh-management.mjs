import { settings, setSettings, state, prepare, atomicJson, readJson } from '../lib/core.mjs';
import { join } from 'node:path';
import { startPet, stopPet, controlPet } from '../lib/pet.mjs';
import { translator, languageChoices, catalogs } from '../lib/i18n.mjs';

const actions = ['open','hide','exit','mute','unmute','status','language'];
export function createManagementTool(home) {
  return {
    name:'merit_vibe_control',
    description:catalogs.en['management.description']+' Use only when the user asks to manage Merit Vibe. Supports 中文、English、日本語、한국어.',
    parameters:{type:'object',properties:{action:{type:'string',enum:actions},language:{type:'string',enum:languageChoices}},required:['action'],additionalProperties:false},
    output:{schema:{type:'string'},render:(_args,value)=>[{type:'text',text:value}]},
    async execute(args) {
      if (!args || !actions.includes(args.action) || Object.keys(args).some(key=>!['action','language'].includes(key)) || (args.action!=='language'&&'language' in args)) throw new Error('Invalid wooden-fish action');
      if(args.action==='language'&&args.language!==undefined)await setSettings(home,{language:args.language});
      const t=await translator(home);
      if(args.action==='language'){
        const preference=t.preference==='auto'?t('language.auto'):catalogs[t.preference]?.['language.name']??t.preference;
        return t(args.language===undefined?'cli.languageStatus':'cli.languageChanged',{preference,language:args.language===undefined?catalogs[t.language]['language.name']:preference});
      }
      if (args.action==='open') {
        await setSettings(home,{enabled:true,pet:true});await startPet(home,{show:true});
        const current=await readJson(join(home,'pet-status.json'));
        return t(current?.fullScreenHidden?'cli.openFullscreen':'cli.open');
      }
      if (args.action==='hide') {await controlPet(home,'hide');return t('cli.hidden');}
      if (args.action==='exit') {await stopPet(home);return t('cli.stopped');}
      if (args.action==='mute'||args.action==='unmute') {
        await setSettings(home,{sound:args.action==='unmute'});
        const config=await settings(home);
        return t(args.action==='mute'?'management.muted':'management.unmuted')+(config.enabled?'':' '+t('control.openAgain'));
      }
      const result=await state(home);
      return t('management.status',{today:t.number(result.today),total:t.number(result.total),state:t(result.settings.enabled?'management.running':'management.paused')});
    }
  };
}
export function installManagement(ctx,home) {
  // Optional injection preserves completion delivery on hosts lacking model tools.
  return ctx.inject(['tools'],scope=>{
    scope.tools.register(createManagementTool(home));
    void prepare(home).then(()=>atomicJson(join(home,'dsh-management-status.json'),{ready:true,version:1,pid:process.pid,loadedAt:new Date().toISOString()})).catch(()=>{});
  });
}
