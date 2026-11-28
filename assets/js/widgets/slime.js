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

  // Expressive cute glossy eyes + rosy cheeks riding ON the exact deformed gel surface!
  function buildSurfaceAnchor(yaw, pitch) {
    const r = 0.92;
    let x = r * Math.cos(pitch) * Math.sin(yaw);
    let y = r * Math.sin(pitch);
    let z = r * Math.cos(pitch) * Math.cos(yaw);
    const ny = y / r;
    const widen = 1.0 + 0.14 * Math.max(0, -ny) - 0.08 * Math.max(0, ny);
    x *= widen;
    z *= widen;
    if (y < 0) y *= 0.72;
    const basePos = new THREE.Vector3(x, y, z);
    const baseNormal = new THREE.Vector3(x, y < 0 ? y / 0.72 : y, z).normalize();
    return { basePos, baseNormal, yaw, pitch };
  }

  function evalDeformedSurface(anchor, targetVec, uSquash, uMode2A, uMode2B, uMode3, uTime, offsetOut = 0.05) {
    const bp = anchor.basePos;
    const bn = anchor.baseNormal;
    const len = Math.hypot(bp.x, bp.y, bp.z) + 0.0001;
    const dx = bp.x / len;
    const dy = bp.y / len;
    const dz = bp.z / len;

    const sy = clamp(1.0 + uSquash, 0.58, 1.55);
    const sxz = 1.0 / Math.sqrt(sy);

    const y20 = (3.0 * dy * dy - 1.0) * 0.5;
    const y22 = dx * dx - dz * dz;
    const y21 = dx * dy;
    const y3 = (3.0 * dx * dx * dz - dz * dz * dz) * Math.sin(uTime * 10.0);

    const disp = uMode2A * (y22 * 0.22 + y21 * 0.18)
               + uMode2B * (y20 * 0.16)
               + uMode3 * (y3 * 0.16);

    const push = disp + offsetOut;
    targetVec.set(
      bp.x * sxz + bn.x * push,
      bp.y * sy + bn.y * push,
      bp.z * sxz + bn.z * push
    );
  }

  const faceGroup = new THREE.Group();
  const eyeMat = new THREE.MeshPhysicalMaterial({
    color: 0x0e101c,
    roughness: 0.04,
    metalness: 0.05,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    envMapIntensity: 1.8,
  });
  const eyeHighlightMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const cheekMat = new THREE.MeshStandardMaterial({
    color: 0xff7aa8,
    emissive: 0xff5c97,
    emissiveIntensity: 0.55,
    roughness: 0.4,
    metalness: 0.0,
  });

  const eyes = [];
  const cheeks = [];
  for (const sx of [-1, 1]) {
    const eyeAnchor = buildSurfaceAnchor(sx * 0.34, 0.14);
    const eg = new THREE.Group();
    eg.rotation.set(-0.14, sx * 0.32, 0);

    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.145, 22, 20), eyeMat);
    orb.scale.set(0.94, 1.12, 0.56);
    orb.renderOrder = 5;
    eg.add(orb);

    const glintsGroup = new THREE.Group();
    const glintMain = new THREE.Mesh(new THREE.SphereGeometry(0.046, 12, 12), eyeHighlightMat);
    glintMain.position.set(0.042, 0.052, 0.068);
    glintMain.scale.set(1.0, 1.15, 0.55);
    glintsGroup.add(glintMain);

    const glintSub = new THREE.Mesh(new THREE.SphereGeometry(0.021, 10, 10), eyeHighlightMat);
    glintSub.position.set(-0.036, -0.048, 0.070);
    glintSub.scale.set(1.0, 1.0, 0.55);
    glintsGroup.add(glintSub);

    eg.add(glintsGroup);
    faceGroup.add(eg);
    eyes.push({ group: eg, glints: glintsGroup, anchor: eyeAnchor, sx });

    // Soft cute rosy cheek right below & outside each eye
    const cheekAnchor = buildSurfaceAnchor(sx * 0.54, -0.05);
    const cheekMesh = new THREE.Mesh(new THREE.SphereGeometry(0.088, 14, 12), cheekMat);
    cheekMesh.scale.set(1.28, 0.62, 0.34);
    cheekMesh.rotation.set(0.04, sx * 0.52, -sx * 0.08);
    cheekMesh.renderOrder = 5;
    faceGroup.add(cheekMesh);
    cheeks.push({ mesh: cheekMesh, anchor: cheekAnchor });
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

    // Smooth natural blinking (~0.18s duration every 2.8–5.5s)
    blinkTimer -= dt;
    if (blinkTimer <= 0) {
      blinkProgress = 1.0;
      blinkTimer = 2.8 + Math.random() * 2.8;
    }
    if (blinkProgress > 0) blinkProgress = Math.max(0, blinkProgress - dt * 5.6);
    const blinkAmt = blinkProgress > 0 ? Math.sin(blinkProgress * Math.PI) : 0;
    const eyeScaleY = 1.0 - blinkAmt * 0.82;
    const eyeScaleX = 1.0 + blinkAmt * 0.16;
    const glintVis = clamp(1.0 - blinkAmt * 1.45, 0.001, 1.0);

    // Track exact deformed outer gel surface so eyes & cheeks NEVER sink or clip inside!
    const uSq = jiggle.squash.value;
    const uM2A = jiggle.mode2A.value;
    const uM2B = jiggle.mode2B.value;
    const uM3 = jiggle.mode3.value;

    for (const e of eyes) {
      evalDeformedSurface(e.anchor, e.group.position, uSq, uM2A, uM2B, uM3, t, 0.056);
      e.group.rotation.set(-0.14 - uSq * 0.18, e.sx * 0.32, uM2A * 0.25);
      e.group.scale.set(eyeScaleX, eyeScaleY, 1.0);
      e.glints.scale.setScalar(glintVis);
    }
    for (const c of cheeks) {
      evalDeformedSurface(c.anchor, c.mesh.position, uSq, uM2A, uM2B, uM3, t, 0.032);
    }
    cheekMat.emissiveIntensity = 0.45 + flashEnergy * 0.85;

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
