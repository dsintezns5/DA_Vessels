/**
 * DA Vessels · widget smoke harness (browser-side regression gate).
 *
 * Mounts EVERY widget from the registry through the real engine in both
 * quality modes (base + enhanced), cycles all six post-processing styles on
 * each mount and collects console.error / window.onerror output. Any shader
 * compile failure, null-index crash or dispose error lands in the report.
 *
 * Open: http://localhost:8091/tests/widget-smoke.html
 * Green result: document.title === "SMOKE OK" and the last line says OK.
 */
import { createEngine } from '../assets/js/gfx/engine.js';
import { WIDGETS } from '../assets/js/widgets/registry.js';
import { mergeConfig, STYLES } from '../assets/js/core/config.js';

const report = document.getElementById('report');
const errors = [];
const origError = console.error.bind(console);
console.error = (...args) => {
  errors.push(args.map((a) => (a && a.message) || String(a)).join(' '));
  origError(...args);
};
window.addEventListener('error', (e) => errors.push(`window.onerror: ${e.message}`));

const lines = [];
function log(s) {
  lines.push(s);
  report.textContent = lines.join('\n');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function runPass(enhanced) {
  const tag = enhanced ? 'ENH' : 'BAS';
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 320;
  document.body.appendChild(canvas);

  const engine = createEngine(canvas, { enhanced });
  engine.start();
  log(`${tag} pass started (${WIDGETS.length} widgets)`);

  for (const meta of WIDGETS) {
    const cfg = mergeConfig({}, meta);
    const t0 = performance.now();
    try {
      engine.mountWidget(meta, cfg);
      // Cycle every style so the post-pipeline uniforms/shader path is exercised
      for (const st of STYLES) {
        engine.applyConfig({ ...cfg, style: st.id });
      }
      engine.applyConfig(cfg);
      await sleep(220);
      const ms = Math.round(performance.now() - t0);
      log(`${tag} ${meta.id}: ok (${ms} ms)`);
    } catch (err) {
      errors.push(`${tag} ${meta.id}: ${err && err.message}`);
      log(`${tag} ${meta.id}: FAIL — ${err && err.message}`);
    }
  }

  engine.dispose();
  canvas.remove();
}

try {
  await runPass(false);
  await runPass(true);
} catch (err) {
  errors.push(`harness: ${err && err.message}`);
  log(`HARNESS CRASH: ${err && err.message}`);
}

if (errors.length) {
  log(`\nSMOKE FAIL — ${errors.length} error(s):`);
  for (const e of errors.slice(0, 20)) log(`  • ${e}`);
  document.title = 'SMOKE FAIL';
} else {
  log(`\nSMOKE OK — ${WIDGETS.length} widgets × 2 modes × 6 styles, zero errors`);
  document.title = 'SMOKE OK';
}