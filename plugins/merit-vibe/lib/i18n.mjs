import {readFile} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';

export const languages=Object.freeze(JSON.parse(await readFile(new URL('../assets/locales/index.json',import.meta.url),'utf8')));
export const languageChoices=Object.freeze(['auto',...languages]);
export const catalogs=Object.fromEntries(await Promise.all(languages.map(async language=>[
  language,JSON.parse(await readFile(new URL('../assets/locales/'+language+'.json',import.meta.url),'utf8'))
])));

export function normalizeLanguage(value) {
  if(typeof value!=='string')return null;
  const tag=value.trim().replaceAll('_','-').toLowerCase();
  if(tag==='auto')return 'auto';
  if(/^zh(?:-|$)/.test(tag))return /(?:^|-)(hant|tw|hk|mo)(?:-|$)/.test(tag)?'zh-Hant':'zh-Hans';
  return languages.find(language=>tag===language.toLowerCase()||tag.startsWith(language.toLowerCase()+'-'))??null;
}
export function resolveLanguage(preference='auto',systemLanguage='en') {
  const selected=normalizeLanguage(preference??'auto');
  if(!selected)return 'en';
  if(selected&&selected!=='auto')return selected;
  const system=normalizeLanguage(systemLanguage);
  return system&&system!=='auto'?system:'en';
}
export function translate(language,key,values={}) {
  const text=catalogs[resolveLanguage(language)]?.[key]??catalogs.en[key]??key;
  return text.replace(/\{(\w+)\}/g,(match,name)=>Object.hasOwn(values,name)?String(values[name]):match);
}
let systemLanguage;
export async function getSystemLanguage() {
  if(!systemLanguage)systemLanguage=(async()=>{
    if(process.platform==='win32'){
      try{
        const {stdout}=await promisify(execFile)('powershell.exe',['-NoProfile','-NonInteractive','-File',fileURLToPath(new URL('../scripts/localization.ps1',import.meta.url)),'-SystemLanguage'],{windowsHide:true,timeout:5000});
        return stdout.trim()||'en';
      }catch{}
    }
    return Intl.DateTimeFormat().resolvedOptions().locale;
  })();
  return systemLanguage;
}
export async function translator(home) {
  let preference='auto';
  try{preference=JSON.parse(await readFile(join(home,'settings.json'),'utf8')).language??'auto';}catch{}
  const language=resolveLanguage(preference,normalizeLanguage(preference)==='auto'?await getSystemLanguage():'en');
  const t=(key,values)=>translate(language,key,values);
  t.language=language;t.preference=preference;
  t.number=value=>new Intl.NumberFormat(language,{maximumFractionDigits:0}).format(value);
  return t;
}
