import { clamp } from '../core/format.js';
import { GLTFLoader } from '../../vendor/three/GLTFLoader.js';
import { DRACOLoader } from '../../vendor/three/DRACOLoader.js';

/**
 * LITTLEST TOKYO (`tokyo`)
 *
 * The three.js webgl_animation_keyframes scene as a stream widget: the
 * "Littlest Tokyo" diorama (Glen Fox, CC Attribution — credited in the README
 * and the widget hint) with its street, buildings and the little tram looping
 * through it on baked keyframe tracks.
 *
 * Pipeline notes:
 *  • the GLB is Draco-compressed (KHR_draco_mesh_compression), so the widget
 *    vendors GLTFLoader + DRACOLoader (r170, matching the vendored three build)
 *    plus the Draco decoder under assets/vendor/three/draco/;
 *  • the model is ~4 MB and loads ASYNC: the widget mounts an empty group and
 *    the diorama pops in when ready (headless smoke tests treat a failed load
 *    as a warning, never a crash);
 *  • the diorama is auto-fitted: bounding box scaled to ~2.4 units wide and
 *    centred on the origin, so it sits in the engine frame regardless of the
 *    source model's native scale;
 *  • gltf.animations[0] (the tram loop) plays through an AnimationMixer whose
 *    time scale follows the «Скорость трамвая» slider and a donation boost.
 */
export function createTokyoWidget(ctx, initialCfg) {
  const { THREE, physics, studio } = ctx;
  let cfg = initialCfg;

  const root = new THREE.Group();
  root.position.y = -0.12;

  let mixer = null;
  let disposed = false;
  let flashEnergy = 0;
  let speedParam = 1.0;
  let glowParam = 0.8;
  const boostSpring = new physics.Spring1D(0, { stiffness: 46, damping: 5.2, min: 0, max: 1.6 });

  const draco = new DRACOLoader();
  draco.setDecoderPath('assets/vendor/three/draco/');
  const loader = new GLTFLoader();
  loader.setDRACOLoader(draco);

  const glbUrl = new URL('../../models/LittlestTokyo.glb', import.meta.url).href;
  loader.load(
    glbUrl,
    (gltf) => {
      if (disposed) return;
      const model = gltf.scene;
      // Auto-fit: scale by the wider horizontal axis, then centre on origin.
      const box = new THREE.Box3().setFromObject(model);
      const size = box.getSize(new THREE.Vector3());
      const s = 2.4 / Math.max(size.x, size.z, 1e-4);
      model.scale.setScalar(s);
      const fitted = new THREE.Box3().setFromObject(model);
      const center = fitted.getCenter(new THREE.Vector3());
      model.position.set(-center.x, -center.y - 0.05, -center.z);
      root.add(model);

      mixer = new THREE.AnimationMixer(model);
      const clip = gltf.animations && gltf.animations[0];
      if (clip) mixer.clipAction(clip).play();
    },
    undefined,
    (err) => {
      // Headless tests and offline first paint hit this; the widget keeps an
      // empty group instead of crashing the engine.
      console.warn('[tokyo] LittlestTokyo.glb load failed:', err);
    }
  );

  function applyConfig(nextCfg) {
    cfg = nextCfg;
    speedParam = clamp(cfg.params.speed ?? 1.0, 0.25, 2.5);
    glowParam = clamp(cfg.params.glow ?? 0.8, 0.2, 1.5);
  }
  applyConfig(cfg);

  function setLevel(v) {
    glowParam = clamp(0.35 + v * 1.0, 0.2, 1.5);
  }

  function donate(_evt, power = 1.0) {
    boostSpring.impulse(0.9 + power * 0.7);
    flashEnergy = clamp(flashEnergy + 0.8 + power * 0.5, 0, 2.0);
  }

  function update(dt, t) {
    const boost = boostSpring.step(dt);
    flashEnergy *= Math.exp(-dt * 1.8);
    if (mixer) mixer.update(dt * speedParam * (1 + boost * 1.2));
    // Evening-city glow: a warm core light that pulses with donations.
    studio.setCoreLight(cfg.palette.glow, 0.35 + glowParam * 0.4 + flashEnergy * 0.9);
  }

  function dispose() {
    disposed = true;
    if (mixer) mixer.stopAllAction();
    root.traverse((o) => {
      if (!o.isMesh) return;
      o.geometry?.dispose?.();
      const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const m of mats) {
        for (const key of Object.keys(m)) {
          const v = m[key];
          if (v && v.isTexture) v.dispose();
        }
        m.dispose();
      }
    });
    draco.dispose();
  }

  return { object3d: root, update, donate, setLevel, applyConfig, dispose };
}