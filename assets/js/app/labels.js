import { escapeHtml, formatMoney, truncateText, clamp } from '../core/format.js';

function resolveAutoFont(cfg) {
  if (cfg.style === 'pixel' || cfg.style === 'ps1') return 'pixel';
  if (cfg.style === 'neon') return 'cyber';
  if (cfg.style === 'toon') return 'comic';
  if (cfg.widget === 'potion' || cfg.widget === 'cauldron' || cfg.widget === 'crystal' || cfg.widget === 'hourglass') {
    return 'fantasy';
  }
  return 'modern';
}

function resolveFontClass(cfg) {
  const pref = cfg.labels && cfg.labels.font ? cfg.labels.font : 'auto';
  const id = pref === 'auto' ? resolveAutoFont(cfg) : pref;
  return `font-${id}`;
}

function resolveGoalFontClass(cfg) {
  const pref = cfg.labels && cfg.labels.goalFont ? cfg.labels.goalFont : 'inherit';
  if (pref === 'inherit') return '';
  const id = pref === 'auto' ? resolveAutoFont(cfg) : pref;
  return `goal-font-${id}`;
}

/**
 * Animated OBS / Preview labels overlay:
 * - Donation alert banner (donor name, formatted amount pill, message)
 * - Persistent Goal / Session progress readout when mode !== 'alert'
 */
export function createLabelsController(containerEl) {
  containerEl.innerHTML = `
    <div class="da-goal-bar" hidden>
      <div class="da-goal-title"></div>
      <div class="da-goal-numbers"></div>
    </div>
    <div class="da-alert-card" aria-live="polite">
      <div class="da-alert-header">
        <span class="da-alert-name"></span>
        <span class="da-alert-amount"></span>
      </div>
      <div class="da-alert-message"></div>
    </div>
  `;

  const goalEl = containerEl.querySelector('.da-goal-bar');
  const goalTitleEl = containerEl.querySelector('.da-goal-title');
  const goalNumEl = containerEl.querySelector('.da-goal-numbers');
  const cardEl = containerEl.querySelector('.da-alert-card');
  const nameEl = containerEl.querySelector('.da-alert-name');
  const amountEl = containerEl.querySelector('.da-alert-amount');
  const msgEl = containerEl.querySelector('.da-alert-message');

  let currentCfg = null;
  let hideTimer = null;

  function applyConfig(cfg) {
    currentCfg = cfg;
    const labels = cfg.labels || {};
    const palette = cfg.palette || {};

    containerEl.className = `da-labels pos-${labels.position || 'bottom'} ${resolveFontClass(cfg)} style-${cfg.style || 'cinematic'}`;
    containerEl.style.setProperty('--lbl-scale', String(clamp(labels.scale ?? 1, 0.6, 1.8)));
    containerEl.style.setProperty('--goal-title-size', `${Math.round(clamp(labels.goalTitleSize ?? 22, 12, 56))}px`);
    containerEl.style.setProperty('--goal-num-size', `${Math.round(clamp(labels.goalNumbersSize ?? 16, 12, 40))}px`);
    containerEl.style.setProperty('--lbl-liquid', palette.liquid || '#7c3aed');
    containerEl.style.setProperty('--lbl-glow', palette.glow || '#d8b4fe');
    containerEl.style.setProperty('--lbl-accent', palette.accent || '#ffd166');

    const goalFontCls = resolveGoalFontClass(cfg);
    goalEl.className = goalFontCls ? `da-goal-bar ${goalFontCls}` : 'da-goal-bar';

    containerEl.hidden = labels.show === false;

    const showGoal = labels.show !== false && (cfg.mode === 'goal' || cfg.mode === 'session');
    goalEl.hidden = !showGoal;
  }

  function updateProgress({ raised = 0, target = 10000, currency = 'RUB', title = '' }) {
    if (!currentCfg) return;
    const safeTarget = Math.max(1, Number(target) || 1);
    const pct = Math.min(999, Math.round((raised / safeTarget) * 100));
    const displayTitle =
      title ||
      (currentCfg.mode === 'session'
        ? currentCfg.behavior.goalTitle || 'За стрим'
        : currentCfg.behavior.goalTitle || 'Цель стрима');

    goalTitleEl.textContent = displayTitle;
    goalNumEl.innerHTML = `<strong>${escapeHtml(formatMoney(raised, currency))}</strong> <span>/ ${escapeHtml(formatMoney(safeTarget, currency))} · ${pct}%</span>`;
  }

  function showDonation(evt, durationSec = 6) {
    if (!currentCfg || !currentCfg.labels || currentCfg.labels.show === false) return;
    const L = currentCfg.labels;
    const showName = L.name !== false;
    const showAmount = L.amount !== false;
    const showMsg = L.message !== false && Boolean(evt.message);

    if (!showName && !showAmount && !showMsg) return;

    nameEl.hidden = !showName;
    amountEl.hidden = !showAmount;
    msgEl.hidden = !showMsg;

    nameEl.textContent = evt.username || 'Аноним';
    amountEl.textContent = formatMoney(evt.amount, evt.currency);
    msgEl.textContent = truncateText(evt.message || '', 150);

    // Retrigger pop-in animation cleanly
    cardEl.classList.remove('is-visible');
    void cardEl.offsetWidth;
    cardEl.classList.add('is-visible');

    if (hideTimer) clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      cardEl.classList.remove('is-visible');
    }, Math.max(1800, (Number(durationSec) || 6) * 1000));
  }

  function hideDonation() {
    if (hideTimer) clearTimeout(hideTimer);
    cardEl.classList.remove('is-visible');
  }

  function dispose() {
    if (hideTimer) clearTimeout(hideTimer);
  }

  return { applyConfig, updateProgress, showDonation, hideDonation, dispose };
}
