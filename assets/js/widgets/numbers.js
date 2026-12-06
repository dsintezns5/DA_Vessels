import { clamp } from '../core/format.js';

/**
 * 3. NEON DIGITS COUNTER (`digits67`)
 *
 * Two neon-glass tube digits ("6" and "7") that seesaw: while the action runs
 * one rises while the other sinks, then they swap. Design decisions:
 *
 *  • Shape: strokes are CatmullRom splines extruded as TubeGeometry — a real
 *    3D rounded tube silhouette of the digit, with zero external font assets
 *    (the project stays asset-free). No boolean unions needed: crossing tubes
 *    read as one welded neon sign.
 *  • Material: glass-neon — MeshPhysicalMaterial with transmission (real
 *    refraction through the tube wall) + emissive tint from the palette for
 *    saturation + clearcoat for the wet-glass highlight. The HDR bloom pass
 *    turns the emissive core into a proper neon glow.
 *  • Orientation: the widget BILLBOARDS into the camera every frame (it cancels
 *    the engine pivot rotation), so the digits stay readable from any orbit
 *    angle and never show their mirrored back side. No spin animation by design.
 *  • Motion: a phase integrator drives the seesaw (sin opposite signs); its
 *    speed comes from the `rockSpeed` param so the rocking rate is adjustable
 *    live, while the amplitude is a damped spring kicked by donations — idle
 *    rocks lazily, a donation bursts it into a fast energetic seesaw.
 */

/** Stroke control points for "6" (single continuous spline, y-up, unit-ish scale). */
const DIGIT_SIX_POINTS = [
  [0.30, 1.00],
  [0.02, 0.78],
  [-0.18, 0.40],
  [-0.30, 0.00],
  [-0.36, -0.35],
  [-0.24, -0.66],
  [0.02, -0.80],
  [0.28, -0.66],
  [0.36, -0.35],
  [0.24, -0.06],
  [0.00, 0.02],
  [-0.18, -0.04],
  [-0.28, -0.22],
];

/** Stroke control points for "7" (top bar sweeping into the diagonal leg). */
const DIGIT_SEVEN_POINTS = [
  [-0.45, 0.95],
  [0.00, 1.00],
  [0.45, 0.92],
  [0.28, 0.45],
  [0.08, -0.10],
  [-0.06, -0.60],
  [-0.10, -0.95],
];

function buildDigitGroup(THREE, points, material) {
  const curve = new THREE.CatmullRomCurve3(
    points.map(([x, y]) => new THREE.Vector3(x, y, 0)),
    false,
    'catmullrom',
    0.35
  );
  const geo = new THREE.TubeGeometry(curve, 110, 0.13, 14, false);
  const mesh = new THREE.Mesh(geo, material);
  // Round caps so the open tube ends read as sealed neon bulbs
  const capGeo = new THREE.SphereGeometry(0.13, 14, 12);
  const capA = new THREE.Mesh(capGeo, material);
  const capB = new THREE.Mesh(capGeo, material);
  const p0 = curve.getPoint(0);
  const p1 = curve.getPoint(1);
  capA.position.copy(p0);
  capB.position.copy(p1);
  const group = new THREE.Group();
  group.add(mesh, capA, capB);
  return { group, geos: [geo, capGeo] };
}

export function createDigits67Widget(ctx, initialCfg) {
  const { THREE, materials, particles, physics } = ctx;
  let cfg = initialCfg;

  const root = new THREE.Group();

  // Glass-neon material: transmissive tube wall + palette-driven emissive core.
  // Transmission stays moderate: too much of it washes the emissive tint to
  // cream under ACES + bloom, and saturated neon is the whole point here.
  const neonMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(cfg.palette.glass || '#ffe4e6'),
    metalness: 0.0,
    roughness: 0.22,
    transmission: 0.45,
    ior: 1.45,
    thickness: 0.35,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    // Emissive carries the neon saturation: the palette `glow` tint is too pale
    // (it is designed as a halo color), while `liquid` is the saturated body
    // color. Moderate intensity keeps ACES from bleaching it to cream.
    emissive: new THREE.Color(cfg.palette.liquid || '#f43f5e'),
    emissiveIntensity: 1.2,
    attenuationColor: new THREE.Color(cfg.palette.liquid || '#f43f5e'),
    attenuationDistance: 0.55,
    envMapIntensity: 1.4,
  });

  const six = buildDigitGroup(THREE, DIGIT_SIX_POINTS, neonMat);
  const seven = buildDigitGroup(THREE, DIGIT_SEVEN_POINTS, neonMat);
  const sixPivot = new THREE.Group();
  const sevenPivot = new THREE.Group();
  sixPivot.add(six.group);
  sevenPivot.add(seven.group);
  sixPivot.position.x = -0.72;
  sevenPivot.position.x = 0.72;
  root.add(sixPivot, sevenPivot);

  // Donation sparkles around the sign
  const motes = particles.createParticleField(THREE, {
    maxCount: 70,
    texture: materials.getStarTexture(),
    baseSize: 22,
    additive: true,
    renderOrder: 9,
  });
  root.add(motes.points);

  // Physics: amplitude spring + phase integrator + donation flash
  const amp = new physics.Spring1D(0.55, { stiffness: 26, damping: 5.5, min: 0.12, max: 1.6 });
  let phase = 0;
  let flashEnergy = 0;
  let level01 = 0.5;

  function applyConfig(nextCfg) {
    cfg = nextCfg;
    neonMat.color.set(cfg.palette.glass || '#ffe4e6');
    neonMat.emissive.set(cfg.palette.liquid || '#f43f5e');
    neonMat.attenuationColor.set(cfg.palette.liquid || '#f43f5e');
  }
  applyConfig(cfg);

  function setLevel(v) {
    level01 = clamp(v, 0, 1);
  }

  function donate(_evt, power = 1.0) {
    amp.impulse(0.55 + power * 0.7);
    flashEnergy = clamp(flashEnergy + 0.8 + power * 0.6, 0, 1.8);
    const glowRgb = hexToRgbArray(THREE, cfg.palette.glow || '#fbbf24');
    const accRgb = hexToRgbArray(THREE, cfg.palette.accent || '#38bdf8');
    const count = Math.round(14 + power * 22);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      motes.spawn({
        x: Math.cos(a) * 0.9,
        y: (Math.random() - 0.5) * 1.6,
        z: Math.sin(a) * 0.25,
        vx: -Math.sin(a) * 0.5,
        vy: 0.4 + Math.random() * 0.9,
        vz: Math.cos(a) * 0.3,
        size: 0.5 + Math.random() * 0.9,
        ttl: 0.9 + Math.random() * 0.9,
        color: Math.random() > 0.5 ? glowRgb : accRgb,
        alpha: 1.0,
      });
    }
  }

  const qPivot = new THREE.Quaternion();
  const qCam = new THREE.Quaternion();

  function update(dt, t, extra = {}) {
    const idleSpeed = 0.55;
    const speedParam = clamp(cfg.params.rockSpeed ?? 1.0, 0.2, 3.0);
    const heightParam = clamp(cfg.params.rockHeight ?? 0.28, 0.05, 0.6);
    const glowParam = clamp(cfg.params.glow ?? 1.1, 0.2, 2.0);

    flashEnergy *= Math.exp(-dt * 1.9);
    amp.step(dt);

    // The seesaw runs fast while a donation is fresh, lazily when idle;
    // rockSpeed scales it live at any moment.
    const energy = 0.45 + flashEnergy * 1.5;
    phase += dt * speedParam * (idleSpeed + energy * 1.35);
    const s = Math.sin(phase) * amp.value;

    const h = heightParam * (0.75 + flashEnergy * 0.45);
    sixPivot.position.y = s * h;
    sevenPivot.position.y = -s * h;
    // Counter-phase tilt keeps the motion physical without hurting readability
    sixPivot.rotation.z = s * 0.10;
    sevenPivot.rotation.z = -s * 0.10;
    // Gentle levitation breathing so the sign never feels dead
    root.position.y = Math.sin(t * 1.3) * 0.05;

    // Neon pulse: base glow param + donation flash + goal-level fill
    neonMat.emissiveIntensity =
      glowParam * (0.95 + level01 * 0.45) + flashEnergy * 1.5 + Math.sin(t * 2.2) * 0.08;

    // Billboard: cancel the engine pivot so digits always face the viewer
    if (root.parent) {
      root.parent.getWorldQuaternion(qPivot);
      ctx.camera.getWorldQuaternion(qCam);
      root.quaternion.copy(qPivot.invert().multiply(qCam));
    }

    motes.step(dt, (i, i3, h2, age01, pos, vel, sizes, alphas, seed) => {
      pos[i3] += vel[i3] * h2;
      pos[i3 + 1] += vel[i3 + 1] * h2;
      pos[i3 + 2] += vel[i3 + 2] * h2;
      vel[i3 + 1] *= Math.exp(-h2 * 0.6);
      alphas[i] = Math.sin(age01 * Math.PI) * (0.6 + 0.4 * Math.sin(t * 6 + seed[i]));
    });
  }

  function dispose() {
    for (const g of six.geos) g.dispose();
    for (const g of seven.geos) g.dispose();
    motes.dispose();
    neonMat.dispose();
  }

  return { object3d: root, update, donate, setLevel, applyConfig, dispose };
}

function hexToRgbArray(THREE, hex) {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
}