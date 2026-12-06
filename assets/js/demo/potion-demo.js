/**
 * DA Vessels · Quality bench for the REAL potion widget.
 *
 * Mounts the project's own engine + registry potion widget (glass with real
 * transmission, sloshing liquid shader, bubbles, cork, brass collar) and adds
 * the evaluation UI:
 *   • base ↔ enhanced compare (shadows + enriched studio IBL, engine.setEnhanced)
 *   • all 6 artistic render styles (post.js pipeline)
 *   • quality presets (low/medium/high)
 *   • liquid color / fill level / sloshiness / cork toggle
 *   • donation test burst (liquid splash + cork pop + sparkles)
 *   • drag-to-rotate interactive orbit (engine interactive mode)
 *
 * Run:  python -m http.server 8091   →   http://localhost:8091/potion-demo.html
 */
import { createEngine } from '../gfx/engine.js';
import { getWidgetMeta } from '../widgets/registry.js';
import { mergeConfig, STYLES, QUALITIES } from '../core/config.js';

const statsEl = document.getElementById('stats');

const engine = createEngine(document.getElementById('scene'), {
  interactive: true,
  enhanced: true,
  onStats: (s) => {
    statsEl.innerHTML =
      `<b>${s.fps} FPS</b> · пресет «${s.quality}» · разрешение ×${s.resScale}`;
  },
});

const widgetMeta = getWidgetMeta('potion');
let cfg = mergeConfig({}, widgetMeta);

engine.mountWidget(widgetMeta, cfg);
engine.start();

// ── Chip-group helper ─────────────────────────────────────────────────────────
function bindGroup(containerId, items, getActive, onPick) {
  const box = document.getElementById(containerId);
  for (const it of items) {
    const b = document.createElement('button');
    b.className = 'chip';
    b.textContent = it.label;
    b.dataset.id = it.id;
    b.addEventListener('click', () => {
      onPick(it.id);
      refresh();
    });
    box.appendChild(b);
  }
  function refresh() {
    for (const b of box.children) {
      b.classList.toggle('active', b.dataset.id === getActive());
    }
  }
  refresh();
}

bindGroup(
  'grp-compare',
  [
    { id: 'base', label: 'База · как сейчас' },
    { id: 'enh', label: 'Улучшено · тени + магия жидкости' },
  ],
  () => (engine.isEnhanced() ? 'enh' : 'base'),
  (id) => engine.setEnhanced(id === 'enh')
);

bindGroup(
  'grp-style',
  STYLES.map((s) => ({ id: s.id, label: s.label })),
  () => cfg.style,
  (id) => {
    cfg.style = id;
    engine.applyConfig(cfg);
  }
);

bindGroup(
  'grp-quality',
  Object.values(QUALITIES).map((q) => ({ id: q.id, label: q.label })),
  () => cfg.quality,
  (id) => {
    cfg.quality = id;
    engine.applyConfig(cfg);
  }
);

// ── Liquid controls ───────────────────────────────────────────────────────────
function lighten(hex, t) {
  const n = parseInt(hex.slice(1), 16);
  const mix = (c) => Math.round(c + (255 - c) * t);
  const r = mix((n >> 16) & 255);
  const g = mix((n >> 8) & 255);
  const b = mix(n & 255);
  return `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

const colorInput = document.getElementById('liquid-color');
colorInput.value = cfg.palette.liquid;
colorInput.addEventListener('input', () => {
  cfg.palette.liquid = colorInput.value;
  cfg.palette.glow = lighten(colorInput.value, 0.45);
  engine.applyConfig(cfg);
});

const fillInput = document.getElementById('fill');
const fillVal = document.getElementById('fill-val');
fillInput.value = String(cfg.params.fill ?? 0.48);
fillVal.textContent = `${Math.round(fillInput.value * 100)}%`;
fillInput.addEventListener('input', () => {
  cfg.params.fill = Number(fillInput.value);
  fillVal.textContent = `${Math.round(cfg.params.fill * 100)}%`;
  engine.applyConfig(cfg);
});

const wobbleInput = document.getElementById('wobble');
wobbleInput.value = String(cfg.params.wobble ?? 0.78);
wobbleInput.addEventListener('input', () => {
  cfg.params.wobble = Number(wobbleInput.value);
  engine.applyConfig(cfg);
});

const corkInput = document.getElementById('cork');
corkInput.checked = cfg.params.cork !== false;
corkInput.addEventListener('change', () => {
  cfg.params.cork = corkInput.checked;
  engine.applyConfig(cfg);
});

// ── Independent light-effect sub-toggles (shadows / caustics / dof) ───────────
for (const [id, key] of [['fx-shadows', 'shadows'], ['fx-caustics', 'caustics'], ['fx-dof', 'dof']]) {
  const box = document.getElementById(id);
  box.checked = cfg.fx[key] !== false;
  box.addEventListener('change', () => {
    cfg.fx[key] = box.checked;
    engine.applyConfig(cfg);
  });
}

// ── Donation test & auto-rotate ───────────────────────────────────────────────
document.getElementById('donate').addEventListener('click', () => {
  engine.triggerDonation({ amount: 500, name: 'Тест доната' }, 1.0);
});

const rotInput = document.getElementById('autorot');
rotInput.checked = Boolean(cfg.behavior.autoRotate);
rotInput.addEventListener('change', () => {
  cfg.behavior.autoRotate = rotInput.checked;
  engine.applyConfig(cfg);
});