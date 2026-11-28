import { BUILT_IN_DA_APP } from '../core/config.js';
import { cleanAccessToken, inspectJwtToken } from './oauth.js';

const DA_API_ORIGIN = 'https://www.donationalerts.com';

export class DAApiError extends Error {
  constructor(message, { code = 'api_error', status = 0, corsBlocked = false, details = null } = {}) {
    super(message);
    this.name = 'DAApiError';
    this.code = code;
    this.status = status;
    this.corsBlocked = corsBlocked;
    this.details = details;
  }
}

function normalizeRelayBase(relayUrl) {
  const s = String(relayUrl || '').trim().replace(/\/+$/, '');
  if (!s) return '';
  try {
    const u = new URL(s);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
    return u.origin + u.pathname.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

async function rawRequest(baseUrl, path, { method = 'GET', token, body, useCustomHeader = false } = {}) {
  const cleanToken = cleanAccessToken(token);
  const url = `${baseUrl}${path}`;
  const headers = {
    Accept: 'application/json',
  };
  if (useCustomHeader) {
    headers['X-DA-Token'] = cleanToken;
  } else {
    headers.Authorization = `Bearer ${cleanToken}`;
  }
  const init = { method, headers, mode: 'cors', cache: 'no-store' };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }

  let res;
  try {
    res = await fetch(url, init);
  } catch (err) {
    throw new DAApiError(
      'Запрос заблокирован CORS или сеть недоступна.',
      { code: 'network_or_cors', corsBlocked: true, details: err }
    );
  }

  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }

  if (res.status === 401) {
    const upstreamMsg =
      (json && (json.message || json.error || json.error_description)) ||
      (text ? text.replace(/<[^>]+>/g, ' ').trim().slice(0, 120) : '');
    const upstreamHost = res.headers.get('X-Relay-Upstream-Host') || '';
    const jwt = inspectJwtToken(cleanToken);

    let hint = '';
    if (jwt.isExpired) {
      hint = ' Срок действия токена истёк — нажмите «Подключить DonationAlerts» заново.';
    } else if (jwt.isJwt && Array.isArray(jwt.scopes) && !jwt.scopes.includes('oauth-user-show')) {
      hint = ` В токене нет права oauth-user-show (выдано: ${jwt.scopes.join(', ') || 'пусто'}). Нажмите «Подключить DonationAlerts» заново.`;
    } else if (!jwt.isJwt && cleanToken.length < 60) {
      hint = ' Похоже, сохранён не OAuth access_token (возможно API-ключ или токен виджета). Нажмите «Забыть токен» и войдите через «Подключить DonationAlerts».';
    } else if (upstreamMsg === 'No token' || upstreamMsg.includes('Missing Bearer')) {
      hint = ' Воркер не получил заголовок Authorization (часто его вырезает AdGuard/антивирус/прокси). Отключите фильтрацию для домена воркера или обновите код Cloudflare Worker (поддержка X-DA-Token).';
    }

    const detailSuffix = upstreamMsg ? ` [${upstreamMsg}${upstreamHost ? ` @ ${upstreamHost}` : ''}]` : '';
    console.warn('[da-api] 401 Unauthorized', { url, upstreamMsg, upstreamHost, jwt, useCustomHeader });

    throw new DAApiError(
      `Ошибка авторизации DonationAlerts (401)${detailSuffix}.${hint || ' Переподключите аккаунт и обновите код Cloudflare Worker.'}`,
      {
        code: upstreamMsg === 'No token' || upstreamMsg.includes('Missing Bearer') ? 'auth_header_stripped' : 'unauthorized',
        status: 401,
        details: { json, text, upstreamHost, jwt },
      }
    );
  }
  if (res.status === 429) {
    throw new DAApiError(
      'Превышен лимит запросов DonationAlerts (60/мин). Повтор через несколько секунд.',
      { code: 'rate_limited', status: 429, details: json }
    );
  }
  if (!res.ok) {
    const msg = (json && (json.message || json.error)) || `Ошибка API DonationAlerts (HTTP ${res.status})`;
    throw new DAApiError(msg, { code: 'http_error', status: res.status, details: json });
  }
  return json;
}

export function createDAApiClient({ token, relay = '' } = {}) {
  const cleanRelay = normalizeRelayBase(relay);
  // Built-in shared relay already supports X-DA-Token — use it immediately so AdGuard/antivirus
  // tools that strip Authorization never cause even a single 401 error in console or OBS!
  let preferCustomHeader = cleanRelay === BUILT_IN_DA_APP.relay;

  async function request(path, opts = {}) {
    if (!token) {
      throw new DAApiError('Не указан access_token DonationAlerts.', { code: 'no_token' });
    }

    // If a relay is configured, prefer it first to avoid noisy browser CORS console errors,
    // and only fall back to direct if relay itself fails on network.
    if (cleanRelay) {
      try {
        return await rawRequest(cleanRelay, path, { ...opts, token, useCustomHeader: preferCustomHeader });
      } catch (relayErr) {
        // If X-DA-Token hit a CORS preflight block (e.g., older worker), fall back cleanly to Authorization
        if (preferCustomHeader && relayErr instanceof DAApiError && relayErr.corsBlocked) {
          try {
            const res = await rawRequest(cleanRelay, path, { ...opts, token, useCustomHeader: false });
            preferCustomHeader = false;
            return res;
          } catch {
            // Fall through to direct fallback / error reporting below
          }
        }
        // If AdGuard/proxy stripped Authorization, retry once with X-DA-Token (supported by updated Worker)
        if (!preferCustomHeader && relayErr instanceof DAApiError && relayErr.code === 'auth_header_stripped') {
          try {
            const res = await rawRequest(cleanRelay, path, { ...opts, token, useCustomHeader: true });
            preferCustomHeader = true;
            return res;
          } catch {
            // Fall through and throw the clear original auth_header_stripped hint
            throw relayErr;
          }
        }
        if (relayErr instanceof DAApiError && !relayErr.corsBlocked) {
          throw relayErr;
        }
        try {
          return await rawRequest(DA_API_ORIGIN, path, { ...opts, token });
        } catch {
          throw new DAApiError(
            `Не удалось связаться с CORS-релеем (${cleanRelay}). Проверьте адрес воркера и его статус.`,
            { code: 'relay_unreachable', corsBlocked: true, details: relayErr }
          );
        }
      }
    }

    // No relay configured: try direct first (works if DA enables CORS or browser disables CORS)
    try {
      return await rawRequest(DA_API_ORIGIN, path, { ...opts, token });
    } catch (err) {
      if (err instanceof DAApiError && err.corsBlocked) {
        throw new DAApiError(
          'DonationAlerts блокирует прямые браузерные запросы (нет CORS-заголовков). Укажите URL вашего Cloudflare Worker релея (worker/da-relay.js).',
          { code: 'cors_blocked', corsBlocked: true, details: err }
        );
      }
      throw err;
    }
  }

  async function getUserOAuth() {
    const json = await request('/api/v1/user/oauth', { method: 'GET' });
    if (!json || !json.data || !json.data.id || !json.data.socket_connection_token) {
      throw new DAApiError('Некорректный ответ /api/v1/user/oauth.', { code: 'bad_payload', details: json });
    }
    return json.data;
  }

  async function subscribeChannels(channels, clientUuid) {
    const list = Array.isArray(channels) ? channels.filter(Boolean) : [];
    if (list.length === 0) return [];

    try {
      const json = await request('/api/v1/centrifuge/subscribe', {
        method: 'POST',
        body: { channels: list, client: clientUuid },
      });
      return Array.isArray(json && json.channels) ? json.channels : [];
    } catch (err) {
      // If multi-channel subscribe failed (e.g., user didn't grant oauth-goal-subscribe),
      // fall back cleanly to subscribing only to the primary donation channel.
      if (list.length > 1 && err instanceof DAApiError && (err.status === 400 || err.status === 403)) {
        const json = await request('/api/v1/centrifuge/subscribe', {
          method: 'POST',
          body: { channels: [list[0]], client: clientUuid },
        });
        return Array.isArray(json && json.channels) ? json.channels : [];
      }
      throw err;
    }
  }

  async function getDonations(page = 1) {
    const safePage = Math.max(1, Math.floor(Number(page) || 1));
    const json = await request(`/api/v1/alerts/donations?page=${safePage}`, { method: 'GET' });
    return Array.isArray(json && json.data) ? json.data : [];
  }

  return { getUserOAuth, subscribeChannels, getDonations, hasRelay: Boolean(cleanRelay) };
}
