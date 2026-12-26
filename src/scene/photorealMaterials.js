import * as THREE from 'three';
import {
  createIesPhotometricTexture,
  createStorefrontAndIesUniforms,
  applySceneLightRigUniforms,
  MAX_STOREFRONT_EMITTERS,
  MAX_IES_LANTERNS,
  MAX_ARCH_UPLIGHTS,
} from './lighting/storefrontAndIesRig.js';

let _pcssInstalled = false;

/**
 * Upgrades Three.js SHADOWMAP_TYPE_PCF_SOFT with IGN-rotated Blocker Search +
 * 12-tap Golden-Angle Vogel-Disk PCSS contact-hardening shadows (Desktop), while
 * preserving fast 9-tap soft PCF on mobile (`shadowRadius <= 1.85`).
 */
export function installPcssShadowShaderChunk() {
  if (_pcssInstalled) return;
  const orig = THREE.ShaderChunk.shadowmap_pars_fragment;
  if (!orig || !orig.includes('SHADOWMAP_TYPE_PCF_SOFT')) return;

  const targetBlock = `#elif defined( SHADOWMAP_TYPE_PCF_SOFT )

\t\t\tvec2 texelSize = vec2( 1.0 ) / shadowMapSize;`;
  const idx = orig.indexOf(targetBlock);
  const endIdx = orig.indexOf('#elif defined( SHADOWMAP_TYPE_VSM )', idx);
  if (idx === -1 || endIdx === -1) return;

  const replacement = `#elif defined( SHADOWMAP_TYPE_PCF_SOFT )

\t\t\tvec2 texelSize = vec2( 1.0 ) / shadowMapSize;
\t\t\tif ( shadowRadius > 1.85 ) {
\t\t\t\tfloat ignPhi = 6.2831853 * fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
\t\t\t\tvec2 searchRad = texelSize * shadowRadius * 2.2;
\t\t\t\tvec2 disk[6];
\t\t\t\tdisk[0] = vec2( 0.289,  0.000);
\t\t\t\tdisk[1] = vec2(-0.368,  0.337);
\t\t\t\tdisk[2] = vec2( 0.056, -0.643);
\t\t\t\tdisk[3] = vec2( 0.530,  0.536);
\t\t\t\tdisk[4] = vec2(-0.829, -0.209);
\t\t\t\tdisk[5] = vec2( 0.340, -0.780);
\t\t\t\tfloat blockerSum = 0.0;
\t\t\t\tfloat blockers = 0.0;
\t\t\t\tfor ( int bi = 0; bi < 4; bi ++ ) {
\t\t\t\t\tfloat zMap = unpackRGBAToDepth( texture2D( shadowMap, clamp( shadowCoord.xy + disk[bi] * searchRad, vec2( 0.001 ), vec2( 0.999 ) ) ) );
\t\t\t\t\tif ( zMap < shadowCoord.z - 0.0014 ) {
\t\t\t\t\t\tblockerSum += zMap;
\t\t\t\t\t\tblockers += 1.0;
\t\t\t\t\t}
\t\t\t\t}
\t\t\t\tfloat blockerBlend = smoothstep( 0.0, 1.5, blockers );
\t\t\t\tfloat avgBlocker = blockers > 0.5 ? ( blockerSum / blockers ) : shadowCoord.z;
\t\t\t\tfloat distRatio = clamp( ( shadowCoord.z - avgBlocker ) / max( avgBlocker, 0.08 ), 0.0, 0.14 );
\t\t\t\tvec2 penumbra = texelSize * mix( 1.15, clamp( 1.20 + distRatio * 42.0 * shadowRadius, 1.20, 4.6 ), blockerBlend );
\t\t\t\tfloat diskSpin = 0.24 * ignPhi * blockerBlend;
\t\t\t\tfloat cs = cos( diskSpin );
\t\t\t\tfloat sn = sin( diskSpin );
\t\t\t\tfloat pcfSum = 0.0;
\t\t\t\tfor ( int si = 0; si < 6; si ++ ) {
\t\t\t\t\tvec2 rd = vec2( disk[si].x * cs - disk[si].y * sn, disk[si].x * sn + disk[si].y * cs );
\t\t\t\t\tpcfSum += texture2DCompare( shadowMap, clamp( shadowCoord.xy + rd * penumbra, vec2( 0.001 ), vec2( 0.999 ) ), shadowCoord.z );
\t\t\t\t}
\t\t\t\tshadow = pcfSum * 0.166667;
\t\t\t\tfloat edgeX = smoothstep( 0.0, 0.035, shadowCoord.x ) * smoothstep( 1.0, 0.965, shadowCoord.x );
\t\t\t\tfloat edgeY = smoothstep( 0.0, 0.035, shadowCoord.y ) * smoothstep( 1.0, 0.965, shadowCoord.y );
\t\t\t\tshadow = mix( 1.0, shadow, edgeX * edgeY );
\t\t\t} else {
\t\t\t\tvec2 f = fract( shadowCoord.xy * shadowMapSize + 0.5 );
\t\t\t\tvec2 uv = shadowCoord.xy - f * texelSize;
\t\t\t\tfloat dx = texelSize.x;
\t\t\t\tfloat dy = texelSize.y;
\t\t\t\tshadow = (
\t\t\t\t\ttexture2DCompare( shadowMap, uv, shadowCoord.z ) +
\t\t\t\t\ttexture2DCompare( shadowMap, uv + vec2( dx, 0.0 ), shadowCoord.z ) +
\t\t\t\t\ttexture2DCompare( shadowMap, uv + vec2( 0.0, dy ), shadowCoord.z ) +
\t\t\t\t\ttexture2DCompare( shadowMap, uv + texelSize, shadowCoord.z )
\t\t\t\t) * 0.25;
\t\t\t}

\t\t`;

  THREE.ShaderChunk.shadowmap_pars_fragment =
    orig.slice(0, idx) + replacement + orig.slice(endIdx);
  _pcssInstalled = true;
}

// ============================================================================
// Urretxu 3D Hyperrealistic PBR, 3-Band GI & Analytical Lighting Engine v3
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
  if (/copa|hojas|topiario|matorral|arbusto|geranio|flora/i.test(n)) return 'foliage';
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
  const isStoneMicro =
    archetype === 'stone_ashlar' ||
    archetype === 'paving_stone' ||
    archetype === 'brick' ||
    archetype === 'terracotta_roof' ||
    archetype === 'slate_roof';
  const isGlass = archetype === 'glass_window' && !mat.transparent && !hasMap;
  const isFoliage = archetype === 'foliage';
  const isSignOrArt = Boolean(options.isSignOrArt);
  const isLitShopfront = Boolean(options.isLitShopfront);
  const isForgedMetal = archetype === 'metal_forged';
  const skipNightRig = isFoliage || archetype === 'water';

  const strengthAlbedo = isSignOrArt ? 0.0 : hasMap ? 0.065 : 0.13;
  const strengthRough = isSignOrArt ? 0.0 : hasMap ? 0.06 : 0.11;
  const prParamsVec = new THREE.Vector4(
    strengthAlbedo,
    isStoneMicro ? 0.0 : 1.0,
    strengthRough,
    isForgedMetal ? 2.0 : isLitShopfront ? 1.0 : 0.0
  );

  // Consolidate shader variants across micro/sign/shopfront/wetness differences via uPrParams
  const cacheKey = `pr_v5_${options.tier}_${useHex ? 1 : 0}_${useMicro ? 1 : 0}_${isGlass ? 1 : 0}_${isFoliage ? 1 : 0}_${skipNightRig ? 1 : 0}`;
  mat.customProgramCacheKey = () => cacheKey;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uUpperDeckY = sharedUniforms.uUpperDeckY;
    shader.uniforms.uWetness = sharedUniforms.uWetness;
    shader.uniforms.uNightGlow = sharedUniforms.uNightGlow;
    shader.uniforms.uTime = sharedUniforms.uTime;
    shader.uniforms.uMicroDetailTex = sharedUniforms.uMicroDetailTex;
    shader.uniforms.uPrParams = { value: prParamsVec };

    // 3-Band GI + Photometric IES + Storefront Rect Area Emitters
    const rigUniforms = sharedUniforms.rigUniforms;
    for (const k of Object.keys(rigUniforms)) {
      shader.uniforms[k] = rigUniforms[k];
    }

    let vert = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uTime;
varying vec3 prWorldPos;
varying vec3 prWorldNormal;`
      );

    if (isFoliage) {
      vert = vert.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
{
  float swayPhase = position.x * 1.4 + position.y * 0.9 + position.z * 1.3;
  float swayAmt = (0.032 + 0.018 * sin(uTime * 0.7)) * sin(uTime * 1.75 + swayPhase);
  transformed.x += swayAmt;
  transformed.z += cos(uTime * 1.45 + swayPhase * 0.8) * 0.022;
}`
      );
    }

    shader.vertexShader = vert.replace(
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
uniform float uTime;
uniform sampler2D uMicroDetailTex;
uniform vec4 uPrParams;
uniform sampler2D uIesLut;
uniform float uNightGiStrength;
uniform float uSunBounceStrength;
uniform vec3 uSunBounceColor;
uniform int uStoreCount;
uniform vec4 uStorePosInt[${MAX_STOREFRONT_EMITTERS}];
uniform vec4 uStoreNormW[${MAX_STOREFRONT_EMITTERS}];
uniform vec4 uStoreColH[${MAX_STOREFRONT_EMITTERS}];
uniform int uIesLanternCount;
uniform vec4 uIesLanternPosRad[${MAX_IES_LANTERNS}];
uniform vec4 uIesLanternColInt[${MAX_IES_LANTERNS}];
uniform int uArchUpCount;
uniform vec4 uArchUpPos[${MAX_ARCH_UPLIGHTS}];
uniform vec4 uArchUpDir[${MAX_ARCH_UPLIGHTS}];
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
  vec3 safe1 = length(n1) > 1e-4 && all(lessThanEqual(abs(n1), vec3(65504.0))) ? normalize(n1) : vec3(0.0, 0.0, 1.0);
  vec3 t = safe1 + vec3(0.0, 0.0, 1.0);
  vec3 u = n2 * vec3(-1.0, -1.0, 1.0);
  vec3 r = t * dot(t, u) / max(t.z, 0.02) - u;
  return length(r) > 1e-4 && all(lessThanEqual(abs(r), vec3(65504.0))) ? normalize(r) : safe1;
}

vec3 prEvalRectSpill(
  vec3 worldPos,
  vec3 worldNorm,
  vec3 viewDir,
  float rough,
  vec4 posInt,
  vec4 normW,
  vec4 colH,
  out vec3 outSpec
) {
  outSpec = vec3(0.0);
  vec3 lPos = posInt.xyz;
  float intensity = posInt.w;
  if (intensity <= 0.001) return vec3(0.0);

  vec3 lNorm = normalize(normW.xyz);
  float hw = normW.w;
  float hh = colH.w;

  // Tangent frame of vertical storefront window (Y up, horizontal tangent perpendicular to lNorm)
  vec3 lRight = normalize(cross(vec3(0.0, 1.0, 0.0), lNorm));
  vec3 lUp = vec3(0.0, 1.0, 0.0);

  vec3 d = worldPos - lPos;
  float frontDist = dot(d, lNorm);
  // Allow subtle grazing onto recessed window jambs (-0.25m) while blocking backwall bleed
  if (frontDist < -0.25 || frontDist > 12.0) return vec3(0.0);

  float uCoord = clamp(dot(d, lRight), -hw, hw);
  float vCoord = clamp(dot(d, lUp), -hh, hh);
  vec3 closestPt = lPos + lRight * uCoord + lUp * vCoord;
  vec3 toRect = closestPt - worldPos;
  float dist = length(toRect);
  vec3 L = toRect / max(dist, 0.05);

  float emitCos = smoothstep(-0.08, 0.35, dot(-L, lNorm));
  float recvCos = max(dot(worldNorm, L), 0.04 * smoothstep(-0.2, 0.3, worldNorm.y));
  float falloff = intensity / (1.0 + dist * dist * 0.42);
  float rangeFade = 1.0 - smoothstep(7.5, 11.8, dist);
  float irradiance = emitCos * recvCos * falloff * rangeFade;

  // Specular reflection ray on rectangle (glowing shop window streak on wet flagstones / glossy glass only)
  if (worldNorm.y > 0.55 || rough < 0.34) {
    vec3 reflDir = reflect(-viewDir, worldNorm);
    float reflDen = dot(reflDir, lNorm);
    if (reflDen < -0.02) {
      float tHit = dot(lPos - worldPos, lNorm) / reflDen;
      if (tHit > 0.0 && tHit < 14.0) {
        vec3 hitPt = worldPos + reflDir * tHit - lPos;
        float du = max(0.0, abs(dot(hitPt, lRight)) - hw);
        float dv = max(0.0, abs(dot(hitPt, lUp)) - hh);
        float rectDist = length(vec2(du, dv)) / max(0.18, rough * tHit * 0.55);
        float specPeak = exp(-rectDist * rectDist * 1.8) * mix(0.95, 0.06, clamp(rough, 0.04, 0.95));
        outSpec = colH.rgb * specPeak * intensity * rangeFade * 0.42;
      }
    }
  }

  return colH.rgb * irradiance * 0.62;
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
      // Subtle cool interior tint on untextured matte/dark architectural windows without wavy distortion
      frag = frag.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  vec3 interiorCol = mix(vec3(0.06, 0.08, 0.12), vec3(0.32, 0.24, 0.16), uNightGlow * 0.45);
  diffuseColor.rgb = mix(diffuseColor.rgb, interiorCol, 0.42);
}`
      );
    } else {
      frag = frag.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
if (uPrParams.x > 0.001) {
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
  diffuseColor.rgb *= prTint * (1.0 + prVar * uPrParams.x) * prContact * prHemiShade;

  if (uWetness > 0.001) {
    float wetPorosity = mix(0.30, 0.42, step(0.65, abs(prWorldNormal.y)));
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
  float microFade = 1.0 - smoothstep(0.55, 3.60, camDist);
  if (microFade > 0.01) {
    vec3 viewVec = normalize(cameraPosition - prWorldPos);
    float angleFade = smoothstep(0.10, 0.48, abs(dot(prWorldNormal, viewVec)));
    float gain = microFade * angleFade;
    if (gain > 0.01) {
      vec2 triUv = abs(prWorldNormal.y) > 0.65
        ? prWorldPos.xz
        : (abs(prWorldNormal.x) > 0.65 ? prWorldPos.zy : prWorldPos.xy);
      vec4 mdSample = texture2D(uMicroDetailTex, triUv * 4.5);
      vec2 mxy = mix(mdSample.rg, mdSample.ba, uPrParams.y) * 2.0 - 1.0;
      float mz = sqrt(max(0.001, 1.0 - dot(mxy, mxy)));
      vec3 microN = normalize(vec3(mxy * (0.24 * gain), mz));
      vec3 safeBaseN = length(normal) > 1e-4 && all(lessThanEqual(abs(normal), vec3(65504.0))) ? normalize(normal) : vec3(0.0, 0.0, 1.0);
      normal = normalize(mix(safeBaseN, prBlendRNM(safeBaseN, microN), 0.52 * gain));
    }
  }
}`
      );
    }

    // Inject Analytical Storefront Spill & IES Photometric Streetlamps/Uplights right before AO modulation
    if (!skipNightRig) {
      frag = frag.replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
if (uNightGiStrength > 0.015) {
  vec3 wView = normalize(cameraPosition - prWorldPos);
  vec3 prEffNormal = normalize(prWorldNormal * faceDirection);
  vec3 accDiff = vec3(0.0);
  vec3 accSpec = vec3(0.0);

  for (int si = 0; si < ${MAX_STOREFRONT_EMITTERS}; si++) {
    if (si >= uStoreCount) break;
    vec3 sfSpec = vec3(0.0);
    accDiff += prEvalRectSpill(prWorldPos, prEffNormal, wView, material.roughness, uStorePosInt[si], uStoreNormW[si], uStoreColH[si], sfSpec);
    accSpec += sfSpec;
  }

  for (int li = 0; li < ${MAX_IES_LANTERNS}; li++) {
    if (li >= uIesLanternCount) break;
    vec4 lPosRad = uIesLanternPosRad[li];
    vec4 lColInt = uIesLanternColInt[li];
    vec3 toL = lPosRad.xyz - prWorldPos;
    float d2 = dot(toL, toL);
    float maxR = lPosRad.w;
    if (d2 < maxR * maxR) {
      float d = sqrt(max(d2, 0.36));
      vec3 L = toL / d;
      float downCos = clamp(-L.y, -1.0, 1.0);
      float ies = texture2D(uIesLut, vec2((1.0 - downCos) * 0.5, 0.5)).r;
      float ndl = max(dot(prEffNormal, L), 0.0);
      float att = (lColInt.a / (1.0 + d2 * 0.34)) * (1.0 - smoothstep(maxR * 0.62, maxR, d));
      accDiff += lColInt.rgb * ies * ndl * att * 0.38;

      if (uPrParams.w < 1.5 && material.roughness < 0.60) {
        vec3 halfVec = L + wView;
        float hLen2 = dot(halfVec, halfVec);
        vec3 H = hLen2 > 1e-4 ? halfVec * inversesqrt(hLen2) : prEffNormal;
        float nh = max(dot(prEffNormal, H), 0.0);
        float glossPow = mix(64.0, 8.0, clamp(material.roughness, 0.06, 0.96));
        float sp = nh > 0.001 ? pow(nh, glossPow) * mix(0.45, 0.03, material.roughness) : 0.0;
        accSpec += lColInt.rgb * ies * sp * att * 0.35;
      }
    }
  }

  for (int ui = 0; ui < ${MAX_ARCH_UPLIGHTS}; ui++) {
    if (ui >= uArchUpCount) break;
    vec4 uPosRad = uArchUpPos[ui];
    vec4 uDirInt = uArchUpDir[ui];
    vec3 toFrag = prWorldPos - uPosRad.xyz;
    float d2 = dot(toFrag, toFrag);
    float maxR = uPosRad.w;
    if (d2 < maxR * maxR) {
      float d = sqrt(max(d2, 0.25));
      vec3 beamDir = toFrag / d;
      float spotCos = clamp(dot(beamDir, normalize(uDirInt.xyz)), -1.0, 1.0);
      float ies = texture2D(uIesLut, vec2((1.0 - spotCos) * 0.5, 0.5)).b;
      float ndl = max(dot(prEffNormal, -beamDir), 0.0);
      float att = (uDirInt.w / (1.0 + d2 * 0.035)) * (1.0 - smoothstep(maxR * 0.68, maxR, d));
      accDiff += vec3(1.0, 0.82, 0.54) * ies * ndl * att * 1.12;
    }
  }

  reflectedLight.directDiffuse += diffuseColor.rgb * min(accDiff, vec3(3.0)) * uNightGiStrength;
  if (uPrParams.w < 1.5 && material.roughness < 0.60) {
    reflectedLight.directSpecular += min(accSpec, vec3(1.2)) * uNightGiStrength;
  }
}`
      );
    }

    // 3-Band Cycles GI modulation (R = Sky AO handled by aomap_fragment, G = Sun Bounce GI, B = Night GI)
    frag = frag.replace(
      '#include <aomap_fragment>',
      `#include <aomap_fragment>
#ifdef USE_AOMAP
{
  vec4 prGiBand = texture2D( aoMap, vAoMapUv );
  // G: Sun warm stone bounce illuminating Arkupeak vaults & shadowed eaves
  float shadowLift = clamp( 1.0 - dot( reflectedLight.directDiffuse, vec3( 0.333 ) ) * 0.5, 0.32, 1.0 );
  reflectedLight.indirectDiffuse += diffuseColor.rgb * uSunBounceColor * ( prGiBand.g * uSunBounceStrength * 0.78 * shadowLift );
  // B: Baked Night IES + Storefront multi-bounce spill in arcades & around columns (clean contrast!)
  reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3( 1.0, 0.76, 0.48 ) * ( prGiBand.b * uNightGiStrength * 0.62 );
}
#endif`
    );

    frag = frag.replace(
      '#include <opaque_fragment>',
      `#include <opaque_fragment>
if (uPrParams.w > 0.5) {
  // Luma-masked interior storefront glow so dark steel frames/mullions stay crisp black at night
  float sfLuma = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
  float sfMask = smoothstep(0.11, 0.45, sfLuma);
  float sfGain = (0.06 + 0.62 * uNightGlow) * sfMask;
  gl_FragColor.rgb += diffuseColor.rgb * vec3(1.04, 0.94, 0.80) * sfGain;
}
if (!all(lessThanEqual(abs(gl_FragColor.rgb), vec3(65504.0)))) {
  gl_FragColor.rgb = vec3(0.0);
} else {
  gl_FragColor.rgb = min(gl_FragColor.rgb, vec3(12.0));
}`
    );

    frag = frag.replace(
      '#include <roughnessmap_fragment>',
      `#include <roughnessmap_fragment>
if (uPrParams.w > 1.5) {
  roughnessFactor = max(roughnessFactor, 0.78);
}
if (uPrParams.z > 0.001) {
  float prRoughNoise = prNoise3(prWorldPos * 1.45 + vec3(4.2, 1.7, 8.9));
  roughnessFactor = clamp(roughnessFactor + (prRoughNoise - 0.5) * uPrParams.z, 0.04, 0.99);
  if (uWetness > 0.001) {
    float puddleNoise = prNoise3(prWorldPos * 0.42 + vec3(9.1, 0.0, 3.7));
    float isUp = smoothstep(0.88, 0.97, prWorldNormal.y);
    float puddle = smoothstep(0.50, 0.65, puddleNoise) * isUp * uWetness;
    float dampRough = mix(roughnessFactor, max(0.14, roughnessFactor * 0.42), uWetness);
    roughnessFactor = mix(dampRough, 0.032, puddle);
  }
}`
    );

    shader.fragmentShader = frag;
  };
}

/**
 * Creates the v3 Hyperrealistic PBR, 3-Band GI & Analytical Photometric Shader Engine.
 */
export function createPhotorealMaterialEngine(renderer, { isMobile = false, qualityProfile = null } = {}) {
  installPcssShadowShaderChunk();

  const maxAniso = Math.min(16, renderer?.capabilities?.getMaxAnisotropy?.() || 8);
  let activeTier = qualityProfile?.id || (isMobile ? 'mobile' : 'ultra');
  let hexTiling = qualityProfile ? Boolean(qualityProfile.hexTiling) : !isMobile;
  let microDetail = qualityProfile ? Boolean(qualityProfile.microDetail) : !isMobile;

  const iesLutTex = createIesPhotometricTexture();
  const rigUniforms = createStorefrontAndIesUniforms(iesLutTex);

  const sharedUniforms = {
    uUpperDeckY: { value: -999.0 },
    uWetness: { value: 0.0 },
    uNightGlow: { value: 0.0 },
    uTime: { value: 0.0 },
    uMicroDetailTex: { value: null },
    rigUniforms,
  };

  const texLoader = new THREE.TextureLoader();
  const microTex = texLoader.load('./textures/micro_detail_dual_normal.png');
  microTex.wrapS = THREE.RepeatWrapping;
  microTex.wrapT = THREE.RepeatWrapping;
  microTex.colorSpace = THREE.NoColorSpace;
  microTex.anisotropy = Math.min(8, maxAniso);
  sharedUniforms.uMicroDetailTex.value = microTex;

  let waterNormalRef = null;
  const shopfrontMaterials = [];

  function ownsTexture(tex) {
    return Boolean(tex && (tex === microTex || tex === iesLutTex));
  }

  function setActiveScene(sceneId, metadata = null, lanternPositions = []) {
    sharedUniforms.uUpperDeckY.value = sceneId === 'gernikako-arbola-plaza' ? 4.35 : -999.0;
    applySceneLightRigUniforms(rigUniforms, sceneId, metadata, lanternPositions);
  }

  function setWetness(w) {
    sharedUniforms.uWetness.value = Math.max(0, Math.min(1, Number.isFinite(w) ? w : 0));
  }

  function setNightGlow(g) {
    const val = Math.max(0, Math.min(1, Number.isFinite(g) ? g : 0));
    sharedUniforms.uNightGlow.value = val;
    rigUniforms.uNightGiStrength.value = val;
    for (let i = 0; i < shopfrontMaterials.length; i += 1) {
      const m = shopfrontMaterials[i];
      if ('emissiveIntensity' in m) {
        const base = m.userData?.__sfEmBase ?? 0.14;
        const gain = m.userData?.__sfEmGain ?? 0.88;
        m.emissiveIntensity = base + gain * val;
      }
    }
  }

  function setSolarBounce(strength, color = null) {
    rigUniforms.uSunBounceStrength.value = Math.max(0, Math.min(1.6, Number.isFinite(strength) ? strength : 0.72));
    if (color) {
      rigUniforms.uSunBounceColor.value.copy(color);
    }
  }

  function setQualityProfile(profile) {
    if (!profile) return;
    activeTier = profile.id || activeTier;
    hexTiling = Boolean(profile.hexTiling);
    microDetail = Boolean(profile.microDetail);
  }

  function enhanceRoot(root, sceneId = '', metadata = null, lanternPositions = []) {
    if (!root || typeof root.traverse !== 'function') return;

    setActiveScene(sceneId, metadata, lanternPositions);
    shopfrontMaterials.length = 0;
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
          const isLitShopfront = /escaparate|vidrio_polita|aspace_entrada_vidrio/i.test(mat.name || '');
          const isSelfLitSign = /ikastola_rotulo/i.test(mat.name || '');
          if (isLitShopfront) {
            mat.emissiveMap = null;
            mat.emissiveIntensity = 0;
          } else if (isSelfLitSign && mat.map) {
            mat.emissiveMap = mat.map;
            mat.emissive.set('#EAF0F8');
            mat.userData.__sfEmBase = 0.05;
            mat.userData.__sfEmGain = 0.34;
            shopfrontMaterials.push(mat);
            mat.emissiveIntensity = 0.05 + 0.34 * sharedUniforms.uNightGlow.value;
          }
          if (!mat.transparent) {
            injectHyperrealShader(mat, archetype, sharedUniforms, {
              tier: activeTier,
              hexTiling: false,
              microDetail: false,
              isSignOrArt: true,
              isLitShopfront,
            });
          }
          mat.needsUpdate = true;
          continue;
        }

        if (archetype === 'glass_window') {
          mat.roughness = mat.transparent ? 0.05 : 0.04;
          mat.metalness = 0.16;
          const isAspaceEntrada = /aspace_entrada_vidrio/i.test(mat.name || '');
          const isAspaceOscuro = /aspace_vidrio_oscuro/i.test(mat.name || '');
          if (isAspaceEntrada && mat.map) {
            // Transparent ASPACE lobby glass needs interior illuminated glow at night
            mat.emissiveMap = mat.map;
            mat.emissive.set('#FFE4BE');
            mat.userData.__sfEmBase = 0.14;
            mat.userData.__sfEmGain = 0.78;
            shopfrontMaterials.push(mat);
            mat.emissiveIntensity = 0.14 + 0.78 * sharedUniforms.uNightGlow.value;
          } else if (isAspaceOscuro) {
            mat.emissiveMap = null;
            mat.emissiveIntensity = 0;
          }
          if (!mat.transparent) {
            injectHyperrealShader(mat, archetype, sharedUniforms, {
              tier: activeTier,
              hexTiling: false,
              microDetail: false,
              isSignOrArt: Boolean(mat.map),
              isLitShopfront: isAspaceOscuro,
            });
          }
          mat.needsUpdate = true;
          continue;
        }

        if (archetype === 'water') {
          mat.roughness = 0.045;
          mat.metalness = 0.08;
          if (mat.normalMap) waterNormalRef = mat.normalMap;
          injectHyperrealShader(mat, archetype, sharedUniforms, {
            tier: activeTier,
            hexTiling: false,
            microDetail: false,
            isSignOrArt: true,
            isLitShopfront: false,
          });
          mat.needsUpdate = true;
          continue;
        }

        if (archetype === 'metal_forged') {
          mat.metalness = 0.26;
          mat.roughness = 0.90;
          if ('envMapIntensity' in mat) {
            mat.envMapIntensity = 0.28;
          }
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
    sharedUniforms.uTime.value = elapsedTime;
    if (waterNormalRef) {
      waterNormalRef.offset.set(elapsedTime * 0.035, elapsedTime * 0.022);
    }
  }

  function dispose() {
    microTex.dispose();
    iesLutTex.dispose();
    sharedUniforms.uMicroDetailTex.value = null;
    waterNormalRef = null;
    shopfrontMaterials.length = 0;
  }

  return {
    setActiveScene,
    setWetness,
    setNightGlow,
    setSolarBounce,
    setQualityProfile,
    enhanceRoot,
    ownsTexture,
    update,
    dispose,
  };
}
