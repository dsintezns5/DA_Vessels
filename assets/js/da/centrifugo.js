export const DA_CENTRIFUGO_WS_URL = 'wss://centrifugo.donationalerts.com/connection/websocket';

/**
 * Parses a Centrifugo WebSocket text frame (which may contain multiple newline-delimited JSON objects)
 * and normalizes replies, pings, and channel publications across BOTH:
 * - Centrifugo v2/v3 protocol (documented on donationalerts.com/apidoc)
 * - Centrifugo v4 JSON protocol (future-proof fallback)
 */
export function parseCentrifugoFrame(rawText) {
  const events = [];
  if (typeof rawText !== 'string') return events;
  const lines = rawText.split('\n');

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    let msg;
    try {
      msg = JSON.parse(trimmed);
    } catch {
      continue;
    }
    if (!msg || typeof msg !== 'object') continue;

    // Empty object `{}` is a server ping in Centrifugo v4
    if (Object.keys(msg).length === 0) {
      events.push({ kind: 'ping', version: 4 });
      continue;
    }

    // RPC reply with id
    if (msg.id !== undefined) {
      if (msg.error) {
        events.push({ kind: 'error', id: msg.id, error: msg.error });
      } else if (msg.connect) {
        events.push({ kind: 'connect_ok', id: msg.id, client: msg.connect.client, version: 4, raw: msg.connect });
      } else if (msg.subscribe) {
        events.push({ kind: 'subscribe_ok', id: msg.id, version: 4, raw: msg.subscribe });
      } else if (msg.result && typeof msg.result.client === 'string') {
        events.push({
          kind: 'connect_ok',
          id: msg.id,
          client: msg.result.client,
          version: 2,
          serverVersion: msg.result.version || '',
          raw: msg.result,
        });
      } else {
        events.push({ kind: 'reply', id: msg.id, result: msg.result || {} });
      }
      continue;
    }

    // Centrifugo v4 server push
    if (msg.push && typeof msg.push === 'object') {
      const channel = msg.push.channel || '';
      if (msg.push.pub && msg.push.pub.data !== undefined) {
        events.push({ kind: 'publication', channel, data: msg.push.pub.data, version: 4 });
      }
      continue;
    }

    // Centrifugo v2/v3 server push (`result.channel` + `result.data`)
    if (msg.result && typeof msg.result === 'object' && msg.result.channel) {
      const channel = msg.result.channel;
      const pushType = msg.result.type;
      // In Centrifugo v2/v3: type undefined or 0 = publication; 1 = join; 2 = leave; 3 = unsub
      if (pushType === 1 || pushType === 2 || pushType === 3) {
        events.push({ kind: 'channel_meta', channel, pushType, data: msg.result.data });
      } else if (msg.result.data) {
        const payload =
          msg.result.data && typeof msg.result.data === 'object' && 'data' in msg.result.data
            ? msg.result.data.data
            : msg.result.data;
        events.push({ kind: 'publication', channel, data: payload, version: 2 });
      }
    }
  }

  return events;
}

/**
 * Resilient Centrifugo WebSocket client with auto-reconnect (exponential backoff)
 * and dual v2/v3 + v4 protocol support.
 */
export function createCentrifugoClient({
  url = DA_CENTRIFUGO_WS_URL,
  getConnectionInfo,
  onPublication,
  onStatus,
  onConnected,
  WebSocketCtor = typeof WebSocket !== 'undefined' ? WebSocket : null,
} = {}) {
  let ws = null;
  let stopped = false;
  let nextId = 1;
  let reconnectAttempt = 0;
  let reconnectTimer = null;
  let pingTimer = null;
  let refreshTimer = null;
  let protocolVersion = 2;
  let pendingConnectId = null;
  const subscribedChannels = new Set();

  function emitStatus(state, message = '') {
    if (typeof onStatus === 'function') onStatus({ state, message });
  }

  function sendJson(obj) {
    if (ws && ws.readyState === 1) {
      ws.send(JSON.stringify(obj));
    }
  }

  function clearTimers() {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (pingTimer) {
      clearInterval(pingTimer);
      pingTimer = null;
    }
    if (refreshTimer) {
      clearTimeout(refreshTimer);
      refreshTimer = null;
    }
  }

  function scheduleSessionRefresh(ttlSec) {
    if (refreshTimer) clearTimeout(refreshTimer);
    // DonationAlerts Centrifugo tokens typically expire around 10 minutes;
    // proactively reconnect slightly early so long streams never go silent.
    const refreshSec =
      Number.isFinite(ttlSec) && ttlSec > 60
        ? Math.max(60, Math.min(540, Math.floor(ttlSec * 0.8)))
        : 540;
    refreshTimer = setTimeout(() => {
      if (stopped) return;
      if (ws) {
        try {
          ws.close();
        } catch {
          // ignore
        }
      }
    }, refreshSec * 1000);
  }

  function startKeepalive() {
    if (pingTimer) clearInterval(pingTimer);
    pingTimer = setInterval(() => {
      if (!ws || ws.readyState !== 1) return;
      if (protocolVersion === 4) {
        sendJson({});
      } else {
        // Centrifugo v2/v3 ping command is method 7
        sendJson({ method: 7, id: nextId++ });
      }
    }, 25000);
  }

  function scheduleReconnect(reason = '') {
    if (stopped) return;
    clearTimers();
    const delaySec = Math.min(30, Math.pow(2, reconnectAttempt));
    const jitterMs = Math.floor(Math.random() * 600);
    reconnectAttempt = Math.min(reconnectAttempt + 1, 6);
    emitStatus('reconnecting', `${reason ? reason + ' · ' : ''}повтор через ${delaySec} с`);
    reconnectTimer = setTimeout(() => {
      if (!stopped) connect();
    }, delaySec * 1000 + jitterMs);
  }

  async function handleConnectSuccess(clientUuid, version, info, rawConnect = null) {
    protocolVersion = version;
    try {
      const channelTokens = await info.subscribe(clientUuid);
      if (stopped || !ws || ws.readyState !== 1) return;

      subscribedChannels.clear();
      for (const ch of channelTokens) {
        if (!ch || !ch.channel || !ch.token) continue;
        subscribedChannels.add(ch.channel);
        const subId = nextId++;
        if (protocolVersion === 4) {
          sendJson({ subscribe: { channel: ch.channel, token: ch.token }, id: subId });
        } else {
          sendJson({ params: { channel: ch.channel, token: ch.token }, method: 1, id: subId });
        }
      }

      reconnectAttempt = 0;
      startKeepalive();
      scheduleSessionRefresh(rawConnect && typeof rawConnect.ttl === 'number' ? rawConnect.ttl : null);
      emitStatus('connected', `Подключено (${subscribedChannels.size} кан.)`);
      if (typeof onConnected === 'function') {
        onConnected({ clientUuid, channels: [...subscribedChannels] });
      }
    } catch (err) {
      emitStatus('error', err && err.message ? err.message : 'Ошибка подписки на канал');
      if (ws) {
        try {
          ws.close();
        } catch {
          // ignore
        }
      }
    }
  }

  async function connect() {
    if (stopped) return;
    clearTimers();
    if (!WebSocketCtor) {
      emitStatus('error', 'WebSocket не поддерживается в этом окружении.');
      return;
    }

    emitStatus('connecting', 'Получение данных профиля DonationAlerts…');
    let info;
    try {
      info = await getConnectionInfo();
    } catch (err) {
      if (err && (err.code === 'unauthorized' || err.code === 'auth_header_stripped' || err.code === 'no_token')) {
        emitStatus('auth_error', err.message);
        return;
      }
      if (err && err.corsBlocked) {
        emitStatus('cors_blocked', err.message);
        return;
      }
      scheduleReconnect(err && err.message ? err.message : 'Ошибка REST');
      return;
    }

    if (stopped) return;
    emitStatus('connecting', 'Подключение к Centrifugo WebSocket…');

    try {
      ws = new WebSocketCtor(url);
    } catch (err) {
      scheduleReconnect('Не удалось открыть WebSocket');
      return;
    }

    let triedV4 = false;

    ws.onopen = () => {
      if (stopped) return;
      pendingConnectId = nextId++;
      // Start with Centrifugo v2/v3 handshake as specified in DonationAlerts API docs
      sendJson({
        params: { token: info.socketToken },
        id: pendingConnectId,
      });
    };

    ws.onmessage = (evt) => {
      if (stopped) return;
      const frames = parseCentrifugoFrame(typeof evt.data === 'string' ? evt.data : '');
      for (const frame of frames) {
        if (frame.kind === 'ping') {
          sendJson({});
        } else if (frame.kind === 'connect_ok') {
          handleConnectSuccess(frame.client, frame.version, info, frame.raw);
        } else if (frame.kind === 'error' && frame.id === pendingConnectId && !triedV4) {
          // Retry with Centrifugo v4 handshake if server ever migrates
          triedV4 = true;
          pendingConnectId = nextId++;
          sendJson({
            connect: { token: info.socketToken },
            id: pendingConnectId,
          });
        } else if (frame.kind === 'error') {
          const errMsg = frame.error && frame.error.message ? frame.error.message : 'Ошибка канала Centrifugo';
          emitStatus('error', errMsg);
        } else if (frame.kind === 'publication') {
          if (typeof onPublication === 'function') {
            onPublication(frame.channel, frame.data);
          }
        }
      }
    };

    ws.onerror = () => {
      // onclose will trigger reconnect cleanly
    };

    ws.onclose = () => {
      if (pingTimer) {
        clearInterval(pingTimer);
        pingTimer = null;
      }
      if (!stopped) {
        scheduleReconnect('Соединение разорвано');
      }
    };
  }

  function start() {
    stopped = false;
    reconnectAttempt = 0;
    connect();
  }

  function stop() {
    stopped = true;
    clearTimers();
    if (ws) {
      try {
        ws.onclose = null;
        ws.onmessage = null;
        ws.close();
      } catch {
        // ignore
      }
      ws = null;
    }
  }

  return { start, stop };
}
