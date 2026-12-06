/**
 * Fresnel rim-glow rig (enhanced quality pass).
 *
 * The single cheapest "this looks premium" trick in real-time 3D: surfaces seen
 * at a grazing angle get a glowing edge, which separates the widget silhouette
 * from busy game footage behind it in OBS and makes glass read as glass.
 *
 * Implementation: onBeforeCompile injection into the standard/physical
 * fragment shaders at <emissivemap_fragment> — a few ALU ops per pixel, no
 * extra passes, no render targets. The rim uses the view-space `normal`
 * variable (already defined at the injection point by <normal_fragment_begin>)
 * instead of the vNormal varying, because vNormal does not exist for
 * FLAT_SHADED materials.
 *
 * Alpha-clean by construction: the rim only ADDS to totalEmissiveRadiance of
 * opaque/transmissive surfaces, so it flows through the existing bloom and
 * alpha-preserving composite untouched.
 *
 * Gating: materials are injected lazily the first time the enhanced pass turns
 * on; base sessions never touch their shaders. Toggling enhanced off only
 * zeroes the per-material strength uniform (no recompile needed).
 */
export function createRimRig(THREE) {
  // Shared across every injected material — one Color update recolours the rig.
  const uRimColor = { value: new THREE.Color('#ffffff') };
  const uRimPower = { value: 3.0 };

  const strengths = new Set(); // per-material { value, base }
  const injected = new WeakSet(); // materials that already carry the injection
  let enabled = false;

  function inject(m) {
    if (!m || injected.has(m)) return;
    if (m.isShaderMaterial || m.isMeshBasicMaterial || m.isPointsMaterial || m.isLineBasicMaterial) {
      return; // no totalEmissiveRadiance / custom pipeline — nothing to inject
    }
    injected.add(m);
    // Glass and lacquered surfaces get a stronger halo than matte props.
    const base = m.transmission > 0.4 || m.clearcoat > 0.5 ? 0.5 : 0.3;
    const strength = { value: 0, base };
    m.userData.rimStrength = strength;
    strengths.add(strength);

    m.onBeforeCompile = ((prev) => (shader) => {
      // Chain: a material may already carry its own injection (e.g. the jelly
      // bell's radial canals) — run it first so both land in one program.
      if (typeof prev === 'function') prev.call(m, shader);
      shader.uniforms.uRimColor = uRimColor;
      shader.uniforms.uRimPower = uRimPower;
      shader.uniforms.uRimStrength = strength;
      shader.fragmentShader =
        'uniform vec3 uRimColor;\nuniform float uRimPower;\nuniform float uRimStrength;\n' +
        shader.fragmentShader.replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
           float daRim = pow(1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0), uRimPower);
           totalEmissiveRadiance += uRimColor * daRim * uRimStrength;`
        );
    })(m.onBeforeCompile);
    // Distinct cache key so rim-injected programs never collide with plain ones
    // (composited with any key the material already carries).
    const prevKey = m.customProgramCacheKey;
    m.customProgramCacheKey = () =>
      (typeof prevKey === 'function' ? prevKey.call(m) : '') + '|da-rim-v1';
    m.needsUpdate = true; // force recompile of an already-drawn material
  }

  function applyTo(root) {
    if (!root) return;
    root.traverse((o) => {
      if (!o.isMesh && !o.isInstancedMesh) return;
      const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const m of mats) inject(m);
    });
  }

  function setEnabled(on) {
    enabled = Boolean(on);
    for (const s of strengths) s.value = enabled ? s.base : 0;
  }

  function setColor(hex) {
    if (hex) uRimColor.value.set(hex);
  }

  return { applyTo, setEnabled, setColor };
}
