import { clamp } from '../core/format.js';

/**
 * Reusable GPU Point-Sprite Particle System with additive or soft-alpha glow,
 * per-particle size, color, life, and velocity — powers bubbles, fire sparks,
 * snowglobe flakes, cloud star-rain, hourglass sand, steam, and slime/potion splashes.
 */
export function createParticleField(THREE, {
  maxCount = 160,
  texture,
  baseSize = 18,
  additive = true,
  depthWrite = false,
  renderOrder = 10,
} = {}) {
  const positions = new Float32Array(maxCount * 3);
  const colors = new Float32Array(maxCount * 3);
  const sizes = new Float32Array(maxCount);
  const alphas = new Float32Array(maxCount);

  const vel = new Float32Array(maxCount * 3);
  const life = new Float32Array(maxCount);
  const maxLife = new Float32Array(maxCount);
  const seed = new Float32Array(maxCount);

  for (let i = 0; i < maxCount; i++) {
    positions[i * 3 + 1] = -999;
    life[i] = 0;
    maxLife[i] = 1;
    seed[i] = Math.random() * Math.PI * 2;
  }

  const geometry = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  const colAttr = new THREE.BufferAttribute(colors, 3);
  const sizeAttr = new THREE.BufferAttribute(sizes, 1);
  const alphaAttr = new THREE.BufferAttribute(alphas, 1);

  posAttr.setUsage(THREE.DynamicDrawUsage);
  colAttr.setUsage(THREE.DynamicDrawUsage);
  sizeAttr.setUsage(THREE.DynamicDrawUsage);
  alphaAttr.setUsage(THREE.DynamicDrawUsage);

  geometry.setAttribute('position', posAttr);
  geometry.setAttribute('aColor', colAttr);
  geometry.setAttribute('aSize', sizeAttr);
  geometry.setAttribute('aAlpha', alphaAttr);

  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: {
      uMap: { value: texture },
      uBaseSize: { value: baseSize },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aAlpha;
      uniform float uBaseSize;
      uniform float uPixelRatio;
      varying vec3 vColor;
      varying float vAlpha;

      void main() {
        vColor = aColor;
        vAlpha = aAlpha;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        float dist = max(0.5, -mvPosition.z);
        gl_PointSize = clamp(aSize * uBaseSize * uPixelRatio * (3.2 / dist), 1.0, 96.0);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      varying vec3 vColor;
      varying float vAlpha;

      void main() {
        if (vAlpha <= 0.005) discard;
        vec4 tex = texture2D(uMap, gl_PointCoord);
        float a = tex.a * vAlpha;
        if (a <= 0.005) discard;
        gl_FragColor = vec4(vColor * tex.rgb, a);
      }
    `,
  });

  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = renderOrder;

  let cursor = 0;

  function spawn({
    x = 0,
    y = 0,
    z = 0,
    vx = 0,
    vy = 0,
    vz = 0,
    size = 1,
    ttl = 1.6,
    color = [1, 1, 1],
    alpha = 1,
  }) {
    // Pick next dead slot, or overwrite ring cursor
    let idx = -1;
    for (let k = 0; k < maxCount; k++) {
      const i = (cursor + k) % maxCount;
      if (life[i] <= 0) {
        idx = i;
        break;
      }
    }
    if (idx === -1) idx = cursor;
    cursor = (idx + 1) % maxCount;

    const i3 = idx * 3;
    positions[i3] = x;
    positions[i3 + 1] = y;
    positions[i3 + 2] = z;
    vel[i3] = vx;
    vel[i3 + 1] = vy;
    vel[i3 + 2] = vz;
    colors[i3] = color[0];
    colors[i3 + 1] = color[1];
    colors[i3 + 2] = color[2];
    sizes[idx] = size;
    alphas[idx] = alpha;
    life[idx] = ttl;
    maxLife[idx] = Math.max(0.05, ttl);
  }

  function step(dt, updater) {
    const h = Math.min(dt, 0.05);
    for (let i = 0; i < maxCount; i++) {
      if (life[i] <= 0) {
        alphas[i] = 0;
        continue;
      }
      life[i] -= h;
      if (life[i] <= 0) {
        alphas[i] = 0;
        positions[i * 3 + 1] = -999;
        continue;
      }
      const age01 = 1.0 - clamp(life[i] / maxLife[i], 0, 1);
      const i3 = i * 3;
      if (updater) {
        updater(i, i3, h, age01, positions, vel, sizes, alphas, seed);
      } else {
        positions[i3] += vel[i3] * h;
        positions[i3 + 1] += vel[i3 + 1] * h;
        positions[i3 + 2] += vel[i3 + 2] * h;
        alphas[i] = Math.sin(age01 * Math.PI);
      }
    }
    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
    sizeAttr.needsUpdate = true;
    alphaAttr.needsUpdate = true;
  }

  function setPixelRatio(pr) {
    material.uniforms.uPixelRatio.value = pr;
  }

  function dispose() {
    geometry.dispose();
    material.dispose();
  }

  return {
    points,
    spawn,
    step,
    setPixelRatio,
    dispose,
    maxCount,
  };
}
