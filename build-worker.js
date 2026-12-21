// Builds worker.js (one file to paste into Cloudflare Workers) from public/index.html.
// Run: node build-worker.js
const fs = require('fs');
const html = fs.readFileSync(__dirname + '/public/index.html', 'utf8');

const worker = `// Dinar / Dollar live board for Cloudflare Workers.
// Paste this whole file into a new Worker and press Deploy. No settings needed.
// Each open screen asks /api/price every 30 s; the worker reads the live price from the source site.

const API = 'https://khakishaqlawa.com/api/rates.php?scope=public';
const PAGE = 'https://khakishaqlawa.com/';
const HTML = ${JSON.stringify(html)};

const num = s => Number(String(s).replace(/[,\\s]/g, ''));
const get = url => fetch(url + (url.includes('?') ? '&' : '?') + '_=' + Date.now(), {
  headers: { 'user-agent': 'Mozilla/5.0 (dinar-board)' }, cf: { cacheTtl: 0 },
}).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r; });

async function price() {
  try {
    const j = await (await get(API)).json();
    const row = (j.rows || []).find(r => r.e_name === 'IQD');
    if (row) return { sell: num(row.sell), buy: num(row.buy) };
  } catch {}
  // Fallback: read the page. IQD shows as "IQD دینار <buy> <sell>"
  const text = (await (await get(PAGE)).text()).replace(/<script[\\s\\S]*?<\\/script>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\\s+/g, ' ');
  const m = text.match(/IQD\\D*?([\\d,]+)\\s+([\\d,]+)/);
  if (!m) throw new Error('Price not found');
  return { buy: num(m[1]), sell: num(m[2]) };
}

export default {
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === '/api/price') {
      let body;
      try {
        const p = await price();
        if (!(p.sell > 100000 && p.sell < 250000)) throw new Error('Unexpected price ' + p.sell);
        body = { status: 'ok', t: Date.now(), ...p, source: PAGE, interval: 30000 };
      } catch (e) {
        body = { status: 'error', error: e.message, source: PAGE };
      }
      return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
    }
    return new Response(HTML, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  },
};
`;
fs.writeFileSync(__dirname + '/worker.js', worker);
console.log('worker.js written,', worker.length, 'bytes');
