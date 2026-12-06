import { clamp } from '../core/format.js';
import { createShowBeams } from '../gfx/beams.js';

/**
 * NEON DIGITS COUNTER (`digits67`)
 *
 * Two digits ("6" and "7") that seesaw: while the action runs one rises while
 * the other sinks, then they swap. Three selectable skins (cfg.params.skin):
 *
 *   • neon     — smooth glass-neon tubes: circular-arc beziers + tangent-matched
 *                quads, transmissive wall + saturated emissive core from the
 *                palette. No hand-drawn wiggle.
 *   • segments — rounded capsule seven-segment style, glossy candy plastic.
 *   • chrome   — extruded vector silhouettes (line-circle joints + sampled
 *                arcs) with a bevel, polished metal.
 *
 * Design decisions:
 *  • Orientation: the widget BILLBOARDS into the camera every frame (cancels
 *    the engine pivot rotation) — digits stay readable from any orbit angle and
 *    never show a mirrored back side. No spin animation by design.
 *  • Motion: a phase integrator drives the seesaw (opposite signs); its speed
 *    comes from the `rockSpeed` param so the rocking rate is adjustable live.
 *    Amplitude is a damped spring kicked by donations.
 *  • Show FX: during a donation a rig of additive spotlight beams (gfx/beams.js)
 *    sweeps in different directions behind the sign — fixtures are not drawn,
 *    only light shafts, alpha-clean for OBS compositing.
 */

const deg = (d) => (d * Math.PI) / 180;
// Shape helpers below build against the THREE instance injected per widget
// (widgets receive it via ctx); T is bound in createDigits67Widget.
let T = null;
const V = (p) => new T.Vector3(p[0], p[1], p[2] || 0);

/** Split a circular arc into tangent-continuous cubic beziers (perfect circle). */
function circleBeziers(cx, cy, r, a0, a1, segments) {
  const out = [];
  for (let i = 0; i < segments; i++) {
    const t0 = a0 + ((a1 - a0) * i) / segments;
    const t1 = a0 + ((a1 - a0) * (i + 1)) / segments;
    const d = t1 - t0;
    const h = r * (4 / 3) * Math.tan(d / 4); // exact circular-arc bezier handle
    const p0 = [cx + Math.cos(t0) * r, cy + Math.sin(t0) * r];
    const p3 = [cx + Math.cos(t1) * r, cy + Math.sin(t1) * r];
    const tg0 = [-Math.sin(t0), Math.cos(t0)];
    const tg1 = [-Math.sin(t1), Math.cos(t1)];
    out.push(
      new T.CubicBezierCurve3(
        V(p0),
        V([p0[0] + tg0[0] * h, p0[1] + tg0[1] * h]),
        V([p3[0] - tg1[0] * h, p3[1] - tg1[1] * h]),
        V(p3)
      )
    );
  }
  return out;
}

function smoothSixPaths() {
  // Stem: one quadratic from the top hook into the bowl join, then the bowl as
  // a FULL circle of tangent beziers — smooth everywhere, no spline wiggle.
  return [
    new T.QuadraticBezierCurve3(V([0.3, 1.0]), V([-0.1, 0.6]), V([-0.364, -0.14])),
    ...circleBeziers(0, -0.35, 0.42, deg(150), deg(510), 4),
  ];
}

function smoothSevenPaths() {
  // Two quads with matched travel direction at the corner (no cusp)
  return [
    new T.QuadraticBezierCurve3(V([-0.45, 0.95]), V([0.1, 1.02]), V([0.32, 0.6])),
    new T.QuadraticBezierCurve3(V([0.32, 0.6]), V([0.104, 0.0]), V([-0.08, -0.95])),
  ];
}

function buildTubeDigit(paths, radius, segs, material) {
  const path = new T.CurvePath();
  for (const p of paths) path.add(p);
  const geo = new T.TubeGeometry(path, segs, radius, 16, false);
  const capGeo = new T.SphereGeometry(radius, 16, 12);
  const group = new T.Group();
  const mesh = new T.Mesh(geo, material);
  group.add(mesh);
  const caps = [new T.Mesh(capGeo, material), new T.Mesh(capGeo, material)];
  caps[0].position.copy(path.getPoint(0));
  caps[1].position.copy(path.getPoint(1));
  group.add(caps[0], caps[1]);
  return { group, geos: [geo, capGeo] };
}

// ── Skin 2: capsule seven-segment ─────────────────────────────────────────────
const SEGMENTS = {
  a: [0, 0.95, 0.62, 'h'],
  g: [0, 0, 0.62, 'h'],
  d: [0, -0.95, 0.62, 'h'],
  f: [-0.36, 0.475, 0.8, 'v'],
  b: [0.36, 0.475, 0.8, 'v'],
  e: [-0.36, -0.475, 0.8, 'v'],
  c: [0.36, -0.475, 0.8, 'v'],
};
const SIX_SEGS = ['a', 'f', 'g', 'e', 'c', 'd'];
const SEVEN_SEGS = ['a', 'b', 'c'];

function buildSegDigit(segs, material) {
  const group = new T.Group();
  const geos = [];
  for (const id of segs) {
    const [x, y, len, orient] = SEGMENTS[id];
    const geo = new T.CapsuleGeometry(0.1, len, 6, 14);
    geos.push(geo);
    const mesh = new T.Mesh(geo, material);
    mesh.position.set(x, y, 0);
    if (orient === 'h') mesh.rotation.z = Math.PI / 2;
    group.add(mesh);
  }
  return { group, geos };
}

// ── Skins 3: extruded vector outlines ─────────────────────────────────────────
function lineCircleAngles(p0, p1, c, r, lo, hi) {
  const dx = p1[0] - p0[0];
  const dy = p1[1] - p0[1];
  const fx = p0[0] - c[0];
  const fy = p0[1] - c[1];
  const a = dx * dx + dy * dy;
  const b = 2 * (fx * dx + fy * dy);
  const cc = fx * fx + fy * fy - r * r;
  const disc = b * b - 4 * a * cc;
  if (disc < 0) return null;
  for (const t of [(-b + Math.sqrt(disc)) / (2 * a), (-b - Math.sqrt(disc)) / (2 * a)]) {
    const x = p0[0] + dx * t;
    const y = p0[1] + dy * t;
    let ang = (Math.atan2(y - c[1], x - c[0]) * 180) / Math.PI;
    if (ang < 0) ang += 360;
    if (ang >= lo && ang <= hi) return ang;
  }
  return null;
}

function extrudedSixGeometry() {
  const C = [0, -0.35];
  const R = 0.55;
  const r = 0.3;
  const ltop = [0.05, 1.0];
  const lbot = [-0.41, 0.1];
  const rtop = [0.31, 1.0];
  const rbot = [-0.15, 0.05];
  const thB = lineCircleAngles(ltop, lbot, C, R, 90, 270) ?? 170;
  const thA = lineCircleAngles(rtop, rbot, C, R, 0, 90) ?? 70;
  const thA360 = thA + 360;

  const shape = new T.Shape();
  shape.moveTo(ltop[0], ltop[1]);
  shape.lineTo(lbot[0], lbot[1]);
  const steps = 56;
  for (let i = 0; i <= steps; i++) {
    const ang = deg(thB + ((thA360 - thB) * i) / steps);
    shape.lineTo(C[0] + Math.cos(ang) * R, C[1] + Math.sin(ang) * R);
  }
  shape.lineTo(rtop[0], rtop[1]);
  shape.closePath();

  const hole = new T.Path();
  for (let i = 0; i <= 40; i++) {
    const ang = (i / 40) * Math.PI * 2;
    const x = C[0] + Math.cos(ang) * r;
    const y = C[1] + Math.sin(ang) * r;
    if (i === 0) hole.moveTo(x, y);
    else hole.lineTo(x, y);
  }
  shape.holes.push(hole);

  const geo = new T.ExtrudeGeometry(shape, {
    depth: 0.22,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.045,
    bevelSegments: 3,
  });
  geo.translate(0, 0, -0.11);
  return geo;
}

function extrudedSevenGeometry() {
  const pts = [
    [-0.45, 1.0],
    [0.45, 1.0],
    [0.45, 0.78],
    [-0.02, -1.0],
    [-0.24, -1.0],
    [0.22, 0.78],
    [-0.45, 0.78],
  ];
  const shape = new T.Shape();
  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], pts[i][1]);
  shape.closePath();
  const geo = new T.ExtrudeGeometry(shape, {
    depth: 0.22,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.045,
    bevelSegments: 3,
  });
  geo.translate(0, 0, -0.11);
  return geo;
}

const SKIN_IDS = ['neon', 'segments', 'chrome'];

function makeDigitMaterials(palette) {
  return {
    neon: new T.MeshPhysicalMaterial({
      color: new T.Color(palette.glass || '#ffe4e6'),
      roughness: 0.22,
      transmission: 0.45,
      ior: 1.45,
      thickness: 0.35,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
      emissive: new T.Color(palette.liquid || '#f43f5e'),
      emissiveIntensity: 1.2,
      attenuationColor: new T.Color(palette.liquid || '#f43f5e'),
      attenuationDistance: 0.55,
      envMapIntensity: 1.4,
    }),
    candy: new T.MeshPhysicalMaterial({
      color: new T.Color(palette.liquid || '#f43f5e'),
      roughness: 0.28,
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.12,
      emissive: new T.Color(palette.liquid || '#f43f5e'),
      emissiveIntensity: 0.35,
      envMapIntensity: 1.1,
    }),
    chrome: new T.MeshStandardMaterial({
      color: new T.Color('#ffffff'),
      metalness: 1.0,
      roughness: 0.22,
      envMapIntensity: 2.4,
    }),
  };
}

function buildDigitSkins(mats) {
  const neonSix = buildTubeDigit(smoothSixPaths(), 0.13, 220, mats.neon);
  const neonSeven = buildTubeDigit(smoothSevenPaths(), 0.13, 180, mats.neon);
  const segSix = buildSegDigit(SIX_SEGS, mats.candy);
  const segSeven = buildSegDigit(SEVEN_SEGS, mats.candy);
  const chromeSixGeo = extrudedSixGeometry();
  const chromeSevenGeo = extrudedSevenGeometry();
  const chromeSix = new T.Group();
  chromeSix.add(new T.Mesh(chromeSixGeo, mats.chrome));
  const chromeSeven = new T.Group();
  chromeSeven.add(new T.Mesh(chromeSevenGeo, mats.chrome));
  return {
    neon: { six: neonSix.group, seven: neonSeven.group, geos: [...neonSix.geos, ...neonSeven.geos] },
    segments: { six: segSix.group, seven: segSeven.group, geos: [...segSix.geos, ...segSeven.geos] },
    chrome: {
      six: chromeSix,
      seven: chromeSeven,
      geos: [chromeSixGeo, chromeSevenGeo],
    },
  };
}

function hexToRgbArray(hex) {
  const c = new T.Color(hex);
  return [c.r, c.g, c.b];
}

export function createDigits67Widget(ctx, initialCfg) {
  const { THREE, particles, physics } = ctx;
  T = THREE; // shape helpers above build against the injected THREE
  let cfg = initialCfg;

  const root = new THREE.Group();
  const mats = makeDigitMaterials(cfg.palette);
  const skins = buildDigitSkins(mats);

  const sixPivot = new THREE.Group();
  const sevenPivot = new THREE.Group();
  for (const key of SKIN_IDS) {
    sixPivot.add(skins[key].six);
    sevenPivot.add(skins[key].seven);
  }
  sixPivot.position.x = -0.72;
  sevenPivot.position.x = 0.72;
  root.add(sixPivot, sevenPivot);

  // Show rig: additive spotlight shafts sweeping behind the sign on donate
  const beams = createShowBeams(THREE, { count: 7, length: 5.5 });
  beams.group.position.z = -0.7;
  root.add(beams.group);

  const motes = particles.createParticleField(THREE, {
    maxCount: 70,
    texture: ctx.materials.getStarTexture(),
    baseSize: 22,
    additive: true,
    renderOrder: 9,
  });
  root.add(motes.points);

  const amp = new physics.Spring1D(0.55, { stiffness: 26, damping: 5.5, min: 0.12, max: 1.6 });
  let phase = 0;
  let flashEnergy = 0;
  let showTime = 0;
  let level01 = 0.5;

  function applyConfig(nextCfg) {
    cfg = nextCfg;
    const skin = SKIN_IDS.includes(cfg.params.skin) ? cfg.params.skin : 'neon';
    for (const key of SKIN_IDS) {
      skins[key].six.visible = key === skin;
      skins[key].seven.visible = key === skin;
    }
    mats.neon.color.set(cfg.palette.glass || '#ffe4e6');
    mats.neon.emissive.set(cfg.palette.liquid || '#f43f5e');
    mats.neon.attenuationColor.set(cfg.palette.liquid || '#f43f5e');
    mats.candy.color.set(cfg.palette.liquid || '#f43f5e');
    mats.candy.emissive.set(cfg.palette.liquid || '#f43f5e');
    beams.setColors(cfg.palette.glow || '#ffd166', cfg.palette.accent || '#38bdf8');
  }
  applyConfig(cfg);

  function setLevel(v) {
    level01 = clamp(v, 0, 1);
  }

  function donate(_evt, power = 1.0) {
    amp.impulse(0.55 + power * 0.7);
    flashEnergy = clamp(flashEnergy + 0.8 + power * 0.6, 0, 1.8);
    showTime = 2.2 + power * 1.6; // seconds of stage-show beams
    const glowRgb = hexToRgbArray(cfg.palette.glow || '#fbbf24');
    const accRgb = hexToRgbArray(cfg.palette.accent || '#38bdf8');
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
    const speedParam = clamp(cfg.params.rockSpeed ?? 1.0, 0.2, 3.0);
    const heightParam = clamp(cfg.params.rockHeight ?? 0.28, 0.05, 0.6);
    const glowParam = clamp(cfg.params.glow ?? 1.1, 0.2, 2.0);

    flashEnergy *= Math.exp(-dt * 1.9);
    showTime = Math.max(0, showTime - dt * 1.05);
    amp.step(dt);

    // Seesaw: fast while a donation show runs, lazy when idle; rockSpeed live
    const energy = 0.45 + flashEnergy * 1.5;
    phase += dt * speedParam * (0.55 + energy * 1.35);
    const s = Math.sin(phase) * amp.value;

    const h = heightParam * (0.75 + flashEnergy * 0.45);
    sixPivot.position.y = s * h;
    sevenPivot.position.y = -s * h;
    sixPivot.rotation.z = s * 0.1;
    sevenPivot.rotation.z = -s * 0.1;
    root.position.y = Math.sin(t * 1.3) * 0.05;

    const activeSkin = SKIN_IDS.includes(cfg.params.skin) ? cfg.params.skin : 'neon';
    if (activeSkin === 'neon') {
      mats.neon.emissiveIntensity =
        glowParam * (0.95 + level01 * 0.45) + flashEnergy * 1.5 + Math.sin(t * 2.2) * 0.08;
    }

    // Show beams envelope: full during the action, fading out after
    beams.update(dt, clamp(showTime / 1.1, 0, 1), t);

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
    for (const key of SKIN_IDS) for (const g of skins[key].geos) g.dispose();
    for (const m of Object.values(mats)) m.dispose();
    beams.dispose();
    motes.dispose();
  }

  return { object3d: root, update, donate, setLevel, applyConfig, dispose };
}