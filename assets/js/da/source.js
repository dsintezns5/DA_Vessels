import { createDAApiClient } from './api.js';
import { createCentrifugoClient } from './centrifugo.js';

const DEMO_NAMES = [
  'Алиса', 'Дракон42', 'Кот_в_тапках', 'StarKnight', 'Мира',
  'Эльф_из_чата', 'PixelMage', 'Саша', 'NeonFox', 'Алхимик',
];

const DEMO_MESSAGES = [
  'За крутой 3D-виджет! Продолжай в том же духе!',
  'На волшебный эликсир и хорошее настроение ✨',
  'Пусть пламя горит ярче! Топ стрим!',
  'Лови пополнение сосуда!',
  'Привет из чата! Оформление просто огонь 🔥',
  'Ещё чуть-чуть до цели, мы сможем!',
];

let demoSeq = 1;

export function makeDemoDonation(amount = 500, currency = 'RUB', customMessage = '') {
  const username = DEMO_NAMES[Math.floor(Math.random() * DEMO_NAMES.length)];
  const message = customMessage || DEMO_MESSAGES[Math.floor(Math.random() * DEMO_MESSAGES.length)];
  return {
    id: `demo-${Date.now()}-${demoSeq++}`,
    username,
    amount: Number(amount) || 100,
    amountMain: Number(amount) || 100,
    currency,
    message,
    messageType: 'text',
    createdAt: new Date().toISOString(),
    isTest: true,
  };
}

export function normalizeDonation(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const amount = Number(raw.amount);
  return {
    id: raw.id !== undefined ? raw.id : `anon-${Date.now()}-${Math.random()}`,
    username: String(raw.username || 'Аноним').trim() || 'Аноним',
    amount: Number.isFinite(amount) ? amount : 0,
    amountMain: Number.isFinite(Number(raw.amount_main)) ? Number(raw.amount_main) : amount || 0,
    currency: String(raw.currency || 'RUB').toUpperCase(),
    message: raw.message_type === 'audio' ? '🎤 Голосовое сообщение' : String(raw.message || '').trim(),
    messageType: raw.message_type || 'text',
    createdAt: raw.created_at || new Date().toISOString(),
    isTest: false,
  };
}

export function normalizeGoal(raw) {
  if (!raw || typeof raw !== 'object') return null;
  return {
    id: raw.id,
    title: String(raw.title || '').trim(),
    isActive: Boolean(raw.is_active),
    currency: String(raw.currency || 'RUB').toUpperCase(),
    startAmount: Number(raw.start_amount) || 0,
    raisedAmount: Number(raw.raised_amount) || 0,
    goalAmount: Math.max(1, Number(raw.goal_amount) || 1),
  };
}

/**
 * Unified event source wrapping DonationAlerts (REST + Centrifugo WS + reconnect catch-up)
 * AND Demo mode (instant preview / `?demo=1` periodic test donations).
 */
export function createEventSource({ bus, autoDemo = false } = {}) {
  let activeClient = null;
  let demoTimer = null;
  let pollTimer = null;
  let lastKnownDonationId = 0;
  let connectedOnce = false;
  let apiClient = null;

  function stop() {
    if (activeClient) {
      activeClient.stop();
      activeClient = null;
    }
    if (demoTimer) {
      clearInterval(demoTimer);
      demoTimer = null;
    }
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    connectedOnce = false;
  }

  async function catchUpDonations() {
    if (!apiClient) return;
    try {
      const list = await apiClient.getDonations(1);
      if (!Array.isArray(list) || list.length === 0) return;

      if (!connectedOnce) {
        // First connect: record existing donation IDs so we don't replay old historical alerts
        const maxId = list.reduce((mx, d) => Math.max(mx, Number(d.id) || 0), 0);
        lastKnownDonationId = Math.max(lastKnownDonationId, maxId);
        bus.emit('seed_seen', list.map((d) => d.id));
        connectedOnce = true;
        return;
      }

      // After reconnect: replay any donations strictly newer than lastKnownDonationId (oldest first)
      const missed = list
        .filter((d) => Number(d.id) > lastKnownDonationId)
        .sort((a, b) => Number(a.id) - Number(b.id));

      for (const raw of missed) {
        lastKnownDonationId = Math.max(lastKnownDonationId, Number(raw.id) || 0);
        const norm = normalizeDonation(raw);
        if (norm) bus.emit('donation', norm);
      }
    } catch {
      // Non-fatal: oauth-donation-index might not be granted or rate-limited
      connectedOnce = true;
    }
  }

  function start(cfg, token = '') {
    stop();
    const kind = cfg && cfg.source ? cfg.source.kind : 'demo';

    if (kind !== 'da' || !token) {
      const msg =
        kind === 'da' && !token
          ? 'Демо-режим (токен DA не передан в ссылке)'
          : 'Демо-режим (без подключения DonationAlerts)';
      bus.emit('status', { state: 'demo', message: msg });

      if (autoDemo) {
        // Fire an initial welcome burst shortly after load, then periodic sample donations
        setTimeout(() => {
          bus.emit('donation', makeDemoDonation(350, 'RUB'));
        }, 1600);
        demoTimer = setInterval(() => {
          const tiers = [100, 250, 500, 1000, 2500];
          const amt = tiers[Math.floor(Math.random() * tiers.length)];
          bus.emit('donation', makeDemoDonation(amt, 'RUB'));
        }, 9000);
      }
      return;
    }

    apiClient = createDAApiClient({ token, relay: cfg.source.relay || '' });

    activeClient = createCentrifugoClient({
      getConnectionInfo: async () => {
        const user = await apiClient.getUserOAuth();
        bus.emit('profile', user);
        const channels = [`$alerts:donation_${user.id}`];
        if (cfg.mode === 'goal') {
          channels.push(`$goals:goal_${user.id}`);
        }
        return {
          user,
          socketToken: user.socket_connection_token,
          subscribe: (clientUuid) => apiClient.subscribeChannels(channels, clientUuid),
        };
      },
      onStatus: (st) => bus.emit('status', st),
      onConnected: () => {
        catchUpDonations();
        if (pollTimer) clearInterval(pollTimer);
        // Gentle safety-net poll (2.4 req/min, well under DA 60/min) deduplicated by donation id
        pollTimer = setInterval(() => {
          catchUpDonations();
        }, 25000);
      },
      onPublication: (channel, data) => {
        if (!data || typeof data !== 'object') return;
        if (channel.startsWith('$alerts:donation_')) {
          const norm = normalizeDonation(data);
          if (norm) {
            if (Number(norm.id) > lastKnownDonationId) {
              lastKnownDonationId = Number(norm.id);
            }
            bus.emit('donation', norm);
          }
        } else if (channel.startsWith('$goals:goal_')) {
          const goal = normalizeGoal(data);
          if (goal) bus.emit('goal', goal);
        }
      },
    });

    activeClient.start();
  }

  return { start, stop };
}
