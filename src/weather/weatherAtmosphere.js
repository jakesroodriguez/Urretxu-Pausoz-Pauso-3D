import * as THREE from 'three';

export const VALID_WEATHERS = Object.freeze(['clear', 'sirimiri', 'snow', 'fog']);

const WEATHER_SET = new Set(VALID_WEATHERS);

const LOSA_RE = /^(MAT_Losa_Plaza|MAT_Granito_Explanada|MAT_Granito_Escalon|MAT_Adoquin_|MAT_Asfalto_|MAT_Hormigon_|MAT_Gradas_Composite|MAT_Plaza_Losas|MAT_.*_Pavimento)/i;
const CESPED_RE = /^(MAT_Verde_Cesped|MAT_Cesped_Ladera|MAT_Tierra_)/i;
const TEJA_RE = /^(MAT_Teja_|MAT_Igl_Teja|MAT_Ayto_Teja|MAT_Iglesia_Teja|MAT_Eroski_Mansarda_Pizarra)/i;

const MATERIAL_LERP_RATE = 2.6;
const FOG_LERP_RATE = 2.2;
const SETTLE_EPSILON = 0.001;

// Pre-allocated colors (zero per-frame allocations)
const FROST_TINT_COLOR = new THREE.Color('#DCE8F5');
const GRASS_FROST_TINT_COLOR = new THREE.Color('#DCEAF6');

const CLEAR_FOG_PRESETS = {
  day: { color: new THREE.Color('#D2E6F9'), density: 0.0036 },
  morning: { color: new THREE.Color('#D2E6F9'), density: 0.0036 },
  sunset: { color: new THREE.Color('#E89D66'), density: 0.0044 },
  night: { color: new THREE.Color('#0E172C'), density: 0.0082 },
};

const WEATHER_FOG_PRESETS = {
  sirimiri: {
    day: { color: new THREE.Color('#B8C7D4'), density: 0.011 },
    morning: { color: new THREE.Color('#B8C7D4'), density: 0.011 },
    sunset: { color: new THREE.Color('#9C8A8E'), density: 0.012 },
    night: { color: new THREE.Color('#182336'), density: 0.0135 },
  },
  snow: {
    day: { color: new THREE.Color('#DCE6F2'), density: 0.0095 },
    morning: { color: new THREE.Color('#DCE6F2'), density: 0.0095 },
    sunset: { color: new THREE.Color('#C4AEBC'), density: 0.0105 },
    night: { color: new THREE.Color('#1A253B'), density: 0.012 },
  },
  fog: {
    day: { color: new THREE.Color('#CBD6E2'), density: 0.028 },
    morning: { color: new THREE.Color('#CBD6E2'), density: 0.028 },
    sunset: { color: new THREE.Color('#C89F90'), density: 0.028 },
    night: { color: new THREE.Color('#1B263B'), density: 0.028 },
  },
};

function classifyMaterial(name) {
  if (!name) return null;
  if (LOSA_RE.test(name)) return 'losa';
  if (CESPED_RE.test(name)) return 'cesped';
  if (TEJA_RE.test(name)) return 'teja';
  return null;
}

function resolveTimeKey(timeOfDay) {
  if (timeOfDay === 'sunset' || timeOfDay === 'night' || timeOfDay === 'morning') {
    return timeOfDay;
  }
  return 'day';
}

/**
 * Plaza Iparragirreko materialak (harlauzak, belarra, teilak) eta laino atmosferikoa
 * eguraldiaren arabera modu leunean egokitzen dituen kontrolatzailea.
 *
 * @param {object} params
 * @param {THREE.Scene} params.scene
 * @param {THREE.Object3D} [params.root]
 */
export function createWeatherAtmosphere({ scene, root, getClearFog }) {
  let currentWeather = 'clear';
  let disposed = false;

  const trackedMaterials = [];
  const seenMaterials = new Set();

  // Scratch Color reused across every material and frame (0 allocations in update)
  const tmpTargetColor = new THREE.Color();
  const tmpClearFogColor = new THREE.Color('#D6ECFF');

  // Cache initial scene fog state so dispose() / 'clear' can restore accurately
  const initialFogRef = scene && scene.fog ? scene.fog : null;
  const hadInitialFog = Boolean(initialFogRef);
  const initialFogColor = initialFogRef && initialFogRef.color
    ? initialFogRef.color.clone()
    : new THREE.Color('#D6ECFF');
  const initialFogDensity =
    initialFogRef && typeof initialFogRef.density === 'number'
      ? initialFogRef.density
      : 0;

  // Reuse existing FogExp2 if present, otherwise keep one pre-allocated FogExp2
  const weatherFog =
    initialFogRef && initialFogRef.isFogExp2
      ? initialFogRef
      : new THREE.FogExp2(initialFogColor.getHex(), initialFogDensity);

  let fogOverrideBlend = 0;
  const overrideFogColor = initialFogColor.clone();
  let overrideFogDensity = initialFogDensity;

  function scanRoot(targetRoot) {
    if (!targetRoot || typeof targetRoot.traverse !== 'function') return;

    targetRoot.traverse((node) => {
      if (!node || !node.material) return;
      const materials = Array.isArray(node.material) ? node.material : [node.material];

      for (let i = 0; i < materials.length; i += 1) {
        const mat = materials[i];
        if (!mat || seenMaterials.has(mat)) continue;

        const category = classifyMaterial(mat.name);
        if (!category) continue;

        seenMaterials.add(mat);
        trackedMaterials.push({
          mat,
          category,
          hasRoughness: typeof mat.roughness === 'number',
          baseRoughness: typeof mat.roughness === 'number' ? mat.roughness : 0.8,
          baseColor: mat.color ? mat.color.clone() : null,
        });
      }
    });
  }

  scanRoot(root);

  function computeTargetMaterialState(entry, weather) {
    const { category, baseRoughness, baseColor } = entry;
    let targetRoughness = baseRoughness;

    if (baseColor) {
      tmpTargetColor.copy(baseColor);
    }

    if (weather === 'sirimiri') {
      if (category === 'losa') {
        targetRoughness = 0.22;
        if (baseColor) {
          tmpTargetColor.setRGB(
            baseColor.r * 0.76,
            baseColor.g * 0.78,
            baseColor.b * 0.82
          );
        }
      } else if (category === 'cesped') {
        targetRoughness = Math.min(baseRoughness, 0.62);
        if (baseColor) {
          tmpTargetColor.setRGB(
            baseColor.r * 0.84,
            baseColor.g * 0.89,
            baseColor.b * 0.86
          );
        }
      } else if (category === 'teja') {
        targetRoughness = Math.min(baseRoughness, 0.36);
        if (baseColor) {
          tmpTargetColor.setRGB(
            baseColor.r * 0.78,
            baseColor.g * 0.79,
            baseColor.b * 0.82
          );
        }
      }
    } else if (weather === 'snow') {
      if (category === 'losa') {
        targetRoughness = THREE.MathUtils.lerp(baseRoughness, 0.76, 0.55);
        if (baseColor) {
          tmpTargetColor.lerp(FROST_TINT_COLOR, 0.34);
        }
      } else if (category === 'cesped') {
        targetRoughness = THREE.MathUtils.lerp(baseRoughness, 0.88, 0.65);
        if (baseColor) {
          tmpTargetColor.lerp(GRASS_FROST_TINT_COLOR, 0.46);
        }
      } else if (category === 'teja') {
        targetRoughness = THREE.MathUtils.lerp(baseRoughness, 0.78, 0.5);
        if (baseColor) {
          tmpTargetColor.lerp(FROST_TINT_COLOR, 0.28);
        }
      }
    } else if (weather === 'fog') {
      if (category === 'losa') {
        targetRoughness = Math.min(baseRoughness, 0.58);
        if (baseColor) {
          tmpTargetColor.setRGB(
            baseColor.r * 0.93,
            baseColor.g * 0.94,
            baseColor.b * 0.96
          );
        }
      } else if (category === 'cesped') {
        targetRoughness = Math.min(baseRoughness, 0.75);
        if (baseColor) {
          tmpTargetColor.setRGB(
            baseColor.r * 0.94,
            baseColor.g * 0.96,
            baseColor.b * 0.96
          );
        }
      } else if (category === 'teja') {
        targetRoughness = Math.min(baseRoughness, 0.62);
        if (baseColor) {
          tmpTargetColor.setRGB(
            baseColor.r * 0.94,
            baseColor.g * 0.95,
            baseColor.b * 0.96
          );
        }
      }
    }

    return targetRoughness;
  }

  function updateMaterials(alpha) {
    for (let i = 0; i < trackedMaterials.length; i += 1) {
      const entry = trackedMaterials[i];
      const { mat } = entry;
      const targetRoughness = computeTargetMaterialState(entry, currentWeather);

      if (entry.hasRoughness) {
        mat.roughness = THREE.MathUtils.lerp(mat.roughness, targetRoughness, alpha);
      }
      if (entry.baseColor && mat.color) {
        mat.color.lerp(tmpTargetColor, alpha);
      }
    }
  }

  function updateFog(fogAlpha, timeKey) {
    if (!scene) return;

    const clearPreset = CLEAR_FOG_PRESETS[timeKey];
    const mapPreset = getClearFog?.(timeKey);
    tmpClearFogColor.set(mapPreset?.fogColor ?? clearPreset.color);
    const clearDensity = hadInitialFog ? (mapPreset?.fogDensity ?? clearPreset.density) : 0;

    if (currentWeather === 'clear') {
      if (fogOverrideBlend <= 0) {
        // Settled in clear mode: ensure no leftover fog if scene had none initially
        if (!hadInitialFog && scene.fog !== null) {
          scene.fog = null;
        }
        return;
      }

      fogOverrideBlend = THREE.MathUtils.lerp(fogOverrideBlend, 0, fogAlpha);
      if (fogOverrideBlend <= SETTLE_EPSILON) {
        fogOverrideBlend = 0;
        if (hadInitialFog) {
          scene.fog = initialFogRef;
          if (initialFogRef && initialFogRef.isFogExp2) {
            initialFogRef.color.copy(tmpClearFogColor);
            initialFogRef.density = clearDensity;
          }
        } else {
          scene.fog = null;
        }
        return;
      }

      if (scene.fog !== weatherFog) {
        scene.fog = weatherFog;
      }
      weatherFog.color.copy(tmpClearFogColor).lerp(overrideFogColor, fogOverrideBlend);
      weatherFog.density = THREE.MathUtils.lerp(
        clearDensity,
        overrideFogDensity,
        fogOverrideBlend
      );
      return;
    }

    // Active non-clear weather: ensure THREE.FogExp2 is enabled on scene
    const weatherPresets = WEATHER_FOG_PRESETS[currentWeather];
    const targetFog = weatherPresets[timeKey];

    if (scene.fog !== weatherFog) {
      if (scene.fog && scene.fog.color) {
        overrideFogColor.copy(scene.fog.color);
        overrideFogDensity = typeof scene.fog.density === 'number' ? scene.fog.density : 0;
      } else {
        overrideFogColor.copy(targetFog.color);
        overrideFogDensity = clearDensity;
      }
      scene.fog = weatherFog;
    }

    if (fogOverrideBlend === 0 && !hadInitialFog) {
      overrideFogColor.copy(targetFog.color);
      overrideFogDensity = 0;
    }

    fogOverrideBlend = THREE.MathUtils.lerp(fogOverrideBlend, 1, fogAlpha);
    if (1 - fogOverrideBlend <= SETTLE_EPSILON) {
      fogOverrideBlend = 1;
    }

    overrideFogColor.lerp(targetFog.color, fogAlpha);
    overrideFogDensity = THREE.MathUtils.lerp(
      overrideFogDensity,
      targetFog.density,
      fogAlpha
    );

    weatherFog.color.copy(tmpClearFogColor).lerp(overrideFogColor, fogOverrideBlend);
    weatherFog.density = THREE.MathUtils.lerp(
      clearDensity,
      overrideFogDensity,
      fogOverrideBlend
    );
  }

  /**
   * Eguraldi aktiboa ezartzen du ('clear' | 'sirimiri' | 'snow' | 'fog').
   * @param {'clear' | 'sirimiri' | 'snow' | 'fog'} weather
   */
  function setWeather(weather) {
    if (disposed) return;
    const normalized = String(weather || '').toLowerCase();
    if (!WEATHER_SET.has(normalized)) {
      console.warn(
        `[weatherAtmosphere] Eguraldi ezezaguna "${weather}". Espero ziren: clear | sirimiri | snow | fog.`
      );
      return;
    }
    currentWeather = normalized;
  }

  /**
   * Uneko eguraldiaren izena itzultzen du.
   * @returns {'clear' | 'sirimiri' | 'snow' | 'fog'}
   */
  function getWeather() {
    return currentWeather;
  }

  /**
   * Fotograma bakoitzean materialen zimurtasuna, kolorea eta lainoa leunki eguneratzen ditu.
   * @param {number} dt
   * @param {object} [options]
   * @param {'day' | 'morning' | 'sunset' | 'night'} [options.timeOfDay]
   */
  function setRoot(nextRoot) {
    if (disposed) return;
    for (let i = 0; i < trackedMaterials.length; i += 1) {
      const entry = trackedMaterials[i];
      if (entry.hasRoughness) {
        entry.mat.roughness = entry.baseRoughness;
      }
      if (entry.baseColor && entry.mat.color) {
        entry.mat.color.copy(entry.baseColor);
      }
    }
    trackedMaterials.length = 0;
    seenMaterials.clear();
    scanRoot(nextRoot);
  }

  function update(dt, options) {
    if (disposed) return;
    const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.05) : 0;
    if (safeDt === 0) return;

    const matAlpha = 1 - Math.exp(-MATERIAL_LERP_RATE * safeDt);
    const fogAlpha = 1 - Math.exp(-FOG_LERP_RATE * safeDt);
    const timeKey = resolveTimeKey(options && options.timeOfDay);

    updateMaterials(matAlpha);
    updateFog(fogAlpha, timeKey);
  }

  /**
   * Jatorrizko materialak eta lainoa berrezartzen ditu, eta erreferentziak askatzen ditu.
   */
  function dispose() {
    if (disposed) return;
    disposed = true;

    for (let i = 0; i < trackedMaterials.length; i += 1) {
      const entry = trackedMaterials[i];
      if (entry.hasRoughness) {
        entry.mat.roughness = entry.baseRoughness;
      }
      if (entry.baseColor && entry.mat.color) {
        entry.mat.color.copy(entry.baseColor);
      }
    }

    if (scene) {
      if (hadInitialFog) {
        scene.fog = initialFogRef;
        if (initialFogRef && initialFogRef.color) {
          initialFogRef.color.copy(initialFogColor);
        }
        if (initialFogRef && typeof initialFogRef.density === 'number') {
          initialFogRef.density = initialFogDensity;
        }
      } else {
        scene.fog = null;
      }
    }

    trackedMaterials.length = 0;
    seenMaterials.clear();
  }

  return {
    setRoot,
    setWeather,
    getWeather,
    update,
    dispose,
  };
}
