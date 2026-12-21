// Dinar / Dollar live board — scrapes the source site every 30 s and serves a dashboard.
// Run:  node server.js        then open http://localhost:3000
// No dependencies (Node 18+).

const http = require('http');
const fs = require('fs');
const path = require('path');

const CONFIG = {
  source: process.env.SOURCE_URL || 'https://khakishaqlawa.com/',
  // The site's own JSON feed (same numbers as the page); the HTML page is the fallback.
  api: process.env.API_URL || 'https://khakishaqlawa.com/api/rates.php?scope=public',
  intervalMs: 30_000,                // 30 s = twice a minute
  port: Number(process.env.PORT) || 3000,
  // Price of $100 in IQD is expected in this range; anything else on the page is ignored.
  min: Number(process.env.MIN_PRICE) || 100_000,
  max: Number(process.env.MAX_PRICE) || 250_000,
  // Optional: a regex with one capture group that picks the price exactly, e.g. 'دۆلار[^0-9٠-٩]*([0-9٠-٩,٬.]+)'
  pattern: process.env.PRICE_REGEX || '',
  historyFile: path.join(__dirname, 'history.json'),
};

let history = [];
try { history = JSON.parse(fs.readFileSync(CONFIG.historyFile, 'utf8')); } catch {}
let state = { status: 'starting', error: null, lastTry: null };

// Arabic-Indic and Persian digits -> Latin
const toLatin = s => s.replace(/[٠-٩]/g, d => d.charCodeAt(0) - 0x660).replace(/[۰-۹]/g, d => d.charCodeAt(0) - 0x6f0);

function textOf(html) {
  return toLatin(html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' '));
}

const num = s => Number(String(s).replace(/[,٬\s]/g, ''));

function extract(html) {
  const text = textOf(html);
  if (CONFIG.pattern) {
    const m = text.match(new RegExp(CONFIG.pattern));
    if (m) return { sell: num(m[1]), buy: m[2] ? num(m[2]) : null };
  }
  // Heuristic: numbers like 146,500 or 146500 within the expected range.
  const found = (text.match(/\d{1,3}(?:[,٬]\d{3})+|\d{5,7}/g) || [])
    .map(num).filter(n => n >= CONFIG.min && n <= CONFIG.max);
  if (!found.length) return null;
  return { sell: found[0], buy: found[1] ?? null };
}

const get = url => fetch(url + (url.includes('?') ? '&' : '?') + '_=' + Date.now(), {
  headers: { 'user-agent': 'Mozilla/5.0 (dinar-board)' }, cache: 'no-store', signal: AbortSignal.timeout(15_000),
}).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r; });

async function fromApi() {
  const j = await (await get(CONFIG.api)).json();
  const row = (j.rows || []).find(r => r.e_name === 'IQD');
  if (!row) throw new Error('IQD not in API');
  return { sell: num(row.sell), buy: num(row.buy) };
}

async function fromPage() {
  // On the page IQD shows as: "IQD دینار  <buy> <sell>"
  const text = textOf(await (await get(CONFIG.source)).text());
  const m = CONFIG.pattern ? text.match(new RegExp(CONFIG.pattern)) : text.match(/IQD\D*?([\d,]+)\s+([\d,]+)/);
  if (m) return CONFIG.pattern ? { sell: num(m[1]), buy: m[2] ? num(m[2]) : null } : { buy: num(m[1]), sell: num(m[2]) };
  const p = extract(text);
  if (!p) throw new Error('Price not found on the page');
  return p;
}

async function poll() {
  state.lastTry = Date.now();
  try {
    let p;
    try { p = await fromApi(); } catch (e) { console.warn('API failed (' + e.message + '), reading page'); p = await fromPage(); }
    if (!(p.sell >= CONFIG.min && p.sell <= CONFIG.max)) throw new Error('Unexpected price ' + p.sell);
    history.push({ t: Date.now(), ...p });
    history = history.slice(-2880 * 7); // keep ~7 days at 30 s
    fs.writeFile(CONFIG.historyFile, JSON.stringify(history), () => {});
    state = { status: 'ok', error: null, lastTry: state.lastTry };
    console.log(new Date().toLocaleTimeString(), p);
  } catch (e) {
    state = { status: 'error', error: e.message, lastTry: state.lastTry };
    console.error(new Date().toLocaleTimeString(), 'fetch failed:', e.message);
  }
}

poll();
setInterval(poll, CONFIG.intervalMs);

const pub = path.join(__dirname, 'public');
http.createServer((req, res) => {
  if (req.url.startsWith('/api/price')) {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    return res.end(JSON.stringify({ ...state, source: CONFIG.source, interval: CONFIG.intervalMs, history }));
  }
  const file = path.join(pub, req.url === '/' ? 'index.html' : path.normalize(req.url).replace(/^[/\\]+/, ''));
  if (!file.startsWith(pub)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'content-type': file.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/octet-stream' });
    res.end(buf);
  });
}).listen(CONFIG.port, () => console.log(`Board: http://localhost:${CONFIG.port}  (source ${CONFIG.source}, every ${CONFIG.intervalMs / 1000}s)`));
