const $ = id => document.getElementById(id);
const token = location.hash.slice(1) || sessionStorage.getItem('merit-token');
if (token) { sessionStorage.setItem('merit-token', token); history.replaceState(null, '', '/'); }
let current = { settings: { sound: true, volume: 0.55 } }, seen = null, audio, animating = false;
const queue = [];
const format = n => new Intl.NumberFormat('zh-CN', { notation: n >= 10000 ? 'compact' : 'standard', maximumFractionDigits: 1 }).format(n);
async function request(path, body) {
  const response = await fetch(path, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  if (!response.ok) throw new Error(response.status === 401 ? '请通过插件重新打开木鱼页面' : '本地连接暂不可用');
  return response;
}
function animate(tokens, demo = false) {
  const energy = tokens === null ? .12 : Math.min(1, Math.log10(1 + tokens / 1000) / 3);
  const width = 510 - energy * 170, height = width * 330 / 420;
  // SVG attributes keep CSP strict and scale the wooden fish around its center.
  $('fish').querySelector('svg').setAttribute('viewBox', `${(420 - width) / 2} ${(330 - height) / 2} ${width} ${height}`);
  $('fish').classList.remove('strike'); $('merit-label').classList.remove('rise');
  void $('fish').offsetWidth;
  $('fish').classList.add('strike'); $('merit-label').classList.add('rise');
  $('merit-label').textContent = demo ? '一声清响' : '功德 +1';
  $('activity').textContent = demo ? '试敲 · 不增加功德' : '本轮已结束，功德已记下';
  $('usage').textContent = tokens === null ? '本轮 token 用量不可用 · 基础力度' : `${demo ? '模拟' : '本轮'} ${tokens.toLocaleString()} token`;
}
async function drain() {
  if (animating) return;
  animating = true;
  while (queue.length) { animate(queue.shift().tokens); await new Promise(r => setTimeout(r, 1800)); }
  animating = false;
}
async function preview() {
  try {
    const n = Number($('power').value);
    if (current.settings.sound) {
      audio ||= new AudioContext();
      await audio.resume();
      const response = await request(`/api/sound?tokens=${n}`);
      const buffer = await audio.decodeAudioData(await response.arrayBuffer());
      const source = audio.createBufferSource(), gain = audio.createGain();
      source.buffer = buffer; gain.gain.value = current.settings.volume;
      source.connect(gain).connect(audio.destination); source.start();
    }
    animate(n, true);
  } catch (e) { $('diagnostic').hidden = false; $('diagnostic').textContent = e.message; }
}
async function poll() {
  try {
    current = await (await request('/api/state')).json();
    $('connection').textContent = current.active ? `Codex 正在工作 · ${current.active} 轮` : '本地服务已连接';
    $('today').textContent = current.today; $('total').textContent = current.total; $('tokens').textContent = format(current.knownTokens);
    $('mute').textContent = current.settings.sound ? '声音已开启' : '已静音';
    $('mute').setAttribute('aria-pressed', String(!current.settings.sound));
    if (document.activeElement !== $('volume')) $('volume').value = current.settings.volume;
    if (seen !== null) { queue.push(...current.records.filter(r => !seen.has(r.id)).reverse()); void drain(); }
    seen = new Set(current.records.map(r => r.id));
    if (current.active && !animating) $('activity').textContent = '正在积累，静候一声清响';
    $('diagnostic').hidden = !current.diagnostic;
    if (current.diagnostic) $('diagnostic').textContent = current.diagnostic.message;
    if (current.records.length) {
      $('history').replaceChildren(...current.records.slice(0, 8).map(r => {
        const li = document.createElement('li'), time = document.createElement('span'), amount = document.createElement('span'), merit = document.createElement('b');
        time.textContent = new Date(r.completedAt).toLocaleString('zh-CN', { month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit' });
        amount.textContent = r.tokens === null ? '用量不可用' : `${format(r.tokens)} token`;
        merit.textContent = '+1 功德'; li.append(time, amount, merit); return li;
      }));
    }
  } catch (e) { $('connection').textContent = e.message; }
}
$('try').addEventListener('click', preview);
$('fish').addEventListener('click', preview);
async function configure(patch) {
  try { await request('/api/settings', patch); await poll(); }
  catch (e) { $('connection').textContent = e.message; }
}
$('mute').addEventListener('click', () => configure({ sound: !current.settings.sound }));
$('volume').addEventListener('change', () => configure({ volume: Number($('volume').value) }));
await poll();
setInterval(poll, 1500);
