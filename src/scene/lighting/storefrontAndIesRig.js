import * as THREE from 'three';

export const MAX_STOREFRONT_EMITTERS = 6;
export const MAX_IES_LANTERNS = 10;
export const MAX_ARCH_UPLIGHTS = 4;

/**
 * Generates a 256x1 RGBA DataTexture storing 3 real photometric IES radial profiles
 * indexed linearly by u = (1.0 - cos(theta)) * 0.5 in [0..1] (zero shader acos!):
 *   R: Streetlamp Type-III glass globe + top cap cutoff (ring + warm ground pool)
 *   G: Arcade pendant downward architectural beam (Arkupeak vaults)
 *   B: Facade grazing asymmetric uplight (San Martin & Pagoeta church/mural/ikastola)
 */
export function createIesPhotometricTexture() {
  const width = 256;
  const data = new Uint8Array(width * 4);

  for (let i = 0; i < width; i += 1) {
    const u = i / (width - 1);
    const cosTheta = Math.max(-1.0, Math.min(1.0, 1.0 - 2.0 * u));
    const thetaDeg = THREE.MathUtils.radToDeg(Math.acos(cosTheta));

    // R: Lantern IES (soft peak at 38..62 deg under shade, smooth cap cutoff above 92 deg)
    const downDiff = Math.max(0.0, Math.cos(THREE.MathUtils.degToRad(Math.min(thetaDeg, 90))));
    const sideLobe = Math.exp(-Math.pow((thetaDeg - 50.0) / 22.0, 2.0));
    const capCut = 1.0 - THREE.MathUtils.smoothstep(thetaDeg, 78.0, 102.0);
    const lanternIes = Math.min(1.0, (0.48 * downDiff + 0.68 * sideLobe) * capCut + 0.08 * (1.0 - u));

    // G: Arcade Downlight IES (clean architectural down-cone 0..58 deg)
    const archCone = Math.pow(Math.max(0.0, Math.cos(THREE.MathUtils.degToRad(Math.min(thetaDeg * 1.45, 90)))), 1.6);
    const archCut = 1.0 - THREE.MathUtils.smoothstep(thetaDeg, 46.0, 74.0);
    const arcadeIes = Math.min(1.0, archCone * archCut);

    // B: Church & Architectural Facade Uplight IES (graceful 0..60 deg wash)
    const upSpot = Math.pow(Math.max(0.0, Math.cos(THREE.MathUtils.degToRad(Math.min(thetaDeg * 1.50, 90)))), 1.6);
    const upCut = 1.0 - THREE.MathUtils.smoothstep(thetaDeg, 40.0, 66.0);
    const uplightIes = Math.min(1.0, upSpot * upCut);

    const o = i * 4;
    data[o] = Math.round(lanternIes * 255);
    data[o + 1] = Math.round(arcadeIes * 255);
    data[o + 2] = Math.round(uplightIes * 255);
    data[o + 3] = 255;
  }

  const tex = new THREE.DataTexture(data, width, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function defaultEmittersForScene(sceneId) {
  if (sceneId === 'gernikako-arbola-plaza') {
    return {
      storefronts: [
        // Polita, MIA, Okindegia, Farmazia along Soportales + Cruz verde + Eroski combined 3-bay span
        { label: 'Polita', position: [3.05, 1.26, 17.08], normal: [0, 0, -1], width: 2.88, height: 2.44, color: [1.0, 0.82, 0.58], intensity: 1.22 },
        { label: 'MIA', position: [-2.70, 1.28, 17.08], normal: [0, 0, -1], width: 2.72, height: 2.44, color: [1.0, 0.84, 0.64], intensity: 1.10 },
        { label: 'Okindegia', position: [-6.90, 1.26, 17.08], normal: [0, 0, -1], width: 2.46, height: 2.44, color: [1.0, 0.72, 0.38], intensity: 1.32 },
        { label: 'Farmazia', position: [-11.65, 1.28, 17.02], normal: [0, 0, -1], width: 2.88, height: 2.48, color: [0.90, 0.99, 0.94], intensity: 1.28 },
        { label: 'Farmazia_Cruz', position: [-9.77, 3.16, 16.75], normal: [0, 0, -1], width: 0.60, height: 0.60, color: [0.10, 0.96, 0.42], intensity: 0.95 },
        { label: 'Eroski_Combined', position: [-10.08, 1.32, 0.80], normal: [1, 0, 0], width: 9.45, height: 2.52, color: [1.0, 0.92, 0.82], intensity: 1.32 },
      ],
      churchUplights: [],
    };
  }
  if (sceneId === 'pagoeta-plaza') {
    return {
      storefronts: [
        { label: 'ASPACE', position: [17.65, 1.65, -9.15], normal: [0, 0, 1], width: 5.20, height: 2.80, color: [1.0, 0.84, 0.60], intensity: 1.48 },
        { label: 'UDA_TXO_Mural', position: [19.8, 3.6, 3.8], normal: [1, 0, 0], width: 15.5, height: 2.6, color: [1.0, 0.94, 0.84], intensity: 0.52 },
        { label: 'Ikastola_Facade', position: [-11.5, 4.4, -5.2], normal: [0, 0, -1], width: 12.0, height: 6.2, color: [1.0, 0.88, 0.72], intensity: 0.58 },
      ],
      churchUplights: [
        { position: [-3.8, 0.55, 2.5], aim: [0.05, 0.72, -0.69] },
        { position: [3.8, 0.55, 2.5], aim: [-0.05, 0.72, -0.69] },
        { position: [19.2, 0.55, 3.8], aim: [0.89, 0.45, 0.0] },
        { position: [-11.5, 0.55, -5.4], aim: [0.0, 0.58, -0.81] },
      ],
    };
  }
  // iparragirre-plaza
  return {
    storefronts: [],
    churchUplights: [
      { position: [-3.8, 0.55, -10.1], aim: [0.05, 0.90, -0.44] },
      { position: [3.8, 0.55, -10.1], aim: [-0.05, 0.90, -0.44] },
      { position: [9.8, 0.55, 2.2], aim: [0.44, 0.90, 0.0] },
    ],
  };
}

export function createStorefrontAndIesUniforms(iesLutTex) {
  const storePosInt = [];
  const storeNormW = [];
  const storeColH = [];
  for (let i = 0; i < MAX_STOREFRONT_EMITTERS; i += 1) {
    storePosInt.push(new THREE.Vector4(0, 0, 0, 0));
    storeNormW.push(new THREE.Vector4(0, 0, 1, 1));
    storeColH.push(new THREE.Vector4(1, 0.85, 0.65, 1));
  }

  const lanternPosRad = [];
  const lanternColInt = [];
  for (let i = 0; i < MAX_IES_LANTERNS; i += 1) {
    lanternPosRad.push(new THREE.Vector4(0, 0, 0, 18));
    lanternColInt.push(new THREE.Vector4(1.0, 0.82, 0.54, 0));
  }

  const archUpPos = [];
  const archUpDir = [];
  for (let i = 0; i < MAX_ARCH_UPLIGHTS; i += 1) {
    archUpPos.push(new THREE.Vector4(0, 0, 0, 22));
    archUpDir.push(new THREE.Vector4(0, 0.9, -0.44, 0));
  }

  return {
    uIesLut: { value: iesLutTex },
    uNightGiStrength: { value: 0.0 },
    uSunBounceStrength: { value: 0.72 },
    uSunBounceColor: { value: new THREE.Color('#EBB982') },
    uStoreCount: { value: 0 },
    uStorePosInt: { value: storePosInt },
    uStoreNormW: { value: storeNormW },
    uStoreColH: { value: storeColH },
    uIesLanternCount: { value: 0 },
    uIesLanternPosRad: { value: lanternPosRad },
    uIesLanternColInt: { value: lanternColInt },
    uArchUpCount: { value: 0 },
    uArchUpPos: { value: archUpPos },
    uArchUpDir: { value: archUpDir },
  };
}

export function applySceneLightRigUniforms(uniforms, sceneId, metadata = null, lanternPositions = []) {
  const metaRig = metadata?.lightRig || null;
  const fallback = defaultEmittersForScene(sceneId);

  const rawStores =
    Array.isArray(metaRig?.storefronts) && metaRig.storefronts.length > 0
      ? metaRig.storefronts
      : fallback.storefronts;

  const storeCount = Math.min(MAX_STOREFRONT_EMITTERS, rawStores.length);
  uniforms.uStoreCount.value = storeCount;
  for (let i = 0; i < storeCount; i += 1) {
    const sf = rawStores[i];
    const p = sf.position || [0, 1.3, 0];
    const n = sf.normal || [0, 0, 1];
    const c = sf.color || [1, 0.85, 0.65];
    const hw = Math.max(0.25, (sf.width || 2.0) * 0.5);
    const hh = Math.max(0.25, (sf.height || 2.0) * 0.5);
    uniforms.uStorePosInt.value[i].set(p[0], p[1], p[2], sf.intensity ?? 1.1);
    uniforms.uStoreNormW.value[i].set(n[0], n[1], n[2], hw);
    uniforms.uStoreColH.value[i].set(c[0], c[1], c[2], hh);
  }

  const lanterns = Array.isArray(lanternPositions) ? lanternPositions : [];
  const lanternCount = Math.min(MAX_IES_LANTERNS, lanterns.length);
  uniforms.uIesLanternCount.value = lanternCount;
  for (let i = 0; i < lanternCount; i += 1) {
    const lp = lanterns[i];
    const x = Array.isArray(lp) ? lp[0] : lp.x;
    const y = Array.isArray(lp) ? lp[1] : lp.y;
    const z = Array.isArray(lp) ? lp[2] : lp.z;
    uniforms.uIesLanternPosRad.value[i].set(x, y, z, 15.5);
    uniforms.uIesLanternColInt.value[i].set(1.0, 0.80, 0.52, 1.25);
  }

  const rawUps =
    sceneId === 'pagoeta-plaza'
      ? fallback.churchUplights
      : Array.isArray(metaRig?.churchUplights) && metaRig.churchUplights.length > 0
        ? metaRig.churchUplights
        : fallback.churchUplights;
  const upCount = Math.min(MAX_ARCH_UPLIGHTS, rawUps.length);
  uniforms.uArchUpCount.value = upCount;
  for (let i = 0; i < upCount; i += 1) {
    const u = rawUps[i];
    const p = u.position || [0, 0.5, 0];
    const d = u.aim || [0, 0.9, -0.44];
    uniforms.uArchUpPos.value[i].set(p[0], p[1], p[2], 24.0);
    uniforms.uArchUpDir.value[i].set(d[0], d[1], d[2], 1.85);
  }
}
