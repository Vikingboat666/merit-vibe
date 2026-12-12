import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { readFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { state, prepare, atomicJson, readJson, setSettings } from './core.mjs';
import { wave } from './audio.mjs';

export async function startServer(home, port = 0) {
  await prepare(home);
  const token = randomBytes(24).toString('hex');
  const files = new Map([
    ['/', ['index.html', 'text/html; charset=utf-8']],
    ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
    ['/style.css', ['style.css', 'text/css; charset=utf-8']]
  ]);
  const server = createServer(async (req, res) => {
    const origin = `http://127.0.0.1:${server.address().port}`;
    const send = (code, body, type = 'application/json; charset=utf-8') => {
      res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; media-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'" });
      res.end(Buffer.isBuffer(body) || typeof body === 'string' ? body : JSON.stringify(body));
    };
    try {
      if (req.headers.host !== `127.0.0.1:${server.address().port}` || (req.headers.origin && req.headers.origin !== origin)) return send(403, { error: 'Forbidden origin' });
      const url = new URL(req.url, origin);
      if (req.method === 'GET' && files.has(url.pathname)) {
        const [file, type] = files.get(url.pathname);
        return send(200, await readFile(new URL(`../web/${file}`, import.meta.url)), type);
      }
      if (req.headers.authorization !== `Bearer ${token}`) return send(401, { error: 'Open the URL printed by merit-vibe open' });
      if (req.method === 'GET' && url.pathname === '/api/state') return send(200, await state(home));
      if (req.method === 'GET' && url.pathname === '/api/health') return send(200, { app: 'merit-vibe', version: '0.1.0' });
      if (req.method === 'POST' && url.pathname === '/api/shutdown') {
        send(200, { stopped: true });
        setTimeout(() => { server.closeAllConnections(); server.close(); }, 100).unref();
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/sound') {
        const n = Number(url.searchParams.get('tokens'));
        if (!Number.isSafeInteger(n) || n < 0 || n > 1e12) return send(400, { error: 'Invalid tokens' });
        return send(200, wave(n, 0.8), 'audio/wav');
      }
      if (req.method === 'POST' && url.pathname === '/api/settings') {
        let body = '';
        for await (const chunk of req) { body += chunk; if (body.length > 1024) return send(413, { error: 'Too large' }); }
        try { return send(200, await setSettings(home, JSON.parse(body))); }
        catch { return send(400, { error: 'Invalid settings' }); }
      }
      return send(404, { error: 'Not found' });
    } catch { if (!res.headersSent) send(500, { error: 'Unable to read local data' }); else res.end(); }
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
  const info = { port: server.address().port, token, pid: process.pid };
  try { await atomicJson(join(home, 'server.json'), info); }
  catch (error) { server.close(); throw error; }
  return { server, info, url: `http://127.0.0.1:${info.port}/#${token}`, close: async () => {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    if ((await readJson(join(home, 'server.json')))?.token === token) await unlink(join(home, 'server.json')).catch(() => {});
  } };
}
