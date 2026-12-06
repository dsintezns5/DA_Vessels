import { FPS_MIN, FPS_MAX, FPS_DEFAULT, clampFrameRate } from './fps.js';

/**
 * Render frame-rate limits live in `core/fps.js` (single source of truth) and are
 * re-exported here for convenience: default 60 FPS, minimum 30 FPS.
 */
export { FPS_MIN, FPS_MAX, FPS_DEFAULT, clampFrameRate };

export const CONFIG_VERSION = 1;

/**
 * Public shared DonationAlerts OAuth App & stateless CORS relay.
 * Note: OAuth Client ID (App ID) is public by design in OAuth 2.0 Implicit Grant —
 * each streamer authorizes their OWN DonationAlerts account and keeps their own token
 * strictly in their browser & OBS #hash. The relay holds no secrets or user state.
 */
export const BUILT_IN_DA_APP = {
  clientId: '23558',
  relay: 'https://odd-butterfly-e71a.bezon000.workers.dev',
};

export const LABEL_FONTS = [
  { id: 'auto', label: 'Авто (под 3D-стиль)' },
  { id: 'modern', label: 'Современный (Inter)' },
  { id: 'rubik', label: 'Чистый стрим (Rubik)' },
  { id: 'bold', label: 'Жирный геймерский (Russo One)' },
  { id: 'unbounded', label: 'Широкий дисплей (Unbounded)' },
  { id: 'rounded', label: 'Мягкий округлый (Comfortaa)' },
  { id: 'fantasy', label: 'Фэнтези / Антиква (Cormorant)' },
  { id: 'pixel', label: 'Пиксельный 8-bit (Press Start 2P)' },
  { id: 'cyber', label: 'Киберпанк / Техно (Tektur)' },
  { id: 'comic', label: 'Игровой комикс (Balsamiq Sans)' },
  { id: 'hand', label: 'Рукописный (Marck Script)' },
];

export const LABEL_FONT_IDS = LABEL_FONTS.map((f) => f.id);
export const GOAL_FONT_IDS = ['inherit', ...LABEL_FONT_IDS];

export const STYLES = [
  {
    id: 'cinematic',
    modeIndex: 0,
    label: 'Кино 3D',
    short: 'PBR + HDR',
    desc: 'Фотореалистичное стекло, студийные блики и мягкое HDR-свечение',
  },
  {
    id: 'pixel',
    modeIndex: 1,
    label: 'Пиксель-арт',
    short: '8/16-bit',
    desc: 'Чёткая пиксельная сетка, Bayer-дизеринг, квантование палитры и контур',
  },
  {
    id: 'toon',
    modeIndex: 2,
    label: 'Аниме / Toon',
    short: 'Cel-shading',
    desc: 'Стилизованные цветовые полосы, насыщенные оттенки и графическая обводка',
  },
  {
    id: 'ps1',
    modeIndex: 3,
    label: 'Ретро PS1',
    short: '90s 3D',
    desc: 'Низкое разрешение, 5-битный цвет, дизеринг и винтажный 3D-шарм',
  },
  {
    id: 'neon',
    modeIndex: 4,
    label: 'Неон',
    short: 'Cyber HDR',
    desc: 'Усиленное свечение, хроматические ореолы и контрастный кибер-блеск',
  },
  {
    id: 'clay',
    modeIndex: 5,
    label: 'Глина',
    short: 'Soft Matte',
    desc: 'Мягкий пастельный матовый рендер с тёплым студийным светом',
  },
];

export const STYLE_MAP = Object.fromEntries(STYLES.map((s) => [s.id, s]));

export const QUALITIES = {
  low: {
    id: 'low',
    label: 'Лёгкое',
    maxDpr: 1.0,
    resScale: 0.85,
    samples: 0,
    raymarchSteps: 18,
    transmissionScale: 0.35,
    bloomLevels: 2,
  },
  medium: {
    id: 'medium',
    label: 'Среднее',
    maxDpr: 1.5,
    resScale: 1.0,
    samples: 2,
    raymarchSteps: 30,
    transmissionScale: 0.6,
    bloomLevels: 3,
  },
  high: {
    id: 'high',
    label: 'Ультра',
    maxDpr: 2.0,
    resScale: 1.0,
    samples: 4,
    raymarchSteps: 48,
    transmissionScale: 1.0,
    bloomLevels: 3,
  },
};

export const MODES = [
  { id: 'alert', label: 'Алерт', desc: 'Яркий всплеск, плеск и анимация при каждом донате' },
  { id: 'goal', label: 'Цель сбора', desc: 'Сосуд постепенно наполняется к целевой сумме' },
  { id: 'session', label: 'За стрим', desc: 'Накапливает сумму донатов за текущую сессию OBS' },
];

export const PALETTE_PRESETS = [
  {
    id: 'arcane',
    name: 'Аркановый эликсир',
    palette: { liquid: '#7c3aed', glow: '#d8b4fe', glass: '#e6f5ff', accent: '#ffd166' },
  },
  {
    id: 'ruby-apple',
    name: 'Яблочный рубин',
    palette: { liquid: '#d91e36', glow: '#ff6b8b', glass: '#fff2f4', accent: '#6ee7b7' },
  },
  {
    id: 'amber-honey',
    name: 'Янтарный мёд',
    palette: { liquid: '#e07a00', glow: '#ffd166', glass: '#fff8e7', accent: '#fff1b8' },
  },
  {
    id: 'emerald-brew',
    name: 'Изумрудное зелье',
    palette: { liquid: '#059669', glow: '#6ee7b7', glass: '#ecfdf5', accent: '#fde047' },
  },
  {
    id: 'cyber-neon',
    name: 'Кибер-неон',
    palette: { liquid: '#ec4899', glow: '#38bdf8', glass: '#e0f2fe', accent: '#f472b6' },
  },
  {
    id: 'solar-flame',
    name: 'Солнечное пламя',
    palette: { liquid: '#f97316', glow: '#fde047', glass: '#fff7ed', accent: '#fb7185' },
  },
  {
    id: 'frost-crystal',
    name: 'Ледяной кристалл',
    palette: { liquid: '#0ea5e9', glow: '#a5f3fc', glass: '#f0f9ff', accent: '#c084fc' },
  },
  {
    id: 'sakura-cloud',
    name: 'Облако сакуры',
    palette: { liquid: '#f472b6', glow: '#fde68a', glass: '#fdf2f8', accent: '#93c5fd' },
  },
];

export const DEFAULT_CONFIG = {
  v: CONFIG_VERSION,
  widget: 'potion',
  style: 'cinematic',
  quality: 'high',
  mode: 'alert',
  palette: {
    liquid: '#7c3aed',
    glow: '#d8b4fe',
    glass: '#e6f5ff',
    accent: '#ffd166',
  },
  params: {},
  fx: {
    bloom: 0.78,
    pixelScale: 6,
    outline: 0.48,
    dither: 0.42,
    shake: 0.55,
    cameraZoom: 1.0,
    fps: FPS_DEFAULT,
    // Independent sub-toggles for the enhanced light effects (quality pass);
    // both are inert while the preset is «Лёгкое» or the widget is base-mode
    shadows: true,
    caustics: true,
    dof: true,
  },
  labels: {
    show: true,
    name: true,
    amount: true,
    message: true,
    font: 'auto',
    goalFont: 'inherit',
    goalTitleSize: 22,
    goalNumbersSize: 16,
    scale: 1.0,
    position: 'bottom',
  },
  behavior: {
    duration: 6,
    minAmount: 0,
    currency: 'any',
    goalTarget: 10000,
    goalTitle: 'Цель стрима',
    idle: true,
    hideWhenIdle: false,
    autoRotate: false,
    donateSpin: true,
    rotateSpeed: 1.0,
  },
  source: {
    kind: 'da',
    relay: BUILT_IN_DA_APP.relay,
    clientId: BUILT_IN_DA_APP.clientId,
  },
};

export function cloneConfig(cfg) {
  return JSON.parse(JSON.stringify(cfg));
}

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function sanitizeHexColor(value, fallback) {
  if (typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value.trim())) {
    return value.trim().toLowerCase();
  }
  return fallback;
}

function clampNum(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function getSchemaDefaults(schema = {}) {
  const out = {};
  for (const [key, def] of Object.entries(schema)) {
    out[key] = def.def;
  }
  return out;
}

export function mergeConfig(partial = {}, widgetMeta = null) {
  const base = cloneConfig(DEFAULT_CONFIG);
  const src = isPlainObject(partial) ? partial : {};

  base.v = CONFIG_VERSION;
  if (typeof src.widget === 'string' && src.widget) base.widget = src.widget;
  if (typeof src.style === 'string' && STYLE_MAP[src.style]) base.style = src.style;
  if (typeof src.quality === 'string' && QUALITIES[src.quality]) base.quality = src.quality;
  if (typeof src.mode === 'string' && MODES.some((m) => m.id === src.mode)) base.mode = src.mode;

  // Apply widget default palette if widgetMeta provided and partial doesn't override palette
  const widgetPalette = widgetMeta && widgetMeta.defaultPalette ? widgetMeta.defaultPalette : base.palette;
  const pSrc = isPlainObject(src.palette) ? src.palette : {};
  base.palette = {
    liquid: sanitizeHexColor(pSrc.liquid, widgetPalette.liquid || base.palette.liquid),
    glow: sanitizeHexColor(pSrc.glow, widgetPalette.glow || base.palette.glow),
    glass: sanitizeHexColor(pSrc.glass, widgetPalette.glass || base.palette.glass),
    accent: sanitizeHexColor(pSrc.accent, widgetPalette.accent || base.palette.accent),
  };

  // Merge widget-specific schema params
  const schema = widgetMeta && widgetMeta.schema ? widgetMeta.schema : {};
  const schemaDefaults = getSchemaDefaults(schema);
  const rawParams = isPlainObject(src.params) ? src.params : {};
  base.params = { ...schemaDefaults };
  for (const [k, v] of Object.entries(rawParams)) {
    const field = schema[k];
    if (!field) {
      base.params[k] = v;
      continue;
    }
    if (field.type === 'range') {
      base.params[k] = clampNum(v, field.min ?? 0, field.max ?? 1, field.def);
    } else if (field.type === 'toggle') {
      base.params[k] = Boolean(v);
    } else if (field.type === 'select') {
      const valid = (field.options || []).some((o) => o.value === v);
      base.params[k] = valid ? v : field.def;
    } else {
      base.params[k] = v;
    }
  }

  const fx = isPlainObject(src.fx) ? src.fx : {};
  base.fx = {
    bloom: clampNum(fx.bloom, 0, 2, base.fx.bloom),
    pixelScale: clampNum(fx.pixelScale, 2, 16, base.fx.pixelScale),
    outline: clampNum(fx.outline, 0, 1, base.fx.outline),
    dither: clampNum(fx.dither, 0, 1, base.fx.dither),
    shake: clampNum(fx.shake, 0, 1.5, base.fx.shake),
    cameraZoom: clampNum(fx.cameraZoom, 0.7, 1.45, base.fx.cameraZoom),
    fps: clampFrameRate(fx.fps === undefined ? base.fx.fps : fx.fps, base.fx.fps),
    shadows: fx.shadows !== undefined ? Boolean(fx.shadows) : true,
    caustics: fx.caustics !== undefined ? Boolean(fx.caustics) : true,
    dof: fx.dof !== undefined ? Boolean(fx.dof) : true,
  };

  const labels = isPlainObject(src.labels) ? src.labels : {};
  base.labels = {
    show: labels.show !== undefined ? Boolean(labels.show) : base.labels.show,
    name: labels.name !== undefined ? Boolean(labels.name) : base.labels.name,
    amount: labels.amount !== undefined ? Boolean(labels.amount) : base.labels.amount,
    message: labels.message !== undefined ? Boolean(labels.message) : base.labels.message,
    font: LABEL_FONT_IDS.includes(labels.font) ? labels.font : base.labels.font,
    goalFont: GOAL_FONT_IDS.includes(labels.goalFont) ? labels.goalFont : base.labels.goalFont,
    goalTitleSize: clampNum(labels.goalTitleSize, 12, 56, base.labels.goalTitleSize),
    goalNumbersSize: clampNum(labels.goalNumbersSize, 12, 40, base.labels.goalNumbersSize),
    scale: clampNum(labels.scale, 0.6, 1.8, base.labels.scale),
    position: ['bottom', 'top'].includes(labels.position) ? labels.position : base.labels.position,
  };

  const beh = isPlainObject(src.behavior) ? src.behavior : {};
  base.behavior = {
    duration: clampNum(beh.duration, 2, 20, base.behavior.duration),
    minAmount: clampNum(beh.minAmount, 0, 1000000, base.behavior.minAmount),
    currency: typeof beh.currency === 'string' ? beh.currency.slice(0, 6) : base.behavior.currency,
    goalTarget: clampNum(beh.goalTarget, 1, 100000000, base.behavior.goalTarget),
    goalTitle: typeof beh.goalTitle === 'string' ? beh.goalTitle.slice(0, 60) : base.behavior.goalTitle,
    idle: beh.idle !== undefined ? Boolean(beh.idle) : base.behavior.idle,
    hideWhenIdle: beh.hideWhenIdle !== undefined ? Boolean(beh.hideWhenIdle) : base.behavior.hideWhenIdle,
    autoRotate: beh.autoRotate !== undefined ? Boolean(beh.autoRotate) : base.behavior.autoRotate,
    donateSpin: beh.donateSpin !== undefined ? Boolean(beh.donateSpin) : base.behavior.donateSpin,
    rotateSpeed: clampNum(beh.rotateSpeed, 0.1, 3.0, base.behavior.rotateSpeed),
  };

  const s = isPlainObject(src.source) ? src.source : {};
  const rawRelay = typeof s.relay === 'string' ? s.relay.trim().replace(/\/+$/, '') : '';
  const rawClientId = typeof s.clientId === 'string' ? s.clientId.trim() : '';
  base.source = {
    kind: ['demo', 'da'].includes(s.kind) ? s.kind : base.source.kind,
    relay: rawRelay || BUILT_IN_DA_APP.relay,
    clientId: rawClientId || BUILT_IN_DA_APP.clientId,
  };

  return base;
}

export function extractDiff(obj, ref) {
  if (!isPlainObject(obj) || !isPlainObject(ref)) {
    return obj === ref ? undefined : obj;
  }
  const diff = {};
  let hasKeys = false;
  for (const key of Object.keys(obj)) {
    const val = obj[key];
    const refVal = ref[key];
    if (isPlainObject(val) && isPlainObject(refVal)) {
      const sub = extractDiff(val, refVal);
      if (sub !== undefined && Object.keys(sub).length > 0) {
        diff[key] = sub;
        hasKeys = true;
      }
    } else if (val !== refVal) {
      diff[key] = val;
      hasKeys = true;
    }
  }
  return hasKeys ? diff : undefined;
}
