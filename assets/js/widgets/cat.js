import { clamp } from '../core/format.js';

/**
 * MANEKI-NEKO (`cat`)
 *
 * A porcelain beckoning cat (user reference photo): plump pear-shaped body fused
 * with the head, big triangular ears, happy closed eyes, red collar with a gold
 * bell, one paw raised. No belly inscription — the user asked for no text.
 *
 * Motion:
 *  • idle      — slow breathing, occasional ear twitch, bell sway, lazy paw wave
 *  • donation  — the raised paw waves fast (spring-decayed amplitude), the bell
 *                swings, the body does a volume-preserving bounce, gold motes
 *                burst from the paw
 *
 * The whole figurine is SOLID ceramic — unlike the volumetric widgets it casts
 * real shadows, which shows off the enhanced shadow rig nicely.
 */
export function createCatWidget(ctx, initialCfg) {
  const { THREE, particles, physics, studio } = ctx;
  let cfg = initialCfg;

  const root = new THREE.Group();
  root.position.y = -0.18;
  const pivot = new THREE.Group();
  root.add(pivot);

  // ── Materials ─────────────────────────────────────────────────────────────────
  // Glazed porcelain: white-ish base with a hard clearcoat — the figurine look.
  const ceramicMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(cfg.palette.glass).multiplyScalar(0.94),
    roughness: 0.16,
    metalness: 0.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    envMapIntensity: 1.2,
  });
  const redMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(cfg.palette.liquid).multiplyScalar(0.78),
    roughness: 0.45,
    metalness: 0.0,
    envMapIntensity: 0.7,
  });
  const goldMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(cfg.palette.accent),
    roughness: 0.24,
    metalness: 0.9,
    envMapIntensity: 1.6,
  });
  const faceMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#3a3440'),
    roughness: 0.5,
    metalness: 0.0,
  });

  // ── Body: one closed lathe, belly → waist → head ─────────────────────────────
  // The figurine is a single continuous pear; the "head" is the upper bulge, so
  // no separate skull mesh is needed (and none can z-fight with the body).
  const profile = [
    [0.0, -0.8],
    [0.34, -0.79],
    [0.55, -0.7],
    [0.66, -0.45],
    [0.68, -0.2],
    [0.6, 0.05],
    [0.48, 0.25],
    [0.44, 0.42],
    [0.4, 0.55],
    [0.28, 0.68],
    [0.0, 0.74],
  ];
  const bodyGeo = new THREE.LatheGeometry(
    profile.map(([r, y]) => new THREE.Vector2(r, y)),
    64
  );
  bodyGeo.computeVertexNormals();
  const body = new THREE.Mesh(bodyGeo, ceramicMat);
  pivot.add(body);

  // ── Ears ──────────────────────────────────────────────────────────────────────
  const earGeo = new THREE.ConeGeometry(0.155, 0.3, 24);
  const innerEarGeo = new THREE.ConeGeometry(0.09, 0.17, 20);
  const ears = [];
  for (const side of [-1, 1]) {
    const earPivot = new THREE.Group();
    earPivot.position.set(side * 0.21, 0.66, 0);
    const ear = new THREE.Mesh(earGeo, ceramicMat);
    ear.position.y = 0.12;
    ear.rotation.z = side * -0.22;
    const inner = new THREE.Mesh(innerEarGeo, redMat);
    inner.position.set(0, 0.1, 0.055);
    inner.rotation.z = side * -0.22;
    earPivot.add(ear, inner);
    pivot.add(earPivot);
    ears.push({ pivot: earPivot, side, baseZ: side * -0.06 });
  }

  // ── Face: happy closed eyes (∩ arcs), nose, smile ────────────────────────────
  // Z values sit ON the head surface (profile r ≈ 0.44 at eye height) — anything
  // smaller buries the face inside the lathe, which is exactly what happened at
  // first draft (blank head in the screenshot).
  const eyeGeo = new THREE.TorusGeometry(0.08, 0.018, 8, 20, Math.PI);
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(eyeGeo, faceMat);
    eye.position.set(side * 0.16, 0.4, 0.425);
    eye.rotation.y = side * -0.3; // follow the head curvature
    pivot.add(eye);
  }
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.026, 12, 10), faceMat);
  nose.position.set(0, 0.315, 0.465);
  pivot.add(nose);
  const smile = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.013, 8, 16, Math.PI * 0.85), faceMat);
  smile.position.set(0, 0.265, 0.48);
  smile.rotation.z = Math.PI + (Math.PI - Math.PI * 0.85) / 2; // ∪ arc
  pivot.add(smile);

  // ── Collar + bell ─────────────────────────────────────────────────────────────
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.055, 12, 44), redMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 0.24;
  pivot.add(collar);

  const bellGroup = new THREE.Group();
  bellGroup.position.set(0, 0.17, 0.44);
  const bell = new THREE.Mesh(new THREE.SphereGeometry(0.075, 20, 16), goldMat);
  const bellBand = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.012, 8, 24), goldMat);
  bellBand.rotation.x = Math.PI / 2;
  bellGroup.add(bell, bellBand);
  pivot.add(bellGroup);

  // ── Raised paw (the maneki wave) ──────────────────────────────────────────────
  // Pivot AT the shoulder so the whole arm+ paw swings like a real beckoning
  // gesture; the wave is a rotation around Z, not a translation.
  const pawPivot = new THREE.Group();
  pawPivot.position.set(0.44, 0.14, 0.06);
  const armGeo = new THREE.CapsuleGeometry(0.085, 0.4, 6, 16);
  const arm = new THREE.Mesh(armGeo, ceramicMat);
  arm.position.y = 0.26;
  const paw = new THREE.Mesh(new THREE.SphereGeometry(0.115, 20, 16), ceramicMat);
  paw.position.y = 0.52;
  paw.scale.set(1, 1.12, 0.9);
  pawPivot.add(arm, paw);
  // Toe ridges on the paw pad — the little ceramic grooves of the figurine.
  const toeGeo = new THREE.CapsuleGeometry(0.02, 0.05, 4, 8);
  for (let i = -1; i <= 1; i++) {
    const toe = new THREE.Mesh(toeGeo, redMat);
    toe.position.set(i * 0.05, 0.6, 0.11);
    toe.rotation.x = 0.35;
    pawPivot.add(toe);
  }
  pivot.add(pawPivot);

  // Resting paw on the belly (the figurine's other hand) — pushed out to the
  // belly surface (r ≈ 0.62-0.68 at these heights), not buried inside it.
  const restArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.3, 6, 16), ceramicMat);
  restArm.position.set(-0.36, -0.08, 0.42);
  restArm.rotation.set(0.5, 0, 0.85);
  const restPaw = new THREE.Mesh(new THREE.SphereGeometry(0.1, 18, 14), ceramicMat);
  restPaw.position.set(-0.16, -0.3, 0.56);
  pivot.add(restArm, restPaw);

  // Front feet peeking from under the belly.
  const footGeo = new THREE.SphereGeometry(0.16, 20, 14);
  for (const side of [-1, 1]) {
    const foot = new THREE.Mesh(footGeo, ceramicMat);
    foot.position.set(side * 0.26, -0.74, 0.4);
    foot.scale.set(1, 0.62, 1.35);
    pivot.add(foot);
  }

  // ── FX ────────────────────────────────────────────────────────────────────────
  const motes = particles.createParticleField(THREE, {
    maxCount: 80,
    texture: ctx.materials.getStarTexture(),
    baseSize: 20,
    additive: true,
    renderOrder: 9,
  });
  root.add(motes.points);

  const warmLight = new THREE.PointLight(new THREE.Color(cfg.palette.glow), 0.8, 5.0, 2.0);
  warmLight.position.set(0, 0.35, 0.7);
  pivot.add(warmLight);

  // ── State ─────────────────────────────────────────────────────────────────────
  const waveSpring = new physics.Spring1D(0, { stiffness: 40, damping: 4.6, min: 0, max: 1.4 });
  const bellSpring = new physics.Spring1D(0, { stiffness: 120, damping: 5.4, min: -1, max: 1 });
  const bounceSpring = new physics.Spring1D(0, { stiffness: 95, damping: 6.0, min: -0.5, max: 0.7 });
  let flashEnergy = 0;
  let wavePhase = 0;
  let glowParam = 0.7;

  function applyConfig(nextCfg) {
    cfg = nextCfg;
    ceramicMat.color.set(cfg.palette.glass).multiplyScalar(0.94);
    redMat.color.set(cfg.palette.liquid).multiplyScalar(0.78);
    goldMat.color.set(cfg.palette.accent);
    warmLight.color.set(cfg.palette.glow);
    glowParam = clamp(cfg.params.glow ?? 0.7, 0.2, 1.2);
    const collarOn = cfg.params.collar !== false;
    collar.visible = collarOn;
    bellGroup.visible = collarOn;
  }
  applyConfig(cfg);

  function setLevel(v) {
    glowParam = clamp(0.3 + v * 0.9, 0.2, 1.2);
  }

  function donate(_evt, power = 1.0) {
    waveSpring.impulse(0.7 + power * 0.6);
    bellSpring.impulse((Math.random() > 0.5 ? 1 : -1) * (1.2 + power));
    bounceSpring.impulse(1.4 + power * 1.2);
    flashEnergy = clamp(flashEnergy + 0.8 + power * 0.5, 0, 2.0);
    const c1 = new THREE.Color(cfg.palette.glow);
    const c2 = new THREE.Color(cfg.palette.accent);
    const count = Math.round(16 + power * 22);
    for (let i = 0; i < count; i++) {
      const col = Math.random() > 0.5 ? [c1.r * 1.6, c1.g * 1.6, c1.b * 1.6] : [c2.r * 1.5, c2.g * 1.5, c2.b * 1.5];
      motes.spawn({
        x: 0.44 + (Math.random() - 0.5) * 0.3,
        y: 0.7 + Math.random() * 0.3,
        z: 0.06 + (Math.random() - 0.5) * 0.2,
        vx: (Math.random() - 0.5) * 0.7,
        vy: 0.5 + Math.random() * 0.9,
        vz: (Math.random() - 0.5) * 0.5,
        size: 0.5 + Math.random() * 0.8,
        ttl: 1.0 + Math.random() * 1.0,
        color: col,
        alpha: 1.0,
      });
    }
  }

  function update(dt, t) {
    const idle = cfg.behavior.idle !== false;
    const waveSpeed = clamp(cfg.params.waveSpeed ?? 1.0, 0.4, 2.5);
    const wave = waveSpring.step(dt);
    const bellSwing = bellSpring.step(dt);
    const bounce = bounceSpring.step(dt);
    flashEnergy *= Math.exp(-dt * 1.7);

    // ── The beckoning wave ──
    // Phase always advances (a maneki never truly stops), but the amplitude is
    // lazy at idle and springs up on donation; the speed follows the slider.
    wavePhase += dt * waveSpeed * (2.4 + flashEnergy * 5.0);
    const amp = (idle ? 0.1 : 0.03) + wave * 0.85;
    pawPivot.rotation.z = -0.24 + Math.sin(wavePhase) * amp;
    pawPivot.rotation.x = Math.sin(wavePhase * 0.5) * amp * 0.18;

    // ── Bell, bounce, breathing ──
    bellGroup.rotation.x = bellSwing * 0.55 + (idle ? Math.sin(t * 1.7) * 0.05 : 0);
    bellGroup.rotation.z = bellSwing * 0.35;
    const breathe = idle ? Math.sin(t * 1.15) * 0.014 : 0;
    const sy = 1 + breathe + bounce * 0.1;
    const sxz = 1 / Math.sqrt(Math.max(0.4, sy)); // volume preservation
    body.scale.set(sxz, sy, sxz);
    // The head furniture rides the bounce: ears and face sit on the same squash.
    for (const e of ears) {
      e.pivot.scale.set(sxz, sy, sxz);
      // Occasional sharp ear twitch: a high-power sine gate, mostly zero.
      const twitch = Math.pow(Math.max(0, Math.sin(t * 0.8 + e.side * 2.4)), 24) * 0.16;
      e.pivot.rotation.z = e.baseZ + twitch * e.side;
    }

    // ── Glow ──
    const energy = glowParam * (0.7 + flashEnergy * 0.9);
    warmLight.intensity = 0.5 + energy * 1.4;
    studio.setCoreLight(cfg.palette.glow, 0.45 + energy * 0.75);
    ceramicMat.emissive = ceramicMat.emissive || new THREE.Color();
    ceramicMat.emissive.set(cfg.palette.glow);
    ceramicMat.emissiveIntensity = flashEnergy * 0.12;

    motes.step(dt, (i, i3, h, age01, pos, vel, sizes, alphas, seed) => {
      pos[i3] += vel[i3] * h;
      pos[i3 + 1] += (vel[i3 + 1] - 0.5 * h) * h;
      pos[i3 + 2] += vel[i3 + 2] * h;
      vel[i3 + 1] *= Math.exp(-h * 0.7);
      alphas[i] = Math.sin(age01 * Math.PI) * (0.6 + 0.4 * Math.sin(t * 5 + seed[i]));
    });
  }

  function dispose() {
    motes.dispose();
    bodyGeo.dispose();
    earGeo.dispose();
    innerEarGeo.dispose();
    eyeGeo.dispose();
    nose.geometry.dispose();
    smile.geometry.dispose();
    collar.geometry.dispose();
    bell.geometry.dispose();
    bellBand.geometry.dispose();
    armGeo.dispose();
    paw.geometry.dispose();
    toeGeo.dispose();
    restArm.geometry.dispose();
    restPaw.geometry.dispose();
    footGeo.dispose();
    ceramicMat.dispose();
    redMat.dispose();
    goldMat.dispose();
    faceMat.dispose();
  }

  return { object3d: root, update, donate, setLevel, applyConfig, dispose };
}