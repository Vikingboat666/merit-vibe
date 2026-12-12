import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import vm from 'node:vm';
import { installNavigation, validRequest } from '../plugins/merit-vibe/adapters/dsh-navigation.mjs';

const sessionId = 'session-11111111-1111-4111-8111-111111111111';
test('navigation bridge rejects unauthenticated, stale and mismatched requests; acknowledges exact selection', async () => {
  await mkdir(resolve('.runtime'), { recursive:true });
  const home = await mkdtemp(resolve('.runtime/merit-navigation-'));
  let route, authorized = true; const routes = new Map();
  installNavigation({inject:(_deps,apply)=>apply({effect:f=>f(),webServer:{register:r=>{route=r;routes.set(r.path,r);}},connection:{admit:()=>authorized?{}:{rejection:401}}})}, home);
  const request = {requestId:'a'.repeat(32),sessionId,at:new Date().toISOString()};
  assert.equal(Boolean(validRequest({...request,sessionId:'../../x'})),false);
  assert.equal(Boolean(validRequest({...request,at:'2020-01-01'})),false);
  await writeFile(join(home,'dsh-navigation-request.json'),JSON.stringify(request));
  async function call(method,body,path='/merit-vibe/navigation') {
    const req = Readable.from(body?[JSON.stringify(body)]:[]); req.method=method;
    const result={status:200}; const res={setHeader(){},writeHead(n){result.status=n;},end(s){result.body=s;}};
    await routes.get(path).handler(req,res); return result;
  }
  authorized=false; assert.equal((await call('GET')).status,401);
  assert.equal((await call('POST',{sessionId,focused:true},'/merit-vibe/attention')).status,401);
  authorized=true; assert.deepEqual(JSON.parse((await call('GET')).body),request);
  assert.equal((await call('POST',{...request,requestId:'b'.repeat(32),selected:true})).status,409);
  assert.equal((await call('POST',{...request,selected:false})).status,409);
  assert.equal((await call('POST',{...request,selected:true})).status,200);
  assert.equal(JSON.parse(await readFile(join(home,'dsh-navigation-ack.json'),'utf8')).requestId,request.requestId);
  assert.equal((await call('POST',{sessionId:'../../x',focused:true},'/merit-vibe/attention')).status,400);
  await call('POST',{sessionId,focused:true,title:'private'},'/merit-vibe/attention');
  const attention=JSON.parse(await readFile(join(home,'dsh-attention.json'),'utf8'));
  assert.equal(attention.focused,true); assert.equal(attention.sessionId,sessionId); assert.ok(!('title' in attention));
  await call('POST',{sessionId:null,focused:true},'/merit-vibe/attention');
  assert.equal(JSON.parse(await readFile(join(home,'dsh-attention.json'),'utf8')).focused,false);
});

test('desktop client opens known chat, acknowledges selected ID once, ignores browser and archived chats', async () => {
  const code = await readFile(new URL('../plugins/merit-vibe/adapters/dsh-client.js',import.meta.url),'utf8');
  let plugin, tick, selected, opened=0, acks=0, archived=false, visibility, dispose;
  let focused=true, panel=null, modal=false;
  const events=new Map(), attention=[];
  const request={requestId:'a'.repeat(32),sessionId};
  const workspace={sessions:{list:{getSnapshot:()=>({byId:{[sessionId]:{}}})}},workspaces:{list:{getSnapshot:()=>({archivedSessionIds:archived?[sessionId]:[]})}},openSession:id=>{opened++;selected=id;},selection:{getSnapshot:()=>({sessionId:selected}),subscribe:()=>()=>{}}};
  const layout={panelInfo:{getSnapshot:()=>({activePanelId:panel}),subscribe:()=>()=>{}}};
  const sandbox={window:{__ModuleLoader__:{load:r=>{plugin=r.factory();}},addEventListener:(type,f)=>{events.set(type,f);},removeEventListener:type=>{events.delete(type);}},document:{visibilityState:'visible',hasFocus:()=>focused,querySelector:()=>modal?{}:null,addEventListener:(_type,f)=>{visibility=f;},removeEventListener:()=>{visibility=null;}},location:{protocol:'https:'},setInterval:f=>{tick=f;return 1;},clearInterval(){},fetch:async (url,options)=>{
    if(url.includes('/attention')) { attention.push(JSON.parse(options.body)); return {ok:true}; }
    return options.method?(acks++,{ok:true}):{ok:true,json:async()=>request};
  }};
  sandbox.AbortSignal = AbortSignal;
  vm.runInNewContext(code,sandbox);
  const ctx={get:name=>name==='layout'?layout:workspace,on(_type,f){dispose=f;}};
  plugin.apply(ctx); assert.equal(tick,undefined,'Browser must not consume desktop requests');
  sandbox.location.protocol='dsh-app:'; archived=true; plugin.apply(ctx);
  await new Promise(resolve=>setImmediate(resolve)); assert.equal(opened,0);
  archived=false; events.get('focus')();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(opened,1,'Focus must consume pending request even when the interval is suspended'); assert.equal(acks,1);
  await tick(); assert.equal(opened,1,'Acknowledged request must not reopen the chat');
  visibility(); await new Promise(resolve=>setImmediate(resolve)); assert.equal(opened,1);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(attention.at(-1),{sessionId,focused:true});
  focused=false; events.get('blur')(); await new Promise(resolve=>setImmediate(resolve));
  assert.equal(attention.at(-1).focused,false,'Blur clears attention immediately');
  focused=true; panel='plugins'; tick(); await new Promise(resolve=>setImmediate(resolve));
  assert.equal(attention.at(-1).focused,false,'Settings panel must not count as viewing a chat');
  panel=null; modal=true; tick(); await new Promise(resolve=>setImmediate(resolve));
  assert.equal(attention.at(-1).focused,false,'Modal must not count as viewing a chat');
  modal=false; selected='another-chat'; tick(); await new Promise(resolve=>setImmediate(resolve));
  assert.equal(attention.at(-1).sessionId,'another-chat');
  sandbox.document.visibilityState='hidden'; visibility(); await new Promise(resolve=>setImmediate(resolve));
  assert.equal(attention.at(-1).focused,false);
  dispose(); assert.equal(events.size,0); assert.equal(visibility,null);
});
