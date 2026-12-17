import * as THREE from 'three';

// ============================================================================
// Universal Photorealistic PBR & World-Space Triplanar Material Engine
// Transforms all 4 Urretxu GLBs (275+ flat materials + tiled PBR materials)
// into photographic, micro-textured architectural & natural surfaces with zero
// seams, Sobel-derived normal maps, specular variation, and contact weathering.
// ============================================================================

function seededHash2D(ix, iy, seed) {
  const n = Math.sin(ix * 127.1 + iy * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function tileableValueNoise(x, y, period, seed) {
  const gx = x * period;
  const gy = y * period;
  const ix = Math.floor(gx);
  const iy = Math.floor(gy);
  const fx = gx - ix;
  const fy = gy - iy;

  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);

  const x0 = ((ix % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y0 = ((iy % period) + period) % period;
  const y1 = (y0 + 1) % period;

  const a = seededHash2D(x0, y0, seed);
  const b = seededHash2D(x1, y0, seed);
  const c = seededHash2D(x0, y1, seed);
  const d = seededHash2D(x1, y1, seed);

  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

function fbmTileable(nx, ny, basePeriod, octaves, seed) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let period = basePeriod;
  for (let o = 0; o < octaves; o++) {
    sum += tileableValueNoise(nx, ny, period, seed + o * 13.7) * amp;
    norm += amp;
    amp *= 0.5;
    period *= 2;
  }
  return sum / norm;
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function clampByte(v) {
  return v <= 0 ? 0 : v >= 255 ? 255 : v | 0;
}

/** Generate detail albedo (bright ~220-255 so mat.color tint stays authentic), Sobel normalMap, and roughnessMap. */
function buildArchetypeTextures(archetype, size, maxAniso, repeatXY = [4, 4]) {
  const heightField = new Float32Array(size * size);
  const albedoBytes = new Uint8ClampedArray(size * size * 4);
  const roughBytes = new Uint8ClampedArray(size * size * 4);
  const normalBytes = new Uint8ClampedArray(size * size * 4);

  let normalStrength = 2.2;

  for (let y = 0; y < size; y++) {
    const ny = y / size;
    for (let x = 0; x < size; x++) {
      const nx = x / size;
      const idx = y * size + x;
      const idx4 = idx * 4;

      const micro = tileableValueNoise(nx, ny, 48, 3.1);
      const mid = fbmTileable(nx, ny, 8, 3, 7.4);
      const macro = fbmTileable(nx, ny, 3, 2, 19.2);

      let h = 0.5;
      let lum = 0.94;
      let rough = 0.84;

      if (archetype === 'stone_ashlar') {
        normalStrength = 2.6;
        const rows = 4;
        const rowF = ny * rows;
        const rowI = Math.floor(rowF);
        const rowU = rowF - rowI;
        const colF = nx * 2 + (rowI % 2) * 0.5;
        const colI = Math.floor(colF) % 2;
        const colU = colF - Math.floor(colF);
        const mortar = Math.min(Math.min(rowU, 1 - rowU) * 2.0, Math.min(colU, 1 - colU));
        const bevel = clamp01(mortar / 0.085);
        const blockHash = seededHash2D(colI, rowI, 41.0);
        const mineral = fbmTileable(nx * 1.4, ny * 1.4, 16, 3, 11.3);
        const grain = 0.72 * mineral + 0.28 * micro;
        h = (0.28 + 0.72 * bevel) * (0.65 + 0.35 * grain);
        lum = 0.82 + 0.16 * bevel * (0.85 + 0.18 * (blockHash - 0.5) + 0.14 * (grain - 0.5));
        rough = clamp01(0.76 + (1 - bevel) * 0.18 + (grain - 0.5) * 0.12);
      } else if (archetype === 'granite_paving') {
        normalStrength = 2.4;
        const rows = 6;
        const rowF = ny * rows;
        const rowI = Math.floor(rowF);
        const rowU = rowF - rowI;
        const colF = nx * 4 + (rowI % 2) * 0.5;
        const colI = Math.floor(colF) % 4;
        const colU = colF - Math.floor(colF);
        const seam = Math.min(Math.min(rowU, 1 - rowU) * 1.5, Math.min(colU, 1 - colU));
        const bevel = clamp01(seam / 0.065);
        const tileVar = seededHash2D(colI, rowI, 67.2);
        const speck = seededHash2D(x & 255, y & 255, 5.7);
        const bush = 0.55 * micro + 0.45 * speck;
        h = (0.22 + 0.78 * bevel) * (0.72 + 0.28 * bush);
        lum = 0.79 + 0.19 * bevel * (0.86 + 0.14 * (tileVar - 0.5) + 0.16 * (bush - 0.5));
        rough = clamp01(0.70 + (1 - bevel) * 0.22 + (bush - 0.5) * 0.14);
      } else if (archetype === 'brick') {
        normalStrength = 2.8;
        const rows = 10;
        const cols = 4;
        const rowF = ny * rows;
        const rowI = Math.floor(rowF);
        const rowU = rowF - rowI;
        const colF = nx * cols + (rowI % 2) * 0.5;
        const colI = Math.floor(colF) % cols;
        const colU = colF - Math.floor(colF);
        const seam = Math.min(Math.min(rowU, 1 - rowU) * 2.2, Math.min(colU, 1 - colU));
        const bevel = clamp01(seam / 0.14);
        const kilnVar = seededHash2D(colI, rowI, 93.4);
        h = bevel * (0.7 + 0.3 * micro) + (1 - bevel) * 0.2;
        lum = 0.80 + 0.18 * bevel * (0.85 + 0.22 * (kilnVar - 0.5) + 0.10 * (micro - 0.5));
        rough = clamp01(0.78 + (1 - bevel) * 0.16 + (micro - 0.5) * 0.10);
      } else if (archetype === 'terracotta_roof') {
        normalStrength = 2.8;
        const barrel = 0.5 + 0.5 * Math.sin(nx * Math.PI * 16);
        const overlap = (ny * 8) % 1;
        const step = overlap < 0.08 ? overlap / 0.08 : 1.0;
        h = barrel * 0.72 + step * 0.20 + micro * 0.08;
        lum = 0.84 + 0.14 * barrel * step + 0.06 * (macro - 0.5);
        rough = clamp01(0.66 + (1 - barrel) * 0.16 + (micro - 0.5) * 0.12);
      } else if (archetype === 'slate_roof') {
        normalStrength = 2.0;
        const rows = 8;
        const rowF = ny * rows;
        const rowI = Math.floor(rowF);
        const rowU = rowF - rowI;
        const colF = nx * 5 + (rowI % 2) * 0.5;
        const colI = Math.floor(colF) % 5;
        const edge = clamp01(Math.min(rowU, 1 - (rowU * 0.12)) / 0.10);
        const tileVar = seededHash2D(colI, rowI, 17.9);
        h = edge * 0.7 + mid * 0.2 + micro * 0.1;
        lum = 0.86 + 0.12 * edge + 0.08 * (tileVar - 0.5);
        rough = clamp01(0.46 + (micro - 0.5) * 0.14);
      } else if (archetype === 'wood') {
        normalStrength = 1.9;
        const grain = 0.5 + 0.5 * Math.sin(nx * Math.PI * 26 + mid * 5.2);
        const streak = tileableValueNoise(nx * 2, ny * 0.25, 16, 22.0);
        h = grain * 0.55 + streak * 0.35 + micro * 0.10;
        lum = 0.86 + 0.13 * grain * 0.6 + 0.06 * (streak - 0.5);
        rough = clamp01(0.56 + (1 - grain) * 0.16);
      } else if (archetype === 'metal_forged') {
        normalStrength = 1.5;
        h = 0.5 * mid + 0.5 * micro;
        lum = 0.90 + 0.09 * (micro - 0.5);
        rough = clamp01(0.36 + (mid - 0.5) * 0.14);
      } else if (archetype === 'metal_polished') {
        normalStrength = 0.9;
        const brush = tileableValueNoise(nx * 0.5, ny * 8.0, 24, 51.0);
        h = 0.7 * brush + 0.3 * micro;
        lum = 0.94 + 0.05 * (brush - 0.5);
        rough = clamp01(0.22 + (brush - 0.5) * 0.10);
      } else if (archetype === 'grass_earth') {
        normalStrength = 2.0;
        const blade = tileableValueNoise(nx, ny, 64, 71.0);
        h = 0.45 * blade + 0.35 * mid + 0.20 * macro;
        lum = 0.84 + 0.15 * blade + 0.08 * (macro - 0.5);
        rough = clamp01(0.86 + (blade - 0.5) * 0.10);
      } else if (archetype === 'foliage') {
        normalStrength = 2.3;
        const leaf = tileableValueNoise(nx, ny, 40, 88.0);
        h = 0.6 * leaf + 0.4 * mid;
        lum = 0.82 + 0.17 * leaf + 0.08 * (macro - 0.5);
        rough = clamp01(0.74 + (1 - leaf) * 0.16);
      } else if (archetype === 'glass_window') {
        normalStrength = 0.45;
        const drape = 0.5 + 0.5 * Math.sin(nx * Math.PI * 10);
        const room = macro * 0.6 + drape * 0.4;
        h = 0.5 + (mid - 0.5) * 0.12;
        lum = 0.78 + 0.20 * room;
        rough = clamp01(0.05 + micro * 0.04);
      } else if (archetype === 'water') {
        normalStrength = 1.3;
        const r1 = 0.5 + 0.5 * Math.sin((nx * 6 + ny * 2) * Math.PI * 2 + mid * 2.4);
        const r2 = 0.5 + 0.5 * Math.cos((nx * 3 - ny * 7) * Math.PI * 2 + micro * 1.8);
        h = 0.55 * r1 + 0.45 * r2;
        lum = 0.94 + 0.06 * r1;
        rough = 0.045;
      } else {
        // plaster_stucco (default architectural plaster/concrete)
        normalStrength = 1.4;
        h = 0.45 * mid + 0.35 * micro + 0.20 * macro;
        lum = 0.89 + 0.10 * (mid - 0.5) + 0.06 * (macro - 0.5);
        rough = clamp01(0.80 + (micro - 0.5) * 0.12);
      }

      heightField[idx] = h;
      const ab = clampByte(lum * 255);
      albedoBytes[idx4] = ab;
      albedoBytes[idx4 + 1] = ab;
      albedoBytes[idx4 + 2] = ab;
      albedoBytes[idx4 + 3] = 255;

      const rb = clampByte(rough * 255);
      roughBytes[idx4] = rb;
      roughBytes[idx4 + 1] = rb;
      roughBytes[idx4 + 2] = rb;
      roughBytes[idx4 + 3] = 255;
    }
  }

  // Sobel tangent-space normal map generation
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;

      const tl = heightField[ym * size + xm];
      const t = heightField[ym * size + x];
      const tr = heightField[ym * size + xp];
      const l = heightField[y * size + xm];
      const r = heightField[y * size + xp];
      const bl = heightField[yp * size + xm];
      const b = heightField[yp * size + x];
      const br = heightField[yp * size + xp];

      const dX = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dY = (bl + 2 * b + br) - (tl + 2 * t + tr);

      let nxv = -dX * normalStrength;
      let nyv = -dY * normalStrength;
      let nzv = 1.0;
      const invLen = 1.0 / Math.hypot(nxv, nyv, nzv);
      nxv *= invLen;
      nyv *= invLen;
      nzv *= invLen;

      const idx4 = (y * size + x) * 4;
      normalBytes[idx4] = clampByte((nxv * 0.5 + 0.5) * 255);
      normalBytes[idx4 + 1] = clampByte((nyv * 0.5 + 0.5) * 255);
      normalBytes[idx4 + 2] = clampByte((nzv * 0.5 + 0.5) * 255);
      normalBytes[idx4 + 3] = 255;
    }
  }

  const makeTex = (bytes, isColor) => {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const imgData = ctx.createImageData(size, size);
    imgData.data.set(bytes);
    ctx.putImageData(imgData, 0, 0);
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatXY[0], repeatXY[1]);
    tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.anisotropy = maxAniso;
    tex.needsUpdate = true;
    return tex;
  };

  return {
    detailMap: makeTex(albedoBytes, true),
    normalMap: makeTex(normalBytes, false),
    roughnessMap: makeTex(roughBytes, false),
  };
}

function classifyMaterial(matName, mat) {
  const n = (matName || '').toLowerCase();

  // Preserve glowing emissives & photo signage untouched in base color
  if (
    /luz_farola|_led_|navidad_oro|opticalia_turquesa|destello|sol_pixel/i.test(n) ||
    (mat.emissive && (mat.emissive.r + mat.emissive.g + mat.emissive.b) > 0.45 && (mat.emissiveIntensity ?? 1) > 0.5)
  ) {
    return 'emissive_skip';
  }
  if (
    /^(mat_rotulo_|mat_escaparate_|mat_cartel_|mat_placa_|mat_dispensador_|mat_panel_|mat_bandera_|mat_mural_|mat_arqueta_|mat_vidrio_polita|mat_cruz_|mat_ikastola_rotulo|pbr_material)/i.test(n)
  ) {
    return 'photo_sign';
  }

  if (/fuente_agua|agua|chorro/i.test(n)) return 'water';
  if (/cristal|vidrio|lucernario/i.test(n)) return 'glass_window';
  if (/teja|terracota/i.test(n)) return 'terracotta_roof';
  if (/mansarda|pizarra/i.test(n)) return 'slate_roof';
  if (/ladrillo/i.test(n)) return 'brick';
  if (/granito|losa|adoquin|escalon|junta|asfalto|explanada|paso_cebra/i.test(n)) return 'granite_paving';
  if (/sillar|arenisca|piedra|roca|caliza|estatua|muro|enjuta|zocalo|pilar/i.test(n)) return 'stone_ashlar';
  if (/madera|alero|corteza|tronco|mirador|composite|soportal_entreplanta|gradas_hormigon/i.test(n)) return 'wood';
  if (/inox|laton|bronce|aluminio|galvanizado|navidad_plata|metal|campana/i.test(n)) return 'metal_polished';
  if (/forja|antracita|acero|persiana|chapa|drenaje|hierro|barandilla|silla|poltsa|reciclaje_antracita/i.test(n)) return 'metal_forged';
  if (/copa|hojas|topiario|matorral|arbusto/i.test(n)) return 'foliage';
  if (/cesped|hierba|tierra|monte|ladera/i.test(n)) return 'grass_earth';
  return 'plaster_stucco';
}

const ARCHETYPE_REPEAT = {
  stone_ashlar: [2.5, 2.5],
  granite_paving: [4.5, 4.5],
  plaster_stucco: [3.5, 3.5],
  brick: [3.5, 3.5],
  terracotta_roof: [4.0, 4.0],
  slate_roof: [4.0, 4.0],
  wood: [3.0, 3.0],
  metal_forged: [4.0, 4.0],
  metal_polished: [4.0, 4.0],
  grass_earth: [6.0, 6.0],
  foliage: [3.0, 3.0],
  glass_window: [2.0, 2.0],
  water: [4.0, 4.0],
};

function injectWorldTriplanarShader(mat, archetype, sharedUniforms) {
  if (mat.userData.__prEnhanced) return;
  if (!mat.isMeshStandardMaterial && !mat.isMeshPhysicalMaterial) return;

  mat.userData.__prEnhanced = true;
  const hasMap = Boolean(mat.map);
  const strengthAlbedo = hasMap ? 0.085 : 0.14;
  const strengthRough = hasMap ? 0.07 : 0.12;
  const cacheKey = `pr_v1_${archetype}_${hasMap ? 'm' : 'f'}`;

  mat.customProgramCacheKey = () => cacheKey;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uUpperDeckY = sharedUniforms.uUpperDeckY;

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
prWorldNormal = normalize(mat3(modelMatrix) * prLn);`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uUpperDeckY;
varying vec3 prWorldPos;
varying vec3 prWorldNormal;

float prHash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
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
}`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  float prMacro = prNoise3(prWorldPos * 0.24);
  float prMid = prNoise3(prWorldPos * 1.65);
  float prMicro = prNoise3(prWorldPos * 7.80);
  float prVar = (prMacro - 0.5) * 0.55 + (prMid - 0.5) * 0.30 + (prMicro - 0.5) * 0.15;

  // Ground-contact AO & splash patina near plaza ground y=0 and upper Labeaga deck (when active)
  float prVert = 1.0 - smoothstep(0.35, 0.78, abs(prWorldNormal.y));
  float prD0 = smoothstep(0.0, 0.45, max(0.0, prWorldPos.y));
  float prD4 = smoothstep(0.0, 0.45, abs(prWorldPos.y - uUpperDeckY));
  float prContact = mix(1.0, 0.84 + 0.16 * min(prD0, prD4), prVert);

  // Subtle soffit/eave sky bounce modulation
  float prHemiShade = mix(0.87, 1.04, smoothstep(-0.7, 0.55, prWorldNormal.y));

  // Warm/cool natural pigment shift
  vec3 prTint = mix(vec3(0.955, 0.968, 1.025), vec3(1.035, 1.005, 0.960), prMacro);
  diffuseColor.rgb *= prTint * (1.0 + prVar * ${strengthAlbedo.toFixed(3)}) * prContact * prHemiShade;
}`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
{
  float prRoughNoise = prNoise3(prWorldPos * 1.35 + vec3(4.2, 1.7, 8.9));
  roughnessFactor = clamp(roughnessFactor + (prRoughNoise - 0.5) * ${strengthRough.toFixed(3)}, 0.04, 0.99);
}`
      );
  };
}

/**
 * Creates a reusable engine that upgrades GLB materials across all 4 Urretxu scenes
 * into photorealistic PBR + world-space triplanar shaded surfaces.
 */
export function createPhotorealMaterialEngine(renderer, { isMobile = false } = {}) {
  const maxAniso = Math.min(8, renderer?.capabilities?.getMaxAnisotropy?.() || 4);
  const texSize = isMobile ? 256 : 512;
  const cache = new Map();
  const ownedTextures = new Set();
  const sharedUniforms = { uUpperDeckY: { value: -999.0 } };
  let waterNormalRef = null;

  function getPack(archetype) {
    if (cache.has(archetype)) return cache.get(archetype);
    const repeat = ARCHETYPE_REPEAT[archetype] || [4.0, 4.0];
    const pack = buildArchetypeTextures(archetype, texSize, maxAniso, repeat);
    if (pack.detailMap) ownedTextures.add(pack.detailMap);
    if (pack.normalMap) ownedTextures.add(pack.normalMap);
    if (pack.roughnessMap) ownedTextures.add(pack.roughnessMap);
    if (archetype === 'water') {
      waterNormalRef = pack.normalMap;
    }
    cache.set(archetype, pack);
    return pack;
  }

  function ownsTexture(tex) {
    return Boolean(tex && ownedTextures.has(tex));
  }

  function setActiveScene(sceneId) {
    sharedUniforms.uUpperDeckY.value = sceneId === 'gernikako-arbola-plaza' ? 4.35 : -999.0;
  }

  function enhanceRoot(root, sceneId = '') {
    if (!root || typeof root.traverse !== 'function') return;

    setActiveScene(sceneId);
    const visitedMats = new Set();

    root.traverse((node) => {
      if (!node.isMesh || !node.material) return;
      const hasUv = Boolean(node.geometry?.attributes?.uv);
      const mats = Array.isArray(node.material) ? node.material : [node.material];

      for (const mat of mats) {
        if (!mat || visitedMats.has(mat)) continue;
        visitedMats.add(mat);
        if (!mat.isMeshStandardMaterial && !mat.isMeshPhysicalMaterial) continue;

        const archetype = classifyMaterial(mat.name, mat);
        if (archetype === 'emissive_skip') continue;

        // Clear excess plastic specular, calibrate reflection environment intensity
        if ('envMapIntensity' in mat) {
          mat.envMapIntensity = archetype === 'glass_window' || archetype === 'water'
            ? 2.25
            : archetype.startsWith('metal_')
              ? 1.35
              : 0.95;
        }

        if (archetype === 'photo_sign') {
          if (mat.map) {
            mat.map.anisotropy = maxAniso;
            mat.map.needsUpdate = true;
          }
          mat.needsUpdate = true;
          continue;
        }

        const pack = getPack(archetype);

        if (archetype === 'glass_window') {
          // Keep compatible with nightWindows.js (which clones glass_window & animates emissive)
          mat.roughness = mat.transparent ? 0.06 : 0.05;
          mat.metalness = 0.14;
          if (!mat.map && hasUv && !mat.transparent) {
            mat.map = pack.detailMap;
          }
          if (!mat.normalMap && hasUv) {
            mat.normalMap = pack.normalMap;
            mat.bumpMap = null;
            mat.normalScale?.set(0.35, 0.35);
          }
          mat.needsUpdate = true;
          continue;
        }

        if (archetype === 'water') {
          mat.roughness = 0.045;
          mat.metalness = 0.08;
          if (hasUv) {
            mat.normalMap = pack.normalMap;
            mat.bumpMap = null;
            mat.normalScale?.set(0.75, 0.75);
          }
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

        // Boost existing PBR maps or assign procedural mineral detail + Sobel normal/roughness
        if (mat.map) {
          mat.map.anisotropy = maxAniso;
          mat.map.needsUpdate = true;
          if (mat.normalMap) {
            mat.normalMap.anisotropy = maxAniso;
            mat.normalScale?.set(1.15, 1.15);
          } else if (hasUv) {
            mat.normalMap = pack.normalMap;
            mat.bumpMap = null;
            mat.normalScale?.set(0.70, 0.70);
          }
          if (mat.roughnessMap) {
            mat.roughnessMap.anisotropy = maxAniso;
          } else if (hasUv) {
            mat.roughnessMap = pack.roughnessMap;
            mat.roughness = 1.0;
          }
        } else if (hasUv) {
          // Flat material WITH UVs -> bind subtle detail map (keeps exact base hue) + normal + roughness
          mat.map = pack.detailMap;
          if (!mat.normalMap) {
            mat.normalMap = pack.normalMap;
            mat.bumpMap = null;
            mat.normalScale?.set(0.85, 0.85);
          }
          if (!mat.roughnessMap) {
            mat.roughnessMap = pack.roughnessMap;
            mat.roughness = 1.0;
          }
        }

        // Inject world-space triplanar macro weathering + ground-contact AO for ALL opaque materials
        // (crucial both for UV-less meshes in plaza.glb and removing any UV tile repetition!)
        if (!mat.transparent) {
          injectWorldTriplanarShader(mat, archetype, sharedUniforms);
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
    for (const pack of cache.values()) {
      pack.detailMap?.dispose();
      pack.normalMap?.dispose();
      pack.roughnessMap?.dispose();
    }
    cache.clear();
    ownedTextures.clear();
    waterNormalRef = null;
  }

  return {
    setActiveScene,
    enhanceRoot,
    ownsTexture,
    update,
    dispose,
  };
}
