import { clamp } from '../core/format.js';

/**
 * 8. FLUFFY VOLUMETRIC CUMULUS CLOUD (`cloud`)
 * True 3D WebGL2 raymarched billowy cloud with secondary light-march self-shadowing,
 * Henyey-Greenstein silver lining, puff spring physics, iridescent donation aurora,
 * celestial golden stars, and cascading star-rain!
 */
export function createCloudWidget(ctx, initialCfg) {
  const { THREE, materials, volume, particles, physics, studio } = ctx;
  let cfg = initialCfg;

  const root = new THREE.Group();
  root.position.y = -0.14;
  const cloudPivot = new THREE.Group();
  root.add(cloudPivot);

  const cloudMat = volume.createCloudVolumeMaterial(THREE, {
    tintColor: cfg.palette.glass,
    shadowColor: cfg.palette.liquid,
    glowColor: cfg.palette.glow,
    accentColor: cfg.palette.accent,
    steps: ctx.getRaymarchSteps(),
  });
  const cloudBox = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.72, 1.85), cloudMat);
  // Raymarched volume: the box is only a ray host, its depth silhouette would
  // cast a full cube shadow — opt out of the shadow pass
  cloudBox.userData.noShadow = true;
  cloudBox.position.y = 0.24;
  cloudBox.renderOrder = 5;
  cloudPivot.add(cloudBox);

  // Orbiting golden celestial stars
  const celestialGroup = new THREE.Group();
  const goldMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(cfg.palette.accent),
    emissive: new THREE.Color(cfg.palette.glow),
    emissiveIntensity: 0.75,
    metalness: 0.85,
    roughness: 0.2,
  });

  const miniStars = [];
  for (let i = 0; i < 4; i++) {
    const s = new THREE.Mesh(new THREE.OctahedronGeometry(0.068, 0), goldMat);
    const a = (i / 4) * Math.PI * 2 + 0.5;
    s.position.set(Math.cos(a) * 1.18, 0.35 + (i % 2) * 0.35, Math.sin(a) * 0.72);
    celestialGroup.add(s);
    miniStars.push({ mesh: s, angle: a, baseY: s.position.y, speed: 0.38 + i * 0.08 });
  }
  cloudPivot.add(celestialGroup);

  // Glittering star-coin rain cascading from under the cloud
  const rain = particles.createParticleField(THREE, {
    maxCount: 110,
    texture: materials.getStarTexture(),
    baseSize: 18,
    additive: true,
    renderOrder: 8,
  });
  root.add(rain.points);

  const puffSpring = new physics.Spring1D(0, { stiffness: 125, damping: 6.8, min: -0.25, max: 1.2 });
  let rainbowEnergy = 0;
  let rainAccum = 0;
  let goalLevel = null;

  function applyConfig(nextCfg) {
    cfg = nextCfg;
    cloudMat.uniforms.uColorLit.value.set(cfg.palette.glass);
    cloudMat.uniforms.uColorShadow.value.set(cfg.palette.liquid);
    cloudMat.uniforms.uColorGlow.value.set(cfg.palette.glow);
    cloudMat.uniforms.uColorAccent.value.set(cfg.palette.accent);
    cloudMat.uniforms.uFluffiness.value = cfg.params.fluffiness ?? 0.78;
    goldMat.color.set(cfg.palette.accent);
    goldMat.emissive.set(cfg.palette.glow);
    celestialGroup.visible = cfg.params.celestial !== false;
    if (goalLevel === null) {
      cloudMat.uniforms.uFill.value = cfg.params.fill ?? 0.55;
    }
  }
  applyConfig(cfg);

  function setLevel(v) {
    goalLevel = clamp(v, 0.1, 1.0);
    cloudMat.uniforms.uFill.value = goalLevel;
  }

  function spawnDrop(power = 0.5) {
    const cAcc = new THREE.Color(cfg.palette.accent);
    const cGlow = new THREE.Color(cfg.palette.glow);
    const col = Math.random() > 0.45 ? [cAcc.r * 1.4, cAcc.g * 1.4, cAcc.b * 1.4] : [cGlow.r * 1.3, cGlow.g * 1.3, cGlow.b * 1.3];
    rain.spawn({
      x: (Math.random() - 0.5) * 1.35,
      y: -0.05 + Math.random() * 0.22,
      z: (Math.random() - 0.5) * 0.65,
      vx: (Math.random() - 0.5) * 0.18,
      vy: -(0.7 + Math.random() * 0.95) * (0.8 + power * 0.4),
      vz: (Math.random() - 0.5) * 0.18,
      size: 0.55 + Math.random() * 0.85,
      ttl: 1.0 + Math.random() * 0.9,
      color: col,
      alpha: 1.0,
    });
  }

  function donate(_evt, power = 1.0) {
    puffSpring.impulse(3.4 * power);
    rainbowEnergy = clamp(rainbowEnergy + 0.95 + power * 0.65, 0, 1.8);
    const count = Math.round(22 + power * 34);
    for (let i = 0; i < count; i++) {
      spawnDrop(power);
    }
  }

  function update(dt, t) {
    const idle = cfg.behavior.idle !== false;
    const puff = puffSpring.step(dt);
    rainbowEnergy *= Math.exp(-dt * 0.95);

    cloudPivot.position.y = (idle ? Math.sin(t * 1.25) * 0.08 : 0) + puff * 0.14;
    const sc = 1.0 + puff * 0.14;
    cloudPivot.scale.set(sc, 1.0 + puff * 0.18, sc);

    cloudBox.updateWorldMatrix(true, false);
    cloudMat.uniforms.uInvModel.value.copy(cloudBox.matrixWorld).invert();
    cloudMat.uniforms.uTime.value = t;
    cloudMat.uniforms.uPuff.value = puff;
    cloudMat.uniforms.uRainbow.value = clamp(rainbowEnergy, 0, 1.5);
    cloudMat.uniforms.uSteps.value = ctx.getRaymarchSteps();

    for (const s of miniStars) {
      const a = s.angle + t * s.speed * (1.0 + rainbowEnergy * 1.5);
      s.mesh.position.set(
        Math.cos(a) * (1.16 + puff * 0.18),
        s.baseY + Math.sin(t * 2.2 + s.angle) * 0.09,
        Math.sin(a) * 0.75
      );
      s.mesh.rotation.y = t * 1.8;
      s.mesh.rotation.x = t * 1.2;
    }

    studio.setCoreLight(cfg.palette.glow, 1.7 + rainbowEnergy * 2.4);

    const drizzleRate = (cfg.params.rain ?? 0.6) * 8 + rainbowEnergy * 16;
    rainAccum += dt * drizzleRate;
    while (rainAccum >= 1) {
      rainAccum -= 1;
      spawnDrop(0.35 + rainbowEnergy * 0.5);
    }

    rain.step(dt, (i, i3, h, age01, pos, vel, sizes, alphas, seed) => {
      pos[i3] += (vel[i3] + Math.sin(t * 3.5 + seed[i]) * 0.08) * h;
      pos[i3 + 1] += vel[i3 + 1] * h;
      pos[i3 + 2] += (vel[i3 + 2] + Math.cos(t * 3.1 + seed[i]) * 0.08) * h;
      alphas[i] = Math.sin(age01 * Math.PI) * (0.75 + 0.25 * Math.sin(t * 10 + seed[i]));
    });
  }

  function dispose() {
    rain.dispose();
    root.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) o.material.dispose();
    });
  }

  return { object3d: root, update, donate, setLevel, applyConfig, dispose };
}
