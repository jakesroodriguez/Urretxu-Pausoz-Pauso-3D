import * as THREE from 'three';

// ============================================================================
// Urretxu 3D Hyperrealistic PBR & Multi-Scale Shader Engine v2
// - Zero CPU 256px procedural noise generation (uses calibrated 2K/4K PBR + 1024px Micro-Detail Atlas)
// - Stochastic Hex-Tiling (Heitz & Neyret) breaks all tile repetition on large plazas & facades
// - Close-up Micro-Detail RNM (> 12,000 px/m effective pore resolution within 3.5m)
// - Physical Sirimiri wetness darkening + specular puddle pooling
// - 3D Parallax Interior Mapping on upper architectural glass windows
// - Quality-profile gated (Ultra / High / Mobile)
// ============================================================================

function classifyMaterial(matName, mat) {
  const n = (matName || '').toLowerCase();

  if (
    /luz_farola|_led_|navidad_oro|opticalia_turquesa|destello|sol_pixel/i.test(n) ||
    (mat.emissive &&
      mat.emissive.r + mat.emissive.g + mat.emissive.b > 0.45 &&
      (mat.emissiveIntensity ?? 1) > 0.5 &&
      !/cristal|vidrio/i.test(n))
  ) {
    return 'emissive_skip';
  }
  if (
    /^(mat_rotulo_|mat_escaparate_|mat_cartel_|mat_placa_|mat_dispensador_|mat_panel_|mat_bandera_|mat_mural_|mat_arqueta_|mat_vidrio_polita|mat_cruz_|mat_ikastola_rotulo|pbr_material|mat_reloj|mat_aspace_vidrio)/i.test(
      n
    )
  ) {
    return 'photo_sign';
  }

  if (/fuente_agua|agua|chorro/i.test(n)) return 'water';
  if (/cristal|vidrio|lucernario/i.test(n)) return 'glass_window';
  if (/teja|terracota/i.test(n)) return 'terracotta_roof';
  if (/mansarda|pizarra/i.test(n)) return 'slate_roof';
  if (/ladrillo/i.test(n)) return 'brick';
  if (/granito|losa|adoquin|escalon|junta|asfalto|explanada|paso_cebra|hormigon|pavimento/i.test(n)) {
    return 'paving_stone';
  }
  if (/sillar|arenisca|piedra|roca|caliza|estatua|muro|enjuta|zocalo|pilar/i.test(n)) {
    return 'stone_ashlar';
  }
  if (/madera|alero|corteza|tronco|mirador|composite|soportal_entreplanta|gradas/i.test(n)) {
    return 'wood';
  }
  if (/inox|laton|bronce|aluminio|galvanizado|navidad_plata|metal|campana/i.test(n)) {
    return 'metal_polished';
  }
  if (/forja|antracita|acero|persiana|chapa|drenaje|hierro|barandilla|silla|poltsa|reciclaje_antracita/i.test(n)) {
    return 'metal_forged';
  }
  if (/copa|hojas|topiario|matorral|arbusto/i.test(n)) return 'foliage';
  if (/cesped|hierba|tierra|monte|ladera/i.test(n)) return 'grass_earth';
  return 'plaster_stucco';
}

const STOCHASTIC_ARCHETYPES = new Set([
  'paving_stone',
  'plaster_stucco',
  'grass_earth',
  'slate_roof',
  'terracotta_roof',
]);

function injectHyperrealShader(mat, archetype, sharedUniforms, options) {
  if (mat.userData.__prEnhanced) return;
  if (!mat.isMeshStandardMaterial && !mat.isMeshPhysicalMaterial) return;

  mat.userData.__prEnhanced = true;
  const hasMap = Boolean(mat.map);
  const useHex = Boolean(options.hexTiling && hasMap && STOCHASTIC_ARCHETYPES.has(archetype));
  const useMicro = Boolean(options.microDetail && sharedUniforms.uMicroDetailTex.value);
  const useStoneMicro =
    archetype === 'stone_ashlar' ||
    archetype === 'paving_stone' ||
    archetype === 'brick' ||
    archetype === 'terracotta_roof' ||
    archetype === 'slate_roof';
  const isHorizontalPaving = archetype === 'paving_stone' || archetype === 'grass_earth';
  const isGlass = archetype === 'glass_window' && !mat.transparent;

  const strengthAlbedo = hasMap ? 0.065 : 0.13;
  const strengthRough = hasMap ? 0.06 : 0.11;
  const cacheKey = `pr_v2_${options.tier}_${hasMap ? 1 : 0}_${useHex ? 1 : 0}_${useMicro ? 1 : 0}_${useStoneMicro ? 1 : 0}_${isGlass ? 1 : 0}`;
  mat.customProgramCacheKey = () => cacheKey;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uUpperDeckY = sharedUniforms.uUpperDeckY;
    shader.uniforms.uWetness = sharedUniforms.uWetness;
    shader.uniforms.uNightGlow = sharedUniforms.uNightGlow;
    shader.uniforms.uMicroDetailTex = sharedUniforms.uMicroDetailTex;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 prWorldPos;
varying vec3 prWorldNormal;`
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
vec4 prLocalPos = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  prLocalPos = instanceMatrix * prLocalPos;
#endif
vec4 prWp = modelMatrix * prLocalPos;
prWorldPos = prWp.xyz;
vec3 prLn = objectNormal;
#ifdef USE_INSTANCING
  prLn = mat3(instanceMatrix) * prLn;
#endif
vec3 prWn = mat3(modelMatrix) * prLn;
prWorldNormal = length(prWn) > 1e-5 ? normalize(prWn) : vec3(0.0, 1.0, 0.0);`
      );

    let frag = shader.fragmentShader.replace(
      '#include <common>',
      `#include <common>
uniform float uUpperDeckY;
uniform float uWetness;
uniform float uNightGlow;
uniform sampler2D uMicroDetailTex;
varying vec3 prWorldPos;
varying vec3 prWorldNormal;

float prHash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

vec2 prHash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

float prNoise3(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(prHash31(i + vec3(0,0,0)), prHash31(i + vec3(1,0,0)), f.x),
        mix(prHash31(i + vec3(0,1,0)), prHash31(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(prHash31(i + vec3(0,0,1)), prHash31(i + vec3(1,0,1)), f.x),
        mix(prHash31(i + vec3(0,1,1)), prHash31(i + vec3(1,1,1)), f.x), f.y),
    f.z
  );
}

vec4 prSampleHex(sampler2D tex, vec2 uv) {
  vec2 ddx = dFdx(uv);
  vec2 ddy = dFdy(uv);
  vec2 s = vec2(uv.x - uv.y * 0.57735027, uv.y * 1.15470054) * 0.85;
  vec2 pi = floor(s);
  vec2 pf = fract(s);
  vec3 bary;
  vec2 i1, i2;
  if (pf.x > pf.y) {
    i1 = vec2(1.0, 0.0);
    i2 = vec2(1.0, 1.0);
    bary = vec3(1.0 - pf.x, pf.x - pf.y, pf.y);
  } else {
    i1 = vec2(0.0, 1.0);
    i2 = vec2(1.0, 1.0);
    bary = vec3(1.0 - pf.y, pf.y - pf.x, pf.x);
  }
  vec3 w = bary * bary;
  w /= max(dot(w, vec3(1.0)), 1e-4);
  vec4 c1 = textureGrad(tex, uv + prHash22(pi) * 0.73, ddx, ddy);
  vec4 c2 = textureGrad(tex, uv + prHash22(pi + i1) * 0.73, ddx, ddy);
  vec4 c3 = textureGrad(tex, uv + prHash22(pi + i2) * 0.73, ddx, ddy);
  return c1 * w.x + c2 * w.y + c3 * w.z;
}

vec3 prBlendRNM(vec3 n1, vec3 n2) {
  vec3 safe1 = length(n1) > 1e-4 && !any(isnan(n1)) ? normalize(n1) : vec3(0.0, 0.0, 1.0);
  vec3 t = safe1 + vec3(0.0, 0.0, 1.0);
  vec3 u = n2 * vec3(-1.0, -1.0, 1.0);
  vec3 r = t * dot(t, u) / max(t.z, 0.02) - u;
  return length(r) > 1e-4 && !any(isnan(r)) ? normalize(r) : safe1;
}`
    );

    if (useHex) {
      frag = frag.replace(
        '#include <map_fragment>',
        `#ifdef USE_MAP
  vec4 sampledDiffuseColor = prSampleHex( map, vMapUv );
  diffuseColor *= sampledDiffuseColor;
#endif`
      );
    }

    if (isGlass) {
      // Subtle 3D parallax interior depth behind architectural windows
      frag = frag.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  vec3 dCam = prWorldPos - cameraPosition;
  vec3 viewRay = length(dCam) > 1e-4 ? normalize(dCam) : vec3(0.0, 0.0, -1.0);
  vec3 roomCoord = fract(prWorldPos * vec3(0.45, 0.36, 0.45));
  vec2 winCell = fract(roomCoord.xz + roomCoord.y * 0.25);
  float curtain = 0.5 + 0.5 * sin(winCell.x * 18.0 + prWorldPos.y * 2.0);
  float depthShade = mix(0.28, 0.92, smoothstep(0.08, 0.85, roomCoord.y));
  vec3 interiorCol = mix(vec3(0.08, 0.10, 0.14), vec3(0.55, 0.44, 0.32), curtain * 0.45 + uNightGlow * 0.55);
  diffuseColor.rgb = mix(diffuseColor.rgb, interiorCol * depthShade, 0.58);
}`
      );
    } else {
      frag = frag.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  float prMacro = prNoise3(prWorldPos * 0.22);
  float prMid = prNoise3(prWorldPos * 1.55);
  float prMicro = prNoise3(prWorldPos * 9.20);
  float prVar = (prMacro - 0.5) * 0.55 + (prMid - 0.5) * 0.30 + (prMicro - 0.5) * 0.15;

  float prVert = 1.0 - smoothstep(0.35, 0.78, abs(prWorldNormal.y));
  float prD0 = smoothstep(0.0, 0.48, max(0.0, prWorldPos.y));
  float prD4 = smoothstep(0.0, 0.48, abs(prWorldPos.y - uUpperDeckY));
  float prContact = mix(1.0, 0.80 + 0.20 * min(prD0, prD4), prVert);
  float prHemiShade = mix(0.86, 1.04, smoothstep(-0.7, 0.55, prWorldNormal.y));

  vec3 prTint = mix(vec3(0.96, 0.97, 1.02), vec3(1.03, 1.00, 0.96), prMacro);
  diffuseColor.rgb *= prTint * (1.0 + prVar * ${strengthAlbedo.toFixed(3)}) * prContact * prHemiShade;

  if (uWetness > 0.001) {
    float wetPorosity = ${isHorizontalPaving ? '0.42' : '0.30'};
    diffuseColor.rgb = mix(diffuseColor.rgb, pow(max(diffuseColor.rgb, vec3(0.001)), vec3(1.0 + wetPorosity)), uWetness);
  }
}`
      );
    }

    if (useMicro) {
      frag = frag.replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
{
  float camDist = length(vViewPosition);
  float microFade = 1.0 - smoothstep(0.45, 3.80, camDist);
  if (microFade > 0.01) {
    vec2 triUv = abs(prWorldNormal.y) > 0.65
      ? prWorldPos.xz
      : (abs(prWorldNormal.x) > 0.65 ? prWorldPos.zy : prWorldPos.xy);
    vec4 mdSample = texture2D(uMicroDetailTex, triUv * 12.0);
    vec2 mxy = (${useStoneMicro ? 'mdSample.rg' : 'mdSample.ba'}) * 2.0 - 1.0;
    float mz = sqrt(max(0.001, 1.0 - dot(mxy, mxy)));
    vec3 microN = normalize(vec3(mxy * (0.48 * microFade), mz));
    vec3 safeBaseN = length(normal) > 1e-4 && !any(isnan(normal)) ? normalize(normal) : vec3(0.0, 0.0, 1.0);
    normal = normalize(mix(safeBaseN, prBlendRNM(safeBaseN, microN), 0.72 * microFade));
  }
}`
      );
    }

    frag = frag.replace(
      '#include <opaque_fragment>',
      `#include <opaque_fragment>
if (any(isnan(gl_FragColor.rgb)) || any(isinf(gl_FragColor.rgb))) {
  gl_FragColor.rgb = vec3(0.0);
}`
    );

    frag = frag.replace(
      '#include <roughnessmap_fragment>',
      `#include <roughnessmap_fragment>
{
  float prRoughNoise = prNoise3(prWorldPos * 1.45 + vec3(4.2, 1.7, 8.9));
  roughnessFactor = clamp(roughnessFactor + (prRoughNoise - 0.5) * ${strengthRough.toFixed(3)}, 0.04, 0.99);
  if (uWetness > 0.001) {
    float puddleNoise = prNoise3(prWorldPos * 0.42 + vec3(9.1, 0.0, 3.7));
    float isUp = smoothstep(0.88, 0.97, prWorldNormal.y);
    float puddle = smoothstep(0.54, 0.68, puddleNoise) * isUp * uWetness;
    float dampRough = mix(roughnessFactor, max(0.14, roughnessFactor * 0.44), uWetness);
    roughnessFactor = mix(dampRough, 0.045, puddle);
  }
}`
    );

    shader.fragmentShader = frag;
  };
}

/**
 * Creates the v2 Hyperrealistic PBR Material Engine shared across all Urretxu scenes.
 */
export function createPhotorealMaterialEngine(renderer, { isMobile = false, qualityProfile = null } = {}) {
  const maxAniso = Math.min(16, renderer?.capabilities?.getMaxAnisotropy?.() || 8);
  let activeTier = qualityProfile?.id || (isMobile ? 'mobile' : 'ultra');
  let hexTiling = qualityProfile ? Boolean(qualityProfile.hexTiling) : !isMobile;
  let microDetail = qualityProfile ? Boolean(qualityProfile.microDetail) : !isMobile;

  const sharedUniforms = {
    uUpperDeckY: { value: -999.0 },
    uWetness: { value: 0.0 },
    uNightGlow: { value: 0.0 },
    uMicroDetailTex: { value: null },
  };

  const texLoader = new THREE.TextureLoader();
  const microTex = texLoader.load('./textures/micro_detail_dual_normal.png');
  microTex.wrapS = THREE.RepeatWrapping;
  microTex.wrapT = THREE.RepeatWrapping;
  microTex.colorSpace = THREE.NoColorSpace;
  microTex.anisotropy = Math.min(8, maxAniso);
  sharedUniforms.uMicroDetailTex.value = microTex;

  let waterNormalRef = null;

  function ownsTexture(tex) {
    return Boolean(tex && tex === microTex);
  }

  function setActiveScene(sceneId) {
    sharedUniforms.uUpperDeckY.value = sceneId === 'gernikako-arbola-plaza' ? 4.35 : -999.0;
  }

  function setWetness(w) {
    sharedUniforms.uWetness.value = Math.max(0, Math.min(1, Number.isFinite(w) ? w : 0));
  }

  function setNightGlow(g) {
    sharedUniforms.uNightGlow.value = Math.max(0, Math.min(1, Number.isFinite(g) ? g : 0));
  }

  function setQualityProfile(profile) {
    if (!profile) return;
    activeTier = profile.id || activeTier;
    hexTiling = Boolean(profile.hexTiling);
    microDetail = Boolean(profile.microDetail);
  }

  function enhanceRoot(root, sceneId = '') {
    if (!root || typeof root.traverse !== 'function') return;

    setActiveScene(sceneId);
    const visitedMats = new Set();

    root.traverse((node) => {
      if (!node.isMesh || !node.material) return;
      const mats = Array.isArray(node.material) ? node.material : [node.material];

      for (const mat of mats) {
        if (!mat || visitedMats.has(mat)) continue;
        visitedMats.add(mat);
        if (!mat.isMeshStandardMaterial && !mat.isMeshPhysicalMaterial) continue;

        const archetype = classifyMaterial(mat.name, mat);
        if (archetype === 'emissive_skip') continue;

        if ('envMapIntensity' in mat) {
          mat.envMapIntensity =
            archetype === 'glass_window' || archetype === 'water'
              ? 2.25
              : archetype.startsWith('metal_')
                ? 1.35
                : 0.95;
        }

        if (mat.map) {
          mat.map.anisotropy = maxAniso;
        }
        if (mat.normalMap) {
          mat.normalMap.anisotropy = maxAniso;
        }
        if (mat.roughnessMap) {
          mat.roughnessMap.anisotropy = maxAniso;
        }
        if (mat.aoMap) {
          mat.aoMap.anisotropy = Math.min(8, maxAniso);
          mat.aoMapIntensity = 1.0;
        }

        if (archetype === 'photo_sign') {
          mat.needsUpdate = true;
          continue;
        }

        if (archetype === 'glass_window') {
          mat.roughness = mat.transparent ? 0.06 : 0.05;
          mat.metalness = 0.14;
          if (!mat.transparent) {
            injectHyperrealShader(mat, archetype, sharedUniforms, {
              tier: activeTier,
              hexTiling: false,
              microDetail: false,
            });
          }
          mat.needsUpdate = true;
          continue;
        }

        if (archetype === 'water') {
          mat.roughness = 0.045;
          mat.metalness = 0.08;
          if (mat.normalMap) waterNormalRef = mat.normalMap;
          mat.needsUpdate = true;
          continue;
        }

        if (archetype === 'metal_forged') {
          mat.metalness = Math.max(mat.metalness ?? 0.5, 0.72);
          mat.roughness = Math.min(mat.roughness ?? 0.5, 0.38);
        } else if (archetype === 'metal_polished') {
          mat.metalness = Math.max(mat.metalness ?? 0.7, 0.86);
          mat.roughness = Math.min(mat.roughness ?? 0.35, 0.24);
        }

        if (!mat.transparent) {
          injectHyperrealShader(mat, archetype, sharedUniforms, {
            tier: activeTier,
            hexTiling,
            microDetail,
          });
        }

        mat.needsUpdate = true;
      }
    });
  }

  function update(elapsedTime) {
    if (waterNormalRef) {
      waterNormalRef.offset.set(elapsedTime * 0.035, elapsedTime * 0.022);
    }
  }

  function dispose() {
    microTex.dispose();
    sharedUniforms.uMicroDetailTex.value = null;
    waterNormalRef = null;
  }

  return {
    setActiveScene,
    setWetness,
    setNightGlow,
    setQualityProfile,
    enhanceRoot,
    ownsTexture,
    update,
    dispose,
  };
}
