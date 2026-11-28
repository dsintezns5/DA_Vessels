import { clamp } from '../core/format.js';

function hexToRgb(THREE, hex) {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
}

/**
 * 6. ELASTIC JIGGLE SLIME (`slime`)
 * Translucent glossy gel creature with spherical-harmonic (l=2 quadrupole, l=3 trefoil)
 * vertex wobble + volume-preserving squash & stretch, luminous floating inner star core,
 * optional expressive blinking eyes, and ballistic gel splash droplets on donation!
 */
export function createSlimeWidget(ctx, initialCfg) {
  const { THREE, materials, particles, physics, studio } = ctx;
  let cfg = initialCfg;

  const root = new THREE.Group();
  const slimePivot = new THREE.Group();
  root.add(slimePivot);

  // Base organic dome-drop slime mesh (slightly flattened base, plump bouncy cheeks)
  const gelGeo = new THREE.SphereGeometry(0.92, 64, 48);
  const posAttr = gelGeo.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    let x = posAttr.getX(i);
    let y = posAttr.getY(i);
    let z = posAttr.getZ(i);
    const ny = y / 0.92;
    const widen = 1.0 + 0.14 * Math.max(0, -ny) - 0.08 * Math.max(0, ny);
    x *= widen;
    z *= widen;
    if (y < 0) y *= 0.72;
    posAttr.setXYZ(i, x, y, z);
  }
  gelGeo.computeVertexNormals();

  const jiggleUniforms = {
    uSquash: { value: 0 },
    uMode2A: { value: 0 },
    uMode2B: { value: 0 },
    uMode3: { value: 0 },
    uTime: { value: 0 },
    uFlash: { value: 0 },
  };

  // Glossy optical gel physical material with spherical-harmonic vertex deformation!
  const gelMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(cfg.palette.liquid),
    attenuationColor: new THREE.Color(cfg.palette.liquid),
    attenuationDistance: 1.15,
    transmission: 0.84,
    thickness: 1.25,
    ior: 1.44,
    roughness: 0.065,
    metalness: 0.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    iridescence: 0.42,
    iridescenceIOR: 1.32,
    emissive: new THREE.Color(cfg.palette.glow),
    emissiveIntensity: 0.22,
    envMapIntensity: 1.7,
    transparent: false,
  });

  gelMat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, jiggleUniforms);

    shader.vertexShader =
      /* glsl */ `
      uniform float uSquash;
      uniform float uMode2A;
      uniform float uMode2B;
      uniform float uMode3;
      uniform float uTime;
      ` + shader.vertexShader;

    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      /* glsl */ `
      #include <begin_vertex>
      vec3 dir = normalize(transformed + vec3(0.0001));
      // Volume-preserving squash & stretch (y scales by s, xz by 1/sqrt(s))
      float sy = clamp(1.0 + uSquash, 0.58, 1.55);
      float sxz = inversesqrt(sy);
      transformed.y *= sy;
      transformed.xz *= sxz;

      // Spherical harmonic l=2 quadrupole wobble modes
      float y20 = (3.0 * dir.y * dir.y - 1.0) * 0.5;
      float y22 = (dir.x * dir.x - dir.z * dir.z);
      float y21 = dir.x * dir.y;
      // Spherical harmonic l=3 trefoil ripple
      float y3 = (3.0 * dir.x * dir.x * dir.z - dir.z * dir.z * dir.z) * sin(uTime * 10.0);

      float disp = uMode2A * (y22 * 0.22 + y21 * 0.18)
                 + uMode2B * (y20 * 0.16)
                 + uMode3 * (y3 * 0.16);
      transformed += normal * disp;
      `
    );

    shader.fragmentShader =
      `uniform float uFlash;\n` + shader.fragmentShader;

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      /* glsl */ `
      #ifdef OPAQUE
      diffuseColor.a = 1.0;
      #endif
      #ifdef USE_TRANSMISSION
      diffuseColor.a *= material.transmissionAlpha;
      float _nv = clamp(abs(dot(normalize(normal), normalize(vViewPosition))), 0.0, 1.0);
      float _fres = pow(1.0 - _nv, 2.5);
      diffuseColor.a = max(diffuseColor.a, clamp(0.68 + _fres * 0.32, 0.0, 1.0));
      outgoingLight += diffuseColor.rgb * (_fres * 0.45 + uFlash * 0.55);
      #endif
      gl_FragColor = vec4( outgoingLight, diffuseColor.a );
      `
    );
  };
  gelMat.customProgramCacheKey = () => 'da-jiggle-slime-v1';

  const gelMesh = new THREE.Mesh(gelGeo, gelMat);
  gelMesh.renderOrder = 3;
  slimePivot.add(gelMesh);

  // Glowing levitating inner mana core (opaque so optically refracted through the gel!)
  const coreMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(cfg.palette.accent),
    emissive: new THREE.Color(cfg.palette.glow),
    emissiveIntensity: 2.4,
    roughness: 0.15,
    metalness: 0.2,
  });
  const coreMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 1), coreMat);
  coreMesh.position.y = 0.04;
  slimePivot.add(coreMesh);

  // Suspended internal jelly micro-bubbles
  const bubblePearls = [];
  const pearlMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: new THREE.Color(cfg.palette.glow),
    emissiveIntensity: 0.9,
    roughness: 0.1,
  });
  const pearlGeo = new THREE.SphereGeometry(0.045, 10, 10);
  for (let i = 0; i < 9; i++) {
    const m = new THREE.Mesh(pearlGeo, pearlMat);
    const a = (i / 9) * Math.PI * 2;
    const r = 0.34 + (i % 3) * 0.12;
    const basePos = new THREE.Vector3(Math.cos(a) * r, -0.25 + (i % 4) * 0.18, Math.sin(a) * r);
    m.position.copy(basePos);
    m.scale.setScalar(0.55 + (i % 3) * 0.32);
    slimePivot.add(m);
    bubblePearls.push({ mesh: m, basePos, phase: i * 1.13 });
  }

  // Expressive cute glossy eyes (optional toggle in schema)
  const faceGroup = new THREE.Group();
  const eyeMat = new THREE.MeshPhysicalMaterial({
    color: 0x11121c,
    roughness: 0.05,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
  });
  const eyeHighlightMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

  const eyes = [];
  for (const sx of [-1, 1]) {
    const eg = new THREE.Group();
    eg.position.set(sx * 0.27, 0.14, 0.78);
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.095, 16, 16), eyeMat);
    orb.scale.set(0.92, 1.15, 0.65);
    eg.add(orb);

    const glint = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 10), eyeHighlightMat);
    glint.position.set(0.032, 0.04, 0.055);
    eg.add(glint);

    faceGroup.add(eg);
    eyes.push(eg);
  }
  slimePivot.add(faceGroup);

  // Ballistic splash droplets bursting on donation
  const droplets = particles.createParticleField(THREE, {
    maxCount: 70,
    texture: materials.getBubbleTexture(),
    baseSize: 18,
    additive: true,
    renderOrder: 8,
  });
  root.add(droplets.points);

  const jiggle = new physics.MultiModeJiggle();
  const scaleSpring = new physics.Spring1D(1, { stiffness: 60, damping: 8, min: 0.65, max: 1.38 });
  let flashEnergy = 0;
  let blinkTimer = 2.6;
  let blinkProgress = 0;

  function applyConfig(nextCfg) {
    cfg = nextCfg;
    gelMat.color.set(cfg.palette.liquid);
    gelMat.attenuationColor.set(cfg.palette.liquid);
    gelMat.emissive.set(cfg.palette.glow);
    coreMat.color.set(cfg.palette.accent);
    coreMat.emissive.set(cfg.palette.glow);
    pearlMat.emissive.set(cfg.palette.glow);
    jiggle.setElasticity(cfg.params.elasticity ?? 0.78);
    faceGroup.visible = cfg.params.eyes !== false;
    const baseSize = 0.78 + (cfg.params.size ?? 0.5) * 0.44;
    scaleSpring.setTarget(baseSize);
  }
  applyConfig(cfg);

  function setLevel(v) {
    scaleSpring.setTarget(0.72 + clamp(v, 0, 1) * 0.52);
  }

  function donate(_evt, power = 1.0) {
    jiggle.impulse(power * (0.7 + (cfg.params.elasticity ?? 0.78) * 0.55));
    flashEnergy = clamp(flashEnergy + 0.9 + power * 0.55, 0, 1.8);

    const liqRgb = hexToRgb(THREE, cfg.palette.liquid);
    const glowRgb = hexToRgb(THREE, cfg.palette.glow);
    const count = Math.round(14 + power * 22);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = (0.8 + Math.random() * 1.4) * (0.7 + power * 0.5);
      droplets.spawn({
        x: Math.cos(a) * 0.45,
        y: 0.1 + Math.random() * 0.4,
        z: Math.sin(a) * 0.45,
        vx: Math.cos(a) * spd,
        vy: 1.2 + Math.random() * 1.6 * power,
        vz: Math.sin(a) * spd,
        size: 0.6 + Math.random() * 1.0,
        ttl: 0.75 + Math.random() * 0.65,
        color: Math.random() > 0.4 ? glowRgb : liqRgb,
        alpha: 0.95,
      });
    }
  }

  function update(dt, t) {
    const idle = cfg.behavior.idle !== false;
    flashEnergy *= Math.exp(-dt * 2.0);
    jiggle.step(dt, idle, t);
    const sc = scaleSpring.step(dt);

    jiggleUniforms.uSquash.value = jiggle.squash.value;
    jiggleUniforms.uMode2A.value = jiggle.mode2A.value;
    jiggleUniforms.uMode2B.value = jiggle.mode2B.value;
    jiggleUniforms.uMode3.value = jiggle.mode3.value;
    jiggleUniforms.uTime.value = t;
    jiggleUniforms.uFlash.value = clamp(flashEnergy, 0, 1.4);

    slimePivot.position.y = -0.14 + Math.max(0, jiggle.hop.value) * 0.55 + (idle ? Math.sin(t * 2.2) * 0.04 : 0);
    slimePivot.scale.setScalar(sc);

    coreMesh.rotation.y = t * 1.3;
    coreMesh.rotation.x = t * 0.8;
    coreMesh.position.y = 0.05 - jiggle.squash.value * 0.25;
    const coreScale = 0.92 + flashEnergy * 0.35 + Math.sin(t * 3.0) * 0.06;
    coreMesh.scale.setScalar(coreScale);
    coreMat.emissiveIntensity = 2.0 + flashEnergy * 3.2;

    for (const p of bubblePearls) {
      p.mesh.position.set(
        p.basePos.x + Math.sin(t * 1.9 + p.phase) * 0.04,
        p.basePos.y + Math.cos(t * 2.3 + p.phase) * 0.05 + jiggle.squash.value * 0.18,
        p.basePos.z + Math.cos(t * 1.7 + p.phase) * 0.04
      );
    }

    blinkTimer -= dt;
    if (blinkTimer <= 0) {
      blinkProgress = 1.0;
      blinkTimer = 2.4 + Math.random() * 3.2;
    }
    if (blinkProgress > 0) blinkProgress = Math.max(0, blinkProgress - dt * 6.5);
    const eyeScaleY = blinkProgress > 0 ? Math.max(0.12, Math.abs(blinkProgress - 0.5) * 2.0) : 1.0;

    faceGroup.position.y = jiggle.squash.value * 0.28;
    faceGroup.rotation.z = jiggle.mode2A.value * 0.35;
    for (const e of eyes) {
      e.scale.set(1, eyeScaleY, 1);
    }

    studio.setCoreLight(cfg.palette.glow, 2.0 + flashEnergy * 2.8);

    droplets.step(dt, (i, i3, h, age01, pos, vel, sizes, alphas) => {
      vel[i3 + 1] -= 4.2 * h;
      pos[i3] += vel[i3] * h;
      pos[i3 + 1] += vel[i3 + 1] * h;
      pos[i3 + 2] += vel[i3 + 2] * h;
      alphas[i] = 1.0 - age01 * age01;
    });
  }

  function dispose() {
    droplets.dispose();
    root.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) o.material.dispose();
    });
  }

  return { object3d: root, update, donate, setLevel, applyConfig, dispose };
}
