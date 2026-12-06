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

  // ─────────────────────────────────────────────────────────────────────────────
  // Procedural micro-detail toolkit (quality pass).
  // Heightmap (grayscale canvas) → tangent-space normal map via central
  // differences. Normal maps add surface relief at ZERO geometry cost: the
  // vertex count is untouched, only one extra texture fetch per fragment —
  // safe for the OBS FPS budget.
  // ─────────────────────────────────────────────────────────────────────────────
  function heightToNormalTexture(heightCanvas, strength = 1.0) {
    const w = heightCanvas.width;
    const h = heightCanvas.height;
    const src = heightCanvas.getContext('2d').getImageData(0, 0, w, h).data;
    const outC = makeCanvas(w, h);
    const octx = outC.getContext('2d');
    const img = octx.createImageData(w, h);
    const dst = img.data;
    const at = (x, y) => src[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        // Sobel-style cross around the centre pixel (wrapping edges keep it tileable)
        const dX =
          at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1) -
          (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1));
        const dY =
          at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1) -
          (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1));
        const nx = dX * strength;
        const ny = dY * strength;
        const inv = 1 / Math.sqrt(nx * nx + ny * ny + 1);
        const i = (y * w + x) * 4;
        dst[i] = Math.round((nx * inv * 0.5 + 0.5) * 255);
        dst[i + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
        dst[i + 2] = Math.round((inv * 0.5 + 0.5) * 255);
        dst[i + 3] = 255;
      }
    }
    octx.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(outC);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    return tex;
  }

  // Ceramic glaze: fine craquelure crackle network over a subtle orange-peel swell.
  // Kept at 256px with fairly wide grooves so the pattern survives mip downscaling
  // on small on-screen objects (fine 512px lines average out to flat grey).
  function getCrackleHeightCanvas() {
    const S = 256;
    const c = makeCanvas(S, S);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, S, S);

    // Orange peel: soft low-frequency swells
    for (let i = 0; i < 120; i++) {
      const x = hash2(i, 21.7) * S;
      const y = hash2(i, 33.1) * S;
      const r = 6 + hash2(i, 41.3) * 16;
      const up = hash2(i, 57.9) > 0.5;
      const g = ctx.createRadialGradient(x, y, 1, x, y, r);
      g.addColorStop(0, up ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)');
      g.addColorStop(1, 'rgba(128,128,128,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Craquelure: random-walk grooves with a bright shoulder on one side
    ctx.lineCap = 'round';
    for (let i = 0; i < 26; i++) {
      let x = hash2(i, 5.5) * S;
      let y = hash2(i, 9.9) * S;
      let a = hash2(i, 15.3) * Math.PI * 2;
      const steps = 6 + Math.floor(hash2(i, 25.1) * 10);
      const path = [[x, y]];
      for (let s = 0; s < steps; s++) {
        a += (hash2(i * 31 + s, 3.3) - 0.5) * 1.15;
        x += Math.cos(a) * (3 + hash2(i * 17 + s, 7.7) * 6);
        y += Math.sin(a) * (3 + hash2(i * 17 + s, 7.7) * 6);
        path.push([x, y]);
      }
      const stroke = (dx, dy, style, width) => {
        ctx.strokeStyle = style;
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.moveTo(path[0][0] + dx, path[0][1] + dy);
        for (let p = 1; p < path.length; p++) ctx.lineTo(path[p][0] + dx, path[p][1] + dy);
        ctx.stroke();
      };
      stroke(1, 1, 'rgba(240,240,240,0.40)', 2.4); // shoulder catch
      stroke(0, 0, 'rgba(30,30,30,0.78)', 2.8); // groove
    }
    return c;
  }

  // Fabric weave: alternating over-under threads → periodic relief for velvet/cloth
  function getWeaveHeightCanvas(cell = 16) {
    const c = makeCanvas(256, 256);
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(256, 256);
    const d = img.data;
    for (let y = 0; y < 256; y++) {
      for (let x = 0; x < 256; x++) {
        const cx = Math.floor(x / cell);
        const cy = Math.floor(y / cell);
        const fx = (x % cell) / cell;
        const fy = (y % cell) / cell;
        const horizOnTop = (cx + cy) % 2 === 0;
        const across = horizOnTop ? fy : fx;
        const along = horizOnTop ? fx : fy;
        const h = Math.sin(across * Math.PI) * (0.6 + 0.4 * Math.sin(along * Math.PI));
        const v = Math.round(80 + h * 120);
        const i = (y * 256 + x) * 4;
        d[i] = d[i + 1] = d[i + 2] = v;
        d[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return c;
  }

  // Brushed metal: fine directional streaks that pair with material anisotropy
  // so the stretched highlight runs along the brush direction
  function getBrushedHeightCanvas() {
    const c = makeCanvas(256, 256);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 1100; i++) {
      const y = hash2(i, 2.9) * 256;
      const x0 = hash2(i, 6.1) * 256;
      const len = 18 + hash2(i, 8.8) * 130;
      const light = hash2(i, 12.4) > 0.5;
      ctx.strokeStyle = light ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.09)';
      ctx.lineWidth = 0.6 + hash2(i, 16.2) * 1.3;
      ctx.beginPath();
      ctx.moveTo(x0 - len / 2, y);
      ctx.lineTo(x0 + len / 2, y);
      ctx.stroke();
    }
    return c;
  }

  function getCrackleNormalTexture() {
    return getOrMakeTexture('crackleNormal', () => {
      const t = heightToNormalTexture(getCrackleHeightCanvas(), 2.4);
      t.repeat.set(1.3, 1.3);
      return t;
    });
  }

  function getWeaveNormalTexture() {
    return getOrMakeTexture('weaveNormal', () => {
      const t = heightToNormalTexture(getWeaveHeightCanvas(), 1.6);
      t.repeat.set(7, 7);
      return t;
    });
  }

  function getBrushedBumpTexture() {
    return getOrMakeTexture('brushedBump', () => {
      const t = new THREE.CanvasTexture(getBrushedHeightCanvas());
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(3, 1);
      return t;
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

  // ── Quality-pass material factories ─────────────────────────────────────────
  // All three upgrade surface realism WITHOUT extra geometry or particles:
  // one more specular/normal evaluation per fragment at most.

  /**
   * Brushed brass with a stretched anisotropic highlight (MeshPhysicalMaterial
   * .anisotropy, Three r155+). The highlight elongates along the tangent frame
   * and sweeps differently from an isotropic metal while rotating — the classic
   * "machined brass" read. Pair with the fine brushed bump for micro-streaks.
   */
  function createAnisotropicBrassMaterial(tint = '#e6b85c', roughness = 0.3) {
    return new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(tint),
      metalness: 1.0,
      roughness,
      anisotropy: 0.9,
      anisotropyRotation: 0.0,
      bumpMap: getBrushedBumpTexture(),
      bumpScale: 0.012,
      envMapIntensity: 1.65,
    });
  }

  /**
   * Velvet / fabric: physical sheen lobe (retro-reflective fibre glow at grazing
   * angles) + a fine woven normal relief. Sheen is what sells "fabric" vs plain
   * matte — the rim of the object lights up in a lighter tint of the base colour.
   */
  function createVelvetMaterial(colorHex = '#7c3aed') {
    const base = new THREE.Color(colorHex);
    return new THREE.MeshPhysicalMaterial({
      color: base,
      roughness: 0.94,
      metalness: 0.0,
      sheen: 1.0,
      sheenRoughness: 0.38,
      sheenColor: base.clone().lerp(new THREE.Color('#ffffff'), 0.55),
      normalMap: getWeaveNormalTexture(),
      normalScale: new THREE.Vector2(0.5, 0.5),
      envMapIntensity: 0.85,
    });
  }

  /**
   * Glazed ceramic: smooth clearcoat over a craquelure crackle normal map —
   * the hairline glaze network of real pottery, visible only as light moves.
   */
  function createGlazedCeramicMaterial(colorHex = '#f1e9dc') {
    return new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(colorHex),
      roughness: 0.34,
      metalness: 0.0,
      clearcoat: 0.55,
      clearcoatRoughness: 0.24,
      normalMap: getCrackleNormalTexture(),
      normalScale: new THREE.Vector2(0.62, 0.62),
      envMapIntensity: 1.2,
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
    createAnisotropicBrassMaterial,
    createVelvetMaterial,
    createGlazedCeramicMaterial,
    dispose,
  };
}
