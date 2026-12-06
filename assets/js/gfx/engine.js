import * as THREE from '../../vendor/three/three.module.min.js';
import { QUALITIES, FPS_DEFAULT, FPS_MAX } from '../core/config.js';
import { clamp } from '../core/format.js';
import { createFramePacer } from '../core/fps.js';
import { createStudioEnvironment } from './studio.js';
import { createMaterialLibrary } from './materials.js';
import { createPostPipeline } from './post.js';
import { createCausticsPlane } from './caustics.js';
import { createRimRig } from './rim.js';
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
export function createEngine(canvas, { interactive = false, onStats = null, enhanced = false } = {}) {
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
  // Optional richer PMREM bake for quality-compare builds (free at runtime:
  // baked once at startup, swapped per material env at toggle time).
  const studioAlt = enhanced ? createStudioEnvironment(THREE, renderer, { enriched: true }) : null;
  scene.environment = studio.envMap;
  scene.add(studio.lightGroup);

  // Optional soft-shadow rig: one extra depth pass, only paid while enabled.
  // The catcher is a ShadowMaterial plane — invisible except for received
  // shadows, so it composites cleanly over any stream background.
  let enhancedOn = enhanced;
  // Manual override from a compare bench (null = follow the quality preset)
  let enhancedManual = null;
  // Fresnel rim-glow rig (enhanced pass): lazily injected into widget materials,
  // recoloured from the active palette. Base sessions never touch their shaders.
  const rims = createRimRig(THREE);
  let shadowCatcher = null;
  let caustics = null;
  if (enhanced) {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const keyLight = studio.lights.keyLight;
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.left = -3.4;
    keyLight.shadow.camera.right = 3.4;
    keyLight.shadow.camera.top = 3.4;
    keyLight.shadow.camera.bottom = -3.4;
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 26;
    keyLight.shadow.bias = -0.0004;
    keyLight.shadow.normalBias = 0.025;
    shadowCatcher = new THREE.Mesh(
      new THREE.PlaneGeometry(6, 5),
      new THREE.ShadowMaterial({ opacity: 0.4 })
    );
    shadowCatcher.rotation.x = -Math.PI / 2;
    shadowCatcher.position.y = -1.55;
    shadowCatcher.receiveShadow = true;
    scene.add(shadowCatcher);

    // Tier A: focused-light pool under the vessel (additive, alpha-clean)
    caustics = createCausticsPlane(THREE);
    scene.add(caustics.mesh);
  }

  function applyWidgetShadowFlags(on) {
    if (!activeWidget) return;
    activeWidget.object3d.traverse((o) => {
      // Raymarched volume boxes, additive glow meshes and translucent domes opt
      // out via userData.noShadow: their depth silhouette is NOT the visible
      // shape, so casting from them yields bogus shadow blobs (cube shadows for
      // the flame/cloud volumes, ring shadows for the black hole, an opaque
      // disc under the jelly bell).
      if (o.isMesh && o.userData.noShadow !== true) o.castShadow = on;
    });
  }

  const materials = createMaterialLibrary(THREE);
  const rootPivot = new THREE.Group();
  scene.add(rootPivot);

  let currentQuality = QUALITIES.high;
  let dynamicResScale = 1.0;
  let dynamicRaymarchMult = 1.0;

  const post = createPostPipeline(THREE, renderer, currentQuality);
  const shake = new physics.ShakeImpulse();

  // Frame pacing: rAF always fires at the display refresh rate (60/120/144 Hz),
  // so the FPS limit is enforced here, right before the expensive GPU work.
  const pacer = createFramePacer(FPS_DEFAULT);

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
  // Rotational liquid physics: smoothed angular velocity of the whole pivot,
  // fed to widgets as extra.spin01 (0..1) so liquid can vortex while spinning
  let prevYaw = 0;
  let spinOmega = 0;
  let donationFlash = 0;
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
    if (enhanced) applyWidgetShadowFlags(enhancedOn);
    if (enhancedOn) rims.applyTo(activeWidget.object3d);
    activeWidget.setEnhanced?.(enhancedOn);
    if (caustics && cfg.palette) caustics.setColors(cfg.palette);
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
    // Auto-gate the enhanced pass by quality preset unless a bench overrides it:
    // «Лёгкое» keeps weak stream PCs on the classic look, medium/ultra get the
    // full pass (shadows, caustics, arcane liquid, post flavor).
    if (studioAlt) {
      applyEnhanced(enhancedManual !== null ? enhancedManual : nextQuality.id !== 'low');
    }
    post.applyConfig(cfg);
    studio.setStyleTuning(cfg.style);

    const zoom = clamp(cfg.fx && cfg.fx.cameraZoom ? cfg.fx.cameraZoom : 1.0, 0.7, 1.45);
    camera.position.z = 5.85 / zoom;

    // Render frame-rate limit (30…60 FPS). Default 60 keeps the native smooth cadence.
    pacer.setFps(cfg.fx && cfg.fx.fps !== undefined ? cfg.fx.fps : FPS_DEFAULT);

    if (cfg.palette) {
      studio.setCoreLight(cfg.palette.glow || cfg.palette.liquid, 2.2);
      rims.setColor(cfg.palette.glow || cfg.palette.liquid);
      if (caustics) caustics.setColors(cfg.palette);
    }
    if (forwardToWidget && activeWidget && typeof activeWidget.applyConfig === 'function') {
      activeWidget.applyConfig(cfg);
    }
  }

  function triggerDonation(evt, power = 1.0) {
    donationFlash = 1;
    // Hit-stop: freeze the simulation for a few frames on big donations so the
    // impact has weight (classic juice trick). The camera shake keeps ringing —
    // only the widget/world time pauses. Enhanced pass only.
    if (enhancedOn && power >= 1.1) {
      hitstopT = clamp(0.035 + power * 0.03, 0, 0.09);
    }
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

  /**
   * Quality-compare toggle (enhanced builds only): swaps the scene IBL between
   * the base and enriched studio bakes and switches the shadow rig on/off.
   * Both bakes exist from startup — toggling costs one texture bind + one pass.
   */
  function applyEnhanced(on) {
    if (!studioAlt) return;
    enhancedOn = Boolean(on);
    scene.environment = enhancedOn ? studioAlt.envMap : studio.envMap;
    if (enhancedOn && activeWidget) rims.applyTo(activeWidget.object3d);
    rims.setEnabled(enhancedOn);
    activeWidget?.setEnhanced?.(enhancedOn);
    post.setFlavor(enhancedOn);
    applyLightToggles(activeConfig);
  }

  /**
   * Independent sub-toggles for the three quality effects (cfg.fx.shadows /
   * cfg.fx.caustics / cfg.fx.dof). All stay inert unless the enhanced pass
   * itself is on, so «Лёгкое» preset and base mode never pay for them.
   */
  function applyLightToggles(cfg) {
    if (!studioAlt) return;
    const fx = (cfg && cfg.fx) || {};
    const shadowsOn = enhancedOn && fx.shadows !== false;
    const causticsOn = enhancedOn && fx.caustics !== false;
    const dofOn = enhancedOn && fx.dof !== false;
    studio.lights.keyLight.castShadow = shadowsOn;
    if (shadowCatcher) shadowCatcher.visible = shadowsOn;
    applyWidgetShadowFlags(shadowsOn);
    if (caustics) caustics.mesh.visible = causticsOn;
    post.setDof(dofOn);
  }

  function setEnhanced(on) {
    enhancedManual = Boolean(on);
    applyEnhanced(enhancedManual);
  }

  // Main RAF loop + frame-rate limiter + Adaptive FPS monitor
  let rafId = 0;
  // Timestamp of the last *rendered* frame (not of the last rAF tick): the animation
  // must receive the real elapsed time even when intermediate frames are skipped,
  // otherwise a 30 FPS cap on a 120 Hz display would play 2× slower.
  let lastRenderNow = performance.now();
  let elapsed = 0;
  let fpsAccum = 0;
  let fpsFrames = 0;
  let lowFpsSeconds = 0;
  let highFpsSeconds = 0;
  let currentFps = FPS_MAX;
  let disposed = false;
  // Remaining hit-stop seconds (frozen simulation time after a heavy donation)
  let hitstopT = 0;

  function tick(now) {
    if (disposed) return;
    rafId = requestAnimationFrame(tick);

    // Frame-rate limit: skip the whole GPU pass when the next frame is not due yet.
    // Nothing is advanced here, so a capped widget keeps the exact same real-world
    // animation speed (and donation reaction timing) — it just updates less often.
    if (!pacer.shouldRender(now)) return;

    const rawDt = (now - lastRenderNow) * 0.001;
    lastRenderNow = now;

    const dt = clamp(rawDt, 0.001, 0.05);
    // Hit-stop: world/simulation time freezes for a few frames after a heavy
    // donation so the impact lands with weight. The camera shake keeps ringing
    // (it IS the impact) and UI fades/orbit smoothing run on real dt.
    let simDt = dt;
    if (hitstopT > 0) {
      hitstopT = Math.max(0, hitstopT - dt);
      simDt = 0;
    }
    elapsed += simDt;

    // Adaptive FPS monitoring every 1 second.
    // Only meaningful while the limit is off (60 FPS): a deliberate 30/45 FPS cap is
    // not "low FPS", so it must never trigger resolution/raymarch degradation.
    fpsAccum += rawDt;
    fpsFrames++;
    if (fpsAccum >= 1.0) {
      currentFps = Math.round(fpsFrames / fpsAccum);
      const limitActive = pacer.fps < FPS_MAX;
      fpsAccum = 0;
      fpsFrames = 0;

      if (limitActive) {
        lowFpsSeconds = 0;
        highFpsSeconds = 0;
      } else if (currentFps < 38) {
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
          targetFps: pacer.fps,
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
      autoYaw += (0.75 * rotateSpeed + donateBoostVel) * simDt;
    } else if (donateBoostVel > 0.001) {
      autoYaw += donateBoostVel * simDt;
    }
    if (autoYaw > Math.PI * 200) {
      autoYaw %= Math.PI * 2;
    }
    donateBoostVel *= Math.exp(-simDt * 2.15);
    if (donateBoostVel < 0.001) donateBoostVel = 0;

    const spinDiff = spinTargetYaw - spinYaw;
    if (Math.abs(spinDiff) > 0.0005 || Math.abs(spinVel) > 0.0005) {
      const omega = 2.0 + rotateSpeed * 2.6;
      const stiffness = omega * omega;
      const damping = 2 * 0.94 * omega;
      const acc = spinDiff * stiffness - spinVel * damping;
      spinVel += acc * simDt;
      spinYaw += spinVel * simDt;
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

    // Smoothed pivot angular velocity → liquid vortex / caustics spin
    const yawNow = orbitYaw + autoYaw + spinYaw;
    const omegaRaw = (yawNow - prevYaw) / Math.max(dt, 1e-4);
    prevYaw = yawNow;
    spinOmega += (clamp(omegaRaw, -8, 8) - spinOmega) * Math.min(1, dt * 6);
    // Rotational liquid physics belongs to the enhanced quality pass:
    // base mode must stay byte-identical to the previous release
    const spin01 = enhancedOn ? clamp(Math.abs(spinOmega) * 0.45, 0, 1) : 0;
    donationFlash *= Math.exp(-dt * 1.9);

    // Camera impact shake + subtle "breathing" drift (enhanced pass only):
    // a slow lissajous wander so the frame feels alive even while idle.
    shake.step(dt);
    const brX = enhancedOn ? Math.sin(elapsed * 0.21) * 0.03 + Math.sin(elapsed * 0.077 + 2.1) * 0.018 : 0;
    const brY = enhancedOn ? Math.sin(elapsed * 0.17 + 1.3) * 0.022 : 0;
    camera.position.x = shake.offsetX + brX;
    camera.position.y = 0.12 + shake.offsetY + brY;
    camera.lookAt(0, 0, 0);
    camera.rotation.z += shake.roll;

    if (activeWidget && typeof activeWidget.update === 'function') {
      activeWidget.update(simDt, elapsed, { spinVel: spinOmega, spin01 });
    }

    // FSR-style sharpen scales with how far resolution is currently scaled down
    const resNow = currentQuality.resScale * dynamicResScale;
    post.setSharpen(enhancedOn ? clamp((1 - resNow) * 1.6 + 0.1, 0, 0.45) : 0);
    if (caustics && caustics.mesh.visible) {
      caustics.update(elapsed, donationFlash, spin01);
    }

    post.render(scene, camera, elapsed);
  }

  function start() {
    if (rafId) return;
    lastRenderNow = performance.now();
    pacer.reset(lastRenderNow);
    fpsAccum = 0;
    fpsFrames = 0;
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
    if (shadowCatcher) {
      shadowCatcher.geometry.dispose();
      shadowCatcher.material.dispose();
    }
    if (caustics) caustics.dispose();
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
    /** Current render frame-rate limit in FPS (30…60). */
    getTargetFps: () => pacer.fps,
    /** Applies a new frame-rate limit immediately without remounting the widget. */
    setTargetFps: (fps) => pacer.setFps(fps),
    /** Quality-compare toggle (enhanced builds): base ↔ enriched studio + shadows. */
    setEnhanced,
    isEnhanced: () => enhancedOn,
  };
}
