// BD TRADING — single Worker: serves the static site (ASSETS) and proxies
// /otc-api/* to OTCFeed (key injected server-side only for candles/stream).
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, content-type',
};
const ALLOWED = ['/v1/symbols', '/v1/candles', '/v1/overview', '/v1/health', '/v1/stream'];

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // Everything except /otc-api/* is served from static assets.
    if (!url.pathname.startsWith('/otc-api/')) {
      if (env.ASSETS) return env.ASSETS.fetch(request);
      return new Response('Not found', { status: 404, headers: CORS });
    }

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS });
    }

    const path = url.pathname.replace(/^\/otc-api/, '');
    if (!ALLOWED.includes(path)) {
      return Response.json({ ok: false, error: 'Not found' }, { status: 404, headers: CORS });
    }

    const cacheable = path === '/v1/overview' || path === '/v1/symbols' || path === '/v1/health';
    const cache = caches.default;
    const cacheKey = new Request('https://bd-otc-cache' + path + url.search);
    if (cacheable) {
      const hit = await cache.match(cacheKey);
      if (hit) return hit;
    }

    const headers = { Accept: 'application/json' };
    if (env.OTCFEED_API_KEY && (path === '/v1/candles' || path === '/v1/stream')) {
      headers.Authorization = 'Bearer ' + env.OTCFEED_API_KEY;
    }

    let upstream;
    try {
      upstream = await fetch('https://otcfeed.com' + path + url.search, { headers });
    } catch (e) {
      return Response.json({ ok: false, error: 'Upstream unreachable' }, { status: 502, headers: CORS });
    }

    if (path === '/v1/stream') {
      return new Response(upstream.body, {
        status: upstream.status,
        headers: { ...CORS, 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' },
      });
    }

    const ttl = path === '/v1/symbols' ? 300 : path === '/v1/health' ? 10 : 5;
    const text = await upstream.text();
    const out = new Response(text, {
      status: upstream.status,
      headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${ttl}` },
    });
    if (cacheable && upstream.ok) ctx.waitUntil(cache.put(cacheKey, out.clone()));
    return out;
  },
};
