import { clamp } from '../core/format.js';

/**
 * 7. VOLUMETRIC FLAME IN ORNATE BRAZIER (`flame`)
 * Sculpted dark bronze/obsidian brazier with glowing cracked molten embers,
 * true 3D WebGL2 raymarched FBM fire volume, flickering dynamic rim light,
 * and helical rising fire sparks!
 */
export function createFlameWidget(ctx, initialCfg) {
  const { THREE, materials, volume, particles, physics, studio } = ctx;
  let cfg = initialCfg;

  const root = new THREE.Group();
  root.position.y = -0.24;

  // Sculpted ornate hammered obsidian-bronze brazier bowl
  const bowlPts = [
    new THREE.Vector2(0.001, -1.24),
    new THREE.Vector2(0.56, -1.24),
    new THREE.Vector2(0.50, -1.12),
    new THREE.Vector2(0.24, -0.96),
    new THREE.Vector2(0.20, -0.78),
    new THREE.Vector2(0.46, -0.68),
    new THREE.Vector2(0.84, -0.46),
    new THREE.Vector2(0.96, -0.24),
    new THREE.Vector2(0.90, -0.18),
    new THREE.Vector2(0.76, -0.24),
    new THREE.Vector2(0.58, -0.48),
    new THREE.Vector2(0.001, -0.52),
  ];
  const brazierMat = materials.createCastIronMaterial('#26222c');
  const brazier = new THREE.Mesh(new THREE.LatheGeometry(bowlPts, 56), brazierMat);
  root.add(brazier);

  // Decorative hammered brass accent bands around brazier rim & pedestal
  const brassMat = materials.createBrassMaterial(cfg.palette.accent, 0.28);
  const topRing = new THREE.Mesh(new THREE.TorusGeometry(0.92, 0.036, 14, 56), brassMat);
  topRing.rotation.x = Math.PI / 2;
  topRing.position.y = -0.22;
  root.add(topRing);

  const footRing = new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.028, 12, 48), brassMat);
  footRing.rotation.x = Math.PI / 2;
  footRing.position.y = -1.16;
  root.add(footRing);

  // Glowing cracked molten ember bed inside the brazier
  const emberMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uBurst: { value: 0 },
      uColorHot: { value: new THREE.Color(cfg.palette.glow) },
      uColorMid: { value: new THREE.Color(cfg.palette.liquid) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vPos;
      void main() {
        vUv = uv;
        vPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uBurst;
      uniform vec3 uColorHot;
      uniform vec3 uColorMid;
      varying vec2 vUv;
      varying vec3 vPos;

      void main() {
        float r = length(vPos.xz) / 0.78;
        float cracks = sin(vPos.x * 16.0 + sin(vPos.z * 14.0)) * cos(vPos.z * 16.0 - vPos.x * 9.0);
        float glow = smoothstep(-0.2, 0.7, cracks) * (1.0 - r * 0.72);
        float pulse = 0.82 + 0.18 * sin(uTime * 5.0 + r * 6.0);
        vec3 coal = vec3(0.06, 0.04, 0.05);
        vec3 heat = mix(uColorMid * 1.8, uColorHot * 3.2, glow) * (pulse + uBurst * 1.2);
        vec3 col = mix(coal, heat, clamp(glow + 0.25 + uBurst * 0.4, 0.0, 1.0));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const emberBed = new THREE.Mesh(new THREE.SphereGeometry(0.76, 32, 16, 0, Math.PI * 2, 0, Math.PI * 0.45), emberMat);
  emberBed.scale.set(1.0, 0.26, 1.0);
  emberBed.position.y = -0.34;
  root.add(emberBed);

  // True 3D Raymarched Volumetric Flame Mesh
  const flameMat = volume.createFlameVolumeMaterial(THREE, {
    coreColor: cfg.palette.glow,
    midColor: cfg.palette.liquid,
    tipColor: cfg.palette.accent,
    steps: ctx.getRaymarchSteps(),
  });
  const flameBox = new THREE.Mesh(new THREE.BoxGeometry(2.0, 2.0, 2.0), flameMat);
  // Raymarched volume: box is a ray host only — a cube shadow would be bogus
  flameBox.userData.noShadow = true;
  flameBox.scale.set(0.88, 1.15, 0.88);
  flameBox.position.set(0, 0.72, 0);
  flameBox.renderOrder = 6;
  root.add(flameBox);

  // Helical rising fire sparks
  const sparks = particles.createParticleField(THREE, {
    maxCount: 130,
    texture: materials.getBokehTexture(),
    baseSize: 14,
    additive: true,
    renderOrder: 8,
  });
  root.add(sparks.points);

  const burstSpring = new physics.Spring1D(0, { stiffness: 45, damping: 5.5, min: 0, max: 1.6 });
  let sparkAccum = 0;
  let goalLevel = null;

  function applyConfig(nextCfg) {
    cfg = nextCfg;
    flameMat.uniforms.uColorMid.value.set(cfg.palette.liquid);
    flameMat.uniforms.uColorCore.value.set(cfg.palette.glow);
    flameMat.uniforms.uColorTip.value.set(cfg.palette.accent);
    flameMat.uniforms.uTurbulence.value = cfg.params.turbulence ?? 0.75;
    flameMat.uniforms.uIntensity.value = cfg.params.intensity ?? 1.0;
    if (goalLevel === null) {
      flameMat.uniforms.uHeight.value = cfg.params.height ?? 0.72;
    }
    emberMat.uniforms.uColorMid.value.set(cfg.palette.liquid);
    emberMat.uniforms.uColorHot.value.set(cfg.palette.glow);
    brassMat.color.set(cfg.palette.accent);
  }
  applyConfig(cfg);

  function setLevel(v) {
    goalLevel = clamp(v, 0.15, 1.0);
    flameMat.uniforms.uHeight.value = 0.28 + goalLevel * 0.72;
  }

  function spawnSpark(power = 0.4) {
    const a = Math.random() * Math.PI * 2;
    const r = Math.random() * 0.42;
    const cHot = new THREE.Color(cfg.palette.glow);
    const cMid = new THREE.Color(cfg.palette.liquid);
    const col = Math.random() > 0.45 ? [cHot.r * 1.6, cHot.g * 1.6, cHot.b * 1.6] : [cMid.r * 1.4, cMid.g * 1.4, cMid.b * 1.4];
    sparks.spawn({
      x: Math.cos(a) * r,
      y: -0.15 + Math.random() * 0.3,
      z: Math.sin(a) * r,
      vx: Math.cos(a) * (0.2 + Math.random() * 0.45) * (0.6 + power),
      vy: (0.9 + Math.random() * 1.4) * (0.75 + power * 0.75),
      vz: Math.sin(a) * (0.2 + Math.random() * 0.45) * (0.6 + power),
      size: 0.4 + Math.random() * 0.75,
      ttl: 0.8 + Math.random() * 1.2,
      color: col,
      alpha: 1.0,
    });
  }

  function donate(_evt, power = 1.0) {
    burstSpring.impulse(3.2 * power);
    const count = Math.round(24 + power * 36);
    for (let i = 0; i < count; i++) {
      spawnSpark(power);
    }
  }

  function update(dt, t) {
    const burst = burstSpring.step(dt);

    flameBox.updateWorldMatrix(true, false);
    flameMat.uniforms.uInvModel.value.copy(flameBox.matrixWorld).invert();
    flameMat.uniforms.uTime.value = t;
    flameMat.uniforms.uBurst.value = burst;
    flameMat.uniforms.uSteps.value = ctx.getRaymarchSteps();

    emberMat.uniforms.uTime.value = t;
    emberMat.uniforms.uBurst.value = burst;

    const flicker = 0.85 + Math.sin(t * 14.3) * 0.08 + Math.cos(t * 23.7) * 0.07;
    studio.setCoreLight(cfg.palette.liquid, (2.6 + burst * 4.2) * flicker);

    const sparkRate = (cfg.params.sparks ?? 0.72) * 24 + burst * 40;
    sparkAccum += dt * sparkRate;
    while (sparkAccum >= 1) {
      sparkAccum -= 1;
      spawnSpark(0.3 + burst * 0.5);
    }

    sparks.step(dt, (i, i3, h, age01, pos, vel, sizes, alphas, seed) => {
      const x = pos[i3];
      const z = pos[i3 + 2];
      const swirl = 1.6 + burst * 2.2;
      pos[i3] += (vel[i3] - z * swirl + Math.sin(t * 6.0 + seed[i]) * 0.25) * h;
      pos[i3 + 1] += vel[i3 + 1] * h;
      pos[i3 + 2] += (vel[i3 + 2] + x * swirl + Math.cos(t * 5.5 + seed[i]) * 0.25) * h;
      vel[i3] *= Math.exp(-h * 0.8);
      vel[i3 + 2] *= Math.exp(-h * 0.8);
      alphas[i] = Math.pow(1.0 - age01, 1.4) * (0.7 + 0.3 * Math.sin(t * 18 + seed[i]));
    });
  }

  function dispose() {
    sparks.dispose();
    root.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) o.material.dispose();
    });
  }

  return { object3d: root, update, donate, setLevel, applyConfig, dispose };
}
