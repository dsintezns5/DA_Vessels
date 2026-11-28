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

  const url = new URL(DA_AUTHORIZE_URL);
  url.searchParams.set('client_id', cleanId);
  url.searchParams.set('redirect_uri', redirectUri || getRedirectUri());
  url.searchParams.set('response_type', 'token');
  url.searchParams.set('scope', scopes.join(' '));
  url.searchParams.set('state', csrf);
  return url.toString();
}

export function parseAuthCallback(hashStr = window.location.hash, searchStr = window.location.search) {
  const hashParams = new URLSearchParams((hashStr || '').replace(/^#/, ''));
  const queryParams = new URLSearchParams((searchStr || '').replace(/^\?/, ''));

  const error = hashParams.get('error') || queryParams.get('error');
  const errorDesc = hashParams.get('error_description') || queryParams.get('error_description') || '';
  if (error) {
    storage.clearOAuthState();
    return { ok: false, error, message: errorDesc || `Отказ авторизации: ${error}` };
  }

  const accessToken = hashParams.get('access_token') || '';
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
