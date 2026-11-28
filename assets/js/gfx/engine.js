import * as THREE from '../../vendor/three/three.module.min.js';
import { QUALITIES } from '../core/config.js';
import { clamp } from '../core/format.js';
import { createStudioEnvironment } from './studio.js';
import { createMaterialLibrary } from './materials.js';
import { createPostPipeline } from './post.js';
import * as physics from './physics.js';
import * as profiles from './profiles.js';
import * as liquid from './liquid.js';
import * as volume from './volume.js';
import * as particles from './particles.js';

export function checkWebGL2Support() {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2', { alpha: true, premultipliedAlpha: true });
    return Boolean(gl);
  } catch {
    return false;
  }
}

/**
 * Core 3D Engine shared identically by the Configurator (`index.html`)
 * and the OBS Browser Source Overlay (`widget.html`).
 */
export function createEngine(canvas, { interactive = false, onStats = null } = {}) {
  if (!checkWebGL2Support()) {
    throw new Error(
      'WebGL2 недоступен в этом браузере/OBS. Включите аппаратное ускорение браузера в настройках OBS Studio.'
    );
  }

  const renderer = new THREE.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: false, // Handled by HDR MSAA render target inside post.js
    premultipliedAlpha: true,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: false,
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping; // ACES Filmic runs in alpha-preserving post.js
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 40);
  camera.position.set(0, 0.12, 5.85);
  camera.lookAt(0, 0, 0);

  const studio = createStudioEnvironment(THREE, renderer);
  scene.environment = studio.envMap;
  scene.add(studio.lightGroup);

  const materials = createMaterialLibrary(THREE);
  const rootPivot = new THREE.Group();
  scene.add(rootPivot);

  let currentQuality = QUALITIES.high;
  let dynamicResScale = 1.0;
  let dynamicRaymarchMult = 1.0;

  const post = createPostPipeline(THREE, renderer, currentQuality);
  const shake = new physics.ShakeImpulse();

  // Interactive preview orbit + Auto-rotation + Short donation burst spin
  let orbitYaw = 0;
  let orbitPitch = 0;
  let targetYaw = 0;
  let targetPitch = 0;
  let autoYaw = 0;
  let spinYaw = 0;
  let spinTargetYaw = 0;
  let spinVel = 0;
  let donateBoostVel = 0;
  let dragging = false;
  let lastPtrX = 0;
  let lastPtrY = 0;

  function onPointerDown(e) {
    if (!interactive) return;
    dragging = true;
    lastPtrX = e.clientX;
    lastPtrY = e.clientY;
    canvas.setPointerCapture?.(e.pointerId);
  }
  function onPointerMove(e) {
    if (!dragging) return;
    const dx = e.clientX - lastPtrX;
    const dy = e.clientY - lastPtrY;
    lastPtrX = e.clientX;
    lastPtrY = e.clientY;
    targetYaw += dx * 0.011;
    targetPitch = clamp(targetPitch + dy * 0.008, -0.65, 0.65);
  }
  function onPointerUp(e) {
    if (!dragging) return;
    dragging = false;
    canvas.releasePointerCapture?.(e.pointerId);
  }

  if (interactive) {
    canvas.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
  }

  function resetOrbit() {
    targetYaw = 0;
    targetPitch = 0;
    autoYaw = 0;
    spinYaw = 0;
    spinTargetYaw = 0;
    spinVel = 0;
    donateBoostVel = 0;
  }

  // Sizing & ResizeObserver
  let cssWidth = Math.max(100, canvas.clientWidth || 600);
  let cssHeight = Math.max(100, canvas.clientHeight || 600);

  function updateSize() {
    const rect = canvas.getBoundingClientRect();
    cssWidth = Math.max(64, Math.floor(rect.width || canvas.clientWidth || 600));
    cssHeight = Math.max(64, Math.floor(rect.height || canvas.clientHeight || 600));

    const dpr = Math.min(window.devicePixelRatio || 1, currentQuality.maxDpr) * currentQuality.resScale * dynamicResScale;
    const renderW = Math.max(64, Math.floor(cssWidth * dpr));
    const renderH = Math.max(64, Math.floor(cssHeight * dpr));

    renderer.setPixelRatio(1);
    renderer.setSize(renderW, renderH, false);
    renderer.transmissionResolutionScale = currentQuality.transmissionScale;
    post.setSize(renderW, renderH);

    camera.aspect = cssWidth / cssHeight;
    camera.updateProjectionMatrix();
  }

  const resizeObserver = new ResizeObserver(() => updateSize());
  resizeObserver.observe(canvas);
  updateSize();

  // Active widget state
  let activeWidget = null;
  let activeWidgetId = '';
  let activeConfig = null;
  let visibilityOpacity = 1.0;
  let targetVisibilityOpacity = 1.0;

  function buildWidgetContext() {
    return {
      THREE,
      materials,
      liquid,
      particles,
      volume,
      physics,
      profiles,
      studio,
      camera,
      getRaymarchSteps: () => Math.max(14, Math.round(currentQuality.raymarchSteps * dynamicRaymarchMult)),
      getPixelRatio: () => Math.min(window.devicePixelRatio || 1, currentQuality.maxDpr),
    };
  }

  function mountWidget(widgetDef, cfg) {
    if (activeWidget) {
      rootPivot.remove(activeWidget.object3d);
      try {
        activeWidget.dispose?.();
      } catch (err) {
        console.warn('[engine] dispose error:', err);
      }
      activeWidget = null;
    }

    activeWidgetId = widgetDef.id;
    activeConfig = cfg;
    applyConfig(cfg, false);

    const ctx = buildWidgetContext();
    activeWidget = widgetDef.create(ctx, cfg);
    rootPivot.add(activeWidget.object3d);
    if (cfg.palette) {
      studio.setCoreLight(cfg.palette.glow || cfg.palette.liquid, 2.2);
    }
  }

  function applyConfig(cfg, forwardToWidget = true) {
    activeConfig = cfg;
    const nextQuality = QUALITIES[cfg.quality] || QUALITIES.high;
    if (nextQuality.id !== currentQuality.id) {
      currentQuality = nextQuality;
      dynamicResScale = 1.0;
      dynamicRaymarchMult = 1.0;
      post.applyQuality(currentQuality);
      updateSize();
    }
    post.applyConfig(cfg);
    studio.setStyleTuning(cfg.style);

    const zoom = clamp(cfg.fx && cfg.fx.cameraZoom ? cfg.fx.cameraZoom : 1.0, 0.7, 1.45);
    camera.position.z = 5.85 / zoom;

    if (cfg.palette) {
      studio.setCoreLight(cfg.palette.glow || cfg.palette.liquid, 2.2);
    }
    if (forwardToWidget && activeWidget && typeof activeWidget.applyConfig === 'function') {
      activeWidget.applyConfig(cfg);
    }
  }

  function triggerDonation(evt, power = 1.0) {
    if (activeWidget && typeof activeWidget.donate === 'function') {
      activeWidget.donate(evt, power);
    }
    const shakeStrength = (activeConfig && activeConfig.fx ? activeConfig.fx.shake : 0.55) * power * 0.75;
    if (shakeStrength > 0.01) {
      shake.trigger(shakeStrength);
    }

    // Short celebratory rotation burst on donation
    const beh = (activeConfig && activeConfig.behavior) || {};
    if (beh.donateSpin !== false) {
      const speed = clamp(beh.rotateSpeed ?? 1.0, 0.1, 3.0);
      if (beh.autoRotate) {
        donateBoostVel = clamp(
          donateBoostVel + (3.6 + power * 4.2) * (0.45 + speed * 0.75),
          0,
          22
        );
      } else {
        const turns = power >= 1.35 ? 2 : 1;
        spinTargetYaw += turns * Math.PI * 2;
        spinVel += turns * (2.0 + speed * 2.6);
      }
    }
  }

  function setLevel(level01) {
    if (activeWidget && typeof activeWidget.setLevel === 'function') {
      activeWidget.setLevel(clamp(level01, 0, 1));
    }
  }

  function setVisible(isVisible) {
    targetVisibilityOpacity = isVisible ? 1.0 : 0.0;
  }

  // Main RAF loop + Adaptive FPS monitor
  let rafId = 0;
  let lastNow = performance.now();
  let elapsed = 0;
  let fpsAccum = 0;
  let fpsFrames = 0;
  let lowFpsSeconds = 0;
  let highFpsSeconds = 0;
  let currentFps = 60;
  let disposed = false;

  function tick(now) {
    if (disposed) return;
    rafId = requestAnimationFrame(tick);

    const rawDt = (now - lastNow) * 0.001;
    lastNow = now;
    const dt = clamp(rawDt, 0.001, 0.05);
    elapsed += dt;

    // Adaptive FPS monitoring every 1 second
    fpsAccum += rawDt;
    fpsFrames++;
    if (fpsAccum >= 1.0) {
      currentFps = Math.round(fpsFrames / fpsAccum);
      fpsAccum = 0;
      fpsFrames = 0;

      if (currentFps < 38) {
        lowFpsSeconds++;
        highFpsSeconds = 0;
        if (lowFpsSeconds >= 3 && dynamicResScale > 0.72) {
          dynamicResScale = Math.max(0.7, dynamicResScale - 0.15);
          dynamicRaymarchMult = Math.max(0.65, dynamicRaymarchMult - 0.15);
          updateSize();
          lowFpsSeconds = 0;
        }
      } else if (currentFps >= 56) {
        highFpsSeconds++;
        lowFpsSeconds = 0;
        if (highFpsSeconds >= 4 && dynamicResScale < 1.0) {
          dynamicResScale = Math.min(1.0, dynamicResScale + 0.1);
          dynamicRaymarchMult = Math.min(1.0, dynamicRaymarchMult + 0.1);
          updateSize();
          highFpsSeconds = 0;
        }
      } else {
        lowFpsSeconds = 0;
        highFpsSeconds = 0;
      }

      if (typeof onStats === 'function') {
        onStats({
          fps: currentFps,
          quality: currentQuality.id,
          resScale: Number((currentQuality.resScale * dynamicResScale).toFixed(2)),
          widget: activeWidgetId,
        });
      }
    }

    // Smooth hideWhenIdle fade
    visibilityOpacity += (targetVisibilityOpacity - visibilityOpacity) * Math.min(1, dt * 6.5);
    post.setOpacity(visibilityOpacity);

    // Skip expensive GPU passes if completely hidden
    if (visibilityOpacity < 0.005) {
      renderer.setRenderTarget(null);
      renderer.setClearColor(0x000000, 0);
      renderer.clear(true, false, false);
      return;
    }

    // Continuous auto-rotation + short celebratory donation burst spin
    const beh = (activeConfig && activeConfig.behavior) || {};
    const rotateSpeed = clamp(beh.rotateSpeed ?? 1.0, 0.1, 3.0);

    if (beh.autoRotate && !dragging) {
      autoYaw += (0.75 * rotateSpeed + donateBoostVel) * dt;
    } else if (donateBoostVel > 0.001) {
      autoYaw += donateBoostVel * dt;
    }
    if (autoYaw > Math.PI * 200) {
      autoYaw %= Math.PI * 2;
    }
    donateBoostVel *= Math.exp(-dt * 2.15);
    if (donateBoostVel < 0.001) donateBoostVel = 0;

    const spinDiff = spinTargetYaw - spinYaw;
    if (Math.abs(spinDiff) > 0.0005 || Math.abs(spinVel) > 0.0005) {
      const omega = 2.0 + rotateSpeed * 2.6;
      const stiffness = omega * omega;
      const damping = 2 * 0.94 * omega;
      const acc = spinDiff * stiffness - spinVel * damping;
      spinVel += acc * dt;
      spinYaw += spinVel * dt;
    } else if (spinTargetYaw !== 0 || spinYaw !== 0) {
      // Exact full 2π turn settled — wrap cleanly back to 0 to keep float precision crisp
      spinYaw = 0;
      spinTargetYaw = 0;
      spinVel = 0;
    }

    // Update interactive orbit smoothing + combined Y rotation
    orbitYaw += (targetYaw - orbitYaw) * Math.min(1, dt * 10);
    orbitPitch += (targetPitch - orbitPitch) * Math.min(1, dt * 10);
    rootPivot.rotation.y = orbitYaw + autoYaw + spinYaw;
    rootPivot.rotation.x = orbitPitch;
    rootPivot.updateMatrixWorld(true);

    // Camera impact shake
    shake.step(dt);
    camera.position.x = shake.offsetX;
    camera.position.y = 0.12 + shake.offsetY;
    camera.lookAt(0, 0, 0);
    camera.rotation.z += shake.roll;

    if (activeWidget && typeof activeWidget.update === 'function') {
      activeWidget.update(dt, elapsed);
    }

    post.render(scene, camera, elapsed);
  }

  function start() {
    if (rafId) return;
    lastNow = performance.now();
    rafId = requestAnimationFrame(tick);
  }

  function stop() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  function dispose() {
    disposed = true;
    stop();
    resizeObserver.disconnect();
    if (interactive) {
      canvas.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    }
    if (activeWidget) {
      activeWidget.dispose?.();
      activeWidget = null;
    }
    post.dispose();
    studio.dispose();
    materials.dispose();
    renderer.dispose();
  }

  return {
    mountWidget,
    applyConfig,
    triggerDonation,
    setLevel,
    setVisible,
    resetOrbit,
    start,
    stop,
    dispose,
    getActiveWidgetId: () => activeWidgetId,
  };
}
