import { VESSEL_PROFILES, buildLathePoints } from '../gfx/profiles.js';
import { clamp } from '../core/format.js';

/**
 * 10. ALCHEMIST'S BUBBLING CAULDRON (`cauldron`)
 * Textured hammered cast-iron cauldron with heavy rim, brass side handle rings,
 * glowing enchanted rune band, flickering hearth embers beneath, animated boiling
 * luminescent brew surface with swelling 3D foam bubbles, magic mist & erupting sparks!
 */
export function createCauldronWidget(ctx, initialCfg) {
  const { THREE, materials, particles, physics, studio } = ctx;
  const profile = VESSEL_PROFILES.cauldron;
  let cfg = initialCfg;

  const root = new THREE.Group();
  root.position.y = 0.12;
  const potPivot = new THREE.Group();
  root.add(potPivot);

  // Cast-iron cauldron outer body.
  // `rim` turns the open, zero-thickness lathe into a closed solid: the mouth rolls
  // over into a real lip and comes back down as an inner wall. Without it the profile
  // ended on a raw ring at r ≈ 1.03 with no top face and no inside, so from the
  // default camera the far half of the rim was back-facing and culled (a torn edge
  // along the mouth) and the light "handle rings" were drawn on top of a hole.
  const outerPts = buildLathePoints(THREE, profile, {
    yMin: profile.yMin,
    yMax: profile.yMax,
    wallOffset: 0,
    segments: 56,
    closeBottom: true,
    rim: { inset: profile.wall },
  });
  const ironMat = materials.createCastIronMaterial('#232630');
  const potMesh = new THREE.Mesh(new THREE.LatheGeometry(outerPts, 56), ironMat);
  potPivot.add(potMesh);

  // Heavy rolled iron cauldron rim lip
  const rimTorus = new THREE.Mesh(new THREE.TorusGeometry(0.84, 0.075, 16, 56), ironMat);
  rimTorus.rotation.x = Math.PI / 2;
  rimTorus.position.y = 0.46;
  potPivot.add(rimTorus);

  // 3 stout cast-iron tripod feet
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + Math.PI / 6;
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.07, 0.34, 14), ironMat);
    leg.position.set(Math.cos(a) * 0.56, -0.94, Math.sin(a) * 0.56);
    leg.rotation.z = -Math.cos(a) * 0.25;
    leg.rotation.x = Math.sin(a) * 0.25;
    potPivot.add(leg);
  }

  // Twin brass side handle rings
  const brassMat = materials.createBrassMaterial(cfg.palette.accent, 0.3);
  for (const sx of [-1, 1]) {
    const bracket = new THREE.Mesh(new THREE.SphereGeometry(0.085, 14, 14), ironMat);
    bracket.position.set(sx * 0.97, 0.08, 0);
    potPivot.add(bracket);

    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.028, 12, 28), brassMat);
    ring.position.set(sx * 1.04, -0.02, 0);
    ring.rotation.y = Math.PI / 2;
    ring.rotation.x = sx * 0.2;
    potPivot.add(ring);
  }

  // Glowing arcane rune band encircling the cauldron belly
  const runeMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    uniforms: {
      uTime: { value: 0 },
      uSurge: { value: 0 },
      uColor: { value: new THREE.Color(cfg.palette.glow) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uSurge;
      uniform vec3 uColor;
      varying vec2 vUv;

      void main() {
        float x = fract(vUv.x * 14.0);
        float y = vUv.y;
        // Stylized geometric rune strokes
        float vBar = smoothstep(0.12, 0.04, abs(x - 0.5)) * smoothstep(0.12, 0.24, y) * smoothstep(0.88, 0.76, y);
        float diag = smoothstep(0.1, 0.03, abs((x - 0.5) - (y - 0.5) * 0.75)) * smoothstep(0.2, 0.3, y) * smoothstep(0.8, 0.7, y);
        float ringBorder = smoothstep(0.09, 0.02, abs(y - 0.14)) + smoothstep(0.09, 0.02, abs(y - 0.86));
        float glyph = clamp(max(max(vBar, diag), ringBorder * 0.45), 0.0, 1.0);
        float pulse = 0.65 + 0.35 * sin(uTime * 2.8 + vUv.x * 18.84) + uSurge * 1.6;
        float a = glyph * clamp(0.75 + uSurge * 0.25, 0.0, 1.0);
        if (a < 0.03) discard;
        gl_FragColor = vec4(uColor * (1.8 * pulse), a);
      }
    `,
  });
  const runeBand = new THREE.Mesh(new THREE.CylinderGeometry(0.995, 1.015, 0.26, 48, 1, true), runeMat);
  runeBand.position.y = -0.14;
  potPivot.add(runeBand);

  // Glowing hearth embers beneath the cauldron
  const hearthMat = new THREE.MeshStandardMaterial({
    color: 0xff6b2c,
    emissive: 0xff5a1f,
    emissiveIntensity: 2.2,
    roughness: 0.6,
  });
  const hearthCoals = new THREE.Mesh(new THREE.SphereGeometry(0.55, 20, 12), hearthMat);
  hearthCoals.scale.set(1.0, 0.24, 1.0);
  hearthCoals.position.y = -1.06;
  root.add(hearthCoals);

  // Boiling luminescent brew surface shader seated inside cauldron mouth
  const brewMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uBoil: { value: 0.7 },
      uSurge: { value: 0 },
      uColorDeep: { value: new THREE.Color(cfg.palette.liquid) },
      uColorGlow: { value: new THREE.Color(cfg.palette.glow) },
      uColorAccent: { value: new THREE.Color(cfg.palette.accent) },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uBoil;
      uniform float uSurge;
      varying vec2 vPosXZ;
      varying float vElev;

      void main() {
        vec3 p = position;
        float r = length(p.xz);
        float edge = clamp(1.0 - r / 0.80, 0.0, 1.0);
        float wave = sin(p.x * 7.5 + uTime * 3.4) * cos(p.z * 7.2 - uTime * 2.9) * 0.032;
        float boilDom = sin(r * 13.0 - uTime * (4.5 + uSurge * 3.5)) * 0.025;
        float bump = (wave + boilDom) * (0.4 + uBoil * 0.85 + uSurge * 1.4) * edge;
        p.y += bump + uSurge * 0.14 * edge;
        vPosXZ = p.xz;
        vElev = bump;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uBoil;
      uniform float uSurge;
      uniform vec3 uColorDeep;
      uniform vec3 uColorGlow;
      uniform vec3 uColorAccent;
      varying vec2 vPosXZ;
      varying float vElev;

      void main() {
        float r = length(vPosXZ) / 0.80;
        float a = atan(vPosXZ.y, vPosXZ.x);
        // Swirling boiling potion rings & hot foam pockets
        float swirl = sin(r * 10.0 - uTime * 2.6 + sin(a * 3.0 + uTime * 1.4)) * 0.5 + 0.5;
        float cells = sin(vPosXZ.x * 15.0 + uTime * 2.2) * sin(vPosXZ.y * 15.0 - uTime * 2.5) * 0.5 + 0.5;
        float foam = smoothstep(0.62, 0.92, swirl * 0.6 + cells * 0.55 + uSurge * 0.3);

        vec3 base = mix(uColorDeep * 0.9, uColorGlow * 1.45, swirl * 0.65 + (1.0 - r) * 0.35);
        base = mix(base, mix(uColorGlow, uColorAccent, 0.45) * 2.2, foam * (0.55 + uBoil * 0.45));
        base += uColorAccent * smoothstep(0.75, 1.0, r) * 0.4;
        base += uColorGlow * uSurge * 1.1;
        gl_FragColor = vec4(base, 1.0);
      }
    `,
  });
  const brewGeo = new THREE.CircleGeometry(0.79, 48);
  brewGeo.rotateX(-Math.PI / 2);
  const brewMesh = new THREE.Mesh(brewGeo, brewMat);
  brewMesh.position.y = 0.36;
  potPivot.add(brewMesh);

  // 14 animated 3D swelling & popping cauldron bubbles on the brew surface!
  const bubbleMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(cfg.palette.glow),
    emissive: new THREE.Color(cfg.palette.liquid),
    emissiveIntensity: 0.75,
    roughness: 0.06,
    metalness: 0.0,
    clearcoat: 1.0,
    iridescence: 0.85,
  });
  const bubbleGeo = new THREE.SphereGeometry(0.11, 16, 16);
  const surfaceBubbles = [];
  for (let i = 0; i < 14; i++) {
    const m = new THREE.Mesh(bubbleGeo, bubbleMat);
    potPivot.add(m);
    const ang = Math.random() * Math.PI * 2;
    const rad = Math.sqrt(Math.random()) * 0.62;
    surfaceBubbles.push({
      mesh: m,
      x: Math.cos(ang) * rad,
      z: Math.sin(ang) * rad,
      phase: Math.random(),
      speed: 0.35 + Math.random() * 0.45,
      maxScale: 0.45 + Math.random() * 0.9,
    });
  }

  // Rising luminous mist / magic steam wisps
  const steam = particles.createParticleField(THREE, {
    maxCount: 70,
    texture: materials.getBokehTexture(),
    baseSize: 42,
    additive: true,
    renderOrder: 7,
  });
  root.add(steam.points);

  // Erupting glowing arcane sparks & foam droplets
  const sparks = particles.createParticleField(THREE, {
    maxCount: 95,
    texture: materials.getStarTexture(),
    baseSize: 16,
    additive: true,
    renderOrder: 9,
  });
  root.add(sparks.points);

  const surgeSpring = new physics.Spring1D(0, { stiffness: 65, damping: 5.5, min: 0, max: 1.6 });
  const wobbleSpring = new physics.Spring1D(0, { stiffness: 120, damping: 6.5 });
  let steamAccum = 0;
  let sparkAccum = 0;
  let goalCharge = 0.5;

  function applyConfig(nextCfg) {
    cfg = nextCfg;
    brewMat.uniforms.uColorDeep.value.set(cfg.palette.liquid);
    brewMat.uniforms.uColorGlow.value.set(cfg.palette.glow);
    brewMat.uniforms.uColorAccent.value.set(cfg.palette.accent);
    brewMat.uniforms.uBoil.value = cfg.params.boil ?? 0.72;
    bubbleMat.color.set(cfg.palette.glow);
    bubbleMat.emissive.set(cfg.palette.liquid);
    runeMat.uniforms.uColor.value.set(cfg.palette.glow);
    brassMat.color.set(cfg.palette.accent);
  }
  applyConfig(cfg);

  function setLevel(v) {
    goalCharge = clamp(v, 0.1, 1.0);
    brewMesh.position.y = 0.16 + goalCharge * 0.25;
  }

  function spawnSpark(power = 0.5) {
    const a = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * 0.62;
    const c1 = new THREE.Color(cfg.palette.glow);
    const c2 = new THREE.Color(cfg.palette.accent);
    const col = Math.random() > 0.45 ? [c1.r * 1.5, c1.g * 1.5, c1.b * 1.5] : [c2.r * 1.6, c2.g * 1.6, c2.b * 1.6];
    sparks.spawn({
      x: Math.cos(a) * r,
      y: brewMesh.position.y + 0.06,
      z: Math.sin(a) * r,
      vx: Math.cos(a) * (0.25 + Math.random() * 0.55) * power,
      vy: (0.85 + Math.random() * 1.35) * (0.7 + power * 0.65),
      vz: Math.sin(a) * (0.25 + Math.random() * 0.55) * power,
      size: 0.5 + Math.random() * 0.85,
      ttl: 0.9 + Math.random() * 0.9,
      color: col,
      alpha: 1.0,
    });
  }

  function donate(_evt, power = 1.0) {
    surgeSpring.impulse(3.5 * power);
    wobbleSpring.impulse((Math.random() > 0.5 ? 1 : -1) * 2.4 * power);
    const count = Math.round(20 + power * 30);
    for (let i = 0; i < count; i++) {
      spawnSpark(power);
    }
  }

  function update(dt, t) {
    const surge = surgeSpring.step(dt);
    const wob = wobbleSpring.step(dt);
    const boil = cfg.params.boil ?? 0.72;

    potPivot.rotation.z = wob * 0.08;
    const popScale = 1.0 + surge * 0.05;
    potPivot.scale.set(popScale, 1.0 + surge * 0.06, popScale);

    brewMat.uniforms.uTime.value = t;
    brewMat.uniforms.uSurge.value = surge;
    runeMat.uniforms.uTime.value = t;
    runeMat.uniforms.uSurge.value = surge;

    const flicker = 0.85 + Math.sin(t * 11.2) * 0.15;
    hearthMat.emissiveIntensity = (2.0 + surge * 2.8) * flicker;
    studio.setCoreLight(cfg.palette.glow, 2.1 + surge * 3.0);

    // Animate 3D boiling foam bubbles swelling & popping on the brew surface
    for (const b of surfaceBubbles) {
      b.phase += dt * b.speed * (0.65 + boil * 0.9 + surge * 2.2);
      if (b.phase >= 1.0) {
        b.phase -= 1.0;
        const a = Math.random() * Math.PI * 2;
        const r = Math.sqrt(Math.random()) * 0.64;
        b.x = Math.cos(a) * r;
        b.z = Math.sin(a) * r;
      }
      // Smoothly swell then rapidly pop at phase > 0.88
      const swell = b.phase < 0.88 ? Math.sin((b.phase / 0.88) * Math.PI * 0.5) : Math.max(0, 1.0 - (b.phase - 0.88) / 0.12);
      const s = b.maxScale * swell * (0.85 + surge * 0.45);
      b.mesh.scale.set(s, s * 0.92, s);
      b.mesh.position.set(b.x, brewMesh.position.y + 0.02 + swell * (0.08 + surge * 0.14), b.z);
    }

    // Rising magic mist wisps
    const mistRate = (cfg.params.steam ?? 0.7) * 10 + surge * 14;
    steamAccum += dt * mistRate;
    while (steamAccum >= 1) {
      steamAccum -= 1;
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * 0.52;
      const cGlow = new THREE.Color(cfg.palette.glow);
      steam.spawn({
        x: Math.cos(a) * r,
        y: brewMesh.position.y + 0.12,
        z: Math.sin(a) * r,
        vx: (Math.random() - 0.5) * 0.14,
        vy: 0.42 + Math.random() * 0.35 + surge * 0.45,
        vz: (Math.random() - 0.5) * 0.14,
        size: 0.85 + Math.random() * 1.1,
        ttl: 1.4 + Math.random() * 1.0,
        color: [cGlow.r * 0.75, cGlow.g * 0.75, cGlow.b * 0.75],
        alpha: 0.34,
      });
    }

    steam.step(dt, (i, i3, h, age01, pos, vel, sizes, alphas, seed) => {
      pos[i3] += (vel[i3] + Math.sin(t * 2.2 + seed[i]) * 0.14) * h;
      pos[i3 + 1] += vel[i3 + 1] * h;
      pos[i3 + 2] += (vel[i3 + 2] + Math.cos(t * 1.9 + seed[i]) * 0.14) * h;
      sizes[i] += h * 0.65;
      alphas[i] = Math.sin(age01 * Math.PI) * 0.32;
    });

    // Ambient bubbling sparks
    sparkAccum += dt * (4 + boil * 8 + surge * 22);
    while (sparkAccum >= 1) {
      sparkAccum -= 1;
      spawnSpark(0.45 + surge * 0.6);
    }

    sparks.step(dt, (i, i3, h, age01, pos, vel, sizes, alphas, seed) => {
      pos[i3] += vel[i3] * h;
      pos[i3 + 1] += vel[i3 + 1] * h;
      pos[i3 + 2] += vel[i3 + 2] * h;
      vel[i3 + 1] -= 0.45 * h;
      alphas[i] = Math.sin(age01 * Math.PI) * (0.75 + 0.25 * Math.sin(t * 14 + seed[i]));
    });
  }

  function dispose() {
    steam.dispose();
    sparks.dispose();
    root.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) o.material.dispose();
    });
  }

  return { object3d: root, update, donate, setLevel, applyConfig, dispose };
}
