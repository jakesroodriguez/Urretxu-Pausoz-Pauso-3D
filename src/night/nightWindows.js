import * as THREE from 'three';

// ============================================================================
// Night Windows — Emissive Interior Glow for Plaza Iparragirre Glass Meshes
// ============================================================================

const GLASS_MATERIAL_NAMES = new Set([
  'MAT_Ayto_Cristal_Oscuro',
  'MAT_Ayto_Cristal_Lucernario',
  'MAT_Cristal_Oscuro',
]);

const GLASS_MATERIAL_SUFFIX_RE =
  /^(MAT_Ayto_Cristal_Oscuro|MAT_Ayto_Cristal_Lucernario|MAT_Cristal_Oscuro|MAT_Iglesia_Vidrio_Opaco|MAT_Iglesia_Vidrio_Plomado|MAT_Aspace_Vidrio_Menta)(?:\.\d+)?$/i;

const NODE_WINDOW_GLASS_RE = /Ventana.*Cristal/i;
const NON_GLASS_MAT_RE =
  /(marco|siller|ladrillo|revoco|madera|forja|acero|aluminio|metal|hormigon|piedra|rotulo|pizarra|teja|plomo|composite|caliza|granito|zocalo|dintel|alfeizar|persiana|mural|cartel|escaparate)/i;

const TARGET_INTENSITY_BY_MODE = {
  day: 0,
  sunset: 0.42,
  night: 0.92,
};

const BUCKET_CONFIGS = [
  { id: 'warm-amber', hex: 0xffbe6b, phase: 0.0, freqA: 1.45, freqB: 3.7 },
  { id: 'soft-gold', hex: 0xffd79a, phase: 2.094, freqA: 1.75, freqB: 4.1 },
  { id: 'warm-candle', hex: 0xff9e44, phase: 4.188, freqA: 1.25, freqB: 4.6 },
];

const LERP_RATE = 3.5; // s^-1 smooth transition across day / sunset / night

function isGlassMaterial(material, nodeMatches = false) {
  if (!material || typeof material.name !== 'string') return false;
  if (GLASS_MATERIAL_NAMES.has(material.name)) return true;
  if (GLASS_MATERIAL_SUFFIX_RE.test(material.name)) return true;
  if (nodeMatches && !NON_GLASS_MAT_RE.test(material.name) && /cristal|vidrio|lucernario|ventana/i.test(material.name)) {
    return true;
  }
  return false;
}

function createBucketMaterial(templateMaterial, hexColor, { suppressGroundGrilles = false } = {}) {
  let mat;
  if (templateMaterial && 'emissive' in templateMaterial && typeof templateMaterial.clone === 'function') {
    mat = templateMaterial.clone();
  } else {
    mat = new THREE.MeshStandardMaterial({
      color: templateMaterial?.color ? templateMaterial.color.clone() : 0x182028,
      roughness: typeof templateMaterial?.roughness === 'number' ? templateMaterial.roughness : 0.15,
      metalness: typeof templateMaterial?.metalness === 'number' ? templateMaterial.metalness : 0.1,
      transparent: Boolean(templateMaterial?.transparent),
      opacity: typeof templateMaterial?.opacity === 'number' ? templateMaterial.opacity : 1,
      side: templateMaterial?.side ?? THREE.FrontSide,
    });
  }

  // Frosted backlit interior curtains don't cast mirror point-light circles across facade quads at night
  if ('roughness' in mat) {
    mat.roughness = Math.max(typeof mat.roughness === 'number' ? mat.roughness : 0.15, 0.62);
  }
  if ('metalness' in mat) {
    mat.metalness = Math.min(typeof mat.metalness === 'number' ? mat.metalness : 0.1, 0.06);
  }
  if ('envMapIntensity' in mat) {
    mat.envMapIntensity = Math.min(mat.envMapIntensity ?? 1.0, 0.34);
  }

  mat.emissive.setHex(hexColor);
  mat.emissiveIntensity = 0;
  const origCompile = templateMaterial?.onBeforeCompile;
  const origKey = templateMaterial?.customProgramCacheKey;
  if (suppressGroundGrilles && /^(MAT_Ayto_Cristal_Oscuro|MAT_Cristal_Oscuro)(?:\.\d+)?$/i.test(mat.name || '')) {
    mat.customProgramCacheKey = () =>
      `${origKey ? origKey.call(mat) : 'nw'}_nogrndgrille`;
    mat.onBeforeCompile = (shader, ren) => {
      if (origCompile) origCompile.call(mat, shader, ren);
      // Avoid 1px moire white confetti behind Iparragirre Ayto ground-floor grilles & church gate
      if (!shader.fragmentShader.includes('nwGroundAtten')) {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
{
  float nwGroundAtten = smoothstep(3.35, 3.90, prWorldPos.y);
  totalEmissiveRadiance *= nwGroundAtten;
}`
        );
      }
    };
  } else if (origCompile) {
    mat.onBeforeCompile = origCompile;
    if (origKey) {
      mat.customProgramCacheKey = origKey;
    }
  }
  mat.needsUpdate = true;
  return mat;
}

/**
 * Traverses `root` for window glass meshes and assigns them to 3 shared
 * cloned emissive material buckets for low draw-call warm interior lighting.
 *
 * @param {object} options
 * @param {THREE.Object3D} options.root
 * @returns {{
 *   update: (dt: number, state?: { timeOfDay?: string }) => void,
 *   dispose: () => void,
 *   getMeshCount: () => number,
 * }}
 */
export function createNightWindows({ root, sceneId = '' }) {
  if (!root || typeof root.traverse !== 'function') {
    return {
      update() {},
      dispose() {},
      getMeshCount() {
        return 0;
      },
    };
  }

  /** @type {Array<{ mesh: THREE.Mesh, originalMaterial: THREE.Material | THREE.Material[] }>} */
  const restoredEntries = [];
  /** @type {Array<{ material: THREE.Material, phase: number, freqA: number, freqB: number }>} */
  const buckets = [];
  /** @type {Map<THREE.Material, Array<{ material: THREE.Material, phase: number, freqA: number, freqB: number }>>} */
  const bucketsBySource = new Map();
  let assignedCount = 0;

  /** @type {Array<{ mesh: THREE.Mesh, slotIndex: number, sourceMat: THREE.Material }>} */
  const matchedSlots = [];

  root.traverse((node) => {
    if (!node.isMesh || !node.material) return;

    const nodeMatches = typeof node.name === 'string' && NODE_WINDOW_GLASS_RE.test(node.name);
    const materials = Array.isArray(node.material) ? node.material : [node.material];

    let meshMatched = false;
    for (let i = 0; i < materials.length; i += 1) {
      const mat = materials[i];
      if (!mat) continue;

      if (isGlassMaterial(mat, nodeMatches)) {
        matchedSlots.push({ mesh: node, slotIndex: i, sourceMat: mat });
        meshMatched = true;
      }
    }

    if (meshMatched) {
      restoredEntries.push({
        mesh: node,
        originalMaterial: node.material,
      });
    }
  });

  if (matchedSlots.length > 0) {
    // Track per-mesh cloned material arrays for multi-material meshes without
    // allocating extra arrays on single-material meshes.
    const meshArrayMap = new Map();

    for (let i = 0; i < matchedSlots.length; i += 1) {
      const { mesh, slotIndex, sourceMat } = matchedSlots[i];
      let sourceBuckets = bucketsBySource.get(sourceMat);
      if (!sourceBuckets) {
        const suppressGroundGrilles = sceneId === 'iparragirre-plaza';
        sourceBuckets = BUCKET_CONFIGS.map((cfg) => {
          const b = {
            material: createBucketMaterial(sourceMat, cfg.hex, { suppressGroundGrilles }),
            phase: cfg.phase,
            freqA: cfg.freqA,
            freqB: cfg.freqB,
          };
          buckets.push(b);
          return b;
        });
        bucketsBySource.set(sourceMat, sourceBuckets);
      }

      const bucket = sourceBuckets[assignedCount % sourceBuckets.length];
      assignedCount += 1;

      if (Array.isArray(mesh.material)) {
        let nextMaterials = meshArrayMap.get(mesh);
        if (!nextMaterials) {
          nextMaterials = mesh.material.slice();
          meshArrayMap.set(mesh, nextMaterials);
          mesh.material = nextMaterials;
        }
        nextMaterials[slotIndex] = bucket.material;
      } else {
        mesh.material = bucket.material;
      }
    }
  }

  let currentIntensity = 0;
  let elapsed = 0;
  let disposed = false;

  function update(dt, state) {
    if (disposed || buckets.length === 0) return;

    const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;
    const mode = state && typeof state.timeOfDay === 'string' ? state.timeOfDay : 'day';
    const targetIntensity = TARGET_INTENSITY_BY_MODE[mode] ?? 0;

    elapsed += safeDt;

    if (safeDt > 0) {
      const alpha = 1 - Math.exp(-LERP_RATE * safeDt);
      currentIntensity += (targetIntensity - currentIntensity) * alpha;
    }

    if (targetIntensity === 0 && currentIntensity < 0.0005) {
      currentIntensity = 0;
      for (let i = 0; i < buckets.length; i += 1) {
        buckets[i].material.emissiveIntensity = 0;
      }
      return;
    }

    for (let i = 0; i < buckets.length; i += 1) {
      const b = buckets[i];
      const flicker =
        1.0 +
        0.045 * Math.sin(elapsed * b.freqA + b.phase) +
        0.025 * Math.sin(elapsed * b.freqB + b.phase * 1.618);
      b.material.emissiveIntensity = currentIntensity * flicker;
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;

    for (let i = 0; i < restoredEntries.length; i += 1) {
      const entry = restoredEntries[i];
      entry.mesh.material = entry.originalMaterial;
    }
    restoredEntries.length = 0;

    for (let i = 0; i < buckets.length; i += 1) {
      buckets[i].material.dispose();
    }
    buckets.length = 0;
  }

  return {
    update,
    dispose,
    getMeshCount() {
      return restoredEntries.length;
    },
  };
}
