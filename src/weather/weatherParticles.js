import * as THREE from 'three';

/**
 * Eguraldi partikulen sistema arina (Iparragirre Plaza 3D).
 * Onartutako egoerak: 'clear', 'sirimiri', 'snow', 'fog'.
 *
 * Ezaugarri teknikoak:
 * - THREE.Points bakarra BufferGeometry + ShaderMaterial-ekin.
 * - 28 x 18 x 28 m-ko kutxa modularra jokalariaren posizioaren inguruan.
 * - Zero esleipen (allocation) fotograma bakoitzeko.
 * - 'clear' eta 'fog' egoeretan points.visible = false (GPU kostua = 0).
 */

export const WEATHER_STATES = Object.freeze(['clear', 'sirimiri', 'snow', 'fog']);

const VALID_WEATHERS = new Set(WEATHER_STATES);

const BOX_WIDTH = 28;
const BOX_HEIGHT = 18;
const BOX_DEPTH = 28;
const BOX_Y_OFFSET = 2.5;

const COUNTS_DESKTOP = {
  sirimiri: 850,
  snow: 650,
};

const COUNTS_MOBILE = {
  sirimiri: 420,
  snow: 320,
};

const COLOR_TRANSITION_RATE = 6.0;

// Kolore eta opakutasun paletak eguraldi eta eguneko momentuaren arabera
const PALETTES = {
  sirimiri: {
    day: { color: new THREE.Color('#dce8f4'), opacity: 0.44 },
    sunset: { color: new THREE.Color('#ebd3c8'), opacity: 0.4 },
    night: { color: new THREE.Color('#9fb6d0'), opacity: 0.34 },
  },
  snow: {
    day: { color: new THREE.Color('#f5f9ff'), opacity: 0.84 },
    sunset: { color: new THREE.Color('#ffefe4'), opacity: 0.8 },
    night: { color: new THREE.Color('#cad9ee'), opacity: 0.7 },
  },
};

const VERTEX_SHADER = /* glsl */ `
  attribute vec4 aRandom;

  uniform float uTime;
  uniform float uMode;
  uniform float uPixelRatio;
  uniform float uMaxPointSize;
  uniform vec3 uBoxCenter;
  uniform vec3 uBoxSize;
  uniform vec3 uHalfBox;

  varying float vAlpha;
  varying float vMode;
  varying vec2 vScreenDir;
  varying float vForeshorten;
  varying float vPointSize;

  void main() {
    float speedMult = aRandom.x;
    float freq = aRandom.y;
    float phase = aRandom.z * 6.2831853;
    float sizeRand = aRandom.w;

    // Sirimiri: euri fin eta inklinatua; Elurra: erorketa leuna haizearekin
    vec3 rainVel = vec3(1.15, -11.5, 0.55) * speedMult;
    vec3 snowVel = vec3(0.45, -1.55, 0.25) * speedMult;
    vec3 vel = mix(rainVel, snowVel, uMode);

    // Elurraren kulunka horizontala (sirimiri egoeran 0)
    float flutterAmp = 0.55 * uMode;
    vec3 sway = vec3(
      sin(uTime * freq + phase) * flutterAmp,
      0.0,
      cos(uTime * (freq * 0.83) + phase * 1.37) * flutterAmp
    );

    // 28x18x28m kutxaren barruko wrap modularra mundu-koordenatuetan
    vec3 worldMotion = position + vel * uTime + sway;
    vec3 localRel = mod(worldMotion - uBoxCenter + uHalfBox, uBoxSize) - uHalfBox;

    vec4 mvPosition = modelViewMatrix * vec4(localRel, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    float dist = max(-mvPosition.z, 0.65);

    // Ertzetan eta kameratik oso gertu desagertze leuna (bat-bateko agerpenik gabe)
    vec3 edgeRatio = abs(localRel) / uHalfBox;
    float boxFade =
      (1.0 - smoothstep(0.74, 1.0, edgeRatio.x)) *
      (1.0 - smoothstep(0.70, 1.0, edgeRatio.y)) *
      (1.0 - smoothstep(0.74, 1.0, edgeRatio.z));
    float nearFade = smoothstep(0.45, 1.35, -mvPosition.z);

    vAlpha = boxFade * nearFade * (0.72 + 0.28 * sizeRand);
    vMode = uMode;

    // Proiektatu abiadura ikuspegi-espaziora tanten norabide erreala marrazteko
    vec3 viewVel = mat3(viewMatrix) * vel;
    float xyLen = length(viewVel.xy);
    float velLen = max(length(viewVel), 0.001);
    vScreenDir = xyLen > 0.001 ? (viewVel.xy / xyLen) : vec2(0.0, -1.0);
    vForeshorten = clamp(xyLen / velLen, 0.30, 1.0);

    float rainSize = mix(11.0, 17.5, sizeRand);
    float snowSize = mix(5.5, 11.5, sizeRand);
    float baseSize = mix(rainSize, snowSize, uMode);

    float computedSize = baseSize * uPixelRatio * (13.0 / dist);
    float minSize = mix(4.5, 2.2, uMode) * uPixelRatio;
    gl_PointSize = clamp(computedSize, minSize, uMaxPointSize * uPixelRatio);
    vPointSize = gl_PointSize;
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;

  varying float vAlpha;
  varying float vMode;
  varying vec2 vScreenDir;
  varying float vForeshorten;
  varying float vPointSize;

  void main() {
    if (vAlpha <= 0.004) discard;

    // gl_PointCoord [0..1] (+y behera) -> zentratutako [-0.5..0.5] (+y gora)
    vec2 uv = vec2(gl_PointCoord.x - 0.5, 0.5 - gl_PointCoord.y);
    float shapeAlpha = 0.0;

    if (vMode < 0.5) {
      // Sirimiri marra fina, ikuspegiaren arabera biratua
      vec2 dir = vScreenDir;
      vec2 perp = vec2(dir.y, -dir.x);
      vec2 rotUv = vec2(dot(uv, perp), dot(uv, dir));

      float halfWidth = max(0.042, 0.75 / max(vPointSize, 4.0));
      float streakX = exp(-pow(rotUv.x / halfWidth, 2.0));

      float halfLen = mix(0.22, 0.48, vForeshorten);
      float streakY = smoothstep(halfLen, halfLen * 0.18, abs(rotUv.y));

      shapeAlpha = streakX * streakY;
    } else {
      // Elur-maluta leuna, erdigune argitsuarekin
      float r = length(uv);
      float outer = smoothstep(0.5, 0.06, r);
      float core = smoothstep(0.26, 0.0, r) * 0.35;
      shapeAlpha = clamp(outer * outer + core, 0.0, 1.0);
    }

    float finalAlpha = shapeAlpha * vAlpha * uOpacity;
    if (finalAlpha <= 0.004) discard;

    gl_FragColor = vec4(uColor, finalAlpha);
    #include <colorspace_fragment>
  }
`;

function createSeededRandom(seed = 1820) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function getSafePixelRatio(isMobile) {
  if (typeof window === 'undefined') return 1;
  const dpr = Number(window.devicePixelRatio) || 1;
  return Math.min(Math.max(dpr, 1), isMobile ? 1.5 : 2.0);
}

/**
 * Eguraldi partikulen sistema sortzen du (sirimiri eta elurra).
 * @param {object} options
 * @param {THREE.Scene} options.scene - Eszena nagusia.
 * @param {boolean} [options.isMobile=false] - Gailu mugikorra den ala ez.
 */
export function createWeatherParticles({ scene, isMobile = false } = {}) {
  if (!scene || typeof scene.add !== 'function') {
    throw new Error('createWeatherParticles: baliozko THREE.Scene bat behar da.');
  }

  const counts = isMobile ? COUNTS_MOBILE : COUNTS_DESKTOP;
  const maxCount = Math.max(counts.sirimiri, counts.snow);

  const positions = new Float32Array(maxCount * 3);
  const randoms = new Float32Array(maxCount * 4);
  const rand = createSeededRandom(0x49504152);

  for (let i = 0; i < maxCount; i++) {
    const i3 = i * 3;
    positions[i3] = (rand() - 0.5) * BOX_WIDTH;
    positions[i3 + 1] = (rand() - 0.5) * BOX_HEIGHT;
    positions[i3 + 2] = (rand() - 0.5) * BOX_DEPTH;

    const i4 = i * 4;
    randoms[i4] = 0.82 + rand() * 0.36; // Abiadura biderkatzailea
    randoms[i4 + 1] = 1.1 + rand() * 1.4; // Maiztasuna (rad/s)
    randoms[i4 + 2] = rand(); // Fasea [0..1]
    randoms[i4 + 3] = rand(); // Tamaina ausazkotasuna [0..1]
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aRandom', new THREE.BufferAttribute(randoms, 4));
  geometry.setDrawRange(0, 0);

  const uniforms = {
    uTime: { value: 0 },
    uMode: { value: 0 },
    uPixelRatio: { value: getSafePixelRatio(isMobile) },
    uMaxPointSize: { value: isMobile ? 28.0 : 38.0 },
    uBoxCenter: { value: new THREE.Vector3(0, BOX_Y_OFFSET, 0) },
    uBoxSize: { value: new THREE.Vector3(BOX_WIDTH, BOX_HEIGHT, BOX_DEPTH) },
    uHalfBox: { value: new THREE.Vector3(BOX_WIDTH * 0.5, BOX_HEIGHT * 0.5, BOX_DEPTH * 0.5) },
    uColor: { value: new THREE.Color().copy(PALETTES.sirimiri.day.color) },
    uOpacity: { value: PALETTES.sirimiri.day.opacity },
  };

  const material = new THREE.ShaderMaterial({
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    uniforms,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.NormalBlending,
    fog: false,
  });

  const points = new THREE.Points(geometry, material);
  points.name = 'Plaza_WeatherParticles';
  points.visible = false;
  points.frustumCulled = false;
  points.renderOrder = 25;
  scene.add(points);

  let currentWeather = 'clear';
  let currentTimeOfDay = 'day';
  let elapsed = 0;
  let needsPaletteSnap = true;
  let disposed = false;

  function resolvePalette(weather, timeOfDay) {
    const modePalette = weather === 'snow' ? PALETTES.snow : PALETTES.sirimiri;
    return modePalette[timeOfDay] || modePalette.day;
  }

  function setWeather(weather) {
    if (disposed) return currentWeather;

    const normalized = String(weather || '').toLowerCase();
    if (!VALID_WEATHERS.has(normalized)) {
      console.warn(
        `[weatherParticles] Eguraldi ezezaguna "${weather}". Espero ziren balioak: clear | sirimiri | snow | fog.`
      );
      return currentWeather;
    }

    const prevWeather = currentWeather;
    currentWeather = normalized;

    if (normalized === 'clear' || normalized === 'fog') {
      points.visible = false;
      geometry.setDrawRange(0, 0);
      return currentWeather;
    }

    const isSnow = normalized === 'snow';
    uniforms.uMode.value = isSnow ? 1.0 : 0.0;
    geometry.setDrawRange(0, isSnow ? counts.snow : counts.sirimiri);

    if (prevWeather !== normalized) {
      elapsed = 0;
      uniforms.uTime.value = 0;
      needsPaletteSnap = true;
    }

    points.visible = true;
    return currentWeather;
  }

  function getWeather() {
    return currentWeather;
  }

  function update(dt, context = {}) {
    if (disposed || !points.visible) return;

    const safeDt = Number.isFinite(dt) ? Math.min(Math.max(dt, 0), 0.05) : 0;
    elapsed += safeDt;
    uniforms.uTime.value = elapsed;
    uniforms.uPixelRatio.value = getSafePixelRatio(isMobile);

    const playerPos = context && context.playerPos;
    if (playerPos) {
      let px = 0;
      let py = 0;
      let pz = 0;

      if (Array.isArray(playerPos)) {
        px = Number(playerPos[0]) || 0;
        py = Number(playerPos[1]) || 0;
        pz = Number(playerPos[2]) || 0;
      } else {
        px = Number(playerPos.x) || 0;
        py = Number(playerPos.y) || 0;
        pz = Number(playerPos.z) || 0;
      }

      const centerY = py + BOX_Y_OFFSET;
      uniforms.uBoxCenter.value.set(px, centerY, pz);
      points.position.set(px, centerY, pz);
    }

    const timeOfDay = context && context.timeOfDay ? String(context.timeOfDay).toLowerCase() : currentTimeOfDay;
    if (timeOfDay === 'day' || timeOfDay === 'sunset' || timeOfDay === 'night') {
      currentTimeOfDay = timeOfDay;
    }

    const target = resolvePalette(currentWeather, currentTimeOfDay);
    if (needsPaletteSnap || safeDt === 0) {
      uniforms.uColor.value.copy(target.color);
      uniforms.uOpacity.value = target.opacity;
      needsPaletteSnap = false;
    } else {
      const alpha = 1 - Math.exp(-COLOR_TRANSITION_RATE * safeDt);
      uniforms.uColor.value.lerp(target.color, alpha);
      uniforms.uOpacity.value += (target.opacity - uniforms.uOpacity.value) * alpha;
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    points.visible = false;
    if (points.parent) {
      points.parent.remove(points);
    }
    geometry.dispose();
    material.dispose();
  }

  return {
    points,
    setWeather,
    getWeather,
    update,
    dispose,
  };
}
