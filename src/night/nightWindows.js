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
  /^(MAT_Ayto_Cristal_Oscuro|MAT_Ayto_Cristal_Lucernario|MAT_Cristal_Oscuro|MAT_Iglesia_Vidrio_Opaco|MAT_Iglesia_Vidrio_Plomado|MAT_Aspace_Vidrio_Claro|MAT_Aspace_Vidrio_Menta)(?:\.\d+)?$/i;

const NODE_WINDOW_GLASS_RE = /Ventana.*Cristal/i;

const TARGET_INTENSITY_BY_MODE = {
  day: 0,
  sunset: 0.55,
  night: 1.25,
};

const BUCKET_CONFIGS = [
  { id: 'warm-amber', hex: 0xffbe6b, phase: 0.0, freqA: 1.45, freqB: 3.7 },
  { id: 'soft-gold', hex: 0xffd79a, phase: 2.094, freqA: 1.75, freqB: 4.1 },
  { id: 'warm-candle', hex: 0xff9e44, phase: 4.188, freqA: 1.25, freqB: 4.6 },
];

const LERP_RATE = 3.5; // s^-1 smooth transition across day / sunset / night

function isGlassMaterial(material) {
  if (!material || typeof material.name !== 'string') return false;
  if (GLASS_MATERIAL_NAMES.has(material.name)) return true;
  return GLASS_MATERIAL_SUFFIX_RE.test(material.name);
}

function createBucketMaterial(templateMaterial, hexColor) {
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

  mat.emissive.setHex(hexColor);
  mat.emissiveIntensity = 0;
  if (templateMaterial?.onBeforeCompile) {
    mat.onBeforeCompile = templateMaterial.onBeforeCompile;
    if (templateMaterial.customProgramCacheKey) {
      mat.customProgramCacheKey = templateMaterial.customProgramCacheKey;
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
export function createNightWindows({ root }) {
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

      if (nodeMatches || isGlassMaterial(mat)) {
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
        sourceBuckets = BUCKET_CONFIGS.map((cfg) => {
          const b = {
            material: createBucketMaterial(sourceMat, cfg.hex),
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
