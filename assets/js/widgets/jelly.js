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

  // Scalloped rim (moon-jellyfish reference): the lip is displaced radially by a
  // 12-lobe cosine so the silhouette reads as a frilled flower instead of a plain
  // circle. Tentacles hang from the LOBE PEAKS (theta = k*2PI/12, where the
  // displacement is maximal and the vertical ripple is zero) — that keeps them
  // seated on the deformed rim, which the rim-seating test measures.
  const LOBE_COUNT = 12;
  const LOBE_AMP = 0.05;
  const RIM_PEAK_R = RIM_EDGE_R * (1 + LOBE_AMP); // outer lobe tip radius
  const RIM_TROUGH_R = RIM_EDGE_R * (1 - LOBE_AMP); // inner lobe valley radius

  const root = new THREE.Group();
  // Frame budget: the bell stretches on the donate release (up to sy 1.4), and at 0.58 that
  // pushed the apex just past the top of the camera frame. Lowered from 0.50 to 0.15 because
  // the widget floated well above every other sign (peers sit at -0.40..0.12) — even with the
  // elastic overshoot the apex stays inside the frame and the tentacle tips (~-0.42) keep a
  // meter of clearance over the shadow catcher at -1.55.
  root.position.y = 0.15;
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

  // Scalloped rim displacement: radial lobe + a gentle vertical undulation, both
  // weighted to fade out well above the lip so the dome stays smooth. Axis vertices
  // (r ~ 0) are skipped — atan2 is undefined there and they must stay on the axis
  // to keep the solid closed.
  {
    const sstep = (a, b, x) => {
      const tt = clamp((x - a) / (b - a), 0, 1);
      return tt * tt * (3 - 2 * tt);
    };
    const pos = bellGeo.attributes.position;
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      const d = Math.hypot(v.x, v.z);
      if (d < 0.02) continue;
      const theta = Math.atan2(v.z, v.x);
      const w = sstep(0.34, 0.03, v.y); // 1 at the lip, 0 up on the dome
      const lobe = 1 + LOBE_AMP * Math.cos(LOBE_COUNT * theta) * w;
      pos.setX(i, v.x * lobe);
      pos.setZ(i, v.z * lobe);
      pos.setY(i, v.y + Math.sin(LOBE_COUNT * theta) * 0.05 * w);
    }
    pos.needsUpdate = true;
  }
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

  // Radial canals (coloured-jellyfish reference): thin glowing stripes fanning from
  // the apex down to the lip, strongest near the rim. Injected into the physical
  // shader; the rim rig chains on top of this via its onBeforeCompile wrapper.
  const canalColor = { value: new THREE.Color(cfg.palette.liquid) };
  bellMat.onBeforeCompile = (shader) => {
    shader.uniforms.uCanalColor = canalColor;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vJellyPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvJellyPos = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vJellyPos;\nuniform vec3 uCanalColor;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
         float jAng = atan(vJellyPos.z, vJellyPos.x);
         float jRim = 1.0 - smoothstep(0.05, 0.52, vJellyPos.y);
         float jCanal = pow(abs(sin(jAng * 9.0)), 8.0) * jRim;
         totalEmissiveRadiance += uCanalColor * jCanal * 0.22;`
      );
  };
  bellMat.customProgramCacheKey = () => 'jelly-canal-v1';

  const bell = new THREE.Mesh(bellGeo, bellMat);
  // Translucent dome: an opaque depth shadow under it reads as a solid disc —
  // the bell, its glow core and the additive plankton opt out of the shadow pass
  bell.userData.noShadow = true;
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
  coreMesh.userData.noShadow = true;
  coreMesh.position.y = 0.26;
  coreMesh.scale.set(1.25, 0.62, 1.25);
  bellAnchor.add(coreMesh);

  // ── Oral arms (thick, bright, from the CENTRE of the bell) ───────────────────
  // These are the visual counterweight to the thin filaments: 3 fat glowing arms that come
  // out of the bell's middle, thicken, and split into two tines near the bottom.
  //
  // They used to be a failure in two opposite directions:
  //   * parented to `pivot` at y = 0.42, i.e. dead centre under the dome — all four broad
  //     ribbons occupied the same space there and z-fought each other into invisibility;
  //   * then moved to the rim to escape that z-fighting, which made them a second ring of
  //     filaments: radius 0.695 against the 0.803 of the thin tentacles, so they stopped
  //     reading as a separate, heavier element at all.
  // The fix is a dedicated anchor in the CENTRE (no horizontal squash scale, so the arms
  // keep their thickness) plus a small azimuthal offset so the 3 arms never coincide.
  const armAnchor = new THREE.Group();
  pivot.add(armAnchor);

  const armMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(cfg.palette.liquid),
    emissive: new THREE.Color(cfg.palette.glow),
    emissiveIntensity: 1.15,
    roughness: 0.28,
    metalness: 0.0,
    side: THREE.DoubleSide,
    // Semi-transparency here is safe: `transparent` materials are drawn after the
    // transmissive bell and are sorted back-to-front among themselves. Kept high (0.95)
    // because at 0.72 the arms washed out into the bell behind them.
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
  });

  const arms = [];
  const ARM_COUNT = 3;
  const ARM_LEN = 1.05;
  for (let i = 0; i < ARM_COUNT; i++) {
    const a = (i / ARM_COUNT) * Math.PI * 2 + 0.4;
    const segs = 16;
    const armLen = ARM_LEN * (0.88 + (i % 3) * 0.09);
    const built = closedTentacle(THREE, {
      length: armLen,
      baseRadius: 0.125,
      tipRadius: 0.035,
      sway: 0.08,
      curl: 0.10,
      phase: a,
      segments: segs,
      radialSegments: 12,
    });

    let pos = built.geometry.attributes.position;
    // 1. Ribbon, not a rope: squash the tube along its local X (×1.55 keeps it broad but
    //    still visibly a solid arm, where the old ×2.6 made a paper-thin fin).
    for (let v = 0; v < pos.count; v++) pos.setX(v, pos.getX(v) * 1.55);

    // 2. Fork: in the last third the two halves of the ribbon are pushed apart along X, so
    //    the arm visibly splits into two tines. Vertices are pushed away from the spine
    //    instead of being displaced globally, otherwise the whole arm shears sideways.
    const forkFrom = 0.62;
    for (let v = 0; v < pos.count; v++) {
      const yLocal = pos.getY(v); // 0 at the base, -ARM_LEN at the tip
      const u = clamp(-yLocal / armLen, 0, 1);
      if (u <= forkFrom) continue;
      const k = (u - forkFrom) / (1 - forkFrom); // 0..1 across the forking zone
      const side = Math.sign(pos.getX(v)) || 1;
      pos.setX(v, pos.getX(v) + side * k * k * 0.13);
      // And let the tines splay outwards as well, so the fork is visible in silhouette.
      pos.setZ(v, pos.getZ(v) + side * k * k * 0.035);
    }

    // 3. Frill: the ribbon edge ruffles harder towards the tip — the oral arms of a
    //    real moon jelly read as cascading lace, not smooth paddles. Radial waves on
    //    the ribbon width + a lateral ripple keep it alive from every angle.
    for (let v = 0; v < pos.count; v++) {
      const yLocal = pos.getY(v);
      const u = clamp(-yLocal / armLen, 0, 1);
      if (u < 0.1) continue;
      const k = (u - 0.1) / 0.9;
      pos.setX(v, pos.getX(v) * (1 + Math.sin(u * 24 + a * 5) * 0.32 * k));
      pos.setZ(v, pos.getZ(v) + Math.cos(u * 17 + a * 3) * 0.022 * k);
    }
    pos.needsUpdate = true;
    built.geometry.computeVertexNormals();

    const mesh = new THREE.Mesh(built.geometry, armMat);
    // Spread over a small circle around the axis. At 0.055 all three overlapped into one
    // white blob in the render; 0.15 keeps them reading as a cluster from the centre while
    // staying far inside the rim (0.80) and well clear of the thin filaments.
    const rr = 0.14;
    mesh.position.set(Math.cos(a) * rr, 0, Math.sin(a) * rr);
    mesh.rotation.y = -a;
    mesh.renderOrder = 5;
    armAnchor.add(mesh);
    arms.push({
      mesh,
      baseSpine: built.spine.map((p) => p.clone()),
      curvePts: built.spine.map((p) => p.clone()),
      radiusAt: built.radiusAt,
      segs,
      rad: 12,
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
  // 12 main filaments, one per scallop lobe (peaks at theta = k*2PI/12), so every
  // root sits exactly on a lobe tip of the deformed rim.
  const TENT_COUNT = 12;
  for (let i = 0; i < TENT_COUNT; i++) {
    const a = (i / TENT_COUNT) * Math.PI * 2;
    // Peak radius minus the 0.005 bury that tucks the base cap into the lip.
    const r = RIM_PEAK_R - 0.005;
    // Tentacles hang below the bell; the bell claims the upper half of the frame, so the
    // filaments must stay under ~1.0 or they run out of the bottom of the view.
    const length = 0.92 + rng() * 0.34;
    const built = closedTentacle(THREE, {
      length,
      baseRadius: 0.016,
      tipRadius: 0.004,
      sway: 0.42 + rng() * 0.2,
      curl: 0.3,
      phase: rng() * Math.PI * 2,
      segments: 18,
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
      segs: 18,
      rad: 6,
      base: mesh.position.clone(),
      phase: rng() * Math.PI * 2,
      speed: 0.7 + rng() * 0.5,
      length,
    });
  }

  // Long dark trailing hairs (coloured-jellyfish reference): thin, dim, noticeably
  // longer than the glowing filaments, rooted in the lobe VALLEYS between them.
  const tendrilMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(cfg.palette.liquid),
    emissive: new THREE.Color(cfg.palette.glow),
    emissiveIntensity: 0.25,
    roughness: 0.55,
    metalness: 0.0,
  });
  const tendrils = [];
  const TENDRIL_COUNT = 6;
  for (let i = 0; i < TENDRIL_COUNT; i++) {
    const a = ((i + 0.5) / TENDRIL_COUNT) * Math.PI * 2;
    const r = RIM_TROUGH_R - 0.004;
    const length = 1.28 + rng() * 0.26;
    const built = closedTentacle(THREE, {
      length,
      baseRadius: 0.009,
      tipRadius: 0.0025,
      sway: 0.55 + rng() * 0.2,
      curl: 0.22,
      phase: rng() * Math.PI * 2,
      segments: 16,
      radialSegments: 5,
    });
    const mesh = new THREE.Mesh(built.geometry, tendrilMat);
    mesh.position.set(Math.cos(a) * r, -0.01, Math.sin(a) * r);
    rimAnchor.add(mesh);
    tendrils.push({
      mesh,
      baseSpine: built.spine.map((p) => p.clone()),
      curvePts: built.spine.map((p) => p.clone()),
      radiusAt: built.radiusAt,
      segs: 16,
      rad: 5,
      phase: rng() * Math.PI * 2,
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
  drifterMesh.userData.noShadow = true;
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
    tendrilMat.color.set(cfg.palette.liquid);
    tendrilMat.emissive.set(glow);
    canalColor.value.set(cfg.palette.liquid);
    tipMat.color.set(glow);
    drifterMat.color.set(glow);
    coreLight.color.set(glow);
    goalGlow = cfg.params.glow ?? 0.6;
    tentacleMat.emissiveIntensity = 0.6 + goalGlow * 1.3;
    // The oral arms are the bright element: they must out-glow the thin filaments, which
    // sit at 0.5 + energy * 1.5 below. Keep them clearly above that.
    armMat.emissiveIntensity = 0.55 + goalGlow * 0.5;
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
      // Two travelling waves at incommensurate frequencies + a faster harmonic near
      // the tip — the superposition never loops visibly, so the filaments read as
      // living tissue instead of a metronome. `beat` adds a radial kick per pulse.
      const wave = Math.sin(time * 1.6 + record.phase + u * 3.4) * amp * u * u;
      const wave2 = Math.sin(time * 2.7 + record.phase * 1.7 + u * 7.0) * amp * 0.35 * u;
      const kick = beat * 0.16 * u * u;
      curvePts[s].set(
        p.x + wave + wave2 + Math.cos(record.phase) * kick,
        p.y + Math.abs(wave) * 0.18,
        p.z +
          Math.sin(time * 1.35 + record.phase + u * 3.0) * amp * u * u +
          Math.cos(time * 2.2 + record.phase + u * 6.0) * amp * 0.3 * u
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
    // The idle pulse is shaped like a real jellyfish beat: a quick rounded
    // contraction (positive lobe squared) and a slow gentle relaxation, plus a
    // very slow secondary swell so two consecutive pulses never look identical.
    const raw = Math.sin(t * 1.25);
    const idleBeat = idle
      ? (raw > 0 ? raw * raw * 0.075 : raw * 0.03) + Math.sin(t * 0.37 + 1.1) * 0.012
      : 0;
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

    // The oral arms hang from the CENTRE of the bell, so they follow the bell's tilt and
    // its vertical stretch, but deliberately NOT its horizontal squash: scaling them by
    // sxz would fatten the fat arms on every contraction and destroy the thickness
    // difference against the thin filaments.
    armAnchor.rotation.copy(bellAnchor.rotation);
    armAnchor.position.copy(bellAnchor.position);
    armAnchor.scale.set(1, sy, 1);
    // Slow corkscrew drift: the frilled arms twist like the cascading ribbon of a
    // real moon jelly instead of hanging frozen in azimuth.
    armAnchor.rotation.y += t * 0.12;
    bellAnchor.rotation.z = idle ? Math.sin(t * 0.62) * 0.05 : 0;
    bellAnchor.rotation.x = idle ? Math.cos(t * 0.53) * 0.04 : 0;

    // ── Luminescence ──
    const energy = 0.28 + goalGlow * 0.7 + flash * 0.6 + flashEnergy * 0.9;
    bellMat.emissiveIntensity = 0.16 + energy * 0.5;
    coreMat.emissiveIntensity = 1.4 + energy * 2.2;
    tentacleMat.emissiveIntensity = 0.5 + energy * 1.5;
    armMat.opacity = clamp(0.72 + energy * 0.1, 0.66, 0.9);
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
    // Dark trailing hairs whip a little wider than the glowing filaments.
    for (const td of tendrils) sweepTentacle(td, t, squash, amp * 2.8);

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
    tendrilMat.dispose();
    tipMat.dispose();
    tipGeo.dispose();
    drifterGeo.dispose();
    drifterMat.dispose();
    drifterMesh.dispose?.();
    for (const arm of arms) arm.mesh.geometry.dispose();
    for (const tc of tentacles) tc.mesh.geometry.dispose();
    for (const td of tendrils) td.mesh.geometry.dispose();
  }

  return { object3d: root, update, donate, setLevel, applyConfig, dispose };
}
