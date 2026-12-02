/**
 * PBR Material Factory + Procedural Canvas Textures.
 * Everything is generated procedurally in-memory — zero external PNG/HDR requests.
 */

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function hash2(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

let glassMaterialSeq = 0;

export function createMaterialLibrary(THREE) {
  const cache = new Map();

  function getOrMakeTexture(key, builder) {
    if (cache.has(key)) return cache.get(key);
    const tex = builder();
    cache.set(key, tex);
    return tex;
  }

  // Soft Gaussian bokeh disc for sparks, bubbles, glow motes
  function getBokehTexture() {
    return getOrMakeTexture('bokeh', () => {
      const c = makeCanvas(128, 128);
      const ctx = c.getContext('2d');
      const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
      g.addColorStop(0.0, 'rgba(255,255,255,1.0)');
      g.addColorStop(0.28, 'rgba(255,255,255,0.85)');
      g.addColorStop(0.6, 'rgba(255,255,255,0.28)');
      g.addColorStop(1.0, 'rgba(255,255,255,0.0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 128, 128);
      const tex = new THREE.CanvasTexture(c);
      tex.needsUpdate = true;
      return tex;
    });
  }

  // Glossy hollow bubble sprite with top-left specular crescent
  function getBubbleTexture() {
    return getOrMakeTexture('bubble', () => {
      const c = makeCanvas(128, 128);
      const ctx = c.getContext('2d');
      const g = ctx.createRadialGradient(64, 64, 28, 64, 64, 58);
      g.addColorStop(0.0, 'rgba(255,255,255,0.12)');
      g.addColorStop(0.68, 'rgba(255,255,255,0.38)');
      g.addColorStop(0.88, 'rgba(255,255,255,0.92)');
      g.addColorStop(1.0, 'rgba(255,255,255,0.0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(64, 64, 58, 0, Math.PI * 2);
      ctx.fill();

      // Specular crescent highlight
      ctx.fillStyle = 'rgba(255,255,255,0.95)';
      ctx.beginPath();
      ctx.ellipse(46, 44, 13, 7, -0.7, 0, Math.PI * 2);
      ctx.fill();

      const tex = new THREE.CanvasTexture(c);
      tex.needsUpdate = true;
      return tex;
    });
  }

  // Crisp 4-pointed star sparkle sprite
  function getStarTexture() {
    return getOrMakeTexture('star', () => {
      const c = makeCanvas(128, 128);
      const ctx = c.getContext('2d');
      ctx.translate(64, 64);

      // Soft halo
      const halo = ctx.createRadialGradient(0, 0, 2, 0, 0, 56);
      halo.addColorStop(0, 'rgba(255,255,255,0.95)');
      halo.addColorStop(0.35, 'rgba(255,255,255,0.35)');
      halo.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = halo;
      ctx.fillRect(-64, -64, 128, 128);

      // 4 crisp diamond rays
      ctx.fillStyle = 'rgba(255,255,255,0.98)';
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.moveTo(0, -56);
        ctx.lineTo(7, -7);
        ctx.lineTo(0, 0);
        ctx.lineTo(-7, -7);
        ctx.closePath();
        ctx.fill();
        ctx.rotate(Math.PI / 2);
      }

      const tex = new THREE.CanvasTexture(c);
      tex.needsUpdate = true;
      return tex;
    });
  }

  // 6-pointed crystalline snowflake sprite
  function getSnowflakeTexture() {
    return getOrMakeTexture('snowflake', () => {
      const c = makeCanvas(128, 128);
      const ctx = c.getContext('2d');
      ctx.translate(64, 64);
      ctx.strokeStyle = 'rgba(255,255,255,0.95)';
      ctx.lineCap = 'round';
      for (let i = 0; i < 6; i++) {
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, -48);
        ctx.stroke();

        ctx.lineWidth = 3;
        for (const d of [-22, -35]) {
          ctx.beginPath();
          ctx.moveTo(0, d);
          ctx.lineTo(-10, d - 9);
          ctx.moveTo(0, d);
          ctx.lineTo(10, d - 9);
          ctx.stroke();
        }
        ctx.rotate(Math.PI / 3);
      }
      const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, 22);
      glow.addColorStop(0, 'rgba(255,255,255,0.95)');
      glow.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, 0, 22, 0, Math.PI * 2);
      ctx.fill();

      const tex = new THREE.CanvasTexture(c);
      tex.needsUpdate = true;
      return tex;
    });
  }

  // Procedural porous cork texture (color + bump)
  function getCorkTextures() {
    return getOrMakeTexture('cork', () => {
      const colC = makeCanvas(256, 256);
      const bumpC = makeCanvas(256, 256);
      const cCtx = colC.getContext('2d');
      const bCtx = bumpC.getContext('2d');

      cCtx.fillStyle = '#a8764a';
      cCtx.fillRect(0, 0, 256, 256);
      bCtx.fillStyle = '#909090';
      bCtx.fillRect(0, 0, 256, 256);

      for (let i = 0; i < 950; i++) {
        const x = hash2(i, 1.3) * 256;
        const y = hash2(i, 4.7) * 256;
        const rx = 2 + hash2(i, 9.1) * 8;
        const ry = 1.5 + hash2(i, 13.7) * 5;
        const dark = hash2(i, 19.2) > 0.45;
        cCtx.fillStyle = dark ? 'rgba(84,48,24,0.34)' : 'rgba(218,169,118,0.28)';
        cCtx.beginPath();
        cCtx.ellipse(x, y, rx, ry, hash2(i, 2.2) * Math.PI, 0, Math.PI * 2);
        cCtx.fill();

        bCtx.fillStyle = dark ? 'rgba(30,30,30,0.45)' : 'rgba(220,220,220,0.32)';
        bCtx.beginPath();
        bCtx.ellipse(x, y, rx, ry, hash2(i, 2.2) * Math.PI, 0, Math.PI * 2);
        bCtx.fill();
      }

      const map = new THREE.CanvasTexture(colC);
      map.colorSpace = THREE.SRGBColorSpace;
      map.wrapS = map.wrapT = THREE.RepeatWrapping;
      const bumpMap = new THREE.CanvasTexture(bumpC);
      bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
      return { map, bumpMap };
    });
  }

  // Procedural warm wood grain texture
  function getWoodTextures() {
    return getOrMakeTexture('wood', () => {
      const colC = makeCanvas(256, 256);
      const bumpC = makeCanvas(256, 256);
      const cCtx = colC.getContext('2d');
      const bCtx = bumpC.getContext('2d');

      for (let y = 0; y < 256; y++) {
        for (let x = 0; x < 256; x += 2) {
          const v =
            Math.sin((x * 0.14) + Math.sin(y * 0.04) * 3.2) * 0.5 +
            Math.sin(x * 0.35 + y * 0.02) * 0.25 +
            0.5;
          const g = Math.max(0, Math.min(1, v));
          const r = Math.round(92 + g * 82);
          const gr = Math.round(56 + g * 52);
          const b = Math.round(28 + g * 28);
          cCtx.fillStyle = `rgb(${r},${gr},${b})`;
          cCtx.fillRect(x, y, 2, 1);

          const bv = Math.round(95 + g * 120);
          bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
          bCtx.fillRect(x, y, 2, 1);
        }
      }

      const map = new THREE.CanvasTexture(colC);
      map.colorSpace = THREE.SRGBColorSpace;
      map.wrapS = map.wrapT = THREE.RepeatWrapping;
      const bumpMap = new THREE.CanvasTexture(bumpC);
      bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
      return { map, bumpMap };
    });
  }

  // Procedural micro-hammered metallic bump/roughness map
  function getHammeredBumpTexture() {
    return getOrMakeTexture('hammered', () => {
      const c = makeCanvas(256, 256);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#808080';
      ctx.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 420; i++) {
        const x = hash2(i, 3.1) * 256;
        const y = hash2(i, 7.9) * 256;
        const r = 4 + hash2(i, 11.4) * 14;
        const g = ctx.createRadialGradient(x, y, 1, x, y, r);
        g.addColorStop(0, 'rgba(30,30,30,0.22)');
        g.addColorStop(0.7, 'rgba(180,180,180,0.16)');
        g.addColorStop(1, 'rgba(128,128,128,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      const tex = new THREE.CanvasTexture(c);
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(3, 3);
      return tex;
    });
  }

  /**
   * Optical crystal glass material engineered specifically for transparent OBS overlays:
   * - Real physical transmission, IOR refraction, clearcoat, dispersion & iridescence
   * - Custom onBeforeCompile Fresnel + specular alpha floor so empty glass regions show
   *   gorgeous luminous rim reflections and glossy studio highlights over transparent OBS scenes!
   */
  // Accepts a single options object: `{ color, transmission, ... }`.
  // Also tolerates the legacy `(colorHex, options)` shape that used to slip into widget
  // code — with the object-only signature that call silently dropped every option
  // (the hex landed in `color`, the options object was ignored), so glass looked
  // identical no matter what the widget asked for. Better to support both than to let
  // the next widget repeat the mistake.
  function createOpticalGlassMaterial(optsOrColor = {}, maybeOpts = null) {
    const options =
      typeof optsOrColor === 'string'
        ? { color: optsOrColor, ...(maybeOpts || {}) }
        : optsOrColor || {};
    return buildOpticalGlassMaterial(options);
  }

  function buildOpticalGlassMaterial({
    color = '#e6f5ff',
    attenuationColor = '#ffffff',
    attenuationDistance = 2.8,
    transmission = 0.94,
    ior = 1.5,
    thickness = 0.42,
    roughness = 0.045,
    clearcoat = 1.0,
    clearcoatRoughness = 0.03,
    iridescence = 0.22,
    dispersion = 0.18,
    envMapIntensity = 1.75,
    fresnelAlpha = 0.62,
    baseAlpha = 0.14,
  } = {}) {
    const mat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(color),
      transmission,
      ior,
      thickness,
      roughness,
      metalness: 0.0,
      clearcoat,
      clearcoatRoughness,
      iridescence,
      iridescenceIOR: 1.35,
      dispersion,
      attenuationColor: new THREE.Color(attenuationColor),
      attenuationDistance,
      envMapIntensity,
      transparent: false,
      side: THREE.FrontSide,
    });

    mat.userData.glassAlphaUniforms = {
      uFresnelAlpha: { value: fresnelAlpha },
      uBaseAlpha: { value: baseAlpha },
    };

    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uFresnelAlpha = mat.userData.glassAlphaUniforms.uFresnelAlpha;
      shader.uniforms.uBaseAlpha = mat.userData.glassAlphaUniforms.uBaseAlpha;

      shader.fragmentShader =
        `uniform float uFresnelAlpha;\nuniform float uBaseAlpha;\n` + shader.fragmentShader;

      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        /* glsl */ `
        #ifdef OPAQUE
        diffuseColor.a = 1.0;
        #endif
        #ifdef USE_TRANSMISSION
        diffuseColor.a *= material.transmissionAlpha;
        float _nv = clamp(abs(dot(normalize(normal), normalize(vViewPosition))), 0.0, 1.0);
        float _fres = pow(1.0 - _nv, 2.75);
        float _specVis = clamp(max(totalSpecular.r, max(totalSpecular.g, totalSpecular.b)) * 0.72, 0.0, 0.94);
        float _glassMinA = clamp(uBaseAlpha + _fres * uFresnelAlpha + _specVis, 0.0, 1.0);
        diffuseColor.a = max(diffuseColor.a, _glassMinA);
        // Subtle glowing Fresnel edge tint so clear glass silhouettes read crisply in OBS
        outgoingLight += diffuseColor.rgb * _fres * 0.22;
        #endif
        gl_FragColor = vec4( outgoingLight, diffuseColor.a );
        `
      );
    };
    // The cache key must be unique per created material: the shader body is identical for
    // every glass, but the uniform OBJECTS are per instance (each material owns its own
    // uFresnelAlpha / uBaseAlpha values). Three.js keys programs by this string, so a
    // single shared key makes material #2 silently reuse material #1's program while its
    // own uniforms are never uploaded — glass would all take the first widget's alpha.
    mat.customProgramCacheKey = () => `da-optical-glass-v1:${++glassMaterialSeq}`;
    return mat;
  }

  function createCorkMaterial() {
    const { map, bumpMap } = getCorkTextures();
    return new THREE.MeshStandardMaterial({
      map,
      bumpMap,
      bumpScale: 0.035,
      roughness: 0.88,
      metalness: 0.02,
    });
  }

  function createWoodMaterial(tint = '#9c6639', roughness = 0.52) {
    const { map, bumpMap } = getWoodTextures();
    return new THREE.MeshStandardMaterial({
      color: new THREE.Color(tint),
      map,
      bumpMap,
      bumpScale: 0.022,
      roughness,
      metalness: 0.04,
    });
  }

  function createBrassMaterial(tint = '#e6b85c', roughness = 0.24) {
    return new THREE.MeshStandardMaterial({
      color: new THREE.Color(tint),
      bumpMap: getHammeredBumpTexture(),
      bumpScale: 0.014,
      metalness: 0.92,
      roughness,
      envMapIntensity: 1.5,
    });
  }

  function createCastIronMaterial(tint = '#272a34') {
    return new THREE.MeshStandardMaterial({
      color: new THREE.Color(tint),
      bumpMap: getHammeredBumpTexture(),
      bumpScale: 0.045,
      metalness: 0.78,
      roughness: 0.56,
      envMapIntensity: 1.25,
    });
  }

  function createWaxMaterial(colorHex = '#b91c1c') {
    return new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(colorHex),
      roughness: 0.34,
      metalness: 0.0,
      clearcoat: 0.55,
      clearcoatRoughness: 0.25,
      sheen: 0.35,
    });
  }

  function dispose() {
    for (const val of cache.values()) {
      if (val && typeof val.dispose === 'function') val.dispose();
      else if (val && typeof val === 'object') {
        if (val.map) val.map.dispose();
        if (val.bumpMap) val.bumpMap.dispose();
      }
    }
    cache.clear();
  }

  return {
    getBokehTexture,
    getBubbleTexture,
    getStarTexture,
    getSnowflakeTexture,
    getCorkTextures,
    getWoodTextures,
    getHammeredBumpTexture,
    createOpticalGlassMaterial,
    createCorkMaterial,
    createWoodMaterial,
    createBrassMaterial,
    createCastIronMaterial,
    createWaxMaterial,
    dispose,
  };
}
