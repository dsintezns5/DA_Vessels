import { clamp } from '../core/format.js';
import { closedTentacle, latheFromSection, makeRng } from '../gfx/organic.js';

/**
 * 23. GLOWING SEA ANEMONE (`anemone`)
 *
 * A rock foot with a fleshy column and a crown of glowing tentacles.
 *
 * The tentacles are real tapered tubes, not cones: a cone has a hard rim where it meets
 * the column and reads as a party hat. Each tentacle also carries a bulbous tip with a
 * hot emissive bead inside, which is what actually makes an anemone look bioluminescent —
 * the light is concentrated at the ends, not smeared over the whole arm.
 *
 * Motion is procedural, not physical: every tentacle stores its rest spine and re-derives
 * its control points each frame from two travelling waves (a fast ripple plus a slow
 * sway), so the crown breathes like a single organism instead of 12 independent sticks.
 */
export function createAnemoneWidget(ctx, initialCfg) {
  const { THREE, materials, particles, physics, studio } = ctx;
  let cfg = initialCfg;

  const TENTACLES = 13;
  const root = new THREE.Group();
  root.position.y = -0.20;
  const pivot = new THREE.Group();
  root.add(pivot);

  // ── Rock foot ────────────────────────────────────────────────────────────────
  const rockMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#7d6fa6'),
    roughness: 0.6,
    metalness: 0.15,
    bumpMap: materials.getHammeredBumpTexture(),
    bumpScale: 0.05,
    envMapIntensity: 1.2,
  });
  // Closed section: rock base -> rounded edge -> slightly domed top -> axis.
  // A dome with a wide skirt, sitting UNDER the column: the previous section was a flat
  // slab whose top was buried inside the column, so from the near-horizontal engine camera
  // it read as a black hockey puck. The stone now rises into a cone the column grows out of.
  // Compact stone. The first version was a full unit wide with its top at y = -0.42; from
  // the engine's near-horizontal camera that skirt filled the lower third of the frame and
  // occluded the whole crown of arms, so the widget read as "a black pie with a mushroom".
  const rockSection = [
    [0.0, -0.78],
    [0.42, -0.78],
    [0.62, -0.73],
    [0.70, -0.64],
    [0.66, -0.54],
    [0.56, -0.45],
    [0.40, -0.36],
    [0.22, -0.30],
    [0.0, -0.28],
  ];
  const rock = new THREE.Mesh(latheFromSection(THREE, rockSection, 56), rockMat);
  pivot.add(rock);

  // ── Fleshy column ────────────────────────────────────────────────────────────
  const columnMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(cfg.palette.glass),
    roughness: 0.32,
    metalness: 0.0,
    clearcoat: 0.7,
    clearcoatRoughness: 0.2,
    sheen: 0.6,
    sheenColor: new THREE.Color(cfg.palette.glow),
    sheenRoughness: 0.55,
    emissive: new THREE.Color(cfg.palette.liquid),
    emissiveIntensity: 0.35,
    envMapIntensity: 1.5,
  });
  // Column profile: a narrow stalk rising out of the rock, flaring into an open oral disc.
  // Section order matters — walking it the wrong way turns the lathe inside out and the
  // crown renders as a closed hat over the tentacles (that is exactly what happened:
  // the arms were geometrically on top but hidden INSIDE the column).
  //   [radius, y] from the stalk's foot (y = -0.62) up to the mouth (y = 0.30).
  const columnSection = [
    [0.00, -0.30],
    [0.22, -0.30],
    [0.25, -0.24],
    [0.22, -0.10],
    [0.23, 0.04],
    [0.28, 0.18],
    [0.36, 0.30],
    [0.45, 0.40],
    [0.52, 0.48],
    [0.56, 0.55],
    [0.50, 0.60],
    [0.28, 0.62],
    [0.00, 0.62],
  ];
  const columnGeo = latheFromSection(THREE, columnSection, 48);
  const column = new THREE.Mesh(columnGeo, columnMat);
  // The stalk is tall on purpose: the crown of arms must clear the rock's skirt, which is
  // one full unit wide, or the arms sprout out of the stone instead of out of the mouth.
  // The stalk's foot must sit ON the stone (its top is at y = -0.28), not float above it.
  column.position.y = 0.02;
  pivot.add(column);

  // ── Tentacles ────────────────────────────────────────────────────────────────
  const tentacleMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(cfg.palette.liquid),
    emissive: new THREE.Color(cfg.palette.glow),
    emissiveIntensity: 1.1,
    roughness: 0.42,
    metalness: 0.0,
    // Tubes are closed by their caps, so FrontSide is enough and cheaper.
    side: THREE.FrontSide,
  });

  // Hot tip beads: tiny emissive spheres that carry the actual "glow point".
  const tipMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(cfg.palette.glow),
    toneMapped: false,
  });
  const tipGeo = new THREE.SphereGeometry(0.05, 12, 8);

  const rng = makeRng(90210);
  const tentacles = [];
  for (let i = 0; i < TENTACLES; i++) {
    // Two rings: an inner crown of shorter arms and an outer ring of long ones.
    const ring = i % 2;
    const angle = (i / TENTACLES) * Math.PI * 2 + (ring ? 0.24 : 0);
    const baseR = ring === 0 ? 0.16 : 0.38;
    // Frame budget: the engine camera shows about ±1.8 units vertically at the widget's
    // distance, and the rock already uses the lower third, so the arms must stay ~0.8-1.0.
    const length = (ring === 0 ? 0.80 : 0.98) + rng() * 0.16;
    const phase = rng() * Math.PI * 2;

    const built = closedTentacle(THREE, {
      length,
      baseRadius: ring === 0 ? 0.062 : 0.055,
      tipRadius: 0.012,
      // Sway is a fraction of the arm's length, and the geometry uses it quadratically:
      // at 0.4 every arm curved ~45% sideways and the crown tangled into a knot.
      sway: 0.12 + rng() * 0.08,
      curl: 0.22,
      phase,
      segments: 18,
      radialSegments: 7,
    });

    const group = new THREE.Group();
    // Seat = the mouth of the column above (its rim sits at world y ≈ 0.92).
    // Seat = the column's mouth: column local rim (0.44) + column.position.y (0.46).
    group.position.set(Math.cos(angle) * baseR, 0.64, Math.sin(angle) * baseR);
    // Tentacles are modelled hanging along -Y, so they must be turned 180° about X to
    // rise out of the column. Getting this wrong is silent: the arms simply disappear
    // into the rock, and the render still looks "plausible" from the front.
    // Euler order matters here: with 'YXZ' the splay is applied in the already-rotated
    // frame, so every arm leaned sideways by the same screen-space angle instead of
    // radially outwards — the crown looked like it was combed to one side. 'XYZ' applies
    // the tilt first (about world X) and then swivels it round to its own azimuth.
    const splay = ring === 0 ? 0.42 : 0.72;
    group.rotation.order = 'XYZ';
    group.rotation.x = Math.PI - splay; // mostly upright, leaning outwards
    group.rotation.y = angle;
    group.rotation.z = 0;

    const mesh = new THREE.Mesh(built.geometry, tentacleMat);
    group.add(mesh);

    const capGeo = new THREE.SphereGeometry(built.caps[0].radius, 8, 6);
    const capBase = new THREE.Mesh(capGeo, tentacleMat);
    capBase.position.copy(built.caps[0].position);
    group.add(capBase);

    const tip = new THREE.Mesh(tipGeo, tipMat);
    const tipPos = built.spine[built.spine.length - 1];
    tip.position.copy(tipPos);
    tip.scale.setScalar(0.6 + rng() * 0.6);
    group.add(tip);

    pivot.add(group);
    tentacles.push({
      group,
      mesh,
      tip,
      capGeo,
      baseSpine: built.spine.map((p) => p.clone()),
      length,
      phase,
      angle,
      ring,
      speed: 0.85 + rng() * 0.5,
      radiusAt: built.radiusAt,
      segs: 18,
      rad: 7,
      curvePts: built.spine.map((p) => p.clone()),
      restY: group.position.y,
      restRotZ: group.rotation.z,
      restRotX: group.rotation.x,
      splay,
    });
  }

  // ── Inner glow light (inside the column, lights the tentacles from below) ────
  const coreLight = new THREE.PointLight(new THREE.Color(cfg.palette.glow), 1.6, 4.5, 2.0);
  coreLight.position.set(0, 0.34, 0);
  pivot.add(coreLight);

  // ── Bubble ring particles ────────────────────────────────────────────────────
  const bubbles = particles.createParticleField(THREE, {
    maxCount: 80,
    texture: materials.getBubbleTexture(),
    baseSize: 16,
    additive: true,
    renderOrder: 9,
  });
  pivot.add(bubbles.points);

  const sparkles = particles.createParticleField(THREE, {
    maxCount: 70,
    texture: materials.getStarTexture(),
    baseSize: 14,
    additive: true,
    renderOrder: 8,
  });
  pivot.add(sparkles.points);

  // ── State ────────────────────────────────────────────────────────────────────
  const burstSpring = new physics.Spring1D(0, { stiffness: 70, damping: 8.5, min: 0, max: 1.8 });
  let flashEnergy = 0;
  let goalGlow = 0.55;
  let bubbleAccum = 0;
  let sparkAccum = 0;

  function applyConfig(nextCfg) {
    cfg = nextCfg;
    const glow = new THREE.Color(cfg.palette.glow);
    columnMat.color.set(cfg.palette.glass);
    columnMat.sheenColor.set(glow);
    columnMat.emissive.set(cfg.palette.liquid);
    tentacleMat.color.set(cfg.palette.liquid);
    tentacleMat.emissive.set(glow);
    tentacleMat.emissiveIntensity = 0.5 + (cfg.params.glow ?? 0.8) * 1.4;
    tipMat.color.set(glow);
    coreLight.color.set(glow);
    rockMat.color.set(cfg.palette.accent ?? '#2a2640');
    goalGlow = cfg.params.glow ?? 0.8;
  }
  applyConfig(cfg);

  function setLevel(v) {
    goalGlow = clamp(0.25 + v * 0.95, 0.1, 1.2);
  }

  function spawnBubble(power = 0.5) {
    const a = rng() * Math.PI * 2;
    const r = 0.1 + rng() * 0.34;
    const c1 = new THREE.Color(cfg.palette.glow);
    bubbles.spawn({
      x: Math.cos(a) * r,
      y: 0.3 + rng() * 0.25,
      z: Math.sin(a) * r,
      vx: Math.cos(a) * (0.25 + rng() * 0.5) * (0.5 + power),
      vy: (0.55 + rng() * 0.9) * (0.6 + power * 0.9),
      vz: Math.sin(a) * (0.25 + rng() * 0.5) * (0.5 + power),
      size: 0.5 + rng() * 0.8,
      ttl: 1.2 + rng() * 1.1,
      color: [c1.r * 1.3, c1.g * 1.3, c1.b * 1.3],
      alpha: 1.0,
    });
  }

  function spawnSpark(power = 0.5) {
    const a = rng() * Math.PI * 2;
    const c1 = new THREE.Color(cfg.palette.glow);
    sparkles.spawn({
      x: Math.cos(a) * 0.2,
      y: 0.4 + rng() * 0.4,
      z: Math.sin(a) * 0.2,
      vx: Math.cos(a) * (0.3 + rng() * 0.6) * power,
      vy: 0.5 + rng() * 0.9,
      vz: Math.sin(a) * (0.3 + rng() * 0.6) * power,
      size: 0.4 + rng() * 0.7,
      ttl: 0.9 + rng() * 1.0,
      color: [c1.r * 1.8, c1.g * 1.8, c1.b * 1.8],
      alpha: 1.0,
    });
  }

  function donate(_evt, power = 1.0) {
    burstSpring.impulse(4.0 * power);
    flashEnergy = clamp(flashEnergy + 0.9 + power * 0.6, 0, 2.0);
    // The ring of bubbles the user asked for: a full circle, not a random spray.
    const ring = Math.round(12 + power * 8);
    const c1 = new THREE.Color(cfg.palette.glow);
    for (let i = 0; i < ring; i++) {
      const a = (i / ring) * Math.PI * 2;
      const r = 0.42;
      bubbles.spawn({
        x: Math.cos(a) * r,
        y: 0.34,
        z: Math.sin(a) * r,
        vx: Math.cos(a) * (0.5 + power * 0.7),
        vy: 0.55 + power * 0.75,
        vz: Math.sin(a) * (0.5 + power * 0.7),
        size: 0.8 + rng() * 0.6,
        ttl: 1.3 + rng() * 0.7,
        color: [c1.r * 1.5, c1.g * 1.5, c1.b * 1.5],
        alpha: 1.0,
      });
    }
    for (let i = 0; i < Math.round(14 + power * 20); i++) spawnSpark(0.6 + power * 0.6);
  }

  // Scratch vectors reused every frame: this loop touches ~13 * 19 * 8 vertices and the
  // first version allocated two Vector3s per vertex (thousands of allocations per frame
  // -> GC sawtooth in OBS). Allocation happens once, at build time.
  const tmp = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  const basisX = new THREE.Vector3();
  const basisY = new THREE.Vector3();
  const worldUp = new THREE.Vector3(0, 1, 0);
  const worldSide = new THREE.Vector3(1, 0, 0);

  function update(dt, t) {
    const idle = cfg.behavior.idle !== false;
    const burst = burstSpring.step(dt);
    flashEnergy *= Math.exp(-dt * 1.55);

    const glowBase = 0.55 + goalGlow * 0.75;

    // ── Tentacle motion ──
    // Two travelling waves: a per-tentacle phase for the fast ripple and a shared slow
    // sway, so the crown undulates as one body with individual variation on top.
    for (let i = 0; i < tentacles.length; i++) {
      const tc = tentacles[i];
      const ripple = idle ? Math.sin(t * 2.1 * tc.speed + tc.phase) : 0;
      const slow = idle ? Math.sin(t * 0.75 + tc.angle) : 0;
      const whip = burst * 0.9 + flashEnergy * 0.35;

      // Let the whole arm lean with the wave (cheap, and reads as water movement).
      // rotation.x carries the 180° flip, so the sway is added AROUND it, not instead.
      const lean = ripple * 0.10 + slow * 0.06;
      tc.group.rotation.x = tc.restRotX - lean;
      tc.group.rotation.z = lean * 0.6;
      tc.group.position.y = tc.restY + ripple * 0.02;

      // Bend the tentacle itself by rewriting its spine, then rebuild the curve
      // samples in place. The radius profile is untouched, so the taper is preserved.
      const pos = tc.mesh.geometry.attributes.position;
      const spine = tc.baseSpine;
      const segs = tc.segs;
      const rad = tc.rad;
      // 1. New spine: rest points plus a travelling bend that grows towards the tip.
      for (let s = 0; s <= segs; s++) {
        const u = s / segs;
        const p = spine[s];
        const bend = (ripple * 0.16 + slow * 0.12 + whip * 0.22) * u * u;
        const pt = tc.curvePts[s];
        pt.set(
          p.x + Math.cos(t * 2.4 + tc.phase + u * 2.2) * bend,
          p.y + Math.abs(bend) * 0.12,
          p.z + Math.sin(t * 1.9 + tc.phase + u * 2.0) * bend
        );
      }
      // 2. Sweep the existing rings along it with a proper orthonormal frame, so the
      //    tube keeps its taper and never pinches at the bends.
      for (let s = 0; s <= segs; s++) {
        const center = tc.curvePts[s];
        const prev = tc.curvePts[Math.max(0, s - 1)];
        const next = tc.curvePts[Math.min(segs, s + 1)];
        tangent.copy(next).sub(prev).normalize();
        const up = Math.abs(tangent.y) > 0.9 ? worldSide : worldUp;
        basisX.crossVectors(up, tangent).normalize();
        basisY.crossVectors(tangent, basisX).normalize();
        const r = tc.radiusAt(s / segs);
        for (let k = 0; k <= rad; k++) {
          const a = (k / rad) * Math.PI * 2;
          const ca = Math.cos(a) * r;
          const sa = Math.sin(a) * r;
          const idx = s * (rad + 1) + k;
          pos.setXYZ(
            idx,
            center.x + basisX.x * ca + basisY.x * sa,
            center.y + basisX.y * ca + basisY.y * sa,
            center.z + basisX.z * ca + basisY.z * sa
          );
        }
      }
      pos.needsUpdate = true;
      tc.mesh.geometry.computeVertexNormals();

      // Move the hot tip bead to the new tip.
      tc.tip.position.copy(tc.curvePts[segs]);
      const tipPulse = 1.0 + burst * 0.5 + Math.sin(t * 3.4 + tc.phase) * 0.08;
      tc.tip.scale.setScalar((0.6 + (i % 3) * 0.2) * tipPulse);
    }

    // ── Glow envelope ──
    const energy = glowBase + burst * 0.9 + flashEnergy * 1.5;
    tentacleMat.emissiveIntensity = energy;
    columnMat.emissiveIntensity = 0.25 + energy * 0.22;
    tipMat.color.set(cfg.palette.glow);
    coreLight.intensity = 1.1 + energy * 1.6;
    coreLight.position.y = 0.34 + Math.sin(t * 1.6) * 0.02;
    studio.setCoreLight(cfg.palette.glow, 1.7 + energy * 0.9 + flashEnergy * 2.2);

    // ── Ambient bubbles & sparkles ──
    if (idle) {
      bubbleAccum += dt * (2.0 + burst * 12);
      while (bubbleAccum >= 1) {
        bubbleAccum -= 1;
        spawnBubble(0.25 + burst * 0.5);
      }
      sparkAccum += dt * (1.4 + burst * 10);
      while (sparkAccum >= 1) {
        sparkAccum -= 1;
        spawnSpark(0.35 + burst * 0.5);
      }
    }

    bubbles.step(dt, (i, i3, h, age01, pos, vel, sizes, alphas, seed) => {
      pos[i3] += (vel[i3] + Math.sin(t * 1.8 + seed[i]) * 0.09) * h;
      pos[i3 + 1] += vel[i3 + 1] * h;
      pos[i3 + 2] += (vel[i3 + 2] + Math.cos(t * 1.6 + seed[i]) * 0.09) * h;
      vel[i3 + 1] *= Math.exp(-h * 0.5);
      alphas[i] = Math.sin(age01 * Math.PI) * 0.9;
    });

    sparkles.step(dt, (i, i3, h, age01, pos, vel, sizes, alphas, seed) => {
      pos[i3] += vel[i3] * h;
      pos[i3 + 1] += vel[i3 + 1] * h;
      pos[i3 + 2] += vel[i3 + 2] * h;
      vel[i3 + 1] -= 0.4 * h;
      alphas[i] = Math.pow(1.0 - age01, 1.6);
    });

    // Whole flower sways gently with the current.
    pivot.rotation.z = idle ? Math.sin(t * 0.55) * 0.035 : 0;
    pivot.rotation.x = idle ? Math.cos(t * 0.42) * 0.028 : 0;
  }

  function dispose() {
    bubbles.dispose();
    sparkles.dispose();
    rockMat.dispose();
    columnMat.dispose();
    tentacleMat.dispose();
    tipMat.dispose();
    rock.geometry.dispose();
    columnGeo.dispose();
    tipGeo.dispose();
    for (const tc of tentacles) {
      tc.mesh.geometry.dispose();
      tc.capGeo.dispose();
    }
  }

  return { object3d: root, update, donate, setLevel, applyConfig, dispose };
}
