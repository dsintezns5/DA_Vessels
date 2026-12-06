/**
 * Procedural HDR Studio Lighting & PMREM Environment.
 * Zero external `.hdr` downloads — builds high-dynamic-range studio softboxes,
 * cool/warm rim strips, and crisp specular catchlights so glass, syrup, metal,
 * and crystal look genuinely photorealistic offline on GitHub Pages.
 *
 * `options.enriched: true` adds a second ring of photographic panels (front
 * fills, razor strip catchlights, sky corners, hard sparkle). Every panel is
 * baked ONCE into the PMREM environment map at startup, so the richer lighting
 * costs zero runtime FPS — it only makes glass/metal reflections denser.
 */
export function createStudioEnvironment(THREE, renderer, options = {}) {
  const enriched = Boolean(options && options.enriched);
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x0b0e18);

  // Studio cyclorama hemisphere shell for smooth ambient gradient reflections
  const domeGeo = new THREE.SphereGeometry(24, 24, 16);
  const domeMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: {},
    vertexShader: /* glsl */ `
      varying vec3 vPos;
      void main() {
        vPos = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vPos;
      void main() {
        float h = vPos.y * 0.5 + 0.5;
        vec3 nadir = vec3(0.06, 0.07, 0.12);
        vec3 horizon = vec3(0.18, 0.21, 0.30);
        vec3 zenith = vec3(0.32, 0.38, 0.55);
        vec3 col = mix(nadir, horizon, smoothstep(0.0, 0.52, h));
        col = mix(col, zenith, smoothstep(0.50, 1.0, h));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const dome = new THREE.Mesh(domeGeo, domeMat);
  envScene.add(dome);

  const panels = [];
  function addLightPanel(w, h, colorHex, intensity, pos, lookAt = [0, 0, 0]) {
    const geo = new THREE.PlaneGeometry(w, h);
    const col = new THREE.Color(colorHex).multiplyScalar(intensity);
    const mat = new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.lookAt(lookAt[0], lookAt[1], lookAt[2]);
    envScene.add(mesh);
    panels.push(mesh);
  }

  // Primary overhead key softbox (gives lush curved top reflection on glass & apple)
  addLightPanel(9, 4.5, 0xfff8f0, 5.2, [4.5, 8.5, 6.0]);
  // Crisp vertical left studio rim strip (sculpts sleek vertical glass edge highlight!)
  addLightPanel(2.4, 13.0, 0xc7e6ff, 6.0, [-9.5, 1.5, 4.2]);
  // Warm right accent rim strip (adds gold/rose optical richness)
  addLightPanel(2.6, 11.5, 0xffd7b0, 4.8, [9.2, 0.8, -2.5]);
  // Back crown kicker light (gives translucent rim & crystal fire)
  addLightPanel(6.5, 3.0, 0xd8d2ff, 4.2, [0.0, 6.5, -8.5]);
  // Sharp small specular catchlights (makes glass sparkle like real studio photography)
  addLightPanel(1.2, 3.8, 0xffffff, 11.0, [-4.8, 4.5, 7.5]);
  addLightPanel(1.0, 2.2, 0xfff1d6, 9.0, [5.6, 3.2, 6.2]);
  // Subtle lower bounce fill so glass bottoms don't turn dark
  addLightPanel(10.0, 10.0, 0x7c8cb8, 0.9, [0, -8.0, 2.0]);

  if (enriched) {
    // ── Enriched photographic setup (opt-in via options.enriched) ─────────────
    // Baked once into the PMREM map → free at runtime. Goal: denser, more
    // "photographed" reflections — extra catchlights in glass, softer frontal
    // modelling on ceramics/velvet, cool/warm sky corners for colour richness.

    // Large frontal fills — give bodies (vase, velvet, knot) a soft frontal glow
    addLightPanel(11.0, 5.5, 0xf2f7ff, 2.4, [-6.8, 2.2, 8.6]);
    addLightPanel(11.0, 5.5, 0xfff3e2, 2.1, [7.2, 1.2, 8.2]);

    // Razor-thin back strips → the signature double catchlight in blown glass
    addLightPanel(0.8, 9.5, 0xffffff, 15.0, [-3.4, 3.6, -8.0]);
    addLightPanel(0.8, 9.5, 0xffeeda, 12.0, [3.8, 2.8, -7.6]);

    // Low frontal bounce strip — lifts vessel bases off the dark
    addLightPanel(3.2, 1.1, 0xcfe6ff, 8.0, [0, -3.6, 6.8]);

    // Cool / warm sky corners — subtle colour separation in reflections
    addLightPanel(5.5, 5.5, 0x93b8ff, 1.7, [-10.5, 5.5, -6.0]);
    addLightPanel(5.5, 5.5, 0xffbe93, 1.5, [10.5, 6.0, -5.0]);

    // Small hard sparkle from above — a crisp pinpoint glint on metal & glass rims
    addLightPanel(1.6, 1.6, 0xffffff, 18.0, [1.8, 7.5, 3.0]);
  }

  const rt = pmrem.fromScene(envScene, 0.035);
  const envMap = rt.texture;

  // Cleanup temp environment scene meshes immediately
  domeGeo.dispose();
  domeMat.dispose();
  for (const p of panels) {
    p.geometry.dispose();
    p.material.dispose();
  }
  pmrem.dispose();

  // Direct scene lights complementing the IBL reflections
  const group = new THREE.Group();

  const hemi = new THREE.HemisphereLight(0xdbe8ff, 0x262338, 0.75);
  group.add(hemi);

  const keyLight = new THREE.DirectionalLight(0xfff7ed, 2.35);
  keyLight.position.set(4.2, 6.4, 5.5);
  group.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0x9bd3ff, 1.65);
  rimLight.position.set(-5.2, 3.2, -4.0);
  group.add(rimLight);

  const warmFill = new THREE.DirectionalLight(0xffcba0, 0.75);
  warmFill.position.set(4.5, -1.8, -3.2);
  group.add(warmFill);

  // Dynamic core glow light positioned near the widget center (tinted by widget's liquid/glow color!)
  const coreLight = new THREE.PointLight(0xb580ff, 2.2, 9.0, 1.6);
  coreLight.position.set(0, -0.1, 0.85);
  group.add(coreLight);

  function setCoreLight(colorHex, intensity = 2.2) {
    coreLight.color.set(colorHex);
    coreLight.intensity = intensity;
  }

  function setStyleTuning(styleId) {
    if (styleId === 'clay') {
      keyLight.intensity = 1.65;
      rimLight.intensity = 1.1;
      hemi.intensity = 1.35;
    } else if (styleId === 'neon') {
      keyLight.intensity = 1.85;
      rimLight.intensity = 2.3;
      hemi.intensity = 0.55;
    } else if (styleId === 'toon') {
      keyLight.intensity = 2.6;
      rimLight.intensity = 1.4;
      hemi.intensity = 0.95;
    } else {
      keyLight.intensity = 2.35;
      rimLight.intensity = 1.65;
      hemi.intensity = 0.75;
    }
  }

  function dispose() {
    rt.dispose();
  }

  return {
    envMap,
    lightGroup: group,
    lights: { hemi, keyLight, rimLight, warmFill, coreLight },
    setCoreLight,
    setStyleTuning,
    dispose,
  };
}
