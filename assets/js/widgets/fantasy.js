import { clamp } from '../core/format.js';

function hexToRgbArray(THREE, hex) {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
}

function disposeHierarchy(root) {
  root.traverse((obj) => {
    if (obj.geometry) obj.geometry.dispose();
    if (obj.material) {
      if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
      else obj.material.dispose();
    }
  });
}

/* ============================================================================
 * 1. CRYSTAL HEART CONTAINER — Plump 3D glass heart, rising elixir & lub-dub pulse
 * ========================================================================== */
function buildPlumpHeartGeometry(THREE, scale = 1.0) {
  // Smooth parametric heart silhouette extruded with lush multi-segment pillow bevels
  const shape = new THREE.Shape();
  const N = 72;
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * Math.PI * 2;
    const x = 16 * Math.pow(Math.sin(a), 3) * 0.056 * scale;
    const y = (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) * 0.056 * scale;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.24 * scale,
    bevelEnabled: true,
    bevelThickness: 0.28 * scale,
    bevelSize: 0.16 * scale,
    bevelSegments: 10,
    curveSegments: 32,
  });
  geo.center();
  // Round out Z profile gently so the heart feels sculpted like blown glass
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, y);
    const dome = 1.0 + Math.max(0, 1.0 - r * 0.85) * 0.26;
    pos.setZ(i, z * dome);
  }
  geo.computeVertexNormals();
  return geo;
}

export function createHeartWidget(ctx, initialCfg) {
  const { THREE, materials, particles, physics, studio } = ctx;
  let cfg = initialCfg;

  const root = new THREE.Group();
  const heartPivot = new THREE.Group();
  root.add(heartPivot);

  // Ornate golden RPG filigree crown resting on top of the glass heart
  const brassMat = materials.createBrassMaterial(cfg.palette.accent, 0.2);
  const crownGroup = new THREE.Group();
  crownGroup.position.y = 0.82;
  const crownBand = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.20, 0.14, 24), brassMat);
  crownGroup.add(crownBand);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const spire = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.18, 6), brassMat);
    spire.position.set(Math.cos(a) * 0.20, 0.14, Math.sin(a) * 0.20);
    crownGroup.add(spire);
  }
  const topGem = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.075, 0),
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(cfg.palette.glow),
      emissive: new THREE.Color(cfg.palette.liquid),
      emissiveIntensity: 1.6,
      roughness: 0.15,
    })
  );
  topGem.position.y = 0.25;
  crownGroup.add(topGem);
  heartPivot.add(crownGroup);

  // Inner glowing liquid heart fill (opaque ShaderMaterial so it shines crisply INSIDE glass!)
  const innerHeartGeo = buildPlumpHeartGeometry(THREE, 0.90);
  const fillMat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    transparent: false,
    uniforms: {
      uTime: { value: 0 },
      uFill: { value: 0.65 },
      uPulse: { value: 0 },
      uFlash: { value: 0 },
      uColorLiquid: { value: new THREE.Color(cfg.palette.liquid) },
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
      uniform float uPulse;
      uniform float uFlash;
      uniform vec3 uColorLiquid;
      uniform vec3 uColorGlow;
      uniform vec3 uColorAccent;
      varying vec3 vLocal;
      varying vec3 vWorldN;
      varying vec3 vViewDir;
      void main() {
        float wave = sin(vLocal.x * 5.2 + uTime * 3.4) * 0.035 + cos(vLocal.z * 6.0 - uTime * 2.8) * 0.025;
        float topY = -0.96 + uFill * 1.88 + wave;
        if (vLocal.y > topY) discard;

        vec3 N = normalize(vWorldN);
        if (!gl_FrontFacing) N = -N;
        vec3 V = normalize(vViewDir);
        float ndv = clamp(dot(N, V), 0.0, 1.0);
        float fres = pow(max(1.0 - ndv, 0.0001), 2.3);
        float surfaceBand = smoothstep(0.11, 0.0, abs(topY - vLocal.y));
        float coreGlow = clamp(1.0 - length(vLocal.xy) * 0.72, 0.0, 1.0);

        vec3 col = mix(uColorLiquid * 0.72, uColorLiquid * 1.32, coreGlow);
        col += uColorGlow * (fres * 0.95 + surfaceBand * 1.1 + coreGlow * (0.45 + uPulse * 0.65));
        col += uColorAccent * (surfaceBand * 0.45 + uFlash * 0.75);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const innerHeart = new THREE.Mesh(innerHeartGeo, fillMat);
  heartPivot.add(innerHeart);

  // Outer crystal optical glass heart shell
  const outerHeartGeo = buildPlumpHeartGeometry(THREE, 1.04);
  const glassMat = materials.createOpticalGlassMaterial({
    color: cfg.palette.glass,
    transmission: 0.93,
    ior: 1.52,
    thickness: 0.32,
    roughness: 0.035,
    dispersion: 0.34,
    clearcoat: 1.0,
    attenuationDistance: 3.8,
  });
  const outerHeart = new THREE.Mesh(outerHeartGeo, glassMat);
  outerHeart.renderOrder = 4;
  heartPivot.add(outerHeart);

  // Celebratory heart sparks on donation
  const sparks = particles.createParticleField(THREE, {
    maxCount: 100,
    texture: materials.getStarTexture(),
    baseSize: 18,
    additive: true,
    renderOrder: 8,
  });
  root.add(sparks.points);

  const fillSpring = new physics.Spring1D(cfg.params.fill ?? 0.68, { stiffness: 36, damping: 6.4, min: 0.08, max: 0.98 });
  let flashEnergy = 0;
  let beatRateBoost = 0;
  let beatPhase = 0;
  let goalLevel = null;

  function applyConfig(nextCfg) {
    cfg = nextCfg;
    glassMat.color.set(cfg.palette.glass);
    glassMat.attenuationColor.set(cfg.palette.glass);
    brassMat.color.set(cfg.palette.accent);
    topGem.material.color.set(cfg.palette.glow);
    topGem.material.emissive.set(cfg.palette.liquid);
    crownGroup.visible = cfg.params.crown !== false;
    fillMat.uniforms.uColorLiquid.value.set(cfg.palette.liquid);
    fillMat.uniforms.uColorGlow.value.set(cfg.palette.glow);
    fillMat.uniforms.uColorAccent.value.set(cfg.palette.accent);
    if (goalLevel === null) {
      fillSpring.setTarget(cfg.params.fill ?? 0.68);
    }
  }
  applyConfig(cfg);

  function setLevel(v) {
    goalLevel = clamp(v, 0.08, 0.98);
    fillSpring.setTarget(goalLevel);
  }

  function donate(_evt, power = 1.0) {
    flashEnergy = clamp(flashEnergy + 1.0 + power * 0.7, 0, 2.2);
    beatRateBoost = clamp(beatRateBoost + 1.1 + power * 0.65, 0, 2.2);
    const glowRgb = hexToRgbArray(THREE, cfg.palette.glow);
    const accRgb = hexToRgbArray(THREE, cfg.palette.accent);
    for (let i = 0; i < Math.round(24 + power * 26); i++) {
      const a = Math.random() * Math.PI * 2;
      sparks.spawn({
        x: Math.cos(a) * 0.55,
        y: (Math.random() - 0.35) * 0.8,
        z: Math.sin(a) * 0.35,
        vx: Math.cos(a) * (0.85 + Math.random() * 1.4),
        vy: 0.6 + Math.random() * 1.4,
        vz: Math.sin(a) * (0.85 + Math.random() * 1.2),
        size: 0.55 + Math.random() * 1.05,
        ttl: 0.85 + Math.random() * 0.85,
        color: Math.random() > 0.45 ? glowRgb : accRgb,
        alpha: 1.0,
      });
    }
  }

  function update(dt, t) {
    const idle = cfg.behavior.idle !== false;
    const pulseAmt = cfg.params.pulse ?? 0.82;

    flashEnergy *= Math.exp(-dt * 1.75);
    beatRateBoost *= Math.exp(-dt * 0.85);
    const fill = fillSpring.step(dt);

    // Realistic double lub-dub heartbeat waveform
    const bpmHz = (idle ? 1.05 : 0.2) * (0.75 + pulseAmt * 0.45 + beatRateBoost * 0.85);
    beatPhase = (beatPhase + dt * bpmHz) % 1.0;
    const lub = Math.exp(-Math.pow((beatPhase - 0.14) / 0.055, 2));
    const dub = Math.exp(-Math.pow((beatPhase - 0.30) / 0.065, 2)) * 0.72;
    const beat = (lub + dub) * (0.35 + pulseAmt * 0.65 + beatRateBoost * 0.45);

    const scaleBump = 1.0 + beat * 0.095 + flashEnergy * 0.05;
    heartPivot.scale.set(scaleBump, 1.0 + beat * 0.075, scaleBump);
    heartPivot.position.y = idle ? Math.sin(t * 1.5) * 0.05 : 0;
    heartPivot.rotation.y = idle ? Math.sin(t * 0.65) * 0.22 : 0;

    fillMat.uniforms.uTime.value = t;
    fillMat.uniforms.uFill.value = fill;
    fillMat.uniforms.uPulse.value = beat;
    fillMat.uniforms.uFlash.value = flashEnergy;

    studio.setCoreLight(cfg.palette.liquid, 1.9 + beat * 1.5 + flashEnergy * 2.5);

    sparks.step(dt, (i, i3, h, age01, pos, vel, sizes, alphas) => {
      vel[i3] *= Math.exp(-h * 1.6);
      vel[i3 + 2] *= Math.exp(-h * 1.6);
      pos[i3] += vel[i3] * h;
      pos[i3 + 1] += vel[i3 + 1] * h;
      pos[i3 + 2] += vel[i3 + 2] * h;
      alphas[i] = Math.sin(age01 * Math.PI);
    });
  }

  function dispose() {
    sparks.dispose();
    disposeHierarchy(root);
  }

  return { object3d: root, applyConfig, setLevel, donate, update, dispose };
}

/* ============================================================================
 * 2. MAGIC LANTERN — Ornate forged lantern & 140 glowing 3D fireflies
 * ========================================================================== */
export function createLanternWidget(ctx, initialCfg) {
  const { THREE, materials, physics, studio } = ctx;
  let cfg = initialCfg;

  const root = new THREE.Group();
  const swayPivot = new THREE.Group();
  // Pivot from top hanging ring so natural pendulum sway looks genuine!
  swayPivot.position.y = 1.12;
  root.add(swayPivot);

  const body = new THREE.Group();
  body.position.y = -1.12;
  swayPivot.add(body);

  const ironMat = new THREE.MeshStandardMaterial({
    color: 0x1e202b,
    roughness: 0.42,
    metalness: 0.82,
  });
  const brassMat = materials.createBrassMaterial(cfg.palette.accent, 0.24);

  // Top hanging ring & finial
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.024, 12, 28), brassMat);
  ring.position.y = 1.15;
  body.add(ring);

  // Tiered pagoda roof cap (y: +0.56 .. +1.05)
  //
  // Z-FIGHTING FIX: the brass rim ring used to sit at y = 0.60 with tube radius 0.024,
  // so its top surface landed on y = 0.624 — the same plane as the roof's underside
  // disc (y = 0.56..0.58 band at r = 0.62..0.76). The ring is now pushed OUTSIDE the
  // roof silhouette (r = 0.78) and up to 0.635, so the two never intersect.
  const roofPts = [
    new THREE.Vector2(0.0, 1.05),
    new THREE.Vector2(0.14, 0.98),
    new THREE.Vector2(0.32, 0.86),
    new THREE.Vector2(0.66, 0.66),
    new THREE.Vector2(0.76, 0.58),
    new THREE.Vector2(0.62, 0.57),
    new THREE.Vector2(0.0, 0.57),
  ];
  body.add(new THREE.Mesh(new THREE.LatheGeometry(roofPts, 8), ironMat));

  // Rim ring sits below the roof's underside and OUTSIDE its silhouette: at r = 0.79
  // it only touches the roof's outer corner, so no two faces share a plane.
  const roofRim = new THREE.Mesh(new THREE.TorusGeometry(0.79, 0.024, 10, 8), brassMat);
  roofRim.rotation.x = Math.PI / 2;
  roofRim.position.y = 0.545;
  body.add(roofRim);

  // Octagonal forged base (y: -1.12 .. -0.76)
  const basePts = [
    new THREE.Vector2(0.0, -1.12),
    new THREE.Vector2(0.54, -1.12),
    new THREE.Vector2(0.66, -0.96),
    new THREE.Vector2(0.62, -0.78),
    new THREE.Vector2(0.56, -0.76),
    new THREE.Vector2(0.0, -0.76),
  ];
  body.add(new THREE.Mesh(new THREE.LatheGeometry(basePts, 8), ironMat));

  // Same fix as the roof: keep the brass ring clear of the base's top disc.
  const baseRim = new THREE.Mesh(new THREE.TorusGeometry(0.645, 0.024, 10, 8), brassMat);
  baseRim.rotation.x = Math.PI / 2;
  baseRim.position.y = -0.735;
  body.add(baseRim);

  // 4 forged corner ribs framing the glass lantern
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const rib = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.032, 1.38, 10), ironMat);
    rib.position.set(Math.cos(a) * 0.58, -0.10, Math.sin(a) * 0.58);
    body.add(rib);

    const bead = new THREE.Mesh(new THREE.SphereGeometry(0.048, 10, 10), brassMat);
    bead.position.set(Math.cos(a) * 0.58, -0.10, Math.sin(a) * 0.58);
    body.add(bead);
  }

  // Enchanted floating flame-orb core inside lantern (transparent: false for optical glass!)
  const flameMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(cfg.palette.glow),
    emissive: new THREE.Color(cfg.palette.liquid),
    emissiveIntensity: 2.3,
    roughness: 0.15,
    transparent: false,
  });
  const flameOrb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.20, 3), flameMat);
  flameOrb.position.y = -0.16;
  body.add(flameOrb);

  // Warm optical glass lantern enclosure (octagonal cylinder)
  const glassMat = materials.createOpticalGlassMaterial({
    color: cfg.palette.glass,
    transmission: 0.90,
    ior: 1.48,
    thickness: 0.22,
    roughness: 0.08,
    dispersion: 0.16,
    clearcoat: 0.9,
    attenuationDistance: 3.5,
  });
  const glassChamber = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.48, 1.30, 8, 1, true), glassMat);
  glassChamber.position.y = -0.10;
  glassChamber.renderOrder = 4;
  body.add(glassChamber);

  // 140 opaque glowing 3D fireflies (60 inside the lantern + 80 swirling around the outside!)
  const FLY_COUNT = 140;
  const flyGeo = new THREE.OctahedronGeometry(0.026, 1);
  const flyMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: new THREE.Color(cfg.palette.glow),
    emissiveIntensity: 2.4,
    roughness: 0.15,
    transparent: false,
  });
  const flyInst = new THREE.InstancedMesh(flyGeo, flyMat, FLY_COUNT);
  flyInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  body.add(flyInst);

  const flies = [];
  for (let i = 0; i < FLY_COUNT; i++) {
    const inside = i < 60;
    flies.push({
      inside,
      ang: Math.random() * Math.PI * 2,
      rad: inside ? 0.12 + Math.random() * 0.29 : 0.72 + Math.random() * 0.56,
      yBase: inside ? -0.58 + Math.random() * 0.98 : -0.82 + Math.random() * 1.56,
      speed: (inside ? 1.1 : 0.65) + Math.random() * 0.95,
      bobFreq: 1.4 + Math.random() * 2.2,
      phase: Math.random() * 6.28,
      scale: 0.55 + Math.random() * 0.9,
    });
  }

  const swaySpring = new physics.Spring1D(0, { stiffness: 32, damping: 3.6, min: -0.45, max: 0.45 });
  let flareEnergy = 0;
  let goalLevel = null;
  const dummy = new THREE.Object3D();
  const c1 = new THREE.Color();
  const c2 = new THREE.Color();
  const cTmp = new THREE.Color();

  function recolorFlies() {
    c1.set(cfg.palette.glow);
    c2.set(cfg.palette.accent);
    for (let i = 0; i < FLY_COUNT; i++) {
      cTmp.copy(c1).lerp(c2, (i % 5) / 4);
      flyInst.setColorAt(i, cTmp);
    }
    if (flyInst.instanceColor) flyInst.instanceColor.needsUpdate = true;
  }

  function applyConfig(nextCfg) {
    cfg = nextCfg;
    glassMat.color.set(cfg.palette.glass);
    glassMat.attenuationColor.set(cfg.palette.glass);
    brassMat.color.set(cfg.palette.accent);
    flameMat.color.set(cfg.palette.glow);
    flameMat.emissive.set(cfg.palette.liquid);
    flyMat.emissive.set(cfg.palette.glow);
    recolorFlies();
  }
  applyConfig(cfg);

  function setLevel(v) {
    goalLevel = clamp(v, 0.1, 1.0);
  }

  function donate(_evt, power = 1.0) {
    flareEnergy = clamp(flareEnergy + 1.05 + power * 0.75, 0, 2.2);
    swaySpring.impulse((Math.random() > 0.5 ? 1 : -1) * (1.8 + power * 1.4));
  }

  function update(dt, t) {
    const idle = cfg.behavior.idle !== false;
    const flyParam = cfg.params.fireflies ?? 0.8;
    const warmth = cfg.params.warmth ?? 0.85;
    const swayAmt = cfg.params.sway ?? 0.65;

    flareEnergy *= Math.exp(-dt * 1.5);
    const swing = swaySpring.step(dt);
    const idleSway = idle ? Math.sin(t * 1.15) * 0.075 * swayAmt : 0;
    swayPivot.rotation.z = swing + idleSway;
    swayPivot.rotation.x = idle ? Math.cos(t * 0.9) * 0.04 * swayAmt : 0;

    const powerMul = goalLevel !== null ? 0.55 + goalLevel * 0.75 : 1.0;
    const orbScale = (0.78 + warmth * 0.32) * powerMul * (1.0 + Math.sin(t * 7.5) * 0.06 + flareEnergy * 0.22);
    flameOrb.scale.set(orbScale, orbScale * 1.18, orbScale);
    flameOrb.position.y = -0.16 + (idle ? Math.sin(t * 2.8) * 0.05 : 0);
    flameMat.emissiveIntensity = (1.7 + warmth * 1.2) * powerMul + flareEnergy * 2.0;

    const activeFlies = flyParam <= 0.01 ? 0 : Math.max(16, Math.round(flyParam * FLY_COUNT));
    const swirlSpeed = (idle ? 1.0 : 0.15) * (1.0 + flareEnergy * 2.1);

    for (let i = 0; i < FLY_COUNT; i++) {
      const f = flies[i];
      if (i >= activeFlies) {
        dummy.position.set(0, -0.15, 0);
        dummy.scale.setScalar(0.0001);
        dummy.updateMatrix();
        flyInst.setMatrixAt(i, dummy.matrix);
        continue;
      }

      f.ang += dt * f.speed * swirlSpeed * (f.inside ? 1 : -1);
      const r = f.rad + (f.inside ? Math.sin(t * 2.1 + f.phase) * 0.05 : Math.sin(t * 1.3 + f.phase) * 0.12 + flareEnergy * 0.16);
      const y = f.yBase + Math.sin(t * f.bobFreq + f.phase) * (f.inside ? 0.12 : 0.22) + (f.inside ? 0 : flareEnergy * 0.18);
      const blink = 0.45 + 0.55 * Math.sin(t * 4.5 + f.phase * 2.3);
      const s = f.scale * (0.45 + blink * 0.7 + flareEnergy * 0.35);

      dummy.position.set(Math.cos(f.ang) * r, y, Math.sin(f.ang) * r);
      dummy.rotation.set(t + f.phase, f.ang, 0);
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      flyInst.setMatrixAt(i, dummy.matrix);
    }
    flyInst.instanceMatrix.needsUpdate = true;

    studio.setCoreLight(cfg.palette.glow, 2.0 + warmth * 1.2 * powerMul + flareEnergy * 2.6);
  }

  function dispose() {
    disposeHierarchy(root);
  }

  return { object3d: root, applyConfig, setLevel, donate, update, dispose };
}

/* ============================================================================
 * 3. DRAGON EGG — Procedural 3D dragon scales, glowing lava cracks & ember nest
 * ========================================================================== */
function buildEggGeometry(THREE) {
  const pts = [];
  const N = 40;
  for (let i = 0; i <= N; i++) {
    const u = i / N; // 0 = bottom, 1 = pointed tip
    const t = u * Math.PI;
    // Classic organic ovoid dragon egg profile: fuller lower belly, sculpted tapered apex
    const y = -0.82 + u * 1.88;
    const taper = 1.0 - 0.24 * Math.pow(u, 1.35);
    const r = Math.sin(t) * 0.78 * taper;
    pts.push(new THREE.Vector2(Math.max(0.0001, r), y));
  }
  const geo = new THREE.LatheGeometry(pts, 56);
  geo.computeVertexNormals();
  return geo;
}

export function createDragonEggWidget(ctx, initialCfg) {
  const { THREE, materials, particles, physics, studio } = ctx;
  let cfg = initialCfg;

  const root = new THREE.Group();
  root.position.y = -0.06;

  // Volcanic stone & glowing magma ember nest at base
  const nestGroup = new THREE.Group();
  root.add(nestGroup);

  const rockMat = new THREE.MeshStandardMaterial({
    color: 0x1a1820,
    roughness: 0.9,
    metalness: 0.12,
    flatShading: true,
  });
  const coalMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(cfg.palette.liquid),
    emissive: new THREE.Color(cfg.palette.glow),
    emissiveIntensity: 1.5,
    roughness: 0.55,
  });

  const nestBase = new THREE.Mesh(new THREE.CylinderGeometry(0.92, 1.04, 0.26, 12), rockMat);
  nestBase.position.y = -0.96;
  nestGroup.add(nestBase);

  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    const r = 0.74 + (i % 3) * 0.08;
    const stone = new THREE.Mesh(new THREE.DodecahedronGeometry(0.20 + (i % 3) * 0.045, 0), rockMat);
    stone.position.set(Math.cos(a) * r, -0.78 + (i % 2) * 0.05, Math.sin(a) * r);
    stone.rotation.set(i * 0.7, i * 1.3, i * 0.4);
    stone.scale.set(1.2, 0.78, 1.0);
    nestGroup.add(stone);

    if (i % 2 === 0) {
      const coal = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), coalMat);
      coal.position.set(Math.cos(a + 0.22) * (r - 0.14), -0.82, Math.sin(a + 0.22) * (r - 0.14));
      nestGroup.add(coal);
    }
  }

  // Egg pivot resting in the nest (rocks dramatically on donation like a hatching dragon!)
  const eggPivot = new THREE.Group();
  eggPivot.position.y = -0.68;
  root.add(eggPivot);

  const eggGeo = buildEggGeometry(THREE);
  const eggMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uCracks: { value: 0.65 },
      uScales: { value: 0.8 },
      uFlash: { value: 0 },
      uColorShell: { value: new THREE.Color(cfg.palette.glass) },
      uColorLava: { value: new THREE.Color(cfg.palette.liquid) },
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
      uniform float uCracks;
      uniform float uScales;
      uniform float uFlash;
      uniform vec3 uColorShell;
      uniform vec3 uColorLava;
      uniform vec3 uColorGlow;
      uniform vec3 uColorAccent;
      varying vec3 vLocal;
      varying vec3 vWorldN;
      varying vec3 vViewDir;

      vec3 hash33(vec3 p) {
        p = fract(p * vec3(0.1031, 0.1030, 0.0973));
        p += dot(p, p.yxz + 33.33);
        return fract((p.xxy + p.yxx) * p.zyx);
      }

      // 3D Voronoi returning (distToNearest, edgeDist) for dragon scales & magma fissures
      vec2 voronoi3(vec3 x) {
        vec3 n = floor(x);
        vec3 f = fract(x);
        float d1 = 8.0;
        float d2 = 8.0;
        for (int k = -1; k <= 1; k++) {
          for (int j = -1; j <= 1; j++) {
            for (int i = -1; i <= 1; i++) {
              vec3 g = vec3(float(i), float(j), float(k));
              vec3 o = hash33(n + g);
              vec3 r = g + o * 0.78 - f;
              float d = dot(r, r);
              if (d < d1) {
                d2 = d1;
                d1 = d;
              } else if (d < d2) {
                d2 = d;
              }
            }
          }
        }
        return vec2(sqrt(d1), sqrt(d2) - sqrt(d1));
      }

      void main() {
        vec3 N = normalize(vWorldN);
        vec3 V = normalize(vViewDir);
        vec3 L1 = normalize(vec3(0.6, 0.85, 0.6));
        vec3 L2 = normalize(vec3(-0.7, -0.3, 0.5));

        // Overlapping reptile scales pattern
        vec3 scaleCoord = vec3(vLocal.x * 7.5, vLocal.y * 9.0, vLocal.z * 7.5);
        vec2 sc = voronoi3(scaleCoord);
        float scaleRidge = smoothstep(0.0, 0.24, sc.y);
        float scaleDome = 1.0 - clamp(sc.x * 1.15, 0.0, 1.0);

        // Large branching volcanic hatch cracks
        vec2 cr = voronoi3(vLocal * 3.1 + vec3(0.4, 1.2, -0.3));
        float crackWidth = 0.04 + uCracks * 0.11 + uFlash * 0.08;
        float crackMask = 1.0 - smoothstep(0.01, crackWidth, cr.y);
        // Stronger cracks near middle/lower belly and growing upward with uCracks
        float hNorm = clamp((vLocal.y + 0.82) / 1.88, 0.0, 1.0);
        float heightSpread = smoothstep(clamp(uCracks * 1.25 + 0.15, 0.15, 1.1), 0.0, hNorm * 0.75);
        float lavaCrack = crackMask * (0.45 + 0.55 * heightSpread);

        // Metallic iridescent dragon-scale shell shading
        float diff = clamp(dot(N, L1) * 0.6 + 0.4, 0.0, 1.0);
        float rimDiff = clamp(dot(N, L2) * 0.5 + 0.5, 0.0, 1.0);
        float spec = pow(max(dot(reflect(-L1, N), V), 0.0001), 28.0);
        float ndv = clamp(dot(N, V), 0.0, 1.0);
        float fres = pow(max(1.0 - ndv, 0.0001), 2.8);

        vec3 shellDark = uColorShell * 0.22;
        vec3 shellMid = mix(uColorShell * 0.48, uColorAccent * 0.55, fres * 0.65);
        vec3 shellCol = mix(shellDark, shellMid, mix(0.65, scaleRidge * (0.55 + 0.65 * scaleDome), uScales));
        shellCol *= (0.65 + 0.65 * diff);
        shellCol += uColorAccent * (spec * 0.65 + fres * 0.55 * rimDiff) * (0.4 + uScales * 0.6);

        // Pulsing molten dragon-heart glow inside cracks
        float pulse = 0.78 + 0.26 * sin(uTime * 3.8 + hNorm * 4.5);
        vec3 lavaCol = mix(uColorLava, uColorGlow, clamp(lavaCrack * 1.2 + uFlash * 0.5, 0.0, 1.0));
        vec3 col = mix(shellCol, lavaCol * (1.85 + uFlash * 1.6) * pulse, clamp(lavaCrack * 1.35, 0.0, 1.0));
        // Subtle heat halo bleeding onto neighboring scale edges
        col += uColorLava * smoothstep(crackWidth * 2.8, 0.0, cr.y) * (0.28 + uCracks * 0.4 + uFlash * 0.65) * pulse;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const eggMesh = new THREE.Mesh(eggGeo, eggMat);
  eggMesh.position.y = 0.72;
  eggPivot.add(eggMesh);

  // Rising glowing volcanic embers around the nest
  const embers = particles.createParticleField(THREE, {
    maxCount: 110,
    texture: materials.getBokehTexture(),
    baseSize: 16,
    additive: true,
    renderOrder: 8,
  });
  root.add(embers.points);

  const rockSpring = new physics.Spring1D(0, { stiffness: 150, damping: 6.2, min: -0.45, max: 0.45 });
  const crackSpring = new physics.Spring1D(cfg.params.cracks ?? 0.62, { stiffness: 32, damping: 6.5, min: 0.08, max: 1.0 });
  let flashEnergy = 0;
  let goalLevel = null;
  let emberAccum = 0;

  function applyConfig(nextCfg) {
    cfg = nextCfg;
    coalMat.color.set(cfg.palette.liquid);
    coalMat.emissive.set(cfg.palette.glow);
    eggMat.uniforms.uColorShell.value.set(cfg.palette.glass);
    eggMat.uniforms.uColorLava.value.set(cfg.palette.liquid);
    eggMat.uniforms.uColorGlow.value.set(cfg.palette.glow);
    eggMat.uniforms.uColorAccent.value.set(cfg.palette.accent);
    if (goalLevel === null) {
      crackSpring.setTarget(cfg.params.cracks ?? 0.62);
    }
  }
  applyConfig(cfg);

  function setLevel(v) {
    goalLevel = clamp(v, 0.08, 1.0);
    crackSpring.setTarget(goalLevel);
  }

  function donate(_evt, power = 1.0) {
    flashEnergy = clamp(flashEnergy + 1.15 + power * 0.85, 0, 2.4);
    rockSpring.impulse((Math.random() > 0.5 ? 1 : -1) * (4.8 + power * 3.4));
    const glowRgb = hexToRgbArray(THREE, cfg.palette.glow);
    const lavaRgb = hexToRgbArray(THREE, cfg.palette.liquid);
    for (let i = 0; i < Math.round(24 + power * 28); i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 0.55 + Math.random() * 0.45;
      embers.spawn({
        x: Math.cos(a) * r,
        y: -0.75 + Math.random() * 0.5,
        z: Math.sin(a) * r,
        vx: Math.cos(a) * (0.45 + Math.random() * 0.9),
        vy: 1.15 + Math.random() * 1.65,
        vz: Math.sin(a) * (0.45 + Math.random() * 0.9),
        size: 0.5 + Math.random() * 1.0,
        ttl: 0.95 + Math.random() * 0.95,
        color: Math.random() > 0.4 ? glowRgb : lavaRgb,
        alpha: 1.0,
      });
    }
  }

  function update(dt, t) {
    const idle = cfg.behavior.idle !== false;
    const emberParam = cfg.params.embers ?? 0.8;

    flashEnergy *= Math.exp(-dt * 1.6);
    const cracks = crackSpring.step(dt);
    const rock = rockSpring.step(dt);

    // Subtle organic breathing tremble when close to hatching (high cracks/goal!)
    const tremble = idle && cracks > 0.55 ? Math.sin(t * 14.0) * 0.015 * (cracks - 0.5) : 0;
    eggPivot.rotation.z = rock + tremble;
    eggPivot.rotation.x = Math.abs(rock) * 0.28 + (idle ? Math.sin(t * 1.4) * 0.025 : 0);
    eggPivot.scale.setScalar(1.0 + flashEnergy * 0.045);

    eggMat.uniforms.uTime.value = t;
    eggMat.uniforms.uCracks.value = cracks;
    eggMat.uniforms.uScales.value = cfg.params.scales ?? 0.85;
    eggMat.uniforms.uFlash.value = flashEnergy;

    coalMat.emissiveIntensity = 1.1 + Math.sin(t * 3.2) * 0.35 + flashEnergy * 1.5;

    if (emberParam > 0.03) {
      emberAccum += dt * (5 + emberParam * 16 + flashEnergy * 18);
      const glowRgb = hexToRgbArray(THREE, cfg.palette.glow);
      const lavaRgb = hexToRgbArray(THREE, cfg.palette.liquid);
      while (emberAccum >= 1) {
        emberAccum -= 1;
        const a = Math.random() * Math.PI * 2;
        const r = 0.55 + Math.random() * 0.45;
        embers.spawn({
          x: Math.cos(a) * r,
          y: -0.78,
          z: Math.sin(a) * r,
          vx: (Math.random() - 0.5) * 0.22,
          vy: 0.65 + Math.random() * 0.85,
          vz: (Math.random() - 0.5) * 0.22,
          size: 0.4 + Math.random() * 0.65,
          ttl: 1.1 + Math.random() * 0.9,
          color: Math.random() > 0.45 ? glowRgb : lavaRgb,
          alpha: 0.95,
        });
      }
    }

    embers.step(dt, (i, i3, h, age01, pos, vel, sizes, alphas) => {
      pos[i3] += (vel[i3] + Math.sin(t * 3.0 + i) * 0.14) * h;
      pos[i3 + 1] += vel[i3 + 1] * h;
      pos[i3 + 2] += (vel[i3 + 2] + Math.cos(t * 2.7 + i) * 0.14) * h;
      alphas[i] = Math.sin(age01 * Math.PI);
    });

    studio.setCoreLight(cfg.palette.liquid, 1.9 + cracks * 1.2 + flashEnergy * 2.8);
  }

  function dispose() {
    embers.dispose();
    disposeHierarchy(root);
  }

  return { object3d: root, applyConfig, setLevel, donate, update, dispose };
}
