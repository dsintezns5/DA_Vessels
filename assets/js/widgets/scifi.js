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
 * 1. PLASMA GLOBE — Tesla glass sphere with 18 opaque 3D lightning tendrils
 * ========================================================================== */
export function createPlasmaWidget(ctx, initialCfg) {
  const { THREE, materials, particles, physics, studio } = ctx;
  let cfg = initialCfg;

  const root = new THREE.Group();
  root.position.y = -0.05;
  const pivot = new THREE.Group();
  root.add(pivot);

  // Sculpted dark metallic Tesla base
  const basePts = [
    new THREE.Vector2(0.0, -1.26),
    new THREE.Vector2(0.76, -1.26),
    new THREE.Vector2(0.78, -1.16),
    new THREE.Vector2(0.68, -0.96),
    new THREE.Vector2(0.56, -0.74),
    new THREE.Vector2(0.46, -0.66),
    new THREE.Vector2(0.0, -0.66),
  ];
  const baseMat = new THREE.MeshStandardMaterial({
    color: 0x161926,
    roughness: 0.34,
    metalness: 0.78,
  });
  const baseMesh = new THREE.Mesh(new THREE.LatheGeometry(basePts, 48), baseMat);
  pivot.add(baseMesh);

  const neonTrimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(cfg.palette.accent),
    emissive: new THREE.Color(cfg.palette.accent),
    emissiveIntensity: 1.15,
    roughness: 0.25,
    metalness: 0.5,
  });
  const trimRing = new THREE.Mesh(new THREE.TorusGeometry(0.57, 0.024, 14, 48), neonTrimMat);
  trimRing.rotation.x = Math.PI / 2;
  trimRing.position.y = -0.73;
  pivot.add(trimRing);

  const lowerTrim = new THREE.Mesh(new THREE.TorusGeometry(0.76, 0.02, 12, 48), neonTrimMat);
  lowerTrim.rotation.x = Math.PI / 2;
  lowerTrim.position.y = -1.21;
  pivot.add(lowerTrim);

  // Inner Tesla stem + central glowing electrode
  const sphereCenterY = 0.24;
  const globeRadius = 0.96;
  const innerRadius = 0.89;

  const stemMat = new THREE.MeshStandardMaterial({
    color: 0x202638,
    roughness: 0.35,
    metalness: 0.85,
  });
  const stemMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.14, 0.95, 24), stemMat);
  stemMesh.position.y = -0.22;
  pivot.add(stemMesh);

  const electrodeMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(cfg.palette.glow),
    emissive: new THREE.Color(cfg.palette.liquid),
    emissiveIntensity: 1.9,
    roughness: 0.18,
    metalness: 0.3,
    transparent: false,
  });
  const electrode = new THREE.Mesh(new THREE.SphereGeometry(0.21, 32, 24), electrodeMat);
  electrode.position.y = sphereCenterY;
  pivot.add(electrode);

  // 18 animated jagged 3D plasma tendrils built as opaque InstancedMesh segments
  // (transparent: false ensures every lightning bolt refracts brightly INSIDE the optical glass!)
  const MAX_ARCS = 18;
  const SEGS_PER_ARC = 10;
  const TOTAL_SEGS = MAX_ARCS * SEGS_PER_ARC;

  const segGeo = new THREE.CylinderGeometry(0.015, 0.015, 1.0, 6, 1, false);
  const segMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: new THREE.Color(cfg.palette.liquid),
    emissiveIntensity: 2.35,
    roughness: 0.2,
    metalness: 0.0,
    transparent: false,
  });
  const arcInst = new THREE.InstancedMesh(segGeo, segMat, TOTAL_SEGS);
  arcInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  pivot.add(arcInst);

  // Contact glow nodes on inner glass wall where each plasma bolt touches
  const nodeGeo = new THREE.SphereGeometry(0.052, 12, 10);
  const nodeMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: new THREE.Color(cfg.palette.accent),
    emissiveIntensity: 2.5,
    roughness: 0.15,
    transparent: false,
  });
  const nodeInst = new THREE.InstancedMesh(nodeGeo, nodeMat, MAX_ARCS);
  nodeInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  pivot.add(nodeInst);

  const arcSeeds = [];
  for (let a = 0; a < MAX_ARCS; a++) {
    const phi = Math.acos(clamp(1 - (2 * (a + 0.5)) / MAX_ARCS * 0.82, -0.55, 0.96));
    const theta = a * 2.3999632 + Math.random() * 0.4;
    arcSeeds.push({
      theta,
      phi,
      dTheta: (Math.random() - 0.5) * 0.85,
      dPhi: (Math.random() - 0.5) * 0.45,
      phase: Math.random() * 60,
      wiggleFreq: 6.5 + Math.random() * 6.0,
    });
  }

  // Optical glass outer dome
  const glassMat = materials.createOpticalGlassMaterial({
    color: cfg.palette.glass,
    transmission: 0.94,
    ior: 1.48,
    thickness: 0.32,
    roughness: 0.03,
    dispersion: 0.25,
    clearcoat: 1.0,
    attenuationDistance: 4.5,
  });
  const glassSphere = new THREE.Mesh(new THREE.SphereGeometry(globeRadius, 56, 42), glassMat);
  glassSphere.position.y = sphereCenterY;
  glassSphere.renderOrder = 4;
  pivot.add(glassSphere);

  // External electric sparks burst on donations
  const sparks = particles.createParticleField(THREE, {
    maxCount: 110,
    texture: materials.getStarTexture(),
    baseSize: 18,
    additive: true,
    renderOrder: 8,
  });
  pivot.add(sparks.points);

  const chargeSpring = new physics.Spring1D(0.55, { stiffness: 36, damping: 6.5, min: 0.08, max: 1.0 });
  let surgeEnergy = 0;
  let goalLevel = null;

  const dummy = new THREE.Object3D();
  const upVec = new THREE.Vector3(0, 1, 0);
  const pPrev = new THREE.Vector3();
  const pCurr = new THREE.Vector3();
  const segDir = new THREE.Vector3();
  const segMid = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const tmpColor = new THREE.Color();
  const cCore = new THREE.Color();
  const cTip = new THREE.Color();

  function recolorArcs() {
    cCore.set(cfg.palette.glow);
    cTip.set(cfg.palette.accent);
    for (let a = 0; a < MAX_ARCS; a++) {
      for (let s = 0; s < SEGS_PER_ARC; s++) {
        const u = s / (SEGS_PER_ARC - 1);
        tmpColor.copy(cCore).lerp(cTip, u * 0.72);
        arcInst.setColorAt(a * SEGS_PER_ARC + s, tmpColor);
      }
      nodeInst.setColorAt(a, cTip);
    }
    if (arcInst.instanceColor) arcInst.instanceColor.needsUpdate = true;
    if (nodeInst.instanceColor) nodeInst.instanceColor.needsUpdate = true;
  }

  function applyConfig(nextCfg) {
    cfg = nextCfg;
    glassMat.color.set(cfg.palette.glass);
    glassMat.attenuationColor.set(cfg.palette.glass);
    electrodeMat.color.set(cfg.palette.glow);
    electrodeMat.emissive.set(cfg.palette.liquid);
    segMat.emissive.set(cfg.palette.liquid);
    nodeMat.emissive.set(cfg.palette.accent);
    neonTrimMat.color.set(cfg.palette.accent);
    neonTrimMat.emissive.set(cfg.palette.accent);
    recolorArcs();
    if (goalLevel === null) {
      chargeSpring.setTarget(cfg.params.arcs ?? 0.65);
    }
  }
  applyConfig(cfg);

  function setLevel(v) {
    goalLevel = clamp(v, 0.08, 1.0);
    chargeSpring.setTarget(goalLevel);
  }

  function donate(_evt, power = 1.0) {
    surgeEnergy = clamp(surgeEnergy + 0.95 + power * 0.65, 0, 2.0);
    const glowRgb = hexToRgbArray(THREE, cfg.palette.glow);
    const accRgb = hexToRgbArray(THREE, cfg.palette.accent);
    const count = Math.round(24 + power * 28);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const el = (Math.random() - 0.35) * Math.PI;
      const r = globeRadius + 0.04;
      const dx = Math.cos(el) * Math.cos(a);
      const dy = Math.sin(el);
      const dz = Math.cos(el) * Math.sin(a);
      sparks.spawn({
        x: dx * r,
        y: sphereCenterY + dy * r,
        z: dz * r,
        vx: dx * (0.9 + Math.random() * 1.6),
        vy: dy * (0.9 + Math.random() * 1.6) + 0.35,
        vz: dz * (0.9 + Math.random() * 1.6),
        size: 0.55 + Math.random() * 1.0,
        ttl: 0.65 + Math.random() * 0.7,
        color: Math.random() > 0.45 ? accRgb : glowRgb,
        alpha: 1.0,
      });
    }
  }

  function update(dt, t) {
    const idle = cfg.behavior.idle !== false;
    const voltage = cfg.params.voltage ?? 0.8;
    const chaos = cfg.params.chaos ?? 0.65;

    surgeEnergy *= Math.exp(-dt * 2.1);
    const charge = chargeSpring.step(dt);
    const activeArcs = Math.max(
      3,
      Math.min(MAX_ARCS, Math.round(4 + charge * (MAX_ARCS - 4) + surgeEnergy * 5))
    );

    const speed = (idle ? 1.0 : 0.15) * (0.55 + chaos * 1.2 + surgeEnergy * 1.6);
    const flicker = 0.85 + 0.3 * Math.sin(t * 28.0) + surgeEnergy * 0.9;

    electrode.scale.setScalar(1.0 + Math.sin(t * 9.0) * 0.03 + surgeEnergy * 0.12);
    electrodeMat.emissiveIntensity = (1.5 + voltage * 1.1) * flicker;
    segMat.emissiveIntensity = (1.9 + voltage * 1.3 + surgeEnergy * 1.5);
    nodeMat.emissiveIntensity = (2.1 + voltage * 1.2 + surgeEnergy * 1.8);

    const tScaled = t * speed;

    for (let a = 0; a < MAX_ARCS; a++) {
      const s = arcSeeds[a];
      const active = a < activeArcs;
      if (!active) {
        dummy.position.set(0, sphereCenterY, 0);
        dummy.scale.setScalar(0.0001);
        dummy.updateMatrix();
        nodeInst.setMatrixAt(a, dummy.matrix);
        for (let k = 0; k < SEGS_PER_ARC; k++) {
          arcInst.setMatrixAt(a * SEGS_PER_ARC + k, dummy.matrix);
        }
        continue;
      }

      const th = s.theta + tScaled * s.dTheta + Math.sin(tScaled * 0.9 + s.phase) * 0.48;
      const ph = clamp(s.phi + Math.sin(tScaled * 0.7 + s.phase * 1.3) * 0.32, 0.18, 2.22);
      const dirX = Math.sin(ph) * Math.cos(th);
      const dirY = Math.cos(ph);
      const dirZ = Math.sin(ph) * Math.sin(th);

      // Orthonormal tangent basis for jagged bolt offsets
      const perp1X = -dirZ;
      const perp1Z = dirX;
      const p1Len = Math.hypot(perp1X, perp1Z) || 1;
      const uX = perp1X / p1Len;
      const uZ = perp1Z / p1Len;
      const vX = dirY * uZ;
      const vY = dirZ * uX - dirX * uZ;
      const vZ = -dirY * uX;

      pPrev.set(dirX * 0.18, sphereCenterY + dirY * 0.18, dirZ * 0.18);

      for (let k = 0; k < SEGS_PER_ARC; k++) {
        const u = (k + 1) / SEGS_PER_ARC;
        const r = 0.18 + u * (innerRadius - 0.18);
        const env = Math.sin(u * Math.PI);
        const jit = (0.095 + chaos * 0.095 + surgeEnergy * 0.06) * env;
        const w1 = Math.sin(tScaled * s.wiggleFreq + k * 2.17 + s.phase) * jit;
        const w2 = Math.cos(tScaled * (s.wiggleFreq * 1.23) + k * 2.91 + s.phase * 0.7) * jit;

        pCurr.set(
          dirX * r + uX * w1 + vX * w2,
          sphereCenterY + dirY * r + vY * w2,
          dirZ * r + uZ * w1 + vZ * w2
        );

        segDir.subVectors(pCurr, pPrev);
        const len = segDir.length();
        segMid.addVectors(pPrev, pCurr).multiplyScalar(0.5);
        if (len > 0.0001) {
          segDir.divideScalar(len);
          quat.setFromUnitVectors(upVec, segDir);
        }
        const thick = (1.25 - u * 0.45) * (0.8 + voltage * 0.45 + surgeEnergy * 0.45);
        dummy.position.copy(segMid);
        dummy.quaternion.copy(quat);
        dummy.scale.set(thick, Math.max(0.001, len * 1.06), thick);
        dummy.updateMatrix();
        arcInst.setMatrixAt(a * SEGS_PER_ARC + k, dummy.matrix);
        pPrev.copy(pCurr);
      }

      // Glowing plasma flare right on the inner glass wall
      const pulse = (0.75 + 0.45 * Math.sin(t * 18.0 + s.phase) + surgeEnergy * 0.55) * (0.8 + voltage * 0.35);
      dummy.position.set(dirX * innerRadius, sphereCenterY + dirY * innerRadius, dirZ * innerRadius);
      dummy.quaternion.identity();
      dummy.scale.setScalar(pulse);
      dummy.updateMatrix();
      nodeInst.setMatrixAt(a, dummy.matrix);
    }

    arcInst.instanceMatrix.needsUpdate = true;
    nodeInst.instanceMatrix.needsUpdate = true;

    studio.setCoreLight(cfg.palette.liquid, 2.2 + voltage * 1.4 + surgeEnergy * 3.0);

    sparks.step(dt, (i, i3, h, age01, pos, vel, sizes, alphas) => {
      vel[i3] *= Math.exp(-h * 2.2);
      vel[i3 + 1] *= Math.exp(-h * 2.2);
      vel[i3 + 2] *= Math.exp(-h * 2.2);
      pos[i3] += vel[i3] * h;
      pos[i3 + 1] += vel[i3 + 1] * h;
      pos[i3 + 2] += vel[i3 + 2] * h;
      alphas[i] = Math.pow(Math.max(1 - age01, 0.0001), 1.4);
    });
  }

  function dispose() {
    sparks.dispose();
    disposeHierarchy(root);
  }

  return { object3d: root, applyConfig, setLevel, donate, update, dispose };
}

/* ============================================================================
 * 2. BLACK HOLE — Event horizon, swirling GLSL accretion disk, lensing & jets
 * ========================================================================== */
export function createBlackholeWidget(ctx, initialCfg) {
  const { THREE, particles, physics, studio } = ctx;
  let cfg = initialCfg;

  const root = new THREE.Group();
  const tiltGroup = new THREE.Group();
  tiltGroup.rotation.x = 0.34;
  tiltGroup.rotation.z = -0.18;
  root.add(tiltGroup);

  // Pitch-black event horizon with glowing Fresnel photon ring
  const horizonMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uFlash: { value: 0 },
      uColorGlow: { value: new THREE.Color(cfg.palette.glow) },
      uColorAccent: { value: new THREE.Color(cfg.palette.accent) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormalW;
      varying vec3 vViewW;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vViewW = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uFlash;
      uniform vec3 uColorGlow;
      uniform vec3 uColorAccent;
      varying vec3 vNormalW;
      varying vec3 vViewW;
      void main() {
        float ndv = clamp(dot(normalize(vNormalW), normalize(vViewW)), 0.0, 1.0);
        float photonRing = pow(max(1.0 - ndv, 0.0001), 4.2);
        float innerEdge = smoothstep(0.08, 0.42, 1.0 - ndv);
        vec3 ringCol = mix(uColorGlow, uColorAccent, 0.4 + 0.3 * sin(uTime * 3.0));
        vec3 col = ringCol * photonRing * (2.6 + uFlash * 2.2) * innerEdge;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const horizon = new THREE.Mesh(new THREE.SphereGeometry(0.45, 48, 36), horizonMat);
  // The black hole floats in space: none of its shader bodies (horizon, disk,
  // halo, jets) are solid objects, so none of them may cast a shadow
  horizon.userData.noShadow = true;
  tiltGroup.add(horizon);

  // Swirling FBM Doppler-beamed Accretion Disk
  const diskMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uSpin: { value: 0.7 },
      uCharge: { value: 0.6 },
      uFlash: { value: 0 },
      uColorCore: { value: new THREE.Color(cfg.palette.glow) },
      uColorMid: { value: new THREE.Color(cfg.palette.liquid) },
      uColorOuter: { value: new THREE.Color(cfg.palette.accent) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vPos;
      void main() {
        vPos = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uSpin;
      uniform float uCharge;
      uniform float uFlash;
      uniform vec3 uColorCore;
      uniform vec3 uColorMid;
      uniform vec3 uColorOuter;
      varying vec2 vPos;

      float hash2(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash2(i);
        float b = hash2(i + vec2(1.0, 0.0));
        float c = hash2(i + vec2(0.0, 1.0));
        float d = hash2(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      void main() {
        float r = length(vPos);
        float rNorm = clamp((r - 0.50) / 0.96, 0.0, 1.0);
        float ang = atan(vPos.y, vPos.x);

        float speed = (0.8 + uSpin * 2.0 + uFlash * 1.8) / (0.35 + rNorm * 0.9);
        float swirl = ang - uTime * speed + 5.8 / (0.38 + rNorm);
        float n1 = noise(vec2(rNorm * 10.0, swirl * 2.2));
        float n2 = noise(vec2(rNorm * 22.0 - uTime * 0.8, swirl * 4.5));
        float bands = 0.52 + 0.48 * sin(rNorm * 24.0 - uTime * 2.5 + n1 * 4.0);
        float plasma = clamp(bands * (0.55 + 0.65 * n1) + n2 * 0.35, 0.0, 1.5);

        // Relativistic Doppler beaming (one side hotter & brighter)
        float doppler = 0.78 + 0.42 * cos(ang + 0.45);
        float innerMask = smoothstep(0.0, 0.09, rNorm);
        float outerMask = 1.0 - smoothstep(0.45 + uCharge * 0.38, 1.0, rNorm);
        float hotEdge = pow(max(1.0 - rNorm, 0.0001), 3.6);

        vec3 col = mix(uColorOuter, uColorMid, smoothstep(0.95, 0.3, rNorm));
        col = mix(col, uColorCore, clamp(hotEdge * 1.4 + plasma * 0.35, 0.0, 1.0));
        col *= (1.15 + uFlash * 1.1) * doppler;

        float alpha = clamp(innerMask * outerMask * (0.45 + plasma * 0.58 + hotEdge * 0.8), 0.0, 1.0);
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col * alpha, alpha);
      }
    `,
  });
  const diskMesh = new THREE.Mesh(new THREE.RingGeometry(0.49, 1.48, 96, 8), diskMat);
  diskMesh.rotation.x = -Math.PI / 2;
  diskMesh.userData.noShadow = true;
  tiltGroup.add(diskMesh);

  // Gravitational-lensing Einstein halo ring (tilted vertical arch behind horizon)
  const haloMat = diskMat.clone();
  const haloMesh = new THREE.Mesh(new THREE.RingGeometry(0.46, 0.96, 80, 4), haloMat);
  haloMesh.rotation.y = 0.12;
  haloMesh.userData.noShadow = true;
  tiltGroup.add(haloMesh);

  // Twin relativistic polar jets (brighten dramatically on donations)
  const jetMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 0.35 },
      uColorGlow: { value: new THREE.Color(cfg.palette.glow) },
      uColorAccent: { value: new THREE.Color(cfg.palette.accent) },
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
      uniform float uIntensity;
      uniform vec3 uColorGlow;
      uniform vec3 uColorAccent;
      varying vec2 vUv;
      void main() {
        float y = vUv.y;
        float core = 1.0 - abs(vUv.x - 0.5) * 2.0;
        float fade = smoothstep(0.0, 0.15, y) * (1.0 - smoothstep(0.35, 1.0, y));
        float pulse = 0.72 + 0.28 * sin(y * 18.0 - uTime * 11.0);
        float a = clamp(fade * pulse * uIntensity * (0.5 + 0.5 * core), 0.0, 1.0);
        vec3 col = mix(uColorGlow, uColorAccent, y * 0.75) * (1.4 + uIntensity);
        gl_FragColor = vec4(col * a, a);
      }
    `,
  });
  const jetGeo = new THREE.ConeGeometry(0.18, 1.15, 24, 1, true);
  const topJet = new THREE.Mesh(jetGeo, jetMat);
  topJet.position.y = 0.94;
  topJet.rotation.x = Math.PI;
  topJet.userData.noShadow = true;
  const botJet = new THREE.Mesh(jetGeo, jetMat);
  botJet.userData.noShadow = true;
  botJet.position.y = -0.94;
  tiltGroup.add(topJet, botJet);

  // 200 opaque 3D orbiting star/matter shards
  const STAR_COUNT = 200;
  const starGeo = new THREE.OctahedronGeometry(0.022, 0);
  const starMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: new THREE.Color(cfg.palette.glow),
    emissiveIntensity: 1.5,
    roughness: 0.2,
    transparent: false,
  });
  const starInst = new THREE.InstancedMesh(starGeo, starMat, STAR_COUNT);
  starInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  tiltGroup.add(starInst);

  const stars = [];
  for (let i = 0; i < STAR_COUNT; i++) {
    const r = 0.58 + Math.pow(Math.random(), 0.72) * 0.98;
    stars.push({
      r,
      ang: Math.random() * Math.PI * 2,
      yOff: (Math.random() - 0.5) * (0.08 + (r - 0.55) * 0.24),
      speed: (0.7 + Math.random() * 0.6) / Math.pow(r, 1.25),
      scale: 0.45 + Math.random() * 1.15,
      phase: Math.random() * 6.28,
    });
  }

  const dummy = new THREE.Object3D();
  const c1 = new THREE.Color();
  const c2 = new THREE.Color();
  const cTmp = new THREE.Color();

  function recolorStars() {
    c1.set(cfg.palette.glow);
    c2.set(cfg.palette.accent);
    for (let i = 0; i < STAR_COUNT; i++) {
      cTmp.copy(c1).lerp(c2, (i % 7) / 6);
      starInst.setColorAt(i, cTmp);
    }
    if (starInst.instanceColor) starInst.instanceColor.needsUpdate = true;
  }

  const chargeSpring = new physics.Spring1D(0.6, { stiffness: 30, damping: 6.0, min: 0.12, max: 1.0 });
  let flashEnergy = 0;
  let goalLevel = null;

  function applyConfig(nextCfg) {
    cfg = nextCfg;
    horizonMat.uniforms.uColorGlow.value.set(cfg.palette.glow);
    horizonMat.uniforms.uColorAccent.value.set(cfg.palette.accent);
    for (const m of [diskMat, haloMat]) {
      m.uniforms.uColorCore.value.set(cfg.palette.glow);
      m.uniforms.uColorMid.value.set(cfg.palette.liquid);
      m.uniforms.uColorOuter.value.set(cfg.palette.accent);
    }
    jetMat.uniforms.uColorGlow.value.set(cfg.palette.glow);
    jetMat.uniforms.uColorAccent.value.set(cfg.palette.accent);
    starMat.emissive.set(cfg.palette.glow);
    recolorStars();
    if (goalLevel === null) {
      chargeSpring.setTarget(0.6);
    }
  }
  applyConfig(cfg);

  function setLevel(v) {
    goalLevel = clamp(v, 0.12, 1.0);
    chargeSpring.setTarget(goalLevel);
  }

  function donate(_evt, power = 1.0) {
    flashEnergy = clamp(flashEnergy + 1.05 + power * 0.75, 0, 2.2);
  }

  function update(dt, t) {
    const idle = cfg.behavior.idle !== false;
    const spin = cfg.params.spin ?? 0.7;
    const lensing = cfg.params.lensing ?? 0.85;
    const jetsOn = cfg.params.jets !== false;

    flashEnergy *= Math.exp(-dt * 1.65);
    const charge = chargeSpring.step(dt);

    horizonMat.uniforms.uTime.value = t;
    horizonMat.uniforms.uFlash.value = flashEnergy;

    for (const m of [diskMat, haloMat]) {
      m.uniforms.uTime.value = t;
      m.uniforms.uSpin.value = idle ? spin : spin * 0.15;
      m.uniforms.uCharge.value = charge;
      m.uniforms.uFlash.value = flashEnergy;
    }

    haloMesh.visible = lensing > 0.04;
    haloMesh.scale.setScalar(0.88 + lensing * 0.24 + flashEnergy * 0.08);
    topJet.visible = jetsOn;
    botJet.visible = jetsOn;
    jetMat.uniforms.uTime.value = t;
    jetMat.uniforms.uIntensity.value = (0.18 + charge * 0.35 + flashEnergy * 0.95);

    tiltGroup.rotation.x = 0.34 + (idle ? Math.sin(t * 0.65) * 0.07 : 0);
    tiltGroup.rotation.z = -0.18 + (idle ? Math.cos(t * 0.5) * 0.06 : 0);

    const orbitBoost = (idle ? 1.0 : 0.15) * (0.45 + spin * 1.15 + flashEnergy * 2.2);
    for (let i = 0; i < STAR_COUNT; i++) {
      const s = stars[i];
      s.ang += dt * s.speed * orbitBoost;
      const pull = 1.0 - flashEnergy * 0.08;
      const rr = s.r * pull;
      dummy.position.set(
        Math.cos(s.ang) * rr,
        s.yOff + Math.sin(t * 2.2 + s.phase) * 0.03,
        Math.sin(s.ang) * rr
      );
      dummy.rotation.set(t + s.phase, s.ang, 0);
      dummy.scale.setScalar(s.scale * (0.8 + charge * 0.35 + flashEnergy * 0.3));
      dummy.updateMatrix();
      starInst.setMatrixAt(i, dummy.matrix);
    }
    starInst.instanceMatrix.needsUpdate = true;
    studio.setCoreLight(cfg.palette.liquid, 2.0 + charge * 1.2 + flashEnergy * 2.8);
  }

  function dispose() {
    disposeHierarchy(root);
  }

  return { object3d: root, applyConfig, setLevel, donate, update, dispose };
}

/* ============================================================================
 * 3. ARC REACTOR / ENERGY CORE — Containment cylinder, gyro-rings & power cells
 * ========================================================================== */
export function createReactorWidget(ctx, initialCfg) {
  const { THREE, materials, particles, physics, studio } = ctx;
  let cfg = initialCfg;

  const root = new THREE.Group();
  const pivot = new THREE.Group();
  root.add(pivot);

  const metalMat = new THREE.MeshStandardMaterial({
    color: 0x1e2436,
    roughness: 0.28,
    metalness: 0.86,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(cfg.palette.accent),
    emissive: new THREE.Color(cfg.palette.accent),
    emissiveIntensity: 1.0,
    roughness: 0.25,
    metalness: 0.65,
  });

  // Top & bottom containment caps
  for (const sign of [-1, 1]) {
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.74, 0.80, 0.20, 40), metalMat);
    cap.position.y = sign * 1.06;
    if (sign < 0) cap.rotation.x = Math.PI;
    pivot.add(cap);

    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.028, 12, 48), trimMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = sign * 0.96;
    pivot.add(ring);
  }

  // 4 structural titanium pillars around the glass chamber
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 2.0, 12), metalMat);
    strut.position.set(Math.cos(a) * 0.72, 0, Math.sin(a) * 0.72);
    pivot.add(strut);
  }

  // Central plasma energy column (opaque so it glows brightly inside optical glass!)
  const rodMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(cfg.palette.glow),
    emissive: new THREE.Color(cfg.palette.liquid),
    emissiveIntensity: 2.2,
    roughness: 0.15,
    transparent: false,
  });
  const coreRod = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 1.82, 24), rodMat);
  pivot.add(coreRod);

  // 14 opaque glowing toroidal plasma power cells filling bottom -> top with charge
  const CELL_COUNT = 14;
  const cellGeo = new THREE.TorusGeometry(0.36, 0.048, 12, 32);
  const cellMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: new THREE.Color(cfg.palette.liquid),
    emissiveIntensity: 1.9,
    roughness: 0.18,
    metalness: 0.25,
    transparent: false,
  });
  const cellInst = new THREE.InstancedMesh(cellGeo, cellMat, CELL_COUNT);
  cellInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  pivot.add(cellInst);

  // Outer optical glass containment tube
  const glassMat = materials.createOpticalGlassMaterial({
    color: cfg.palette.glass,
    transmission: 0.92,
    ior: 1.49,
    thickness: 0.26,
    roughness: 0.04,
    dispersion: 0.18,
    clearcoat: 1.0,
    attenuationDistance: 4.0,
  });
  const glassTube = new THREE.Mesh(new THREE.CylinderGeometry(0.64, 0.64, 1.88, 48, 1, true), glassMat);
  glassTube.renderOrder = 4;
  pivot.add(glassTube);

  // 3 counter-rotating magnetic gyro rings around the reactor
  const gyroRings = [];
  const gyroDefs = [
    { r: 0.90, tube: 0.026, tiltX: 0.42, tiltZ: 0.22, dir: 1 },
    { r: 1.02, tube: 0.022, tiltX: -0.55, tiltZ: 0.35, dir: -1.35 },
    { r: 1.12, tube: 0.018, tiltX: 0.25, tiltZ: -0.62, dir: 0.85 },
  ];
  for (const gd of gyroDefs) {
    const g = new THREE.Group();
    const ringMesh = new THREE.Mesh(new THREE.TorusGeometry(gd.r, gd.tube, 12, 56), trimMat);
    g.add(ringMesh);
    for (let n = 0; n < 4; n++) {
      const a = (n / 4) * Math.PI * 2;
      const node = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.08), metalMat);
      node.position.set(Math.cos(a) * gd.r, Math.sin(a) * gd.r, 0);
      g.add(node);
    }
    g.rotation.set(gd.tiltX, 0, gd.tiltZ);
    pivot.add(g);
    gyroRings.push({ group: g, ...gd });
  }

  const sparks = particles.createParticleField(THREE, {
    maxCount: 90,
    texture: materials.getStarTexture(),
    baseSize: 16,
    additive: true,
    renderOrder: 8,
  });
  pivot.add(sparks.points);

  const chargeSpring = new physics.Spring1D(cfg.params.charge ?? 0.62, { stiffness: 38, damping: 6.5, min: 0.05, max: 1.0 });
  let surgeEnergy = 0;
  let goalLevel = null;

  const dummy = new THREE.Object3D();
  const cOff = new THREE.Color(0x1b2234);
  const cMid = new THREE.Color();
  const cHigh = new THREE.Color();
  const cTmp = new THREE.Color();

  function applyConfig(nextCfg) {
    cfg = nextCfg;
    glassMat.color.set(cfg.palette.glass);
    glassMat.attenuationColor.set(cfg.palette.glass);
    rodMat.color.set(cfg.palette.glow);
    rodMat.emissive.set(cfg.palette.liquid);
    cellMat.emissive.set(cfg.palette.liquid);
    trimMat.color.set(cfg.palette.accent);
    trimMat.emissive.set(cfg.palette.accent);
    if (goalLevel === null) {
      chargeSpring.setTarget(cfg.params.charge ?? 0.62);
    }
  }
  applyConfig(cfg);

  function setLevel(v) {
    goalLevel = clamp(v, 0.05, 1.0);
    chargeSpring.setTarget(goalLevel);
  }

  function donate(_evt, power = 1.0) {
    surgeEnergy = clamp(surgeEnergy + 1.0 + power * 0.7, 0, 2.2);
    const glowRgb = hexToRgbArray(THREE, cfg.palette.glow);
    const accRgb = hexToRgbArray(THREE, cfg.palette.accent);
    const count = Math.round(20 + power * 24);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      sparks.spawn({
        x: Math.cos(a) * 0.72,
        y: (Math.random() - 0.5) * 1.4,
        z: Math.sin(a) * 0.72,
        vx: Math.cos(a) * (0.7 + Math.random() * 1.4),
        vy: (Math.random() - 0.25) * 1.5,
        vz: Math.sin(a) * (0.7 + Math.random() * 1.4),
        size: 0.55 + Math.random() * 0.9,
        ttl: 0.75 + Math.random() * 0.7,
        color: Math.random() > 0.45 ? glowRgb : accRgb,
        alpha: 1.0,
      });
    }
  }

  function update(dt, t) {
    const idle = cfg.behavior.idle !== false;
    const ringSpeed = cfg.params.rings ?? 0.75;
    const overdrive = cfg.params.overdrive ?? 0.85;

    surgeEnergy *= Math.exp(-dt * 1.8);
    const charge = chargeSpring.step(dt);
    const litCells = Math.max(1, Math.round(charge * CELL_COUNT));

    const spinMul = (idle ? 1.0 : 0.1) * (0.35 + ringSpeed * 1.4 + surgeEnergy * 3.0);
    for (const gr of gyroRings) {
      gr.group.rotation.y += dt * gr.dir * spinMul;
      gr.group.rotation.z += dt * gr.dir * 0.35 * spinMul;
    }

    cMid.set(cfg.palette.liquid);
    cHigh.set(cfg.palette.glow);

    for (let i = 0; i < CELL_COUNT; i++) {
      const u = i / (CELL_COUNT - 1);
      const y = -0.80 + u * 1.60;
      const isLit = i < litCells;
      const wave = isLit ? Math.sin(t * 6.5 - i * 0.55) * 0.045 : 0;
      const s = isLit ? 0.94 + wave + surgeEnergy * 0.14 : 0.64;

      dummy.position.set(0, y, 0);
      dummy.rotation.set(Math.PI / 2, 0, t * (isLit ? 1.2 : 0.2) + i * 0.3);
      dummy.scale.set(s, s, isLit ? 1.0 + surgeEnergy * 0.3 : 0.55);
      dummy.updateMatrix();
      cellInst.setMatrixAt(i, dummy.matrix);

      if (isLit) {
        cTmp.copy(cMid).lerp(cHigh, clamp(u * 0.7 + surgeEnergy * 0.4, 0, 1));
      } else {
        cTmp.copy(cOff);
      }
      cellInst.setColorAt(i, cTmp);
    }
    cellInst.instanceMatrix.needsUpdate = true;
    if (cellInst.instanceColor) cellInst.instanceColor.needsUpdate = true;

    const pulse = 1.0 + Math.sin(t * 5.0) * 0.08 + surgeEnergy * 0.35;
    coreRod.scale.set(0.65 + charge * 0.45 + surgeEnergy * 0.25, 1, 0.65 + charge * 0.45 + surgeEnergy * 0.25);
    rodMat.emissiveIntensity = (1.6 + overdrive * 1.2) * pulse;
    cellMat.emissiveIntensity = (1.4 + overdrive * 1.1) * pulse;
    trimMat.emissiveIntensity = 0.8 + overdrive * 0.6 + surgeEnergy * 1.2;

    pivot.position.y = idle ? Math.sin(t * 1.6) * 0.05 : 0;
    studio.setCoreLight(cfg.palette.liquid, 2.0 + charge * 1.6 + surgeEnergy * 2.8);

    sparks.step(dt, (i, i3, h, age01, pos, vel, sizes, alphas) => {
      vel[i3] *= Math.exp(-h * 2.0);
      vel[i3 + 2] *= Math.exp(-h * 2.0);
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
 * 4. MAGIC D20 DICE — Faceted 1–20 RPG icosahedron, runic ring & physical roll
 * ========================================================================== */
function buildD20AtlasTexture(THREE, accentHex, glowHex) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 640;
  const ctx2d = canvas.getContext('2d');
  if (ctx2d) {
    ctx2d.clearRect(0, 0, canvas.width, canvas.height);
    const cols = 4;
    const rows = 5;
    const cw = canvas.width / cols;
    const ch = canvas.height / rows;

    for (let i = 0; i < 20; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const cx = col * cw + cw * 0.5;
      const cy = row * ch + ch * 0.54;
      const num = i + 1;

      // Subtle faceted metallic tint per cell
      ctx2d.fillStyle = num === 20 ? 'rgba(255, 224, 102, 0.14)' : 'rgba(255, 255, 255, 0.04)';
      ctx2d.fillRect(col * cw, row * ch, cw, ch);

      ctx2d.save();
      ctx2d.textAlign = 'center';
      ctx2d.textBaseline = 'middle';
      ctx2d.font = `900 ${num >= 10 ? 36 : 40}px "Segoe UI", Arial, sans-serif`;
      ctx2d.shadowColor = num === 20 ? accentHex : glowHex;
      ctx2d.shadowBlur = num === 20 ? 14 : 8;
      ctx2d.fillStyle = num === 20 ? '#fff5c0' : '#ffffff';
      ctx2d.fillText(String(num), cx, cy);
      if (num === 6 || num === 9) {
        ctx2d.fillRect(cx - 12, cy + 20, 24, 3);
      }
      ctx2d.restore();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createDiceWidget(ctx, initialCfg) {
  const { THREE, materials, particles, physics, studio } = ctx;
  let cfg = initialCfg;

  const root = new THREE.Group();
  const dicePivot = new THREE.Group();
  root.add(dicePivot);

  // Build non-indexed IcosahedronGeometry where each of the 20 faces maps cleanly to cell i in the 4x5 atlas
  const baseIco = new THREE.IcosahedronGeometry(0.88, 0);
  const icoGeo = baseIco.index ? baseIco.toNonIndexed() : baseIco;
  if (icoGeo !== baseIco) baseIco.dispose();
  icoGeo.computeVertexNormals();

  const posAttr = icoGeo.attributes.position;
  const faceCount = Math.floor(posAttr.count / 3);
  const uvs = new Float32Array(posAttr.count * 2);
  const cols = 4;
  const rows = 5;
  // Triangle vertices placed symmetrically inside each atlas cell so the numeral sits dead-center
  const triU = [0.5, 0.14, 0.86];
  const triV = [0.84, 0.22, 0.22];

  for (let f = 0; f < faceCount; f++) {
    const col = f % cols;
    const row = Math.floor(f / cols) % rows;
    for (let k = 0; k < 3; k++) {
      const idx = (f * 3 + k) * 2;
      uvs[idx] = (col + triU[k]) / cols;
      uvs[idx + 1] = 1.0 - (row + (1.0 - triV[k])) / rows;
    }
  }
  icoGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));

  let atlasTex = buildD20AtlasTexture(THREE, cfg.palette.accent, cfg.palette.glow);
  const diceMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(cfg.palette.liquid),
    emissive: new THREE.Color(cfg.palette.liquid),
    emissiveIntensity: 0.35,
    map: atlasTex,
    roughness: 0.14,
    metalness: 0.22,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    iridescence: 0.65,
    iridescenceIOR: 1.5,
  });
  const diceMesh = new THREE.Mesh(icoGeo, diceMat);
  dicePivot.add(diceMesh);

  // Glowing beveled edge wireframe around every triangle face
  const edgeGeo = new THREE.EdgesGeometry(icoGeo, 10);
  const edgeMat = new THREE.LineBasicMaterial({
    color: new THREE.Color(cfg.palette.accent),
    transparent: true,
    opacity: 0.92,
  });
  const edgeLines = new THREE.LineSegments(edgeGeo, edgeMat);
  edgeLines.scale.setScalar(1.006);
  dicePivot.add(edgeLines);

  // Floating arcane runic halo ring around the D20
  const ringGroup = new THREE.Group();
  const ringMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(cfg.palette.accent),
    emissive: new THREE.Color(cfg.palette.glow),
    emissiveIntensity: 1.0,
    roughness: 0.25,
    metalness: 0.72,
  });
  const outerHalo = new THREE.Mesh(new THREE.TorusGeometry(1.18, 0.024, 12, 64), ringMat);
  outerHalo.rotation.x = Math.PI / 2;
  ringGroup.add(outerHalo);

  // 12 glowing arcane diamond pips around the ring
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const pip = new THREE.Mesh(new THREE.OctahedronGeometry(0.048, 0), ringMat);
    pip.position.set(Math.cos(a) * 1.18, 0, Math.sin(a) * 1.18);
    ringGroup.add(pip);
  }
  ringGroup.rotation.set(0.32, 0, -0.22);
  root.add(ringGroup);

  // Crit shockwave ring (expands on donation roll)
  const waveMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(cfg.palette.accent),
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const waveRing = new THREE.Mesh(new THREE.RingGeometry(0.85, 1.0, 48), waveMat);
  waveRing.rotation.x = Math.PI / 2;
  root.add(waveRing);

  const sparks = particles.createParticleField(THREE, {
    maxCount: 100,
    texture: materials.getStarTexture(),
    baseSize: 18,
    additive: true,
    renderOrder: 8,
  });
  root.add(sparks.points);

  const bounceSpring = new physics.Spring1D(0, { stiffness: 95, damping: 8.5, min: -0.3, max: 0.75 });
  let rollVx = 0;
  let rollVy = 0;
  let rollVz = 0;
  let flashEnergy = 0;
  let waveProg = 1.0;
  let goalScale = 1.0;

  function applyConfig(nextCfg) {
    cfg = nextCfg;
    diceMat.color.set(cfg.palette.liquid);
    diceMat.emissive.set(cfg.palette.liquid);
    diceMat.roughness = clamp(0.45 - (cfg.params.gloss ?? 0.8) * 0.36, 0.05, 0.5);
    edgeMat.color.set(cfg.palette.accent);
    ringMat.color.set(cfg.palette.accent);
    ringMat.emissive.set(cfg.palette.glow);
    waveMat.color.set(cfg.palette.accent);
    ringGroup.visible = cfg.params.ring !== false;

    const newTex = buildD20AtlasTexture(THREE, cfg.palette.accent, cfg.palette.glow);
    diceMat.map = newTex;
    diceMat.needsUpdate = true;
    if (atlasTex) atlasTex.dispose();
    atlasTex = newTex;
  }
  applyConfig(cfg);

  function setLevel(v) {
    goalScale = 0.86 + clamp(v, 0, 1) * 0.24;
  }

  function donate(_evt, power = 1.0) {
    const boost = 6.5 + power * 6.5;
    rollVx = (Math.random() > 0.5 ? 1 : -1) * (boost * (0.75 + Math.random() * 0.5));
    rollVy = (Math.random() > 0.5 ? 1 : -1) * (boost * (0.9 + Math.random() * 0.5));
    rollVz = (Math.random() - 0.5) * boost * 0.9;
    bounceSpring.impulse(3.2 + power * 2.2);
    flashEnergy = clamp(flashEnergy + 1.0 + power * 0.65, 0, 2.0);
    waveProg = 0;

    const accRgb = hexToRgbArray(THREE, cfg.palette.accent);
    const glowRgb = hexToRgbArray(THREE, cfg.palette.glow);
    for (let i = 0; i < Math.round(24 + power * 26); i++) {
      const a = Math.random() * Math.PI * 2;
      const el = (Math.random() - 0.5) * Math.PI;
      sparks.spawn({
        x: Math.cos(a) * 0.35,
        y: Math.sin(el) * 0.35,
        z: Math.sin(a) * 0.35,
        vx: Math.cos(a) * Math.cos(el) * (1.2 + Math.random() * 1.8),
        vy: Math.sin(el) * (1.2 + Math.random() * 1.6) + 0.3,
        vz: Math.sin(a) * Math.cos(el) * (1.2 + Math.random() * 1.8),
        size: 0.6 + Math.random() * 1.0,
        ttl: 0.8 + Math.random() * 0.75,
        color: Math.random() > 0.4 ? accRgb : glowRgb,
        alpha: 1.0,
      });
    }
  }

  function update(dt, t) {
    const idle = cfg.behavior.idle !== false;
    const spin = cfg.params.spin ?? 0.6;

    flashEnergy *= Math.exp(-dt * 1.7);
    const drag = Math.exp(-dt * 2.35);
    rollVx *= drag;
    rollVy *= drag;
    rollVz *= drag;

    const idleSpin = idle ? 0.35 + spin * 0.75 : 0;
    dicePivot.rotation.x += dt * (rollVx + idleSpin * 0.42);
    dicePivot.rotation.y += dt * (rollVy + idleSpin * 0.85);
    dicePivot.rotation.z += dt * (rollVz + idleSpin * 0.25);

    const bounceY = bounceSpring.step(dt);
    dicePivot.position.y = bounceY + (idle ? Math.sin(t * 1.9) * 0.08 : 0);
    const s = goalScale * (1.0 + flashEnergy * 0.08);
    dicePivot.scale.setScalar(s);

    diceMat.emissiveIntensity = 0.3 + flashEnergy * 0.9;
    ringGroup.rotation.y += dt * (idle ? 0.45 + spin * 0.5 : 0) + Math.abs(rollVy) * dt * 0.25;
    ringGroup.position.y = (idle ? Math.sin(t * 1.9 + 0.6) * 0.05 : 0);

    if (waveProg < 1.0) {
      waveProg = Math.min(1.0, waveProg + dt * 1.65);
      waveRing.scale.setScalar(0.8 + waveProg * 1.35);
      waveMat.opacity = (1.0 - waveProg) * 0.78;
    } else {
      waveMat.opacity = 0;
    }

    studio.setCoreLight(cfg.palette.glow, 1.9 + flashEnergy * 2.8);

    sparks.step(dt, (i, i3, h, age01, pos, vel, sizes, alphas) => {
      vel[i3] *= Math.exp(-h * 1.8);
      vel[i3 + 1] -= 0.7 * h;
      vel[i3 + 2] *= Math.exp(-h * 1.8);
      pos[i3] += vel[i3] * h;
      pos[i3 + 1] += vel[i3 + 1] * h;
      pos[i3 + 2] += vel[i3 + 2] * h;
      alphas[i] = Math.pow(Math.max(1 - age01, 0.0001), 1.3);
    });
  }

  function dispose() {
    if (atlasTex) atlasTex.dispose();
    sparks.dispose();
    disposeHierarchy(root);
  }

  return { object3d: root, applyConfig, setLevel, donate, update, dispose };
}
