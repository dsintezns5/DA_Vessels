/**
 * Animated procedural caustics plane (Tier A quality pass).
 *
 * A physically correct caustics pass would need photon mapping or a depth-aware
 * projection — far too expensive for an OBS overlay. This is the cheap cinematic
 * cheat used by real-time demos: an additive plane under the vessel carrying a
 * layered interference pattern that reads as light focused through glass and
 * liquid. Colored by the widget palette and pulsing with the donation flash, it
 * sells "the potion casts light on the table" for ~zero GPU cost.
 *
 * Alpha is written as 0 on purpose: the plane uses CustomBlending (src=ONE,
 * dst=ONE on RGB; srcAlpha=ZERO on alpha) so RGB accumulates into the HDR
 * scene target while the alpha channel stays clean — the engine's
 * alpha-preserving composite keeps the OBS background transparent (same idea
 * as the additive spark particles, minus their alpha-side effect).
 */
export function createCausticsPlane(THREE, { size = 6.0, y = -1.54 } = {}) {
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    // Pure additive on RGB while leaving the alpha channel untouched:
    // AdditiveBlending would multiply src by srcAlpha (=0 here) and vanish.
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
    uniforms: {
      uTime: { value: 0 },
      uFlash: { value: 0 },
      uSpin: { value: 0 },
      uIntensity: { value: 1.0 },
      uColorA: { value: new THREE.Color('#d8b4fe') },
      uColorB: { value: new THREE.Color('#ffd166') },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uFlash;
      uniform float uSpin;
      uniform float uIntensity;
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      varying vec2 vUv;

      // Layered interference pattern — the classic focused-light caustics look
      float caustic(vec2 uv, float t) {
        vec2 p = mod(uv * 6.28318, 6.28318) - 250.0;
        vec2 i = p;
        float c = 1.0;
        float inten = 0.0045;
        for (int n = 0; n < 3; n++) {
          float tt = t * (1.0 - (3.5 / float(n + 1)));
          i = p + vec2(cos(tt - i.x) + sin(tt + i.y), sin(tt - i.y) + cos(tt + i.x));
          c += 1.0 / length(vec2(p.x / (sin(i.x + tt) / inten), p.y / (cos(i.y + tt) / inten)));
        }
        c /= 3.0;
        c = 1.17 - pow(c, 1.4);
        return clamp(pow(abs(c), 7.0), 0.0, 2.0);
      }

      void main() {
        vec2 uv = vUv - 0.5;
        // Radial falloff: the light pool is brightest directly under the vessel
        float fall = smoothstep(0.5, 0.06, length(uv * vec2(1.0, 1.25)));
        float t = uTime * 0.55;
        float c1 = caustic(vUv * 1.15 + vec2(uSpin * 0.02, -t * 0.05), t);
        float c2 = caustic(vUv * 2.30 - vec2(t * 0.03, uSpin * 0.015), t * 1.3 + 7.0);
        float pattern = c1 * 0.75 + c2 * 0.45;
        vec3 col = mix(uColorA, uColorB, 0.35 + 0.30 * sin(uTime * 0.7)) * pattern;
        col *= fall * uIntensity * (0.8 + uFlash * 1.5);
        gl_FragColor = vec4(col, 0.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size * 0.82), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = y;
  mesh.renderOrder = 2;
  mesh.frustumCulled = false;

  function setColors({ liquid, glow, accent } = {}) {
    if (glow || liquid) mat.uniforms.uColorA.value.set(glow || liquid);
    if (accent) mat.uniforms.uColorB.value.set(accent);
  }

  function update(time, flash = 0, spin = 0) {
    mat.uniforms.uTime.value = time;
    mat.uniforms.uFlash.value = flash;
    mat.uniforms.uSpin.value = spin;
  }

  function dispose() {
    mesh.geometry.dispose();
    mat.dispose();
  }

  return { mesh, setColors, update, dispose };
}