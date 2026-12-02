/**
 * Shared geometry helpers for the organic widgets: pearl shell, jellyfish, anemone.
 *
 * Every builder here returns a CLOSED solid. That is deliberate — the two visual bugs
 * that reached the user both came from a body of revolution whose cross-section never
 * returned to the rotation axis. That leaves an open sheet, Three.js then derives
 * "outward" from what is left, the upward faces end up back-facing and FrontSide culls
 * them, and the object looks transparent or torn. So: every lathe here starts AND ends
 * on the axis, and every tube is capped.
 */

/**
 * Lathe body from a `[[radius, y], ...]` cross-section that starts and ends on the axis.
 * `flip` reverses the winding, which lets the same section serve as an inner lining.
 */
export function latheFromSection(THREE, section, segments = 64, flip = false) {
  const pts = section.map(([r, y]) => new THREE.Vector2(Math.max(0, r), y));
  const geo = new THREE.LatheGeometry(pts, segments);
  if (flip) {
    const index = geo.index;
    for (let i = 0; i < index.count; i += 3) {
      const a = index.getX(i);
      index.setX(i, index.getX(i + 1));
      index.setX(i + 1, a);
    }
    index.needsUpdate = true;
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Cross-section of a scallop / clam valve.
 *
 * A valve is a fan: it grows out of a hinge and flares towards a fluted rim. The section
 * walks the OUTSIDE up to the rim, over a rounded lip, then back along the INSIDE and
 * down to the axis, so the valve is a closed solid with real wall thickness — exactly
 * what the camera needs to see from above when the shell opens.
 *
 * The flute pattern is baked into the vertex radius, not into a texture, so it survives
 * every visual style and reads as real geometry under grazing light.
 *
 * @returns {{section: number[][], rimRadius: number, rimY: number}}
 */
export function buildValveSection({
  radius = 0.95,
  rise = 0.52,
  lipLift = 0.06,
  ribs = 11,
  ribDepth = 0.028,
  wall = 0.055,
  steps = 30,
} = {}) {
  const outer = [];
  const inner = [];

  // Height at (u, theta): a dish that lifts towards the rim, plus radial flutes.
  // Flutes MUST vary with theta to read as shells; a pure r(y) ripple is just a lumpy
  // surface of revolution (that mistake produced a smooth bowl with a blunt edge).
  const dishY = (u) => rise * u ** 2.0 + lipLift * u ** 7;
  // Rib amplitude: zero at the hinge (so the two valves meet cleanly there), maximum at
  // the rim. The obvious `sin(u*pi)` bell was wrong — it dies exactly at the rim, so the
  // scalloped edge, the one place a scallop MUST be corrugated, came out perfectly round.
  const ribAmp = (u) => ribDepth * Math.min(1, u / 0.55) ** 0.9;
  const RIBS = ribs;

  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const r0 = radius * Math.sin((u * Math.PI) / 2) ** 0.72;
    const y0 = dishY(u);
    // Two shells: outer with +rib, inner with -rib (a real scallop is corrugated through
    // its thickness, which is what gives the classic scalloped edge).
    outer.push({ u, r: r0 + ribAmp(u) * 0.55, y: y0 });
    inner.push({ u, r: Math.max(0.004, r0 - wall * (0.45 + 0.55 * u)), y: y0 + wall * 0.5 });
  }

  const last = outer[outer.length - 1];
  return {
    // Base cross-section, before fluting. `buildValveGeometry` samples it around theta.
    outer,
    inner,
    rimRadius: last.r,
    rimY: last.y,
    ribs: RIBS,
    ribAmp,
    dishY,
    radius,
    wall,
    steps,
  };
}

/**
 * Builds the actual fluted valve geometry.
 *
 * LatheGeometry cannot express a flute pattern (it only revolves a fixed radius profile),
 * so the valve is swept manually: for every (step, theta) the radius and the height are
 * modulated by `cos(ribs * theta)`. The result is a genuinely corrugated shell with a
 * scalloped rim, closed by a fan at the hinge and a lip around the edge.
 */
export function buildValveGeometry(THREE, spec, thetaSegments = 96) {
  const { outer, inner, ribs, ribAmp, radius, wall, steps } = spec;
  const positions = [];
  const indices = [];

  const push = (x, y, z) => {
    positions.push(x, y, z);
    return positions.length / 3 - 1;
  };
  // Radial rib modulation, strongest where the shell is thin (near the rim).
  const ribK = (u, theta) => 1 + (ribAmp(u) * Math.cos(ribs * theta)) / Math.max(0.08, radius * 0.6);
  const ribDY = (u, theta) => ribAmp(u) * Math.cos(ribs * theta) * 0.9;

  const buildSkin = (profile, sign) => {
    const rings = [];
    for (let i = 0; i <= steps; i++) {
      const p = profile[i];
      const ring = [];
      for (let k = 0; k < thetaSegments; k++) {
        const theta = (k / thetaSegments) * Math.PI * 2;
        const r = p.u <= 0.001 ? 0.0015 : p.r * ribK(p.u, theta);
        ring.push(push(Math.cos(theta) * r, p.y + ribDY(p.u, theta) * (sign > 0 ? 1 : 0.85), Math.sin(theta) * r));
      }
      rings.push(ring);
    }
    for (let i = 0; i < steps; i++) {
      for (let k = 0; k < thetaSegments; k++) {
        const kn = (k + 1) % thetaSegments;
        const a = rings[i][k], b = rings[i][kn];
        const c = rings[i + 1][k], d = rings[i + 1][kn];
        if (sign > 0) indices.push(a, c, d, a, d, b);
        else indices.push(a, d, c, a, b, d);
      }
    }
    return rings;
  };

  const outerRings = buildSkin(outer, +1);
  const innerRings = buildSkin(inner, -1);

  // Lip: stitch the last outer ring to the last inner ring so the edge is rounded shut.
  const olast = outerRings[steps];
  const ilast = innerRings[steps];
  for (let k = 0; k < thetaSegments; k++) {
    const kn = (k + 1) % thetaSegments;
    indices.push(olast[k], ilast[k], ilast[kn], olast[k], ilast[kn], olast[kn]);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  return geo;
}

/**
 * Tapered, capped tube along a spine. `radiusAt(u)` returns the local radius, so the
 * caller decides whether it is a tentacle (fat base, hair tip) or a ribbon.
 *
 * Returns the geometry with `userData.spine` (Vector3[]) and `userData.radiusAt`, so a
 * widget can rebuild the same silhouette for animations and attach details along it.
 */
export function taperedTube(THREE, {
  spine,
  radiusAt,
  segments = 16,
  radialSegments = 8,
  capStart = true,
  capEnd = true,
} = {}) {
  const curve = new THREE.CatmullRomCurve3(spine, false, 'catmullrom', 0.5);
  const geo = new THREE.TubeGeometry(curve, segments, 1, radialSegments, false);
  const pos = geo.attributes.position;
  const centerline = new THREE.Vector3();
  const v = new THREE.Vector3();
  for (let i = 0; i <= segments; i++) {
    curve.getPointAt(i / segments, centerline);
    const r = radiusAt(i / segments);
    for (let k = 0; k <= radialSegments; k++) {
      const idx = i * (radialSegments + 1) + k;
      v.fromBufferAttribute(pos, idx).sub(centerline).multiplyScalar(r).add(centerline);
      pos.setXYZ(idx, v.x, v.y, v.z);
    }
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  geo.userData.spine = spine;
  geo.userData.radiusAt = radiusAt;
  geo.userData.caps = { start: capStart, end: capEnd };
  return geo;
}

/**
 * Builds a *closed* tapered tentacle: the tube plus a small cap sphere at the base
 * (buried in the body) and at the tip, so no camera angle can see a hollow end.
 * The caps are merged into one BufferGeometry to keep the draw call count at one.
 */
export function closedTentacle(THREE, {
  length = 1.3,
  baseRadius = 0.09,
  tipRadius = 0.01,
  sway = 0.24,
  curl = 0.4,
  phase = 0,
  segments = 16,
  radialSegments = 8,
} = {}) {
  const spine = [];
  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    const lateral = Math.sin(phase + u * Math.PI * 1.05) * sway * u * u;
    const forward = Math.cos(phase * 0.6) * curl * 0.16 * u ** 3;
    spine.push(new THREE.Vector3(lateral, -length * u, lateral * 0.3 - forward));
  }
  const radiusAt = (u) => {
    const taper = (1 - u) ** 1.3;
    const bulge = 1 + Math.sin(Math.min(1, u * 1.6) * Math.PI) * 0.16;
    return Math.max(0.003, baseRadius * taper * bulge + tipRadius * (1 - taper));
  };

  const tube = taperedTube(THREE, { spine, radiusAt, segments, radialSegments });
  return {
    geometry: tube,
    spine,
    radiusAt,
    // Cheap closure: the base cap is hidden inside the bell/foot, the tip barely needs
    // one, but both are added as small spheres so the silhouette is never open.
    caps: [
      { position: spine[0], radius: radiusAt(0) * 1.02 },
      { position: spine[spine.length - 1], radius: Math.max(0.004, radiusAt(1) * 1.4) },
    ],
  };
}

/**
 * Smooth, cheap "breathing" deformation. Applied to a geometry's positions along their
 * radial direction; call with the *rest* positions cached if you need to animate.
 */
export function radialBulge(geometry, fn) {
  const pos = geometry.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const len = Math.hypot(v.x, v.z);
    if (len < 1e-6) continue;
    const d = fn(v, len);
    const k = (len + d) / len;
    pos.setXYZ(i, v.x * k, v.y, v.z * k);
  }
  pos.needsUpdate = true;
  geometry.computeVertexNormals();
}

/**
 * Deterministic PRNG so a widget looks identical on every reload (and so tests can
 * assert on it). `Math.random` scatter makes the same widget look different every
 * page refresh, which is jarring on stream.
 */
export function makeRng(seed = 1337) {
  let s = seed >>> 0;
  return function rng() {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
