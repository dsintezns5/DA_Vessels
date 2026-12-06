/**
 * DA Vessels · 3D Quality Test Bench (demo page — throwaway spike).
 *
 * Side-by-side comparison: the CURRENT look vs the same four objects with the
 * four planned quality upgrades:
 *
 *   1. Shadows        — PCF soft shadow map from the key light + ShadowMaterial
 *                       contact catcher (transparent-friendly, OBS-safe).
 *   2. Micro-detail   — procedural normal maps (ceramic craquelure, fabric weave)
 *                       from gfx/materials.js: zero extra vertices.
 *   3. Anisotropy/sheen — brushed anisotropic brass + velvet sheen lobe
 *                       (MeshPhysicalMaterial, Three r170).
 *   4. Enriched env   — extra studio softboxes baked once into the PMREM map
 *                       (gfx/studio.js options.enriched): free at runtime.
 *
 * URL params: ?view=base | ?view=enhanced — close-up on one station.
 * Run:  python -m http.server 8091   →   http://localhost:8091/quality-demo.html
 */
import * as THREE from '../../vendor/three/three.module.min.js';
import { createMaterialLibrary } from '../gfx/materials.js';
import { createStudioEnvironment } from '../gfx/studio.js';
import { VESSEL_PROFILES, buildLathePoints } from '../gfx/profiles.js';

// ── Renderer ──────────────────────────────────────────────────────────────────
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  alpha: false, // demo page is opaque; the OBS overlay keeps its transparent pipeline
  powerPreference: 'high-performance',
});
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.setClearColor(0x0a0d15, 1);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();

// Gradient backdrop dome (gives transmission something to refract)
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
        vec3 bot = vec3(0.016, 0.020, 0.036);
        vec3 mid = vec3(0.043, 0.053, 0.088);
        vec3 top = vec3(0.078, 0.094, 0.145);
        vec3 col = mix(bot, mid, smoothstep(0.0, 0.55, h));
        col = mix(col, top, smoothstep(0.50, 1.0, h));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  })
);
scene.add(bgDome);

// ── Camera & view mode ────────────────────────────────────────────────────────
const camera = new THREE.PerspectiveCamera(37, 1, 0.1, 80);
const params = new URLSearchParams(location.search);
const focus = params.get('view'); // 'base' | 'enhanced' | null

// ── Lighting & environments ───────────────────────────────────────────────────
const materials = createMaterialLibrary(THREE);
const studioBase = createStudioEnvironment(THREE, renderer);
const studioEnriched = createStudioEnvironment(THREE, renderer, { enriched: true });

// Scene-wide IBL = base studio. The "enhanced" side overrides per-material via
// material.envMap (Three.js prefers material.envMap over scene.environment).
scene.environment = studioBase.envMap;
scene.add(studioBase.lightGroup);
studioBase.setCoreLight('#8b5cf6', 1.4);

// Upgrade #1 — shadow-casting key light (only castShadow meshes render into the
// map, so the base station stays exactly as it is today).
const key = studioBase.lights.keyLight;
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
key.shadow.camera.left = -8;
key.shadow.camera.right = 8;
key.shadow.camera.top = 8;
key.shadow.camera.bottom = -8;
key.shadow.camera.near = 1;
key.shadow.camera.far = 32;
key.shadow.bias = -0.0004;
key.shadow.normalBias = 0.025;

// ── Layout constants ──────────────────────────────────────────────────────────
const FLOOR_Y = -1.12;
const STATION_SPREAD = 2.85; // horizontal gap between stations (landscape)
const STATION_STACK = 1.62;  // vertical gap between stations (portrait)

// Place a mesh so its (scaled) bounding-box bottom rests exactly on the floor.
function groundMesh(mesh) {
  mesh.geometry.computeBoundingBox();
  const bb = mesh.geometry.boundingBox;
  mesh.position.y = FLOOR_Y - bb.min.y * mesh.scale.y;
}

// ── Object builders ───────────────────────────────────────────────────────────

/** Glass potion flask (the project's own parametric profile) + simple elixir. */
function buildFlask(enhanced) {
  const group = new THREE.Group();
  const profile = VESSEL_PROFILES.potion;

  const glassPts = buildLathePoints(THREE, profile, {
    segments: 72,
    closeBottom: true,
    rim: { inset: 0.032 },
  });
  const glassMat = materials.createOpticalGlassMaterial({
    color: '#e6f5ff',
    attenuationColor: '#d8b4fe',
    ior: 1.52,
    thickness: 0.45,
    roughness: 0.04,
    iridescence: 0.25,
    dispersion: 0.22,
    transmission: 0.94,
    fresnelAlpha: 0.65,
    baseAlpha: 0.14,
  });
  if (enhanced) {
    // Upgrade #4 — richer studio reflections baked into this material's envMap
    glassMat.envMap = studioEnriched.envMap;
    glassMat.envMapIntensity = 2.1;
  }
  const glass = new THREE.Mesh(new THREE.LatheGeometry(glassPts, 72), glassMat);
  glass.scale.setScalar(0.62);
  glass.renderOrder = 3;
  groundMesh(glass);
  group.add(glass);

  // Simple glowing elixir inside (demo filler — not the engine's liquid shader)
  const liqPts = buildLathePoints(THREE, profile, {
    yMin: profile.liquidYMin,
    yMax: profile.liquidYMax,
    wallOffset: 0.08,
    segments: 40,
    closeBottom: true,
    closeTop: true,
  });
  const liquid = new THREE.Mesh(
    new THREE.LatheGeometry(liqPts, 48),
    new THREE.MeshStandardMaterial({
      color: '#5b21b6',
      emissive: '#8b5cf6',
      emissiveIntensity: 0.85,
      roughness: 0.3,
      metalness: 0.05,
    })
  );
  liquid.scale.setScalar(0.62);
  liquid.position.y = glass.position.y;
  group.add(liquid);

  return { group, meshes: [glass, liquid], label: 'Колба' };
}

/** Brass torus knot — anisotropic brushed metal showcase. */
function buildBrassKnot(enhanced) {
  const geo = new THREE.TorusKnotGeometry(0.44, 0.14, 220, 28);
  try {
    geo.computeTangents(); // explicit tangent frame for the anisotropy shader
  } catch {
    /* shader falls back to UV-derivative tangent frame */
  }
  const mat = enhanced
    ? materials.createAnisotropicBrassMaterial('#e8b95c', 0.28) // upgrade #3
    : materials.createBrassMaterial('#e8b95c', 0.28);
  const mesh = new THREE.Mesh(geo, mat);
  groundMesh(mesh);
  const group = new THREE.Group();
  group.add(mesh);
  return { group, meshes: [mesh], label: 'Латунь' };
}

/** Glazed ceramic vase — craquelure normal-map showcase. */
function buildCeramicVase(enhanced) {
  const pts = buildLathePoints(THREE, VESSEL_PROFILES.honey, {
    segments: 64,
    closeBottom: true,
    rim: { inset: 0.05 },
  });
  const mat = enhanced
    ? materials.createGlazedCeramicMaterial('#efe6d8') // upgrade #2
    : new THREE.MeshStandardMaterial({ color: '#efe6d8', roughness: 0.55, metalness: 0.02 });
  const mesh = new THREE.Mesh(new THREE.LatheGeometry(pts, 64), mat);
  mesh.scale.setScalar(0.62);
  groundMesh(mesh);
  const group = new THREE.Group();
  group.add(mesh);
  return { group, meshes: [mesh], label: 'Керамика' };
}

/** Velvet cushion — sheen + weave normal showcase. */
function buildVelvetCushion(enhanced) {
  const geo = new THREE.SphereGeometry(0.55, 48, 32);
  geo.scale(1, 0.7, 1); // squash into a cushion (applyMatrix4 fixes normals)
  const mat = enhanced
    ? materials.createVelvetMaterial('#7c3aed') // upgrade #3 (sheen)
    : new THREE.MeshStandardMaterial({ color: '#7c3aed', roughness: 0.95, metalness: 0 });
  const mesh = new THREE.Mesh(geo, mat);
  groundMesh(mesh);
  const group = new THREE.Group();
  group.add(mesh);
  return { group, meshes: [mesh], label: 'Бархат' };
}

// ── Stations ──────────────────────────────────────────────────────────────────
const spinners = []; // { mesh, phase } — spin in place so highlights sweep
const labelPool = []; // { el, anchor, dy }
const tagPool = []; // { el, anchor }

function addLabel(text, anchor, dy) {
  const el = document.createElement('div');
  el.className = 'obj-label';
  el.textContent = text;
  document.getElementById('object-labels').appendChild(el);
  labelPool.push({ el, anchor, dy });
}

function addTag(text, cls, anchor) {
  const el = document.createElement('div');
  el.className = `station-tag ${cls}`;
  el.textContent = text;
  document.getElementById('tags').appendChild(el);
  tagPool.push({ el, anchor });
}

function buildStation(enhanced) {
  const station = new THREE.Group();

  const defs = [
    { build: buildFlask, x: -1.78 },
    { build: buildBrassKnot, x: -0.6 },
    { build: buildCeramicVase, x: 0.6 },
    { build: buildVelvetCushion, x: 1.78 },
  ];

  defs.forEach((def, i) => {
    const item = def.build(enhanced);
    item.group.position.x = def.x;
    station.add(item.group);
    for (const m of item.meshes) {
      if (enhanced) {
        m.castShadow = true;
        m.receiveShadow = true;
      }
      spinners.push({ mesh: m, phase: def.x * 1.7 });
    }
    // Staggered labels so neighbouring captions never collide
    addLabel(item.label, item.group, FLOOR_Y - 0.34 - (i % 2) * 0.3);
  });

  if (enhanced) {
    // Upgrade #1 — invisible plane that only renders received shadows
    const catcher = new THREE.Mesh(
      new THREE.PlaneGeometry(5.2, 3.6),
      new THREE.ShadowMaterial({ opacity: 0.42 })
    );
    catcher.rotation.x = -Math.PI / 2;
    catcher.position.y = FLOOR_Y - 0.005;
    catcher.receiveShadow = true;
    station.add(catcher);
  }

  // Projected station tag floating above the station
  const tagAnchor = new THREE.Object3D();
  tagAnchor.position.set(0, FLOOR_Y + 2.05, 0);
  station.add(tagAnchor);
  addTag(enhanced ? 'Улучшено · 4 техники' : 'База · как сейчас', enhanced ? 'enh' : 'base', tagAnchor);

  scene.add(station);
  return station;
}

const stationBase = buildStation(false);
const stationEnh = buildStation(true);

// ── Responsive layout ─────────────────────────────────────────────────────────
function layoutStations() {
  const portrait = camera.aspect < 1.05 && !focus;
  stationBase.position.set(
    portrait ? 0 : -STATION_SPREAD,
    portrait ? STATION_STACK : 0,
    0
  );
  stationEnh.position.set(
    portrait ? 0 : STATION_SPREAD,
    portrait ? -STATION_STACK : 0,
    0
  );
  return portrait;
}

function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(w, h, false);
  camera.aspect = w / h;

  const portrait = layoutStations();
  const fovRad = (camera.fov * Math.PI) / 180;

  let needW;
  let needH;
  let lookY;
  if (focus === 'base' || focus === 'enhanced') {
    needW = 5.9;
    needH = 3.9;
    lookY = FLOOR_Y + 0.75;
  } else if (portrait) {
    needW = 5.9;
    needH = 7.6;
    lookY = 0;
  } else {
    needW = 12.6;
    needH = 5.0;
    lookY = -0.25;
  }
  const distW = needW / 2 / (Math.tan(fovRad / 2) * camera.aspect);
  const distH = needH / 2 / Math.tan(fovRad / 2);
  const dist = Math.max(distW, distH, 6);

  camera.position.set(
    focus === 'base' ? -STATION_SPREAD : focus === 'enhanced' ? STATION_SPREAD : 0,
    portrait && !focus ? 0.55 : 1.0,
    dist
  );
  camera.lookAt(camera.position.x, lookY, 0);
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

// ── Collapsible checklist panel (starts collapsed on portrait screens) ───────
const panelEl = document.getElementById('panel');
document.getElementById('panel-toggle').addEventListener('click', () => {
  panelEl.classList.toggle('collapsed');
});
panelEl.classList.toggle('collapsed', camera.aspect < 1.05);

// ── Projected HTML labels & tags ──────────────────────────────────────────────
const projVec = new THREE.Vector3();
function projectToScreen(anchor, yOffset) {
  anchor.getWorldPosition(projVec);
  projVec.y += yOffset;
  projVec.project(camera);
  return {
    x: (projVec.x * 0.5 + 0.5) * window.innerWidth,
    y: (-projVec.y * 0.5 + 0.5) * window.innerHeight,
    behind: projVec.z > 1,
  };
}

function updateOverlay() {
  for (const { el, anchor, dy } of labelPool) {
    const p = projectToScreen(anchor, dy);
    el.style.opacity = p.behind ? '0' : '1';
    el.style.left = `${p.x}px`;
    el.style.top = `${p.y}px`;
  }
  for (const { el, anchor } of tagPool) {
    const p = projectToScreen(anchor, 0);
    el.style.opacity = p.behind ? '0' : '1';
    el.style.left = `${p.x}px`;
    el.style.top = `${p.y}px`;
  }
}

// ── Stats readout ─────────────────────────────────────────────────────────────
const statsEl = document.getElementById('stats');
let fpsAccum = 0;
let fpsFrames = 0;
function updateStats(dt) {
  fpsAccum += dt;
  fpsFrames++;
  if (fpsAccum >= 0.5) {
    const fps = Math.round(fpsFrames / fpsAccum);
    fpsAccum = 0;
    fpsFrames = 0;
    const info = renderer.info.render;
    statsEl.innerHTML =
      `<b>${fps} FPS</b> · ${info.calls} draw calls · ${(info.triangles / 1000).toFixed(0)}k трисов`;
  }
}

// ── Main loop ─────────────────────────────────────────────────────────────────
let elapsed = 0;
let last = performance.now();
function tick(now) {
  requestAnimationFrame(tick);
  const dt = Math.min(0.05, (now - last) * 0.001);
  last = now;
  elapsed += dt;

  const t = elapsed * 0.55;
  for (const s of spinners) s.mesh.rotation.y = t + s.phase;

  renderer.render(scene, camera);
  updateOverlay();
  updateStats(dt);
}
requestAnimationFrame(tick);