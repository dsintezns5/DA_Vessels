import { clamp } from '../core/format.js';
import { radiusAtHeight } from '../gfx/geometry.js';

/**
 * Lava lamp deck constants — one source of truth for every surface that meets at
 * the bottom of the glass. Keeping them in one place is what prevents the coplanar
 * (Z-fighting) stack described below.
 */
const LAMP = {
  /** Nominal world Y where glass, lava volume and metal base visually meet. */
  deckY: -0.62,
  /** Metal chassis: outer radius where it turns up towards the glass. */
  baseTopY: -0.645,
  /** Metal chassis closes on the axis as a shallow CONE (never a flat disc). */
  baseInnerY: -0.70,
  /** Glass bottom seat ring — sits above the metal cone with a real gap. */
  glassBottomY: -0.640,
  /** Lathe segment counts: identical lattices wherever surfaces may end up parallel. */
  glassSegments: 52,
  baseSegments: 52,
  lavaSegments: 52,
  /** Vertical gap between the lava volume bottom and the glass seat ring. */
  lavaGap: 0.040,
  /** Inner lip of the glass seat ring — the lava bottom is nested inside it. */
  seatInnerRadius: 0.375,
};

function hexToRgbArray(THREE, hex) {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
}

function disposeHierarchy(root) {
  root.traverse((obj) => {
    if (obj.geometry) obj.geometry.dispose();
    if (obj.material) {
      if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
      else obj.material.dispose();
    }
  });
}

/* ============================================================================
 * 1. RETRO LAVA LAMP — True 3D raymarched smooth-union metaballs inside glass
 * ========================================================================== */
export function createLavaLampWidget(ctx, initialCfg) {
  const { THREE, materials, particles, physics, studio, camera } = ctx;
  let cfg = initialCfg;

  const root = new THREE.Group();
  const pivot = new THREE.Group();
  root.add(pivot);

  const metalMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.22,
    metalness: 0.88,
  });
  const accentRingMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(cfg.palette.accent),
    emissive: new THREE.Color(cfg.palette.accent),
    emissiveIntensity: 0.55,
    roughness: 0.24,
    metalness: 0.78,
  });

  // ---------------------------------------------------------------------------
  // Classic hourglass-tapered brushed metal retro base.
  //
  // Z-FIGHTING FIX (the shimmering "petals" on the lamp floor):
  // previously the base top plate, the lava volume bottom and the glass bottom rim
  // all sat on EXACTLY y = -0.62 while using 48 / 44 / 52 lathe segments. Three
  // different n-gons on one plane → the depth test flips per pixel along the
  // chords and the band crawls every frame.
  //
  // Now the same joint is built like a real lamp:
  //   • the metal top plateau is a solid disc at y = -0.655 (below the deck),
  //   • it rises into a short lip at the seat radius 0.50 (inside the glass wall),
  //   • the glass tube and the lava volume start at y = -0.617, 3.8 cm above the
  //     plateau, so they never share a parallel plane with the metal at all.
  // All three lathes share the same segment count, so coincident vertices also
  // produce identical normals instead of per-triangle flip-flopping.
  // ---------------------------------------------------------------------------
  const basePts = [
    new THREE.Vector2(0.0, -1.30),
    new THREE.Vector2(0.56, -1.30),
    new THREE.Vector2(0.58, -1.22),
    new THREE.Vector2(0.42, -0.95),
    new THREE.Vector2(0.54, LAMP.baseTopY),
    // Shallow cone up to the axis: a slanted chassis can never be coplanar with the
    // horizontal glass seat ring or the lava floor, so this joint is Z-fight-proof
    // by construction (a flat plateau here was the original petal-moiré source).
    new THREE.Vector2(0.0, LAMP.baseInnerY),
  ];
  pivot.add(new THREE.Mesh(new THREE.LatheGeometry(basePts, LAMP.baseSegments), metalMat));

  // Conical top cap (y: +0.94 .. +1.30)
  const capPts = [
    new THREE.Vector2(0.0, 0.94),
    new THREE.Vector2(0.28, 0.94),
    new THREE.Vector2(0.22, 1.24),
    new THREE.Vector2(0.18, 1.30),
    new THREE.Vector2(0.0, 1.30),
  ];
  pivot.add(new THREE.Mesh(new THREE.LatheGeometry(capPts, 40), metalMat));

  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.54, 0.022, 12, 48), accentRingMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.y = -0.62;
  pivot.add(collar);

  // Inner lava volume hull (tapered retro silhouette, y: -0.62 .. +0.95)
  // Rendered OPAQUE (transparent: false) on BackSide so the raymarched metaballs
  // refract crisply inside Three.js's optical glass transmission pass!
  const deckY = LAMP.deckY;
  const glassBottomY = LAMP.glassBottomY;
  // Opening radius of the glass tube right where the profile starts (u = 0 → r = 0.51).
  const glassBottomRadius = radiusAtHeight(
    [
      [0.51, deckY],
      [0.51 + 0.12, deckY + 0.22 * 1.57],
    ],
    deckY
  );

  const innerPts = [];
  const outerPts = [];
  for (let i = 0; i <= 32; i++) {
    const u = i / 32;
    const y = deckY + u * 1.57;
    // Iconic lava lamp curve: swells slightly above base then tapers smoothly to top cap
    const r =
      u < 0.22
        ? 0.51 + Math.sin((u / 0.22) * Math.PI * 0.5) * 0.12
        : 0.63 * Math.pow(1 - (u - 0.22) / 0.78, 0.62) * 0.57 + 0.27;
    innerPts.push(new THREE.Vector2(Math.max(0.01, r - 0.035), y));
    outerPts.push(new THREE.Vector2(r, y));
  }

  // Bottom of the glass: a small fillet that rolls from the tube wall into a flat
  // seat ring, keeping the wall away from the lava volume bottom (lavaGap).
  // The flat ring is intentionally at a DIFFERENT height than the metal plateau,
  // and it is narrower than the seat lip, so no two parallel surfaces meet.
  // The seat ring is a narrow annulus (not a full disc): its inner lip is raised so
  // the lava volume bottom is nested inside it with a real gap in both directions.
  const seatOuterR = Math.max(0.12, glassBottomRadius - 0.004);
  const seatInnerR = Math.min(LAMP.seatInnerRadius, seatOuterR - 0.04);
  outerPts.unshift(new THREE.Vector2(seatInnerR, glassBottomY + 0.012));
  outerPts.unshift(new THREE.Vector2(seatOuterR, glassBottomY));

  // Lava volume bottom sits above the deck plane and inside the seat ring: it never
  // shares a plane with the metal plateau nor with the glass ring.
  const lavaBottomY = glassBottomY + LAMP.lavaGap;
  innerPts.unshift(new THREE.Vector2(0.0, lavaBottomY));

  const lavaMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    transparent: false,
    uniforms: {
      uTime: { value: 0 },
      uHeat: { value: 0.65 },
      uFill: { value: 0.65 },
      uFlash: { value: 0 },
      uGlow: { value: 1.0 },
      uLocalCam: { value: new THREE.Vector3(0, 0, 5) },
      uColorWax: { value: new THREE.Color(cfg.palette.liquid) },
      uColorGlow: { value: new THREE.Color(cfg.palette.glow) },
      uColorAccent: { value: new THREE.Color(cfg.palette.accent) },
      uColorGlass: { value: new THREE.Color(cfg.palette.glass) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vLocalPos;
      void main() {
        vLocalPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uHeat;
      uniform float uFill;
      uniform float uFlash;
      uniform float uGlow;
      uniform vec3 uLocalCam;
      uniform vec3 uColorWax;
      uniform vec3 uColorGlow;
      uniform vec3 uColorAccent;
      uniform vec3 uColorGlass;
      varying vec3 vLocalPos;

      float smin(float a, float b, float k) {
        float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
        return mix(b, a, h) - k * h * (1.0 - h);
      }

      float blobRadius(float y) {
        float u = clamp((y + 0.62) / 1.57, 0.0, 1.0);
        return u < 0.22
          ? 0.47 + sin((u / 0.22) * 1.5708) * 0.11
          : 0.59 * pow(max(1.0 - (u - 0.22) / 0.78, 0.0001), 0.62) * 0.57 + 0.23;
      }

      float mapWax(vec3 p) {
        float t = uTime * (0.45 + uHeat * 0.75 + uFlash * 0.55);
        float sizeMul = 0.72 + uFill * 0.46;

        // Warm pool resting on bottom heating coil
        float d = length(vec3(p.x * 0.72, (p.y + 0.56) * 1.65, p.z * 0.72)) - 0.34 * sizeMul;

        // 7 rising, merging & stretching wax metaballs
        vec3 b1 = vec3(sin(t * 0.7 + 0.2) * 0.15, -0.30 + sin(t * 0.58) * 0.52, cos(t * 0.62) * 0.14);
        d = smin(d, length((p - b1) * vec3(1.05, 0.84, 1.05)) - 0.195 * sizeMul, 0.20);

        vec3 b2 = vec3(cos(t * 0.65 + 1.9) * 0.16, 0.18 + sin(t * 0.49 + 2.1) * 0.54, sin(t * 0.71 + 1.1) * 0.15);
        d = smin(d, length((p - b2) * vec3(1.02, 0.88, 1.02)) - 0.185 * sizeMul, 0.20);

        vec3 b3 = vec3(sin(t * 0.83 + 3.7) * 0.14, 0.04 + cos(t * 0.66 + 0.8) * 0.58, cos(t * 0.53 + 2.4) * 0.13);
        d = smin(d, length((p - b3) * vec3(1.08, 0.82, 1.08)) - 0.155 * sizeMul, 0.18);

        vec3 b4 = vec3(cos(t * 0.52 + 4.8) * 0.13, -0.05 + sin(t * 0.74 + 4.1) * 0.62, sin(t * 0.61 + 3.2) * 0.14);
        d = smin(d, length((p - b4) * vec3(1.0, 0.9, 1.0)) - 0.145 * sizeMul, 0.18);

        vec3 b5 = vec3(sin(t * 0.95 + 1.1) * 0.11, 0.44 + sin(t * 0.62 + 5.2) * 0.34, cos(t * 0.88 + 0.4) * 0.11);
        d = smin(d, length(p - b5) - 0.13 * sizeMul, 0.17);

        vec3 b6 = vec3(cos(t * 0.77 + 2.7) * 0.17, -0.22 + cos(t * 0.81 + 1.6) * 0.36, sin(t * 0.72 + 4.4) * 0.15);
        d = smin(d, length(p - b6) - 0.135 * sizeMul, 0.17);

        vec3 b7 = vec3(sin(t * 0.6 + 5.5) * 0.08, 0.74 + sin(t * 0.42) * 0.12, cos(t * 0.55) * 0.08);
        d = smin(d, length((p - b7) * vec3(1.0, 1.35, 1.0)) - 0.13 * sizeMul, 0.16);

        return d;
      }

      vec3 calcNormal(vec3 p) {
        vec2 e = vec2(0.012, 0.0);
        return normalize(vec3(
          mapWax(p + e.xyy) - mapWax(p - e.xyy),
          mapWax(p + e.yxy) - mapWax(p - e.yxy),
          mapWax(p + e.yyx) - mapWax(p - e.yyx)
        ));
      }

      void main() {
        vec3 ro = uLocalCam;
        vec3 rd = normalize(vLocalPos - uLocalCam);
        float tMax = length(vLocalPos - uLocalCam);

        // Intersect outer bounding cylinder around the lamp to find clean ray start
        float b = dot(ro.xz, rd.xz);
        float a = max(dot(rd.xz, rd.xz), 0.0001);
        float c = dot(ro.xz, ro.xz) - 0.42;
        float disc = b * b - a * c;
        float tStart = 0.0;
        if (disc > 0.0) {
          tStart = max(0.0, (-b - sqrt(disc)) / a);
        }

        // Rich tinted suspension fluid gradient inside the glass bottle
        float heightU = clamp((vLocalPos.y + 0.62) / 1.57, 0.0, 1.0);
        vec3 fluidBg = mix(uColorWax * 0.32 + uColorGlow * 0.24, uColorWax * 0.14 + uColorGlass * 0.08, heightU);
        fluidBg += uColorGlow * pow(max(1.0 - heightU, 0.0001), 2.5) * (0.45 + uFlash * 0.45) * uGlow;

        float t = tStart;
        bool hit = false;
        vec3 pHit = vLocalPos;
        for (int i = 0; i < 34; i++) {
          if (t > tMax) break;
          vec3 p = ro + rd * t;
          if (p.y >= -0.64 && p.y <= 0.96) {
            float d = mapWax(p);
            if (d < 0.012) {
              hit = true;
              pHit = p;
              break;
            }
            t += max(d * 0.72, 0.025);
          } else {
            t += 0.06;
          }
        }

        if (!hit) {
          gl_FragColor = vec4(fluidBg, 1.0);
          return;
        }

        vec3 N = calcNormal(pHit);
        vec3 V = -rd;
        float ndv = clamp(dot(N, V), 0.0, 1.0);
        float fres = pow(max(1.0 - ndv, 0.0001), 2.4);

        // Warm upward light from the incandescent bulb at base (y = -0.68)
        vec3 Lbulb = normalize(vec3(0.0, -0.78, 0.0) - pHit);
        float bulbDiff = clamp(dot(N, Lbulb) * 0.6 + 0.4, 0.0, 1.0);
        float bottomHeat = pow(max(1.0 - clamp((pHit.y + 0.62) / 1.57, 0.0, 1.0), 0.0001), 1.6);

        vec3 Lkey = normalize(vec3(0.55, 0.75, 0.65));
        float keyDiff = clamp(dot(N, Lkey) * 0.5 + 0.5, 0.0, 1.0);
        float spec = pow(max(dot(reflect(-Lkey, N), V), 0.0001), 24.0);

        vec3 waxCol = mix(uColorWax * 0.72, uColorWax * 1.25, keyDiff);
        waxCol += mix(uColorGlow, uColorAccent, 0.35) * (bottomHeat * 0.95 + bulbDiff * 0.45 + fres * 0.85) * (0.85 + uGlow * 0.55 + uFlash * 0.75);
        waxCol += vec3(1.0, 0.96, 0.92) * spec * 0.42;

        // Soft depth blend with glowing suspension fluid near edges
        vec3 finalCol = mix(waxCol, fluidBg + uColorGlow * 0.3, fres * 0.22);
        gl_FragColor = vec4(finalCol, 1.0);
      }
    `,
  });
  const lavaVolume = new THREE.Mesh(new THREE.LatheGeometry(innerPts, LAMP.lavaSegments), lavaMat);
  lavaVolume.onBeforeRender = (_renderer, _scene, cam) => {
    lavaVolume.worldToLocal(lavaMat.uniforms.uLocalCam.value.copy(cam.position));
  };
  pivot.add(lavaVolume);

  // Outer optical glass bottle
  const glassMat = materials.createOpticalGlassMaterial({
    color: cfg.palette.glass,
    transmission: 0.93,
    ior: 1.5,
    thickness: 0.24,
    roughness: 0.035,
    dispersion: 0.2,
    clearcoat: 1.0,
    attenuationDistance: 4.0,
  });
  const glassBottle = new THREE.Mesh(new THREE.LatheGeometry(outerPts, LAMP.glassSegments), glassMat);
  glassBottle.renderOrder = 4;
  pivot.add(glassBottle);

  const sparks = particles.createParticleField(THREE, {
    maxCount: 70,
    texture: materials.getBokehTexture(),
    baseSize: 16,
    additive: true,
    renderOrder: 8,
  });
  pivot.add(sparks.points);

  const fillSpring = new physics.Spring1D(cfg.params.blobs ?? 0.65, { stiffness: 28, damping: 6.0, min: 0.15, max: 1.0 });
  let flashEnergy = 0;
  let goalLevel = null;

  function applyConfig(nextCfg) {
    cfg = nextCfg;
    glassMat.color.set(cfg.palette.glass);
    glassMat.attenuationColor.set(cfg.palette.glass);
    accentRingMat.color.set(cfg.palette.accent);
    accentRingMat.emissive.set(cfg.palette.accent);
    lavaMat.uniforms.uColorWax.value.set(cfg.palette.liquid);
    lavaMat.uniforms.uColorGlow.value.set(cfg.palette.glow);
    lavaMat.uniforms.uColorAccent.value.set(cfg.palette.accent);
    lavaMat.uniforms.uColorGlass.value.set(cfg.palette.glass);
    if (goalLevel === null) {
      fillSpring.setTarget(cfg.params.blobs ?? 0.65);
    }
  }
  applyConfig(cfg);

  function setLevel(v) {
    goalLevel = clamp(v, 0.15, 1.0);
    fillSpring.setTarget(goalLevel);
  }

  function donate(_evt, power = 1.0) {
    flashEnergy = clamp(flashEnergy + 0.95 + power * 0.65, 0, 2.0);
    const glowRgb = hexToRgbArray(THREE, cfg.palette.glow);
    const accRgb = hexToRgbArray(THREE, cfg.palette.accent);
    for (let i = 0; i < Math.round(18 + power * 20); i++) {
      const a = Math.random() * Math.PI * 2;
      sparks.spawn({
        x: Math.cos(a) * 0.58,
        y: -0.5 + Math.random() * 1.2,
        z: Math.sin(a) * 0.58,
        vx: Math.cos(a) * (0.35 + Math.random() * 0.65),
        vy: 0.45 + Math.random() * 0.9,
        vz: Math.sin(a) * (0.35 + Math.random() * 0.65),
        size: 0.6 + Math.random() * 0.95,
        ttl: 0.9 + Math.random() * 0.9,
        color: Math.random() > 0.45 ? glowRgb : accRgb,
        alpha: 0.95,
      });
    }
  }

  function update(dt, t) {
    const idle = cfg.behavior.idle !== false;
    flashEnergy *= Math.exp(-dt * 1.65);
    const fill = fillSpring.step(dt);

    lavaMat.uniforms.uTime.value = idle ? t : t * 0.1;
    lavaMat.uniforms.uHeat.value = cfg.params.heat ?? 0.65;
    lavaMat.uniforms.uFill.value = fill;
    lavaMat.uniforms.uFlash.value = flashEnergy;
    lavaMat.uniforms.uGlow.value = cfg.params.glow ?? 0.9;

    pivot.rotation.y = idle ? Math.sin(t * 0.55) * 0.15 : 0;
    pivot.position.y = idle ? Math.sin(t * 1.25) * 0.035 : 0;
    if (camera) {
      pivot.updateMatrixWorld(true);
      lavaVolume.worldToLocal(lavaMat.uniforms.uLocalCam.value.copy(camera.position));
    }
    studio.setCoreLight(cfg.palette.glow, 2.0 + (cfg.params.glow ?? 0.9) * 1.1 + flashEnergy * 2.5);

    sparks.step(dt, (i, i3, h, age01, pos, vel, sizes, alphas) => {
      pos[i3] += vel[i3] * h;
      pos[i3 + 1] += vel[i3 + 1] * h;
      pos[i3 + 2] += vel[i3 + 2] * h;
      alphas[i] = Math.sin(age01 * Math.PI);
    });
  }

  function dispose() {
    sparks.dispose();
    disposeHierarchy(root);
  }

  return { object3d: root, applyConfig, setLevel, donate, update, dispose };
}

/* ============================================================================
 * 2. HOT COCOA MUG — Ceramic mug, sloshing cocoa, bouncy marshmallows & steam
 * ========================================================================== */
export function createCocoaWidget(ctx, initialCfg) {
  const { THREE, materials, particles, physics, studio } = ctx;
  let cfg = initialCfg;

  const root = new THREE.Group();
  root.position.y = -0.14;
  const pivot = new THREE.Group();
  root.add(pivot);

  // Warm glazed ceramic material for mug & saucer
  const ceramicMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(cfg.palette.glass),
    roughness: 0.16,
    metalness: 0.04,
    clearcoat: 0.9,
    clearcoatRoughness: 0.1,
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(cfg.palette.accent),
    roughness: 0.28,
    metalness: 0.55,
  });

  // Porcelain saucer underneath.
  // Z-FIGHTING FIX: the saucer's foot and the mug's underside used to share the
  // exact plane y = -0.84 within the same radius range (both lathes, 52 segments),
  // so the mug's dark underside crawled over the white cup. The saucer now has a
  // wide ledge and a dished centre far below the mug foot, so no two discs ever
  // share a plane or a radius.
  //
  // TRANSPARENT-SAUCER FIX: the old profile stopped at r = 0.86 instead of coming
  // back to the axis. A LatheGeometry point list is a 2D cross-section that must
  // close on itself: the last open segment bound an *open* sheet whose surviving
  // normals all pointed DOWN (outward = away from the body), so with the default
  // FrontSide every upward-facing surface of the dish was back-facing and culled.
  // From the camera above, the whole "plate" under the mug was therefore literally
  // not drawn and the checkerboard background showed through it. The profile now
  // walks the bottom in, climbs the rim, and returns along the dished TOP surface
  // to the axis, so the saucer is a closed solid: the top is front-facing from
  // above, the bottom from below, and no transparency is involved anywhere
  // (ceramicMat stays opaque, FrontSide, opacity 1).
  const saucerPts = [
    // underside, from the axis outwards (normals face DOWN)
    new THREE.Vector2(0.0, -0.97),
    new THREE.Vector2(0.30, -0.97),
    new THREE.Vector2(0.74, -0.91),
    new THREE.Vector2(0.80, -0.87),
    new THREE.Vector2(1.02, -0.845),
    // rounded outer rim, bottom -> widest -> top
    new THREE.Vector2(1.08, -0.825),
    new THREE.Vector2(1.00, -0.795),
    // dished top surface, rim inwards (normals face UP). Heights are tuned to the
    // mug's real underside: the flat foot disc reaches r = 0.62 at y = -0.87 and then
    // flares up and out to r = 0.78 at y = -0.62, so the saucer top has to stay BELOW
    // -0.87 until r = 0.62 and only then rise, otherwise the mug wall pokes through it.
    new THREE.Vector2(0.90, -0.800),
    new THREE.Vector2(0.74, -0.845),
    new THREE.Vector2(0.64, -0.878),
    new THREE.Vector2(0.50, -0.890),
    new THREE.Vector2(0.32, -0.898),
    // centre well, kept 0.026 below the mug foot plane (-0.87) so the two never
    // share a plane even though they overlap in radius
    new THREE.Vector2(0.0, -0.896),
  ];
  pivot.add(new THREE.Mesh(new THREE.LatheGeometry(saucerPts, 56), ceramicMat));

  // Cozy rounded mug wall (outer + thick lip + inner cavity so you see inside!)
  // Foot sits at -0.87, i.e. 0.03 above the saucer recess floor (-0.88...-0.86).
  const mugPts = [
    new THREE.Vector2(0.0, -0.87),
    new THREE.Vector2(0.62, -0.87),
    new THREE.Vector2(0.78, -0.62),
    new THREE.Vector2(0.84, -0.12),
    new THREE.Vector2(0.82, 0.44),
    new THREE.Vector2(0.80, 0.50),
    new THREE.Vector2(0.73, 0.50),
    new THREE.Vector2(0.71, 0.44),
    new THREE.Vector2(0.72, -0.12),
    new THREE.Vector2(0.66, -0.60),
    new THREE.Vector2(0.55, -0.74),
    new THREE.Vector2(0.0, -0.74),
  ];
  pivot.add(new THREE.Mesh(new THREE.LatheGeometry(mugPts, 52), ceramicMat));

  // Gold decorative accent rim around top lip
  const rimRing = new THREE.Mesh(new THREE.TorusGeometry(0.77, 0.024, 12, 52), rimMat);
  rimRing.rotation.x = Math.PI / 2;
  rimRing.position.y = 0.49;
  pivot.add(rimRing);

  // Curved C-shaped 3D handle
  const handleCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.78, 0.28, 0),
    new THREE.Vector3(1.16, 0.22, 0),
    new THREE.Vector3(1.22, -0.12, 0),
    new THREE.Vector3(1.10, -0.44, 0),
    new THREE.Vector3(0.74, -0.50, 0),
  ]);
  const handleMesh = new THREE.Mesh(new THREE.TubeGeometry(handleCurve, 28, 0.088, 16, false), ceramicMat);
  pivot.add(handleMesh);

  // Rich sloshing hot cocoa surface with animated cream swirl shader
  const cocoaMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uFlash: { value: 0 },
      uColorCocoa: { value: new THREE.Color(cfg.palette.liquid) },
      uColorFoam: { value: new THREE.Color(cfg.palette.glow) },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vLocalXZ;
      void main() {
        vec3 p = position;
        // The surface is a CircleGeometry rotated flat: its plane is local XY, and
        // local +Z is the up direction, so displace along Z and sample the XY disc.
        vLocalXZ = p.xy;
        float wave = sin(p.x * 5.0 + uTime * 3.0) * cos(p.y * 5.0 - uTime * 2.4) * 0.015;
        p.z += wave;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uFlash;
      uniform vec3 uColorCocoa;
      uniform vec3 uColorFoam;
      varying vec2 vLocalXZ;
      void main() {
        float r = length(vLocalXZ) / 0.70;
        float a = atan(vLocalXZ.y, vLocalXZ.x);
        float swirl = sin(a * 2.0 + r * 7.5 - uTime * 0.75) * 0.5 + 0.5;
        float foam = smoothstep(0.55, 0.96, swirl * (1.0 - r * 0.35)) * 0.52 + smoothstep(0.76, 0.98, r) * 0.45;
        vec3 col = mix(uColorCocoa, uColorFoam, clamp(foam, 0.0, 0.85));
        col += uColorFoam * uFlash * 0.25;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  // Z-FIGHTING FIX: the cocoa surface used to be a 44-segment cylinder whose flat top
  // sat at the same height as the marshmallows' resting plane, leaving the marshmallow
  // bottoms and the cream surface on one plane (visible flicker under every marshmallow).
  // Now only the TOP cap is used, and the marshmallows float 0.05 above the liquid.
  const cocoaDisk = new THREE.Mesh(new THREE.CircleGeometry(0.70, 52), cocoaMat);
  cocoaDisk.rotation.x = -Math.PI / 2;
  cocoaDisk.position.y = 0.28;
  pivot.add(cocoaDisk);

  // 10 cute bouncy 3D marshmallows floating on the hot cocoa
  const MARSH_COUNT = 10;
  const marshGeo = new THREE.CylinderGeometry(0.115, 0.115, 0.15, 18);
  const marshMat = new THREE.MeshStandardMaterial({
    color: 0xfff8f0,
    emissive: new THREE.Color(cfg.palette.glow),
    emissiveIntensity: 0.12,
    roughness: 0.72,
    metalness: 0.0,
  });
  const marshmallows = [];
  // Z-FIGHTING FIX (second source): the old golden-angle spiral placed two radius-0.115
  // marshmallows as close as 0.025 apart (86% interpenetration) — their caps flickered
  // against each other and the pile read as one blob.
  //
  // The cocoa disc has radius 0.70 and a marshmallow needs 0.23 of clearance, so at most
  // 12 can float on the surface without touching. They are laid out deterministically:
  // 1 centre + a ring of 5 + an outer ring of 6 (or a denser ring when fewer are shown),
  // and every pair is verified against MARSH_MIN_DIST before being used.
  const MARSH_RADIUS = 0.115;
  const MARSH_MIN_DIST = MARSH_RADIUS * 2 + 0.02;
  function buildMarshLayout(count) {
    const slots = [{ x: 0, z: 0 }];
    if (count <= 1) return slots;
    // Ring indices chosen so all pairs clear the 0.25 rule (1 + 5 + 6 = 12 max).
    const plans = [
      { r: 0.30, n: 5, phase: 0 },
      { r: 0.56, n: 6, phase: Math.PI / 6 },
    ];
    for (const plan of plans) {
      if (slots.length >= count) break;
      const fit = Math.min(plan.n, count - slots.length);
      for (let i = 0; i < fit; i++) {
        const a = plan.phase + (i / plan.n) * Math.PI * 2;
        const cand = { x: Math.cos(a) * plan.r, z: Math.sin(a) * plan.r };
        // Safety net: never place a marshmallow that would overlap an existing one.
        if (slots.every((o) => Math.hypot(o.x - cand.x, o.z - cand.z) >= MARSH_MIN_DIST)) {
          slots.push(cand);
        }
      }
    }
    return slots;
  }
  const marshLayout = buildMarshLayout(MARSH_COUNT);
  for (let i = 0; i < MARSH_COUNT; i++) {
    const m = new THREE.Mesh(marshGeo, marshMat);
    const slot = marshLayout[i % marshLayout.length];
    const bx = slot.x;
    const bz = slot.z;
    m.position.set(bx, 0.335, bz); // resting height; replaced every frame in update()
    m.rotation.set((Math.random() - 0.5) * 0.55, Math.random() * 6.28, (Math.random() - 0.5) * 0.55);
    pivot.add(m);
    marshmallows.push({
      mesh: m,
      bx,
      bz,
      vy: 0,
      jumpY: 0,
      phase: Math.random() * 6.28,
      baseRotX: m.rotation.x,
      baseRotZ: m.rotation.z,
    });
  }

  // Rising animated cozy steam wisps
  const steamParticles = particles.createParticleField(THREE, {
    maxCount: 70,
    texture: materials.getBokehTexture(),
    baseSize: 64,
    additive: false,
    renderOrder: 6,
  });
  pivot.add(steamParticles.points);

  // Sweet golden celebration sparks on donation
  const sparks = particles.createParticleField(THREE, {
    maxCount: 65,
    texture: materials.getStarTexture(),
    baseSize: 16,
    additive: true,
    renderOrder: 8,
  });
  pivot.add(sparks.points);

  const fillSpring = new physics.Spring1D(cfg.params.fill ?? 0.78, { stiffness: 32, damping: 6.5, min: 0.18, max: 0.96 });
  const slosh = new physics.SloshPendulum2D();
  let flashEnergy = 0;
  let goalLevel = null;
  let steamAccum = 0;

  function applyConfig(nextCfg) {
    cfg = nextCfg;
    ceramicMat.color.set(cfg.palette.glass);
    rimMat.color.set(cfg.palette.accent);
    cocoaMat.uniforms.uColorCocoa.value.set(cfg.palette.liquid);
    cocoaMat.uniforms.uColorFoam.value.set(cfg.palette.glow);
    marshMat.emissive.set(cfg.palette.glow);
    if (goalLevel === null) {
      fillSpring.setTarget(cfg.params.fill ?? 0.78);
    }
  }
  applyConfig(cfg);

  function setLevel(v) {
    goalLevel = clamp(v, 0.18, 0.96);
    fillSpring.setTarget(goalLevel);
  }

  function donate(_evt, power = 1.0) {
    flashEnergy = clamp(flashEnergy + 0.85 + power * 0.55, 0, 1.8);
    slosh.impulse(0.65 + power * 0.55, (Math.random() - 0.5) * 0.5);
    for (const m of marshmallows) {
      m.vy = 1.45 + Math.random() * 1.45 * (0.7 + power * 0.55);
    }
    const glowRgb = hexToRgbArray(THREE, cfg.palette.glow);
    const accRgb = hexToRgbArray(THREE, cfg.palette.accent);
    for (let i = 0; i < Math.round(18 + power * 22); i++) {
      const a = Math.random() * Math.PI * 2;
      sparks.spawn({
        x: Math.cos(a) * (0.2 + Math.random() * 0.45),
        y: cocoaDisk.position.y + 0.1,
        z: Math.sin(a) * (0.2 + Math.random() * 0.45),
        vx: Math.cos(a) * (0.35 + Math.random() * 0.65),
        vy: 0.9 + Math.random() * 1.3,
        vz: Math.sin(a) * (0.35 + Math.random() * 0.65),
        size: 0.5 + Math.random() * 0.9,
        ttl: 0.85 + Math.random() * 0.75,
        color: Math.random() > 0.45 ? accRgb : glowRgb,
        alpha: 1.0,
      });
    }
  }

  function update(dt, t) {
    const idle = cfg.behavior.idle !== false;
    const steamAmt = cfg.params.steam ?? 0.78;
    const marshParam = cfg.params.marshmallows ?? 0.8;
    const visibleMarsh = Math.round(marshParam * MARSH_COUNT);

    flashEnergy *= Math.exp(-dt * 1.8);
    const fill = fillSpring.step(dt);
    slosh.step(dt, idle, t);

    const surfaceY = -0.35 + fill * 0.75;
    cocoaDisk.position.y = surfaceY;
    // rotation.x alone keeps the -90° base tilt; combine both axes in the quaternion
    // order so the disc can never be reconstructed as a plain horizontal plane.
    cocoaDisk.rotation.set(-Math.PI / 2 + slosh.z * 0.28, 0, -slosh.x * 0.28, 'XZY');
    cocoaMat.uniforms.uTime.value = idle ? t : 0;
    cocoaMat.uniforms.uFlash.value = flashEnergy;

    for (let i = 0; i < MARSH_COUNT; i++) {
      const m = marshmallows[i];
      m.mesh.visible = i < visibleMarsh;
      if (!m.mesh.visible) continue;
      if (m.jumpY > 0 || m.vy > 0) {
        m.vy -= 6.8 * dt;
        m.jumpY += m.vy * dt;
        if (m.jumpY < 0) {
          m.jumpY = 0;
          m.vy = Math.abs(m.vy) > 0.6 ? Math.abs(m.vy) * 0.3 : 0;
        }
      }
      const bob = idle ? Math.sin(t * 2.4 + m.phase) * 0.022 : 0;
      const tiltOff = m.bx * (-slosh.x * 0.22) + m.bz * (slosh.z * 0.22);
      // Float clear of the (tilted) cocoa surface so the disc and the marshmallow's
      // bottom cap never share a plane — that was a second flicker source.
      m.mesh.position.set(
        m.bx + (idle ? Math.cos(t * 0.9 + m.phase) * 0.02 : 0),
        surfaceY + 0.135 + 0.05 + bob + tiltOff + m.jumpY,
        m.bz + (idle ? Math.sin(t * 0.85 + m.phase) * 0.02 : 0)
      );
      m.mesh.rotation.x = m.baseRotX + Math.sin(t * 1.8 + m.phase) * 0.1 + m.jumpY * 2.2;
      m.mesh.rotation.z = m.baseRotZ + Math.cos(t * 1.6 + m.phase) * 0.1;
    }

    // Gentle cozy rising steam wisps
    if (steamAmt > 0.04) {
      steamAccum += dt * (4.5 + steamAmt * 11.0 + flashEnergy * 10.0);
      while (steamAccum >= 1) {
        steamAccum -= 1;
        const a = Math.random() * Math.PI * 2;
        const r = Math.random() * 0.36;
        steamParticles.spawn({
          x: Math.cos(a) * r,
          y: surfaceY + 0.14,
          z: Math.sin(a) * r,
          vx: (Math.random() - 0.5) * 0.14,
          vy: 0.42 + Math.random() * 0.35,
          vz: (Math.random() - 0.5) * 0.14,
          size: 0.65 + Math.random() * 0.65,
          ttl: 1.6 + Math.random() * 0.9,
          color: [0.98, 0.95, 0.92],
          alpha: 0.28 * steamAmt,
        });
      }
    }

    steamParticles.step(dt, (i, i3, h, age01, pos, vel, sizes, alphas) => {
      pos[i3] += (vel[i3] + Math.sin(t * 2.1 + i) * 0.09) * h;
      pos[i3 + 1] += vel[i3 + 1] * h;
      pos[i3 + 2] += (vel[i3 + 2] + Math.cos(t * 1.9 + i) * 0.09) * h;
      sizes[i] += h * 0.45;
      alphas[i] = Math.sin(age01 * Math.PI) * 0.26 * steamAmt;
    });

    sparks.step(dt, (i, i3, h, age01, pos, vel, sizes, alphas) => {
      vel[i3 + 1] -= 0.7 * h;
      pos[i3] += vel[i3] * h;
      pos[i3 + 1] += vel[i3 + 1] * h;
      pos[i3 + 2] += vel[i3 + 2] * h;
      alphas[i] = Math.sin(age01 * Math.PI);
    });

    pivot.rotation.y = -0.35 + (idle ? Math.sin(t * 0.5) * 0.12 : 0);
    pivot.rotation.x = 0.22; // Slight cozy tilt so viewers clearly see the cocoa & marshmallows!
    studio.setCoreLight(cfg.palette.glow, 1.7 + flashEnergy * 2.0);
  }

  function dispose() {
    steamParticles.dispose();
    sparks.dispose();
    disposeHierarchy(root);
  }

  return { object3d: root, applyConfig, setLevel, donate, update, dispose };
}

/* ============================================================================
 * 3. SAKURA UNDER GLASS — Bonsai cherry tree & 220 opaque 3D petals in dome
 * ========================================================================== */
export function createSakuraWidget(ctx, initialCfg) {
  const { THREE, materials, physics, studio } = ctx;
  let cfg = initialCfg;

  const root = new THREE.Group();
  const pivot = new THREE.Group();
  root.add(pivot);

  // Dark lacquer pedestal with golden trim
  const basePts = [
    new THREE.Vector2(0.0, -1.16),
    new THREE.Vector2(0.92, -1.16),
    new THREE.Vector2(0.95, -1.04),
    new THREE.Vector2(0.84, -0.78),
    new THREE.Vector2(0.88, -0.60),
    new THREE.Vector2(0.84, -0.56),
    new THREE.Vector2(0.0, -0.56),
  ];
  const baseMat = new THREE.MeshStandardMaterial({
    color: 0x20151b,
    roughness: 0.32,
    metalness: 0.35,
  });
  pivot.add(new THREE.Mesh(new THREE.LatheGeometry(basePts, 52), baseMat));

  const goldMat = materials.createBrassMaterial(cfg.palette.accent, 0.22);
  const rimTop = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.024, 12, 52), goldMat);
  rimTop.rotation.x = Math.PI / 2;
  rimTop.position.y = -0.58;
  pivot.add(rimTop);

  // Soft grassy hill inside the bell jar
  const hillMat = new THREE.MeshStandardMaterial({
    color: 0x3b6e52,
    roughness: 0.85,
    metalness: 0.0,
    transparent: false,
  });
  const hill = new THREE.Mesh(new THREE.SphereGeometry(0.80, 32, 18, 0, Math.PI * 2, 0, Math.PI * 0.48), hillMat);
  hill.scale.set(1, 0.32, 1);
  hill.position.y = -0.57;
  pivot.add(hill);

  // Sculpted curving bonsai sakura trunk & branches (all transparent: false for glass transmission!)
  const barkMat = new THREE.MeshStandardMaterial({
    color: 0x4b2e26,
    roughness: 0.88,
    metalness: 0.05,
    transparent: false,
  });
  const trunkCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.08, -0.50, 0.02),
    new THREE.Vector3(-0.14, -0.18, 0.05),
    new THREE.Vector3(0.05, 0.14, -0.02),
    new THREE.Vector3(-0.02, 0.42, 0.02),
  ]);
  pivot.add(new THREE.Mesh(new THREE.TubeGeometry(trunkCurve, 20, 0.068, 10, false), barkMat));

  const branchSpecs = [
    [[0.02, 0.06, 0.0], [0.28, 0.24, 0.12], [0.46, 0.34, 0.14]],
    [[-0.04, 0.14, 0.0], [-0.30, 0.30, -0.10], [-0.46, 0.42, -0.08]],
    [[0.0, 0.22, 0.02], [0.14, 0.44, -0.24], [0.24, 0.56, -0.32]],
    [[-0.02, 0.26, 0.02], [-0.14, 0.46, 0.24], [-0.22, 0.54, 0.34]],
  ];
  for (const pts of branchSpecs) {
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
    pivot.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.032, 8, false), barkMat));
  }

  // Lush layered pink sakura blossom clouds (opaque so they shine crisply inside optical glass!)
  const blossomMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(cfg.palette.liquid),
    emissive: new THREE.Color(cfg.palette.glow),
    emissiveIntensity: 0.42,
    roughness: 0.58,
    transparent: false,
  });
  const canopyGroup = new THREE.Group();
  const puffPos = [
    [0.0, 0.56, 0.0, 0.34],
    [0.40, 0.38, 0.14, 0.28],
    [-0.42, 0.44, -0.08, 0.29],
    [0.22, 0.58, -0.26, 0.26],
    [-0.20, 0.56, 0.28, 0.25],
    [0.14, 0.72, 0.08, 0.22],
    [-0.16, 0.68, -0.12, 0.23],
  ];
  for (const [x, y, z, r] of puffPos) {
    const puff = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 2), blossomMat);
    puff.position.set(x, y, z);
    puff.scale.set(1.15, 0.78, 1.12);
    canopyGroup.add(puff);
  }
  pivot.add(canopyGroup);

  // 220 opaque 3D InstancedMesh sakura petals swirling inside the glass dome
  const PETAL_COUNT = 220;
  const petalGeo = new THREE.OctahedronGeometry(0.034, 0);
  petalGeo.scale(1.25, 0.22, 0.85);
  const petalMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: new THREE.Color(cfg.palette.glow),
    emissiveIntensity: 0.95,
    roughness: 0.35,
    transparent: false,
  });
  const petalInst = new THREE.InstancedMesh(petalGeo, petalMat, PETAL_COUNT);
  petalInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  pivot.add(petalInst);

  const petals = [];
  for (let i = 0; i < PETAL_COUNT; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = Math.pow(Math.random(), 0.55) * 0.78;
    petals.push({
      x: Math.cos(a) * r,
      y: -0.42 + Math.random() * 1.42,
      z: Math.sin(a) * r,
      vx: 0,
      vy: 0,
      vz: 0,
      rx: Math.random() * 6.28,
      ry: Math.random() * 6.28,
      rz: Math.random() * 6.28,
      scale: 0.55 + Math.random() * 0.9,
      phase: Math.random() * 6.28,
    });
  }

  // Crystal bell-jar glass dome
  const domePts = [];
  for (let i = 0; i <= 36; i++) {
    const u = i / 36;
    if (u < 0.45) {
      const y = -0.58 + (u / 0.45) * 0.82;
      domePts.push(new THREE.Vector2(0.88, y));
    } else {
      const a = ((u - 0.45) / 0.55) * (Math.PI * 0.5);
      domePts.push(new THREE.Vector2(Math.max(0.001, Math.cos(a) * 0.88), 0.24 + Math.sin(a) * 0.88));
    }
  }
  const glassMat = materials.createOpticalGlassMaterial({
    color: cfg.palette.glass,
    transmission: 0.94,
    ior: 1.47,
    thickness: 0.22,
    roughness: 0.028,
    dispersion: 0.22,
    clearcoat: 1.0,
    attenuationDistance: 4.5,
  });
  const domeMesh = new THREE.Mesh(new THREE.LatheGeometry(domePts, 56), glassMat);
  domeMesh.renderOrder = 4;
  pivot.add(domeMesh);

  const shakeSpring = new physics.Spring1D(0, { stiffness: 110, damping: 6.8, min: -0.4, max: 0.4 });
  let swirlEnergy = 0.25;
  let goalLevel = null;
  const dummy = new THREE.Object3D();
  const c1 = new THREE.Color();
  const c2 = new THREE.Color();
  const cTmp = new THREE.Color();

  function recolorPetals() {
    c1.set(cfg.palette.liquid);
    c2.set(cfg.palette.glow);
    for (let i = 0; i < PETAL_COUNT; i++) {
      cTmp.copy(c1).lerp(c2, (i % 5) / 4);
      petalInst.setColorAt(i, cTmp);
    }
    if (petalInst.instanceColor) petalInst.instanceColor.needsUpdate = true;
  }

  function applyConfig(nextCfg) {
    cfg = nextCfg;
    glassMat.color.set(cfg.palette.glass);
    glassMat.attenuationColor.set(cfg.palette.glass);
    goldMat.color.set(cfg.palette.accent);
    blossomMat.color.set(cfg.palette.liquid);
    blossomMat.emissive.set(cfg.palette.glow);
    petalMat.emissive.set(cfg.palette.glow);
    recolorPetals();
  }
  applyConfig(cfg);

  function setLevel(v) {
    goalLevel = clamp(v, 0.1, 1.0);
  }

  function donate(_evt, power = 1.0) {
    swirlEnergy = clamp(swirlEnergy + 1.0 + power * 0.75, 0, 2.2);
    shakeSpring.impulse((Math.random() > 0.5 ? 1 : -1) * (3.2 + power * 2.4));
    for (const p of petals) {
      const a = Math.atan2(p.z, p.x) + Math.PI * 0.5;
      p.vx += Math.cos(a) * (0.9 + Math.random() * 1.1);
      p.vy += 0.75 + Math.random() * 1.3;
      p.vz += Math.sin(a) * (0.9 + Math.random() * 1.1);
    }
  }

  function update(dt, t) {
    const idle = cfg.behavior.idle !== false;
    const petalParam = cfg.params.petals ?? 0.8;
    const breeze = cfg.params.breeze ?? 0.65;
    const bloomGlow = cfg.params.bloom ?? 0.8;

    swirlEnergy = Math.max(0.18 + breeze * 0.28, swirlEnergy * Math.exp(-dt * 0.75));
    const tilt = shakeSpring.step(dt);
    pivot.rotation.z = tilt * 0.35;
    pivot.rotation.y = idle ? Math.sin(t * 0.42) * 0.16 : 0;

    const canopyScale = (goalLevel !== null ? 0.78 + goalLevel * 0.3 : 1.0) * (1.0 + Math.sin(t * 2.0) * 0.015 + swirlEnergy * 0.03);
    canopyGroup.scale.setScalar(canopyScale);
    blossomMat.emissiveIntensity = 0.25 + bloomGlow * 0.45 + swirlEnergy * 0.35;

    const activeCount = petalParam <= 0.01 ? 0 : Math.max(24, Math.round(petalParam * PETAL_COUNT));
    const swirlForce = (idle ? 1.0 : 0.15) * (0.7 + breeze * 1.4 + swirlEnergy * 2.2);

    for (let i = 0; i < PETAL_COUNT; i++) {
      const p = petals[i];
      if (i >= activeCount) {
        dummy.position.set(0, -0.5, 0);
        dummy.scale.setScalar(0.0001);
        dummy.updateMatrix();
        petalInst.setMatrixAt(i, dummy.matrix);
        continue;
      }

      const rXZ = Math.hypot(p.x, p.z) + 0.0001;
      const tx = -p.z / rXZ;
      const tz = p.x / rXZ;
      p.vx += (tx * swirlForce * 0.55 + Math.sin(t * 1.9 + p.phase) * 0.28) * dt;
      p.vz += (tz * swirlForce * 0.55 + Math.cos(t * 1.7 + p.phase) * 0.28) * dt;
      p.vy += (-0.32 + swirlEnergy * 0.26) * dt;

      const damp = Math.exp(-dt * 1.35);
      p.vx *= damp;
      p.vy *= damp;
      p.vz *= damp;

      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;

      if (p.y < -0.44) {
        const a = Math.random() * Math.PI * 2;
        const rr = Math.random() * 0.65;
        p.x = Math.cos(a) * rr;
        p.y = 0.45 + Math.random() * 0.55;
        p.z = Math.sin(a) * rr;
        p.vy = -0.05;
      }

      // Keep inside bell jar radius
      const maxR = p.y > 0.24 ? Math.sqrt(Math.max(0.02, 0.80 * 0.80 - (p.y - 0.24) * (p.y - 0.24))) : 0.80;
      const rr = Math.hypot(p.x, p.z);
      if (rr > maxR) {
        p.x *= maxR / rr;
        p.z *= maxR / rr;
        p.vx *= -0.4;
        p.vz *= -0.4;
      }
      if (p.y > 1.02) {
        p.y = 1.02;
        p.vy = -Math.abs(p.vy) * 0.4;
      }

      p.rx += dt * (1.5 + swirlForce * 0.6);
      p.ry += dt * (1.2 + swirlForce * 0.5);
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(p.rx, p.ry, p.rz);
      dummy.scale.setScalar(p.scale * (0.75 + petalParam * 0.4));
      dummy.updateMatrix();
      petalInst.setMatrixAt(i, dummy.matrix);
    }
    petalInst.instanceMatrix.needsUpdate = true;

    studio.setCoreLight(cfg.palette.glow, 1.8 + bloomGlow * 0.9 + swirlEnergy * 1.8);
  }

  function dispose() {
    disposeHierarchy(root);
  }

  return { object3d: root, applyConfig, setLevel, donate, update, dispose };
}

/* ============================================================================
 * 4. COIN SAVINGS JAR — Glass jar with stacked 3D coins & bouncing drop shower
 * ========================================================================== */
export function createCoinJarWidget(ctx, initialCfg) {
  const { THREE, materials, particles, physics, studio } = ctx;
  let cfg = initialCfg;

  const root = new THREE.Group();
  root.position.y = -0.05;
  const pivot = new THREE.Group();
  root.add(pivot);

  // Brass screw lid with dark coin slot on top
  const brassMat = materials.createBrassMaterial(cfg.palette.accent, 0.22);
  const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.63, 0.20, 44), brassMat);
  lid.position.y = 0.94;
  pivot.add(lid);

  const lidRidge = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.025, 12, 44), brassMat);
  lidRidge.rotation.x = Math.PI / 2;
  lidRidge.position.y = 0.85;
  pivot.add(lidRidge);

  const slotMat = new THREE.MeshStandardMaterial({ color: 0x090b10, roughness: 0.9, metalness: 0.1 });
  const coinSlot = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.03, 0.065), slotMat);
  coinSlot.position.y = 1.045;
  pivot.add(coinSlot);

  // Shared 3D coin geometry & shiny gold material (transparent: false for optical glass refraction!)
  const coinGeo = new THREE.CylinderGeometry(0.145, 0.145, 0.034, 20);
  const coinMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(cfg.palette.liquid),
    emissive: new THREE.Color(cfg.palette.glow),
    emissiveIntensity: 0.32,
    roughness: 0.2,
    metalness: 0.88,
    transparent: false,
  });

  // Stacked coins inside the jar.
  //
  // Z-FIGHTING FIX: all 190 coins used to be squeezed into 1.52 units of height (~0.008
  // pitch) while each coin is 0.034 thick — every coin was buried 23% inside its
  // neighbour, and with random tilts the overlapping faces fought constantly, which is
  // exactly the "simmering gold" flicker. Now every coin owns its own vertical slab:
  // pitch = thickness + 2.5‰, so no two coins ever share a plane or interpenetrate.
  //
  // Capacity is bounded by the jar: 1.52 units of usable height / 0.0365 per coin =
  // 42 visible coins. The pile therefore grows as a real coin column and the donation
  // shower supplies the motion that the old over-dense stack imitated.
  const COIN_THICKNESS = 0.034;
  const STACK_SPAN = 1.52; // usable fill height inside the jar
  const COIN_STEP = COIN_THICKNESS + 0.0025; // 2.5 / 1000 safety gap
  const VISIBLE_COIN_MAX = Math.floor(STACK_SPAN / COIN_STEP) + 1;
  const stackInst = new THREE.InstancedMesh(coinGeo, coinMat, VISIBLE_COIN_MAX);
  stackInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  pivot.add(stackInst);

  const stackSlots = [];
  for (let i = 0; i < VISIBLE_COIN_MAX; i++) {
    const y = -0.93 + i * COIN_STEP;
    const maxR = y < -0.78 ? 0.30 : y > 0.30 ? 0.26 : 0.40;
    // Golden-angle scatter inside the jar neck: hand-dropped look, small enough that
    // neighbours only brush rims (coin radius 0.145 vs 0.0365 vertical pitch).
    const ringR = Math.pow(((i * 0.6180339) % 1), 1.8) * maxR;
    const ang = i * 2.3999632;
    stackSlots.push({
      x: Math.cos(ang) * ringR,
      y,
      z: Math.sin(ang) * ringR,
      rx: (Math.random() - 0.5) * 0.05,
      ry: Math.random() * 6.28,
      rz: (Math.random() - 0.5) * 0.05,
      phase: Math.random() * 6.28,
    });
  }
  const STACK_TOP_Y = -0.93 + (VISIBLE_COIN_MAX - 1) * COIN_STEP;

  // 24 animated falling/bouncing 3D coins dropped through the slot on every donation!
  const DROP_COUNT = 24;
  const dropInst = new THREE.InstancedMesh(coinGeo, coinMat, DROP_COUNT);
  dropInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  pivot.add(dropInst);

  const dropCoins = [];
  for (let i = 0; i < DROP_COUNT; i++) {
    dropCoins.push({
      active: false,
      x: 0, y: 1.5, z: 0,
      vx: 0, vy: 0, vz: 0,
      rx: 0, ry: 0, rz: 0,
      vrx: 0, vry: 0,
      life: 0,
      delay: 0,
    });
  }

  // Wide rounded glass savings jar
  const jarPts = [
    new THREE.Vector2(0.0, -1.02),
    new THREE.Vector2(0.70, -1.02),
    new THREE.Vector2(0.86, -0.84),
    new THREE.Vector2(0.90, -0.35),
    new THREE.Vector2(0.88, 0.35),
    new THREE.Vector2(0.76, 0.68),
    new THREE.Vector2(0.60, 0.78),
    new THREE.Vector2(0.60, 0.88),
  ];
  const glassMat = materials.createOpticalGlassMaterial({
    color: cfg.palette.glass,
    transmission: 0.93,
    ior: 1.49,
    thickness: 0.24,
    roughness: 0.032,
    dispersion: 0.18,
    clearcoat: 1.0,
    attenuationDistance: 4.5,
  });
  const jarMesh = new THREE.Mesh(new THREE.LatheGeometry(jarPts, 52), glassMat);
  jarMesh.renderOrder = 4;
  pivot.add(jarMesh);

  const sparks = particles.createParticleField(THREE, {
    maxCount: 90,
    texture: materials.getStarTexture(),
    baseSize: 18,
    additive: true,
    renderOrder: 8,
  });
  pivot.add(sparks.points);

  const fillSpring = new physics.Spring1D(cfg.params.fill ?? 0.56, { stiffness: 36, damping: 6.8, min: 0.04, max: 1.0 });
  const jarBounce = new physics.Spring1D(0, { stiffness: 120, damping: 8.0, min: -0.15, max: 0.25 });
  let flashEnergy = 0;
  let goalLevel = null;
  const dummy = new THREE.Object3D();
  const c1 = new THREE.Color();
  const c2 = new THREE.Color();
  const cTmp = new THREE.Color();

  function recolorCoins() {
    c1.set(cfg.palette.liquid);
    c2.set(cfg.palette.glow);
    for (let i = 0; i < VISIBLE_COIN_MAX; i++) {
      cTmp.copy(c1).lerp(c2, (i % 5) * 0.12);
      stackInst.setColorAt(i, cTmp);
    }
    for (let i = 0; i < DROP_COUNT; i++) {
      dropInst.setColorAt(i, c2);
    }
    if (stackInst.instanceColor) stackInst.instanceColor.needsUpdate = true;
    if (dropInst.instanceColor) dropInst.instanceColor.needsUpdate = true;
  }

  function applyConfig(nextCfg) {
    cfg = nextCfg;
    glassMat.color.set(cfg.palette.glass);
    glassMat.attenuationColor.set(cfg.palette.glass);
    brassMat.color.set(cfg.palette.accent);
    coinMat.color.set(cfg.palette.liquid);
    coinMat.emissive.set(cfg.palette.glow);
    coinMat.roughness = clamp(0.45 - (cfg.params.shine ?? 0.85) * 0.34, 0.08, 0.45);
    recolorCoins();
    if (goalLevel === null) {
      fillSpring.setTarget(cfg.params.fill ?? 0.56);
    }
  }
  applyConfig(cfg);

  function setLevel(v) {
    goalLevel = clamp(v, 0.04, 1.0);
    fillSpring.setTarget(goalLevel);
  }

  function donate(_evt, power = 1.0) {
    flashEnergy = clamp(flashEnergy + 0.95 + power * 0.65, 0, 2.0);
    jarBounce.impulse(1.8 + power * 1.1);
    const showerParam = cfg.params.shower ?? 0.8;
    const toSpawn = Math.min(DROP_COUNT, Math.max(5, Math.round((8 + power * 10) * (0.4 + showerParam * 0.8))));
    let spawned = 0;
    for (let i = 0; i < DROP_COUNT && spawned < toSpawn; i++) {
      const c = dropCoins[i];
      c.active = true;
      c.delay = spawned * 0.055;
      c.x = (Math.random() - 0.5) * 0.22;
      c.y = 1.48 + Math.random() * 0.25;
      c.z = (Math.random() - 0.5) * 0.06;
      c.vx = (Math.random() - 0.5) * 0.45;
      c.vy = -1.2 - Math.random() * 0.6;
      c.vz = (Math.random() - 0.5) * 0.45;
      c.rx = Math.PI * 0.5;
      c.ry = Math.random() * 6.28;
      c.rz = (Math.random() - 0.5) * 0.4;
      c.vrx = 4 + Math.random() * 6;
      c.vry = 5 + Math.random() * 7;
      c.life = 1.55;
      spawned++;
    }

    const accRgb = hexToRgbArray(THREE, cfg.palette.accent);
    const glowRgb = hexToRgbArray(THREE, cfg.palette.glow);
    for (let i = 0; i < Math.round(18 + power * 24); i++) {
      const a = Math.random() * Math.PI * 2;
      sparks.spawn({
        x: Math.cos(a) * 0.35,
        y: 1.08,
        z: Math.sin(a) * 0.35,
        vx: Math.cos(a) * (0.65 + Math.random() * 1.1),
        vy: 0.75 + Math.random() * 1.25,
        vz: Math.sin(a) * (0.65 + Math.random() * 1.1),
        size: 0.55 + Math.random() * 0.95,
        ttl: 0.8 + Math.random() * 0.7,
        color: Math.random() > 0.45 ? glowRgb : accRgb,
        alpha: 1.0,
      });
    }
  }

  function update(dt, t) {
    const idle = cfg.behavior.idle !== false;
    flashEnergy *= Math.exp(-dt * 1.85);
    const fill = fillSpring.step(dt);
    const bounceY = jarBounce.step(dt);

    const visibleStack = Math.max(2, Math.round(fill * VISIBLE_COIN_MAX));
    const pileTopY = -0.93 + Math.max(1, visibleStack - 1) * COIN_STEP;

    for (let i = 0; i < VISIBLE_COIN_MAX; i++) {
      const s = stackSlots[i];
      if (i >= visibleStack) {
        dummy.position.set(0, -1.0, 0);
        dummy.scale.setScalar(0.0001);
      } else {
        const pop = Math.min(1.0, (visibleStack - i) * 0.35);
        dummy.position.set(s.x, s.y, s.z);
        // Keep coins nearly flat: a big random tilt made neighbouring rims slice through
        // each other. A small wobble reads as a natural pile without interpenetration.
        dummy.rotation.set(s.rx, s.ry, s.rz);
        dummy.scale.set(pop * (1.0 + flashEnergy * 0.04), pop, pop * (1.0 + flashEnergy * 0.04));
      }
      dummy.updateMatrix();
      stackInst.setMatrixAt(i, dummy.matrix);
    }
    stackInst.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < DROP_COUNT; i++) {
      const c = dropCoins[i];
      if (!c.active) {
        dummy.position.set(0, 2.0, 0);
        dummy.scale.setScalar(0.0001);
        dummy.updateMatrix();
        dropInst.setMatrixAt(i, dummy.matrix);
        continue;
      }
      if (c.delay > 0) {
        c.delay -= dt;
        dummy.position.set(0, 2.0, 0);
        dummy.scale.setScalar(0.0001);
        dummy.updateMatrix();
        dropInst.setMatrixAt(i, dummy.matrix);
        continue;
      }
      c.vy -= 7.2 * dt;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.z += c.vz * dt;
      c.rx += c.vrx * dt;
      c.ry += c.vry * dt;

      if (c.y < pileTopY) {
        c.y = pileTopY;
        c.vy = Math.abs(c.vy) * 0.38;
        c.vx *= 0.65;
        c.vz *= 0.65;
        c.vrx *= 0.5;
      }
      const rr = Math.hypot(c.x, c.z);
      if (rr > 0.64 && c.y < 0.85) {
        c.x *= 0.64 / rr;
        c.z *= 0.64 / rr;
        c.vx *= -0.5;
        c.vz *= -0.5;
      }
      c.life -= dt;
      if (c.life <= 0) {
        c.active = false;
      }
      const fadeScale = c.life < 0.25 ? c.life / 0.25 : 1.0;
      dummy.position.set(c.x, c.y, c.z);
      dummy.rotation.set(c.rx, c.ry, c.rz);
      dummy.scale.setScalar(Math.max(0.001, fadeScale));
      dummy.updateMatrix();
      dropInst.setMatrixAt(i, dummy.matrix);
    }
    dropInst.instanceMatrix.needsUpdate = true;

    coinMat.emissiveIntensity = 0.25 + (cfg.params.shine ?? 0.85) * 0.35 + flashEnergy * 0.65;
    pivot.position.y = bounceY + (idle ? Math.sin(t * 1.45) * 0.035 : 0);
    pivot.rotation.y = idle ? Math.sin(t * 0.55) * 0.16 : 0;
    studio.setCoreLight(cfg.palette.glow, 1.9 + flashEnergy * 2.4);

    sparks.step(dt, (i, i3, h, age01, pos, vel, sizes, alphas) => {
      vel[i3 + 1] -= 1.2 * h;
      pos[i3] += vel[i3] * h;
      pos[i3 + 1] += vel[i3 + 1] * h;
      pos[i3 + 2] += vel[i3 + 2] * h;
      alphas[i] = Math.sin(age01 * Math.PI);
    });
  }

  function dispose() {
    sparks.dispose();
    disposeHierarchy(root);
  }

  return { object3d: root, applyConfig, setLevel, donate, update, dispose };
}
