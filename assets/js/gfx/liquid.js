import { buildLathePoints, buildProfileLUT } from './profiles.js';
import { clamp } from '../core/format.js';

const LUT_SIZE = 128;
const LUT_MAX_RADIUS = 1.6;

function createProfileLUTTexture(THREE, profile) {
  const lut = buildProfileLUT(profile, LUT_SIZE);
  const data = new Uint8Array(LUT_SIZE * 4);
  for (let i = 0; i < LUT_SIZE; i++) {
    const norm = clamp(lut[i] / LUT_MAX_RADIUS, 0, 1);
    const byteVal = Math.round(norm * 255);
    data[i * 4 + 0] = byteVal;
    data[i * 4 + 1] = byteVal;
    data[i * 4 + 2] = byteVal;
    data[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, LUT_SIZE, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

const SHARED_WAVE_GLSL = /* glsl */ `
float evalLiquidSurfaceY(vec2 xz, float levelY, vec2 tilt, float time, float rippleAmp, float ripplePhase, float viscosity) {
  float r = length(xz);
  // Sloshing plane from 2D pendulum physics
  float plane = levelY + xz.x * tilt.x + xz.y * tilt.y;
  // Living surface micro-waves damped by viscosity
  float liveliness = mix(1.0, 0.28, viscosity);
  float w1 = sin(xz.x * 5.2 + time * 2.6) * cos(xz.y * 4.8 - time * 2.1) * 0.018 * liveliness;
  float w2 = sin((xz.x - xz.y) * 8.0 + time * 3.4) * 0.008 * liveliness;
  // Concentric impact splash rings radiating from center on donation
  float ripple = sin(r * 15.0 - ripplePhase) * exp(-r * 2.4) * rippleAmp * 0.065;
  return plane + w1 + w2 + ripple;
}
`;

/**
 * Creates a coupled two-part 3D sloshing liquid assembly:
 *  1. `bodyMesh`: exact inner lathe volume (transparent: false so Three.js refracts it through
 *     optical transmission glass!) with Beer-Lambert depth absorption, swirling internal magic/syrup
 *     caustics, subsurface scattering, and glowing meniscus rim.
 *  2. `surfaceMesh`: high-res radial meniscus disc clamped dynamically to the curved vessel interior
 *     via a 128-sample Profile LUT texture — zero clipping outside the glass, zero gaps, real wave
 *     normals & specular studio glints!
 */
export function createLiquidVolume(THREE, profile, {
  liquidColor = '#7c3aed',
  glowColor = '#d8b4fe',
  accentColor = '#ffd166',
  viscosity = 0.25,
  swirlAmount = 0.85,
  absorption = 1.65,
  glowIntensity = 0.9,
  fill = 0.45,
} = {}) {
  const group = new THREE.Group();
  const lutTex = createProfileLUTTexture(THREE, profile);

  const sharedUniforms = {
    uTime: { value: 0 },
    uLevelY: { value: profile.liquidYMin + (profile.liquidYMax - profile.liquidYMin) * fill },
    uYMin: { value: profile.liquidYMin },
    uYMax: { value: profile.liquidYMax },
    uTilt: { value: new THREE.Vector2(0, 0) },
    uRippleAmp: { value: 0 },
    uRipplePhase: { value: 0 },
    uViscosity: { value: viscosity },
    uSwirlAmount: { value: swirlAmount },
    uSwirlBoost: { value: 0 },
    uAbsorption: { value: absorption },
    uGlowIntensity: { value: glowIntensity },
    uFlash: { value: 0 },
    // Arcane upgrade gate (quality-compare builds): 0 = classic look,
    // 1 = vortex filaments, rising sparks, rune circles, thin-film sheen.
    uMagic: { value: 0 },
    // Rotational liquid physics: 0..1 — surface climbs the walls and twists
    // (centrifugal vortex) while the flask spins; filaments speed up with it.
    uSpin: { value: 0 },
    uColorDeep: { value: new THREE.Color(liquidColor) },
    uColorGlow: { value: new THREE.Color(glowColor) },
    uColorAccent: { value: new THREE.Color(accentColor) },
    uProfileLUT: { value: lutTex },
  };

  // 1. Liquid Body Lathe Mesh (slightly inset inside glass wall)
  const innerPts = buildLathePoints(THREE, profile, {
    yMin: profile.liquidYMin,
    yMax: profile.liquidYMax,
    wallOffset: profile.wall + 0.008,
    segments: 64,
    closeBottom: true,
    closeTop: false,
  });
  const bodyGeo = new THREE.LatheGeometry(innerPts, 56);

  const bodyMat = new THREE.ShaderMaterial({
    uniforms: sharedUniforms,
    side: THREE.DoubleSide,
    transparent: false,
    vertexShader: /* glsl */ `
      varying vec3 vLocalPos;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec3 vViewDir;

      void main() {
        vLocalPos = position;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uLevelY;
      uniform float uYMin;
      uniform float uYMax;
      uniform vec2 uTilt;
      uniform float uRippleAmp;
      uniform float uRipplePhase;
      uniform float uViscosity;
      uniform float uSwirlAmount;
      uniform float uSwirlBoost;
      uniform float uAbsorption;
      uniform float uGlowIntensity;
      uniform float uFlash;
      uniform float uMagic;
      uniform float uSpin;
      uniform vec3 uColorDeep;
      uniform vec3 uColorGlow;
      uniform vec3 uColorAccent;

      varying vec3 vLocalPos;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec3 vViewDir;

      ${SHARED_WAVE_GLSL}

      // Smooth fast 3D gyroid field for internal swirling arcane magic / syrup depth
      float gyroid(vec3 p) {
        return dot(sin(p), cos(p.yzx));
      }

      float fbmSwirl(vec3 p, float t) {
        float angle = t * (0.55 + uSwirlBoost * 0.7) + p.y * 1.4;
        float ca = cos(angle), sa = sin(angle);
        p.xz = mat2(ca, -sa, sa, ca) * p.xz;
        float n = 0.0;
        n += 0.55 * gyroid(p * 3.1 + vec3(0.0, -t * 0.85, 0.0));
        n += 0.30 * gyroid(p * 6.2 - vec3(t * 0.6, t * 1.15, -t * 0.4));
        n += 0.15 * gyroid(p * 11.4 + vec3(-t * 0.9, -t * 0.5, t * 0.7));
        return n * 0.5 + 0.5;
      }

      void main() {
        float surfY = evalLiquidSurfaceY(
          vLocalPos.xz, uLevelY, uTilt, uTime, uRippleAmp, uRipplePhase, uViscosity
        );
        if (vLocalPos.y > surfY) discard;

        vec3 N = normalize(vWorldNormal);
        if (!gl_FrontFacing) N = -N;
        vec3 V = normalize(vViewDir);
        float ndv = clamp(abs(dot(N, V)), 0.0, 1.0);

        // Beer-Lambert optical thickness: thin near silhouette edges & top, deep & rich in center/bottom
        float depthFromSurf = clamp((surfY - vLocalPos.y) / max(0.25, uYMax - uYMin), 0.0, 1.0);
        float opticalThickness = (0.35 + ndv * 1.25) * (0.45 + depthFromSurf * 0.85);
        vec3 transmittance = exp(-opticalThickness * uAbsorption * (vec3(1.0) - uColorDeep * 0.86));

        // Base color transitions from rich dark syrup/potion core to vibrant translucent edges
        vec3 coreTone = mix(uColorDeep * 0.45, uColorDeep * 1.35, transmittance);
        vec3 edgeLit = mix(coreTone, uColorGlow * 1.15, pow(1.0 - ndv, 2.2) * 0.72);

        // Internal swirling arcane caustics & shimmering nebula eddies
        float swirl = fbmSwirl(vLocalPos * 1.35, uTime);
        float ribbons = smoothstep(0.54, 0.88, swirl);
        float sparkle = pow(clamp(gyroid(vLocalPos * 16.0 + vec3(0.0, -uTime * 1.8, uTime * 0.7)) * 0.5 + 0.5, 0.0, 1.0), 8.0);

        vec3 magicEddy = mix(uColorGlow, uColorAccent, smoothstep(0.65, 0.96, swirl)) * ribbons * uSwirlAmount * 0.75;
        vec3 stardust = uColorAccent * sparkle * (0.55 + uFlash * 1.2) * uSwirlAmount;

        // Studio lighting: key + rim + subsurface back-scatter
        vec3 keyDir = normalize(vec3(0.55, 0.75, 0.65));
        vec3 rimDir = normalize(vec3(-0.7, 0.35, -0.6));
        float diff = clamp(dot(N, keyDir) * 0.5 + 0.5, 0.0, 1.0);
        vec3 H = normalize(keyDir + V);
        float spec = pow(clamp(dot(N, H), 0.0, 1.0), mix(42.0, 88.0, uViscosity));
        float sss = pow(clamp(dot(V, -keyDir + N * 0.4), 0.0, 1.0), 3.0) * 0.55;
        float rim = pow(1.0 - ndv, 3.0) * (0.45 + 0.55 * clamp(dot(N, rimDir) * 0.5 + 0.5, 0.0, 1.0));

        // Glowing bright capillary meniscus right at the liquid-glass contact line
        float meniscus = smoothstep(0.09, 0.0, surfY - vLocalPos.y);
        vec3 meniscusGlow = mix(uColorGlow, vec3(1.0), 0.42) * meniscus * (0.75 + uFlash * 0.85);

        vec3 col = edgeLit * (0.52 + 0.62 * diff);
        col += uColorGlow * (sss * 0.75 + rim * 0.55) * uGlowIntensity;
        col += magicEddy * (0.65 + uGlowIntensity * 0.65);
        col += stardust * 0.9;
        col += vec3(1.0, 0.98, 0.94) * spec * 0.55;
        col += meniscusGlow;

        // Donation surge glow wave traveling upward from base
        float flashDy = (vLocalPos.y - (uYMin + (1.0 - uFlash) * 1.8)) * 2.5;
        float flashWave = exp(-(flashDy * flashDy));
        col += mix(uColorGlow, uColorAccent, 0.5) * uFlash * (0.45 + 0.95 * flashWave);

        // ── Arcane upgrade (uMagic): vortex filaments + rising sparks ─────────
        // Twisted, rising sample coordinates make the eddies climb the flask.
        if (uMagic > 0.5) {
          float tw = uTime * (0.85 + uSpin * 1.6) + vLocalPos.y * 2.2;
          float ctw = cos(tw);
          float stw = sin(tw);
          vec3 vp = vec3(
            ctw * vLocalPos.x - stw * vLocalPos.z,
            vLocalPos.y - uTime * 0.22,
            stw * vLocalPos.x + ctw * vLocalPos.z
          );

          // Ridged noise → thin bright filaments winding through the volume
          float rn1 = 1.0 - abs(gyroid(vp * 4.6));
          float filament = pow(clamp(rn1, 0.0, 1.0), 6.0);
          float rn2 = 1.0 - abs(gyroid(vp * 9.3 + vec3(0.0, uTime * 0.5, 0.0)));
          filament += pow(clamp(rn2, 0.0, 1.0), 8.0) * 0.6;
          // Filaments read strongest through the fat middle of the volume
          float coreMask = smoothstep(0.05, 0.55, ndv);
          col += mix(uColorGlow, uColorAccent, 0.5) * filament * coreMask * (0.7 + uFlash * 1.3);

          // Rising bioluminescent sparks: crisp high-frequency cells drifting up
          float cells = gyroid(vp * 14.0 + vec3(0.0, -uTime * 1.6, 0.0));
          float sparks = pow(clamp(cells, 0.0, 1.0), 14.0);
          col += uColorAccent * sparks * (0.55 + uFlash * 1.8);

          // Breathing inner glow — the potion feels alive between donations
          col += uColorGlow * (0.06 + 0.05 * sin(uTime * 1.7)) * uGlowIntensity;

          // Halo ring hugging the liquid line — the magic reads from any angle
          float halo = smoothstep(0.10, 0.0, abs(vLocalPos.y - (surfY - 0.02)));
          col += mix(uColorGlow, uColorAccent, 0.4) * halo * (0.5 + uFlash * 1.0);
        }

        // If viewing inner back-wall through the top neck, brighten subtly so liquid looks glowing inside
        if (!gl_FrontFacing) {
          col = mix(col, uColorGlow * 1.1 + uColorDeep * 0.45, 0.32);
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
  group.add(bodyMesh);

  // 2. Dynamic Meniscus Surface Cap (polar disc deformed in vertex shader using LUT!)
  const radialSegs = 24;
  const thetaSegs = 56;
  const surfGeo = new THREE.BufferGeometry();
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let ir = 0; ir <= radialSegs; ir++) {
    const rNorm = ir / radialSegs; // 0 = center, 1 = wall edge
    for (let it = 0; it <= thetaSegs; it++) {
      const a = (it / thetaSegs) * Math.PI * 2;
      positions.push(Math.cos(a) * rNorm, 0, Math.sin(a) * rNorm);
      uvs.push(rNorm, a);
    }
  }
  const stride = thetaSegs + 1;
  for (let ir = 0; ir < radialSegs; ir++) {
    for (let it = 0; it < thetaSegs; it++) {
      const a = ir * stride + it;
      const b = a + stride;
      const c = b + 1;
      const d = a + 1;
      indices.push(a, d, b);
      indices.push(d, c, b);
    }
  }
  surfGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  surfGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  surfGeo.setIndex(indices);

  const surfMat = new THREE.ShaderMaterial({
    uniforms: sharedUniforms,
    side: THREE.DoubleSide,
    transparent: false,
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uLevelY;
      uniform float uYMin;
      uniform float uYMax;
      uniform vec2 uTilt;
      uniform float uRippleAmp;
      uniform float uRipplePhase;
      uniform float uViscosity;
      uniform float uFlash;
      uniform float uSpin;
      uniform sampler2D uProfileLUT;

      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec3 vViewDir;
      varying float vRadial;
      varying float vWaveH;
      varying float vAngle;

      ${SHARED_WAVE_GLSL}

      float sampleRadius(float y) {
        float t = clamp((y - uYMin) / max(0.001, uYMax - uYMin), 0.0, 1.0);
        return texture2D(uProfileLUT, vec2(t, 0.5)).r * ${LUT_MAX_RADIUS.toFixed(2)};
      }

      void main() {
        float rNorm = uv.x;
        float angle = uv.y;
        // Arcane vortex: a donation flash twists the surface into a whirlpool
        // (differential twist — the centre spins faster than the rim); uSpin adds
        // a continuous centrifugal swirl while the flask is rotating
        float swirlA =
          uFlash * 1.35 * (1.0 - rNorm * 0.65) + uSpin * 2.2 * (1.0 - rNorm * 0.5);
        float sa = angle + swirlA;
        vec2 dir = vec2(cos(sa), sin(sa));
        vAngle = angle;

        // 2-step fixed-point solve so perimeter sits EXACTLY on the curved inner wall r(y)
        float R = sampleRadius(uLevelY);
        vec2 xz = dir * (rNorm * R);
        float y = evalLiquidSurfaceY(xz, uLevelY, uTilt, uTime, uRippleAmp, uRipplePhase, uViscosity);
        R = sampleRadius(y);
        xz = dir * (rNorm * R);
        y = evalLiquidSurfaceY(xz, uLevelY, uTilt, uTime, uRippleAmp, uRipplePhase, uViscosity);

        // Capillary upward meniscus curve right where liquid clings to glass
        float meniscusLift = pow(max(rNorm, 0.0001), 5.0) * mix(0.032, 0.048, uViscosity);
        // Centrifugal paraboloid: a spinning liquid climbs the vessel walls
        float spinRise = uSpin * 0.16 * (rNorm * rNorm - 0.25);
        vec3 localP = vec3(xz.x, y + meniscusLift + spinRise, xz.y);

        // Analytical finite-difference normal for crisp specular ripples
        float eps = 0.02;
        float yX = evalLiquidSurfaceY(xz + vec2(eps, 0.0), uLevelY, uTilt, uTime, uRippleAmp, uRipplePhase, uViscosity);
        float yZ = evalLiquidSurfaceY(xz + vec2(0.0, eps), uLevelY, uTilt, uTime, uRippleAmp, uRipplePhase, uViscosity);
        vec3 localN = normalize(vec3(y - yX, eps, y - yZ));

        vec4 wp = modelMatrix * vec4(localP, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * localN);
        vViewDir = normalize(cameraPosition - wp.xyz);
        vRadial = rNorm;
        vWaveH = y - uLevelY;

        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uGlowIntensity;
      uniform float uFlash;
      uniform float uMagic;
      uniform float uViscosity;
      uniform float uSwirlAmount;
      uniform vec3 uColorDeep;
      uniform vec3 uColorGlow;
      uniform vec3 uColorAccent;

      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec3 vViewDir;
      varying float vRadial;
      varying float vWaveH;
      varying float vAngle;

      void main() {
        vec3 N = normalize(vWorldNormal);
        if (!gl_FrontFacing) N = -N;
        vec3 V = normalize(vViewDir);
        vec3 L1 = normalize(vec3(0.55, 0.85, 0.55));
        vec3 L2 = normalize(vec3(-0.7, 0.6, -0.4));

        float ndv = clamp(abs(dot(N, V)), 0.0, 1.0);
        float fres = pow(1.0 - ndv, 3.0);

        vec3 H1 = normalize(L1 + V);
        vec3 H2 = normalize(L2 + V);
        float spec1 = pow(clamp(dot(N, H1), 0.0, 1.0), mix(64.0, 120.0, uViscosity));
        float spec2 = pow(clamp(dot(N, H2), 0.0, 1.0), 36.0);

        // Luminous top surface: slightly lighter & frothier near wall meniscus
        float foamRing = smoothstep(0.76, 1.0, vRadial);
        float swirlTex = sin(vRadial * 14.0 - uTime * 2.5 + vWorldPos.x * 6.0) * 0.5 + 0.5;
        vec3 base = mix(uColorDeep * 1.15, uColorGlow * 1.25, 0.38 + foamRing * 0.45);
        base += uColorAccent * swirlTex * uSwirlAmount * 0.25;
        base += uColorGlow * (fres * 0.65 + foamRing * 0.55) * uGlowIntensity;
        base += vec3(1.0, 0.98, 0.94) * (spec1 * 1.45 + spec2 * 0.55);
        base += mix(uColorGlow, uColorAccent, 0.45) * uFlash * 0.75;

        // ── Arcane upgrade (uMagic): rune circles + thin-film sheen ───────────
        if (uMagic > 0.5) {
          float a = vAngle;
          // Two counter-rotating rings of glyph ticks + a faint glow band between
          float ring1 = smoothstep(0.055, 0.0, abs(vRadial - 0.62) - 0.012);
          float ring2 = smoothstep(0.045, 0.0, abs(vRadial - 0.80) - 0.010);
          float ticks1 = pow(abs(sin(a * 9.0 + uTime * 0.55)), 10.0);
          float ticks2 = pow(abs(sin(a * 14.0 - uTime * 0.40)), 12.0);
          float glyphs = ring1 * ticks1 + ring2 * ticks2 * 0.8;
          float band = smoothstep(0.16, 0.0, abs(vRadial - 0.71)) * 0.30;
          vec3 runeCol = mix(uColorAccent, uColorGlow, 0.45 + 0.55 * sin(uTime * 0.8 + a * 2.0));
          base += runeCol * (glyphs * 1.5 + band) * (0.75 + uFlash * 1.2);

          // Thin-film interference sheen — an oil-slick rainbow on the meniscus
          vec3 film = 0.5 + 0.5 * cos(6.28318 * (fres * 1.8 + vec3(0.0, 0.33, 0.67)) + uTime * 0.35);
          base += film * fres * uColorGlow * 0.55;
        }

        gl_FragColor = vec4(base, 1.0);
      }
    `,
  });

  const surfaceMesh = new THREE.Mesh(surfGeo, surfMat);
  // Prevent frustum culling from hiding deformed meniscus cap
  surfaceMesh.frustumCulled = false;
  group.add(surfaceMesh);

  function setFill(level01) {
    const f = clamp(level01, 0.04, 0.97);
    const y = profile.liquidYMin + (profile.liquidYMax - profile.liquidYMin) * f;
    sharedUniforms.uLevelY.value = y;
    // Hide cap smoothly if nearly empty
    surfaceMesh.visible = f > 0.05;
    return y;
  }

  function setColors({ liquid, glow, accent }) {
    if (liquid) sharedUniforms.uColorDeep.value.set(liquid);
    if (glow) sharedUniforms.uColorGlow.value.set(glow);
    if (accent) sharedUniforms.uColorAccent.value.set(accent);
  }

  /** Arcane upgrade gate (quality-compare builds): filaments, sparks, runes, film. */
  function setMagic(on) {
    sharedUniforms.uMagic.value = on ? 1 : 0;
  }

  function update({ time, tiltX, tiltZ, rippleAmp, ripplePhase, swirlBoost = 0, flash = 0 }) {
    sharedUniforms.uTime.value = time;
    sharedUniforms.uTilt.value.set(tiltX, tiltZ);
    sharedUniforms.uRippleAmp.value = rippleAmp;
    sharedUniforms.uRipplePhase.value = ripplePhase;
    sharedUniforms.uSwirlBoost.value = swirlBoost;
    sharedUniforms.uFlash.value = flash;
  }

  function dispose() {
    bodyGeo.dispose();
    bodyMat.dispose();
    surfGeo.dispose();
    surfMat.dispose();
    lutTex.dispose();
  }

  return {
    group,
    bodyMesh,
    surfaceMesh,
    uniforms: sharedUniforms,
    setFill,
    setColors,
    setMagic,
    update,
    dispose,
  };
}
