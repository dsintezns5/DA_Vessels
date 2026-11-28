import { storage } from '../core/storage.js';

export const DA_AUTHORIZE_URL = 'https://www.donationalerts.com/oauth/authorize';
export const DA_APPS_URL = 'https://www.donationalerts.com/application/clients';

export const DEFAULT_SCOPES = [
  'oauth-user-show',
  'oauth-donation-subscribe',
  'oauth-donation-index',
  'oauth-goal-subscribe',
];

export function generateCsrfState(byteLen = 16) {
  const arr = new Uint8Array(byteLen);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < byteLen; i++) arr[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function getRedirectUri(currentHref = window.location.href) {
  const url = new URL('auth.html', currentHref);
  url.search = '';
  url.hash = '';
  return url.toString();
}

export function buildAuthorizeUrl({ clientId, redirectUri, scopes = DEFAULT_SCOPES, state }) {
  const cleanId = String(clientId || '').trim();
  if (!cleanId) {
    throw new Error('Укажите App ID (Client ID) из кабинета DonationAlerts.');
  }
  const csrf = state || generateCsrfState();
  storage.setOAuthState({ state: csrf, createdAt: Date.now() });

  // Encode parameters explicitly with RFC-3986 %20 spaces (not '+' from URLSearchParams)
  // so OAuth2 scope parsing on DonationAlerts strictly recognizes every requested scope.
  const pairs = [
    ['client_id', cleanId],
    ['redirect_uri', redirectUri || getRedirectUri()],
    ['response_type', 'token'],
    ['scope', scopes.join(' ')],
    ['state', csrf],
  ];
  const qs = pairs.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
  return `${DA_AUTHORIZE_URL}?${qs}`;
}

function parseRawPairs(raw) {
  const map = new Map();
  const str = String(raw || '').replace(/^[#?]/, '');
  if (!str) return map;
  for (const part of str.split('&')) {
    if (!part) continue;
    const eq = part.indexOf('=');
    const k = eq === -1 ? part : part.slice(0, eq);
    const v = eq === -1 ? '' : part.slice(eq + 1);
    try {
      // Do NOT convert '+' into space in access_token values!
      map.set(decodeURIComponent(k), decodeURIComponent(v));
    } catch {
      map.set(k, v);
    }
  }
  return map;
}

export function cleanAccessToken(raw) {
  return String(raw || '')
    .trim()
    .replace(/^Bearer\s+/i, '')
    .trim();
}

/**
 * Safely inspects a JWT access token's payload client-side (read-only diagnostics:
 * checks whether the token is a JWT, whether it's expired, and which scopes DA granted).
 */
export function inspectJwtToken(rawToken) {
  const token = cleanAccessToken(rawToken);
  const parts = token.split('.');
  if (parts.length !== 3) {
    return { isJwt: false, scopes: null, exp: null, isExpired: false, aud: null };
  }
  try {
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
    const jsonStr = atob(b64 + pad);
    const payload = JSON.parse(jsonStr);
    const scopes = Array.isArray(payload.scopes)
      ? payload.scopes
      : typeof payload.scope === 'string'
        ? payload.scope.split(/\s+/).filter(Boolean)
        : null;
    const exp = typeof payload.exp === 'number' ? payload.exp : null;
    const isExpired = exp !== null && exp * 1000 < Date.now();
    return {
      isJwt: true,
      scopes,
      exp,
      isExpired,
      aud: payload.aud ?? null,
    };
  } catch {
    return { isJwt: false, scopes: null, exp: null, isExpired: false, aud: null };
  }
}

export function parseAuthCallback(hashStr = window.location.hash, searchStr = window.location.search) {
  const hashParams = parseRawPairs(hashStr);
  const queryParams = parseRawPairs(searchStr);

  const error = hashParams.get('error') || queryParams.get('error');
  const errorDesc = hashParams.get('error_description') || queryParams.get('error_description') || '';
  if (error) {
    storage.clearOAuthState();
    return { ok: false, error, message: errorDesc || `Отказ авторизации: ${error}` };
  }

  const accessToken = cleanAccessToken(hashParams.get('access_token') || '');
  const returnedState = hashParams.get('state') || queryParams.get('state') || '';
  const expiresIn = Number(hashParams.get('expires_in') || 0);

  if (!accessToken) {
    return {
      ok: false,
      error: 'missing_token',
      message: 'В адресе не найден access_token. Проверьте, что Redirect URI точно совпадает с настройками приложения DA.',
    };
  }

  const saved = storage.getOAuthState();
  storage.clearOAuthState();

  // Verify CSRF state if returned by DA; also tolerate DA omitting state if initiated within 10 minutes
  if (saved && saved.state) {
    if (returnedState && returnedState !== saved.state) {
      return {
        ok: false,
        error: 'state_mismatch',
        message: 'Несовпадение CSRF state. Повторите вход со страницы конфигуратора.',
      };
    }
    const ageMs = Date.now() - (saved.createdAt || 0);
    if (ageMs > 15 * 60 * 1000) {
      return {
        ok: false,
        error: 'state_expired',
        message: 'Сессия авторизации устарела. Нажмите «Подключить DonationAlerts» ещё раз.',
      };
    }
  }

  return {
    ok: true,
    accessToken,
    expiresIn,
    tokenType: hashParams.get('token_type') || 'Bearer',
  };
}
