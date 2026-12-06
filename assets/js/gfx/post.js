import { STYLE_MAP } from '../core/config.js';
import { clamp } from '../core/format.js';

/**
 * Alpha-Preserving HDR Post-Processing Pipeline + 6 Artistic Render Styles.
 *
 * Unlike Three.js's built-in UnrealBloomPass (which destroys background alpha and
 * renders a solid black box in OBS), this pipeline preserves 100% clean premultiplied
 * transparency across:
 *   • MSAA HalfFloat scene render target
 *   • Soft-knee HDR bright-pass
 *   • 3-level separable Gaussian blur pyramid (½, ¼, ⅛)
 *   • 6 artistic render modes: cinematic, pixel, toon, ps1, neon, clay
 *   • ACES Filmic tonemapping + exact alpha preservation: outA = effA + bloomA * (1 - effA)
 */
export function createPostPipeline(THREE, renderer, quality) {
  const isWebGL2 = renderer.capabilities.isWebGL2;
  const hasHalfFloat =
    isWebGL2 ||
    renderer.extensions.has('EXT_color_buffer_half_float') ||
    renderer.extensions.has('OES_texture_half_float_linear');
  const rtType = hasHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType;
  const maxSamples = isWebGL2 ? Math.min(quality.samples || 0, renderer.capabilities.maxSamples || 4) : 0;

  let width = 512;
  let height = 512;
  let bloomLevels = quality.bloomLevels || 3;
  let flavorOn = false;

  function makeRT(w, h, samples = 0) {
    return new THREE.WebGLRenderTarget(Math.max(2, w), Math.max(2, h), {
      type: rtType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: samples >= 0,
      stencilBuffer: false,
      samples,
    });
  }

  function makeBloomRT(w, h) {
    return new THREE.WebGLRenderTarget(Math.max(2, w), Math.max(2, h), {
      type: rtType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
    });
  }

  let sceneRT = makeRT(width, height, maxSamples);
  let brightRT = makeBloomRT(width >> 1, height >> 1);
  let blurA = [
    makeBloomRT(width >> 1, height >> 1),
    makeBloomRT(width >> 2, height >> 2),
    makeBloomRT(width >> 3, height >> 3),
  ];
  let blurB = [
    makeBloomRT(width >> 1, height >> 1),
    makeBloomRT(width >> 2, height >> 2),
    makeBloomRT(width >> 3, height >> 3),
  ];

  const quadScene = new THREE.Scene();
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quadGeo = new THREE.PlaneGeometry(2, 2);

  const FULLSCREEN_VERT = /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = vec4(position.xy, 0.0, 1.0);
    }
  `;

  // Pass 1: Soft-knee HDR bright-pass
  const brightMat = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tScene: { value: null },
      uThreshold: { value: 0.72 },
      uKnee: { value: 0.45 },
    },
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: /* glsl */ `
      uniform sampler2D tScene;
      uniform float uThreshold;
      uniform float uKnee;
      varying vec2 vUv;

      void main() {
        vec4 s = texture2D(tScene, vUv);
        vec3 c = max(vec3(0.0), s.rgb);
        float br = max(c.r, max(c.g, c.b));
        float soft = clamp(br - uThreshold + uKnee, 0.0, 2.0 * uKnee);
        soft = (soft * soft) / max(0.0001, 4.0 * uKnee);
        float contrib = max(soft, br - uThreshold) / max(br, 0.0001);
        vec3 bright = c * clamp(contrib, 0.0, 2.5);
        gl_FragColor = vec4(bright, s.a);
      }
    `,
  });

  // Pass 2: Separable 9-tap Gaussian blur
  const blurMat = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tInput: { value: null },
      uDirection: { value: new THREE.Vector2(1, 0) },
      uTexelSize: { value: new THREE.Vector2(1 / 256, 1 / 256) },
    },
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: /* glsl */ `
      uniform sampler2D tInput;
      uniform vec2 uDirection;
      uniform vec2 uTexelSize;
      varying vec2 vUv;

      void main() {
        vec2 off = uDirection * uTexelSize;
        vec4 sum = texture2D(tInput, vUv) * 0.22702703;
        sum += texture2D(tInput, vUv + off * 1.38461538) * 0.31621622;
        sum += texture2D(tInput, vUv - off * 1.38461538) * 0.31621622;
        sum += texture2D(tInput, vUv + off * 3.23076923) * 0.07027027;
        sum += texture2D(tInput, vUv - off * 3.23076923) * 0.07027027;
        gl_FragColor = sum;
      }
    `,
  });

  // Pass 3: Final Alpha-Preserving HDR Style & Composite Shader
  const compositeMat = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    transparent: false,
    uniforms: {
      tScene: { value: null },
      tBloom0: { value: null },
      tBloom1: { value: null },
      tBloom2: { value: null },
      uUseBloom2: { value: 1.0 },
      uResolution: { value: new THREE.Vector2(512, 512) },
      uStyleMode: { value: 0 }, // 0=cinematic, 1=pixel, 2=toon, 3=ps1, 4=neon, 5=clay
      uBloomStrength: { value: 0.78 },
      uPixelScale: { value: 6.0 },
      uOutline: { value: 0.48 },
      uDither: { value: 0.42 },
      uTime: { value: 0.0 },
      uExposure: { value: 1.06 },
      uOpacity: { value: 1.0 },
      // Tier A flavor pass (quality-compare builds): per-style vignette/grain/
      // chromatic aberration + FSR-style sharpen when resolution is scaled down
      uVignette: { value: 0.0 },
      uGrain: { value: 0.0 },
      uChroma: { value: 0.0 },
      uSharpen: { value: 0.0 },
      // Diorama bokeh (enhanced pass): tilt-shift CoC — a sharp band across the
      // widget's centre, spiral-blur falling off towards the top/bottom edges.
      // Gives the "glass display case miniature" look for ~12 extra taps.
      uDof: { value: 0.0 },
    },
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: /* glsl */ `
      uniform sampler2D tScene;
      uniform sampler2D tBloom0;
      uniform sampler2D tBloom1;
      uniform sampler2D tBloom2;
      uniform float uUseBloom2;
      uniform vec2 uResolution;
      uniform int uStyleMode;
      uniform float uBloomStrength;
      uniform float uPixelScale;
      uniform float uOutline;
      uniform float uDither;
      uniform float uTime;
      uniform float uExposure;
      uniform float uOpacity;
      uniform float uVignette;
      uniform float uGrain;
      uniform float uChroma;
      uniform float uSharpen;
      uniform float uDof;

      varying vec2 vUv;

      float luma(vec3 c) {
        return dot(c, vec3(0.2126, 0.7152, 0.0722));
      }

      vec3 acesFilmic(vec3 x) {
        const float a = 2.51;
        const float b = 0.03;
        const float c = 2.43;
        const float d = 0.59;
        const float e = 0.14;
        return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
      }

      vec3 linearToSRGB(vec3 c) {
        return pow(max(c, vec3(0.00001)), vec3(1.0 / 2.2));
      }

      // 4x4 Bayer ordered dithering threshold in [-0.5, 0.5]
      float bayer4(vec2 p) {
        int x = int(mod(floor(p.x), 4.0));
        int y = int(mod(floor(p.y), 4.0));
        int idx = y * 4 + x;
        float m = 0.0;
        if (idx == 0) m = 0.0;   else if (idx == 1) m = 8.0;  else if (idx == 2) m = 2.0;  else if (idx == 3) m = 10.0;
        else if (idx == 4) m = 12.0; else if (idx == 5) m = 4.0; else if (idx == 6) m = 14.0; else if (idx == 7) m = 6.0;
        else if (idx == 8) m = 3.0;  else if (idx == 9) m = 11.0; else if (idx == 10) m = 1.0; else if (idx == 11) m = 9.0;
        else if (idx == 12) m = 15.0; else if (idx == 13) m = 7.0; else if (idx == 14) m = 13.0; else m = 5.0;
        return (m + 0.5) / 16.0 - 0.5;
      }

      vec3 sampleBloom(vec2 uv) {
        vec3 b = texture2D(tBloom0, uv).rgb * 0.52 + texture2D(tBloom1, uv).rgb * 0.34;
        if (uUseBloom2 > 0.5) {
          b += texture2D(tBloom2, uv).rgb * 0.24;
        }
        return max(vec3(0.0), b);
      }

      float sobelEdge(vec2 uv, vec2 stepPx) {
        vec4 cL = texture2D(tScene, uv - vec2(stepPx.x, 0.0));
        vec4 cR = texture2D(tScene, uv + vec2(stepPx.x, 0.0));
        vec4 cD = texture2D(tScene, uv - vec2(0.0, stepPx.y));
        vec4 cU = texture2D(tScene, uv + vec2(0.0, stepPx.y));
        float gx = abs(luma(cR.rgb) - luma(cL.rgb)) + abs(cR.a - cL.a) * 1.45;
        float gy = abs(luma(cU.rgb) - luma(cD.rgb)) + abs(cU.a - cD.a) * 1.45;
        return clamp(sqrt(gx * gx + gy * gy), 0.0, 1.0);
      }

      // Tilt-shift diorama bokeh. The scene RT stores premultiplied RGBA, so a
      // plain weighted average of neighbours is halo-free and the alpha stays
      // composited correctly. 13 taps on a golden-angle spiral, radius driven
      // by the vertical distance from the sharp focus band at uv.y ~ 0.52.
      vec4 sampleSceneDOF(vec2 uv) {
        vec4 c0 = texture2D(tScene, uv);
        if (uDof < 0.02) return c0;
        float d = abs(uv.y - 0.52);
        float coc = smoothstep(0.12, 0.5, d) * uDof;
        if (coc < 0.03) return c0;
        float radius = coc * 9.0 * (uResolution.y / 900.0);
        vec4 sum = c0;
        float wsum = 1.0;
        for (int i = 1; i <= 12; i++) {
          float fi = float(i);
          float r = sqrt(fi / 12.0) * radius;
          float a = fi * 2.39996323; // golden angle
          vec2 off = vec2(cos(a), sin(a)) * r / uResolution;
          sum += texture2D(tScene, uv + off);
          wsum += 1.0;
        }
        return sum / wsum;
      }

      void main() {
        vec2 uv = vUv;
        vec2 pxCoord = vUv * uResolution;

        // Quantize UV grid for Pixel Art (1) and Retro PS1 (3), resolution-independent
        float resScale = max(1.0, min(uResolution.x, uResolution.y) / 420.0);
        float cellSize = 1.0;
        if (uStyleMode == 1) {
          cellSize = max(2.0, floor(uPixelScale * resScale));
          vec2 grid = floor(pxCoord / cellSize) + 0.5;
          uv = (grid * cellSize) / uResolution;
        } else if (uStyleMode == 3) {
          cellSize = max(2.0, floor(uPixelScale * 0.55 * resScale));
          vec2 grid = floor(pxCoord / cellSize) + 0.5;
          uv = (grid * cellSize) / uResolution;
        }

        vec4 scene = sampleSceneDOF(uv);
        vec3 bloom = sampleBloom(uv);

        // Tier A flavor: chromatic aberration (RGB split from screen centre)
        if (uChroma > 0.001) {
          vec2 cdir = (uv - 0.5) * uChroma * 0.012;
          scene.r = texture2D(tScene, uv + cdir).r;
          scene.b = texture2D(tScene, uv - cdir).b;
        }
        // FSR-style unsharp mask: recovers crispness when the scene was rendered
        // below native resolution (dynamic quality scaling on weak stream PCs)
        if (uSharpen > 0.001) {
          vec2 tx = 1.0 / uResolution;
          vec3 bl = texture2D(tScene, uv - vec2(tx.x, 0.0)).rgb;
          bl += texture2D(tScene, uv + vec2(tx.x, 0.0)).rgb;
          bl += texture2D(tScene, uv - vec2(0.0, tx.y)).rgb;
          bl += texture2D(tScene, uv + vec2(0.0, tx.y)).rgb;
          scene.rgb = max(vec3(0.0), scene.rgb + (scene.rgb - bl * 0.25) * uSharpen);
        }

        // Style-specific bloom & chromatic boost
        float bloomMult = uBloomStrength;
        if (uStyleMode == 4) {
          // Neon: lush cyber bloom + subtle RGB chromatic fringe
          bloomMult = uBloomStrength * 1.65 + 0.25;
          vec2 shift = (uv - 0.5) * 0.008;
          vec3 chromaBloom = vec3(
            sampleBloom(uv + shift).r,
            bloom.g,
            sampleBloom(uv - shift).b
          );
          bloom = mix(bloom, chromaBloom, 0.65);
        } else if (uStyleMode == 5) {
          // Clay: soft dreamy minimal bloom
          bloomMult = uBloomStrength * 0.35;
        } else if (uStyleMode == 2) {
          // Toon: crisp restrained bloom
          bloomMult = uBloomStrength * 0.45;
        } else if (uStyleMode == 1) {
          // Pixel: tight pixelated glow
          bloomMult = uBloomStrength * 0.55;
        }

        vec3 bloomContrib = bloom * bloomMult;

        // Effective object alpha (also captures purely additive sparks where a == 0 but rgb > 0)
        float maxSceneRGB = max(scene.r, max(scene.g, scene.b));
        float effA = clamp(max(scene.a, min(maxSceneRGB * 0.75, 0.96)), 0.0, 1.0);

        // Alpha contribution of HDR bloom glow over transparent OBS background
        float bloomPeak = max(luma(bloomContrib), max(bloomContrib.r, max(bloomContrib.g, bloomContrib.b)) * 0.65);
        float bloomAlpha = clamp(bloomPeak * 0.85, 0.0, 1.0);

        // Porter-Duff 'over' preserves crystal-clear transparent background!
        float outA = clamp(effA + bloomAlpha * (1.0 - effA), 0.0, 1.0);

        // Pixel-art crisp cutout alpha threshold for clean 16-bit sprites
        if (uStyleMode == 1) {
          float bayerA = bayer4(floor(pxCoord / cellSize)) * 0.22 * uDither;
          outA = smoothstep(0.16, 0.32, outA + bayerA);
        }

        if (outA < 0.003) {
          gl_FragColor = vec4(0.0);
          return;
        }

        // Un-premultiply linear HDR radiance cleanly
        vec3 hdr = max(vec3(0.0), scene.rgb) + bloomContrib;
        vec3 linearStraight = hdr / max(outA, 0.015);
        linearStraight *= uExposure;

        vec3 srgb;
        if (uStyleMode == 5) {
          // Clay: softer roll-off & cozy warm matte pastel curve
          vec3 soft = linearStraight / (vec3(1.0) + linearStraight * 0.82);
          srgb = linearToSRGB(soft);
          float g = luma(srgb);
          srgb = mix(vec3(g), srgb, 0.84) * vec3(1.03, 1.0, 0.96);
          srgb = mix(srgb, smoothstep(0.0, 1.0, srgb), 0.35);
        } else {
          srgb = linearToSRGB(acesFilmic(linearStraight));
        }

        // Style-specific artistic transforms in sRGB space
        if (uStyleMode == 1) {
          // PIXEL ART: Bayer ordered dithering + 8/16-bit color quantization + crisp dark ink outline
          vec2 pixIdx = floor(pxCoord / cellSize);
          float dither = bayer4(pixIdx) * (0.14 * uDither);
          float levels = 7.0;
          srgb = floor(clamp(srgb + dither, 0.0, 1.0) * levels + 0.5) / levels;

          // Boost saturation slightly for vibrant pixel art
          float g = luma(srgb);
          srgb = clamp(mix(vec3(g), srgb, 1.18), 0.0, 1.0);

          if (uOutline > 0.01) {
            float edge = sobelEdge(uv, vec2(cellSize) / uResolution);
            float ink = smoothstep(0.32, 0.62, edge) * uOutline;
            srgb = mix(srgb, vec3(0.06, 0.04, 0.11), ink);
            outA = clamp(max(outA, ink * 0.95), 0.0, 1.0);
          }
        } else if (uStyleMode == 2) {
          // TOON / ANIME: Smooth cel-shading luminance bands + ink silhouette outline
          float L = luma(srgb);
          float bands = 4.0;
          float steppedL = (floor(L * bands) + smoothstep(0.35, 0.65, fract(L * bands))) / bands;
          vec3 cel = srgb * (steppedL / max(L, 0.001));
          // Slight vibrant anime saturation lift
          float cg = luma(cel);
          srgb = clamp(mix(vec3(cg), cel, 1.24), 0.0, 1.0);

          if (uOutline > 0.01) {
            float edge = sobelEdge(uv, vec2(1.4) / uResolution);
            float ink = smoothstep(0.24, 0.52, edge) * uOutline;
            srgb = mix(srgb, vec3(0.07, 0.05, 0.12), ink);
            outA = clamp(max(outA, ink * 0.95), 0.0, 1.0);
          }
        } else if (uStyleMode == 3) {
          // RETRO PS1: 5-bit RGB truncation + ordered dithering + subtle object-only scanline
          vec2 pixIdx = floor(pxCoord / cellSize);
          float dither = bayer4(pixIdx) * (0.09 * uDither);
          srgb = floor(clamp(srgb + dither, 0.0, 1.0) * 18.0 + 0.5) / 18.0;
          float scan = 0.93 + 0.07 * sin(pxCoord.y * 1.57);
          srgb *= mix(1.0, scan, 0.55);
        } else if (uStyleMode == 4) {
          // NEON: punchy cyber contrast + electric saturation
          float g = luma(srgb);
          srgb = clamp(mix(vec3(g), srgb, 1.32), 0.0, 1.0);
          srgb = pow(max(srgb, vec3(0.0001)), vec3(0.94));
        }

        // Tier A flavor: per-style vignette + animated film grain
        if (uVignette > 0.001) {
          float vig = smoothstep(1.15, 0.40, length(vUv - 0.5) * 1.55);
          srgb *= mix(1.0, vig, uVignette);
        }
        if (uGrain > 0.001) {
          float g = fract(sin(dot(vUv * uResolution + vec2(uTime * 61.7, uTime * 45.3),
            vec2(12.9898, 78.233))) * 43758.5453);
          srgb += (g - 0.5) * uGrain;
        }

        outA *= uOpacity;
        // Output premultiplied sRGB for halo-free compositing in Chrome and OBS CEF
        gl_FragColor = vec4(srgb * outA, outA);
      }
    `,
  });

  const quadMesh = new THREE.Mesh(quadGeo, brightMat);
  quadScene.add(quadMesh);

  function setSize(w, h) {
    width = Math.max(2, Math.floor(w));
    height = Math.max(2, Math.floor(h));
    sceneRT.setSize(width, height);
    brightRT.setSize(Math.max(2, width >> 1), Math.max(2, height >> 1));
    for (let i = 0; i < 3; i++) {
      const div = 1 << (i + 1);
      const bw = Math.max(2, width / div);
      const bh = Math.max(2, height / div);
      blurA[i].setSize(Math.floor(bw), Math.floor(bh));
      blurB[i].setSize(Math.floor(bw), Math.floor(bh));
    }
    compositeMat.uniforms.uResolution.value.set(width, height);
  }

  function applyQuality(q) {
    bloomLevels = q.bloomLevels || 3;
    compositeMat.uniforms.uUseBloom2.value = bloomLevels >= 3 ? 1.0 : 0.0;
    const targetSamples = isWebGL2 ? Math.min(q.samples || 0, renderer.capabilities.maxSamples || 4) : 0;
    if (sceneRT.samples !== targetSamples) {
      sceneRT.dispose();
      sceneRT = makeRT(width, height, targetSamples);
    }
  }

  let lastCfg = null;
  let dofOn = false;

  function applyDofUniform(styleId) {
    // Retro pixel/PS1 styles already quantise hard — a strong bokeh on top only
    // muddies them, so the miniature blur is dialled way down there.
    let amt = 0.85;
    if (styleId === 'pixel' || styleId === 'ps1') amt = 0.4;
    else if (styleId === 'toon' || styleId === 'clay') amt = 0.65;
    compositeMat.uniforms.uDof.value = dofOn ? amt : 0.0;
  }

  function applyConfig(cfg) {
    lastCfg = cfg;
    const styleObj = STYLE_MAP[cfg.style] || STYLE_MAP.cinematic;
    compositeMat.uniforms.uStyleMode.value = styleObj.modeIndex;
    compositeMat.uniforms.uBloomStrength.value = clamp(cfg.fx.bloom, 0, 2);
    compositeMat.uniforms.uPixelScale.value = clamp(cfg.fx.pixelScale, 2, 16);
    compositeMat.uniforms.uOutline.value = clamp(cfg.fx.outline, 0, 1);
    compositeMat.uniforms.uDither.value = clamp(cfg.fx.dither, 0, 1);

    // Tier A flavor amounts are per-style and only live while the quality-compare
    // "enhanced" flag is on, so the base look stays pixel-identical to today.
    const f = flavorOn ? 1 : 0;
    let vig = 0.12;
    let grain = 0.0;
    let chroma = 0.0;
    if (styleObj.id === 'neon') {
      vig = 0.30;
      grain = 0.045;
      chroma = 0.55;
    } else if (styleObj.id === 'ps1') {
      vig = 0.22;
      grain = 0.09;
      chroma = 0.10;
    } else if (styleObj.id === 'cinematic') {
      vig = 0.20;
      grain = 0.028;
      chroma = 0.08;
    }
    compositeMat.uniforms.uVignette.value = vig * f;
    compositeMat.uniforms.uGrain.value = grain * f;
    compositeMat.uniforms.uChroma.value = chroma * f;
    applyDofUniform(styleObj.id);
  }

  function setFlavor(on) {
    flavorOn = Boolean(on);
    if (lastCfg) applyConfig(lastCfg);
  }

  /** Diorama bokeh switch — inert until the enhanced pass turns it on. */
  function setDof(on) {
    dofOn = Boolean(on);
    if (lastCfg) applyDofUniform((STYLE_MAP[lastCfg.style] || STYLE_MAP.cinematic).id);
  }

  function setSharpen(v) {
    compositeMat.uniforms.uSharpen.value = clamp(v, 0, 0.5);
  }

  function setOpacity(a) {
    compositeMat.uniforms.uOpacity.value = clamp(a, 0, 1);
  }

  function render(scene, camera, time) {
    // 1. Render 3D scene into MSAA HDR target with completely transparent clear color
    renderer.setRenderTarget(sceneRT);
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, true, true);
    renderer.render(scene, camera);

    // 2. Bright-pass into ½-res RT
    quadMesh.material = brightMat;
    brightMat.uniforms.tScene.value = sceneRT.texture;
    renderer.setRenderTarget(brightRT);
    renderer.render(quadScene, quadCam);

    // 3. Separable Gaussian blur pyramid (½, ¼, ⅛)
    quadMesh.material = blurMat;
    let srcTex = brightRT.texture;
    const levels = Math.min(bloomLevels, 3);
    for (let i = 0; i < levels; i++) {
      const rtA = blurA[i];
      const rtB = blurB[i];
      blurMat.uniforms.uTexelSize.value.set(1 / rtA.width, 1 / rtA.height);

      // Horizontal blur
      blurMat.uniforms.tInput.value = srcTex;
      blurMat.uniforms.uDirection.value.set(1, 0);
      renderer.setRenderTarget(rtA);
      renderer.render(quadScene, quadCam);

      // Vertical blur
      blurMat.uniforms.tInput.value = rtA.texture;
      blurMat.uniforms.uDirection.value.set(0, 1);
      renderer.setRenderTarget(rtB);
      renderer.render(quadScene, quadCam);

      srcTex = rtB.texture;
    }

    // 4. Final Style + Tonemap + Alpha-Preserving Composite directly to canvas
    quadMesh.material = compositeMat;
    compositeMat.uniforms.tScene.value = sceneRT.texture;
    compositeMat.uniforms.tBloom0.value = blurB[0].texture;
    compositeMat.uniforms.tBloom1.value = blurB[1].texture;
    compositeMat.uniforms.tBloom2.value = blurB[2].texture;
    compositeMat.uniforms.uTime.value = time;

    renderer.setRenderTarget(null);
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, false, false);
    renderer.render(quadScene, quadCam);
  }

  function dispose() {
    sceneRT.dispose();
    brightRT.dispose();
    for (let i = 0; i < 3; i++) {
      blurA[i].dispose();
      blurB[i].dispose();
    }
    quadGeo.dispose();
    brightMat.dispose();
    blurMat.dispose();
    compositeMat.dispose();
  }

  return {
    setSize,
    applyQuality,
    applyConfig,
    setOpacity,
    setFlavor,
    setDof,
    setSharpen,
    render,
    dispose,
  };
}
