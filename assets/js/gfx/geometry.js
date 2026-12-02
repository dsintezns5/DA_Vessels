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
