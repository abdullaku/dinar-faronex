// Cloudflare Pages front door: serves the dashboard at a short address (faronex.pages.dev)
// by passing every request to the dinar-faronex Worker, where the real dashboard lives.
// If the Worker's address changes, add it at the top of this list.
const TARGETS = [
  'https://dinar-faronex.faronex.workers.dev',
  'https://dinar-faronex.abdulla-ku-pc.workers.dev',
];

export default {
  async fetch(req) {
    const url = new URL(req.url);
    let last;
    for (const base of TARGETS) {
      try {
        const res = await fetch(new Request(base + url.pathname + url.search, req));
        if (res.status < 500 && res.status !== 404) return res;
        last = res;
      } catch (e) { last = e; }
    }
    return last instanceof Response ? last : new Response('Dashboard is not reachable right now. Try again in a minute.', { status: 502 });
  },
};
