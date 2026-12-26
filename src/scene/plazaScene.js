import * as THREE from 'three';
import { createSharedGLTFLoader } from '../utils/sharedDraco.js';
import { getSharedKtx2Loader } from '../utils/sharedKtx2.js';
import { isMobileDevice } from '../utils/device.js';
import { createHyperSky } from './hyperSky.js';
import { createPhotorealMaterialEngine } from './photorealMaterials.js';
import { createPostProcessing } from './postProcessing.js';
import { createQualityManager } from './qualityManager.js';
import { DEFAULT_SCENE_ID, DEFAULT_TIME_OF_DAY, GOLDEN_HOUR_PRESETS } from './lighting/goldenHour.js';
import {
  getUrretxuLocalHour,
  evaluateUrretxuSolarState,
  formatHourHHMM,
} from './lighting/urretxuSolarClock.js';
import { createSirimiriDropsController } from './iphone15ProOptics.js';

// ============================================================================
// Camera Optics — iPhone 15 Pro Quad-Focal Suite (0.5x Ultra-Wide protagonist)
// ============================================================================

export const DEFAULT_LENS = '0.5x';

export const LENS_PRESETS = {
  '0.5x': { eqMm: 13, portraitFov: 100, landscapeFov: 88 }, // Ultra abierto protagonist
  '1x': { eqMm: 24, portraitFov: 79, landscapeFov: 65.5 }, // Main 24mm Quad-Pixel
  '2x': { eqMm: 48, portraitFov: 44, landscapeFov: 35.5 }, // Telephoto crop
  '3x': { eqMm: 77, portraitFov: 28, landscapeFov: 22.8 }, // Optical 77mm telephoto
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

const LANTERN_MATERIAL_RE = /Luz_Farola/i;
const CLOUD_OR_SKY_RE = /Cloud|Nube|Col_06/i;
const SUN_OR_SPARKLE_RE = /Sol_Pixel|Destello_Pixel/i;
const NO_SHADOW_CASTER_RE =
  /_NoShadow|Pavimento_Losas|Base_Tierra|Base_Bordillo|Parterre_Central_Cesped|Parterre_Central_Bordillo|Escalinata_Portico|Fuente_Oeste_Agua|Geranios|Flores|Detalle|Jardineras|Placa_Institucional|Anilla_Central|Canalones|Iglesia_Campana_|M01_Explanada_Adoquin|M01_Arquetas|M01_Talud|M01_Base_Trasera|M01_Ladera_Este(?!_Arbustos)|M01_Valla_Galvanizada|M01_Ladera_Extendida|M01_Montes_Horizonte|Hierba_Campa|Hojas_Caidas|Ikastola_Rotulo|Cesped_Iglesia|Iglesia_Silleria_Almohadillada|Iglesia_Plomos_Vidrieras|Static_Col_01_Plaza|Static_Col_07_Props/i;
const FOLIAGE_NO_SHADOW_RE =
  /Arbol_.*_Copa|Copas_Merged|M01_Ladera_Este_Arbustos|Follaje_|Hierba_Campa/i;
const FOLIAGE_CUTOUT_SHADOW_RE =
  /MAT_Arbol_Hojas_|MAT_Matorral_/i;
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

export function createPlazaScene({ canvas, onProgress, onEvictScene, initialTimeOfDay = DEFAULT_TIME_OF_DAY } = {}) {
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
  const camera = new THREE.PerspectiveCamera(targetFov, initAspect, 0.24, 400);
  camera.position.set(0, 1.7, 14);

  // --- Renderer (no redundant canvas MSAA; Composer HDR target handles MSAA) ---
  const renderer = new THREE.WebGLRenderer({
    canvas: targetCanvas,
    antialias: false,
    stencil: false,
    powerPreference: 'high-performance',
  });
  // Disable synchronous per-program getShaderInfoLog/getProgramInfoLog IPC blocking
  // unless explicitly debugging shaders (?debugShaders=1).
  const debugShaders =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('debugShaders') === '1';
  renderer.debug.checkShaderErrors = debugShaders;
  const qualityManager = createQualityManager(renderer);
  let qualityProfile = qualityManager.getProfile();
  let staticDprCap = Math.min(getDeviceDpr(), qualityProfile.maxDpr);
  let dprFloor = qualityProfile.minDpr;
  let currentDpr = Math.min(getDeviceDpr(), staticDprCap);
  let emaDt = 1 / 60;
  let lowFpsDuration = 0;
  let highFpsDuration = 0;
  let dprCooldown = 0;
  let resumeGraceTime = 1.0;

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
  const shadowSize = qualityProfile.shadowSize;
  keyLight.shadow.mapSize.set(shadowSize, shadowSize);
  keyLight.shadow.bias = -0.00042;
  keyLight.shadow.normalBias = 0.026;

  const _shadowForward = new THREE.Vector3();
  const _shadowAnchor = new THREE.Vector3();
  const _shadowLightDir = new THREE.Vector3();
  const _shadowRight = new THREE.Vector3();
  const _shadowUp = new THREE.Vector3();
  const _shadowWorldUp = new THREE.Vector3(0, 1, 0);

  function configureShadowCamera() {
    const baseExtent = GOLDEN_HOUR_PRESETS[lightingSceneId].shadowExtent;
    const extent = qualityProfile.pcssShadows ? Math.min(baseExtent, 34) : baseExtent;
    const shadowCamera = keyLight.shadow.camera;
    shadowCamera.left = shadowCamera.bottom = -extent;
    shadowCamera.right = shadowCamera.top = extent;
    shadowCamera.near = 1.5;
    shadowCamera.far = 110 + extent;
    keyLight.shadow.radius = qualityProfile.pcssShadows ? 2.2 : 1.5;
    shadowCamera.updateProjectionMatrix();
  }

  function updateTexelSnappedShadowTarget() {
    const extent = Math.abs(keyLight.shadow.camera.right || 33);
    const mapW = Math.max(512, keyLight.shadow.mapSize.width || 2048);
    const texelWorld = ((extent * 2.0) / mapW) * 2.0;

    // Flatten look direction onto XZ so OIS micro-sway / head-bob pitch never jitters the shadow frustum
    camera.getWorldDirection(_shadowForward);
    _shadowForward.y = 0;
    if (_shadowForward.lengthSq() < 1e-4) _shadowForward.set(0, 0, -1);
    else _shadowForward.normalize();

    _shadowAnchor.copy(camera.position).addScaledVector(_shadowForward, Math.min(extent * 0.42, 12.0));
    _shadowAnchor.x = THREE.MathUtils.clamp(_shadowAnchor.x, -20, 20);
    _shadowAnchor.z = THREE.MathUtils.clamp(_shadowAnchor.z, -20, 20);
    _shadowAnchor.y = 0.0;

    _shadowLightDir.copy(targetState.keyPos).normalize();
    _shadowRight.crossVectors(_shadowWorldUp, _shadowLightDir);
    if (_shadowRight.lengthSq() < 1e-4) _shadowRight.set(1, 0, 0);
    _shadowRight.normalize();
    _shadowUp.crossVectors(_shadowLightDir, _shadowRight).normalize();

    const projR = Math.round(_shadowAnchor.dot(_shadowRight) / texelWorld) * texelWorld;
    const projU = Math.round(_shadowAnchor.dot(_shadowUp) / texelWorld) * texelWorld;
    const projD = Math.round(_shadowAnchor.dot(_shadowLightDir) / texelWorld) * texelWorld;
    _shadowAnchor
      .copy(_shadowRight)
      .multiplyScalar(projR)
      .addScaledVector(_shadowUp, projU)
      .addScaledVector(_shadowLightDir, projD);

    keyLight.target.position.copy(_shadowAnchor);
    keyLight.position.copy(_shadowAnchor).add(targetState.keyPos);
    keyLight.target.updateMatrixWorld();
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

  getSharedKtx2Loader(renderer);
  const photorealMaterials = createPhotorealMaterialEngine(renderer, { isMobile, qualityProfile });
  const postProcessing = createPostProcessing({ renderer, scene, camera, isMobile, qualityProfile });
  const sirimiriDrops = createSirimiriDropsController();

  // Foliage alpha-cutout depth materials cached by source map so leaves cast dappled swaying shadows
  const foliageDepthMatCache = new Map();
  function getFoliageDepthMaterial(mat) {
    if (!mat || !mat.map) return null;
    if (foliageDepthMatCache.has(mat.map)) return foliageDepthMatCache.get(mat.map);
    const dm = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      map: mat.map,
      alphaTest: 0.38,
      side: THREE.DoubleSide,
    });
    dm.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = {
        get value() {
          return elapsedTime;
        },
      };
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
uniform float uTime;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
{
  float swayPhase = position.x * 1.4 + position.y * 0.9 + position.z * 1.3;
  float swayAmt = (0.032 + 0.018 * sin(uTime * 0.7)) * sin(uTime * 1.75 + swayPhase);
  transformed.x += swayAmt;
  transformed.z += cos(uTime * 1.45 + swayPhase * 0.8) * 0.022;
}`
        );
    };
    foliageDepthMatCache.set(mat.map, dm);
    return dm;
  }

  let currentWetness = 0;
  let targetWetness = 0;
  let isTimeLive = true;
  let currentTimeHour = getUrretxuLocalHour();
  let liveClockPollAccum = 0;
  let pmremRefreshAccum = 0;
  let lastPmremHour = currentTimeHour;
  let currentGodRayStrength = 0.45;
  let currentNightGlow = 0.0;
  let targetNightGlow = 0.0;

  // --- Internal State ---
  let currentMode = initMode;
  let elapsedTime = 0;
  let plazaRoot = null;
  let hasVoxelSunInModel = false;
  let visualTransitionRemaining = 0;
  let shadowUpdateInterval = qualityProfile.shadowIntervalSec;
  let shadowUpdateAccum = 0;
  const solarScratch = {
    sunDir: new THREE.Vector3(),
    moonDir: new THREE.Vector3(),
    sunCore: new THREE.Color(),
    sunMid: new THREE.Color(),
    sunCorona: new THREE.Color(),
  };
  let lastSolarEval = null;

  const sceneCache = new Map();
  const preloadInflight = new Map();
  const cloudEntries = []; // { obj, basePos, speed, bobAmp, bobFreq, phase }
  const cloudMaterials = new Set();
  const voxelSunObjects = [];
  const voxelSparkleObjects = [];
  const lanternMaterials = new Set();
  const lanternLights = []; // { light, phase }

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

  function syncSkyEnvironment(modeKey = null) {
    const key = modeKey || `${lightingSceneId}:${Math.round(currentTimeHour * 4)}`;
    const rt = hyperSky.captureEnvironment(renderer, key);
    if (rt && rt.texture) {
      scene.environment = rt.texture;
    }
    lastPmremHour = currentTimeHour;
  }

  function applySolarHourTargets(hourFloat, immediate = false) {
    const presetBase = GOLDEN_HOUR_PRESETS[lightingSceneId] || TIME_PRESETS[DEFAULT_TIME_OF_DAY];
    const evalRes = evaluateUrretxuSolarState(hourFloat, presetBase, targetState, solarScratch);
    lastSolarEval = evalRes;
    currentMode = evalRes.categoricalMode;
    currentGodRayStrength = evalRes.godRayStrength;
    targetNightGlow = evalRes.nightGiStrength;

    photorealMaterials.setSolarBounce(evalRes.sunBounceStrength, targetState.keyColor);
    postProcessing.setTimeOfDay(currentMode, targetState.sunsetFactor, targetState.nightFactor);

    if (immediate) {
      applyVisualLerp(1.0);
      visualTransitionRemaining = 0;
      currentNightGlow = targetNightGlow;
      photorealMaterials.setNightGlow(currentNightGlow);
      syncSkyEnvironment(`${lightingSceneId}:${Math.round(hourFloat * 4)}`);
      updateTexelSnappedShadowTarget();
      renderer.shadowMap.needsUpdate = true;
      shadowUpdateAccum = 0;
    } else {
      // Fast responsive transition for continuous 24h scrubbing & real-time progression
      applyVisualLerp(0.42);
      visualTransitionRemaining = 0.85;
      currentNightGlow += (targetNightGlow - currentNightGlow) * 0.45;
      photorealMaterials.setNightGlow(currentNightGlow);
      updateTexelSnappedShadowTarget();
      renderer.shadowMap.needsUpdate = true;
      shadowUpdateAccum = 0;
    }
    return evalRes;
  }

  function applyPresetTargets(mode, immediate = false) {
    const hourMap = { day: 13.5, sunset: 18.25, night: 23.0 };
    if (!isTimeLive || mode !== currentMode) {
      currentTimeHour = hourMap[mode] ?? 18.25;
    }
    applySolarHourTargets(currentTimeHour, immediate);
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
    updateTexelSnappedShadowTarget();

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

    // Cap point lights via active quality profile using spatial farthest-point selection
    // so forward-rendered PBR fragment shaders stay fast while preserving warm plaza-wide glow
    const maxPointLights = qualityProfile?.maxPointLights ?? 4;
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

  // --- Public API: 24h Urretxu Clock + Compatibility Presets ---
  function setTimeHour(hour, { live = false, immediate = false } = {}) {
    isTimeLive = Boolean(live);
    const wrapped = (((Number(hour) || 0) % 24) + 24) % 24;
    currentTimeHour = wrapped;
    return applySolarHourTargets(currentTimeHour, Boolean(immediate));
  }

  function setTimeLive(live = true, immediate = false) {
    isTimeLive = Boolean(live);
    if (isTimeLive) {
      currentTimeHour = getUrretxuLocalHour();
      return applySolarHourTargets(currentTimeHour, Boolean(immediate));
    }
    return getTimeState();
  }

  function getTimeHour() {
    return currentTimeHour;
  }

  function getTimeLive() {
    return isTimeLive;
  }

  function getTimeState() {
    return {
      hour: currentTimeHour,
      formatted: formatHourHHMM(currentTimeHour),
      live: isTimeLive,
      categoricalMode: currentMode,
      sunElevDeg: lastSolarEval?.sunElevDeg ?? 18,
      moonElevDeg: lastSolarEval?.moonElevDeg ?? -15,
    };
  }

  function setTimeOfDay(mode, immediate = false) {
    const normalized = String(mode || '').toLowerCase();
    if (!VALID_MODES.has(normalized)) {
      console.warn(`[plazaScene] Unknown time-of-day mode "${mode}". Expected day | sunset | night.`);
      return;
    }
    isTimeLive = false;
    currentMode = normalized;
    applyPresetTargets(normalized, Boolean(immediate));
  }

  function getTimeOfDay() {
    return currentMode;
  }

  function setWeather(weather, immediate = false) {
    const normalizedWeather = String(weather || '').toLowerCase();
    hyperSky.setWeather(weather, Boolean(immediate));
    targetWetness = normalizedWeather === 'sirimiri' ? 1.0 : normalizedWeather === 'cloudy' ? 0.25 : 0.0;
    if (normalizedWeather !== 'sirimiri' && immediate) {
      sirimiriDrops.clearAll();
    }
    if (immediate) {
      currentWetness = targetWetness;
      photorealMaterials.setWetness(currentWetness);
    }
  }

  // --- Public API: Adaptive Lens (0.5x / 1x / 2x / 3x) ---
  function setLens(lens) {
    const normalized = String(lens || '')
      .trim()
      .toLowerCase()
      .replace('×', 'x');
    if (!Object.prototype.hasOwnProperty.call(LENS_PRESETS, normalized)) {
      console.warn(`[plazaScene] Unknown lens "${lens}". Expected 0.5x | 1x | 2x | 3x.`);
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
    const order = ['0.5x', '1x', '2x', '3x'];
    const idx = order.indexOf(activeLens);
    const next = order[(idx + 1) % order.length];
    return setLens(next);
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

      // Desktop & High cast real dappled alpha-cutout shadows from foliage and railings!
      const allowFoliageShadows = Boolean(qualityProfile.foliageShadows);
      const isFoliageNode = chainNames.some((n) => FOLIAGE_NO_SHADOW_RE.test(n));
      const isFoliageNoShadow = !allowFoliageShadows && isFoliageNode;
      const isNoShadowNode =
        isFoliageNoShadow || chainNames.some((n) => NO_SHADOW_CASTER_RE.test(n));
      const hasOnlyNoShadowMaterials =
        materials.length > 0 &&
        materials.every((mat) => mat && NO_SHADOW_MATERIAL_RE.test(mat.name || ''));
      let shouldCastShadow = !isNoShadowNode && !hasOnlyNoShadowMaterials;

      if (shouldCastShadow && isFoliageNode) {
        const leafMat = materials.find((m) => m && FOLIAGE_CUTOUT_SHADOW_RE.test(m.name || ''));
        const dm = leafMat ? getFoliageDepthMaterial(leafMat) : null;
        if (dm) {
          node.customDepthMaterial = dm;
        }
      }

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
      }

      // Pre-tag transparent glass & alpha-cutout foliage once so half-res GTAO skips them in O(1)
      if (materials.length > 0 && materials.every((m) => m && (m.transparent || m.alphaTest > 0))) {
        node.userData.__skipGtao = true;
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
    photorealMaterials.enhanceRoot(root, resolvedLightingId, metadata, lanternPositions);
    if (plazaRoot) {
      photorealMaterials.setActiveScene(lightingSceneId, metadata, lanternPositions);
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

  async function fetchGlbWithSignal(url, expectedBytes, reportProgress, signal) {
    const resp = await fetch(url, signal ? { signal } : undefined);
    if (!resp.ok) {
      throw new Error(`Failed to fetch ${url} (HTTP ${resp.status})`);
    }
    const headerLen = Number(resp.headers?.get('content-length'));
    const total = Number.isFinite(headerLen) && headerLen > 0 ? headerLen : expectedBytes || 12000000;
    if (!resp.body || typeof resp.body.getReader !== 'function') {
      const buf = await resp.arrayBuffer();
      reportProgress(82);
      return buf;
    }
    const reader = resp.body.getReader();
    const chunks = [];
    let received = 0;
    while (true) {
      if (signal?.aborted) {
        await reader.cancel().catch(() => {});
        throw new DOMException('Aborted', 'AbortError');
      }
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        chunks.push(value);
        received += value.byteLength;
        reportProgress((received / Math.max(total, received)) * 84);
      }
    }
    const merged = new Uint8Array(received);
    let offset = 0;
    for (let i = 0; i < chunks.length; i++) {
      merged.set(chunks[i], offset);
      offset += chunks[i].byteLength;
    }
    return merged.buffer;
  }

  // --- Public API: preloadPlaza / isScenePreloaded / loadPlaza ---
  async function preloadPlaza(
    glbUrl,
    metadata = null,
    sceneId = metadata?.sceneId,
    arrayBuffer = null,
    options = null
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

    const signal = options?.signal || null;
    const expectedBytes = options?.expectedBytes || 0;
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    const inflight = (async () => {
      const loader = createSharedGLTFLoader(renderer);
      let lastReportedPct = -1;

      const reportProgress = (pct) => {
        if (typeof onProgress !== 'function') return;
        const clamped = Math.max(0, Math.min(100, Math.round(pct)));
        if (clamped !== lastReportedPct) {
          lastReportedPct = clamped;
          onProgress(clamped);
        }
      };

      const buf =
        arrayBuffer instanceof ArrayBuffer
          ? arrayBuffer
          : await fetchGlbWithSignal(glbUrl, expectedBytes, reportProgress, signal);

      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }

      reportProgress(88);
      const gltf = await new Promise((resolve, reject) => {
        loader.parse(
          buf,
          './models/',
          (loaded) => {
            reportProgress(100);
            resolve(loaded);
          },
          reject
        );
      });

      if (signal?.aborted) {
        disposeRootResources(gltf?.scene);
        throw new DOMException('Aborted', 'AbortError');
      }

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

  async function loadPlaza(glbUrl, metadata = null, sceneId = metadata?.sceneId, options = null) {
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
      await preloadPlaza(glbUrl, metadata, resolvedId, null, options);
    }

    const entry = sceneCache.get(resolvedId);
    // Refresh LRU insertion order
    sceneCache.delete(resolvedId);
    sceneCache.set(resolvedId, entry);

    plazaRoot = entry.root;
    scene.add(plazaRoot);

    // LRU eviction on constrained profiles (e.g. maxResidentScenes === 1 on Mobile)
    const maxResident = Math.max(1, qualityProfile.maxResidentScenes || 1);
    while (sceneCache.size > maxResident) {
      const oldestId = sceneCache.keys().next().value;
      if (!oldestId || oldestId === resolvedId) break;
      const oldEntry = sceneCache.get(oldestId);
      sceneCache.delete(oldestId);
      if (oldEntry?.root && oldEntry.root !== plazaRoot) {
        if (oldEntry.root.parent === scene) scene.remove(oldEntry.root);
        disposeRootResources(oldEntry.root);
      }
      onEvictScene?.(oldestId);
    }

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
    photorealMaterials.setActiveScene(lightingSceneId, metadata, entry.lanternPositions);
    configureShadowCamera();
    if (isTimeLive) {
      currentTimeHour = getUrretxuLocalHour();
    }
    applySolarHourTargets(currentTimeHour, true);
    postProcessing.rebuildGtaoExclusions();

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

    if (avgFps < 44) {
      lowFpsDuration += safeDt;
      highFpsDuration = 0;
      if (avgFps < 36 && lowFpsDuration > 1.6 && !isMobile && postProcessing.isGtaoEnabled()) {
        postProcessing.setGtaoEnabled(false);
        dprCooldown = 3.0;
        lowFpsDuration = 0;
        return;
      }
      if (lowFpsDuration > 1.2 && currentDpr > minAllowedDpr + 1e-4) {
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

  // --- Public API: update(dt, options) ---
  function update(dt, options = {}) {
    const safeDt = Math.min(Math.max(dt || 0, 0), 0.1);
    const introFlight = Boolean(options?.introFlight);
    const isSheltered = Boolean(options?.isSheltered);
    const pitch = Number.isFinite(options?.pitch) ? options.pitch : 0;
    const isSirimiri = Boolean(options?.isSirimiri);
    elapsedTime += safeDt;

    if (!introFlight) {
      // Lightweight dynamic DPR scaling under sustained GPU pressure (paused during FPV dive to prevent resize hitches)
      updateDynamicDpr(dt, safeDt);

      // Smooth exponential FOV damping for 0.5x <-> 1x <-> 2x <-> 3x lens transitions & orientation changes
      const fovDelta = targetFov - camera.fov;
      if (Math.abs(fovDelta) > 0.01) {
        camera.fov += fovDelta * (1 - Math.exp(-FOV_DAMP_RATE * safeDt));
        camera.updateProjectionMatrix();
      } else if (camera.fov !== targetFov) {
        camera.fov = targetFov;
      }
    }

    // Live Urretxu clock gentle tracking (every ~2s)
    if (isTimeLive && !introFlight) {
      liveClockPollAccum += safeDt;
      if (liveClockPollAccum >= 2.0) {
        liveClockPollAccum = 0;
        const liveH = getUrretxuLocalHour();
        if (Math.abs(liveH - currentTimeHour) > 0.002) {
          currentTimeHour = liveH;
          applySolarHourTargets(currentTimeHour, false);
        }
      }
    }

    // Smooth lighting & sky transitions (throttling expensive PMREM cubemap rebuilds cleanly)
    pmremRefreshAccum += safeDt;
    if (visualTransitionRemaining > 0) {
      visualTransitionRemaining = Math.max(0, visualTransitionRemaining - safeDt);
      if (visualTransitionRemaining === 0) {
        applyVisualLerp(1.0);
        if (Math.abs(currentTimeHour - lastPmremHour) > 0.12) {
          syncSkyEnvironment(`${lightingSceneId}:${Math.round(currentTimeHour * 4)}`);
        }
      } else {
        const lerpAlpha = 1 - Math.exp(-safeDt * 8.5);
        applyVisualLerp(lerpAlpha);
        if (pmremRefreshAccum >= 0.45 && Math.abs(currentTimeHour - lastPmremHour) > 0.45) {
          pmremRefreshAccum = 0;
          syncSkyEnvironment(`${lightingSceneId}:${Math.round(currentTimeHour * 4)}`);
        }
      }
      if (!introFlight) {
        renderer.shadowMap.needsUpdate = true;
        shadowUpdateAccum = 0;
      }
    } else if (!introFlight && renderer.shadowMap.enabled && !renderer.shadowMap.autoUpdate) {
      shadowUpdateAccum += safeDt;
      if (shadowUpdateAccum >= shadowUpdateInterval) {
        shadowUpdateAccum = 0;
        updateTexelSnappedShadowTarget();
        renderer.shadowMap.needsUpdate = true;
      }
    }

    // Advance volumetric cloud drift, water ripples, weather transitions, droplets & optics
    if (Math.abs(currentWetness - targetWetness) > 0.001) {
      currentWetness += (targetWetness - currentWetness) * Math.min(1, safeDt * 1.4);
      photorealMaterials.setWetness(currentWetness);
    }
    if (Math.abs(currentNightGlow - targetNightGlow) > 0.001) {
      currentNightGlow += (targetNightGlow - currentNightGlow) * Math.min(1, safeDt * 2.8);
      photorealMaterials.setNightGlow(currentNightGlow);
    }
    photorealMaterials.update(elapsedTime);
    hyperSky.update(safeDt, camera.position);
    sirimiriDrops.update(safeDt, { isSirimiri, isSheltered, pitch });

    postProcessing.updateOpticalFrame({
      dt: safeDt,
      sunDir: skyUniforms.uSunDir.value,
      godRayStrength: currentGodRayStrength,
      sunColor: skyUniforms.uSunCorona.value,
      nightFactor: skyUniforms.uNightFactor.value,
      wetness: currentWetness,
      groundY: Math.max(0, (options?.groundY ?? 0)),
      skyReflTint: skyUniforms.uHorizonColor.value,
      lensId: activeLens,
      dropVecs: sirimiriDrops.getDropVecs(),
      dropCount: sirimiriDrops.getDropCount(),
    });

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

    scene.environment = null;
    photorealMaterials.dispose();
    for (const dm of foliageDepthMatCache.values()) {
      dm.dispose();
    }
    foliageDepthMatCache.clear();
    postProcessing.dispose();
    hyperSky.dispose();
    scene.remove(skyDome);

    scene.remove(keyLight, keyLight.target, hemiLight, fillLight, lanternGroup);
    renderer.dispose();
  }

  // Apply initial real-time Urretxu Urretxu clock immediately (single PMREM cubemap bake at boot)
  applySolarHourTargets(currentTimeHour, true);

  function setQualityProfile(nextId) {
    qualityProfile = qualityManager.setProfile(nextId);
    staticDprCap = Math.min(getDeviceDpr(), qualityProfile.maxDpr);
    dprFloor = qualityProfile.minDpr;
    shadowUpdateInterval = qualityProfile.shadowIntervalSec;
    const maxTex = renderer.capabilities?.maxTextureSize || 4096;
    const targetShadowSize = Math.min(qualityProfile.shadowSize, maxTex);
    if (keyLight.shadow.mapSize.width !== targetShadowSize) {
      keyLight.shadow.mapSize.set(targetShadowSize, targetShadowSize);
      keyLight.shadow.map?.dispose();
      keyLight.shadow.map = null;
      configureShadowCamera();
      renderer.shadowMap.needsUpdate = true;
    } else {
      configureShadowCamera();
    }
    postProcessing.setQualityProfile(qualityProfile);
    photorealMaterials.setQualityProfile(qualityProfile);
    resize();
    return qualityProfile;
  }

  async function compileSceneAsync() {
    const prevTarget = renderer.getRenderTarget();
    const postTarget = postProcessing?.getRenderTarget?.() || null;
    if (postTarget) {
      renderer.setRenderTarget(postTarget);
    }
    try {
      if (typeof renderer.compileAsync === 'function') {
        await renderer.compileAsync(scene, camera);
      } else {
        renderer.compile(scene, camera);
      }
    } finally {
      renderer.setRenderTarget(prevTarget);
    }
  }

  return {
    scene,
    camera,
    renderer,
    loadPlaza,
    preloadPlaza,
    isScenePreloaded,
    compileSceneAsync,
    setTimeHour,
    setTimeLive,
    getTimeHour,
    getTimeLive,
    getTimeState,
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
    setQualityProfile,
    getQualityProfile: () => qualityManager.getProfile(),
    rebuildGtaoExclusions: postProcessing.rebuildGtaoExclusions,
    setFpvMotionBlur: postProcessing.setFpvMotionBlur,
    render,
    update,
    resize,
    dispose,
  };
}
