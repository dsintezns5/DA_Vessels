import { VESSEL_PROFILES, buildLathePoints, sampleInnerRadius } from '../gfx/profiles.js';
import { bakeVertexAO } from '../gfx/geometry.js';
import { clamp, lerp } from '../core/format.js';

function hexToRgbArray(THREE, hex) {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
}

function disposeObjectTree(root) {
  root.traverse((obj) => {
    if (obj.geometry) obj.geometry.dispose();
    if (obj.material) {
      if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
      else obj.material.dispose();
    }
  });
}

function buildGlassVesselMesh(THREE, materials, profile, cfg, opts = {}) {
  const pts = buildLathePoints(THREE, profile, {
    yMin: profile.yMin,
    yMax: profile.yMax,
    wallOffset: 0,
    segments: opts.segments || 80,
    closeBottom: opts.closeBottom ?? true,
    closeTop: opts.closeTop ?? false,
    // `rim` rolls the mouth over into a real inner wall. Without it the vessel is a
    // zero-thickness lathe with an OPEN hole at the top: from the default slightly
    // top-down camera the far half of the lip is back-facing and vanishes, and the
    // transmission ray leaves the bottle instead of entering it — that is the
    // torn/crinkled glass seen around the cork and around the honey dipper.
    rim: opts.rim ?? null,
  });
  const geo = new THREE.LatheGeometry(pts, opts.radialSegs || 64);
  const mat = materials.createOpticalGlassMaterial({
    color: cfg.palette.glass,
    attenuationColor: cfg.palette.glass,
    ior: opts.ior ?? 1.52,
    thickness: opts.thickness ?? 0.45,
    roughness: opts.roughness ?? 0.04,
    iridescence: opts.iridescence ?? 0.25,
    dispersion: opts.dispersion ?? 0.22,
    transmission: opts.transmission ?? 0.94,
    fresnelAlpha: opts.fresnelAlpha ?? 0.65,
    baseAlpha: opts.baseAlpha ?? 0.14,
  });
  // A rimmed vessel is a closed solid (outer skin + lip + inner skin), so plain
  // FrontSide is correct — and it is what we want: DoubleSide would make the whole
  // outer glass render its inside too, doubling the transmission lookups.
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 3;
  return { mesh, material: mat, geometry: geo };
}

/**
 * Opaque 3D InstancedMesh bubbles clinging & rising inside the optical gap
 * between the liquid body and the outer glass wall (`transparent: false` so Three.js
 * includes them in `transmissionRenderTarget` and never depth-culls them behind glass!).
 */
function createInstancedGlassBubbles(THREE, profile, {
  count = 64,
  baseRadius = 0.024,
  speedMin = 0.25,
  speedMax = 0.65,
} = {}) {
  const geo = new THREE.SphereGeometry(baseRadius, 8, 8);
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xffffff,
    emissiveIntensity: 1.35,
    roughness: 0.12,
    metalness: 0.05,
    transparent: false,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;

  const dummy = new THREE.Object3D();
  const tmpColor = new THREE.Color(0xffffff);
  const state = [];
  for (let i = 0; i < count; i++) {
    state.push({
      active: false,
      angle: Math.random() * Math.PI * 2,
      y: profile.liquidYMin + 0.08,
      vy: lerp(speedMin, speedMax, Math.random()),
      angVel: (Math.random() - 0.5) * 0.5,
      scale: 0.55 + Math.random() * 0.85,
      age: 0,
      ttl: 1.5,
      phase: Math.random() * Math.PI * 2,
    });
    dummy.position.set(0, -99, 0);
    dummy.scale.setScalar(0);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    mesh.setColorAt(i, tmpColor);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

  let cursor = 0;

  function spawn(levelY, colorHex, burstBoost = 1.0) {
    if (levelY <= profile.liquidYMin + 0.1) return;
    let idx = -1;
    for (let k = 0; k < count; k++) {
      const i = (cursor + k) % count;
      if (!state[i].active) {
        idx = i;
        break;
      }
    }
    if (idx === -1) idx = cursor;
    cursor = (idx + 1) % count;

    const b = state[idx];
    b.active = true;
    b.angle = Math.random() * Math.PI * 2;
    b.y = lerp(profile.liquidYMin + 0.06, Math.max(profile.liquidYMin + 0.12, levelY - 0.09), Math.random());
    b.vy = lerp(speedMin, speedMax, Math.random()) * (0.85 + burstBoost * 0.45);
    b.angVel = (Math.random() - 0.5) * 0.65;
    b.scale = (0.5 + Math.random() * 0.85) * (0.85 + burstBoost * 0.25);
    b.age = 0;
    b.ttl = 1.1 + Math.random() * 1.6;
    b.phase = Math.random() * Math.PI * 2;

    tmpColor.set(colorHex);
    mesh.setColorAt(idx, tmpColor);
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  function step(dt, t, levelY, glowHex) {
    mat.emissive.set(glowHex);
    const h = Math.min(dt, 0.05);
    for (let i = 0; i < count; i++) {
      const b = state[i];
      if (!b.active) {
        dummy.position.set(0, -99, 0);
        dummy.scale.setScalar(0);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        continue;
      }
      b.age += h;
      b.y += b.vy * h;
      b.angle += (b.angVel + Math.sin(t * 3.0 + b.phase) * 0.3) * h;

      if (b.age >= b.ttl || b.y >= levelY - 0.03) {
        b.active = false;
        dummy.position.set(0, -99, 0);
        dummy.scale.setScalar(0);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        continue;
      }

      const lifeT = b.age / b.ttl;
      const env = Math.sin(clamp(lifeT, 0, 1) * Math.PI);
      const r = sampleInnerRadius(profile, b.y) + 0.022;
      dummy.position.set(Math.cos(b.angle) * r, b.y, Math.sin(b.angle) * r);
      const s = b.scale * (0.35 + 0.65 * env);
      dummy.scale.set(s, s * 1.12, s);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  function dispose() {
    geo.dispose();
    mat.dispose();
  }

  return { mesh, spawn, step, dispose };
}

/**
 * 1. MAGIC POTION FLASK (`potion`)
 * Tall alchemical glass flask with brass collar, porous cork stopper, wax seal,
 * swirling luminescent liquid with dynamic meniscus, rising bubbles, and magic motes.
 */
export function createPotionWidget(ctx, initialCfg) {
  const { THREE, materials, liquid, particles, physics, studio } = ctx;
  const profile = VESSEL_PROFILES.potion;
  let cfg = initialCfg;

  const root = new THREE.Group();
  root.position.y = -0.10;
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const glass = buildGlassVesselMesh(THREE, materials, profile, cfg, {
    ior: 1.52,
    thickness: 0.42,
    iridescence: 0.32,
    dispersion: 0.28,
    // Real glass mouth: outer skin → rounded lip → inner skin, so the cork sits in
    // a visible walled neck instead of standing in a culled hole. `inset` is the
    // wall thickness: 3.2 mm, matching VESSEL_PROFILES.potion.wall.
    rim: { inset: 0.032 },
  });
  bodyPivot.add(glass.mesh);

  // Brass neck collar + filigree ring + wax medallion
  const collarMat = materials.createBrassMaterial(cfg.palette.accent, 0.22);
  const collarRing = new THREE.Mesh(new THREE.TorusGeometry(0.245, 0.032, 16, 48), collarMat);
  collarRing.rotation.x = Math.PI / 2;
  collarRing.position.y = 0.72;
  bodyPivot.add(collarRing);

  const collarRing2 = new THREE.Mesh(new THREE.TorusGeometry(0.225, 0.018, 12, 48), collarMat);
  collarRing2.rotation.x = Math.PI / 2;
  collarRing2.position.y = 0.64;
  bodyPivot.add(collarRing2);

  // Glowing wax seal gem on the collar front
  const sealMat = materials.createWaxMaterial(cfg.palette.liquid);
  const sealDisk = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.095, 0.035, 20), sealMat);
  sealDisk.rotation.x = Math.PI / 2;
  sealDisk.position.set(0, 0.67, 0.245);
  bodyPivot.add(sealDisk);

  // Tapered porous cork stopper (pops up joyfully on big donations!)
  const corkPivot = new THREE.Group();
  corkPivot.position.y = 1.24;
  const corkMat = materials.createCorkMaterial();
  const corkMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.205, 0.145, 0.34, 28), corkMat);
  corkMesh.position.y = 0.06;
  corkPivot.add(corkMesh);
  bodyPivot.add(corkPivot);

  // Tier A: bake contact-shadow AO + worn-edge highlights into vertex colors.
  // Toggled through material.vertexColors in setEnhanced(), so the base look
  // stays pixel-identical and the bake itself costs nothing at runtime.
  bakeVertexAO(THREE, corkMesh.geometry, { aoStrength: 0.7, wearStrength: 0.5 });
  bakeVertexAO(THREE, collarRing.geometry, { aoStrength: 0.5, wearStrength: 0.8 });
  bakeVertexAO(THREE, collarRing2.geometry, { aoStrength: 0.5, wearStrength: 0.8 });
  bakeVertexAO(THREE, sealDisk.geometry, { aoStrength: 0.6, wearStrength: 0.6 });

  // Inner sloshing arcane liquid
  const liq = liquid.createLiquidVolume(THREE, profile, {
    liquidColor: cfg.palette.liquid,
    glowColor: cfg.palette.glow,
    accentColor: cfg.palette.accent,
    viscosity: 0.18,
    swirlAmount: 0.95,
    absorption: 1.55,
    glowIntensity: 1.05,
    fill: cfg.params.fill ?? 0.48,
  });
  bodyPivot.add(liq.group);

  // Rising luminous 3D bubbles inside the potion (opaque so optically refracted through glass!)
  const bubbles = createInstancedGlassBubbles(THREE, profile, {
    count: 72,
    baseRadius: 0.025,
    speedMin: 0.38,
    speedMax: 0.85,
  });
  bodyPivot.add(bubbles.mesh);

  // Ambient orbiting magical stardust & donation burst sparkles
  const motes = particles.createParticleField(THREE, {
    maxCount: 80,
    texture: materials.getStarTexture(),
    baseSize: 20,
    additive: true,
    renderOrder: 9,
  });
  root.add(motes.points);

  // Physics controllers
  const slosh = new physics.SloshPendulum2D();
  const levelSpring = new physics.Spring1D(cfg.params.fill ?? 0.48, { stiffness: 32, damping: 6.5, min: 0.06, max: 0.96 });
  const corkSpring = new physics.Spring1D(0, { stiffness: 140, damping: 9, min: 0, max: 0.65 });
  const scaleSpring = new physics.Spring1D(1, { stiffness: 140, damping: 9, min: 0.85, max: 1.25 });
  let flashEnergy = 0;
  let surgeOffset = 0;
  let goalLevel = null;
  let bubbleAccum = 0;
  let moteAccum = 0;
  let prevSpin01 = 0;

  function applyConfig(nextCfg) {
    cfg = nextCfg;
    glass.material.color.set(cfg.palette.glass);
    glass.material.attenuationColor.set(cfg.palette.glass);
    collarMat.color.set(cfg.palette.accent);
    sealMat.color.set(cfg.palette.liquid);
    liq.setColors(cfg.palette);
    liq.uniforms.uSwirlAmount.value = cfg.params.magic ?? 0.9;
    slosh.setViscosity(clamp(1.0 - (cfg.params.wobble ?? 0.72), 0.05, 0.9));
    if (goalLevel === null) {
      levelSpring.setTarget(cfg.params.fill ?? 0.48);
    }
    corkPivot.visible = cfg.params.cork !== false;
  }
  applyConfig(cfg);

  function setLevel(v) {
    goalLevel = clamp(v, 0.06, 0.95);
    levelSpring.setTarget(goalLevel);
  }

  function spawnBubbleBurst(count, levelY, burstBoost = 1.0) {
    for (let i = 0; i < count; i++) {
      const col = Math.random() > 0.35 ? cfg.palette.glow : cfg.palette.accent;
      bubbles.spawn(levelY, col, burstBoost);
    }
  }

  function spawnSparkleBurst(count, power) {
    const accRgb = hexToRgbArray(THREE, cfg.palette.accent);
    const glowRgb = hexToRgbArray(THREE, cfg.palette.glow);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = (0.45 + Math.random() * 1.1) * (0.7 + power * 0.5);
      motes.spawn({
        x: Math.cos(a) * 0.22,
        y: 0.25 + (Math.random() - 0.5) * 0.8,
        z: Math.sin(a) * 0.22,
        vx: Math.cos(a) * spd,
        vy: 0.55 + Math.random() * 1.35 * power,
        vz: Math.sin(a) * spd,
        size: 0.7 + Math.random() * 1.15,
        ttl: 1.0 + Math.random() * 1.1,
        color: Math.random() > 0.4 ? accRgb : glowRgb,
        alpha: 1.0,
      });
    }
  }

  function donate(_evt, power = 1.0) {
    const wobbleMult = 0.45 + (cfg.params.wobble ?? 0.72) * 0.9;
    slosh.impulse(power * wobbleMult);
    flashEnergy = clamp(flashEnergy + 0.75 + power * 0.55, 0, 1.8);
    scaleSpring.impulse(1.6 * power);
    if (cfg.mode === 'alert') {
      surgeOffset = clamp(surgeOffset + 0.14 + power * 0.16, 0, 0.42);
    } else {
      levelSpring.impulse(0.65 * power);
    }
    if (power > 0.65 && cfg.params.cork !== false) {
      corkSpring.impulse(2.2 * power);
    }
    const curY = liq.uniforms.uLevelY.value;
    spawnBubbleBurst(Math.round(14 + power * 22), curY);
    spawnSparkleBurst(Math.round(16 + power * 24), power);
  }

  function update(dt, t, extra = {}) {
    const idle = cfg.behavior.idle !== false;
    surgeOffset *= Math.exp(-dt * 0.65);
    flashEnergy *= Math.exp(-dt * 1.9);

    // Rotational liquid physics: the surface vortex follows the pivot's spin,
    // and a sharp orbit flick kicks the slosh pendulum like a real jolt
    const spin01 = extra.spin01 ?? 0;
    const spinJump = Math.abs(spin01 - prevSpin01);
    if (spinJump > 0.22) slosh.impulse(spinJump * 0.9);
    prevSpin01 = spin01;
    const spinU = liq.uniforms.uSpin;
    spinU.value += (spin01 - spinU.value) * Math.min(1, dt * 4);

    const baseFill = goalLevel !== null ? goalLevel : (cfg.params.fill ?? 0.48);
    levelSpring.setTarget(clamp(baseFill + surgeOffset, 0.06, 0.95));
    const curFill = levelSpring.step(dt);
    const levelY = liq.setFill(curFill);

    slosh.step(dt, idle, t);
    corkSpring.step(dt);
    const sc = scaleSpring.step(dt);

    // Subtle floating alchemical levitation & gentle tilt reactive to slosh
    bodyPivot.position.y = idle ? Math.sin(t * 1.6) * 0.065 : 0;
    bodyPivot.rotation.z = -slosh.x * 0.22 + (idle ? Math.sin(t * 0.9) * 0.03 : 0);
    bodyPivot.rotation.x = slosh.z * 0.18;
    bodyPivot.scale.set(sc, sc, sc);

    corkPivot.position.y = 1.24 + corkSpring.value;
    corkPivot.rotation.z = corkSpring.value * 0.65;

    liq.update({
      time: t,
      tiltX: slosh.x,
      tiltZ: slosh.z,
      rippleAmp: slosh.rippleAmp,
      ripplePhase: slosh.ripplePhase,
      swirlBoost: slosh.swirlSpeed,
      flash: clamp(flashEnergy, 0, 1.5),
    });

    studio.setCoreLight(cfg.palette.glow, 2.0 + flashEnergy * 2.8);

    // Ambient bubbles inside liquid
    const bubbleRate = (cfg.params.bubbles ?? 0.72) * 18;
    bubbleAccum += dt * bubbleRate;
    while (bubbleAccum >= 1) {
      bubbleAccum -= 1;
      spawnBubbleBurst(1, levelY, 0.8);
    }

    bubbles.step(dt, t, levelY, cfg.palette.glow);

    // Ambient floating magic motes outside flask
    if (idle) {
      moteAccum += dt * 4.5;
      if (moteAccum >= 1) {
        moteAccum -= 1;
        const a = Math.random() * Math.PI * 2;
        const rad = 0.82 + Math.random() * 0.48;
        motes.spawn({
          x: Math.cos(a) * rad,
          y: -0.9 + Math.random() * 1.8,
          z: Math.sin(a) * rad,
          vx: -Math.sin(a) * 0.2,
          vy: 0.22 + Math.random() * 0.2,
          vz: Math.cos(a) * 0.2,
          size: 0.45 + Math.random() * 0.55,
          ttl: 2.0 + Math.random() * 1.5,
          color: hexToRgbArray(THREE, Math.random() > 0.5 ? cfg.palette.glow : cfg.palette.accent),
          alpha: 0.75,
        });
      }
    }

    motes.step(dt, (i, i3, h, age01, pos, vel, sizes, alphas, seed) => {
      pos[i3] += vel[i3] * h;
      pos[i3 + 1] += vel[i3 + 1] * h;
      pos[i3 + 2] += vel[i3 + 2] * h;
      vel[i3] *= Math.exp(-h * 0.8);
      vel[i3 + 2] *= Math.exp(-h * 0.8);
      alphas[i] = Math.sin(age01 * Math.PI) * (0.65 + 0.35 * Math.sin(t * 7 + seed[i]));
    });
  }

  function dispose() {
    liq.dispose();
    bubbles.dispose();
    motes.dispose();
    disposeObjectTree(root);
  }

  /** Quality-compare gate: arcane liquid upgrade (filaments, sparks, runes, film). */
  let magicOn = null;
  function setEnhanced(on) {
    on = Boolean(on);
    if (magicOn === on) return; // avoid shader recompiles on redundant applyConfig calls
    magicOn = on;
    liq.setMagic(on);
    for (const m of [corkMat, collarMat, sealMat]) {
      m.vertexColors = on;
      m.needsUpdate = true;
    }
  }

  return { object3d: root, update, donate, setLevel, applyConfig, setEnhanced, dispose };
}

/**
 * 2. GLASS APPLE WITH RICH SYRUP (`apple`)
 * Sculpted blown-glass apple vessel with wooden stem, translucent glass leaf,
 * thick glossy ruby/amber syrup with Beer-Lambert depth absorption & rolling inner drips!
 */
export function createAppleWidget(ctx, initialCfg) {
  const { THREE, materials, liquid, particles, physics, studio } = ctx;
  const profile = VESSEL_PROFILES.apple;
  let cfg = initialCfg;

  const root = new THREE.Group();
  root.position.y = -0.30;
  const applePivot = new THREE.Group();
  root.add(applePivot);

  const glass = buildGlassVesselMesh(THREE, materials, profile, cfg, {
    ior: 1.53,
    thickness: 0.55,
    roughness: 0.035,
    iridescence: 0.26,
    dispersion: 0.24,
    closeTop: true,
  });
  applePivot.add(glass.mesh);

  // Curved organic wooden apple stem emerging from crown dimple
  const stemCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.82, 0),
    new THREE.Vector3(0.03, 1.08, 0.02),
    new THREE.Vector3(0.14, 1.32, 0.05),
    new THREE.Vector3(0.24, 1.42, 0.04),
  ]);
  const stemGeo = new THREE.TubeGeometry(stemCurve, 20, 0.048, 12, false);
  const stemMat = materials.createWoodMaterial('#7a4e2b', 0.58);
  const stemMesh = new THREE.Mesh(stemGeo, stemMat);
  applePivot.add(stemMesh);

  // Sculpted translucent crystal leaf attached to stem
  const leafShape = new THREE.Shape();
  leafShape.moveTo(0, 0);
  leafShape.bezierCurveTo(0.16, 0.14, 0.44, 0.18, 0.62, 0.02);
  leafShape.bezierCurveTo(0.42, -0.18, 0.16, -0.14, 0, 0);
  const leafGeo = new THREE.ExtrudeGeometry(leafShape, {
    depth: 0.028,
    bevelEnabled: true,
    bevelThickness: 0.014,
    bevelSize: 0.014,
    bevelSegments: 4,
    curveSegments: 20,
  });
  // Curve leaf gently downward like a real botanical leaf
  const lPos = leafGeo.attributes.position;
  for (let i = 0; i < lPos.count; i++) {
    const x = lPos.getX(i);
    lPos.setZ(i, lPos.getZ(i) - x * x * 0.26);
    lPos.setY(i, lPos.getY(i) + Math.sin(x * 3.0) * 0.05);
  }
  leafGeo.computeVertexNormals();

  const leafMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(cfg.palette.accent),
    roughness: 0.12,
    metalness: 0.0,
    transmission: 0.58,
    thickness: 0.2,
    ior: 1.45,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    emissive: new THREE.Color(cfg.palette.accent),
    emissiveIntensity: 0.18,
  });
  const leafMesh = new THREE.Mesh(leafGeo, leafMat);
  leafMesh.position.set(0.08, 1.15, 0.03);
  leafMesh.rotation.set(0.32, 0.35, 0.36);
  applePivot.add(leafMesh);

  // Rich viscous syrup inside the glass apple
  const liq = liquid.createLiquidVolume(THREE, profile, {
    liquidColor: cfg.palette.liquid,
    glowColor: cfg.palette.glow,
    accentColor: cfg.palette.accent,
    viscosity: 0.65,
    swirlAmount: 0.35,
    absorption: 2.35, // Deep rich syrup Beer-Lambert thickness
    glowIntensity: 0.72,
    fill: cfg.params.fill ?? 0.52,
  });
  applePivot.add(liq.group);

  // Slow suspended 3D air bubbles trapped in viscous syrup (opaque so visible through optical glass!)
  const syrupBubbles = createInstancedGlassBubbles(THREE, profile, {
    count: 48,
    baseRadius: 0.022,
    speedMin: 0.11,
    speedMax: 0.24,
  });
  applePivot.add(syrupBubbles.mesh);

  // Glossy rolling syrup droplets clinging to inside upper glass wall after donations
  const dripMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(cfg.palette.liquid),
    emissive: new THREE.Color(cfg.palette.glow),
    emissiveIntensity: 0.32,
    roughness: 0.08,
    clearcoat: 1.0,
  });
  const dripGeo = new THREE.SphereGeometry(0.042, 14, 14);
  const drips = [];
  for (let i = 0; i < 6; i++) {
    const m = new THREE.Mesh(dripGeo, dripMat);
    m.visible = false;
    applePivot.add(m);
    drips.push({ mesh: m, active: false, y: 0.6, vy: 0, angle: i * 1.1 });
  }

  const slosh = new physics.SloshPendulum2D();
  const levelSpring = new physics.Spring1D(cfg.params.fill ?? 0.52, { stiffness: 26, damping: 7.5, min: 0.06, max: 0.94 });
  const wobbleSpring = new physics.Spring1D(0, { stiffness: 95, damping: 6.0, min: -0.45, max: 0.45 });
  let flashEnergy = 0;
  let surgeOffset = 0;
  let goalLevel = null;
  let bubbleAccum = 0;

  function applyConfig(nextCfg) {
    cfg = nextCfg;
    glass.material.color.set(cfg.palette.glass);
    glass.material.attenuationColor.set(cfg.palette.glass);
    leafMat.color.set(cfg.palette.accent);
    leafMat.emissive.set(cfg.palette.accent);
    dripMat.color.set(cfg.palette.liquid);
    dripMat.emissive.set(cfg.palette.glow);
    liq.setColors(cfg.palette);
    const visc = cfg.params.viscosity ?? 0.65;
    liq.uniforms.uViscosity.value = visc;
    slosh.setViscosity(visc);
    if (goalLevel === null) {
      levelSpring.setTarget(cfg.params.fill ?? 0.52);
    }
  }
  applyConfig(cfg);

  function setLevel(v) {
    goalLevel = clamp(v, 0.06, 0.94);
    levelSpring.setTarget(goalLevel);
  }

  function triggerDrips(count, levelY) {
    let triggered = 0;
    for (const d of drips) {
      if (triggered >= count) break;
      d.active = true;
      d.angle = Math.random() * Math.PI * 2;
      d.y = Math.min(0.68, Math.max(levelY + 0.16, 0.35 + Math.random() * 0.3));
      d.vy = -0.05 - Math.random() * 0.09;
      d.mesh.visible = true;
      triggered++;
    }
  }

  function donate(_evt, power = 1.0) {
    slosh.impulse(power * 0.95);
    wobbleSpring.impulse((Math.random() > 0.5 ? 1 : -1) * 2.2 * power);
    flashEnergy = clamp(flashEnergy + 0.7 + power * 0.45, 0, 1.6);
    if (cfg.mode === 'alert') {
      surgeOffset = clamp(surgeOffset + 0.12 + power * 0.15, 0, 0.38);
    }
    const levelY = liq.uniforms.uLevelY.value;
    triggerDrips(Math.min(6, Math.round(2 + power * 3)), levelY);

    for (let i = 0; i < Math.round(10 + power * 14); i++) {
      syrupBubbles.spawn(levelY, Math.random() > 0.3 ? cfg.palette.glow : cfg.palette.accent, 1.0 + power * 0.4);
    }
  }

  function update(dt, t) {
    const idle = cfg.behavior.idle !== false;
    surgeOffset *= Math.exp(-dt * 0.48);
    flashEnergy *= Math.exp(-dt * 1.7);

    const baseFill = goalLevel !== null ? goalLevel : (cfg.params.fill ?? 0.52);
    levelSpring.setTarget(clamp(baseFill + surgeOffset, 0.06, 0.94));
    const curFill = levelSpring.step(dt);
    const levelY = liq.setFill(curFill);

    slosh.step(dt, idle, t);
    wobbleSpring.step(dt);

    applePivot.position.y = idle ? Math.sin(t * 1.35) * 0.05 : 0;
    applePivot.rotation.z = wobbleSpring.value * 0.55 - slosh.x * 0.18;
    applePivot.rotation.y = idle ? Math.sin(t * 0.55) * 0.14 : 0;
    leafMesh.rotation.z = 0.36 + Math.sin(t * 2.2) * 0.05 + wobbleSpring.value * 0.35;

    liq.update({
      time: t,
      tiltX: slosh.x,
      tiltZ: slosh.z,
      rippleAmp: slosh.rippleAmp,
      ripplePhase: slosh.ripplePhase,
      swirlBoost: slosh.swirlSpeed * 0.4,
      flash: clamp(flashEnergy, 0, 1.4),
    });

    studio.setCoreLight(cfg.palette.glow, 1.8 + flashEnergy * 2.4);

    // Update viscous syrup drips gliding down inside wall
    for (const d of drips) {
      if (!d.active) continue;
      d.y += d.vy * dt;
      if (d.y <= levelY) {
        d.active = false;
        d.mesh.visible = false;
        continue;
      }
      const r = sampleInnerRadius(profile, d.y) - 0.01;
      d.mesh.position.set(Math.cos(d.angle) * r, d.y, Math.sin(d.angle) * r);
      d.mesh.scale.set(0.85, 1.45, 0.85);
    }

    // Slow trapped syrup bubbles
    bubbleAccum += dt * (cfg.params.bubbles ?? 0.55) * 8.5;
    while (bubbleAccum >= 1) {
      bubbleAccum -= 1;
      syrupBubbles.spawn(levelY, cfg.palette.glow, 0.7);
    }

    syrupBubbles.step(dt, t, levelY, cfg.palette.glow);
  }

  function dispose() {
    liq.dispose();
    syrupBubbles.dispose();
    disposeObjectTree(root);
  }

  return { object3d: root, update, donate, setLevel, applyConfig, dispose };
}

/**
 * 3. HONEY JAR WITH WOODEN DIPPER (`honey`)
 * Thick ribbed apothecary glass jar, handcrafted grooved wooden honey dipper,
 * ultra-viscous glowing golden honey & dripping honey ribbon on every donation!
 */
export function createHoneyWidget(ctx, initialCfg) {
  const { THREE, materials, liquid, particles, physics, studio } = ctx;
  const profile = VESSEL_PROFILES.honey;
  let cfg = initialCfg;

  const root = new THREE.Group();
  root.position.y = -0.40;
  const jarPivot = new THREE.Group();
  root.add(jarPivot);

  const glass = buildGlassVesselMesh(THREE, materials, profile, cfg, {
    ior: 1.54,
    thickness: 0.62,
    roughness: 0.045,
    iridescence: 0.16,
    dispersion: 0.15,
    // Wide jam-jar mouth: rolled lip + inner wall so the dipper passes BEHIND glass.
    rim: { inset: 0.038 },
  });
  jarPivot.add(glass.mesh);

  // Decorative twine / brass neck tie
  const bandMat = materials.createBrassMaterial('#d99b38', 0.35);
  const bandMesh = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.028, 14, 48), bandMat);
  bandMesh.rotation.x = Math.PI / 2;
  bandMesh.position.y = 0.65;
  jarPivot.add(bandMesh);

  // Handcrafted wooden honey dipper resting diagonally in the mouth
  const dipperGroup = new THREE.Group();
  // The handle used to be tilted -0.44 rad from a pivot inside the mouth, so it sliced
  // through the glass wall on its way out (two coincident transparent surfaces that
  // fight and read as broken glass from above). It now stands much more upright and
  // starts closer to the axis, so it leaves the jar through the open mouth.
  dipperGroup.position.set(0.10, 0.92, 0.02);
  dipperGroup.rotation.z = -0.30;
  dipperGroup.rotation.x = 0.10;

  const woodMat = materials.createWoodMaterial('#c68a4c', 0.46);
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.046, 1.30, 18), woodMat);
  handle.position.y = 0.30;
  dipperGroup.add(handle);

  // Classic grooved wooden dipper barrel head
  for (let i = 0; i < 5; i++) {
    const r = 0.115 + Math.sin((i / 4) * Math.PI) * 0.045;
    const disc = new THREE.Mesh(new THREE.TorusGeometry(r, 0.025, 14, 28), woodMat);
    disc.rotation.x = Math.PI / 2;
    disc.position.y = -0.26 - i * 0.056;
    dipperGroup.add(disc);
  }
  const headCore = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.3, 18), woodMat);
  headCore.position.y = -0.37;
  dipperGroup.add(headCore);
  jarPivot.add(dipperGroup);

  // Animated dripping honey ribbon + suspended golden drop below dipper!
  const honeyDropMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(cfg.palette.liquid),
    emissive: new THREE.Color(cfg.palette.glow),
    emissiveIntensity: 0.38,
    roughness: 0.06,
    metalness: 0.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
  });
  const streamMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.032, 0.65, 14), honeyDropMat);
  streamMesh.position.set(0.06, 0.28, 0.06);
  jarPivot.add(streamMesh);

  const dropSphere = new THREE.Mesh(new THREE.SphereGeometry(0.062, 18, 18), honeyDropMat);
  dropSphere.scale.set(0.85, 1.35, 0.85);
  jarPivot.add(dropSphere);

  // Ultra-viscous golden honey volume
  const liq = liquid.createLiquidVolume(THREE, profile, {
    liquidColor: cfg.palette.liquid,
    glowColor: cfg.palette.glow,
    accentColor: cfg.palette.accent,
    viscosity: 0.86,
    swirlAmount: 0.28,
    absorption: 2.55,
    glowIntensity: 0.82,
    fill: cfg.params.fill ?? 0.58,
  });
  jarPivot.add(liq.group);

  const sparkles = particles.createParticleField(THREE, {
    maxCount: 55,
    texture: materials.getStarTexture(),
    baseSize: 16,
    additive: true,
    renderOrder: 8,
  });
  jarPivot.add(sparkles.points);

  const slosh = new physics.SloshPendulum2D();
  const levelSpring = new physics.Spring1D(cfg.params.fill ?? 0.58, { stiffness: 20, damping: 8.2, min: 0.08, max: 0.94 });
  const dipperSpring = new physics.Spring1D(0, { stiffness: 75, damping: 7, min: -0.15, max: 0.38 });
  let dripPhase = 0;
  let dripBoost = 0;
  let flashEnergy = 0;
  let surgeOffset = 0;
  let goalLevel = null;

  function applyConfig(nextCfg) {
    cfg = nextCfg;
    glass.material.color.set(cfg.palette.glass);
    glass.material.attenuationColor.set(cfg.palette.glass);
    honeyDropMat.color.set(cfg.palette.liquid);
    honeyDropMat.emissive.set(cfg.palette.glow);
    liq.setColors(cfg.palette);
    const visc = cfg.params.viscosity ?? 0.86;
    liq.uniforms.uViscosity.value = visc;
    slosh.setViscosity(visc);
    dipperGroup.visible = cfg.params.dipper !== false;
    streamMesh.visible = dipperGroup.visible;
    dropSphere.visible = dipperGroup.visible;
    if (goalLevel === null) {
      levelSpring.setTarget(cfg.params.fill ?? 0.58);
    }
  }
  applyConfig(cfg);

  function setLevel(v) {
    goalLevel = clamp(v, 0.08, 0.94);
    levelSpring.setTarget(goalLevel);
  }

  function donate(_evt, power = 1.0) {
    slosh.impulse(power * 0.78);
    dipperSpring.impulse(1.6 * power);
    dripBoost = clamp(dripBoost + 1.0 + power * 0.8, 0, 2.5);
    flashEnergy = clamp(flashEnergy + 0.65 + power * 0.45, 0, 1.5);
    if (cfg.mode === 'alert') {
      surgeOffset = clamp(surgeOffset + 0.1 + power * 0.14, 0, 0.34);
    }
    const accRgb = hexToRgbArray(THREE, cfg.palette.accent);
    const glowRgb = hexToRgbArray(THREE, cfg.palette.glow);
    for (let i = 0; i < Math.round(10 + power * 14); i++) {
      const a = Math.random() * Math.PI * 2;
      sparkles.spawn({
        x: Math.cos(a) * 0.35,
        y: 0.45 + Math.random() * 0.4,
        z: Math.sin(a) * 0.35,
        vx: Math.cos(a) * (0.3 + Math.random() * 0.5),
        vy: 0.35 + Math.random() * 0.7,
        vz: Math.sin(a) * (0.3 + Math.random() * 0.5),
        size: 0.55 + Math.random() * 0.75,
        ttl: 1.1 + Math.random() * 0.9,
        color: Math.random() > 0.5 ? accRgb : glowRgb,
        alpha: 0.95,
      });
    }
  }

  function update(dt, t) {
    const idle = cfg.behavior.idle !== false;
    surgeOffset *= Math.exp(-dt * 0.42);
    flashEnergy *= Math.exp(-dt * 1.6);
    dripBoost *= Math.exp(-dt * 0.75);

    const baseFill = goalLevel !== null ? goalLevel : (cfg.params.fill ?? 0.58);
    levelSpring.setTarget(clamp(baseFill + surgeOffset, 0.08, 0.94));
    const curFill = levelSpring.step(dt);
    const levelY = liq.setFill(curFill);

    slosh.step(dt, idle, t);
    const lift = dipperSpring.step(dt);

    jarPivot.position.y = idle ? Math.sin(t * 1.15) * 0.04 : 0;
    jarPivot.rotation.z = -slosh.x * 0.14;

    // Honey dipper gently lifts & drips thick amber stream into the jar
    const dipperY = 0.92 + lift + (idle ? Math.sin(t * 1.4) * 0.03 : 0);
    dipperGroup.position.y = dipperY;

    if (dipperGroup.visible) {
      dripPhase = (dripPhase + dt * (0.38 + dripBoost * 0.65)) % 1.0;
      const tipY = dipperY - 0.52;
      const span = Math.max(0.08, tipY - levelY);
      streamMesh.position.set(0.06, levelY + span * 0.5, 0.06);
      const thick = 0.55 + dripBoost * 0.55;
      streamMesh.scale.set(thick, span / 0.65, thick);

      const dropY = lerp(tipY - 0.04, levelY, dripPhase * dripPhase);
      dropSphere.position.set(0.06, dropY, 0.06);
      const dropScale = (0.7 + dripBoost * 0.35) * (1.0 - Math.max(0, dripPhase - 0.85) * 3.0);
      dropSphere.scale.set(dropScale * 0.82, dropScale * 1.38, dropScale * 0.82);
    }

    liq.update({
      time: t,
      tiltX: slosh.x,
      tiltZ: slosh.z,
      rippleAmp: slosh.rippleAmp,
      ripplePhase: slosh.ripplePhase,
      swirlBoost: slosh.swirlSpeed * 0.25,
      flash: clamp(flashEnergy, 0, 1.4),
    });

    studio.setCoreLight(cfg.palette.glow, 1.9 + flashEnergy * 2.2);

    sparkles.step(dt, (i, i3, h, age01, pos, vel, sizes, alphas) => {
      pos[i3] += vel[i3] * h;
      pos[i3 + 1] += vel[i3 + 1] * h;
      pos[i3 + 2] += vel[i3 + 2] * h;
      alphas[i] = Math.sin(age01 * Math.PI);
    });
  }

  function dispose() {
    liq.dispose();
    sparkles.dispose();
    disposeObjectTree(root);
  }

  return { object3d: root, update, donate, setLevel, applyConfig, dispose };
}

/**
 * 4. ORNATE HOURGLASS (`hourglass`)
 * Twin-bulb blown optical glass, brass/gold sculpted caps & 3 pillars,
 * upper & lower shimmering sand cones, falling golden sand stream — flips 180° on donation!
 */
export function createHourglassWidget(ctx, initialCfg) {
  const { THREE, materials, particles, physics, studio } = ctx;
  const profile = VESSEL_PROFILES.hourglass;
  let cfg = initialCfg;

  const root = new THREE.Group();
  const flipPivot = new THREE.Group();
  root.add(flipPivot);

  const glass = buildGlassVesselMesh(THREE, materials, profile, cfg, {
    ior: 1.51,
    thickness: 0.34,
    roughness: 0.035,
    iridescence: 0.24,
    dispersion: 0.22,
    closeBottom: false,
    closeTop: false,
  });
  flipPivot.add(glass.mesh);

  // Ornate brass top/bottom endcaps & 3 turned pillars
  const brassMat = materials.createBrassMaterial(cfg.palette.accent, 0.22);
  for (const sign of [-1, 1]) {
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.80, 0.14, 48), brassMat);
    cap.position.y = sign * 1.22;
    flipPivot.add(cap);

    const trim = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.038, 14, 48), brassMat);
    trim.rotation.x = Math.PI / 2;
    trim.position.y = sign * 1.15;
    flipPivot.add(trim);
  }
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + Math.PI / 6;
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 2.34, 16), brassMat);
    pillar.position.set(Math.cos(a) * 0.69, 0, Math.sin(a) * 0.69);
    flipPivot.add(pillar);

    // Center decorative ring on each pillar
    const knot = new THREE.Mesh(new THREE.SphereGeometry(0.058, 14, 14), brassMat);
    knot.position.set(Math.cos(a) * 0.69, 0, Math.sin(a) * 0.69);
    flipPivot.add(knot);
  }

  // Sparkling sand shader (reused for upper & lower inner sand chambers)
  // Always aligns gravity to physical DOWN using uFlipSign (+1 upright, -1 flipped 180°),
  // AND includes a solid conical/funnel surface cap so the sand looks full & dense from any angle.
  function createSandChamber(isChamberA) {
    const y0 = isChamberA ? 0.04 : -1.11;
    const y1 = isChamberA ? 1.11 : -0.04;
    const pts = buildLathePoints(THREE, profile, {
      yMin: y0,
      yMax: y1,
      wallOffset: profile.wall + 0.015,
      segments: 36,
      closeBottom: !isChamberA,
      closeTop: isChamberA,
    });
    const geo = new THREE.LatheGeometry(pts, 48);
    const mat = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      transparent: false,
      uniforms: {
        uTime: { value: 0 },
        uFill: { value: isChamberA ? 0.45 : 0.55 },
        uIsChamberA: { value: isChamberA ? 1.0 : 0.0 },
        uFlipSign: { value: 1.0 },
        uFlash: { value: 0 },
        uColorSand: { value: new THREE.Color(cfg.palette.liquid) },
        uColorGlow: { value: new THREE.Color(cfg.palette.glow) },
        uColorAccent: { value: new THREE.Color(cfg.palette.accent) },
      },
      vertexShader: /* glsl */ `
        varying vec3 vLocal;
        varying vec3 vWorldN;
        varying vec3 vViewDir;
        void main() {
          vLocal = position;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldN = normalize(mat3(modelMatrix) * normal);
          vViewDir = normalize(cameraPosition - wp.xyz);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uFill;
        uniform float uIsChamberA;
        uniform float uFlipSign;
        uniform float uFlash;
        uniform vec3 uColorSand;
        uniform vec3 uColorGlow;
        uniform vec3 uColorAccent;
        varying vec3 vLocal;
        varying vec3 vWorldN;
        varying vec3 vViewDir;

        float hash3(vec3 p) {
          p = fract(p * 0.1031);
          p += dot(p, p.yzx + 33.33);
          return fract((p.x + p.y) * p.z);
        }

        void main() {
          if (uFill < 0.015) discard;
          // Gravity-aligned height: wy > 0 is physically ABOVE waist, wy < 0 is physically BELOW waist
          float wy = vLocal.y * uFlipSign;
          float r = length(vLocal.xz);
          bool physicallyUpper = (uIsChamberA > 0.5) ? (uFlipSign > 0.0) : (uFlipSign < 0.0);

          if (physicallyUpper) {
            // Upper bulb drains downward through waist (wy = 0.04) with a subtle central dimple
            float surfaceY = 0.05 + uFill * 0.96 + r * 0.16;
            if (wy > surfaceY) discard;
          } else {
            // Lower bulb piles up from the floor (wy = -1.11) into a central sand cone
            float coneTop = -1.11 + uFill * 1.02 - r * 0.28;
            if (wy > coneTop) discard;
          }

          vec3 N = normalize(vWorldN);
          if (!gl_FrontFacing) N = -N;
          vec3 L = normalize(vec3(0.55, 0.85, 0.55));
          float diff = clamp(dot(N, L) * 0.55 + 0.45, 0.0, 1.0);

          // Fine glittering golden sand grains
          float grain = hash3(floor(vLocal * 44.0));
          float glint = pow(max(grain, 0.0001), 9.0) * (0.85 + 0.5 * sin(uTime * 6.0 + grain * 40.0));
          vec3 base = mix(uColorSand * 0.62, uColorSand * 1.24, diff);
          base += mix(uColorGlow, uColorAccent, 0.5) * (glint * 1.35 + uFlash * 0.65);
          gl_FragColor = vec4(base, 1.0);
        }
      `,
    });
    const mesh = new THREE.Mesh(geo, mat);

    // Solid opaque top surface cap (cone when filling at bottom, subtle funnel when draining at top)
    const capGeo = new THREE.ConeGeometry(1.0, 0.26, 36, 1, false);
    const capMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(cfg.palette.liquid),
      emissive: new THREE.Color(cfg.palette.glow),
      emissiveIntensity: 0.28,
      roughness: 0.52,
      metalness: 0.18,
      transparent: false,
    });
    const capMesh = new THREE.Mesh(capGeo, capMat);
    // Hidden until update() places it: an un-positioned cap sits at the origin, which
    // would put both cones inside each other for the first rendered frame (Z-fighting
    // on the very first frame, visible as a flash when the widget mounts).
    capMesh.visible = false;
    return { mesh, material: mat, capMesh, capMat };
  }

  const upperSand = createSandChamber(true);
  const lowerSand = createSandChamber(false);
  flipPivot.add(upperSand.mesh, upperSand.capMesh);
  flipPivot.add(lowerSand.mesh, lowerSand.capMesh);

  // Shimmering falling sand thread (transparent: false so it renders clearly inside optical glass!)
  const streamMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(cfg.palette.glow),
    emissive: new THREE.Color(cfg.palette.glow),
    emissiveIntensity: 0.9,
    roughness: 0.3,
    metalness: 0.1,
    transparent: false,
  });
  const streamMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.022, 1.02, 10), streamMat);
  streamMesh.position.y = -0.52;
  flipPivot.add(streamMesh);

  const sandSparks = particles.createParticleField(THREE, {
    maxCount: 75,
    texture: materials.getStarTexture(),
    baseSize: 13,
    additive: true,
    renderOrder: 7,
  });
  flipPivot.add(sandSparks.points);

  const flipSpring = new physics.Spring1D(0, { stiffness: 65, damping: 9.2 });
  let flipTargetAngle = 0;
  let progress = cfg.params.fill ?? 0.5;
  let goalLevel = null;
  let flashEnergy = 0;
  let sparkAccum = 0;

  function applyConfig(nextCfg) {
    cfg = nextCfg;
    glass.material.color.set(cfg.palette.glass);
    glass.material.attenuationColor.set(cfg.palette.glass);
    brassMat.color.set(cfg.palette.accent);
    streamMat.color.set(cfg.palette.glow);
    streamMat.emissive.set(cfg.palette.glow);
    for (const s of [upperSand, lowerSand]) {
      s.material.uniforms.uColorSand.value.set(cfg.palette.liquid);
      s.material.uniforms.uColorGlow.value.set(cfg.palette.glow);
      s.material.uniforms.uColorAccent.value.set(cfg.palette.accent);
      s.capMat.color.set(cfg.palette.liquid);
      s.capMat.emissive.set(cfg.palette.glow);
    }
    if (goalLevel === null) {
      progress = cfg.params.fill ?? 0.5;
    }
  }
  applyConfig(cfg);

  function setLevel(v) {
    goalLevel = clamp(v, 0.02, 0.98);
    progress = goalLevel;
  }

  function donate(_evt, power = 1.0) {
    flashEnergy = clamp(flashEnergy + 0.85 + power * 0.5, 0, 1.7);
    if (cfg.params.flipOnDonate !== false && cfg.mode === 'alert') {
      flipTargetAngle += Math.PI;
      flipSpring.setTarget(flipTargetAngle);
      progress = 0.08;
    }
    const accRgb = hexToRgbArray(THREE, cfg.palette.accent);
    const glowRgb = hexToRgbArray(THREE, cfg.palette.glow);
    for (let i = 0; i < Math.round(14 + power * 18); i++) {
      const a = Math.random() * Math.PI * 2;
      sandSparks.spawn({
        x: Math.cos(a) * 0.08,
        y: (Math.random() - 0.5) * 0.4,
        z: Math.sin(a) * 0.08,
        vx: Math.cos(a) * (0.35 + Math.random() * 0.65),
        vy: (Math.random() - 0.3) * 0.9,
        vz: Math.sin(a) * (0.35 + Math.random() * 0.65),
        size: 0.55 + Math.random() * 0.85,
        ttl: 0.9 + Math.random() * 0.9,
        color: Math.random() > 0.5 ? accRgb : glowRgb,
        alpha: 1.0,
      });
    }
  }

  function update(dt, t) {
    const idle = cfg.behavior.idle !== false;
    flashEnergy *= Math.exp(-dt * 1.8);

    const rotZ = flipSpring.step(dt);
    flipPivot.rotation.z = rotZ;
    flipPivot.rotation.y = idle ? Math.sin(t * 0.65) * 0.22 : 0;
    flipPivot.position.y = idle ? Math.sin(t * 1.4) * 0.05 : 0;

    // Gentle continuous sand trickle in alert mode
    if (goalLevel === null && idle) {
      const flowSpeed = 0.035 + (cfg.params.flowSpeed ?? 0.5) * 0.06;
      progress = (progress + dt * flowSpeed) % 0.98;
    }

    const flippedParity = Math.round(rotZ / Math.PI) % 2 !== 0;
    const flipSign = flippedParity ? -1.0 : 1.0;
    const drainAmt = clamp(1.0 - progress, 0.02, 0.96);
    const fillAmt = clamp(progress, 0.02, 0.96);

    const upperAmt = flippedParity ? fillAmt : drainAmt;
    const lowerAmt = flippedParity ? drainAmt : fillAmt;

    upperSand.material.uniforms.uTime.value = t;
    upperSand.material.uniforms.uFill.value = upperAmt;
    upperSand.material.uniforms.uFlipSign.value = flipSign;
    upperSand.material.uniforms.uFlash.value = flashEnergy;

    lowerSand.material.uniforms.uTime.value = t;
    lowerSand.material.uniforms.uFill.value = lowerAmt;
    lowerSand.material.uniforms.uFlipSign.value = flipSign;
    lowerSand.material.uniforms.uFlash.value = flashEnergy;

    // Position solid sand caps (gentle funnel on draining bulb, peaked pile on filling bulb)
    const updateCap = (chamber, amt, isPhysUpper) => {
      chamber.capMesh.visible = amt > 0.04;
      if (!chamber.capMesh.visible) return;
      if (isPhysUpper) {
        const wy = 0.05 + amt * 0.96;
        const r = Math.max(0.06, sampleInnerRadius(profile, wy) - 0.015);
        // Z-FIGHTING FIX: both sand caps are centred on the hourglass axis, so when the
        // funnel and the mound get the same radius their cone surfaces are nested and
        // fight. The funnel is nudged radially out of the axis and vertically clear of
        // the pile so the two cones can never be coincident.
        chamber.capMesh.position.set(0.004, (wy + 0.06) * flipSign, 0.004);
        // Funnel points toward waist (down in world space => flip when flipSign > 0, upright when flipSign < 0)
        chamber.capMesh.rotation.x = flipSign > 0 ? Math.PI : 0;
        chamber.capMesh.scale.set(r, 0.32, r);
      } else {
        const wyBase = -1.11 + amt * 0.88;
        const r = Math.max(0.08, sampleInnerRadius(profile, Math.abs(wyBase)) - 0.015);
        chamber.capMesh.position.set(-0.004, (wyBase + 0.07) * flipSign, -0.004);
        // Mound peak points upward in world space (upright when flipSign > 0, flipped when flipSign < 0)
        chamber.capMesh.rotation.x = flipSign > 0 ? 0 : Math.PI;
        chamber.capMesh.scale.set(r, 0.45 + amt * 0.55, r);
      }
      chamber.capMat.emissiveIntensity = 0.28 + flashEnergy * 0.45;
    };
    updateCap(upperSand, upperAmt, !flippedParity);
    updateCap(lowerSand, lowerAmt, flippedParity);

    const flowing = drainAmt > 0.04;
    streamMesh.visible = flowing;
    streamMesh.position.y = flippedParity ? 0.52 : -0.52;
    streamMesh.scale.set(1 + flashEnergy * 0.5, 1, 1 + flashEnergy * 0.5);
    streamMat.emissiveIntensity = 0.9 + flashEnergy * 1.2;

    studio.setCoreLight(cfg.palette.glow, 1.8 + flashEnergy * 2.5);

    if (flowing) {
      sparkAccum += dt * 16;
      while (sparkAccum >= 1) {
        sparkAccum -= 1;
        sandSparks.spawn({
          x: (Math.random() - 0.5) * 0.04,
          y: 0,
          z: (Math.random() - 0.5) * 0.04,
          vx: (Math.random() - 0.5) * 0.06,
          vy: (flippedParity ? 1 : -1) * (1.1 + Math.random() * 0.6),
          vz: (Math.random() - 0.5) * 0.06,
          size: 0.35 + Math.random() * 0.45,
          ttl: 0.65 + Math.random() * 0.35,
          color: hexToRgbArray(THREE, cfg.palette.glow),
          alpha: 0.9,
        });
      }
    }

    sandSparks.step(dt, (i, i3, h, age01, pos, vel, sizes, alphas) => {
      pos[i3] += vel[i3] * h;
      pos[i3 + 1] += vel[i3 + 1] * h;
      pos[i3 + 2] += vel[i3 + 2] * h;
      alphas[i] = Math.sin(age01 * Math.PI);
    });
  }

  function dispose() {
    sandSparks.dispose();
    disposeObjectTree(root);
  }

  return { object3d: root, update, donate, setLevel, applyConfig, dispose };
}

/**
 * 5. ENCHANTED SNOWGLOBE (`snowglobe`)
 * Crystal-clear optical dome on a carved walnut & brass pedestal,
 * glowing miniature winter pine & star diorama inside, 180 swirling 3D snowflakes!
 */
export function createSnowglobeWidget(ctx, initialCfg) {
  const { THREE, materials, particles, physics, studio } = ctx;
  const profile = VESSEL_PROFILES.snowglobe;
  let cfg = initialCfg;

  const root = new THREE.Group();
  const globePivot = new THREE.Group();
  root.add(globePivot);

  const glass = buildGlassVesselMesh(THREE, materials, profile, cfg, {
    ior: 1.49,
    thickness: 0.38,
    roughness: 0.025,
    iridescence: 0.28,
    dispersion: 0.3,
    closeBottom: false,
    closeTop: true,
    fresnelAlpha: 0.72,
    baseAlpha: 0.12,
  });
  globePivot.add(glass.mesh);

  // Carved walnut wood & hammered brass pedestal
  const woodMat = materials.createWoodMaterial('#5c3822', 0.44);
  const brassMat = materials.createBrassMaterial(cfg.palette.accent, 0.24);

  // Closed cross-section: the old list stopped at r = 0.62 instead of returning to
  // the axis, so the pedestal was an open cup whose surviving normals all pointed
  // outward-down. The snow globe sphere (r = 0.52) left a visible hole where the
  // camera looked down into the pedestal, and the top collar was culled entirely.
  // The section now walks the bottom in, up the waist, and back across the top of
  // the plinth to the axis, so the upper face is front-facing from above.
  const basePts = [
    new THREE.Vector2(0.001, -1.16),
    new THREE.Vector2(0.84, -1.16),
    new THREE.Vector2(0.86, -1.04),
    new THREE.Vector2(0.75, -0.88),
    new THREE.Vector2(0.68, -0.68),
    new THREE.Vector2(0.72, -0.54),
    new THREE.Vector2(0.62, -0.46),
    // Top: a dished SOCKET that follows the underside of the glass dome instead of a
    // flat plateau. The dome (cy = 0.26, R = 0.86) opens at y = -0.52 with r = 0.362,
    // so a flat top at -0.435 would have been pierced by the sphere from r = 0.30
    // outward. This profile stays BELOW the sphere at every radius (max gap 0.02) and
    // its floor at -0.530 sits under the dome's open bottom, so the hole at the base
    // of the globe is covered by the plinth rather than showing background through it.
    new THREE.Vector2(0.47, -0.475),
    new THREE.Vector2(0.44, -0.500),
    new THREE.Vector2(0.40, -0.517),
    new THREE.Vector2(0.34, -0.530),
    new THREE.Vector2(0.0, -0.530),
  ];
  const pedestal = new THREE.Mesh(new THREE.LatheGeometry(basePts, 48), woodMat);
  globePivot.add(pedestal);

  const brassRimTop = new THREE.Mesh(new THREE.TorusGeometry(0.69, 0.032, 14, 48), brassMat);
  brassRimTop.rotation.x = Math.PI / 2;
  brassRimTop.position.y = -0.52;
  globePivot.add(brassRimTop);

  const brassRimBot = new THREE.Mesh(new THREE.TorusGeometry(0.84, 0.026, 14, 48), brassMat);
  brassRimBot.rotation.x = Math.PI / 2;
  brassRimBot.position.y = -1.10;
  globePivot.add(brassRimBot);

  // Inner snowy diorama mound (opaque so refracted crisply through the optical dome!)
  const snowMat = new THREE.MeshStandardMaterial({
    color: 0xeef6ff,
    roughness: 0.65,
    metalness: 0.05,
    emissive: new THREE.Color(cfg.palette.glass),
    emissiveIntensity: 0.12,
  });
  const mound = new THREE.Mesh(new THREE.SphereGeometry(0.64, 32, 18, 0, Math.PI * 2, 0, Math.PI * 0.42), snowMat);
  mound.scale.set(1.0, 0.5, 1.0);
  mound.position.y = -0.54;
  globePivot.add(mound);

  // Stylized miniature evergreen pine tree + glowing crystal star topper + side sapling
  const pineMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(cfg.palette.liquid),
    roughness: 0.45,
    metalness: 0.15,
    emissive: new THREE.Color(cfg.palette.liquid),
    emissiveIntensity: 0.25,
  });

  function makeMiniPine(x, z, scale) {
    const g = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.22, 10), woodMat);
    trunk.position.y = 0.08;
    g.add(trunk);
    for (let t = 0; t < 3; t++) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.24 - t * 0.055, 0.28, 12), pineMat);
      cone.position.y = 0.24 + t * 0.17;
      g.add(cone);
    }
    g.position.set(x, -0.34, z);
    g.scale.setScalar(scale);
    return g;
  }

  globePivot.add(makeMiniPine(-0.04, -0.02, 1.05));
  globePivot.add(makeMiniPine(-0.32, 0.12, 0.56));
  globePivot.add(makeMiniPine(0.30, -0.14, 0.65));

  // Glowing star topper on central pine
  const starMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(cfg.palette.accent),
    emissive: new THREE.Color(cfg.palette.accent),
    emissiveIntensity: 2.2,
    roughness: 0.2,
  });
  const starTop = new THREE.Mesh(new THREE.OctahedronGeometry(0.085, 0), starMat);
  starTop.position.set(-0.04, 0.54, -0.02);
  globePivot.add(starTop);

  // 220 swirling crystalline 3D snowflakes inside the dome.
  // Built as an opaque InstancedMesh (`transparent: false`) so Three.js includes
  // EVERY snowflake in `transmissionRenderTarget` (real optical dome refraction +
  // proper 3D depth sorting around the pine trees, zero depth-culling by the glass shell!).
  const snowCount = 220;
  const flakeGeo = new THREE.OctahedronGeometry(0.028, 0);
  const flakeMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xeef8ff,
    emissiveIntensity: 1.55,
    roughness: 0.15,
    metalness: 0.1,
    transparent: false,
  });
  const flakeMesh = new THREE.InstancedMesh(flakeGeo, flakeMat, snowCount);
  flakeMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  flakeMesh.frustumCulled = false;
  globePivot.add(flakeMesh);

  const flakeDummy = new THREE.Object3D();
  const flakeTmpColor = new THREE.Color(0xffffff);

  // Pre-seed snowflakes evenly inside dome sphere (center y=0.26, R=0.75)
  const flakeState = [];
  for (let i = 0; i < snowCount; i++) {
    const u = Math.random();
    const v = Math.random();
    const theta = u * Math.PI * 2;
    const phi = Math.acos(2 * v - 1);
    const rad = Math.cbrt(Math.random()) * 0.72;
    const fx = rad * Math.sin(phi) * Math.cos(theta);
    const fy = Math.max(-0.22, 0.26 + rad * Math.cos(phi));
    const fz = rad * Math.sin(phi) * Math.sin(theta);
    flakeState.push({
      x: fx,
      y: fy,
      z: fz,
      vx: (Math.random() - 0.5) * 0.08,
      vy: -0.10 - Math.random() * 0.14,
      vz: (Math.random() - 0.5) * 0.08,
      phase: Math.random() * Math.PI * 2,
      spinX: (Math.random() - 0.5) * 3.2,
      spinY: (Math.random() - 0.5) * 3.2,
      size: 0.52 + Math.random() * 0.85,
      isAccent: i % 5 === 0,
    });
    flakeDummy.position.set(fx, fy, fz);
    flakeDummy.scale.setScalar(0.8);
    flakeDummy.updateMatrix();
    flakeMesh.setMatrixAt(i, flakeDummy.matrix);
    flakeMesh.setColorAt(i, flakeTmpColor);
  }
  flakeMesh.instanceMatrix.needsUpdate = true;
  if (flakeMesh.instanceColor) flakeMesh.instanceColor.needsUpdate = true;

  const shakeSpringX = new physics.Spring1D(0, { stiffness: 185, damping: 7.2 });
  const shakeSpringZ = new physics.Spring1D(0, { stiffness: 170, damping: 7.0 });
  let swirlEnergy = 0.25;
  let flashEnergy = 0;

  function recolorFlakes() {
    const glowCol = new THREE.Color(cfg.palette.glow);
    const accCol = new THREE.Color(cfg.palette.accent);
    const white = new THREE.Color(0xf8fcff);
    flakeMat.emissive.copy(white).lerp(glowCol, 0.35);
    for (let i = 0; i < snowCount; i++) {
      if (flakeState[i].isAccent) {
        flakeTmpColor.copy(accCol).lerp(white, 0.22);
      } else {
        flakeTmpColor.copy(white).lerp(glowCol, 0.28);
      }
      flakeMesh.setColorAt(i, flakeTmpColor);
    }
    if (flakeMesh.instanceColor) flakeMesh.instanceColor.needsUpdate = true;
  }

  function applyConfig(nextCfg) {
    cfg = nextCfg;
    glass.material.color.set(cfg.palette.glass);
    glass.material.attenuationColor.set(cfg.palette.glass);
    pineMat.color.set(cfg.palette.liquid);
    pineMat.emissive.set(cfg.palette.liquid);
    brassMat.color.set(cfg.palette.accent);
    starMat.color.set(cfg.palette.accent);
    starMat.emissive.set(cfg.palette.accent);
    recolorFlakes();
  }
  applyConfig(cfg);

  function setLevel(v) {
    // In goal/session mode, more progress intensifies the magical golden snowfall & star glow
    swirlEnergy = Math.max(swirlEnergy, 0.2 + clamp(v, 0, 1) * 1.4);
  }

  function donate(_evt, power = 1.0) {
    shakeSpringX.impulse((Math.random() > 0.5 ? 1 : -1) * 5.2 * power);
    shakeSpringZ.impulse((Math.random() > 0.5 ? 1 : -1) * 4.4 * power);
    swirlEnergy = clamp(swirlEnergy + 1.6 + power * 1.5, 0, 3.8);
    flashEnergy = clamp(flashEnergy + 0.9 + power * 0.6, 0, 1.8);
    // Kick snowflakes up into a sparkling blizzard vortex!
    for (const f of flakeState) {
      const a = Math.random() * Math.PI * 2;
      f.vx += Math.cos(a) * (0.45 + Math.random() * 0.9) * power;
      f.vy += (0.55 + Math.random() * 1.15) * power;
      f.vz += Math.sin(a) * (0.45 + Math.random() * 0.9) * power;
    }
  }

  function update(dt, t) {
    const idle = cfg.behavior.idle !== false;
    const baseSnow = clamp(cfg.params.snow ?? 0.65, 0, 1);
    const targetSwirl = baseSnow * 0.85;
    swirlEnergy = Math.max(targetSwirl, swirlEnergy * Math.exp(-dt * 0.55));
    flashEnergy *= Math.exp(-dt * 1.6);

    const sx = shakeSpringX.step(dt);
    const sz = shakeSpringZ.step(dt);

    globePivot.rotation.z = sx * 0.22;
    globePivot.rotation.x = sz * 0.16;
    globePivot.position.x = sx * 0.09;
    globePivot.position.y = idle ? Math.sin(t * 1.25) * 0.04 : 0;

    starTop.rotation.y = t * 1.4;
    starMat.emissiveIntensity = 1.8 + flashEnergy * 3.0 + Math.sin(t * 3.2) * 0.4;
    flakeMat.emissiveIntensity = 1.35 + baseSnow * 0.55 + flashEnergy * 1.2;
    studio.setCoreLight(cfg.palette.glow, 1.9 + flashEnergy * 2.5);

    // Snow intensity slider visibly controls flake count (0 -> 220), scale, and snowfall speed!
    const activeCount =
      baseSnow <= 0.01 && flashEnergy < 0.05
        ? 0
        : Math.min(snowCount, Math.round(lerp(24, snowCount, clamp(baseSnow + flashEnergy * 0.35, 0, 1))));
    const fallGravity = -0.14 - baseSnow * 0.24;
    const sizeMult = 0.72 + baseSnow * 0.62 + flashEnergy * 0.18;
    const h = Math.min(dt, 0.05);

    for (let i = 0; i < snowCount; i++) {
      if (i >= activeCount) {
        flakeDummy.position.set(0, -99, 0);
        flakeDummy.scale.setScalar(0);
        flakeDummy.updateMatrix();
        flakeMesh.setMatrixAt(i, flakeDummy.matrix);
        continue;
      }

      const f = flakeState[i];
      const swirl = swirlEnergy * 1.55;
      f.vx += (-f.z * swirl - f.vx * 1.65 + Math.sin(t * 1.9 + f.phase) * (0.18 + baseSnow * 0.22)) * h;
      f.vz += (f.x * swirl - f.vz * 1.65 + Math.cos(t * 1.7 + f.phase) * (0.18 + baseSnow * 0.22)) * h;
      f.vy += (fallGravity + swirlEnergy * 0.18 * Math.sin(t * 2.5 + f.phase) - f.vy * 1.35) * h;

      f.x += f.vx * h;
      f.y += f.vy * h;
      f.z += f.vz * h;

      // Respawn smoothly near dome crown when flake settles on snowy mound
      if (f.y < -0.25) {
        const a = Math.random() * Math.PI * 2;
        const r = Math.sqrt(Math.random()) * 0.54;
        f.x = Math.cos(a) * r;
        f.z = Math.sin(a) * r;
        f.y = 0.84 + Math.random() * 0.14;
        f.vy = fallGravity * 0.5;
      }

      // Confine strictly inside optical glass sphere (center 0, 0.26, 0; max R = 0.74)
      const dy = f.y - 0.26;
      const dist = Math.hypot(f.x, dy, f.z);
      if (dist > 0.74) {
        const k = 0.74 / dist;
        f.x *= k;
        f.y = 0.26 + dy * k;
        f.z *= k;
        f.vx *= -0.45;
        f.vz *= -0.45;
      }

      const twinkle = 0.78 + 0.28 * Math.sin(t * 5.2 + f.phase);
      const sc = f.size * sizeMult * twinkle;
      flakeDummy.position.set(f.x, f.y, f.z);
      flakeDummy.rotation.set(t * f.spinX + f.phase, t * f.spinY, f.phase);
      // Slightly flattened sparkling snow crystal diamond proportions
      flakeDummy.scale.set(sc, sc * 1.25, sc * 0.55);
      flakeDummy.updateMatrix();
      flakeMesh.setMatrixAt(i, flakeDummy.matrix);
    }
    flakeMesh.instanceMatrix.needsUpdate = true;
  }

  function dispose() {
    disposeObjectTree(root);
  }

  return { object3d: root, update, donate, setLevel, applyConfig, dispose };
}
