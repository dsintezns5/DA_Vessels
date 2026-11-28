/**
 * DA Vessels — Минимальный CORS-релей для DonationAlerts REST API (Cloudflare Worker)
 *
 * Зачем нужен:
 *   REST API DonationAlerts не возвращает заголовок Access-Control-Allow-Origin,
 *   поэтому браузер на GitHub Pages не может прочитать ответы /user/oauth и
 *   /centrifuge/subscribe. Сам WebSocket (wss://centrifugo.donationalerts.com)
 *   подключается из браузера НАПРЯМУЮ и через релей не проходит.
 *
 * Безопасность:
 *   - Строгий белый список из 3 путей DonationAlerts API.
 *   - Не хранит и не логирует токены или тела запросов/ответов.
 *   - Пробрасывает только заголовки Authorization и Content-Type.
 *   - Опционально ограничивает Origin через переменную среды ALLOWED_ORIGIN.
 *
 * Деплой:
 *   1. Cloudflare Dashboard → Workers & Pages → Create Worker
 *   2. Вставьте этот файл и нажмите Deploy
 *   3. (Опционально) Variables → ALLOWED_ORIGIN = "https://<user>.github.io"
 */

const DA_ORIGIN = 'https://www.donationalerts.com';

const ALLOWED_ROUTES = new Map([
  ['/api/v1/user/oauth', new Set(['GET'])],
  ['/api/v1/centrifuge/subscribe', new Set(['POST'])],
  ['/api/v1/alerts/donations', new Set(['GET'])],
]);

function corsHeaders(request, env) {
  const configured = (env && env.ALLOWED_ORIGIN ? String(env.ALLOWED_ORIGIN).trim() : '') || '*';
  const reqOrigin = request.headers.get('Origin') || '';
  let allowOrigin = configured;

  if (configured !== '*') {
    const allowedList = configured.split(',').map((s) => s.trim()).filter(Boolean);
    allowOrigin = allowedList.includes(reqOrigin) ? reqOrigin : allowedList[0] || '';
  }

  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
}

function jsonError(status, message, headers) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...headers,
    },
  });
}

export default {
  async fetch(request, env) {
    const cors = corsHeaders(request, env);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '');

    // Health-check endpoint
    if (path === '' || path === '/health') {
      return new Response(JSON.stringify({ ok: true, service: 'da-vessels-relay' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8', ...cors },
      });
    }

    const allowedMethods = ALLOWED_ROUTES.get(path);
    if (!allowedMethods || !allowedMethods.has(request.method)) {
      return jsonError(403, 'Path or method not allowed by relay allowlist.', cors);
    }

    const auth = request.headers.get('Authorization');
    if (!auth || !auth.startsWith('Bearer ')) {
      return jsonError(401, 'Missing Bearer Authorization header.', cors);
    }

    // Preserve safe pagination query for /alerts/donations
    const upstreamUrl = new URL(path, DA_ORIGIN);
    if (path === '/api/v1/alerts/donations') {
      const page = url.searchParams.get('page');
      if (page && /^\d+$/.test(page)) {
        upstreamUrl.searchParams.set('page', page);
      }
    }

    const upstreamHeaders = new Headers();
    upstreamHeaders.set('Authorization', auth);
    upstreamHeaders.set('Accept', 'application/json');
    const contentType = request.headers.get('Content-Type');
    if (contentType && request.method === 'POST') {
      upstreamHeaders.set('Content-Type', contentType);
    }

    try {
      const upstreamRes = await fetch(upstreamUrl.toString(), {
        method: request.method,
        headers: upstreamHeaders,
        body: request.method === 'POST' ? await request.text() : undefined,
      });

      const body = await upstreamRes.arrayBuffer();
      const resHeaders = new Headers(cors);
      resHeaders.set(
        'Content-Type',
        upstreamRes.headers.get('Content-Type') || 'application/json; charset=utf-8'
      );
      resHeaders.set('Cache-Control', 'no-store');

      return new Response(body, {
        status: upstreamRes.status,
        headers: resHeaders,
      });
    } catch (err) {
      return jsonError(502, 'Upstream DonationAlerts request failed.', cors);
    }
  },
};
