import {
  STYLES,
  QUALITIES,
  FPS_MAX,
  MODES,
  PALETTE_PRESETS,
  DEFAULT_CONFIG,
  BUILT_IN_DA_APP,
  mergeConfig,
  cloneConfig,
} from '../core/config.js';
import { buildObsUrl } from '../core/codec.js';
import { storage } from '../core/storage.js';
import { computeDonationPower, clamp, escapeHtml } from '../core/format.js';
import { buildAuthorizeUrl, getRedirectUri, inspectJwtToken, DA_APPS_URL } from '../da/oauth.js';
import { createDAApiClient } from '../da/api.js';
import { makeDemoDonation } from '../da/source.js';
import { createEngine } from '../gfx/engine.js';
import { WIDGETS, WIDGET_CATEGORIES, getWidgetMeta } from '../widgets/registry.js';
import { createLabelsController } from './labels.js';

const RELAY_SNIPPET = `const DA_ORIGIN = 'https://www.donationalerts.com';
const ALLOWED_HOSTS = new Set([
  'www.donationalerts.com',
  'donationalerts.com',
  'www.donationalerts.ru',
  'donationalerts.ru',
]);
const ALLOWED = new Map([
  ['/api/v1/user/oauth', new Set(['GET'])],
  ['/api/v1/centrifuge/subscribe', new Set(['POST'])],
  ['/api/v1/alerts/donations', new Set(['GET'])],
]);

export default {
  async fetch(req, env) {
    const rawOrigin = (env && env.ALLOWED_ORIGIN ? String(env.ALLOWED_ORIGIN).trim() : '') || '*';
    const reqOrigin = (req.headers.get('Origin') || '').replace(/\\/+$/, '');
    let allowOrigin = rawOrigin;
    if (rawOrigin !== '*') {
      const list = rawOrigin.split(',').map((s) => s.trim().replace(/\\/+$/, '')).filter(Boolean);
      allowOrigin = list.includes(reqOrigin) ? reqOrigin : list[0] || '';
    }
    const cors = {
      'Access-Control-Allow-Origin': allowOrigin,
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, X-DA-Token, Content-Type',
      'Access-Control-Expose-Headers': 'X-Relay-Upstream-Status, X-Relay-Upstream-Host',
      'Access-Control-Max-Age': '86400',
      'Vary': 'Origin',
    };
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    const url = new URL(req.url);
    const path = url.pathname.replace(/\\/+$/, '');
    if (path === '' || path === '/health') {
      return new Response('{"ok":true}', { headers: { 'Content-Type': 'application/json', ...cors } });
    }
    const methods = ALLOWED.get(path);
    if (!methods || !methods.has(req.method)) return new Response('{"error":"Forbidden"}', { status: 403, headers: cors });
    let auth = req.headers.get('Authorization');
    if (!auth || !auth.startsWith('Bearer ')) {
      const custom = (req.headers.get('X-DA-Token') || '').trim();
      if (custom) auth = custom.startsWith('Bearer ') ? custom : 'Bearer ' + custom;
    }
    if (!auth) return new Response('{"error":"No token"}', { status: 401, headers: cors });
    let target = new URL(path, DA_ORIGIN);
    if (url.searchParams.has('page')) target.searchParams.set('page', url.searchParams.get('page'));
    const headers = {
      Authorization: auth,
      Accept: 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
      'User-Agent': 'DA-Vessels-Relay/1.1',
    };
    if (req.method === 'POST') headers['Content-Type'] = req.headers.get('Content-Type') || 'application/json';
    const body = req.method === 'POST' ? await req.text() : undefined;
    let res;
    for (let i = 0; i < 4; i++) {
      res = await fetch(target.toString(), { method: req.method, headers, body, redirect: 'manual' });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('Location');
        if (!loc) break;
        const next = new URL(loc, target);
        if (next.protocol !== 'https:' || !ALLOWED_HOSTS.has(next.hostname)) break;
        target = next;
        continue;
      }
      break;
    }
    return new Response(await res.arrayBuffer(), {
      status: res.status,
      headers: {
        'Content-Type': res.headers.get('Content-Type') || 'application/json',
        'Cache-Control': 'no-store',
        'X-Relay-Upstream-Status': String(res.status),
        'X-Relay-Upstream-Host': target.hostname,
        ...cors,
      },
    });
  },
};`;

function toast(message, kind = 'info') {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = message;
  el.dataset.kind = kind;
  el.classList.add('is-visible');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove('is-visible'), kind === 'err' ? 6000 : 3000);
}

async function copyText(text, successMsg = 'Скопировано в буфер обмена') {
  try {
    await navigator.clipboard.writeText(text);
    toast(successMsg, 'ok');
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      toast(successMsg, 'ok');
      return true;
    } catch {
      toast('Не удалось скопировать автоматически — выделите ссылку вручную.', 'warn');
      return false;
    } finally {
      ta.remove();
    }
  }
}

async function initConfigurator() {
  const savedDraft = storage.loadDraft();
  const initialMeta = getWidgetMeta(savedDraft ? savedDraft.widget : DEFAULT_CONFIG.widget);
  let cfg = mergeConfig(savedDraft || {}, initialMeta);
  let daToken = storage.getToken();
  let daProfile = storage.getProfile();
  let includeTokenInUrl = true;
  let maskTokenInInput = true;
  let previewRaised = 3200;

  // Check if returned from OAuth callback with status flag
  const urlParams = new URLSearchParams(window.location.search);
  const authStatus = urlParams.get('auth');
  if (authStatus === 'ok') {
    cfg.source.kind = 'da';
    storage.saveDraft(cfg);
    toast('DonationAlerts успешно подключён!', 'ok');
    history.replaceState(null, '', window.location.pathname);
  } else if (authStatus === 'err') {
    toast(urlParams.get('msg') || 'Ошибка авторизации DonationAlerts', 'err');
    history.replaceState(null, '', window.location.pathname);
  }

  // Mount 3D engine in preview stage
  const canvas = document.getElementById('preview-canvas');
  const labelsRoot = document.getElementById('preview-labels');
  const fpsBadge = document.getElementById('fps-badge');
  const previewStage = document.getElementById('preview-stage');
  const labels = createLabelsController(labelsRoot);

  let engine = null;
  try {
    engine = createEngine(canvas, {
      interactive: true,
      enhanced: true,
      onStats: (st) => {
        if (fpsBadge) {
          const limited = st.targetFps && st.targetFps < FPS_MAX;
          fpsBadge.textContent = `${st.fps} FPS · ${st.quality.toUpperCase()}`;
          fpsBadge.classList.toggle('is-limited', Boolean(limited));
          fpsBadge.title = limited
            ? `Ограничение частоты кадров: ${st.targetFps} FPS (стандарт ${FPS_MAX} FPS)`
            : 'Нативная частота кадров: 60 FPS';
        }
      },
    });
  } catch (err) {
    const fallback = document.getElementById('webgl-fallback');
    if (fallback) {
      fallback.hidden = false;
      fallback.textContent = err instanceof Error ? err.message : String(err);
    }
    return;
  }

  // DOM References
  const galleryGrid = document.getElementById('widget-gallery');
  const categoryTabsEl = document.getElementById('widget-category-tabs');
  const styleRow = document.getElementById('style-picker');
  const schemaRoot = document.getElementById('widget-schema-controls');
  const palettePresetsEl = document.getElementById('palette-presets');
  const obsModal = document.getElementById('obs-modal');
  const obsUrlInput = document.getElementById('obs-url-output');
  const obsUrlMeta = document.getElementById('obs-url-meta');
  const daStatusBox = document.getElementById('da-connection-status');
  let activeCategory = 'all';

  function syncPreviewProgress() {
    if (cfg.mode === 'goal' || cfg.mode === 'session') {
      const target = Math.max(1, Number(cfg.behavior.goalTarget) || 10000);
      const frac = clamp(previewRaised / target, 0.06, 0.96);
      engine.setLevel(frac);
      labels.updateProgress({
        raised: previewRaised,
        target,
        currency: cfg.behavior.currency === 'any' ? 'RUB' : cfg.behavior.currency,
        title: cfg.behavior.goalTitle,
      });
    }
  }

  function applyAndSave({ remount = false } = {}) {
    storage.saveDraft(cfg);
    const meta = getWidgetMeta(cfg.widget);
    if (remount) {
      engine.mountWidget(meta, cfg);
      engine.start();
    } else {
      engine.applyConfig(cfg);
    }
    labels.applyConfig(cfg);
    syncPreviewProgress();
    updateStyleConditionalUI();
    updateFpsUI();
  }

  // Frame-rate limiter UI (30…60 FPS, default 60)
  function updateFpsUI() {
    const fps = Math.round(Number(cfg.fx.fps) || FPS_MAX);
    document.querySelectorAll('[data-fps]').forEach((btn) => {
      btn.classList.toggle('is-active', Number(btn.dataset.fps) === fps);
    });
    const hint = document.getElementById('fx-fps-hint');
    if (hint) {
      hint.textContent =
        fps >= FPS_MAX
          ? 'Стандартная плавность. Лимит действует и в предпросмотре, и в OBS-оверлее — скорость анимации и донатов не меняется.'
          : `Лимит ${fps} FPS снижает нагрузку на видеокарту и CPU OBS. Скорость анимации и донатов не меняется — только плавность. Минимум: 30 FPS.`;
    }
  }

  function selectWidget(widgetId) {
    const meta = getWidgetMeta(widgetId);
    const prevSource = cloneConfig(cfg.source);
    const prevLabels = cloneConfig(cfg.labels);
    const prevBeh = cloneConfig(cfg.behavior);
    const prevStyle = cfg.style;
    const prevQuality = cfg.quality;
    const prevMode = cfg.mode;
    const prevFx = cloneConfig(cfg.fx);

    // Apply widget's curated default palette & schema defaults while preserving user's mode/style/DA settings
    cfg = mergeConfig(
      {
        widget: meta.id,
        style: prevStyle,
        quality: prevQuality,
        mode: prevMode,
        palette: { ...meta.defaultPalette },
        fx: prevFx,
        labels: prevLabels,
        behavior: prevBeh,
        source: prevSource,
      },
      meta
    );

    renderGallery();
    renderSchemaControls();
    syncFormInputs();
    applyAndSave({ remount: true });
    // Celebrate selection with a subtle visual ripple!
    setTimeout(() => engine.triggerDonation(makeDemoDonation(300, 'RUB'), 0.65), 140);
  }

  // 1. Render Widget Category Filter & Gallery
  function renderCategoryTabs() {
    if (!categoryTabsEl) return;
    categoryTabsEl.innerHTML = WIDGET_CATEGORIES.map((cat) => {
      const count = cat.id === 'all' ? WIDGETS.length : WIDGETS.filter((w) => w.category === cat.id).length;
      const active = cat.id === activeCategory ? 'is-active' : '';
      return `
        <button type="button" class="cat-pill ${active}" data-cat-id="${cat.id}">
          ${escapeHtml(cat.label)} <span class="cat-count">${count}</span>
        </button>
      `;
    }).join('');
  }

  categoryTabsEl?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-cat-id]');
    if (!btn) return;
    const catId = btn.dataset.catId;
    if (catId && catId !== activeCategory) {
      activeCategory = catId;
      renderCategoryTabs();
      renderGallery();
    }
  });

  function renderGallery() {
    renderCategoryTabs();
    const list = activeCategory === 'all' ? WIDGETS : WIDGETS.filter((w) => w.category === activeCategory);
    galleryGrid.innerHTML = list.map((w) => {
      const active = w.id === cfg.widget ? 'is-active' : '';
      const tags = w.tags.map((t) => `<span class="tag">${escapeHtml(t)}</span>`).join('');
      return `
        <button type="button" class="widget-card ${active}" data-widget-id="${w.id}" title="${escapeHtml(w.hint)}">
          <span class="wc-swatch" style="background: radial-gradient(circle at 30% 30%, ${w.defaultPalette.glow}, ${w.defaultPalette.liquid});">
            <span class="wc-icon">${w.icon}</span>
          </span>
          <span class="wc-body">
            <span class="wc-title">${escapeHtml(w.title)}</span>
            <span class="wc-tags">${tags}</span>
          </span>
        </button>
      `;
    }).join('');
  }

  galleryGrid.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-widget-id]');
    if (!btn) return;
    const id = btn.dataset.widgetId;
    if (id && id !== cfg.widget) {
      selectWidget(id);
    }
  });

  // 2. Render 6 Artistic Render Styles
  function renderStyles() {
    styleRow.innerHTML = STYLES.map((s) => {
      const active = s.id === cfg.style ? 'is-active' : '';
      return `
        <button type="button" class="style-pill ${active}" data-style-id="${s.id}" title="${escapeHtml(s.desc)}">
          <span class="sp-label">${escapeHtml(s.label)}</span>
          <span class="sp-sub">${escapeHtml(s.short)}</span>
        </button>
      `;
    }).join('');
  }

  styleRow.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-style-id]');
    if (!btn) return;
    cfg.style = btn.dataset.styleId;
    renderStyles();
    applyAndSave();
  });

  // FPS quick presets (60 / 45 / 30)
  const fpsPresetsEl = document.querySelector('.fps-presets');
  fpsPresetsEl?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-fps]');
    if (!btn) return;
    const fps = Math.max(30, Math.min(FPS_MAX, Math.round(Number(btn.dataset.fps) || FPS_MAX)));
    if (fps === cfg.fx.fps) return;
    cfg.fx.fps = fps;
    syncFormInputs();
    applyAndSave();
  });

  // 3. Auto-generate Widget Schema Controls
  function renderSchemaControls() {
    const meta = getWidgetMeta(cfg.widget);
    const entries = Object.entries(meta.schema || {});
    if (entries.length === 0) {
      schemaRoot.innerHTML = '<p class="muted">У этого виджета нет дополнительных параметров формы.</p>';
      return;
    }

    schemaRoot.innerHTML = entries
      .map(([key, def]) => {
        const val = cfg.params[key] ?? def.def;
        if (def.type === 'select') {
          const opts = (def.options || [])
            .map(
              (o) =>
                `<option value="${o.value}" ${val === o.value ? 'selected' : ''}>${escapeHtml(o.label)}</option>`
            )
            .join('');
          return `
            <div class="field-row">
              <label for="param-${key}">${escapeHtml(def.label)}</label>
              <select id="param-${key}" class="input" data-param-key="${key}">${opts}</select>
            </div>
          `;
        }
        if (def.type === 'toggle') {
          return `
            <label class="toggle-row">
              <span>${escapeHtml(def.label)}</span>
              <input type="checkbox" data-param-key="${key}" ${val ? 'checked' : ''} />
              <span class="toggle-switch"></span>
            </label>
          `;
        }
        const pct = def.max <= 1.5 ? `${Math.round(val * 100)}%` : String(val);
        return `
          <div class="field-range">
            <div class="field-label">
              <span>${escapeHtml(def.label)}</span>
              <output data-param-out="${key}">${pct}</output>
            </div>
            <input type="range" data-param-key="${key}" min="${def.min}" max="${def.max}" step="${def.step}" value="${val}" />
          </div>
        `;
      })
      .join('');
  }

  schemaRoot.addEventListener('input', (e) => {
    const el = e.target;
    const key = el.dataset.paramKey;
    if (!key) return;
    if (el.type === 'checkbox') {
      cfg.params[key] = el.checked;
    } else if (el.tagName === 'SELECT') {
      cfg.params[key] = el.value;
    } else {
      const v = Number(el.value);
      cfg.params[key] = v;
      const out = schemaRoot.querySelector(`[data-param-out="${key}"]`);
      if (out) out.textContent = Number(el.max) <= 1.5 ? `${Math.round(v * 100)}%` : String(v);
    }
    applyAndSave();
  });

  // 4. Palette Presets + Color Pickers
  function renderPalettePresets() {
    palettePresetsEl.innerHTML = PALETTE_PRESETS.map(
      (p) => `
        <button type="button" class="palette-chip" data-palette-id="${p.id}" title="${escapeHtml(p.name)}">
          <span class="pc-dots">
            <i style="background:${p.palette.liquid}"></i>
            <i style="background:${p.palette.glow}"></i>
            <i style="background:${p.palette.accent}"></i>
          </span>
          <span>${escapeHtml(p.name)}</span>
        </button>
      `
    ).join('');
  }

  palettePresetsEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-palette-id]');
    if (!btn) return;
    const preset = PALETTE_PRESETS.find((p) => p.id === btn.dataset.paletteId);
    if (!preset) return;
    cfg.palette = { ...preset.palette };
    syncFormInputs();
    applyAndSave();
  });

  for (const key of ['liquid', 'glow', 'glass', 'accent']) {
    const input = document.getElementById(`color-${key}`);
    input?.addEventListener('input', () => {
      cfg.palette[key] = input.value;
      applyAndSave();
    });
  }

  // 5. Tabs Navigation
  const tabBtns = document.querySelectorAll('[data-tab-btn]');
  const tabPanels = document.querySelectorAll('[data-tab-panel]');
  tabBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.tabBtn;
      tabBtns.forEach((b) => b.classList.toggle('is-active', b.dataset.tabBtn === id));
      tabPanels.forEach((p) => (p.hidden = p.dataset.tabPanel !== id));
    });
  });

  // 6. Bind FX, Quality, Mode, Labels, Behavior, Source inputs
  function bindRange(id, getter, setter, formatFn = (v) => String(v)) {
    const input = document.getElementById(id);
    const out = document.getElementById(`${id}-out`);
    if (!input) return;
    input.addEventListener('input', () => {
      const v = Number(input.value);
      setter(v);
      if (out) out.textContent = formatFn(v);
      applyAndSave();
    });
    return () => {
      const v = getter();
      input.value = String(v);
      if (out) out.textContent = formatFn(v);
    };
  }

  function bindCheckbox(id, getter, setter) {
    const input = document.getElementById(id);
    if (!input) return;
    input.addEventListener('change', () => {
      setter(input.checked);
      applyAndSave();
    });
    return () => {
      input.checked = Boolean(getter());
    };
  }

  function bindSelectOrInput(id, getter, setter) {
    const input = document.getElementById(id);
    if (!input) return;
    const evtName = input.tagName === 'SELECT' ? 'change' : 'input';
    input.addEventListener(evtName, () => {
      setter(input.value);
      applyAndSave();
    });
    return () => {
      input.value = String(getter() ?? '');
    };
  }

  const syncers = [
    bindRange('fx-bloom', () => cfg.fx.bloom, (v) => (cfg.fx.bloom = v), (v) => `${Math.round(v * 100)}%`),
    bindRange('fx-pixel-scale', () => cfg.fx.pixelScale, (v) => (cfg.fx.pixelScale = v), (v) => `${v} px`),
    bindRange('fx-outline', () => cfg.fx.outline, (v) => (cfg.fx.outline = v), (v) => `${Math.round(v * 100)}%`),
    bindRange('fx-dither', () => cfg.fx.dither, (v) => (cfg.fx.dither = v), (v) => `${Math.round(v * 100)}%`),
    bindRange('fx-shake', () => cfg.fx.shake, (v) => (cfg.fx.shake = v), (v) => `${Math.round(v * 100)}%`),
    bindRange('fx-zoom', () => cfg.fx.cameraZoom, (v) => (cfg.fx.cameraZoom = v), (v) => `${Math.round(v * 100)}%`),
    bindRange(
      'fx-fps',
      () => cfg.fx.fps,
      (v) => (cfg.fx.fps = Math.max(30, Math.min(FPS_MAX, Math.round(v)))),
      (v) => `${Math.round(v)} FPS`
    ),
    bindSelectOrInput('cfg-quality', () => cfg.quality, (v) => (cfg.quality = QUALITIES[v] ? v : 'high')),
    bindSelectOrInput('cfg-mode', () => cfg.mode, (v) => {
      cfg.mode = MODES.some((m) => m.id === v) ? v : 'alert';
      updateModeConditionalUI();
    }),
    bindSelectOrInput('beh-goal-target', () => cfg.behavior.goalTarget, (v) => (cfg.behavior.goalTarget = Math.max(1, Number(v) || 10000))),
    bindSelectOrInput('beh-goal-title', () => cfg.behavior.goalTitle, (v) => (cfg.behavior.goalTitle = v)),
    bindRange('beh-duration', () => cfg.behavior.duration, (v) => (cfg.behavior.duration = v), (v) => `${v} сек`),
    bindSelectOrInput('beh-min-amount', () => cfg.behavior.minAmount, (v) => (cfg.behavior.minAmount = Math.max(0, Number(v) || 0))),
    bindSelectOrInput('beh-currency', () => cfg.behavior.currency, (v) => (cfg.behavior.currency = v)),
    bindCheckbox('beh-idle', () => cfg.behavior.idle, (v) => (cfg.behavior.idle = v)),
    bindCheckbox('fx-shadows', () => cfg.fx.shadows !== false, (v) => (cfg.fx.shadows = v)),
    bindCheckbox('fx-caustics', () => cfg.fx.caustics !== false, (v) => (cfg.fx.caustics = v)),
    bindCheckbox('fx-dof', () => cfg.fx.dof !== false, (v) => (cfg.fx.dof = v)),
    bindCheckbox('beh-hide-idle', () => cfg.behavior.hideWhenIdle, (v) => (cfg.behavior.hideWhenIdle = v)),
    bindCheckbox('rot-auto', () => cfg.behavior.autoRotate, (v) => (cfg.behavior.autoRotate = v)),
    bindCheckbox('rot-donate-spin', () => cfg.behavior.donateSpin, (v) => (cfg.behavior.donateSpin = v)),
    bindRange('rot-speed', () => cfg.behavior.rotateSpeed, (v) => (cfg.behavior.rotateSpeed = v), (v) => `${Number(v).toFixed(1)}×`),
    bindCheckbox('lbl-show', () => cfg.labels.show, (v) => (cfg.labels.show = v)),
    bindCheckbox('lbl-name', () => cfg.labels.name, (v) => (cfg.labels.name = v)),
    bindCheckbox('lbl-amount', () => cfg.labels.amount, (v) => (cfg.labels.amount = v)),
    bindCheckbox('lbl-message', () => cfg.labels.message, (v) => (cfg.labels.message = v)),
    bindSelectOrInput('lbl-font', () => cfg.labels.font, (v) => (cfg.labels.font = v)),
    bindSelectOrInput('lbl-goal-font', () => cfg.labels.goalFont, (v) => (cfg.labels.goalFont = v)),
    bindRange('lbl-goal-title-size', () => cfg.labels.goalTitleSize, (v) => (cfg.labels.goalTitleSize = v), (v) => `${Math.round(v)} px`),
    bindRange('lbl-goal-num-size', () => cfg.labels.goalNumbersSize, (v) => (cfg.labels.goalNumbersSize = v), (v) => `${Math.round(v)} px`),
    bindSelectOrInput('lbl-position', () => cfg.labels.position, (v) => (cfg.labels.position = v)),
    bindRange('lbl-scale', () => cfg.labels.scale, (v) => (cfg.labels.scale = v), (v) => `${Math.round(v * 100)}%`),
    bindSelectOrInput('da-client-id', () => cfg.source.clientId, (v) => (cfg.source.clientId = v.trim() || BUILT_IN_DA_APP.clientId)),
    bindSelectOrInput('da-relay-url', () => cfg.source.relay, (v) => (cfg.source.relay = v.trim().replace(/\/+$/, '') || BUILT_IN_DA_APP.relay)),
  ].filter(Boolean);

  function updateStyleConditionalUI() {
    const stylizeBox = document.getElementById('stylize-fx-group');
    if (stylizeBox) {
      const isStylized = cfg.style === 'pixel' || cfg.style === 'toon' || cfg.style === 'ps1';
      stylizeBox.classList.toggle('is-highlighted', isStylized);
    }
  }

  function updateModeConditionalUI() {
    const goalBox = document.getElementById('goal-settings-box');
    const goalTestBtn = document.getElementById('btn-test-goal-step');
    const isGoalLike = cfg.mode === 'goal' || cfg.mode === 'session';
    if (goalBox) goalBox.hidden = !isGoalLike;
    if (goalTestBtn) goalTestBtn.hidden = !isGoalLike;
  }

  function syncFormInputs() {
    for (const key of ['liquid', 'glow', 'glass', 'accent']) {
      const input = document.getElementById(`color-${key}`);
      if (input) input.value = cfg.palette[key];
    }
    syncers.forEach((fn) => fn());
    document.querySelectorAll('[data-source-kind]').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.sourceKind === cfg.source.kind);
    });
    const daPanel = document.getElementById('da-live-fields');
    if (daPanel) daPanel.hidden = cfg.source.kind !== 'da';
    updateModeConditionalUI();
    updateStyleConditionalUI();
    renderDAStatus();
  }

  // Source kind switcher (Demo vs Live DA)
  document.querySelectorAll('[data-source-kind]').forEach((btn) => {
    btn.addEventListener('click', () => {
      cfg.source.kind = btn.dataset.sourceKind;
      syncFormInputs();
      applyAndSave();
    });
  });

  // Preview Background Switcher
  document.querySelectorAll('[data-bg-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.bgMode;
      previewStage.dataset.bg = mode;
      document.querySelectorAll('[data-bg-mode]').forEach((b) => b.classList.toggle('is-active', b === btn));
    });
  });

  // Reset orbit angle
  document.getElementById('btn-reset-orbit')?.addEventListener('click', () => {
    engine.resetOrbit();
  });

  // Test Donation Buttons
  document.querySelectorAll('[data-test-donate]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const amt = Number(btn.dataset.testDonate) || 500;
      const cur = cfg.behavior.currency === 'any' ? 'RUB' : cfg.behavior.currency;
      const evt = makeDemoDonation(amt, cur);
      const power = computeDonationPower(evt.amount, evt.currency);
      engine.triggerDonation(evt, power);
      labels.showDonation(evt, cfg.behavior.duration);
      if (cfg.mode === 'goal' || cfg.mode === 'session') {
        previewRaised += amt;
        syncPreviewProgress();
      }
    });
  });

  document.getElementById('btn-test-goal-step')?.addEventListener('click', () => {
    const target = Math.max(1, Number(cfg.behavior.goalTarget) || 10000);
    previewRaised = previewRaised >= target ? Math.round(target * 0.15) : Math.min(target, previewRaised + Math.round(target * 0.2));
    syncPreviewProgress();
    engine.triggerDonation(makeDemoDonation(Math.round(target * 0.2), 'RUB'), 1.0);
  });

  // DonationAlerts OAuth & Relay Controls
  const redirectUriEl = document.getElementById('da-redirect-uri');
  const exactRedirectUri = getRedirectUri();
  if (redirectUriEl) redirectUriEl.value = exactRedirectUri;

  document.getElementById('btn-copy-redirect')?.addEventListener('click', () => {
    copyText(exactRedirectUri, 'Redirect URI скопирован!');
  });

  const appsLink = document.getElementById('da-apps-link');
  if (appsLink) appsLink.href = DA_APPS_URL;

  const relayCodeEl = document.getElementById('relay-code-preview');
  if (relayCodeEl) relayCodeEl.textContent = RELAY_SNIPPET;

  document.getElementById('btn-copy-relay-code')?.addEventListener('click', () => {
    copyText(RELAY_SNIPPET, 'Код Cloudflare Worker скопирован!');
  });

  let lastDaVerifyError = '';

  function renderDAStatus() {
    if (!daStatusBox) return;
    if (!daToken) {
      daStatusBox.dataset.state = 'disconnected';
      daStatusBox.innerHTML = `
        <div class="da-st-dot"></div>
        <div class="da-st-text">
          <strong>Аккаунт не подключён</strong>
          <span>Нажмите «Подключить DonationAlerts» или вставьте токен вручную.</span>
        </div>
      `;
      return;
    }
    if (daProfile) {
      daStatusBox.dataset.state = 'connected';
      daStatusBox.innerHTML = `
        ${daProfile.avatar ? `<img class="da-avatar" src="${escapeHtml(daProfile.avatar)}" alt="" />` : '<div class="da-st-dot"></div>'}
        <div class="da-st-text">
          <strong>${escapeHtml(daProfile.name || daProfile.code || 'Подключено')}</strong>
          <span>ID #${escapeHtml(daProfile.id)} · токен готов к генерации ссылки OBS</span>
        </div>
      `;
    } else {
      const jwt = inspectJwtToken(daToken);
      let subline = lastDaVerifyError
        ? lastDaVerifyError
        : jwt.isJwt && Array.isArray(jwt.scopes)
          ? `Токен JWT (${jwt.scopes.length} прав: ${jwt.scopes.join(', ') || 'нет'}). Нажмите «Проверить подключение».`
          : 'Нажмите «Проверить подключение», чтобы проверить профиль и релей.';
      daStatusBox.dataset.state = 'token_only';
      daStatusBox.innerHTML = `
        <div class="da-st-dot"></div>
        <div class="da-st-text">
          <strong>Токен сохранён в текущей сессии</strong>
          <span>${escapeHtml(subline)}</span>
        </div>
      `;
    }
  }

  document.getElementById('btn-da-oauth')?.addEventListener('click', () => {
    try {
      cfg.source.kind = 'da';
      storage.saveDraft(cfg);
      const url = buildAuthorizeUrl({
        clientId: cfg.source.clientId || BUILT_IN_DA_APP.clientId,
        redirectUri: exactRedirectUri,
      });
      window.location.href = url;
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'err');
    }
  });

  document.getElementById('btn-da-reset-defaults')?.addEventListener('click', () => {
    cfg.source.clientId = BUILT_IN_DA_APP.clientId;
    cfg.source.relay = BUILT_IN_DA_APP.relay;
    syncFormInputs();
    applyAndSave();
    toast('Восстановлены встроенные App ID и CORS-релей.', 'ok');
  });

  const manualTokenInput = document.getElementById('da-manual-token');
  document.getElementById('btn-save-manual-token')?.addEventListener('click', () => {
    const val = manualTokenInput ? manualTokenInput.value.trim() : '';
    if (!val) {
      toast('Вставьте access_token в поле выше.', 'warn');
      return;
    }
    daToken = val.replace(/^Bearer\s+/i, '').trim();
    daProfile = null;
    lastDaVerifyError = '';
    storage.setToken(daToken);
    storage.setProfile(null);
    if (manualTokenInput) manualTokenInput.value = '';
    renderDAStatus();
    toast('Токен сохранён в sessionStorage браузера.', 'ok');
  });

  document.getElementById('btn-da-forget')?.addEventListener('click', () => {
    daToken = '';
    daProfile = null;
    lastDaVerifyError = '';
    storage.clearToken();
    renderDAStatus();
    toast('Токен удалён из текущей сессии.', 'info');
  });

  async function verifyDAConnection() {
    if (!daToken) {
      toast('Сначала подключите DonationAlerts или сохраните токен.', 'warn');
      return;
    }
    const btn = document.getElementById('btn-da-verify');
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Проверка…';
    }
    lastDaVerifyError = '';
    try {
      const api = createDAApiClient({ token: daToken, relay: cfg.source.relay });
      const user = await api.getUserOAuth();
      daProfile = { id: user.id, name: user.name, code: user.code, avatar: user.avatar };
      storage.setProfile(daProfile);
      renderDAStatus();
      toast(`Подключено: ${user.name || user.code} (ID #${user.id})!`, 'ok');
    } catch (err) {
      lastDaVerifyError = err instanceof Error ? err.message : 'Ошибка проверки токена';
      renderDAStatus();
      toast(lastDaVerifyError, 'err');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Проверить подключение';
      }
    }
  }

  document.getElementById('btn-da-verify')?.addEventListener('click', verifyDAConnection);

  // 7. Primary CTA: Generate OBS Link Modal
  let latestObsUrl = '';

  async function refreshObsUrl() {
    latestObsUrl = await buildObsUrl(window.location.href, cfg, {
      token: daToken,
      includeToken: includeTokenInUrl,
    });
    const displayUrl =
      maskTokenInInput && includeTokenInUrl && daToken && cfg.source.kind === 'da'
        ? latestObsUrl.replace(/(&k=)[^&]+/, '$1••••••••(токен скрыт)')
        : latestObsUrl;

    if (obsUrlInput) obsUrlInput.value = displayUrl;
    if (obsUrlMeta) {
      const hasToken = includeTokenInUrl && Boolean(daToken) && cfg.source.kind === 'da';
      const modeBadge =
        cfg.source.kind === 'da'
          ? hasToken
            ? 'Live DonationAlerts (с токеном в #hash)'
            : 'Live DA без токена → откроется в демо-режиме'
          : 'Демо-режим (без подключения DA)';
      obsUrlMeta.textContent = `${modeBadge} · ${Math.round(cfg.fx.fps)} FPS · длина ${latestObsUrl.length} симв.`;
    }
  }

  document.getElementById('btn-finish-obs')?.addEventListener('click', async () => {
    await refreshObsUrl();
    obsModal.hidden = false;
  });

  document.getElementById('btn-close-modal')?.addEventListener('click', () => {
    obsModal.hidden = true;
  });
  obsModal?.addEventListener('click', (e) => {
    if (e.target === obsModal) obsModal.hidden = true;
  });

  const chkEmbedToken = document.getElementById('chk-embed-token');
  const chkMaskToken = document.getElementById('chk-mask-token');
  chkEmbedToken?.addEventListener('change', async () => {
    includeTokenInUrl = chkEmbedToken.checked;
    await refreshObsUrl();
  });
  chkMaskToken?.addEventListener('change', async () => {
    maskTokenInInput = chkMaskToken.checked;
    await refreshObsUrl();
  });

  document.getElementById('btn-copy-obs-url')?.addEventListener('click', async () => {
    await refreshObsUrl();
    copyText(latestObsUrl, 'Готовая OBS-ссылка скопирована!');
  });

  document.getElementById('btn-open-obs-preview')?.addEventListener('click', async () => {
    await refreshObsUrl();
    window.open(latestObsUrl, '_blank', 'noopener');
  });

  document.getElementById('btn-open-obs-demo')?.addEventListener('click', async () => {
    const demoUrl = await buildObsUrl(window.location.href, cfg, {
      token: '',
      includeToken: false,
      demo: true,
      debug: true,
    });
    window.open(demoUrl, '_blank', 'noopener');
  });

  // Export / Import JSON & Reset
  document.getElementById('btn-export-json')?.addEventListener('click', () => {
    const clean = cloneConfig(cfg);
    copyText(JSON.stringify(clean, null, 2), 'JSON-конфиг скопирован в буфер!');
  });

  document.getElementById('btn-reset-all')?.addEventListener('click', () => {
    storage.clearDraft();
    const meta = getWidgetMeta('potion');
    cfg = mergeConfig({}, meta);
    renderGallery();
    renderStyles();
    renderSchemaControls();
    syncFormInputs();
    applyAndSave({ remount: true });
    toast('Настройки сброшены к заводским.', 'info');
  });

  // Initial render
  renderGallery();
  renderStyles();
  renderPalettePresets();
  renderSchemaControls();
  syncFormInputs();
  applyAndSave({ remount: true });

  // After returning from DonationAlerts OAuth callback, open the DA tab and auto-verify if relay is set
  if (authStatus === 'ok') {
    cfg.source.kind = 'da';
    syncFormInputs();
    tabBtns.forEach((b) => b.classList.toggle('is-active', b.dataset.tabBtn === 'da'));
    tabPanels.forEach((p) => (p.hidden = p.dataset.tabPanel !== 'da'));
    if (daToken && cfg.source.relay) {
      verifyDAConnection();
    }
  }
}

initConfigurator();
