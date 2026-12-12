import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { atomicJson } from '../lib/core.mjs';

export function validRequest(value, now = Date.now()) {
  return value && /^[a-f0-9]{32}$/.test(value.requestId) &&
    /^session-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value.sessionId) &&
    Number.isFinite(Date.parse(value.at)) && Math.abs(now - Date.parse(value.at)) < 15000;
}
export function installNavigation(ctx, home) {
  ctx.inject(['webServer', 'connection'], scope => {
    let attentionWrites = Promise.resolve();
    scope.effect(() => scope.webServer.register({ kind:'exact', path:'/merit-vibe/attention', handler:async (req,res) => {
      const admission = scope.connection.admit(req);
      if ('rejection' in admission) { res.writeHead(admission.rejection); res.end(); return; }
      if (req.method !== 'POST') { res.writeHead(405); res.end(); return; }
      let body = ''; for await (const chunk of req) { body += chunk; if (body.length > 2048) { res.writeHead(413); res.end(); return; } }
      let input; try { input = JSON.parse(body); } catch { res.writeHead(400); res.end(); return; }
      if (!input || typeof input.focused !== 'boolean' || (input.sessionId !== null && !/^session-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(input.sessionId))) { res.writeHead(400); res.end(); return; }
      // Only store identity and attention state, never titles, messages, or page contents.
      const snapshot = { source:'deepseek-harness', sessionId:input.sessionId, focused:input.focused && input.sessionId !== null, at:new Date().toISOString() };
      attentionWrites = attentionWrites.catch(() => {}).then(() => atomicJson(join(home,'dsh-attention.json'), snapshot));
      await attentionWrites;
      res.setHeader('Cache-Control','no-store'); res.end('{}');
    }}), 'merit-vibe: desktop attention');
    const read = async () => { try { return JSON.parse(await readFile(join(home, 'dsh-navigation-request.json'), 'utf8')); } catch { return null; } };
    scope.effect(() => scope.webServer.register({ kind:'exact', path:'/merit-vibe/navigation', handler:async (req,res) => {
      const admission = scope.connection.admit(req);
      if ('rejection' in admission) { res.writeHead(admission.rejection); res.end(); return; }
      res.setHeader('Cache-Control','no-store');
      if (req.method === 'GET') {
        const query = new URL(req.url || '/', 'http://localhost').searchParams;
        await atomicJson(join(home,'dsh-navigation-ready.json'), { at:new Date().toISOString(), bridgeVersion:'0.4.3', clientVersion:query.get('clientVersion') || null, attentionError:(query.get('attentionError') || '').slice(0,160) });
        const request = await read();
        res.setHeader('Content-Type','application/json');
        res.end(JSON.stringify(validRequest(request) ? request : null));
      } else if (req.method === 'POST') {
        let body = ''; for await (const chunk of req) { body += chunk; if (body.length > 2048) { res.writeHead(413); res.end(); return; } }
        let ack; try { ack = JSON.parse(body); } catch { res.writeHead(400); res.end(); return; }
        const request = await read();
        if (!validRequest(request) || ack.requestId !== request.requestId || ack.sessionId !== request.sessionId || ack.selected !== true) { res.writeHead(409); res.end(); return; }
        await atomicJson(join(home,'dsh-navigation-ack.json'), { requestId:request.requestId, sessionId:request.sessionId, at:new Date().toISOString() });
        res.end('{}');
      } else { res.writeHead(405); res.end(); }
    }}), 'merit-vibe: desktop navigation');
  });
}
