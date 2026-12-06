/**
 * Show spotlight beams (action FX for number/sign widgets).
 *
 * Volumetric-style additive light shafts that sweep in different directions
 * while a donation "show" is running — the fixtures themselves are deliberately
 * NOT drawn, only the light beams, like a concert rig blasting from behind.
 *
 * Alpha-clean by construction: CustomBlending accumulates RGB additively into
 * the HDR scene target while the alpha channel stays untouched (srcAlpha=ZERO),
 * so the engine's alpha-preserving composite keeps the OBS background
 * transparent — same trick as gfx/caustics.js.
 */
export function createShowBeams(THREE, { count = 7, length = 5.5, spread = 0.17 } = {}) {
  const group = new THREE.Group();

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
    uniforms: {
      uEnergy: { value: 0 },
      uTime: { value: 0 },
      uColorA: { value: new THREE.Color('#ffd166') },
      uColorB: { value: new THREE.Color('#38bdf8') },
    },
    vertexShader: /* glsl */ `
      varying float vShaft;
      varying vec3 vNormalW;
      varying vec3 vViewDirW;
      void main() {
        // -position.y / length: 0 at the (invisible) source, 1 at the far end
        vShaft = clamp(-position.y / ${length.toFixed(2)}, 0.0, 1.0);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vViewDirW = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uEnergy;
      uniform float uTime;
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      varying float vShaft;
      varying vec3 vNormalW;
      varying vec3 vViewDirW;
      void main() {
        // Bright at the source, soft at the far end
        float along = pow(1.0 - vShaft, 1.55);
        // Grazing-angle rim makes the shaft read as a volume, not a solid cone
        float rim = pow(1.0 - abs(dot(normalize(vNormalW), normalize(vViewDirW))), 1.25);
        // Moving-head flicker so the rig feels alive
        float flick = 0.85 + 0.15 * sin(uTime * 9.0 + vShaft * 30.0);
        vec3 col = mix(uColorA, uColorB, vShaft);
        float a = along * (0.30 + rim * 0.9) * flick * uEnergy;
        gl_FragColor = vec4(col * a, 0.0);
      }
    `,
  });

  const geo = new THREE.CylinderGeometry(0.02, length * spread, length, 20, 1, true);
  geo.translate(0, -length / 2, 0); // source apex at the group origin, shaft along -Y

  // Fan of directions radiating up/back/side — a stage-rig spread
  const dirs = [
    [-0.55, 0.75, -0.35],
    [-0.25, 0.92, -0.45],
    [0.05, 0.98, -0.4],
    [0.35, 0.85, -0.35],
    [0.62, 0.68, -0.3],
    [-0.85, 0.42, -0.4],
    [0.88, 0.48, -0.35],
  ].slice(0, count);

  const down = new THREE.Vector3(0, -1, 0);
  const beams = [];
  for (let i = 0; i < dirs.length; i++) {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 5;
    group.add(mesh);
    beams.push({
      mesh,
      base: new THREE.Vector3(dirs[i][0], dirs[i][1], dirs[i][2]).normalize(),
      axis: new THREE.Vector3(Math.sin(i * 2.1), 0.2, Math.cos(i * 1.7)).normalize(),
      speed: 0.7 + (i % 3) * 0.35,
      phase: i * 1.31,
      amp: 0.22 + (i % 4) * 0.07,
    });
  }

  const q = new THREE.Quaternion();
  const d = new THREE.Vector3();

  function update(dt, energy, time) {
    mat.uniforms.uEnergy.value = energy;
    mat.uniforms.uTime.value = time;
    group.visible = energy > 0.01;
    if (!group.visible) return;
    for (const b of beams) {
      const ang = Math.sin(time * b.speed + b.phase) * b.amp;
      q.setFromAxisAngle(b.axis, ang);
      d.copy(b.base).applyQuaternion(q);
      b.mesh.quaternion.setFromUnitVectors(down, d);
    }
  }

  function setColors(glowHex, accentHex) {
    if (glowHex) mat.uniforms.uColorA.value.set(glowHex);
    if (accentHex) mat.uniforms.uColorB.value.set(accentHex);
  }

  function dispose() {
    geo.dispose();
    mat.dispose();
  }

  return { group, update, setColors, dispose };
}