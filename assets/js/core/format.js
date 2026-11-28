const CURRENCY_SYMBOLS = {
  RUB: '₽',
  USD: '$',
  EUR: '€',
  UAH: '₴',
  KZT: '₸',
  BYN: 'Br',
  BRL: 'R$',
  TRY: '₺',
  GBP: '£',
};

// Approximate RUB equivalents for visual animation intensity scaling only
const CURRENCY_TO_RUB = {
  RUB: 1,
  USD: 95,
  EUR: 103,
  GBP: 120,
  UAH: 2.3,
  KZT: 0.2,
  BYN: 29,
  BRL: 17,
  TRY: 2.8,
};

export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function formatMoney(amount, currency = 'RUB') {
  const num = Number(amount);
  if (!Number.isFinite(num)) return `0 ${CURRENCY_SYMBOLS.RUB}`;
  const code = String(currency || 'RUB').toUpperCase();
  const sym = CURRENCY_SYMBOLS[code] || code;
  const formatted = Number.isInteger(num)
    ? num.toLocaleString('ru-RU')
    : num.toLocaleString('ru-RU', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

  if (code === 'USD' || code === 'EUR' || code === 'GBP') {
    return `${sym}${formatted}`;
  }
  return `${formatted} ${sym}`;
}

/**
 * Computes a smooth logarithmic visual intensity `power ∈ [0.25 .. 2.0]`
 * so both a 50 RUB tip and a 5000 RUB mega-donation feel satisfying and distinct.
 */
export function computeDonationPower(amount, currency = 'RUB') {
  const num = Math.max(1, Number(amount) || 0);
  const code = String(currency || 'RUB').toUpperCase();
  const rubEq = num * (CURRENCY_TO_RUB[code] || 1);
  // Smoothly maps 20 RUB -> 0.25, 50 RUB -> 0.51, 100 RUB -> 0.70, 500 RUB -> 1.16, 5000 RUB -> 1.81
  const norm = (Math.log10(rubEq) - 1.3) / 2.7;
  return clamp(0.25 + norm * 1.75, 0.25, 2.0);
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function truncateText(str, maxLen = 140) {
  const s = String(str ?? '').trim();
  if (s.length <= maxLen) return s;
  return s.slice(0, Math.max(1, maxLen - 1)).trimEnd() + '…';
}
