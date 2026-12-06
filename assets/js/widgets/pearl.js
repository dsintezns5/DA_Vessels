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
  // Finer ribs (13) read as the pleated fan of a real scallop valve (user reference).
  const VALVE = { radius: 0.95, rise: 0.46, lipLift: 0.05, ribs: 16, ribDepth: 0.045, wall: 0.055, steps: 20 };
  const VALVE_OVAL = 0.78; // squash along the bowl's forward axis -> a fan, not a disc

  const PEARL_R = 0.30;

  // Marker: temporarily tint the valves so the render can be attributed per mesh.
  const root = new THREE.Group();
  root.position.y = 0.10;
  const pivot = new THREE.Group();
  // Reference composition (scallop with a pearl): the camera sees the shell almost
  // from the side — the lower valve lies as a cradle, the upper one stands up behind
  // the pearl like a fan. The assembly only leans ~16° towards the viewer so the
  // cradle's opening and the pearl both read.
  pivot.rotation.x = 0.28;
  root.add(pivot);

  // ── Materials ────────────────────────────────────────────────────────────────
  // Nacre: a thin, slightly rough dielectric with strong iridescence. It is NOT glass —
  // `transmission` here would refract the pearl straight through the bowl and, worse,
  // pull the shell out of the opaque pass. Iridescence + clearcoat is what actually
  // gives mother-of-pearl its shifting sheen.
  const nacreMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(cfg.palette.glass),
    roughness: 0.3,
    metalness: 0.0,
    clearcoat: 0.6,
    clearcoatRoughness: 0.12,
    iridescence: 0.6,
    iridescenceIOR: 1.5,
    iridescenceThicknessRange: [180, 720],
    sheen: 0.15,
    sheenColor: new THREE.Color(cfg.palette.glow),
    sheenRoughness: 0.4,
    envMapIntensity: 0.85,
    side: THREE.DoubleSide, // the lining is seen from inside when the valve opens
  });
  // Reference shells are tinted, not paper-white: mix a deepened liquid hue into
  // the glass base. Lightness comes down hard — the studio lights saturate pale
  // bases into a featureless white blob (user report).
  nacreMat.color.lerp(new THREE.Color(cfg.palette.liquid).offsetHSL(0, 0.08, -0.22), 0.75).multiplyScalar(0.72);

  // Radial growth stripes on the lining (user reference: darker fan stripes running
  // from the hinge to the wavy rim). Same injection technique as the jelly canals.
  const stripeColor = { value: new THREE.Color(cfg.palette.liquid) };
  nacreMat.onBeforeCompile = (shader) => {
    shader.uniforms.uStripeColor = stripeColor;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPearlPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPearlPos = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPearlPos;\nuniform vec3 uStripeColor;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
         float pAng = atan(vPearlPos.z, vPearlPos.x);
         float pR = clamp(length(vPearlPos.xz), 0.0, 1.0);
         float pStripe = pow(abs(sin(pAng * 6.5 + pR * 1.5)), 10.0)
                        * smoothstep(0.12, 0.55, pR);
         totalEmissiveRadiance += uStripeColor * pStripe * 0.3;`
      );
  };
  nacreMat.customProgramCacheKey = () => 'pearl-stripes-v1';

  // The standing fan gets its own DARKER clone of the nacre (user reference: the
  // fan is a deeper hue than the cradle). Two tones separate the shells visually —
  // with one material they merged into a single flower-like blob from the front.
  const fanMat = nacreMat.clone();
  fanMat.color.multiplyScalar(0.45);
  // Matte-er than the cradle: less specular wash means the darker base tone
  // actually reads on screen instead of blowing out under the studio key light.
  fanMat.roughness = 0.42;
  fanMat.clearcoat = 0.25;

  const pearlMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#ffefdd'),
    roughness: 0.1,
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
    envMapIntensity: 1.5,
  });

  // ── Valves ───────────────────────────────────────────────────────────────────
  const valve = buildValveSection(VALVE);
  // Swept manually, not lathed: the flutes vary with theta, which a lathe cannot express
  // (that is why the first version was a smooth bowl with a blunt rim).
  const valveGeo = buildValveGeometry(THREE, valve, 72);

  // Wavy scalloped rim (user reference): a sinusoid modulates the rim radius and
  // height, faded in only near the lip so the bowl body stays smooth. Axis vertices
  // are skipped (atan2 undefined there, and they must stay on the axis).
  function scallopRim(geo) {
    const sstep = (a, b, x) => {
      const tt = clamp((x - a) / (b - a), 0, 1);
      return tt * tt * (3 - 2 * tt);
    };
    const pos = geo.attributes.position;
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      const d = Math.hypot(v.x, v.z);
      if (d < 0.02) continue;
      const theta = Math.atan2(v.z, v.x);
      const w = sstep(0.24, 0.44, v.y); // 0 on the bowl floor, 1 at the lip
      const scallop = 1 + 0.025 * Math.sin(theta * 22) * w;
      pos.setX(i, v.x * scallop);
      pos.setZ(i, v.z * scallop);
      pos.setY(i, v.y + Math.cos(theta * 22) * 0.01 * w);
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
  }
  scallopRim(valveGeo);

  // The STANDING valve is a different, much FLATTER sweep: a real scallop's upper
  // valve is a pleated fan, not a deep bowl. Viewed face-on (which is how the engine
  // camera sees a standing valve) a deep bowl bulges into a "flower"; a shallow fan
  // with radial pleats reads as the reference photo.
  const fanGeo = buildValveGeometry(
    THREE,
    buildValveSection({ ...VALVE, rise: 0.2, wall: 0.045 }),
    72
  );
  scallopRim(fanGeo);

  // ── The two valves ───────────────────────────────────────────────────────────
  // Reference composition (scallop + pearl photo): the LOWER valve lies almost flat
  // as a cradle — mouth up, a hair towards the camera, so we see its nacre lining
  // and the wavy rim. The UPPER valve STANDS UP behind the pearl like a pleated fan,
  // lining facing the camera, full size — it frames the pearl instead of hiding
  // behind it. The pearl sits in the cradle, its lower half cupped by the rim.
  //
  // The old arrangement (both valves as tilted bowls, 35° assembly lean, tiny rear
  // valve) read as an incoherent white blob from the near-level engine camera —
  // that is exactly what the user rejected.
  //
  // Never mirror a valve with `scale.y = -1` — a negative determinant reverses the
  // triangle winding and FrontSide culls the whole mesh.
  const LOWER_TILT = 0.22; // cradle: mouth up, tipped towards the camera
  const LID_TILT = 1.0; // fan stands up, reclined enough for the pleats to shade

  const lowerPivot = new THREE.Group();
  lowerPivot.position.set(0, -0.40, 0.24);
  pivot.add(lowerPivot);
  const lowerValve = new THREE.Mesh(valveGeo, nacreMat);
  lowerValve.scale.set(1, 1, VALVE_OVAL);
  lowerValve.renderOrder = 2;
  lowerPivot.add(lowerValve);

  // Fan geometry reality check: a flat fan tilted at ~73° spans roughly ±0.85 in
  // local Y around its pivot, while the cradle's far rim only reaches +0.50 (pivot
  // space). The fan pivot therefore sits HIGH (+0.02) and far back (-0.62): its
  // top arc rises ~0.4 above the cradle rim, and its bottom half stays hidden
  // behind the cradle body — the partial-circle scallop silhouette, not a flower.
  const upperPivot = new THREE.Group();
  upperPivot.position.set(0, 0.02, -0.62);
  pivot.add(upperPivot);
  const upperValve = new THREE.Mesh(fanGeo, fanMat);
  upperValve.scale.set(0.9, 0.9, VALVE_OVAL);
  upperValve.renderOrder = 2;
  upperPivot.add(upperValve);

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
  // Sits IN the cradle: underside cupped by the lower rim, upper half silhouetted
  // against the standing fan — the exact read of the reference photo.
  const PEARL_HOME = new THREE.Vector3(0, 0.55, 0.08);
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
    nacreMat.color.lerp(new THREE.Color(cfg.palette.liquid).offsetHSL(0, 0.08, -0.22), 0.75).multiplyScalar(0.72);
    fanMat.color.copy(nacreMat.color).multiplyScalar(0.45);
    nacreMat.sheenColor.set(glow);
    stripeColor.value.set(cfg.palette.liquid);
    pearlMat.sheenColor.set(glow);
    pearlMat.emissive.set(glow);
    glowLight.color.set(glow);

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

    // Shell opening: the cradle tips a little further towards the camera and the
    // standing fan reclines away from the pearl, like a real scallop gapping open.
    const openAmount = clamp(goalOpen + open * 0.22, 0, 1.25);
    const lowerTilt = LOWER_TILT + openAmount * 0.1;
    const lidTilt = LID_TILT - openAmount * 0.5;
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

    // Emissive + real light follow the same energy envelope. Scaled down from the
    // old build: at full strength everything blew into one white blob (user report).
    const energy = 0.22 + beat * 0.08 + pulse * 0.85 + flashEnergy * 1.3;
    pearlMat.emissiveIntensity = energy * 0.6;
    glowLight.intensity = 1.6 + pulse * 6.0 + flashEnergy * 8.0;

    studio.setCoreLight(cfg.palette.glow, 0.85 + pulse * 1.4 + flashEnergy * 1.8);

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
    fanGeo.dispose();
    pearlGeo.dispose();
    nacreMat.dispose();
    fanMat.dispose();
    pearlMat.dispose();
    // Glow light is a plain Object3D child, nothing to release.
  }

  return { object3d: root, update, donate, setLevel, applyConfig, dispose };
}
