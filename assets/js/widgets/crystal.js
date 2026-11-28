import { clamp } from '../core/format.js';

/**
 * Builds a sharp faceted double-terminated crystal prism (classic fantasy mana shard).
 */
function buildCrystalShardGeometry(THREE, radius = 0.42, height = 1.65, sides = 6) {
  const halfH = height * 0.5;
  const shoulderY = height * 0.22;
  const waistY = -height * 0.24;

  const verts = [];
  const indices = [];

  // Top tip (0) and bottom tip (1)
  verts.push(0, halfH, 0);
  verts.push(0, -halfH, 0);

  // Upper ring (2 .. 2+sides-1)
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    const asym = 1.0 + (i % 2 === 0 ? 0.08 : -0.05);
    verts.push(Math.cos(a) * radius * asym, shoulderY + (i % 2) * 0.04, Math.sin(a) * radius * asym);
  }
  // Lower ring (2+sides .. 2+2*sides-1)
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2 + 0.08;
    const asym = 0.88 + (i % 2 === 0 ? 0.06 : -0.04);
    verts.push(Math.cos(a) * radius * asym, waistY, Math.sin(a) * radius * asym);
  }

  for (let i = 0; i < sides; i++) {
    const next = (i + 1) % sides;
    const u0 = 2 + i;
    const u1 = 2 + next;
    const l0 = 2 + sides + i;
    const l1 = 2 + sides + next;

    // Top crown triangles
    indices.push(0, u1, u0);
    // Middle body quads
    indices.push(u0, u1, l1);
    indices.push(u0, l1, l0);
    // Bottom point triangles
    indices.push(1, l0, l1);
  }

  const rawGeo = new THREE.BufferGeometry();
  rawGeo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  rawGeo.setIndex(indices);
  // Convert to non-indexed so every facet gets crisp flat-shaded diamond normals!
  const flatGeo = rawGeo.toNonIndexed();
  rawGeo.dispose();
  flatGeo.computeVertexNormals();
  return flatGeo;
}

/**
 * 9. PRISMATIC CRYSTAL HEART (`crystal`)
 * Faceted levitating crystal cluster with dispersion + iridescence,
 * incandescent pulsing mana core, 10 orbiting crystal shards & prismatic sparkles!
 */
export function createCrystalWidget(ctx, initialCfg) {
  const { THREE, materials, particles, physics, studio } = ctx;
  let cfg = initialCfg;

  const root = new THREE.Group();
  const clusterPivot = new THREE.Group();
  root.add(clusterPivot);

  // Optical diamond/amethyst crystal material with dispersion & iridescence
  const crystalMat = materials.createOpticalGlassMaterial({
    color: cfg.palette.liquid,
    attenuationColor: cfg.palette.liquid,
    attenuationDistance: 1.4,
    transmission: 0.86,
    ior: 1.82,
    thickness: 1.05,
    roughness: 0.04,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    iridescence: 0.88,
    dispersion: 0.92,
    envMapIntensity: 2.1,
    fresnelAlpha: 0.78,
    baseAlpha: 0.45,
  });
  crystalMat.flatShading = true;
  crystalMat.emissive = new THREE.Color(cfg.palette.glow);
  crystalMat.emissiveIntensity = 0.24;

  // Main hero crystal spire
  const heroGeo = buildCrystalShardGeometry(THREE, 0.54, 2.05, 6);
  const heroMesh = new THREE.Mesh(heroGeo, crystalMat);
  heroMesh.renderOrder = 3;
  clusterPivot.add(heroMesh);

  // 4 sculpted companion crystal spires framing the hero prism
  const companions = [
    { r: 0.28, h: 1.18, pos: [-0.46, -0.22, 0.22], rot: [0.18, 0.4, 0.42] },
    { r: 0.26, h: 1.08, pos: [0.48, -0.18, -0.14], rot: [-0.2, -0.3, -0.45] },
    { r: 0.22, h: 0.92, pos: [0.22, -0.32, 0.42], rot: [0.42, 0.2, -0.22] },
    { r: 0.24, h: 0.96, pos: [-0.20, -0.28, -0.42], rot: [-0.44, 0.5, 0.18] },
  ];
  for (const c of companions) {
    const g = buildCrystalShardGeometry(THREE, c.r, c.h, 6);
    const m = new THREE.Mesh(g, crystalMat);
    m.position.set(...c.pos);
    m.rotation.set(...c.rot);
    m.renderOrder = 3;
    clusterPivot.add(m);
  }

  // Incandescent pulsing inner mana heart (opaque so optically refracted & dispersed by facets!)
  const coreMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(cfg.palette.accent),
    emissive: new THREE.Color(cfg.palette.glow),
    emissiveIntensity: 3.0,
    roughness: 0.1,
    metalness: 0.15,
    flatShading: true,
  });
  const coreMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), coreMat);
  coreMesh.scale.set(0.85, 1.38, 0.85);
  clusterPivot.add(coreMesh);

  // Orbiting miniature faceted shards in twin tilted rings
  const shardGeo = buildCrystalShardGeometry(THREE, 0.08, 0.34, 5);
  const shardMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(cfg.palette.accent),
    emissive: new THREE.Color(cfg.palette.glow),
    emissiveIntensity: 0.85,
    roughness: 0.12,
    metalness: 0.35,
    iridescence: 0.9,
    clearcoat: 1.0,
    flatShading: true,
  });

  const orbitGroup = new THREE.Group();
  root.add(orbitGroup);
  const shards = [];
  for (let i = 0; i < 10; i++) {
    const m = new THREE.Mesh(shardGeo, shardMat);
    const ring = i % 2;
    const angle = (i / 10) * Math.PI * 2;
    const radius = ring === 0 ? 1.12 : 1.32;
    const tilt = ring === 0 ? 0.38 : -0.42;
    orbitGroup.add(m);
    shards.push({
      mesh: m,
      angle,
      radius,
      tilt,
      yOff: (ring === 0 ? 0.18 : -0.18) + (i % 3 - 1) * 0.15,
      speed: (ring === 0 ? 0.65 : -0.52) * (0.85 + (i % 3) * 0.15),
      scale: 0.72 + (i % 3) * 0.28,
    });
  }

  // Prismatic sparkling energy dust
  const sparkles = particles.createParticleField(THREE, {
    maxCount: 100,
    texture: materials.getStarTexture(),
    baseSize: 18,
    additive: true,
    renderOrder: 9,
  });
  root.add(sparkles.points);

  const pulseSpring = new physics.Spring1D(0, { stiffness: 155, damping: 7.5, min: -0.2, max: 1.4 });
  let spinBoost = 0;
  let flashEnergy = 0;
  let goalCharge = 0.5;
  let sparkAccum = 0;

  function applyConfig(nextCfg) {
    cfg = nextCfg;
    crystalMat.color.set(cfg.palette.liquid);
    crystalMat.attenuationColor.set(cfg.palette.liquid);
    crystalMat.emissive.set(cfg.palette.glow);
    coreMat.color.set(cfg.palette.accent);
    coreMat.emissive.set(cfg.palette.glow);
    shardMat.color.set(cfg.palette.accent);
    shardMat.emissive.set(cfg.palette.glow);
    orbitGroup.visible = cfg.params.shards !== false;
  }
  applyConfig(cfg);

  function setLevel(v) {
    goalCharge = clamp(v, 0.1, 1.0);
  }

  function spawnSpark(power = 0.5) {
    const a = Math.random() * Math.PI * 2;
    const elev = (Math.random() - 0.5) * Math.PI;
    const spd = (0.55 + Math.random() * 1.35) * (0.65 + power * 0.65);
    const c1 = new THREE.Color(cfg.palette.glow);
    const c2 = new THREE.Color(cfg.palette.accent);
    const col = Math.random() > 0.45 ? [c1.r * 1.5, c1.g * 1.5, c1.b * 1.5] : [c2.r * 1.5, c2.g * 1.5, c2.b * 1.5];
    sparkles.spawn({
      x: Math.cos(a) * Math.cos(elev) * 0.4,
      y: Math.sin(elev) * 0.65,
      z: Math.sin(a) * Math.cos(elev) * 0.4,
      vx: Math.cos(a) * Math.cos(elev) * spd,
      vy: Math.sin(elev) * spd * 0.8 + 0.18,
      vz: Math.sin(a) * Math.cos(elev) * spd,
      size: 0.6 + Math.random() * 1.0,
      ttl: 0.9 + Math.random() * 0.9,
      color: col,
      alpha: 1.0,
    });
  }

  function donate(_evt, power = 1.0) {
    pulseSpring.impulse(3.6 * power);
    spinBoost = clamp(spinBoost + 2.4 * power, 0, 6.0);
    flashEnergy = clamp(flashEnergy + 1.0 + power * 0.6, 0, 2.0);
    const count = Math.round(18 + power * 28);
    for (let i = 0; i < count; i++) {
      spawnSpark(power);
    }
  }

  function update(dt, t) {
    const idle = cfg.behavior.idle !== false;
    const pulse = pulseSpring.step(dt);
    spinBoost *= Math.exp(-dt * 1.35);
    flashEnergy *= Math.exp(-dt * 1.8);

    const rotSpeed = (cfg.params.spin ?? 0.55) * 0.85;
    clusterPivot.rotation.y += dt * (idle ? rotSpeed + spinBoost : spinBoost);
    clusterPivot.position.y = idle ? Math.sin(t * 1.55) * 0.08 : 0;
    const sc = 1.0 + pulse * 0.14;
    clusterPivot.scale.setScalar(sc);

    // Core pulses like a living arcane heartbeat
    const heartbeat = 0.88 + 0.12 * Math.sin(t * 3.4) + pulse * 0.35;
    coreMesh.scale.set(0.85 * heartbeat, 1.38 * heartbeat, 0.85 * heartbeat);
    coreMesh.rotation.y = -t * 1.4;
    const chargeMult = cfg.mode === 'alert' ? 1.0 : (0.55 + goalCharge * 0.95);
    coreMat.emissiveIntensity = (2.4 * chargeMult) + flashEnergy * 3.8;
    crystalMat.emissiveIntensity = 0.18 * chargeMult + flashEnergy * 0.55;

    studio.setCoreLight(cfg.palette.glow, 2.2 * chargeMult + flashEnergy * 3.2);

    // Update orbital crystal shards
    for (const s of shards) {
      s.angle += dt * (s.speed * (1.0 + spinBoost * 1.65));
      const r = s.radius + pulse * 0.32;
      const x = Math.cos(s.angle) * r;
      const z = Math.sin(s.angle) * r;
      const y = s.yOff + Math.sin(s.angle) * Math.sin(s.tilt) * r * 0.45 + Math.sin(t * 2.2 + s.angle) * 0.05;
      s.mesh.position.set(x, y, z);
      s.mesh.rotation.set(t * 0.9 + s.angle, t * 1.3, s.tilt);
      s.mesh.scale.setScalar(s.scale * (1.0 + flashEnergy * 0.18));
    }

    if (idle) {
      sparkAccum += dt * 7;
      while (sparkAccum >= 1) {
        sparkAccum -= 1;
        spawnSpark(0.35);
      }
    }

    sparkles.step(dt, (i, i3, h, age01, pos, vel, sizes, alphas, seed) => {
      pos[i3] += vel[i3] * h;
      pos[i3 + 1] += vel[i3 + 1] * h;
      pos[i3 + 2] += vel[i3 + 2] * h;
      vel[i3] *= Math.exp(-h * 1.2);
      vel[i3 + 1] *= Math.exp(-h * 1.2);
      vel[i3 + 2] *= Math.exp(-h * 1.2);
      alphas[i] = Math.sin(age01 * Math.PI) * (0.7 + 0.3 * Math.sin(t * 11 + seed[i]));
    });
  }

  function dispose() {
    sparkles.dispose();
    root.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) o.material.dispose();
    });
  }

  return { object3d: root, update, donate, setLevel, applyConfig, dispose };
}
