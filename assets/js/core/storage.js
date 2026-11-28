const PREFIX = 'da_vessels_v1:';

function safeStorage(kind) {
  try {
    const store = kind === 'session' ? window.sessionStorage : window.localStorage;
    const probe = `${PREFIX}__probe__`;
    store.setItem(probe, '1');
    store.removeItem(probe);
    return store;
  } catch {
    return null;
  }
}

const memFallback = new Map();

function readKey(key, kind = 'local') {
  const fullKey = PREFIX + key;
  const store = safeStorage(kind);
  if (!store) return memFallback.get(`${kind}:${fullKey}`) ?? null;
  try {
    return store.getItem(fullKey);
  } catch {
    return null;
  }
}

function writeKey(key, value, kind = 'local') {
  const fullKey = PREFIX + key;
  const store = safeStorage(kind);
  if (!store) {
    memFallback.set(`${kind}:${fullKey}`, value);
    return;
  }
  try {
    store.setItem(fullKey, value);
  } catch {
    memFallback.set(`${kind}:${fullKey}`, value);
  }
}

function removeKey(key, kind = 'local') {
  const fullKey = PREFIX + key;
  const store = safeStorage(kind);
  memFallback.delete(`${kind}:${fullKey}`);
  if (!store) return;
  try {
    store.removeItem(fullKey);
  } catch {
    // ignore
  }
}

export const storage = {
  loadDraft() {
    const raw = readKey('draft', 'local');
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  },
  saveDraft(cfg) {
    writeKey('draft', JSON.stringify(cfg), 'local');
  },
  clearDraft() {
    removeKey('draft', 'local');
  },

  // OAuth access token lives in sessionStorage by default for security
  getToken() {
    return readKey('da_token', 'session') || '';
  },
  setToken(token) {
    const clean = String(token || '').trim().replace(/^Bearer\s+/i, '').trim();
    if (clean) writeKey('da_token', clean, 'session');
    else removeKey('da_token', 'session');
  },
  clearToken() {
    removeKey('da_token', 'session');
    removeKey('da_profile', 'session');
  },

  getProfile() {
    const raw = readKey('da_profile', 'session');
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  },
  setProfile(profile) {
    if (profile) writeKey('da_profile', JSON.stringify(profile), 'session');
    else removeKey('da_profile', 'session');
  },

  setOAuthState(stateObj) {
    writeKey('oauth_state', JSON.stringify(stateObj), 'session');
  },
  getOAuthState() {
    const raw = readKey('oauth_state', 'session');
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  },
  clearOAuthState() {
    removeKey('oauth_state', 'session');
  },
};
