import { clamp } from '../core/format.js';
import { closedTentacle, makeRng } from '../gfx/organic.js';

/**
 * 24. MERMAID'S JELLY (`jelly`)
 *
 * A bioluminescent jellyfish: translucent bell, oral arms, trailing tentacles and drifting
 * plankton.
 *
 * Three decisions are worth explaining, because the obvious implementation of each is a
 * trap this project has already fallen into once:
 *
 * 1. The bell is a CLOSED dome, not a hemisphere. `SphereGeometry(thetaLength: PI/2)` is
 *    an open sheet: from below you see the back faces, which FrontSide culls, and from
 *    above the rim shows a raw edge. The bell here is built from a cross-section that
 *    walks the outside up to the apex and the inside back down to the rim, so it has real
 *    thickness — which is also what `transmission` needs to refract anything at all.
 * 2. The bell material stays in the OPAQUE pass (`transparent: false`). Three.js draws
 *    transmissive materials before ordinary transparent ones and does not sort them
 *    against each other, so a transmissive *and* transparent bell would punch the
 *    tentacles out of the picture. Opacity is done with `transmission` + a Fresnel alpha
 *    floor instead.
 * 3. Tentacle sway is a cheap in-place vertex sweep, and the "squash & stretch" is a
 *    volume-preserving spring, not a hand-timed tween.
 */
export function createJellyWidget(ctx, initialCfg) {
  const { THREE, materials, particles, physics, studio } = ctx;
  let cfg = initialCfg;

  // Rim geometry is shared by the bell builder, the tentacles and the oral arms so the
  // three can never disagree again (they did: the arms started 0.19 inside the rim radius).
  const RIM_R = 0.78; // radius of the dome where it meets the lip
  const RIM_FLARE = 0.012; // the lip itself flares this much further out
  const RIM_EDGE_R = RIM_R + RIM_FLARE; // the true silhouette radius: what tentacles touch
  const APEX_Y = 0.62;
  const BELL_ANCHOR_Y = 0.42; // the bell's own local origin, one rim-height above the rim
  const RIM_LOCAL_Y = 0.012; // y of the rim inside the bell's own geometry
  const RIM_Y = BELL_ANCHOR_Y + RIM_LOCAL_Y; // the rim anchor sits exactly on the rim ellipse
  const RIM_INNER_FACTOR = 0.86; // oral arms sprout a little inboard of the very edge

  const root = new THREE.Group();
  root.position.y = 0.58;
  const pivot = new THREE.Group();
  root.add(pivot);

  // Bell is animated around this empty so the squash pivots on the rim, not on the apex.
  const bellAnchor = new THREE.Group();
  bellAnchor.position.y = BELL_ANCHOR_Y;
  pivot.add(bellAnchor);

  // Everything that must touch the bell hangs off ONE anchor that sits exactly on the rim
  // ellipse. Tentacles and oral arms used to be positioned independently (y 0.052 and 0.42,
  // radius 0.42/0.56 against a rim radius of 0.752), so they visibly detached from the bell.
  // The rim must also follow the squash: the bell's sxz is 1/sqrt(sy), so a fixed rim would
  // drift out of contact the moment the bell contracts. `rimAnchor` carries the same scale.
  const rimAnchor = new THREE.Group();
  rimAnchor.position.y = RIM_Y;
  pivot.add(rimAnchor);
  const rimScratch = new THREE.Vector3();

  // ── Bell ─────────────────────────────────────────────────────────────────────
  // Cross-section of a jelly bell: flared rim, domed top, thickened shoulder, and an
  // inner surface coming back down. Starts and ends on the axis => closed solid.
  const bellSection = [];
  const BELL_SEGS = 22;
  for (let i = 0; i <= BELL_SEGS; i++) {
    const u = i / BELL_SEGS; // 0 at apex .. 1 at rim
    const r = RIM_R * Math.sin((u * Math.PI) / 2) ** 0.85;
    // Dome: highest at the apex, flattening towards the rim, with a slight bell flare.
    const y = APEX_Y * Math.cos((u * Math.PI) / 2) ** 1.35;
    const ripple = Math.sin(u * Math.PI * 5) * 0.012 * u; // subtle living scallop
    bellSection.push([Math.max(0.004, r), y + ripple]);
  }
  // Rim lip, then the inner surface back up to the apex.
  const lipR = bellSection[BELL_SEGS][0];
  const inner = [];
  for (let i = BELL_SEGS; i >= 0; i--) {
    const u = i / BELL_SEGS;
    // The inner skin must clear the outer one by a real gap at the apex too, otherwise the
    // two surfaces are coincident near the top and z-fight into a fan of bright spokes
    // (visible in the CPU preview as radiating lines all over the dome). The gap therefore
    // stays constant in Y instead of vanishing where u -> 0.
    const r = Math.max(0.004, bellSection[i][0] - (0.075 + 0.035 * Math.sin(u * Math.PI)));
    const y = bellSection[i][1] + 0.085 + 0.045 * u;
    inner.push([r, y]);
  }
  const closedBell = [
    [0.0, APEX_Y + 0.105],
    ...inner,
    [lipR + RIM_FLARE, 0.012],
    ...[...bellSection].reverse(),
    [0.0, APEX_Y + 0.002],
  ];

  const bellGeo = new THREE.LatheGeometry(
    closedBell.map(([r, y]) => new THREE.Vector2(r, y)),
    72
  );
  bellGeo.computeVertexNormals();

  // Physical jelly: transmission (real refraction of the tentacles behind it) + a
  // Fresnel alpha floor, kept in the OPAQUE pass on purpose (see note 2 above).
  const bellMat = materials.createOpticalGlassMaterial({
    color: cfg.palette.glass,
    attenuationColor: cfg.palette.liquid,
    attenuationDistance: 1.6,
    transmission: 0.92,
    ior: 1.33,
    thickness: 1.1,
    roughness: 0.06,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    iridescence: 0.55,
    iridescenceIOR: 1.28,
    dispersion: 0.16,
    envMapIntensity: 1.9,
    fresnelAlpha: 0.55,
    baseAlpha: 0.2,
  });
  bellMat.emissive = new THREE.Color(cfg.palette.glow);
  bellMat.emissiveIntensity = 0.3;

  const bell = new THREE.Mesh(bellGeo, bellMat);
  bell.renderOrder = 4;
  bellAnchor.add(bell);

  // Inner luminous core: an opaque emissive blob deep inside the bell. Being opaque it is
  // rendered into the transmission pass, so the bell genuinely refracts it.
  const coreMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(cfg.palette.glow),
    emissive: new THREE.Color(cfg.palette.glow),
    emissiveIntensity: 2.4,
    roughness: 0.25,
    metalness: 0.0,
  });
  const coreMesh = new THREE.Mesh(new THREE.SphereGeometry(0.17, 24, 18), coreMat);
  coreMesh.position.y = 0.26;
  coreMesh.scale.set(1.25, 0.62, 1.25);
  bellAnchor.add(coreMesh);

  // ── Oral arms (4 broad, frilly ribbons under the bell) ───────────────────────
  const armMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(cfg.palette.liquid),
    emissive: new THREE.Color(cfg.palette.glow),
    emissiveIntensity: 0.65,
    roughness: 0.35,
    metalness: 0.0,
    side: THREE.DoubleSide,
    // Semi-transparency here is safe: `transparent` materials are drawn after the
    // transmissive bell and are sorted back-to-front among themselves.
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });

  const arms = [];
  const ARM_COUNT = 4;
  for (let i = 0; i < ARM_COUNT; i++) {
    const a = (i / ARM_COUNT) * Math.PI * 2 + 0.4;
    const segs = 14;
    const built = closedTentacle(THREE, {
      length: 0.92, // below the bell, inside the frame budget
      baseRadius: 0.055,
      tipRadius: 0.012,
      sway: 0.10,
      curl: 0.10,
      phase: a,
      segments: segs,
      radialSegments: 10,
    });
    // Flatten the tube into a ribbon: oral arms are broad, not round. The spine itself is
    // NOT re-authored here — `sweepTentacle` below animates `built.spine`, so hand-building
    // a second spine used to diverge from the geometry it was supposed to drive.
    const pos = built.geometry.attributes.position;
    for (let v = 0; v < pos.count; v++) pos.setX(v, pos.getX(v) * 2.6);
    pos.needsUpdate = true;
    built.geometry.computeVertexNormals();

    const mesh = new THREE.Mesh(built.geometry, armMat);
    // Sprout from the rim itself, a little inboard so the ribbon emerges *from* the bell
    // wall instead of being clipped by it.
    const rr = RIM_EDGE_R * RIM_INNER_FACTOR;
    mesh.position.set(Math.cos(a) * rr, 0, Math.sin(a) * rr);
    mesh.rotation.y = -a; // ribbon's broad face turned tangentially
    mesh.renderOrder = 5;
    rimAnchor.add(mesh);
    arms.push({
      mesh,
      baseSpine: built.spine.map((p) => p.clone()),
      curvePts: built.spine.map((p) => p.clone()),
      radiusAt: built.radiusAt,
      segs,
      rad: 10,
      phase: a,
    });
  }

  // ── Trailing tentacles (thin, long, glowing tips) ────────────────────────────
  const tentacleMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(cfg.palette.liquid),
    emissive: new THREE.Color(cfg.palette.glow),
    emissiveIntensity: 1.2,
    roughness: 0.3,
    metalness: 0.0,
  });
  const tipMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(cfg.palette.glow),
    toneMapped: false,
  });
  const tipGeo = new THREE.SphereGeometry(0.022, 10, 8);

  const rng = makeRng(424242);
  const tentacles = [];
  const TENT_COUNT = 10;
  for (let i = 0; i < TENT_COUNT; i++) {
    const a = (i / TENT_COUNT) * Math.PI * 2 + 0.15;
    // Exactly on the rim: the filaments used to start 0.19-0.33 inside it and hung in the
    // air. The 0.005 bury keeps the tube's base cap tucked into the lip instead of
    // hovering a hair outside it.
    const r = RIM_EDGE_R - 0.005 - (i % 2) * 0.006;
    // Tentacles hang below the bell; the bell claims the upper half of the frame, so the
    // filaments must stay under ~1.0 or they run out of the bottom of the view.
    const length = 0.92 + rng() * 0.34;
    const built = closedTentacle(THREE, {
      length,
      baseRadius: 0.017,
      tipRadius: 0.004,
      sway: 0.42 + rng() * 0.2,
      curl: 0.3,
      phase: rng() * Math.PI * 2,
      segments: 20,
      radialSegments: 6,
    });
    const mesh = new THREE.Mesh(built.geometry, tentacleMat);
    mesh.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
    rimAnchor.add(mesh);

    const tip = new THREE.Mesh(tipGeo, tipMat);
    tip.position.copy(built.spine[built.spine.length - 1]).add(mesh.position);
    rimAnchor.add(tip);

    tentacles.push({
      mesh,
      tip,
      baseSpine: built.spine.map((p) => p.clone()),
      curvePts: built.spine.map((p) => p.clone()),
      radiusAt: built.radiusAt,
      segs: 20,
      rad: 6,
      base: mesh.position.clone(),
      phase: rng() * Math.PI * 2,
      speed: 0.7 + rng() * 0.5,
      length,
    });
  }

  // ── Inner light ──────────────────────────────────────────────────────────────
  const coreLight = new THREE.PointLight(new THREE.Color(cfg.palette.glow), 1.4, 5.0, 2.0);
  coreLight.position.set(0, 0.34, 0);
  pivot.add(coreLight);

  // ── Plankton ─────────────────────────────────────────────────────────────────
  const plankton = particles.createParticleField(THREE, {
    maxCount: 120,
    texture: materials.getStarTexture(),
    baseSize: 12,
    additive: true,
    renderOrder: 8,
  });
  root.add(plankton.points);

  const drifters = [];
  for (let i = 0; i < 34; i++) {
    drifters.push({
      a: rng() * Math.PI * 2,
      r: 0.55 + rng() * 0.85,
      y: -1.1 + rng() * 2.4,
      s: 0.35 + rng() * 0.9,
      p: rng() * Math.PI * 2,
      v: 0.15 + rng() * 0.3,
    });
  }
  const drifterGeo = new THREE.SphereGeometry(0.018, 8, 6);
  const drifterMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(cfg.palette.glow),
    transparent: true,
    opacity: 0.85,
    toneMapped: false,
  });
  const drifterMesh = new THREE.InstancedMesh(drifterGeo, drifterMat, drifters.length);
  drifterMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  drifterMesh.frustumCulled = false;
  drifterMesh.renderOrder = 7;
  root.add(drifterMesh);
  const drifterDummy = new THREE.Object3D();

  // ── State ────────────────────────────────────────────────────────────────────
  // Volume-preserving jelly spring: driven slightly, so the idle pulse is a real
  // oscillation rather than a hand-authored sine (the user's "elastic out" phase after a
  // donation comes out of this for free, and it never overshoots into a flat pancake).
  const squashSpring = new physics.Spring1D(0, { stiffness: 130, damping: 5.2, min: -0.55, max: 0.55 });
  const flashSpring = new physics.Spring1D(0, { stiffness: 90, damping: 9.0, min: 0, max: 2.4 });
  let flashEnergy = 0;
  let goalGlow = 0.5;
  let planktonAccum = 0;

  function applyConfig(nextCfg) {
    cfg = nextCfg;
    const glow = new THREE.Color(cfg.palette.glow);
    bellMat.color.set(cfg.palette.glass);
    bellMat.attenuationColor.set(cfg.palette.liquid);
    bellMat.emissive.set(glow);
    coreMat.color.set(glow);
    coreMat.emissive.set(glow);
    armMat.color.set(cfg.palette.liquid);
    armMat.emissive.set(glow);
    tentacleMat.color.set(cfg.palette.liquid);
    tentacleMat.emissive.set(glow);
    tipMat.color.set(glow);
    drifterMat.color.set(glow);
    coreLight.color.set(glow);
    goalGlow = cfg.params.glow ?? 0.6;
    tentacleMat.emissiveIntensity = 0.6 + goalGlow * 1.3;
    armMat.emissiveIntensity = 0.35 + goalGlow * 0.8;
  }
  applyConfig(cfg);

  function setLevel(v) {
    goalGlow = clamp(0.25 + v * 0.95, 0.1, 1.2);
  }

  function spawnPlankton(power = 0.5) {
    const a = rng() * Math.PI * 2;
    const r = 0.2 + rng() * 0.6;
    const c1 = new THREE.Color(cfg.palette.glow);
    plankton.spawn({
      x: Math.cos(a) * r,
      y: 0.1 + rng() * 0.5,
      z: Math.sin(a) * r,
      vx: Math.cos(a) * (0.2 + rng() * 0.5) * (0.5 + power),
      vy: (0.3 + rng() * 0.7) * (0.6 + power),
      vz: Math.sin(a) * (0.2 + rng() * 0.5) * (0.5 + power),
      size: 0.35 + rng() * 0.7,
      ttl: 1.4 + rng() * 1.4,
      color: [c1.r * 1.6, c1.g * 1.6, c1.b * 1.6],
      alpha: 1.0,
    });
  }

  function donate(_evt, power = 1.0) {
    // Bell contraction wave: the classic jellyfish "beat". Spring impulse -> squash, then
    // the rebound produces the stretch for free.
    squashSpring.impulse(-3.4 * power);
    flashSpring.impulse(2.8 * power);
    flashEnergy = clamp(flashEnergy + 0.8 + power * 0.5, 0, 2.2);
    // Burst of plankton and a ring of bubbles from the rim.
    const c1 = new THREE.Color(cfg.palette.glow);
    const ring = Math.round(18 + power * 10);
    for (let i = 0; i < ring; i++) {
      const a = (i / ring) * Math.PI * 2;
      plankton.spawn({
        x: Math.cos(a) * 0.66,
        y: 0.04,
        z: Math.sin(a) * 0.66,
        vx: Math.cos(a) * (0.9 + power * 0.9),
        vy: 0.35 + power * 0.5,
        vz: Math.sin(a) * (0.9 + power * 0.9),
        size: 0.7 + rng() * 0.7,
        ttl: 1.6 + rng() * 0.8,
        color: [c1.r * 1.7, c1.g * 1.7, c1.b * 1.7],
        alpha: 1.0,
      });
    }
    for (let i = 0; i < 16; i++) spawnPlankton(0.7 + power * 0.5);
  }

  const tangent = new THREE.Vector3();
  const basisX = new THREE.Vector3();
  const basisY = new THREE.Vector3();
  const worldUp = new THREE.Vector3(0, 1, 0);
  const worldSide = new THREE.Vector3(1, 0, 0);

  /** Sweeps an existing tapered tube along an animated spine (no allocations). */
  function sweepTentacle(record, time, beat, amp) {
    const { segs, rad, radiusAt, baseSpine, curvePts, mesh } = record;
    for (let s = 0; s <= segs; s++) {
      const u = s / segs;
      const p = baseSpine[s];
      // Two waves travelling down the arm; `beat` adds a radial kick on each contraction.
      const wave = Math.sin(time * 1.6 + record.phase + u * 3.4) * amp * u * u;
      const kick = beat * 0.16 * u * u;
      curvePts[s].set(
        p.x + wave + Math.cos(record.phase) * kick,
        p.y + Math.abs(wave) * 0.18,
        p.z + Math.sin(time * 1.35 + record.phase + u * 3.0) * amp * u * u
      );
    }
    const pos = mesh.geometry.attributes.position;
    for (let s = 0; s <= segs; s++) {
      const c = curvePts[s];
      const prev = curvePts[Math.max(0, s - 1)];
      const next = curvePts[Math.min(segs, s + 1)];
      tangent.copy(next).sub(prev).normalize();
      const up = Math.abs(tangent.y) > 0.9 ? worldSide : worldUp;
      basisX.crossVectors(up, tangent).normalize();
      basisY.crossVectors(tangent, basisX).normalize();
      const r = radiusAt(s / segs);
      for (let k = 0; k <= rad; k++) {
        const ang = (k / rad) * Math.PI * 2;
        const ca = Math.cos(ang) * r;
        const sa = Math.sin(ang) * r;
        const idx = s * (rad + 1) + k;
        pos.setXYZ(
          idx,
          c.x + basisX.x * ca + basisY.x * sa,
          c.y + basisX.y * ca + basisY.y * sa,
          c.z + basisX.z * ca + basisY.z * sa
        );
      }
    }
    pos.needsUpdate = true;
    mesh.geometry.computeVertexNormals();
  }

  function update(dt, t) {
    const idle = cfg.behavior.idle !== false;
    const squash = squashSpring.step(dt);
    const flash = flashSpring.step(dt);
    flashEnergy *= Math.exp(-dt * 1.45);

    // ── Bell: volume-preserving squash & stretch ──
    // The idle pulse is a small oscillation injected into the same spring, so idle and
    // donation motion share one physical model instead of fighting each other.
    const idleBeat = idle ? Math.sin(t * 1.25) * 0.055 : 0;
    const sy = clamp(0.92 + squash + idleBeat, 0.42, 1.4);
    const sxz = 1 / Math.sqrt(sy); // volume preservation
    bell.scale.set(sxz, sy, sxz);
    coreMesh.scale.set(1.25 * sxz, 0.62 * sy, 1.25 * sxz);
    coreMesh.position.y = 0.26 * sy;

    // The bell also drifts and tilts a little, like it is suspended in water.
    bellAnchor.position.y = BELL_ANCHOR_Y + (idle ? Math.sin(t * 0.9) * 0.035 : 0);

    // Keep the rim anchor glued to the *deformed* rim. The rim point lives RIM_LOCAL_Y up
    // inside the bell, so it both stretches by `sy` AND swings with the bell's tilt around
    // the bell's own pivot — rotating the anchor about its own origin instead was off by
    // ~0.05 during the squash. Hence: same rotation, and a position computed by applying
    // that rotation to the offset.
    rimAnchor.rotation.copy(bellAnchor.rotation);
    rimScratch.set(0, RIM_LOCAL_Y * sy, 0).applyEuler(bellAnchor.rotation);
    rimAnchor.position.set(
      bellAnchor.position.x + rimScratch.x,
      bellAnchor.position.y + rimScratch.y,
      bellAnchor.position.z + rimScratch.z
    );
    rimAnchor.scale.set(sxz, 1, sxz);
    bellAnchor.rotation.z = idle ? Math.sin(t * 0.62) * 0.05 : 0;
    bellAnchor.rotation.x = idle ? Math.cos(t * 0.53) * 0.04 : 0;

    // ── Luminescence ──
    const energy = 0.28 + goalGlow * 0.7 + flash * 0.6 + flashEnergy * 0.9;
    bellMat.emissiveIntensity = 0.16 + energy * 0.5;
    coreMat.emissiveIntensity = 1.4 + energy * 2.2;
    tentacleMat.emissiveIntensity = 0.5 + energy * 1.5;
    armMat.opacity = clamp(0.58 + energy * 0.16, 0.4, 0.9);
    coreLight.intensity = 1.0 + energy * 2.0;
    studio.setCoreLight(cfg.palette.glow, 1.6 + energy * 1.1 + flashEnergy * 2.0);

    // ── Arms & tentacles ──
    const amp = (idle ? 0.1 : 0.02) + flash * 0.06;
    for (const arm of arms) sweepTentacle(arm, t, squash, amp * 1.5);
    for (const tc of tentacles) {
      sweepTentacle(tc, t, squash, amp * 2.2);
      // Tips glow and drift with the arm they belong to.
      tc.tip.position.copy(tc.curvePts[tc.segs]).add(tc.base);
      const s = 0.7 + energy * 0.5 + Math.sin(t * 2.8 + tc.phase) * 0.12;
      tc.tip.scale.setScalar(clamp(s, 0.4, 2.2));
    }

    // ── Plankton ring ──
    for (let i = 0; i < drifters.length; i++) {
      const d = drifters[i];
      d.a += dt * d.v * 0.35;
      d.y += Math.sin(t * 0.7 + d.p) * dt * 0.12;
      if (d.y > 1.25) d.y = -1.15;
      drifterDummy.position.set(
        Math.cos(d.a + t * 0.1) * d.r,
        d.y,
        Math.sin(d.a + t * 0.1) * d.r
      );
      const twinkle = 0.55 + 0.45 * Math.sin(t * 2.2 + d.p);
      drifterDummy.scale.setScalar(d.s * (0.6 + twinkle * 0.7));
      drifterDummy.updateMatrix();
      drifterMesh.setMatrixAt(i, drifterDummy.matrix);
    }
    drifterMesh.instanceMatrix.needsUpdate = true;

    if (idle) {
      planktonAccum += dt * (3.0 + flash * 14);
      while (planktonAccum >= 1) {
        planktonAccum -= 1;
        spawnPlankton(0.25 + flash * 0.5);
      }
    }

    plankton.step(dt, (i, i3, h, age01, pos, vel, sizes, alphas, seed) => {
      pos[i3] += (vel[i3] + Math.sin(t * 1.3 + seed[i]) * 0.08) * h;
      pos[i3 + 1] += (vel[i3 + 1] - 0.25) * h; // gently sinking, like plankton
      pos[i3 + 2] += (vel[i3 + 2] + Math.cos(t * 1.1 + seed[i]) * 0.08) * h;
      alphas[i] = Math.sin(age01 * Math.PI) * 0.85;
    });
  }

  function dispose() {
    plankton.dispose();
    bellGeo.dispose();
    bellMat.dispose();
    coreMat.dispose();
    coreMesh.geometry.dispose();
    armMat.dispose();
    tentacleMat.dispose();
    tipMat.dispose();
    tipGeo.dispose();
    drifterGeo.dispose();
    drifterMat.dispose();
    drifterMesh.dispose?.();
    for (const arm of arms) arm.mesh.geometry.dispose();
    for (const tc of tentacles) tc.mesh.geometry.dispose();
  }

  return { object3d: root, update, donate, setLevel, applyConfig, dispose };
}
