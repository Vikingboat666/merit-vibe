import {createHash,randomUUID} from 'node:crypto';
import {cp,mkdir,readFile,readdir,rename,writeFile,rm} from 'node:fs/promises';
import {join,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readJson,withStateLock} from './core.mjs';
const folders=['bin','lib','scripts','assets','adapters'];

async function contentHash(source) {
  const hash=createHash('sha256');
  async function visit(folder) {
    for(const entry of (await readdir(join(source,folder),{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))) {
      const path=join(folder,entry.name);
      if(entry.isDirectory())await visit(path);
      else if(entry.isFile()){hash.update(path.replaceAll('\\','/'));hash.update(await readFile(join(source,path)));}
    }
  }
  for(const folder of folders)await visit(folder);
  return hash.digest('hex');
}
export async function ensureRuntime(home,source=fileURLToPath(new URL('..',import.meta.url))) {
  const root=resolve(home,'runtime'),hash=await contentHash(source),target=join(root,hash);
  return withStateLock(home,async()=>{
    if((await readJson(join(target,'runtime.json')))?.hash===hash)return target;
    await mkdir(root,{recursive:true});
    const staging=join(root,'.staging-'+randomUUID());
    try {
      await mkdir(staging);
      for(const folder of folders)await cp(join(source,folder),join(staging,folder),{recursive:true});
      await writeFile(join(staging,'runtime.json'),JSON.stringify({schemaVersion:1,hash}));
      await rename(staging,target);
      return target;
    }finally{
      // Only remove the staging folder made by this invocation, under this data home.
      const checked=resolve(staging);
      if(checked.startsWith(root+sep)&&checked.slice(root.length+1).startsWith('.staging-'))await rm(checked,{recursive:true,force:true});
    }
  });
}
