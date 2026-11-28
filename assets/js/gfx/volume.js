/**
 * True 3D Volumetric Raymarching Shaders (WebGL2 compatible, Premultiplied HDR Alpha!).
 *
 * 1. `createFlameVolumeMaterial`:
 *    Raymarches an animated 3D FBM turbulent flame volume with helical updraft,
 *    physical blackbody + palette-tinted plasma temperature gradient, incandescent core,
 *    and silky wisp dissipation over transparent OBS scenes.
 *
 * 2. `createCloudVolumeMaterial`:
 *    Raymarches a sculptural billowing cumulus cloud with secondary light-march
 *    self-shadowing (Beer-Lambert transmittance) + Henyey-Greenstein silver-lining
 *    forward scattering + donation rainbow/aurora inner glow pulse!
 */

const NOISE_3D_GLSL = /* glsl */ `
float hash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

float noise3D(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);

  float n000 = hash31(i + vec3(0.0, 0.0, 0.0));
  float n100 = hash31(i + vec3(1.0, 0.0, 0.0));
  float n010 = hash31(i + vec3(0.0, 1.0, 0.0));
  float n110 = hash31(i + vec3(1.0, 1.0, 0.0));
  float n001 = hash31(i + vec3(0.0, 0.0, 1.0));
  float n101 = hash31(i + vec3(1.0, 0.0, 1.0));
  float n011 = hash31(i + vec3(0.0, 1.0, 1.0));
  float n111 = hash31(i + vec3(1.0, 1.0, 1.0));

  float nx00 = mix(n000, n100, f.x);
  float nx10 = mix(n010, n110, f.x);
  float nx01 = mix(n001, n101, f.x);
  float nx11 = mix(n011, n111, f.x);
  float nxy0 = mix(nx00, nx10, f.y);
  float nxy1 = mix(nx01, nx11, f.y);
  return mix(nxy0, nxy1, f.z);
}

float fbm3D(vec3 p) {
  float v = 0.0;
  float a = 0.52;
  for (int i = 0; i < 4; i++) {
    v += a * noise3D(p);
    p = p * 2.03 + vec3(17.1, 31.7, 11.3);
    a *= 0.5;
  }
  return v;
}

// Interleaved Gradient Noise to remove raymarching banding cleanly even at low step counts
float ign(vec2 fragCoord) {
  return fract(52.9829189 * fract(dot(fragCoord, vec2(0.06711056, 0.00583715))));
}

vec2 intersectBox(vec3 ro, vec3 rd, vec3 boxMin, vec3 boxMax) {
  vec3 invD = 1.0 / (rd + vec3(1e-6));
  vec3 t0 = (boxMin - ro) * invD;
  vec3 t1 = (boxMax - ro) * invD;
  vec3 tmin = min(t0, t1);
  vec3 tmax = max(t0, t1);
  float tNear = max(max(tmin.x, tmin.y), tmin.z);
  float tFar = min(min(tmax.x, tmax.y), tmax.z);
  return vec2(max(tNear, 0.0), tFar);
}
`;

export function createFlameVolumeMaterial(THREE, {
  coreColor = '#fff7d6',
  midColor = '#f97316',
  tipColor = '#dc2626',
  steps = 36,
} = {}) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: {
      uTime: { value: 0 },
      uSteps: { value: steps },
      uIntensity: { value: 1.0 },
      uHeight: { value: 0.72 },
      uTurbulence: { value: 0.75 },
      uBurst: { value: 0.0 },
      uColorCore: { value: new THREE.Color(coreColor) },
      uColorMid: { value: new THREE.Color(midColor) },
      uColorTip: { value: new THREE.Color(tipColor) },
      uInvModel: { value: new THREE.Matrix4() },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform int uSteps;
      uniform float uIntensity;
      uniform float uHeight;
      uniform float uTurbulence;
      uniform float uBurst;
      uniform vec3 uColorCore;
      uniform vec3 uColorMid;
      uniform vec3 uColorTip;
      uniform mat4 uInvModel;

      varying vec3 vWorldPos;

      ${NOISE_3D_GLSL}

      // Evaluates flame density & temperature at local box coordinate p ∈ [-1, 1]^3
      vec2 sampleFlame(vec3 p) {
        // Height h ∈ [0, 1] from bottom to top of volume
        float h = (p.y + 1.0) * 0.5;
        float flameTop = clamp(0.55 + uHeight * 0.36 + uBurst * 0.16, 0.35, 1.0);
        if (h < 0.01 || h > flameTop) return vec2(0.0);

        float hn = h / flameTop;
        // Helical rising advection
        float speed = 2.6 + uBurst * 1.8;
        float twist = hn * 2.4 - uTime * 1.1;
        float ct = cos(twist), st = sin(twist);
        vec3 q = p;
        q.xz = mat2(ct, -st, st, ct) * q.xz;

        // Lateral flicker & turbulent curls increase with height
        vec3 nPos = q * vec3(2.3, 1.75, 2.3) + vec3(0.0, -uTime * speed, 0.0);
        float n1 = fbm3D(nPos);
        float n2 = noise3D(q * 5.2 + vec3(uTime * 1.4, -uTime * speed * 1.65, -uTime * 0.9));

        vec2 sway = vec2(n1 - 0.5, n2 - 0.5) * (0.28 + hn * 0.58) * uTurbulence;
        float radial = length(p.xz + sway);

        // Teardrop flame envelope: wide glowing belly at bottom, tapering into dancing tongues
        float radius = mix(0.52, 0.04, pow(max(hn, 0.0001), 0.78)) * (1.0 + sin(hn * 3.14159) * 0.25) * (1.0 + uBurst * 0.22);
        float shape = 1.0 - smoothstep(radius * 0.18, radius, radial);

        // Carve animated licking flame tongues
        float tongues = smoothstep(0.24, 0.82, n1 * 0.72 + n2 * 0.38 - hn * 0.26);
        float baseFade = smoothstep(0.0, 0.14, hn) * (1.0 - smoothstep(0.72, 1.0, hn));
        float density = shape * tongues * baseFade * (1.35 + uBurst * 0.75);

        // Temperature is hottest in the inner lower core, cooling toward outer licking tips
        float coreDist = length(vec3(p.xz * 1.45, (hn - 0.24) * 1.55));
        float temp = clamp((1.0 - coreDist * 0.95) * 0.75 + (1.0 - hn) * 0.45 + n2 * 0.25 + uBurst * 0.28, 0.0, 1.35);

        return vec2(density, temp);
      }

      void main() {
        vec3 ro = (uInvModel * vec4(cameraPosition, 1.0)).xyz;
        vec3 target = (uInvModel * vec4(vWorldPos, 1.0)).xyz;
        vec3 rd = normalize(target - ro);

        vec2 hit = intersectBox(ro, rd, vec3(-1.0), vec3(1.0));
        if (hit.y <= hit.x) discard;

        int steps = int(clamp(float(uSteps), 14.0, 48.0));
        float marchLen = hit.y - hit.x;
        float stepSize = marchLen / float(steps);
        float jitter = ign(gl_FragCoord.xy) * stepSize;

        vec3 accumRGB = vec3(0.0);
        float transmittance = 1.0;

        for (int i = 0; i < 48; i++) {
          if (i >= steps) break;
          float t = hit.x + float(i) * stepSize + jitter;
          if (t > hit.y) break;

          vec3 p = ro + rd * t;
          vec2 ft = sampleFlame(p);
          float d = ft.x;
          float temp = ft.y;

          if (d > 0.008) {
            // Blackbody-inspired gradient tinted with user palette
            vec3 cTip = uColorTip * 1.1;
            vec3 cMid = uColorMid * 2.1;
            vec3 cHot = mix(uColorCore, vec3(1.0, 0.98, 0.92), 0.55) * 3.4;

            vec3 flameCol = mix(cTip, cMid, smoothstep(0.22, 0.62, temp));
            flameCol = mix(flameCol, cHot, smoothstep(0.62, 1.05, temp));

            // Extra plasma blue-white brilliance at burst peak
            flameCol += vec3(0.65, 0.85, 1.0) * smoothstep(1.05, 1.35, temp) * uBurst * 1.6;

            float alphaStep = 1.0 - exp(-d * stepSize * 3.2);
            accumRGB += transmittance * flameCol * alphaStep * (1.1 + uIntensity * 0.55);
            transmittance *= (1.0 - alphaStep * 0.82);
            if (transmittance < 0.015) break;
          }
        }

        float outAlpha = clamp(1.0 - transmittance, 0.0, 1.0);
        // Ensure smooth visual emission alpha for soft fiery edges
        float energyA = clamp(max(accumRGB.r, max(accumRGB.g, accumRGB.b)) * 0.65, 0.0, 1.0);
        outAlpha = clamp(max(outAlpha, energyA), 0.0, 1.0);
        if (outAlpha < 0.004) discard;

        // Output premultiplied HDR color directly
        gl_FragColor = vec4(accumRGB, outAlpha);
      }
    `,
  });
}

export function createCloudVolumeMaterial(THREE, {
  tintColor = '#f4f8ff',
  shadowColor = '#7c8db8',
  glowColor = '#fde68a',
  accentColor = '#f472b6',
  steps = 36,
} = {}) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: {
      uTime: { value: 0 },
      uSteps: { value: steps },
      uFluffiness: { value: 0.78 },
      uPuff: { value: 0.0 },
      uRainbow: { value: 0.0 },
      uFill: { value: 0.55 },
      uColorLit: { value: new THREE.Color(tintColor) },
      uColorShadow: { value: new THREE.Color(shadowColor) },
      uColorGlow: { value: new THREE.Color(glowColor) },
      uColorAccent: { value: new THREE.Color(accentColor) },
      uInvModel: { value: new THREE.Matrix4() },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform int uSteps;
      uniform float uFluffiness;
      uniform float uPuff;
      uniform float uRainbow;
      uniform float uFill;
      uniform vec3 uColorLit;
      uniform vec3 uColorShadow;
      uniform vec3 uColorGlow;
      uniform vec3 uColorAccent;
      uniform mat4 uInvModel;

      varying vec3 vWorldPos;

      ${NOISE_3D_GLSL}

      // Smooth polynomial min for organic billowy cumulus lobes
      float smin(float a, float b, float k) {
        float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
        return mix(b, a, h) - k * h * (1.0 - h);
      }

      float sampleCloudDensity(vec3 p) {
        // Gentle expansion from puff spring & fill level
        float sc = 1.0 / (0.86 + uFill * 0.2 + uPuff * 0.16);
        vec3 q = p * sc;

        // Sculpted cumulus silhouette: broad soft flat-ish belly + 5 billowing crown puffs
        float d = length((q - vec3(0.0, -0.05, 0.0)) * vec3(0.88, 1.12, 1.0)) - 0.54;
        d = smin(d, length(q - vec3(-0.46, -0.14, 0.06)) - 0.36, 0.24);
        d = smin(d, length(q - vec3(0.48, -0.12, -0.04)) - 0.38, 0.24);
        d = smin(d, length(q - vec3(-0.20, 0.24, 0.08)) - 0.37, 0.24);
        d = smin(d, length(q - vec3(0.24, 0.20, -0.08)) - 0.34, 0.24);
        d = smin(d, length(q - vec3(0.02, 0.34, 0.0)) - 0.30, 0.22);

        // Flatten bottom slightly like a classic dreamy sky cloud
        float flatBottom = smoothstep(-0.56, -0.18, q.y);

        // Multi-octave billowy 3D FBM erosion for genuinely fluffy cotton-candy edges
        vec3 drift = vec3(uTime * 0.18, uTime * 0.06, -uTime * 0.11);
        float n = fbm3D(q * 2.65 + drift);
        float detail = noise3D(q * 6.4 - drift * 1.7);

        float fluff = (n * 0.72 + detail * 0.28 - 0.44) * (0.42 + uFluffiness * 0.34);
        float sdf = d - fluff;

        float dens = smoothstep(0.14, -0.22, sdf) * flatBottom;
        return dens * (1.35 + uFluffiness * 0.65);
      }

      // Henyey-Greenstein phase function for luminous backlit silver lining
      float hgPhase(float cosTheta, float g) {
        float g2 = g * g;
        return (1.0 - g2) / (4.0 * 3.14159 * pow(max(0.05, 1.0 + g2 - 2.0 * g * cosTheta), 1.5));
      }

      void main() {
        vec3 ro = (uInvModel * vec4(cameraPosition, 1.0)).xyz;
        vec3 target = (uInvModel * vec4(vWorldPos, 1.0)).xyz;
        vec3 rd = normalize(target - ro);

        vec2 hit = intersectBox(ro, rd, vec3(-1.05, -0.78, -0.82), vec3(1.05, 0.82, 0.82));
        if (hit.y <= hit.x) discard;

        int steps = int(clamp(float(uSteps), 16.0, 48.0));
        float stepSize = (hit.y - hit.x) / float(steps);
        float jitter = ign(gl_FragCoord.xy) * stepSize;

        vec3 sunDir = normalize(vec3(0.55, 0.78, 0.38));
        float cosTheta = dot(rd, sunDir);
        float phase = mix(hgPhase(cosTheta, 0.55), hgPhase(cosTheta, -0.22), 0.35) * 2.4 + 0.55;

        vec3 accumRGB = vec3(0.0);
        float transmittance = 1.0;

        for (int i = 0; i < 48; i++) {
          if (i >= steps) break;
          float t = hit.x + float(i) * stepSize + jitter;
          if (t > hit.y) break;

          vec3 p = ro + rd * t;
          float d = sampleCloudDensity(p);

          if (d > 0.01) {
            // Secondary light-march (4 steps toward sun) for true volumetric self-shadowing!
            float lightDepth = 0.0;
            for (int j = 1; j <= 4; j++) {
              vec3 lp = p + sunDir * (float(j) * 0.14);
              lightDepth += sampleCloudDensity(lp) * 0.14;
            }
            float lightTrans = exp(-lightDepth * 2.65);
            // Powder sugar multi-scatter brightening
            float powder = 1.0 - exp(-d * 2.2);
            float litFactor = clamp(lightTrans * (0.45 + 0.55 * powder) * phase, 0.0, 1.6);

            // Soft sky bounce from top & tinted pastel belly shadow from below
            float heightGrad = clamp((p.y + 0.55) / 1.15, 0.0, 1.0);
            vec3 ambient = mix(uColorShadow * 0.78, uColorLit * 0.92, heightGrad);
            vec3 sunLight = mix(uColorLit, uColorGlow, 0.25) * 1.45;
            vec3 sampleCol = mix(ambient, sunLight, clamp(litFactor, 0.0, 1.0));

            // Silver-lining bright edge highlight
            sampleCol += uColorLit * pow(lightTrans, 2.0) * 0.38;

            // Donation rainbow/aurora inner luminescence
            if (uRainbow > 0.005) {
              float band = p.x * 2.6 + p.y * 1.8 + uTime * 2.4;
              vec3 aurora = 0.55 + 0.45 * cos(band + vec3(0.0, 2.094, 4.188));
              vec3 glowTint = mix(aurora, uColorAccent, 0.35);
              sampleCol += glowTint * uRainbow * (0.65 + 0.85 * (1.0 - lightTrans));
            }

            float sigma = d * stepSize * 3.4;
            float alphaStep = 1.0 - exp(-sigma);
            accumRGB += transmittance * sampleCol * alphaStep;
            transmittance *= (1.0 - alphaStep);
            if (transmittance < 0.015) break;
          }
        }

        float outAlpha = clamp(1.0 - transmittance, 0.0, 1.0);
        if (outAlpha < 0.004) discard;

        // Output premultiplied HDR linear color
        gl_FragColor = vec4(accumRGB, outAlpha);
      }
    `,
  });
}
