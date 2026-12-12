import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,writeFile,access} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {buildRelease} from '../scripts/build-release.mjs';
import {locateWorkBuddy,locateDsh} from '../plugins/merit-vibe/lib/host-paths.mjs';

test('one relocated release preserves separate host hooks and a self-contained DSH bundle',async()=>{
  const root=await mkdtemp(resolve(".runtime/release 中文 ' "));
  const result=await buildRelease(root);
  const loaded=[];
  for(const host of ['codex','claude','codebuddy']) {
    const manifestPath=`.${host}-plugin/plugin.json`;
    const sourceManifest=await readFile(join('plugins/merit-vibe',manifestPath),'utf8');
    assert.equal(await readFile(join(result.plugin,manifestPath),'utf8'),sourceManifest);
    const catalog=host==='codex'?'.agents/plugins/marketplace.json':`.${host}-plugin/marketplace.json`;
    assert.equal(await readFile(join(result.output,catalog),'utf8'),await readFile(catalog,'utf8'));
    const manifest=JSON.parse(sourceManifest);
    await access(join(result.plugin,manifest.hooks));
    loaded.push(manifest.hooks);
    assert.equal(manifest.version,result.version);
  }
  assert.equal(new Set(loaded).size,3,'host-specific hooks must not overwrite or load each other');
  await assert.rejects(access(join(result.plugin,'hooks/hooks.json')),'a default hook file would be auto-loaded by other hosts');
  const pkg=JSON.parse(await readFile(join(result.dsh,'package.json'),'utf8'));
  const patch=await readFile(join(result.dsh,pkg.dsh.bundle.patch),'utf8');
  assert.ok(!/[A-Z]:[\\/]/i.test(patch),'bundle configuration must survive relocation');
  for(const entry of Object.values(pkg.exports))await access(join(result.dsh,entry));
  for(const root of [result.plugin,result.dsh]){
    for(const language of ['en','zh-Hans','zh-Hant','ja','ko'])await access(join(root,'assets/locales',language+'.json'));
    await access(join(root,'scripts/localization.ps1'));
  }
  const client=await readFile(join(result.dsh,pkg.exports['./client']),'utf8');
  assert.ok(client.includes(`id:'${pkg.name}'`),'client module ID must match the installed package');
});

test('host discovery supports custom install/config folders and rejects a foreign registered executable',async()=>{
  const root=await mkdtemp(resolve('.runtime/host-discovery-'));
  const app=join(root,'非默认安装 目录'),config=join(root,'独立配置');
  await mkdir(join(app,'resources/app.asar.unpacked/cli/dist'),{recursive:true});
  await writeFile(join(app,'WorkBuddy.exe'),'fixture');
  await writeFile(join(app,'resources/app.asar.unpacked/cli/dist/codebuddy-lite-wb.mjs'),'fixture');
  await mkdir(join(config,'binaries/node/versions/22.22.2'),{recursive:true});
  await writeFile(join(config,'binaries/node/versions/22.22.2/node.exe'),'fixture');
  const host=await locateWorkBuddy({configDir:config,lookup:async()=>join(app,'WorkBuddy.exe')});
  assert.equal(host.configDir,config);assert.equal(host.env.CODEBUDDY_CONFIG_DIR,config);
  assert.equal(host.prefix[0],join(app,'resources/app.asar.unpacked/cli/dist/codebuddy-lite-wb.mjs'));
  await assert.rejects(locateWorkBuddy({lookup:async()=>join(app,'Other.exe')}));
  await writeFile(join(app,'resources/app.asar'),'fixture');
  await writeFile(join(app,'DeepSeek Harness.exe'),'fixture');
  const dsh=await locateDsh({lookup:async()=>join(app,'DeepSeek Harness.exe')});
  assert.equal(dsh.file,join(app,'DeepSeek Harness.exe'));
  assert.equal(dsh.env.ELECTRON_RUN_AS_NODE,'1');
});

test('WorkBuddy launcher selects the recorded active version instead of a staged newer version',async()=>{
  const root=await mkdtemp(resolve('.runtime/host-discovery-'));
  const app=join(root,'WorkBuddy'),config=join(root,'config');
  const cliDir='resources/app.asar.unpacked/cli/dist';
  await mkdir(join(config,'binaries/node/versions/22.22.2'),{recursive:true});
  await writeFile(join(config,'binaries/node/versions/22.22.2/node.exe'),'fixture');
  for(const version of ['5.12.3','5.12.4']){
    await mkdir(join(app,'versions',version,cliDir),{recursive:true});
    await writeFile(join(app,'versions',version,cliDir,'codebuddy-lite-wb.mjs'),'fixture');
  }
  await writeFile(join(app,'WorkBuddy.exe'),'fixture');
  await writeFile(join(app,'activation.record'),'WB-ACTIVATION-1\r\n1\r\nhealthy\r\n5.12.3\r\n-\r\n');
  const host=await locateWorkBuddy({appDir:app,configDir:config});
  assert.equal(host.prefix[0],join(app,'versions','5.12.3',cliDir,'codebuddy-lite-wb.mjs'));
});
