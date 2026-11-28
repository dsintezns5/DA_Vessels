import { computeDonationPower } from './format.js';

/**
 * Donation alert queue with:
 * - LRU deduplication by donation `id`
 * - Minimum amount & currency filtering
 * - Priority ordering (larger donations jump ahead during bursts)
 * - Smart collapsing of rapid micro-donations when queue backs up
 */
export function createAlertQueue(initialOptions = {}) {
  let opts = {
    minAmount: 0,
    currency: 'any',
    durationSec: 6,
    maxSeen: 500,
    collapseAtLength: 5,
    smallPowerThreshold: 0.72,
    onDispatch: null,
    onIdle: null,
    ...initialOptions,
  };

  const seenIds = new Set();
  const seenOrder = [];
  const pending = [];

  let active = null;
  let activeUntilMs = 0;

  function markSeen(id) {
    if (id === undefined || id === null || id === '') return;
    const key = String(id);
    if (seenIds.has(key)) return;
    seenIds.add(key);
    seenOrder.push(key);
    while (seenOrder.length > opts.maxSeen) {
      const oldest = seenOrder.shift();
      seenIds.delete(oldest);
    }
  }

  function hasSeen(id) {
    if (id === undefined || id === null || id === '') return false;
    return seenIds.has(String(id));
  }

  function passesFilter(evt) {
    const amount = Number(evt.amount) || 0;
    if (amount < (Number(opts.minAmount) || 0)) return false;
    if (opts.currency && opts.currency !== 'any') {
      const cur = String(evt.currency || '').toUpperCase();
      if (cur !== String(opts.currency).toUpperCase()) return false;
    }
    return true;
  }

  function collapseSmallBurst() {
    if (pending.length < opts.collapseAtLength) return;
    const small = [];
    const big = [];
    for (const item of pending) {
      if (item.power < opts.smallPowerThreshold) small.push(item);
      else big.push(item);
    }
    if (small.length < 3) return;

    const firstCur = small[0].event.currency || 'RUB';
    const sameCur = small.every((s) => (s.event.currency || 'RUB') === firstCur);
    const totalAmount = small.reduce((sum, s) => sum + (Number(s.event.amount) || 0), 0);
    const names = [...new Set(small.map((s) => s.event.username).filter(Boolean))].slice(0, 3);
    const mergedEvent = {
      id: `combo-${Date.now()}-${small.length}`,
      username: names.length > 1 ? `${names[0]} +${small.length - 1}` : names[0] || 'Донатеры',
      amount: Math.round(totalAmount * 100) / 100,
      currency: sameCur ? firstCur : small[0].event.currency || 'RUB',
      message: `Серия из ${small.length} донатов!`,
      isCombo: true,
      comboCount: small.length,
      createdAt: small[small.length - 1].event.createdAt,
    };

    const mergedPower = computeDonationPower(mergedEvent.amount, mergedEvent.currency);
    pending.length = 0;
    pending.push(...big, { event: mergedEvent, power: mergedPower, enqueuedAt: Date.now() });
    pending.sort((a, b) => b.power - a.power || a.enqueuedAt - b.enqueuedAt);
  }

  function dispatchNext(nowMs) {
    if (pending.length === 0) {
      if (active !== null) {
        active = null;
        if (typeof opts.onIdle === 'function') opts.onIdle();
      }
      return null;
    }
    const next = pending.shift();
    active = next;
    // Slightly scale active display window with donation power, bounded tightly
    const baseMs = Math.max(2000, (Number(opts.durationSec) || 6) * 1000);
    const bonusMs = next.power > 1.25 ? 1500 : 0;
    activeUntilMs = nowMs + baseMs + bonusMs;
    if (typeof opts.onDispatch === 'function') {
      opts.onDispatch(next.event, next.power);
    }
    return next;
  }

  function push(rawEvent, nowMs = Date.now()) {
    if (!rawEvent) return false;
    if (rawEvent.id !== undefined && rawEvent.id !== null && hasSeen(rawEvent.id)) {
      return false;
    }
    markSeen(rawEvent.id);

    if (!passesFilter(rawEvent)) return false;

    const power = computeDonationPower(rawEvent.amount, rawEvent.currency);
    pending.push({ event: rawEvent, power, enqueuedAt: nowMs });
    pending.sort((a, b) => b.power - a.power || a.enqueuedAt - b.enqueuedAt);
    collapseSmallBurst();

    if (!active || nowMs >= activeUntilMs) {
      dispatchNext(nowMs);
    }
    return true;
  }

  function tick(nowMs = Date.now()) {
    if (active && nowMs >= activeUntilMs) {
      dispatchNext(nowMs);
    }
  }

  function updateOptions(nextOpts = {}) {
    opts = { ...opts, ...nextOpts };
  }

  function clear() {
    pending.length = 0;
    active = null;
    activeUntilMs = 0;
  }

  function seedSeen(ids = []) {
    for (const id of ids) markSeen(id);
  }

  function getStats() {
    return {
      pendingCount: pending.length,
      active: active ? active.event : null,
      seenCount: seenIds.size,
    };
  }

  return { push, tick, updateOptions, clear, hasSeen, seedSeen, getStats };
}
