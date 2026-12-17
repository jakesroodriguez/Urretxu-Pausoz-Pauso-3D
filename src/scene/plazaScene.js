import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { getSharedDracoLoader } from '../utils/sharedDraco.js';
import { isMobileDevice } from '../utils/device.js';
import { createHyperSky } from './hyperSky.js';
import { createPhotorealMaterialEngine } from './photorealMaterials.js';
import { createPostProcessing } from './postProcessing.js';
import { DEFAULT_SCENE_ID, DEFAULT_TIME_OF_DAY, GOLDEN_HOUR_PRESETS } from './lighting/goldenHour.js';

// ============================================================================
// Camera Optics — iPhone 0.5x (13mm eq.) + 1x (26mm eq.)
// ============================================================================

export const DEFAULT_LENS = '0.5x';

export const LENS_PRESETS = {
  '0.5x': { eqMm: 13, portraitFov: 96, landscapeFov: 84 }, // vFOV deg
  '1x': { eqMm: 26, portraitFov: 76, landscapeFov: 62 }, // vFOV deg
};

const FOV_DAMP_RATE = 10; // s^-1 (~99% settled in 0.46s)

export function smoothstep(edge0, edge1, x) {
  const u = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return u * u * (3 - 2 * u);
}

export function computeTargetFov(lens, aspect) {
  const preset = LENS_PRESETS[lens] || LENS_PRESETS[DEFAULT_LENS];
  const safeAspect = Math.max(0.35, Number.isFinite(aspect) ? aspect : 16 / 9);
  const t = smoothstep(0.68, 1.05, safeAspect);
  return preset.portraitFov + (preset.landscapeFov - preset.portraitFov) * t;
}

// ============================================================================
// Constants & Presets (Day / Sunset / Night)
// ============================================================================

const VALID_MODES = new Set(['day', 'sunset', 'night']);

// Matches Blender sky_01_pixel_dome_shader.py sun position (-12.5, 29.5, 20.5)
// converted from Blender Z-up to glTF/Three.js Y-up: (X, Z, -Y) => (-12.5, 20.5, -29.5)
const DAY_SUN_DIR = new THREE.Vector3(-12.5, 20.5, -29.5).normalize();
const NIGHT_MOON_DIR = new THREE.Vector3(24.0, 34.0, 22.0).normalize();

const SANDSTONE_MATERIAL_RE =
  /^(MAT_Ayto_Sillar_|MAT_Piedra_|MAT_Losa_Plaza|MAT_Estatua_Piedra)/i;
const LANTERN_MATERIAL_RE = /Luz_Farola/i;
const CLOUD_OR_SKY_RE = /Cloud|Nube|Col_06/i;
const SUN_OR_SPARKLE_RE = /Sol_Pixel|Destello_Pixel/i;
const NO_SHADOW_CASTER_RE =
  /_NoShadow|Pavimento_Losas|Base_Tierra|Base_Bordillo|Parterre_Central_Cesped|Parterre_Central_Bordillo|Escalinata_Portico|Fuente_Oeste_Agua|Geranios|Flores|Detalle|Jardineras|Placa_Institucional|Anilla_Central|Canalones|Iglesia_Campana_|M01_Explanada_Adoquin|M01_Arquetas|M01_Talud|M01_Base_Trasera|M01_Ladera_Este(?!_Arbustos)|M01_Valla_Galvanizada|M01_Ladera_Extendida|M01_Montes_Horizonte|Hierba_Campa|Hojas_Caidas|Ikastola_Rotulo|Ikastola_Barandillas|Cesped_Iglesia|Iglesia_Silleria_Almohadillada|Iglesia_Plomos_Vidrieras|Prop_|Bicicleta_|Bolardos_|Alcorques_|Static_Col_01_Plaza|Static_Col_07_Props/i;
const FOLIAGE_NO_SHADOW_RE =
  /Arbol_.*_Copa|Copas_Merged|M01_Ladera_Este_Arbustos|Follaje_|Hierba_Campa/i;
const NO_SHADOW_MATERIAL_RE =
  /^(MAT_Cristal_Oscuro|MAT_Ayto_Cristal_|MAT_Luz_Farola|MAT_Fuente_Agua|MAT_Verde_Cesped|MAT_Junta_Tierra)/i;

const TIME_PRESETS = {
  day: {
    // Hyperrealistic Atlantic/Basque clear daytime atmosphere
    zenithColor: '#1A52C6',
    midSkyColor: '#4E95EB',
    horizonColor: '#CBE3FA',
    horizonSunColor: '#F7EFE0',
    groundColor: '#BCCCD9',
    sunDir: DAY_SUN_DIR,
    sunCoreColor: '#FFFDF5',
    sunMidColor: '#FFE8A6',
    sunCoronaColor: '#FFD27A',
    sunGlowStrength: 0.44,
    cloudSunColor: '#FFFDF8',
    cloudAmbientTop: '#8EB8E6',
    cloudAmbientBot: '#6A82A0',
    cirrusColor: '#F6FAFF',
    sunsetFactor: 0.0,
    nightFactor: 0.0,
    envIntensity: 0.62,

    // Lighting
    keyColor: '#FFF6E6',
    keyIntensity: 3.15,
    keyPos: new THREE.Vector3(-24, 42, -34),

    hemiSky: '#B8DCFF',
    hemiGround: '#9E856B',
    hemiIntensity: 0.56,

    fillColor: '#C4DEFF',
    fillIntensity: 0.22,
    fillPos: new THREE.Vector3(28, 18, 30),

    fogColor: '#D2E6F9',
    fogDensity: 0.0032,
    exposure: 1.02,

    lanternLightIntensity: 0.0,
    lanternEmissiveIntensity: 0.25,
    cloudTint: '#FFFFFF',
  },

  night: {
    // Hyperrealistic clear Basque midnight sky (deep starlight navy + realistic silver moonlight)
    zenithColor: '#02050E',
    midSkyColor: '#071124',
    horizonColor: '#14223C',
    horizonSunColor: '#1C3052',
    groundColor: '#060A13',
    sunDir: NIGHT_MOON_DIR,
    sunCoreColor: '#F5F9FF',
    sunMidColor: '#DCEAFF',
    sunCoronaColor: '#7CA8DE',
    sunGlowStrength: 0.30,
    cloudSunColor: '#7EA5D6',
    cloudAmbientTop: '#0B162C',
    cloudAmbientBot: '#12203A',
    cirrusColor: '#486694',
    sunsetFactor: 0.0,
    nightFactor: 1.0,
    envIntensity: 0.34,

    // Lighting
    keyColor: '#82ACEB',
    keyIntensity: 0.64,
    keyPos: new THREE.Vector3(24, 38, 26),

    hemiSky: '#243C6E',
    hemiGround: '#131926',
    hemiIntensity: 0.46,

    fillColor: '#324C7E',
    fillIntensity: 0.22,
    fillPos: new THREE.Vector3(-24, 16, -24),

    fogColor: '#0E172C',
    fogDensity: 0.0076,
    exposure: 1.02,

    lanternLightIntensity: 17.5,
    lanternEmissiveIntensity: 3.8,
    cloudTint: '#364A73',
  },
};

// ============================================================================
// Procedural Mineral Micro-Noise Texture Helpers
// ============================================================================

function seededNoise2D(ix, iy, seed) {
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

  const a = seededNoise2D(x0, y0, seed);
  const b = seededNoise2D(x1, y0, seed);
  const c = seededNoise2D(x0, y1, seed);
  const d = seededNoise2D(x1, y1, seed);

  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

/**
 * Generates a lightweight reusable tileable sandstone/mineral bump + roughness
 * CanvasTexture pair (128x128 on mobile, 256x256 on desktop) so exported
 * Blender sandstone and plaza flagstones keep crisp mineral grain.
 */
function createMineralTextures(maxAnisotropy, isMobile = false) {
  const size = isMobile ? 128 : 256;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bumpCtx = bumpCanvas.getContext('2d');
  const bumpImg = bumpCtx.createImageData(size, size);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const roughCtx = roughCanvas.getContext('2d');
  const roughImg = roughCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const ny = y / size;
    for (let x = 0; x < size; x++) {
      const nx = x / size;

      // Multi-octave tileable mineral noise + subtle horizontal stone strata
      const oct1 = tileableValueNoise(nx, ny, 8, 1.0);
      const oct2 = tileableValueNoise(nx, ny, 24, 2.0);
      const oct3 = tileableValueNoise(nx, ny, 64, 3.0);
      const strata = tileableValueNoise(nx * 0.5, ny * 2.0, 12, 4.0);
      const speckle = seededNoise2D(x, y, 5.0);

      const h =
        oct1 * 0.28 +
        oct2 * 0.30 +
        oct3 * 0.24 +
        strata * 0.10 +
        speckle * 0.08;

      const idx = (y * size + x) * 4;
      const bumpByte = Math.max(0, Math.min(255, Math.round(h * 255)));
      bumpImg.data[idx] = bumpByte;
      bumpImg.data[idx + 1] = bumpByte;
      bumpImg.data[idx + 2] = bumpByte;
      bumpImg.data[idx + 3] = 255;

      // Keep roughness high & subtle (0.80 .. 1.0 multiplier) so stone stays matte
      const roughByte = Math.max(204, Math.min(255, Math.round((0.8 + (1.0 - h) * 0.2) * 255)));
      roughImg.data[idx] = roughByte;
      roughImg.data[idx + 1] = roughByte;
      roughImg.data[idx + 2] = roughByte;
      roughImg.data[idx + 3] = 255;
    }
  }

  bumpCtx.putImageData(bumpImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);

  const configureTex = (canvasEl) => {
    const tex = new THREE.CanvasTexture(canvasEl);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(6, 6);
    tex.colorSpace = THREE.NoColorSpace;
    tex.anisotropy = isMobile
      ? Math.min(2, maxAnisotropy || 2)
      : Math.min(8, maxAnisotropy || 4);
    tex.needsUpdate = true;
    return tex;
  };

  return {
    bumpMap: configureTex(bumpCanvas),
    roughnessMap: configureTex(roughCanvas),
  };
}

// ============================================================================
// Utilities
// ============================================================================

function normalizePosition(entry) {
  if (!entry) return null;
  if (entry instanceof THREE.Vector3) return entry.clone();
  if (Array.isArray(entry) && entry.length >= 3) {
    const [x, y, z] = entry;
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
      return new THREE.Vector3(x, y, z);
    }
    return null;
  }
  if (typeof entry === 'object') {
    if (Array.isArray(entry.position)) return normalizePosition(entry.position);
    if (
      Number.isFinite(entry.x) &&
      Number.isFinite(entry.y) &&
      Number.isFinite(entry.z)
    ) {
      return new THREE.Vector3(entry.x, entry.y, entry.z);
    }
  }
  return null;
}

function getAncestorChainNames(obj, stopAt) {
  const names = [];
  let cur = obj;
  while (cur && cur !== stopAt) {
    if (cur.name) names.push(cur.name);
    cur = cur.parent;
  }
  return names;
}

function deduplicatePositions(positions, minDistance = 1.2) {
  const minDistSq = minDistance * minDistance;
  const out = [];
  for (const pos of positions) {
    let duplicate = false;
    for (const existing of out) {
      if (existing.distanceToSquared(pos) < minDistSq) {
        duplicate = true;
        break;
      }
    }
    if (!duplicate) out.push(pos);
  }
  return out;
}

/**
 * Greedy farthest-point sampling to spread limited point lights evenly across
 * the plaza footprint instead of clustering them around the first GLB meshes.
 */
function selectFarthestPointPositions(positions, maxCount) {
  if (positions.length <= maxCount) return positions.slice();
  if (maxCount <= 0) return [];

  const centroid = new THREE.Vector3();
  for (let i = 0; i < positions.length; i++) {
    centroid.add(positions[i]);
  }
  centroid.divideScalar(positions.length);

  let firstIdx = 0;
  let bestStartDistSq = -1;
  for (let i = 0; i < positions.length; i++) {
    const dSq = positions[i].distanceToSquared(centroid);
    if (dSq > bestStartDistSq) {
      bestStartDistSq = dSq;
      firstIdx = i;
    }
  }

  const chosen = [positions[firstIdx]];
  const used = new Uint8Array(positions.length);
  used[firstIdx] = 1;

  const minDistSq = new Float64Array(positions.length);
  for (let i = 0; i < positions.length; i++) {
    minDistSq[i] = used[i] ? -1 : positions[i].distanceToSquared(chosen[0]);
  }

  while (chosen.length < maxCount) {
    let nextIdx = -1;
    let farthestDistSq = -1;
    for (let i = 0; i < positions.length; i++) {
      if (used[i]) continue;
      if (minDistSq[i] > farthestDistSq) {
        farthestDistSq = minDistSq[i];
        nextIdx = i;
      }
    }
    if (nextIdx === -1) break;
    used[nextIdx] = 1;
    const picked = positions[nextIdx];
    chosen.push(picked);

    for (let i = 0; i < positions.length; i++) {
      if (used[i]) continue;
      const dSq = positions[i].distanceToSquared(picked);
      if (dSq < minDistSq[i]) {
        minDistSq[i] = dSq;
      }
    }
  }

  return chosen;
}

// ============================================================================
// Main Factory: createPlazaScene
// ============================================================================

export function createPlazaScene({ canvas, onProgress, initialTimeOfDay = DEFAULT_TIME_OF_DAY } = {}) {
  const targetCanvas = canvas || document.getElementById('plaza-canvas');
  if (!targetCanvas) {
    throw new Error('[plazaScene] No canvas element provided or found (#plaza-canvas).');
  }

  THREE.Cache.enabled = true;

  const initMode = VALID_MODES.has(String(initialTimeOfDay || '').toLowerCase())
    ? String(initialTimeOfDay).toLowerCase()
    : DEFAULT_TIME_OF_DAY;
  let lightingSceneId = DEFAULT_SCENE_ID;
  function getVisualPreset(mode) {
    return mode === DEFAULT_TIME_OF_DAY ? GOLDEN_HOUR_PRESETS[lightingSceneId] : TIME_PRESETS[mode];
  }
  const initPreset = getVisualPreset(initMode);

  const isMobile = isMobileDevice();
  const getDeviceDpr = () =>
    typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  const staticDprCap = Math.min(getDeviceDpr(), isMobile ? 1.5 : 2.0);
  const dprFloor = isMobile ? 1.0 : 1.25;

  const getSize = () => ({
    width: Math.max(1, targetCanvas.clientWidth || window.innerWidth),
    height: Math.max(1, targetCanvas.clientHeight || window.innerHeight),
  });

  const { width: initW, height: initH } = getSize();

  // --- Scene ---
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(initPreset.midSkyColor);
  scene.fog = new THREE.FogExp2(initPreset.fogColor, initPreset.fogDensity);
  scene.environmentIntensity = initPreset.envIntensity;

  // --- Camera (Adaptive iPhone 0.5x / 1x Lens) ---
  let activeLens = DEFAULT_LENS;
  const initAspect = initW / initH;
  let targetFov = computeTargetFov(activeLens, initAspect);
  const camera = new THREE.PerspectiveCamera(targetFov, initAspect, 0.1, 400);
  camera.position.set(0, 1.7, 14);

  // --- Renderer & Dynamic DPR Scaler State ---
  let currentDpr = Math.min(getDeviceDpr(), staticDprCap);
  let emaDt = 1 / 60;
  let lowFpsDuration = 0;
  let highFpsDuration = 0;
  let dprCooldown = 0;
  let resumeGraceTime = 1.0; // Skip initial warmup / tab-resume spikes

  const renderer = new THREE.WebGLRenderer({
    canvas: targetCanvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(currentDpr);
  renderer.setSize(initW, initH, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = initPreset.exposure;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;

  const onVisibilityChange = () => {
    resumeGraceTime = 1.0;
    lowFpsDuration = 0;
    highFpsDuration = 0;
    emaDt = 1 / 60;
  };
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange);
  }

  // --- Hyperrealistic Atmospheric Sky Dome + Volumetric Cloudscape ---
  const hyperSky = createHyperSky({ isMobile });
  const skyUniforms = hyperSky.uniforms;
  const skyDome = hyperSky.mesh;
  skyDome.userData.__skipGtao = true;
  scene.add(skyDome);

  // --- Lighting Rig ---
  const keyLight = new THREE.DirectionalLight(
    initPreset.keyColor,
    initPreset.keyIntensity
  );
  keyLight.name = 'Plaza_MainSunLight';
  keyLight.position.copy(initPreset.keyPos);
  keyLight.castShadow = true;
  const shadowSize = isMobile ? 1024 : 2048;
  keyLight.shadow.mapSize.set(shadowSize, shadowSize);
  keyLight.shadow.bias = -0.00025;
  keyLight.shadow.normalBias = 0.022;

  function configureShadowCamera() {
    const extent = GOLDEN_HOUR_PRESETS[lightingSceneId].shadowExtent;
    const shadowCamera = keyLight.shadow.camera;
    shadowCamera.left = shadowCamera.bottom = -extent;
    shadowCamera.right = shadowCamera.top = extent;
    shadowCamera.near = 0.5;
    shadowCamera.far = 120 + extent;
    keyLight.shadow.radius = isMobile ? 1.5 : 2.2;
    shadowCamera.updateProjectionMatrix();
  }
  configureShadowCamera();
  scene.add(keyLight);
  scene.add(keyLight.target);

  const hemiLight = new THREE.HemisphereLight(
    initPreset.hemiSky,
    initPreset.hemiGround,
    initPreset.hemiIntensity
  );
  hemiLight.name = 'Plaza_HemisphereFill';
  scene.add(hemiLight);

  const fillLight = new THREE.DirectionalLight(
    initPreset.fillColor,
    initPreset.fillIntensity
  );
  fillLight.name = 'Plaza_SecondaryFill';
  fillLight.position.copy(initPreset.fillPos);
  fillLight.castShadow = false;
  scene.add(fillLight);

  const lanternGroup = new THREE.Group();
  lanternGroup.name = 'Plaza_LanternLights';
  scene.add(lanternGroup);

  const photorealMaterials = createPhotorealMaterialEngine(renderer, { isMobile });
  const postProcessing = createPostProcessing({ renderer, scene, camera, isMobile });

  // --- Internal State ---
  let currentMode = initMode;
  let elapsedTime = 0;
  let plazaRoot = null;
  let hasVoxelSunInModel = false;
  let visualTransitionRemaining = 0;
  const SHADOW_UPDATE_INTERVAL = 0.05; // ~20 Hz (50ms) during active gameplay
  let shadowUpdateAccum = 0;

  const sceneCache = new Map();
  const preloadInflight = new Map();
  const cloudEntries = []; // { obj, basePos, speed, bobAmp, bobFreq, phase }
  const cloudMaterials = new Set();
  const voxelSunObjects = [];
  const voxelSparkleObjects = [];
  const lanternMaterials = new Set();
  const lanternLights = []; // { light, phase }

  let mineralTextures = null;

  // Target visual state for smooth time-of-day transitions
  const targetState = {
    zenithColor: new THREE.Color(initPreset.zenithColor),
    midSkyColor: new THREE.Color(initPreset.midSkyColor),
    horizonColor: new THREE.Color(initPreset.horizonColor),
    horizonSunColor: new THREE.Color(initPreset.horizonSunColor),
    groundColor: new THREE.Color(initPreset.groundColor),
    sunDir: initPreset.sunDir.clone(),
    sunCore: new THREE.Color(initPreset.sunCoreColor),
    sunMid: new THREE.Color(initPreset.sunMidColor),
    sunCorona: new THREE.Color(initPreset.sunCoronaColor),
    sunGlowStrength: initPreset.sunGlowStrength,
    cloudSunColor: new THREE.Color(initPreset.cloudSunColor),
    cloudAmbientTop: new THREE.Color(initPreset.cloudAmbientTop),
    cloudAmbientBot: new THREE.Color(initPreset.cloudAmbientBot),
    cirrusColor: new THREE.Color(initPreset.cirrusColor),
    sunsetFactor: initPreset.sunsetFactor,
    nightFactor: initPreset.nightFactor,
    envIntensity: initPreset.envIntensity,
    keyColor: new THREE.Color(initPreset.keyColor),
    keyIntensity: initPreset.keyIntensity,
    keyPos: initPreset.keyPos.clone(),
    hemiSky: new THREE.Color(initPreset.hemiSky),
    hemiGround: new THREE.Color(initPreset.hemiGround),
    hemiIntensity: initPreset.hemiIntensity,
    fillColor: new THREE.Color(initPreset.fillColor),
    fillIntensity: initPreset.fillIntensity,
    fillPos: initPreset.fillPos.clone(),
    fogColor: new THREE.Color(initPreset.fogColor),
    fogDensity: initPreset.fogDensity,
    exposure: initPreset.exposure,
    lanternLightIntensity: initPreset.lanternLightIntensity,
    lanternEmissiveIntensity: initPreset.lanternEmissiveIntensity,
    cloudTint: new THREE.Color(initPreset.cloudTint),
  };

  let currentLanternBaseIntensity = initPreset.lanternLightIntensity;
  let currentLanternEmissive = initPreset.lanternEmissiveIntensity;
  let pendingEnvCaptureMode = null;

  function syncSkyEnvironment(mode) {
    const cacheKey = mode === DEFAULT_TIME_OF_DAY ? lightingSceneId + ":" + mode : mode;
    const rt = hyperSky.captureEnvironment(renderer, cacheKey);
    if (rt && rt.texture) {
      scene.environment = rt.texture;
    }
  }

  function applyPresetTargets(mode, immediate = false) {
    const preset = getVisualPreset(mode);
    if (!preset) return;

    targetState.zenithColor.set(preset.zenithColor);
    targetState.midSkyColor.set(preset.midSkyColor);
    targetState.horizonColor.set(preset.horizonColor);
    targetState.horizonSunColor.set(preset.horizonSunColor);
    targetState.groundColor.set(preset.groundColor);
    targetState.sunDir.copy(preset.sunDir);
    targetState.sunCore.set(preset.sunCoreColor);
    targetState.sunMid.set(preset.sunMidColor);
    targetState.sunCorona.set(preset.sunCoronaColor);
    targetState.sunGlowStrength = preset.sunGlowStrength;
    targetState.cloudSunColor.set(preset.cloudSunColor);
    targetState.cloudAmbientTop.set(preset.cloudAmbientTop);
    targetState.cloudAmbientBot.set(preset.cloudAmbientBot);
    targetState.cirrusColor.set(preset.cirrusColor);
    targetState.sunsetFactor = preset.sunsetFactor;
    targetState.nightFactor = preset.nightFactor;
    targetState.envIntensity = preset.envIntensity;

    targetState.keyColor.set(preset.keyColor);
    targetState.keyIntensity = preset.keyIntensity;
    targetState.keyPos.copy(preset.keyPos);

    targetState.hemiSky.set(preset.hemiSky);
    targetState.hemiGround.set(preset.hemiGround);
    targetState.hemiIntensity = preset.hemiIntensity;

    targetState.fillColor.set(preset.fillColor);
    targetState.fillIntensity = preset.fillIntensity;
    targetState.fillPos.copy(preset.fillPos);

    targetState.fogColor.set(preset.fogColor);
    targetState.fogDensity = preset.fogDensity;
    targetState.exposure = preset.exposure;

    targetState.lanternLightIntensity = preset.lanternLightIntensity;
    targetState.lanternEmissiveIntensity = preset.lanternEmissiveIntensity;
    targetState.cloudTint.set(preset.cloudTint);

    if (immediate) {
      applyVisualLerp(1.0);
      visualTransitionRemaining = 0;
      pendingEnvCaptureMode = null;
      syncSkyEnvironment(mode);
      renderer.shadowMap.needsUpdate = true;
      shadowUpdateAccum = 0;
    } else {
      visualTransitionRemaining = 2.6;
      pendingEnvCaptureMode = mode;
      renderer.shadowMap.needsUpdate = true;
      shadowUpdateAccum = 0;
    }
    postProcessing.setTimeOfDay(mode);
  }

  function applyVisualLerp(alpha) {
    const a = THREE.MathUtils.clamp(alpha, 0, 1);

    skyUniforms.uZenithColor.value.lerp(targetState.zenithColor, a);
    skyUniforms.uMidSkyColor.value.lerp(targetState.midSkyColor, a);
    skyUniforms.uHorizonColor.value.lerp(targetState.horizonColor, a);
    skyUniforms.uHorizonSunColor.value.lerp(targetState.horizonSunColor, a);
    skyUniforms.uGroundColor.value.lerp(targetState.groundColor, a);

    skyUniforms.uSunDir.value.lerp(targetState.sunDir, a).normalize();
    hyperSky.updateSunBasis();
    skyUniforms.uSunCore.value.lerp(targetState.sunCore, a);
    skyUniforms.uSunMid.value.lerp(targetState.sunMid, a);
    skyUniforms.uSunCorona.value.lerp(targetState.sunCorona, a);
    skyUniforms.uSunGlowStrength.value = THREE.MathUtils.lerp(
      skyUniforms.uSunGlowStrength.value,
      targetState.sunGlowStrength,
      a
    );
    skyUniforms.uCloudSunColor.value.lerp(targetState.cloudSunColor, a);
    skyUniforms.uCloudAmbientTop.value.lerp(targetState.cloudAmbientTop, a);
    skyUniforms.uCloudAmbientBot.value.lerp(targetState.cloudAmbientBot, a);
    skyUniforms.uCirrusColor.value.lerp(targetState.cirrusColor, a);
    skyUniforms.uSunsetFactor.value = THREE.MathUtils.lerp(
      skyUniforms.uSunsetFactor.value,
      targetState.sunsetFactor,
      a
    );
    skyUniforms.uNightFactor.value = THREE.MathUtils.lerp(
      skyUniforms.uNightFactor.value,
      targetState.nightFactor,
      a
    );

    // Keep legacy Blender voxel sun/sparkles permanently hidden (replaced by hyperrealistic sky)
    for (const sunObj of voxelSunObjects) {
      sunObj.visible = false;
    }
    for (const sparkleObj of voxelSparkleObjects) {
      sparkleObj.visible = false;
    }

    // Lights & Sky IBL reflections
    scene.environmentIntensity = THREE.MathUtils.lerp(
      scene.environmentIntensity ?? targetState.envIntensity,
      targetState.envIntensity,
      a
    );

    keyLight.color.lerp(targetState.keyColor, a);
    keyLight.intensity = THREE.MathUtils.lerp(
      keyLight.intensity,
      targetState.keyIntensity,
      a
    );
    keyLight.position.lerp(targetState.keyPos, a);

    hemiLight.color.lerp(targetState.hemiSky, a);
    hemiLight.groundColor.lerp(targetState.hemiGround, a);
    hemiLight.intensity = THREE.MathUtils.lerp(
      hemiLight.intensity,
      targetState.hemiIntensity,
      a
    );

    fillLight.color.lerp(targetState.fillColor, a);
    fillLight.intensity = THREE.MathUtils.lerp(
      fillLight.intensity,
      targetState.fillIntensity,
      a
    );
    fillLight.position.lerp(targetState.fillPos, a);

    // Fog & exposure
    if (scene.fog) {
      scene.fog.color.lerp(targetState.fogColor, a);
      scene.fog.density = THREE.MathUtils.lerp(
        scene.fog.density,
        targetState.fogDensity,
        a
      );
    }
    if (scene.background instanceof THREE.Color) {
      scene.background.lerp(targetState.midSkyColor, a);
    }
    renderer.toneMappingExposure = THREE.MathUtils.lerp(
      renderer.toneMappingExposure,
      targetState.exposure,
      a
    );

    // Street lamp intensities & emissive glow
    currentLanternBaseIntensity = THREE.MathUtils.lerp(
      currentLanternBaseIntensity,
      targetState.lanternLightIntensity,
      a
    );
    currentLanternEmissive = THREE.MathUtils.lerp(
      currentLanternEmissive,
      targetState.lanternEmissiveIntensity,
      a
    );

    for (const mat of lanternMaterials) {
      if ('emissiveIntensity' in mat) {
        mat.emissiveIntensity = currentLanternEmissive;
      }
    }
  }

  function clearLanternLights() {
    for (const item of lanternLights) {
      lanternGroup.remove(item.light);
      if (typeof item.light.dispose === 'function') {
        item.light.dispose();
      }
    }
    lanternLights.length = 0;
  }

  function spawnLanternLights(positions) {
    clearLanternLights();

    // Cap point lights (2 mobile / 4 desktop) using spatial farthest-point selection
    // so forward-rendered PBR fragment shaders stay fast while preserving warm plaza-wide glow
    const maxPointLights = isMobile ? 2 : 4;
    const deduped = deduplicatePositions(positions, 1.4);
    const chosen = selectFarthestPointPositions(deduped, maxPointLights);

    chosen.forEach((pos, idx) => {
      const pt = new THREE.PointLight('#FFDF9E', currentLanternBaseIntensity, 22, 1.65);
      pt.name = `Plaza_LanternPointLight_${idx + 1}`;
      // Place light slightly below lamp cap if directly at globe center
      pt.position.copy(pos);
      pt.castShadow = false;
      pt.visible = currentLanternBaseIntensity > 0.02;
      lanternGroup.add(pt);
      lanternLights.push({
        light: pt,
        phase: idx * 1.37,
      });
    });

    return deduped;
  }

  // --- Public API: setTimeOfDay / getTimeOfDay ---
  function setTimeOfDay(mode, immediate = false) {
    const normalized = String(mode || '').toLowerCase();
    if (!VALID_MODES.has(normalized)) {
      console.warn(`[plazaScene] Unknown time-of-day mode "${mode}". Expected day | sunset | night.`);
      return;
    }
    currentMode = normalized;
    applyPresetTargets(normalized, Boolean(immediate));
  }

  function getTimeOfDay() {
    return currentMode;
  }

  function setWeather(weather, immediate = false) {
    hyperSky.setWeather(weather, Boolean(immediate));
  }

  // --- Public API: Adaptive Lens (0.5x / 1x) ---
  function setLens(lens) {
    const normalized = String(lens || '')
      .trim()
      .toLowerCase()
      .replace('×', 'x');
    if (!Object.prototype.hasOwnProperty.call(LENS_PRESETS, normalized)) {
      console.warn(`[plazaScene] Unknown lens "${lens}". Expected '0.5x' | '1x'.`);
      return activeLens;
    }
    activeLens = normalized;
    targetFov = computeTargetFov(activeLens, camera.aspect);
    return activeLens;
  }

  function getLens() {
    return activeLens;
  }

  function toggleLens() {
    return setLens(activeLens === '0.5x' ? '1x' : '0.5x');
  }

  function getLensFov(lens = activeLens, aspect = camera.aspect) {
    return computeTargetFov(lens, aspect);
  }

  // --- Public API: Dynamic DPR Inspection / QA Override ---
  function getCurrentDpr() {
    return currentDpr;
  }

  function setQualityScale(scale) {
    if (!Number.isFinite(scale) || scale <= 0) return currentDpr;
    const maxAllowedDpr = Math.min(getDeviceDpr(), staticDprCap);
    const minAllowedDpr = Math.min(dprFloor, maxAllowedDpr);
    const clamped = Math.max(
      minAllowedDpr,
      Math.min(maxAllowedDpr, Math.round(scale * 100) / 100)
    );
    if (Math.abs(clamped - currentDpr) > 1e-4) {
      currentDpr = clamped;
      renderer.setPixelRatio(currentDpr);
      const sz = getSize();
      postProcessing.setSize(sz.width, sz.height, currentDpr);
    }
    dprCooldown = 3.0;
    lowFpsDuration = 0;
    highFpsDuration = 0;
    return currentDpr;
  }

  function disposeRootResources(targetRoot) {
    if (!targetRoot) return;
    targetRoot.traverse((node) => {
      if (!node.isMesh) return;
      if (node.geometry) node.geometry.dispose();
      const mats = Array.isArray(node.material) ? node.material : [node.material];
      for (const mat of mats) {
        if (!mat) continue;
        for (const key of Object.keys(mat)) {
          const val = mat[key];
          if (
            val &&
            val.isTexture &&
            val !== mineralTextures?.bumpMap &&
            val !== mineralTextures?.roughnessMap &&
            !photorealMaterials.ownsTexture(val)
          ) {
            val.dispose();
          }
        }
        mat.dispose();
      }
    });
  }

  function isRootCached(targetRoot) {
    if (!targetRoot) return false;
    for (const entry of sceneCache.values()) {
      if (entry.root === targetRoot) return true;
    }
    return false;
  }

  function prepareLoadedPlaza(gltf, metadata = null, sceneId = metadata?.sceneId) {
    const root = gltf.scene || gltf.scenes?.[0];
    if (!root) {
      throw new Error('[plazaScene] Loaded GLB contains no scene.');
    }

    root.name = root.name || 'Plaza_Iparragirre_Root';
    root.updateMatrixWorld(true);

    const detectedLanternPositions = [];
    const cloudObjectsSet = new Set();
    const entryVoxelSunObjects = [];
    const entryVoxelSparkleObjects = [];
    const entryLanternMaterials = new Set();
    const tmpBox = new THREE.Box3();
    const tmpCenter = new THREE.Vector3();
    const tmpScale = new THREE.Vector3();
    const maxAniso = renderer.capabilities.getMaxAnisotropy();

    root.traverse((node) => {
      if (!node.isMesh) return;

      node.frustumCulled = true;

      const chainNames = getAncestorChainNames(node, root);
      const isSkyOrCloud = chainNames.some((n) => CLOUD_OR_SKY_RE.test(n));
      const isVoxelSun = chainNames.some((n) => /Sol_Pixel/i.test(n));
      const isVoxelSparkle = chainNames.some((n) => /Destello_Pixel/i.test(n));
      const isSunOrSparkle =
        isVoxelSun || isVoxelSparkle || chainNames.some((n) => SUN_OR_SPARKLE_RE.test(n));

      const materials = Array.isArray(node.material) ? node.material : [node.material];

      if (isSkyOrCloud || isSunOrSparkle) {
        // Legacy blocky voxel clouds, voxel sun & sparkles are replaced by the
        // hyperrealistic physical sky dome + volumetric cloudscape (saves 16+ draw calls)
        node.visible = false;
        node.castShadow = false;
        node.receiveShadow = false;

        if (isVoxelSun) {
          entryVoxelSunObjects.push(node);
        } else if (isVoxelSparkle) {
          entryVoxelSparkleObjects.push(node);
        }
        return;
      }

      // Only disable foliage shadows on low-power mobile; desktop casts crisp real tree shadows!
      const isFoliageNoShadow = isMobile && chainNames.some((n) => FOLIAGE_NO_SHADOW_RE.test(n));
      const isNoShadowNode =
        isFoliageNoShadow || chainNames.some((n) => NO_SHADOW_CASTER_RE.test(n));
      const hasOnlyNoShadowMaterials =
        materials.length > 0 &&
        materials.every((mat) => mat && NO_SHADOW_MATERIAL_RE.test(mat.name || ''));
      let shouldCastShadow = !isNoShadowNode && !hasOnlyNoShadowMaterials;

      if (shouldCastShadow && isMobile && node.geometry) {
        if (!node.geometry.boundingSphere) {
          node.geometry.computeBoundingSphere();
        }
        if (node.geometry.boundingSphere) {
          node.getWorldScale(tmpScale);
          const maxScale = Math.max(
            Math.abs(tmpScale.x),
            Math.abs(tmpScale.y),
            Math.abs(tmpScale.z)
          );
          if (node.geometry.boundingSphere.radius * maxScale < 0.4) {
            shouldCastShadow = false;
          }
        }
      }
      if (isFoliageNoShadow) {
        node.castShadow = false;
        node.receiveShadow = false;
      } else {
        node.castShadow = shouldCastShadow;
        node.receiveShadow = true;
      }

      let hasLanternMaterial = false;
      const hasUvAttribute = Boolean(node.geometry?.attributes?.uv);

      for (const mat of materials) {
        if (!mat) continue;
        const matName = mat.name || '';

        // Street lamp glowing glass detection
        if (LANTERN_MATERIAL_RE.test(matName)) {
          hasLanternMaterial = true;
          if (mat.emissive) {
            if (mat.emissive.r === 0 && mat.emissive.g === 0 && mat.emissive.b === 0) {
              mat.emissive.set('#FFE099');
            }
          }
          if ('emissiveIntensity' in mat) {
            mat.emissiveIntensity = currentLanternEmissive;
          }
          entryLanternMaterials.add(mat);
          mat.needsUpdate = true;
        }

        // Boost anisotropic filtering on embedded PBR maps (paving stones, bark, leaves)
        if (mat.map) {
          mat.map.anisotropy = Math.min(8, maxAniso);
          mat.map.needsUpdate = true;
        }
        if (mat.normalMap) {
          mat.normalMap.anisotropy = Math.min(8, maxAniso);
          mat.normalMap.needsUpdate = true;
        }
        if (mat.roughnessMap) {
          mat.roughnessMap.anisotropy = Math.min(8, maxAniso);
          mat.roughnessMap.needsUpdate = true;
        }

        // Crisp anti-aliased double-sided alpha-cutout rendering for leafy canopies, shrubs, fallen leaves & decals
        if (/MAT_Arbol_Hojas_|MAT_Matorral_|MAT_Hojas_Caidas|MAT_Ikastola_Rotulo/i.test(matName)) {
          mat.side = THREE.DoubleSide;
          mat.alphaTest = 0.38;
          mat.transparent = false;
          mat.depthWrite = true;
          if (renderer.capabilities.isWebGL2) {
            mat.alphaToCoverage = true;
          }
          if (mat.map) {
            mat.map.anisotropy = Math.min(8, maxAniso);
            mat.map.needsUpdate = true;
          }
          mat.needsUpdate = true;
        }

        // Clean depth-sorted glass for ASPACE storefront (zero sorting glitch / zero transmission pass)
        if (/MAT_Aspace_Entrada_Vidrio/i.test(matName)) {
          mat.transparent = true;
          mat.depthWrite = false;
          mat.side = THREE.FrontSide;
          if ('transmission' in mat) mat.transmission = 0;
          node.renderOrder = 2;
          mat.needsUpdate = true;
        }

        // Strip any accidental heavy transmission render-pass on opaque/glass materials
        if ('transmission' in mat && mat.transmission > 0) {
          mat.transmission = 0;
          mat.needsUpdate = true;
        }

        // Subtle procedural mineral micro-grain only when geometry actually carries UVs
        // (avoids wasted screen-space derivative bump lookups on UV-less ashlar stone)
        if (
          hasUvAttribute &&
          SANDSTONE_MATERIAL_RE.test(matName) &&
          (mat.isMeshStandardMaterial || mat.isMeshPhysicalMaterial) &&
          !mat.normalMap &&
          !mat.bumpMap
        ) {
          if (!mineralTextures) {
            mineralTextures = createMineralTextures(maxAniso, isMobile);
          }
          mat.bumpMap = mineralTextures.bumpMap;
          mat.bumpScale = 0.015;
          if (!mat.roughnessMap) {
            mat.roughnessMap = mineralTextures.roughnessMap;
          }
          mat.needsUpdate = true;
        }
      }

      if (hasLanternMaterial) {
        tmpBox.setFromObject(node);
        if (!tmpBox.isEmpty()) {
          tmpBox.getCenter(tmpCenter);
          detectedLanternPositions.push(tmpCenter.clone());
        }
      }
    });

    const CLOUD_TARGET_POSITIONS = {
      Cloud_Nube_Cumulus_Alta_Central: { x: 0, y: 26.5, z: -2 },
      Cloud_Nube_Cirro_1: { x: -8, y: 29.5, z: 8 },
      Cloud_Nube_Puff_Este_1: { x: 9, y: 25.5, z: -5 },
      Cloud_Nube_Cumulus_Norte_1: { x: -6, y: 24.0, z: -36 },
      Cloud_Nube_Estrato_Norte_Baja: { x: 15, y: 22.5, z: -44 },
      Cloud_Nube_Cirro_2: { x: -18, y: 30.0, z: -42 },
      Cloud_Nube_Estrato_SurEste: { x: 3, y: 23.5, z: 32 },
      Cloud_Nube_Puff_Este_2: { x: -16, y: 25.0, z: 38 },
      Cloud_Nube_Cirro_4: { x: 18, y: 29.0, z: 40 },
      Cloud_Nube_Cumulus_NorEste: { x: 35, y: 24.5, z: -12 },
      Cloud_Nube_Estrato_Este_Larga: { x: 40, y: 23.0, z: 7 },
      Cloud_Nube_Puff_Norte_2: { x: 46, y: 26.5, z: 22 },
      Cloud_Nube_Estrato_Alta_Izq: { x: -35, y: 24.5, z: 4 },
      Cloud_Nube_Puff_Oeste_1: { x: -38, y: 24.0, z: -20 },
      Cloud_Nube_Puff_Torre_Izq: { x: -30, y: 23.5, z: 26 },
      Cloud_Nube_Cirro_3: { x: 26, y: 31.0, z: -34 },
    };

    const cloudObjects = Array.from(cloudObjectsSet);
    cloudObjects.forEach((obj, idx) => {
      tmpBox.setFromObject(obj);
      const origCenter = new THREE.Vector3();
      if (!tmpBox.isEmpty()) {
        tmpBox.getCenter(origCenter);
      } else {
        origCenter.copy(obj.position);
      }

      const namedTarget = CLOUD_TARGET_POSITIONS[obj.name];
      let targetX, targetY, targetZ;
      if (namedTarget) {
        targetX = namedTarget.x;
        targetY = namedTarget.y;
        targetZ = namedTarget.z;
      } else {
        const angle = (idx / Math.max(cloudObjects.length, 1)) * Math.PI * 2;
        const radius = 24 + (idx % 4) * 12;
        targetX = Math.cos(angle) * radius;
        targetZ = Math.sin(angle) * radius;
        targetY = 23 + (idx % 5) * 1.6;
      }

      obj.position.x = targetX - origCenter.x;
      obj.position.y = targetY - origCenter.y;
      obj.position.z = targetZ - origCenter.z;
    });

    // Resolve street lamp positions from metadata first, falling back to mesh scan
    let resolvedLanternPositions = [];
    if (metadata && Array.isArray(metadata.lanternPositions) && metadata.lanternPositions.length > 0) {
      for (const entry of metadata.lanternPositions) {
        const vec = normalizePosition(entry);
        if (vec) resolvedLanternPositions.push(vec);
      }
    }
    if (resolvedLanternPositions.length === 0 && detectedLanternPositions.length > 0) {
      resolvedLanternPositions = detectedLanternPositions;
    }

    const lanternPositions = deduplicatePositions(resolvedLanternPositions, 1.4);

    const resolvedLightingId = Object.hasOwn(GOLDEN_HOUR_PRESETS, sceneId)
      ? sceneId
      : DEFAULT_SCENE_ID;
    photorealMaterials.enhanceRoot(root, resolvedLightingId);
    if (plazaRoot) {
      photorealMaterials.setActiveScene(lightingSceneId);
    }

    return {
      root,
      cloudObjects,
      lanternPositions,
      voxelSunObjects: entryVoxelSunObjects,
      voxelSparkleObjects: entryVoxelSparkleObjects,
      lanternMaterials: entryLanternMaterials,
    };
  }

  // --- Public API: preloadPlaza / isScenePreloaded / loadPlaza ---
  async function preloadPlaza(
    glbUrl,
    metadata = null,
    sceneId = metadata?.sceneId,
    arrayBuffer = null
  ) {
    const resolvedId = sceneId || metadata?.sceneId || glbUrl;
    if (!resolvedId) {
      throw new Error('[plazaScene] preloadPlaza requires a valid sceneId or glbUrl.');
    }

    if (sceneCache.has(resolvedId)) {
      const cached = sceneCache.get(resolvedId);
      return {
        root: cached.root,
        cloudObjects: cached.cloudObjects,
        lanternPositions: cached.lanternPositions,
      };
    }

    if (preloadInflight.has(resolvedId)) {
      return preloadInflight.get(resolvedId);
    }

    if (!glbUrl && !(arrayBuffer instanceof ArrayBuffer)) {
      throw new Error('[plazaScene] preloadPlaza requires a glbUrl or ArrayBuffer.');
    }

    const inflight = (async () => {
      const loader = new GLTFLoader();
      loader.setDRACOLoader(getSharedDracoLoader());
      let lastReportedPct = -1;

      const reportProgress = (pct) => {
        if (typeof onProgress !== 'function') return;
        const clamped = Math.max(0, Math.min(100, Math.round(pct)));
        if (clamped !== lastReportedPct) {
          lastReportedPct = clamped;
          onProgress(clamped);
        }
      };

      const gltf = await new Promise((resolve, reject) => {
        if (arrayBuffer instanceof ArrayBuffer) {
          loader.parse(arrayBuffer, './models/', resolve, reject);
          return;
        }
        let fallbackPct = 5;
        loader.load(
          glbUrl,
          (loaded) => {
            reportProgress(100);
            resolve(loaded);
          },
          (xhr) => {
            if (xhr && xhr.lengthComputable && xhr.total > 0) {
              reportProgress((xhr.loaded / xhr.total) * 98);
            } else {
              fallbackPct = Math.min(94, fallbackPct + 4);
              reportProgress(fallbackPct);
            }
          },
          (err) => reject(err)
        );
      });

      const entry = prepareLoadedPlaza(gltf, metadata, resolvedId);
      sceneCache.set(resolvedId, entry);

      return {
        root: entry.root,
        cloudObjects: entry.cloudObjects,
        lanternPositions: entry.lanternPositions,
      };
    })().finally(() => {
      preloadInflight.delete(resolvedId);
    });

    preloadInflight.set(resolvedId, inflight);
    return inflight;
  }

  function isScenePreloaded(sceneId) {
    return sceneCache.has(sceneId);
  }

  async function loadPlaza(glbUrl, metadata = null, sceneId = metadata?.sceneId) {
    const resolvedId = sceneId || metadata?.sceneId || glbUrl;
    if (!glbUrl && !sceneCache.has(resolvedId)) {
      throw new Error('[plazaScene] loadPlaza requires a valid glbUrl.');
    }

    // Detach currently active plaza model; preserve cached scenes so switching back stays instant
    if (plazaRoot) {
      const cached = isRootCached(plazaRoot);
      scene.remove(plazaRoot);
      if (!cached) {
        disposeRootResources(plazaRoot);
      }
      plazaRoot = null;
    }
    clearLanternLights();
    cloudEntries.length = 0;
    cloudMaterials.clear();
    voxelSunObjects.length = 0;
    voxelSparkleObjects.length = 0;
    lanternMaterials.clear();
    hasVoxelSunInModel = false;

    if (!sceneCache.has(resolvedId)) {
      await preloadPlaza(glbUrl, metadata, resolvedId);
    }

    const entry = sceneCache.get(resolvedId);
    plazaRoot = entry.root;
    scene.add(plazaRoot);

    for (let i = 0; i < entry.voxelSunObjects.length; i++) {
      voxelSunObjects.push(entry.voxelSunObjects[i]);
    }
    hasVoxelSunInModel = entry.voxelSunObjects.length > 0;
    for (let i = 0; i < entry.voxelSparkleObjects.length; i++) {
      voxelSparkleObjects.push(entry.voxelSparkleObjects[i]);
    }
    for (const mat of entry.lanternMaterials) {
      lanternMaterials.add(mat);
    }

    const lanternPositions = spawnLanternLights(entry.lanternPositions);

    lightingSceneId = Object.hasOwn(GOLDEN_HOUR_PRESETS, resolvedId)
      ? resolvedId
      : DEFAULT_SCENE_ID;
    photorealMaterials.setActiveScene(lightingSceneId);
    configureShadowCamera();
    applyPresetTargets(currentMode, true);

    return {
      root: plazaRoot,
      cloudObjects: entry.cloudObjects,
      lanternPositions,
    };
  }

  function updateDynamicDpr(rawDt, safeDt) {
    if (typeof document !== 'undefined' && document.hidden) return;
    if (!Number.isFinite(rawDt) || rawDt <= 0 || rawDt > 0.25) {
      // Ignore tab-resume or debugger pause spikes
      resumeGraceTime = Math.max(resumeGraceTime, 0.75);
      lowFpsDuration = 0;
      highFpsDuration = 0;
      return;
    }

    if (resumeGraceTime > 0) {
      resumeGraceTime = Math.max(0, resumeGraceTime - safeDt);
      return;
    }

    const frameDt = Math.max(rawDt, 0.001);
    emaDt = emaDt * 0.9 + frameDt * 0.1;
    const avgFps = 1 / emaDt;

    if (dprCooldown > 0) {
      dprCooldown = Math.max(0, dprCooldown - safeDt);
      lowFpsDuration = 0;
      highFpsDuration = 0;
      return;
    }

    const maxAllowedDpr = Math.min(getDeviceDpr(), staticDprCap);
    const minAllowedDpr = Math.min(dprFloor, maxAllowedDpr);

    if (avgFps < 38) {
      lowFpsDuration += safeDt;
      highFpsDuration = 0;
      if (avgFps < 34 && lowFpsDuration > 2.0 && !isMobile && postProcessing.isGtaoEnabled()) {
        postProcessing.setGtaoEnabled(false);
        dprCooldown = 3.0;
        lowFpsDuration = 0;
        return;
      }
      if (lowFpsDuration > 1.5 && currentDpr > minAllowedDpr + 1e-4) {
        currentDpr = Math.max(
          minAllowedDpr,
          Math.round((currentDpr - 0.25) * 100) / 100
        );
        renderer.setPixelRatio(currentDpr);
        const sz = getSize();
        postProcessing.setSize(sz.width, sz.height, currentDpr);
        dprCooldown = 3.0;
        lowFpsDuration = 0;
        highFpsDuration = 0;
      }
    } else if (avgFps >= 54) {
      highFpsDuration += safeDt;
      lowFpsDuration = 0;
      if (highFpsDuration > 5.0 && currentDpr < maxAllowedDpr - 1e-4) {
        currentDpr = Math.min(
          maxAllowedDpr,
          Math.round((currentDpr + 0.15) * 100) / 100
        );
        renderer.setPixelRatio(currentDpr);
        const sz = getSize();
        postProcessing.setSize(sz.width, sz.height, currentDpr);
        dprCooldown = 3.0;
        lowFpsDuration = 0;
        highFpsDuration = 0;
      }
    } else {
      lowFpsDuration = 0;
      highFpsDuration = 0;
    }
  }

  // --- Public API: update(dt) ---
  function update(dt) {
    const safeDt = Math.min(Math.max(dt || 0, 0), 0.1);
    elapsedTime += safeDt;

    // Lightweight dynamic DPR scaling under sustained GPU pressure
    updateDynamicDpr(dt, safeDt);

    // Smooth exponential FOV damping for 0.5x <-> 1x lens transitions & orientation changes
    const fovDelta = targetFov - camera.fov;
    if (Math.abs(fovDelta) > 0.01) {
      camera.fov += fovDelta * (1 - Math.exp(-FOV_DAMP_RATE * safeDt));
      camera.updateProjectionMatrix();
    } else if (camera.fov !== targetFov) {
      camera.fov = targetFov;
    }

    // Smooth lighting & sky transitions (only while transitioning between presets)
    if (visualTransitionRemaining > 0) {
      visualTransitionRemaining = Math.max(0, visualTransitionRemaining - safeDt);
      if (visualTransitionRemaining === 0) {
        applyVisualLerp(1.0);
        if (pendingEnvCaptureMode) {
          syncSkyEnvironment(pendingEnvCaptureMode);
          pendingEnvCaptureMode = null;
        }
      } else {
        const lerpAlpha = 1 - Math.exp(-safeDt * 4.5);
        applyVisualLerp(lerpAlpha);
      }
      renderer.shadowMap.needsUpdate = true;
      shadowUpdateAccum = 0;
    } else if (renderer.shadowMap.enabled && !renderer.shadowMap.autoUpdate) {
      // Smart ~20 Hz shadow map refresh during active gameplay (instead of 60 Hz)
      shadowUpdateAccum += safeDt;
      if (shadowUpdateAccum >= SHADOW_UPDATE_INTERVAL) {
        shadowUpdateAccum = 0;
        renderer.shadowMap.needsUpdate = true;
      }
    }

    // Advance volumetric cloud drift, water ripples, weather transitions & keep sky dome centered on camera
    photorealMaterials.update(elapsedTime);
    hyperSky.update(safeDt, camera.position);

    // Subtle warm shimmer on active street lamps (sunset / night)
    const lampsActive = currentLanternBaseIntensity > 0.02;
    for (let i = 0; i < lanternLights.length; i++) {
      const item = lanternLights[i];
      item.light.visible = lampsActive;
      if (lampsActive) {
        const shimmer = 1.0 + 0.03 * Math.sin(elapsedTime * 3.1 + item.phase);
        item.light.intensity = currentLanternBaseIntensity * shimmer;
      }
    }
  }

  // --- Public API: resize() ---
  function resize() {
    const { width, height } = getSize();
    camera.aspect = width / height;
    targetFov = computeTargetFov(activeLens, camera.aspect);
    camera.updateProjectionMatrix();

    const maxAllowedDpr = Math.min(getDeviceDpr(), staticDprCap);
    const minAllowedDpr = Math.min(dprFloor, maxAllowedDpr);
    currentDpr = Math.max(minAllowedDpr, Math.min(currentDpr, maxAllowedDpr));
    renderer.setPixelRatio(currentDpr);
    renderer.setSize(width, height, false);
    postProcessing.setSize(width, height, currentDpr);
  }

  function render() {
    postProcessing.render();
  }

  // --- Public API: dispose() ---
  function dispose() {
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    }

    clearLanternLights();

    if (plazaRoot) {
      const cached = isRootCached(plazaRoot);
      scene.remove(plazaRoot);
      if (!cached) {
        disposeRootResources(plazaRoot);
      }
      plazaRoot = null;
    }

    for (const entry of sceneCache.values()) {
      if (entry.root && entry.root.parent === scene) {
        scene.remove(entry.root);
      }
      disposeRootResources(entry.root);
    }
    sceneCache.clear();
    preloadInflight.clear();

    if (mineralTextures) {
      mineralTextures.bumpMap.dispose();
      mineralTextures.roughnessMap.dispose();
      mineralTextures = null;
    }

    scene.environment = null;
    photorealMaterials.dispose();
    postProcessing.dispose();
    hyperSky.dispose();
    scene.remove(skyDome);

    scene.remove(keyLight, keyLight.target, hemiLight, fillLight, lanternGroup);
    renderer.dispose();
  }

  // Apply initial time-of-day preset immediately (single PMREM cubemap bake at boot)
  applyPresetTargets(initMode, true);

  return {
    scene,
    camera,
    renderer,
    loadPlaza,
    preloadPlaza,
    isScenePreloaded,
    setTimeOfDay,
    getTimeOfDay,
    getVisualPreset,
    setWeather,
    setLens,
    getLens,
    toggleLens,
    getLensFov,
    getCurrentDpr,
    setQualityScale,
    render,
    update,
    resize,
    dispose,
  };
}
