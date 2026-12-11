// BD TRADING â€” OTCFeed proxy (Netlify Function)
// Browser calls /otc-api/v1/... -> redirect -> this function -> otcfeed.com
// Key (env OTCFEED_API_KEY in Netlify UI) injected ONLY for candles/stream.
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, content-type',
};
const ALLOWED = ['/v1/symbols', '/v1/candles', '/v1/overview', '/v1/health', '/v1/stream'];

export const handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers: CORS, body: '' };
  }
  const rawPath = event.path.replace(/^\/.netlify\/functions\/otc-api/, '') || '/';
  const path = rawPath.startsWith('/') ? rawPath : '/' + rawPath;
  if (!ALLOWED.includes(path)) {
    return { statusCode: 404, headers: { ...CORS, 'Content-Type': 'application/json' }, body: JSON.stringify({ ok: false, error: 'Not found' }) };
  }
  const qs = event.rawQuery || '';
  const headers = { Accept: 'application/json' };
  if (process.env.OTCFEED_API_KEY && (path === '/v1/candles' || path === '/v1/stream')) {
    headers.Authorization = 'Bearer ' + process.env.OTCFEED_API_KEY;
  }
  try {
    const r = await fetch('https://otcfeed.com' + path + (qs ? '?' + qs : ''), { headers });
    if (path === '/v1/stream') {
      const text = await r.text();
      return { statusCode: r.status, headers: { ...CORS, 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' }, body: text };
    }
    const text = await r.text();
    const ttl = path === '/v1/symbols' ? 300 : path === '/v1/health' ? 10 : 5;
    return {
      statusCode: r.status,
      headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${ttl}, s-maxage=${ttl}` },
      body: text,
    };
  } catch (e) {
    return { statusCode: 502, headers: { ...CORS, 'Content-Type': 'application/json' }, body: JSON.stringify({ ok: false, error: 'Upstream unreachable' }) };
  }
};
