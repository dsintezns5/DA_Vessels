import { clamp } from '../core/format.js';
import { buildValveGeometry, buildValveSection, makeRng } from '../gfx/organic.js';

/**
 * 22. PEARL IN A SHELL (`pearl`)
 *
 * A scallop opens around a luminous pearl.
 *
 * Built as a real shell rather than a dish: the valve cross-section walks the fluted
 * outside up to a rounded lip and back down the nacre-lined inside to the axis, so the
 * bowl is a closed solid and the camera can look into it from above. The two valves share
 * one hinge, the bottom one is tilted back so the opening faces the viewer, and the pearl
 * floats on the hinge axis where both halves frame it.
 */
export function createPearlWidget(ctx, initialCfg) {
  const { THREE, materials, particles, physics, studio } = ctx;
  let cfg = initialCfg;

  // A shallow lathe bowl reads as a plate, not a shell. Real depth plus an oval
  // footprint (scallops are fans, wider than deep) is what makes it read as a valve.
  // 20 profile steps x 72 radial segments per skin: enough for smooth flutes, and about a
  // third of the triangles of the first build (34k tris/widget was well above the budget).
  const VALVE = { radius: 0.95, rise: 0.46, lipLift: 0.05, ribs: 9, ribDepth: 0.05, wall: 0.055, steps: 20 };
  const VALVE_OVAL = 0.78; // squash along the bowl's forward axis -> a fan, not a disc

  const PEARL_R = 0.30;

  // Marker: temporarily tint the valves so the render can be attributed per mesh.
  const root = new THREE.Group();
  root.position.y = 0.10;
  const pivot = new THREE.Group();
  // The engine camera is almost level with the widget (y = 0.12 at z = 5.85, i.e. ~1°
  // above the horizon), so a bowl whose mouth points straight up would be seen exactly
  // edge-on — a dome, never an opening. Tilting the whole assembly towards the viewer is
  // what gives the shell its readable "open mouth + nacre lining" view. Doing this per
  // valve instead (rotating each valve by 90°) just made the bowls collide.
  pivot.rotation.x = 0.62;
  root.add(pivot);

  // ── Materials ────────────────────────────────────────────────────────────────
  // Nacre: a thin, slightly rough dielectric with strong iridescence. It is NOT glass —
  // `transmission` here would refract the pearl straight through the bowl and, worse,
  // pull the shell out of the opaque pass. Iridescence + clearcoat is what actually
  // gives mother-of-pearl its shifting sheen.
  const nacreMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(cfg.palette.glass),
    roughness: 0.22,
    metalness: 0.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    iridescence: 1.0,
    iridescenceIOR: 1.5,
    iridescenceThicknessRange: [180, 720],
    sheen: 0.55,
    sheenColor: new THREE.Color(cfg.palette.glow),
    sheenRoughness: 0.4,
    envMapIntensity: 1.9,
    side: THREE.DoubleSide, // the lining is seen from inside when the valve opens
  });

  const pearlMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#fff8f2'),
    roughness: 0.06,
    metalness: 0.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    iridescence: 0.85,
    iridescenceIOR: 1.42,
    iridescenceThicknessRange: [260, 900],
    sheen: 0.8,
    sheenColor: new THREE.Color(cfg.palette.glow),
    emissive: new THREE.Color(cfg.palette.glow),
    emissiveIntensity: 0.22,
    envMapIntensity: 2.3,
  });

  const footMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(cfg.palette.accent),
    roughness: 0.34,
    metalness: 0.82,
    envMapIntensity: 1.6,
  });

  // ── Valves ───────────────────────────────────────────────────────────────────
  const valve = buildValveSection(VALVE);
  // Swept manually, not lathed: the flutes vary with theta, which a lathe cannot express
  // (that is why the first version was a smooth bowl with a blunt rim).
  const valveGeo = buildValveGeometry(THREE, valve, 72);

  // ── The two valves ───────────────────────────────────────────────────────────
  // Composition, and why the two obvious alternatives were wrong:
  //   * "butterfly" (both halves rolled apart about a shared hinge): each valve is a wide
  //     fan (r 0.95 vs h 0.63), so the two fans coincide on screen and one hides the
  //     other completely;
  //   * "closed lid on top": the lid covers the bowl and the whole widget is one blob.
  // What actually reads is the real-life arrangement: the LOWER valve rests with its
  // mouth up and slightly towards the camera (so its nacre lining is what we see), and
  // the LID stands behind it, tipped away, showing its ribbed outer shell. The pearl
  // floats in the opening between the two rims.
  //
  // Never mirror a valve with `scale.y = -1` — a negative determinant reverses the
  // triangle winding and FrontSide culls the whole mesh.
  // Camera reality check: the engine camera sits at y 0.12 / z 5.85, i.e. ~1° above the
  // horizon. A bowl facing the camera head-on is therefore seen straight down its throat
  // and reads as a flat disc; a bowl facing up is seen edge-on and reads as a dome.
  // The usable window is tilted ~35°: mouth up AND towards the viewer, so the far wall of
  // the lining is visible, the rim is an arc, and the bowl has depth.
  const LOWER_TILT = -0.16; // mouth up, tipped slightly towards the camera
  const LID_TILT = -0.55; // rear valve leans away, so only its ribbed edge shows

  const lowerPivot = new THREE.Group();
  lowerPivot.position.set(0, -0.46, 0.06);
  pivot.add(lowerPivot);
  const lowerValve = new THREE.Mesh(valveGeo, nacreMat);
  lowerValve.scale.set(1, 1, VALVE_OVAL);
  lowerValve.renderOrder = 2;
  lowerPivot.add(lowerValve);

  // The rear valve is smaller: it reads as the shell's far half, and at full size it
  // filled the frame and covered the front bowl entirely (verified with per-mesh colour
  // markers: the rear valve rendered 27k px, the front one 0 px).
  const upperPivot = new THREE.Group();
  upperPivot.position.set(0, -0.30, -1.20);
  pivot.add(upperPivot);
  const upperValve = new THREE.Mesh(valveGeo, nacreMat);
  upperValve.scale.set(0.66, 0.66, VALVE_OVAL);
  upperValve.renderOrder = 2;
  upperPivot.add(upperValve);

  // Decorative hinge knuckle: a small brass barrel that hides the seam of both valves.
  const hinge = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.42, 20), footMat);
  hinge.rotation.z = Math.PI / 2;
  hinge.position.set(0, 0.07, -0.44);
  pivot.add(hinge);

  // A ring of tiny pearls along the hinge, so the joint reads as jewellery, not a seam.
  const beadGeo = new THREE.SphereGeometry(0.028, 14, 10);
  for (let i = -3; i <= 3; i++) {
    if (i === 0) continue;
    const bead = new THREE.Mesh(beadGeo, pearlMat);
    bead.position.set(i * 0.055, 0.075, -0.45);
    pivot.add(bead);
  }

  // ── Pearl ────────────────────────────────────────────────────────────────────
  // Float/bounce spring drives the height of the pearl above the lower valve.
  const floatSpring = new physics.Spring1D(0, { stiffness: 62, damping: 7.4, min: 0, max: 1.5 });
  const pearlGeo = new THREE.SphereGeometry(PEARL_R, 48, 36);
  // The pearl is a child of the LOWER VALVE and lives in its local frame, where "inside the
  // bowl" is unambiguous: local +Y is the mouth, local y≈0.34 is the middle of the lining.
  // Placing it in world coordinates always ended up on the near rim, which is the lowest
  // point of the bowl on screen, so the pearl read as a ball hanging under the shell.
  // Local frame of the lower valve: the rim is at y ≈ 0.51 and the lining bottom at y = 0.
  // Nestling it at 0.30 (dead centre of the bowl) is physically right but reads badly: from
  // the near-horizontal engine camera the front rim cuts the pearl in half and it looks like
  // a ball hanging under the shell. Siting it in the MOUTH — its underside still inside the
  // bowl, its body proud of the rim — is what the eye reads as "pearl in an open shell".
  const PEARL_HOME = new THREE.Vector3(0, 0.64, 0);
  const pearlPivot = new THREE.Group();
  pearlPivot.position.copy(PEARL_HOME);

  // Placed in WORLD space, just in front of both rims. The camera is almost level with the
  // widget, so a pearl that is geometrically "inside" the bowl is hidden behind the near
  // rim; a pearl floating a little proud of the opening is what the eye reads as "in the
  // shell". Every nested-into-the-bowl placement (local frame or box centre) was invisible
  // or poked out at the bottom of the frame.
  lowerPivot.add(pearlPivot);
  const pearl = new THREE.Mesh(pearlGeo, pearlMat);
  pearlPivot.add(pearl);

  // No additive shell around the pearl: an additive back-face sphere is drawn in the
  // transparent pass, so it lands IN FRONT of the pearl and washes it out into a blank
  // disc (the colour-coded depth map showed the halo owning every pixel of the pearl).
  // The pearl's own emissive plus the PointLight already sell the glow.

  // The pearl itself is lit from inside on donation; a real PointLight also spills that
  // light onto the nacre bowl around it, which is what sells the effect.
  const glowLight = new THREE.PointLight(new THREE.Color(cfg.palette.glow), 0.0, 6.0, 2.0);
  pearlPivot.add(glowLight);

  // ── Motif particles ──────────────────────────────────────────────────────────
  const motes = particles.createParticleField(THREE, {
    maxCount: 90,
    texture: materials.getStarTexture(),
    baseSize: 16,
    additive: true,
    renderOrder: 9,
  });
  pivot.add(motes.points);

  const rng = makeRng(20240617);
  const moteSeeds = Array.from({ length: 40 }, () => ({
    a: rng() * Math.PI * 2,
    r: 0.5 + rng() * 0.7,
    y: 0.1 + rng() * 0.9,
    s: 0.4 + rng() * 0.9,
    p: rng() * Math.PI * 2,
  }));

  // ── State ────────────────────────────────────────────────────────────────────
  const openSpring = new physics.Spring1D(0, { stiffness: 46, damping: 7.2, min: 0, max: 1.25 });
  const pulseSpring = new physics.Spring1D(0, { stiffness: 120, damping: 6.8, min: 0, max: 2.0 });
  let flashEnergy = 0;
  let goalOpen = 0.0;
  let moteAccum = 0;

  function applyConfig(nextCfg) {
    cfg = nextCfg;
    const glow = new THREE.Color(cfg.palette.glow);
    const glass = new THREE.Color(cfg.palette.glass);
    nacreMat.color.set(glass);
    nacreMat.sheenColor.set(glow);
    pearlMat.sheenColor.set(glow);
    pearlMat.emissive.set(glow);
    glowLight.color.set(glow);
    footMat.color.set(cfg.palette.accent);

    // `glowColor` lets a streamer run a cool blue pearl or a warm pink one.
    const tint = cfg.params.tint;
    if (tint === 'rose') pearlMat.emissive.set('#ff9ec4');
    else if (tint === 'aqua') pearlMat.emissive.set('#8ff0ff');
    else if (tint === 'gold') pearlMat.emissive.set('#ffd98a');
    else pearlMat.emissive.set(glow);

    const open = cfg.params.open ?? 0.72;
    goalOpen = open;
  }
  applyConfig(cfg);

  function setLevel(v) {
    // Goal/session mode: the shell opens progressively as the target fills.
    goalOpen = clamp(0.15 + v * 0.95, 0, 1.15);
  }

  function spawnMote(power = 0.5) {
    const seed = moteSeeds[Math.floor(rng() * moteSeeds.length)];
    const c1 = new THREE.Color(cfg.palette.glow);
    const c2 = new THREE.Color(cfg.palette.accent);
    const col = rng() > 0.5 ? [c1.r * 1.7, c1.g * 1.7, c1.b * 1.7] : [c2.r * 1.4, c2.g * 1.4, c2.b * 1.4];
    motes.spawn({
      x: Math.cos(seed.a) * seed.r * 0.5,
      y: 0.05 + rng() * 0.4,
      z: Math.sin(seed.a) * seed.r * 0.5,
      vx: Math.cos(seed.a) * (0.12 + rng() * 0.3) * (0.6 + power),
      vy: (0.35 + rng() * 0.75) * (0.7 + power * 0.8),
      vz: Math.sin(seed.a) * (0.12 + rng() * 0.3) * (0.6 + power),
      size: seed.s * (0.5 + rng() * 0.8),
      ttl: 1.4 + rng() * 1.6,
      color: col,
      alpha: 1.0,
    });
  }

  function donate(_evt, power = 1.0) {
    // 1. The shell snaps open.
    openSpring.impulse(4.2 * power);
    goalOpen = 1.05;
    // 2. The pearl lifts out of the bowl.
    floatSpring.impulse(2.6 * power + 0.8);
    pulseSpring.impulse(3.4 * power);
    flashEnergy = clamp(flashEnergy + 0.9 + power * 0.7, 0, 2.2);
    const count = Math.round(22 + power * 34);
    for (let i = 0; i < count; i++) spawnMote(power);
  }

  function update(dt, t) {
    const idle = cfg.behavior.idle !== false;
    const open = openSpring.step(dt);
    const float = floatSpring.step(dt);
    const pulse = pulseSpring.step(dt);
    flashEnergy *= Math.exp(-dt * 1.5);

    // Shell opening: the halves roll further apart and lean back together. The closed
    // shell is a clamshell standing on its hinge; opening swings both bowls outwards.
    const openAmount = clamp(goalOpen + open * 0.22, 0, 1.25);
    // Opening spreads the two valves: the lid stands up and further back, the lower bowl
    // tips a little more towards the camera.
    const lowerTilt = LOWER_TILT - openAmount * 0.12;
    // Lid leans further back as the shell opens (away from the bowl, not over it).
    const lidTilt = LID_TILT + openAmount * 0.26;
    lowerPivot.rotation.x = lowerTilt;
    upperPivot.rotation.x = lidTilt;

    // Breathing idle: both valves rock barely perceptibly, like something alive inside.
    if (idle) {
      const breathe = Math.sin(t * 1.15) * 0.022;
      lowerPivot.rotation.x = lowerTilt + breathe;
      upperPivot.rotation.x = lidTilt - breathe;
    }

    // Pearl: floats up on donation, drifts back down with the spring.
    // The pearl lives in the lower valve's LOCAL frame (parented to it), so its home is a
    // constant: local +Y is the mouth of the bowl. On donation it rises out of the bowl
    // along that same axis and the spring brings it back.
    const rise = clamp(float, 0, 1.6) * 0.5 + (idle ? Math.sin(t * 1.55) * 0.02 : 0);
    pearlPivot.position.set(0, PEARL_HOME.y + rise, 0);
    const beat = 0.5 + 0.5 * Math.sin(t * 2.6);
    const pulseScale = 1.0 + pulse * 0.10 + beat * 0.012;
    pearlPivot.scale.setScalar(pulseScale);

    // Emissive + real light follow the same energy envelope.
    const energy = 0.22 + beat * 0.08 + pulse * 0.85 + flashEnergy * 1.3;
    pearlMat.emissiveIntensity = energy * 1.05;
    glowLight.intensity = 2.2 + pulse * 9.0 + flashEnergy * 12.0;

    studio.setCoreLight(cfg.palette.glow, 1.9 + pulse * 2.2 + flashEnergy * 2.6);

    // Nacre sheen breathes with the pearl so the bowl catches the light it throws.
    nacreMat.iridescence = clamp(0.85 + pulse * 0.15 + beat * 0.05, 0, 1.0);

    if (idle) {
      moteAccum += dt * (2.4 + pulse * 10 + flashEnergy * 14);
      while (moteAccum >= 1) {
        moteAccum -= 1;
        spawnMote(0.25 + pulse * 0.4);
      }
    }

    motes.step(dt, (i, i3, h, age01, pos, vel, sizes, alphas) => {
      const seed = moteSeeds[i % moteSeeds.length];
      pos[i3] += (vel[i3] + Math.sin(t * 1.1 + seed.p) * 0.06) * h;
      pos[i3 + 1] += vel[i3 + 1] * h;
      pos[i3 + 2] += (vel[i3 + 2] + Math.cos(t * 0.9 + seed.p) * 0.06) * h;
      vel[i3] *= Math.exp(-h * 0.9);
      vel[i3 + 1] *= Math.exp(-h * 0.55);
      vel[i3 + 2] *= Math.exp(-h * 0.9);
      alphas[i] = Math.sin(age01 * Math.PI) * (0.55 + 0.35 * Math.sin(t * 6 + seed.p));
    });
  }

  function dispose() {
    motes.dispose();
    valveGeo.dispose();
    upperValve.geometry.dispose();
    pearlGeo.dispose();
    beadGeo.dispose();
    hinge.geometry.dispose();
    nacreMat.dispose();
    pearlMat.dispose();
    footMat.dispose();
    // Glow light is a plain Object3D child, nothing to release.
  }

  return { object3d: root, update, donate, setLevel, applyConfig, dispose };
}
