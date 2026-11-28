import { clamp } from '../core/format.js';

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Parametric lathe profiles `r(y)` for all glass/metal vessels.
 * Every profile specifies:
 * - yMin, yMax: full outer vessel bounds
 * - liquidYMin, liquidYMax: interior fluid/sand chamber bounds
 * - wall: glass wall thickness (liquid hugs r(y) - wall)
 * - radiusAt(y): smooth outer radius in [0, +∞)
 */
export const VESSEL_PROFILES = {
  /**
   * Tall elegant alchemist potion flask:
   * rounded pear-bulb base → slender pinched waist → graceful tall neck → flared collar lip.
   */
  potion: {
    yMin: -1.32,
    yMax: 1.24,
    liquidYMin: -1.23,
    liquidYMax: 0.72,
    wall: 0.055,
    radiusAt(y) {
      if (y <= -1.32) return 0.001;
      // Normalize height t in [0, 1]
      const t = clamp((y - -1.32) / (1.24 - -1.32), 0, 1);

      // Base rounding (bottom dome)
      const baseCurve = smoothstep(0.0, 0.14, t);
      const bottomDome = Math.pow(baseCurve, 0.55);

      // Plump lower tear-drop body peaking around t = 0.28
      const bulb = 0.76 * Math.exp(-Math.pow((t - 0.27) / 0.25, 2));

      // Secondary subtle upper shoulder swell (alchemical elegance)
      const shoulder = 0.26 * Math.exp(-Math.pow((t - 0.56) / 0.15, 2));

      // Slender tall neck
      const neckBase = 0.195;

      // Decorative neck ring near t = 0.78 and flared pouring lip at t = 0.96..1.0
      const neckRing = 0.045 * Math.exp(-Math.pow((t - 0.78) / 0.032, 2));
      const flaredLip = 0.105 * smoothstep(0.90, 0.99, t);

      const r = (neckBase + bulb + shoulder + neckRing + flaredLip) * bottomDome;
      return Math.max(0.001, r);
    },
  },

  /**
   * Sculptural blown-glass apple vessel:
   * classic twin-cheeked silhouette with subtle base dimple and crown dimple.
   */
  apple: {
    yMin: -0.95,
    yMax: 0.96,
    liquidYMin: -0.84,
    liquidYMax: 0.76,
    wall: 0.058,
    radiusAt(y) {
      const u = clamp((y - -0.95) / (0.96 - -0.95), 0, 1); // 0 bottom .. 1 top
      if (u <= 0.002 || u >= 0.998) return 0.001;

      // Parametric apple contour: wider upper cheeks, narrower bottom, rounded crown
      const theta = u * Math.PI;
      const sinT = Math.sin(theta);
      // Cheek fullness shifts slightly above equator
      const upperCheek = 1.0 + 0.21 * Math.sin((u - 0.22) * Math.PI);
      // Slight bottom taper
      const taper = 0.84 + 0.18 * smoothstep(0.05, 0.55, u);
      // Classic apple crown curve
      const crownPinch = 1.0 - 0.16 * Math.pow(Math.max(0, (u - 0.78) / 0.22), 1.6);
      const r = 0.92 * Math.pow(sinT, 0.72) * upperCheek * taper * crownPinch;
      return Math.max(0.001, r);
    },
  },

  /**
   * Thick apothecary honey jar:
   * wide stable bottom, plump gently-ribbed belly, pinched neck collar, rolled glass rim.
   */
  honey: {
    yMin: -0.94,
    yMax: 0.92,
    liquidYMin: -0.84,
    liquidYMax: 0.64,
    wall: 0.072,
    radiusAt(y) {
      const t = clamp((y - -0.94) / (0.92 - -0.94), 0, 1);
      if (t <= 0.002) return 0.001;
      const bottom = Math.pow(smoothstep(0.0, 0.12, t), 0.5);
      // Plump rounded barrel
      const barrel = 0.58 + 0.36 * Math.sin(clamp(t / 0.82, 0, 1) * Math.PI);
      // Gentle honey-pot horizontal ribs
      const ribs = 0.028 * Math.sin(t * Math.PI * 10.0) * smoothstep(0.14, 0.25, t) * (1.0 - smoothstep(0.68, 0.78, t));
      // Pinched jar neck around t = 0.86
      const neckPinch = 1.0 - 0.30 * Math.exp(-Math.pow((t - 0.86) / 0.075, 2));
      // Thick rolled jar rim at top
      const rim = 0.11 * Math.exp(-Math.pow((t - 0.96) / 0.045, 2));
      return Math.max(0.001, (barrel + ribs) * neckPinch * bottom + rim * bottom);
    },
  },

  /**
   * Classic twin-bulb hourglass glass chamber.
   */
  hourglass: {
    yMin: -1.16,
    yMax: 1.16,
    liquidYMin: -1.08,
    liquidYMax: 1.08,
    wall: 0.045,
    radiusAt(y) {
      const ay = Math.abs(y) / 1.16; // 0 at waist, 1 at caps
      if (ay >= 0.998) return 0.54;
      // Smooth pinched waist (min r = 0.068) flaring into twin graceful teardrops
      const waist = 0.068;
      const bulb = 0.64 * Math.pow(Math.sin(Math.min(1, ay * 1.05) * Math.PI * 0.86), 1.25);
      const capFlare = 0.18 * smoothstep(0.78, 1.0, ay);
      return Math.max(0.055, waist + bulb + capFlare);
    },
  },

  /**
   * Crystal snowglobe dome seated onto a carved pedestal.
   */
  snowglobe: {
    yMin: -0.52,
    yMax: 1.12,
    liquidYMin: -0.45,
    liquidYMax: 1.05,
    wall: 0.048,
    radiusAt(y) {
      const cy = 0.26;
      const R = 0.86;
      const dy = y - cy;
      if (Math.abs(dy) >= R) return 0.001;
      return Math.max(0.001, Math.sqrt(R * R - dy * dy));
    },
  },

  /**
   * Cast-iron alchemist cauldron belly.
   */
  cauldron: {
    yMin: -0.88,
    yMax: 0.48,
    liquidYMin: -0.78,
    liquidYMax: 0.34,
    wall: 0.068,
    radiusAt(y) {
      const t = clamp((y - -0.88) / (0.48 - -0.88), 0, 1);
      if (t <= 0.002) return 0.001;
      const bottom = Math.pow(smoothstep(0.0, 0.22, t), 0.55);
      const belly = 0.86 + 0.24 * Math.sin(t * Math.PI * 0.92);
      const neckPinch = 1.0 - 0.14 * Math.exp(-Math.pow((t - 0.86) / 0.09, 2));
      const rim = 0.12 * smoothstep(0.88, 1.0, t);
      return Math.max(0.001, belly * neckPinch * bottom + rim * bottom);
    },
  },
};

/**
 * Generates an array of THREE.Vector2 lathe points for outer glass or inner liquid volume.
 */
export function buildLathePoints(THREE, profile, {
  yMin = profile.yMin,
  yMax = profile.yMax,
  wallOffset = 0,
  segments = 72,
  closeBottom = true,
  closeTop = false,
} = {}) {
  const pts = [];
  if (closeBottom) {
    pts.push(new THREE.Vector2(0.0005, yMin));
  }
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const y = yMin + (yMax - yMin) * t;
    const rawR = profile.radiusAt(y) - wallOffset;
    const r = Math.max(0.004, rawR);
    pts.push(new THREE.Vector2(r, y));
  }
  if (closeTop) {
    pts.push(new THREE.Vector2(0.0005, yMax));
  }
  return pts;
}

/**
 * Generates a 64-entry Float32Array LUT of inner radius `r_inner(y)` over `[liquidYMin, liquidYMax]`
 * so the GLSL meniscus vertex shader can hug ANY curved vessel wall with zero clipping or gaps!
 */
export function buildProfileLUT(profile, samples = 64) {
  const lut = new Float32Array(samples);
  const y0 = profile.liquidYMin;
  const y1 = profile.liquidYMax;
  const wall = profile.wall + 0.008;
  for (let i = 0; i < samples; i++) {
    const t = i / (samples - 1);
    const y = y0 + (y1 - y0) * t;
    lut[i] = Math.max(0.015, profile.radiusAt(y) - wall);
  }
  return lut;
}

/**
 * Helper to query inner radius at any height `y` on the CPU (e.g., to keep rising bubbles inside the flask).
 */
export function sampleInnerRadius(profile, y) {
  const yc = clamp(y, profile.liquidYMin, profile.liquidYMax);
  return Math.max(0.015, profile.radiusAt(yc) - profile.wall - 0.02);
}
