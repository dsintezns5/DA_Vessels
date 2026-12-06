/**
 * Geometry helpers shared by widgets that build surfaces from lathe profiles.
 *
 * Why this module exists: two coplanar faces belonging to different meshes are a
 * Z-fighting hazard. `requestAnimationFrame`-driven idle animation and user orbit
 * make the outcome flicker every frame, which reads as a "shimmer"/"moiré" band on
 * stream. The functions below let a widget place its parts with a deliberate, real
 * gap instead of relying on the depth buffer to break a tie it cannot break.
 */

/**
 * Interpolates a lathe profile `[[radius, y], ...]` at height `y`.
 * Returns 0 outside the profile range (a lathe surface does not exist there).
 */
export function radiusAtHeight(profilePts, y) {
  for (let i = 1; i < profilePts.length; i++) {
    const [r0, y0] = profilePts[i - 1];
    const [r1, y1] = profilePts[i];
    if (y < Math.min(y0, y1) || y > Math.max(y0, y1)) continue;
    if (Math.abs(y1 - y0) < 1e-9) return Math.max(r0, r1);
    const k = (y - y0) / (y1 - y0);
    return r0 + (r1 - r0) * k;
  }
  return 0;
}

/**
 * Bakes ambient-occlusion darkening and edge wear into vertex colors (Tier A).
 *
 * Real AO needs ray tracing or offline baking — instead we use the discrete
 * Laplacian of the surface: each vertex is compared against the average of its
 * mesh neighbours projected on the normal. Concave crevices (negative curvature)
 * darken like contact shadows; convex rims (positive curvature) brighten like
 * polished, worn edges. The result is a static color attribute: zero runtime
 * cost, and cork/brass read as handled and aged instead of CG-fresh.
 *
 * Values may exceed 1.0 on convex rims — that is intentional (HDR edge wear).
 * Requires indexed geometry with position + normal attributes.
 */
export function bakeVertexAO(THREE, geometry, {
  aoStrength = 0.55,
  wearStrength = 0.5,
  curvatureScale = 40,
} = {}) {
  const pos = geometry.getAttribute('position');
  const nor = geometry.getAttribute('normal');
  const index = geometry.getIndex();
  if (!pos || !nor || !index) return geometry;

  const count = pos.count;
  const neighbors = new Array(count);
  for (let i = 0; i < count; i++) neighbors[i] = [];
  for (let t = 0; t < index.count; t += 3) {
    const a = index.getX(t);
    const b = index.getX(t + 1);
    const c = index.getX(t + 2);
    neighbors[a].push(b, c);
    neighbors[b].push(a, c);
    neighbors[c].push(a, b);
  }

  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);
    const nx = nor.getX(i);
    const ny = nor.getY(i);
    const nz = nor.getZ(i);
    const nb = neighbors[i];
    let ax = 0;
    let ay = 0;
    let az = 0;
    for (let k = 0; k < nb.length; k++) {
      const j = nb[k];
      ax += pos.getX(j);
      ay += pos.getY(j);
      az += pos.getZ(j);
    }
    const inv = 1 / Math.max(1, nb.length);
    // Signed curvature: >0 convex rim (wear), <0 concave crevice (occlusion)
    const curv =
      ((ax * inv - px) * nx + (ay * inv - py) * ny + (az * inv - pz) * nz) * curvatureScale;
    const ao = Math.min(1, Math.max(0.3, 1 + Math.min(0, curv) * aoStrength));
    const wear = Math.min(1, Math.max(0, curv)) * wearStrength;
    const v = ao * (1 + wear);
    colors[i * 3] = v;
    colors[i * 3 + 1] = v;
    colors[i * 3 + 2] = v;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}
