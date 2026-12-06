import { mergeConfig, FPS_MAX } from '../core/config.js';
import { clampFrameRate } from '../core/fps.js';
import { decodeHash } from '../core/codec.js';
import { createBus } from '../core/bus.js';
import { createAlertQueue } from '../core/queue.js';
import { clamp } from '../core/format.js';
import { createEventSource, makeDemoDonation } from '../da/source.js';
import { createEngine } from '../gfx/engine.js';
import { getWidgetMeta } from '../widgets/registry.js';
import { createLabelsController } from './labels.js';

async function initOverlay() {
  const canvas = document.getElementById('stage-canvas');
  const labelsRoot = document.getElementById('labels-root');
  const errorBox = document.getElementById('overlay-error');
  const debugHud = document.getElementById('debug-hud');

  const query = new URLSearchParams(window.location.search);
  const debugMode = query.get('debug') === '1';
  const forceDemo = query.get('demo') === '1';

  let engine = null;
  let labels = createLabelsController(labelsRoot);
  const bus = createBus();
  let source = null;
  let queue = null;
  let queueTimer = null;

  let cfg = null;
  let raisedTotal = 0;
  let sessionCurrency = 'RUB';
  let activeGoalTitle = '';
  let lastStatus = { state: 'init', message: 'Запуск…' };
  let lastStats = { fps: 60, quality: 'high', resScale: 1 };

  function showError(msg) {
    errorBox.textContent = msg;
    errorBox.hidden = false;
  }

  function renderDebugHud() {
    if (!debugMode || !debugHud) return;
    debugHud.hidden = false;
    const stats = queue ? queue.getStats() : { pendingCount: 0, seenCount: 0 };
    const statusText = `${lastStatus.state}: ${lastStatus.message || ''}`;
    const limit = lastStats.targetFps && lastStats.targetFps < FPS_MAX ? ` (лимит ${lastStats.targetFps})` : '';
    debugHud.querySelector('.dbg-info').textContent =
      `${lastStats.fps} FPS${limit} · ${lastStats.quality} (${lastStats.resScale}×) · ${cfg ? cfg.widget : ''}/${cfg ? cfg.style : ''} · Q:${stats.pendingCount} · ${statusText}`;
  }

  if (debugMode && debugHud) {
    debugHud.hidden = false;
    debugHud.querySelector('[data-dbg-test="100"]')?.addEventListener('click', () => {
      bus.emit('donation', makeDemoDonation(100, 'RUB'));
    });
    debugHud.querySelector('[data-dbg-test="500"]')?.addEventListener('click', () => {
      bus.emit('donation', makeDemoDonation(500, 'RUB'));
    });
    debugHud.querySelector('[data-dbg-test="5000"]')?.addEventListener('click', () => {
      bus.emit('donation', makeDemoDonation(5000, 'RUB'));
    });
  }

  try {
    engine = createEngine(canvas, {
      interactive: false,
      enhanced: true,
      onStats: (st) => {
        lastStats = st;
        renderDebugHud();
      },
    });
  } catch (err) {
    showError(err instanceof Error ? err.message : String(err));
    return;
  }

  function syncGoalLevel() {
    if (!cfg) return;
    if (cfg.mode === 'goal' || cfg.mode === 'session') {
      const target = Math.max(1, Number(cfg.behavior.goalTarget) || 10000);
      const frac = clamp(raisedTotal / target, 0.05, 0.96);
      engine.setLevel(frac);
      labels.updateProgress({
        raised: raisedTotal,
        target,
        currency: sessionCurrency,
        title: activeGoalTitle || cfg.behavior.goalTitle,
      });
    }
  }

  queue = createAlertQueue({
    onDispatch: (evt, power) => {
      if (cfg && cfg.behavior.hideWhenIdle) {
        engine.setVisible(true);
      }
      engine.triggerDonation(evt, power);
      labels.showDonation(evt, cfg ? cfg.behavior.duration : 6);

      if (cfg && (cfg.mode === 'session' || cfg.mode === 'goal')) {
        raisedTotal += Number(evt.amountMain || evt.amount) || 0;
        if (evt.currency) sessionCurrency = evt.currency;
        syncGoalLevel();
      }
      renderDebugHud();
    },
    onIdle: () => {
      if (cfg && cfg.behavior.hideWhenIdle) {
        engine.setVisible(false);
      }
      renderDebugHud();
    },
  });

  bus.on('seed_seen', (ids) => queue.seedSeen(ids));
  bus.on('donation', (evt) => {
    queue.push(evt);
    renderDebugHud();
  });
  bus.on('goal', (goal) => {
    if (!cfg || cfg.mode !== 'goal') return;
    raisedTotal = Number(goal.raisedAmount) || 0;
    cfg.behavior.goalTarget = Math.max(1, Number(goal.goalAmount) || cfg.behavior.goalTarget);
    sessionCurrency = goal.currency || sessionCurrency;
    activeGoalTitle = goal.title || cfg.behavior.goalTitle;
    syncGoalLevel();
  });
  bus.on('status', (st) => {
    lastStatus = st;
    renderDebugHud();
    // Only show fatal error overlay in non-debug mode if auth or CORS blocked while live DA configured
    if ((st.state === 'cors_blocked' || st.state === 'auth_error') && debugMode) {
      showError(st.message);
    }
  });

  source = createEventSource({ bus, autoDemo: forceDemo });

  async function loadFromHash() {
    const { config: rawCfg, token, error } = await decodeHash(window.location.hash);
    if (error && debugMode) {
      showError(`Ошибка декодирования ссылки: ${error}`);
    }

    const widgetMeta = getWidgetMeta(rawCfg.widget);
    cfg = mergeConfig(rawCfg, widgetMeta);
    if (forceDemo) {
      cfg.source.kind = 'demo';
    }

    // Optional URL override, handy for hand-edited OBS sources: ?fps=30|45|60
    if (query.has('fps')) {
      cfg.fx.fps = clampFrameRate(query.get('fps'), cfg.fx.fps);
    }

    queue.updateOptions({
      minAmount: cfg.behavior.minAmount,
      currency: cfg.behavior.currency,
      durationSec: cfg.behavior.duration,
    });

    labels.applyConfig(cfg);
    engine.mountWidget(widgetMeta, cfg);
    engine.setVisible(!cfg.behavior.hideWhenIdle);
    engine.start();

    if (cfg.mode === 'goal' || cfg.mode === 'session') {
      raisedTotal = 0;
      syncGoalLevel();
    }

    source.start(cfg, token);
    renderDebugHud();
  }

  queueTimer = setInterval(() => queue.tick(Date.now()), 250);

  window.addEventListener('hashchange', () => {
    loadFromHash();
  });

  window.addEventListener('beforeunload', () => {
    clearInterval(queueTimer);
    source?.stop();
    labels?.dispose();
    engine?.dispose();
  });

  await loadFromHash();
}

initOverlay();
