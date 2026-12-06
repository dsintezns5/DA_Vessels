/**
 * DA Vessels · digits-67 shape/material variant showcase (selection bench).
 *
 * Four takes on the "67" sign, side by side in one scene:
 *   1. Smooth neon tube   — true circular arcs (ArcCurve3) + tangent-matched
 *                           quads, glass-neon material. No hand-drawn wiggle.
 *   2. Digital segments   — rounded capsule seven-segment style, candy plastic.
 *   3. Extruded outline   — real vector silhouettes (line-circle intersections
 *                           + sampled arcs) with bevel, polished chrome.
 *   4. Extruded outline   — same silhouettes, crystal glass transmission.
 *
 * Each cell wobbles ±17° so dimensionality reads; the shipped widget will lock
 * the digits facing the camera.
 */
import * as THREE from '../../vendor/three/three.module.min.js';
import { createStudioEnvironment } from '../gfx/studio.js';

const v3 = (p) => new THREE.Vector3(p[0], p[1], p[2] || 0);
const deg = (d) => (d * Math.PI) / 180;

/** Circular arc as a true 3D curve (TubeGeometry-friendly, smooth by nature). */
class ArcCurve3 extends THREE.Curve {
  constructor(cx, cy, r, a0, a1) {
    super();
    this.cx = cx;
    this.cy = cy;
    this.r = r;
    this.a0 = a0;
    this.a1 = a1;
  }
  getPoint(t, target = new THREE.Vector3()) {
    const a = this.a0 + (this.a1 - this.a0) * t;
    return target.set(this.cx + Math.cos(a) * this.r, this.cy + Math.sin(a) * this.r, 0);
  }
}

// ── Variant 1: smooth neon tube ───────────────────────────────────────────────
function buildTubeDigit(paths, radius, segs) {
  const path = new THREE.CurvePath();
  for (const p of paths) path.add(p);
  const geo = new THREE.TubeGeometry(path, segs, radius, 16, false);
  const capGeo = new THREE.SphereGeometry(radius, 16, 12);
  const group = new THREE.Group();
  const mesh = new THREE.Mesh(geo, null);
  group.add(mesh);
  const caps = [new THREE.Mesh(capGeo, null), new THREE.Mesh(capGeo, null)];
  caps[0].position.copy(path.getPoint(0));
  caps[1].position.copy(path.getPoint(1));
  group.add(caps[0], caps[1]);
  return { group, mesh, caps, geos: [geo, capGeo] };
}

function smoothSixPaths() {
  // Stem: one tangent-ish quadratic from the top hook into the bowl join,
  // then a FULL circular arc for the bowl — no spline wiggle anywhere.
  return [
    new THREE.QuadraticBezierCurve3(v3([0.3, 1.0]), v3([-0.1, 0.6]), v3([-0.364, -0.14])),
    new ArcCurve3(0, -0.35, 0.42, deg(150), deg(510)),
  ];
}

function smoothSevenPaths() {
  // Two quads with matched travel direction at the corner (no cusp)
  return [
    new THREE.QuadraticBezierCurve3(v3([-0.45, 0.95]), v3([0.1, 1.02]), v3([0.32, 0.6])),
    new THREE.QuadraticBezierCurve3(v3([0.32, 0.6]), v3([0.104, 0.0]), v3([-0.08, -0.95])),
  ];
}

// ── Variant 2: capsule seven-segment ──────────────────────────────────────────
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
  const group = new THREE.Group();
  const geos = [];
  for (const id of segs) {
    const [x, y, len, orient] = SEGMENTS[id];
    const geo = new THREE.CapsuleGeometry(0.1, len, 6, 14);
    geos.push(geo);
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(x, y, 0);
    if (orient === 'h') mesh.rotation.z = Math.PI / 2;
    group.add(mesh);
  }
  return { group, geos };
}

// ── Variants 3/4: extruded vector outlines ────────────────────────────────────
function lineCircleAngles(p0, p1, c, r, lo, hi) {
  // Intersection params of line(p0→p1) with circle(c,r); pick root whose point
  // angle (deg) falls inside [lo, hi] — the joint we want for the outline.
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
  const thA = lineCircleAngles(rtop, rbot, C, R, -60, 90);
  const thA360 = (thA ?? 70) + 360;

  const shape = new THREE.Shape();
  shape.moveTo(ltop[0], ltop[1]);
  // left stem edge down to the bowl joint
  shape.lineTo(lbot[0], lbot[1]);
  // outer bowl: sweep the long way around (left → bottom → right → top)
  const steps = 56;
  for (let i = 0; i <= steps; i++) {
    const ang = deg(thB + ((thA360 - thB) * i) / steps);
    shape.lineTo(C[0] + Math.cos(ang) * R, C[1] + Math.sin(ang) * R);
  }
  // right stem edge back up to the top cap
  shape.lineTo(rtop[0], rtop[1]);
  shape.closePath();

  // bowl hole
  const hole = new THREE.Path();
  for (let i = 0; i <= 40; i++) {
    const ang = (i / 40) * Math.PI * 2;
    const x = C[0] + Math.cos(ang) * r;
    const y = C[1] + Math.sin(ang) * r;
    if (i === 0) hole.moveTo(x, y);
    else hole.lineTo(x, y);
  }
  shape.holes.push(hole);

  const geo = new THREE.ExtrudeGeometry(shape, {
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
  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], pts[i][1]);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.22,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.045,
    bevelSegments: 3,
  });
  geo.translate(0, 0, -0.11);
  return geo;
}

// ── Materials ─────────────────────────────────────────────────────────────────
function makeMaterials(THREE) {
  return {
    neon: new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#ffe4e6'),
      roughness: 0.22,
      transmission: 0.45,
      ior: 1.45,
      thickness: 0.35,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
      emissive: new THREE.Color('#f43f5e'),
      emissiveIntensity: 1.2,
      attenuationColor: new THREE.Color('#f43f5e'),
      attenuationDistance: 0.55,
      envMapIntensity: 1.4,
    }),
    candy: new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#f43f5e'),
      roughness: 0.28,
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.12,
      emissive: new THREE.Color('#f43f5e'),
      emissiveIntensity: 0.35,
      envMapIntensity: 1.1,
    }),
    chrome: new THREE.MeshStandardMaterial({
      color: new THREE.Color('#ffffff'),
      metalness: 1.0,
      roughness: 0.22,
      envMapIntensity: 2.4,
    }),
    crystal: new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#ffffff'),
      metalness: 0.0,
      roughness: 0.03,
      transmission: 0.92,
      ior: 1.5,
      thickness: 0.5,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      iridescence: 0.3,
      envMapIntensity: 2.0,
    }),
  };
}

// ── Scene ─────────────────────────────────────────────────────────────────────
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
renderer.setClearColor(0x0a0d15, 1);

const scene = new THREE.Scene();
const studio = createStudioEnvironment(THREE, renderer);
scene.environment = studio.envMap;
scene.add(studio.lightGroup);

// Gradient backdrop dome — gives chrome something to reflect and glass
// something to refract instead of the flat dark clear color
const bgDome = new THREE.Mesh(
  new THREE.SphereGeometry(30, 32, 16),
  new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 vPos;
      void main() {
        vPos = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vPos;
      void main() {
        float h = vPos.y * 0.5 + 0.5;
        vec3 bot = vec3(0.045, 0.052, 0.085);
        vec3 mid = vec3(0.110, 0.130, 0.195);
        vec3 top = vec3(0.200, 0.235, 0.330);
        vec3 col = mix(bot, mid, smoothstep(0.0, 0.55, h));
        col = mix(col, top, smoothstep(0.50, 1.0, h));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  })
);
scene.add(bgDome);

const camera = new THREE.PerspectiveCamera(37, 1, 0.1, 80);
const mats = makeMaterials(THREE);

const cells = [];
function addCell(x, y, title, note, build) {
  const group = new THREE.Group();
  group.position.set(x, y, 0);
  scene.add(group);
  const geos = build(group);
  cells.push({ group, x, y, geos });

  const el = document.createElement('div');
  el.className = 'vlabel';
  el.innerHTML = `<b>${title}</b><small>${note}</small>`;
  document.getElementById('labels').appendChild(el);
  cells[cells.length - 1].label = el;
}

// 1 — smooth neon tube
addCell(-2.8, 2.0, '1 · Гладкая неон-трубка', 'дуги окружностей + стекло-неон', (g) => {
  const six = buildTubeDigit(smoothSixPaths(), 0.13, 220);
  const seven = buildTubeDigit(smoothSevenPaths(), 0.13, 180);
  six.group.position.x = -0.72;
  seven.group.position.x = 0.72;
  for (const d of [six, seven]) {
    d.mesh.material = mats.neon;
    for (const c of d.caps) c.material = mats.neon;
  }
  g.add(six.group, seven.group);
  return [...six.geos, ...seven.geos];
});

// 2 — capsule seven-segment
addCell(2.8, 2.0, '2 · Сегментный цифровой', 'капсулы-сегменты + леденцовый пластик', (g) => {
  const six = buildSegDigit(SIX_SEGS, mats.candy);
  const seven = buildSegDigit(SEVEN_SEGS, mats.candy);
  six.group.position.x = -0.72;
  seven.group.position.x = 0.72;
  g.add(six.group, seven.group);
  return [...six.geos, ...seven.geos];
});

// 3 — extruded chrome
addCell(-2.8, -2.0, '3 · Экструзия, хром', 'векторный контур с фаской + металл', (g) => {
  const six = new THREE.Mesh(extrudedSixGeometry(), mats.chrome);
  const seven = new THREE.Mesh(extrudedSevenGeometry(), mats.chrome);
  six.position.x = -0.72;
  seven.position.x = 0.72;
  g.add(six, seven);
  return [six.geometry, seven.geometry];
});

// 4 — extruded crystal
addCell(2.8, -2.0, '4 · Экструзия, стекло', 'тот же контур + кристальное преломление', (g) => {
  const six = new THREE.Mesh(extrudedSixGeometry(), mats.crystal);
  const seven = new THREE.Mesh(extrudedSevenGeometry(), mats.crystal);
  six.position.x = -0.72;
  seven.position.x = 0.72;
  g.add(six, seven);
  return [six.geometry, seven.geometry];
});

// ── Camera fit / labels / loop ────────────────────────────────────────────────
const proj = new THREE.Vector3();
function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  const fovRad = (camera.fov * Math.PI) / 180;
  const distW = 6.2 / (Math.tan(fovRad / 2) * camera.aspect);
  const distH = 4.6 / Math.tan(fovRad / 2);
  camera.position.set(0, 0, Math.max(distW, distH, 8));
  camera.lookAt(0, 0, 0);
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

function updateLabels() {
  for (const c of cells) {
    proj.set(c.x, c.y - 1.55, 0).project(camera);
    c.label.style.left = `${(proj.x * 0.5 + 0.5) * window.innerWidth}px`;
    c.label.style.top = `${(-proj.y * 0.5 + 0.5) * window.innerHeight}px`;
  }
}

let t = 0;
let last = performance.now();
function tick(now) {
  requestAnimationFrame(tick);
  const dt = Math.min(0.05, (now - last) * 0.001);
  last = now;
  t += dt;
  cells.forEach((c, i) => {
    c.group.rotation.y = Math.sin(t * 0.45 + i * 1.3) * 0.3;
  });
  renderer.render(scene, camera);
  updateLabels();
}
requestAnimationFrame(tick);