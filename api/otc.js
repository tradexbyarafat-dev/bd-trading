// Vercel serverless alternative to the Cloudflare Pages Function.
// Browser calls /otc-api/v1/... -> vercel.json rewrite -> this function ->
// https://otcfeed.com/... with the key injected server-side ONLY for
// candles/stream (public endpoints never receive the key).
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'authorization, content-type');
  if (req.method === 'OPTIONS') return res.status(204).end();

  const raw = (req.query && req.query.path) || '';
  const parts = Array.isArray(raw) ? raw : String(raw).split('/');
  const path = '/' + parts.filter(Boolean).join('/');
  const allowed = ['/v1/symbols', '/v1/candles', '/v1/overview', '/v1/health', '/v1/stream'];
  if (!allowed.includes(path)) return res.status(404).json({ ok: false, error: 'Not found' });

  const headers = { Accept: 'application/json' };
  if (process.env.OTCFEED_API_KEY && (path === '/v1/candles' || path === '/v1/stream')) {
    headers.Authorization = 'Bearer ' + process.env.OTCFEED_API_KEY;
  }

  // Strip the proxy path param from the upstream query string.
  const u = new URL(req.url, 'http://localhost');
  u.searchParams.delete('path');
  const qs = u.searchParams.toString();
  const target = 'https://otcfeed.com' + path + (qs ? '?' + qs : '');

  try {
    const r = await fetch(target, { headers });
    if (path === '/v1/stream') {
      res.status(r.status);
      res.setHeader('Content-Type', 'text/event-stream');
      const reader = r.body.getReader();
      for (;;) { const { done, value } = await reader.read(); if (done) break; res.write(Buffer.from(value)); }
      return res.end();
    }
    const text = await r.text();
    res.setHeader('Content-Type', 'application/json');
    const ttl = path === '/v1/symbols' ? 300 : path === '/v1/health' ? 10 : 5;
    res.setHeader('Cache-Control', `public, s-maxage=${ttl}, stale-while-revalidate=30`);
    return res.status(r.status).send(text);
  } catch (e) {
    return res.status(502).json({ ok: false, error: 'Upstream unreachable' });
  }
}
