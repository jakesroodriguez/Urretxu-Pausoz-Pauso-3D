import { isMobileDevice } from '../utils/device.js';

export const QUALITY_PROFILES = {
  ultra: {
    id: 'ultra',
    label: 'Ultra (4K PBR)',
    assetTier: 'ultra',
    maxDpr: 2.0,
    minDpr: 1.15,
    msaaSamples: 4,
    gtao: true,
    bloom: true,
    pom: true,
    hexTiling: true,
    microDetail: true,
    shadowSize: 4096,
    pcssShadows: true,
    foliageShadows: true,
    volumetricRays: true,
    volumetricSteps: 16,
    groundSsr: true,
    ssrSteps: 18,
    maxIesLanterns: 12,
    lensOptics: 'full',
    shadowIntervalSec: 0, // 60 Hz dynamic actor shadows
    maxResidentScenes: 3,
    maxPointLights: 4,
    sharpenStrength: 0.16,
  },
  high: {
    id: 'high',
    label: 'High (2K PBR)',
    assetTier: 'high',
    maxDpr: 1.5,
    minDpr: 1.0,
    msaaSamples: 2,
    gtao: true,
    bloom: true,
    pom: false,
    hexTiling: true,
    microDetail: true,
    shadowSize: 2048,
    pcssShadows: true,
    foliageShadows: true,
    volumetricRays: true,
    volumetricSteps: 10,
    groundSsr: true,
    ssrSteps: 10,
    maxIesLanterns: 12,
    lensOptics: 'full',
    shadowIntervalSec: 1 / 30,
    maxResidentScenes: 2,
    maxPointLights: 4,
    sharpenStrength: 0.12,
  },
  mobile: {
    id: 'mobile',
    label: 'Mobile (iPhone 15 Pro HDR)',
    assetTier: 'mobile',
    maxDpr: 1.5,
    minDpr: 0.9,
    msaaSamples: 0,
    gtao: false, // Cycles baked GI in UV1 handles ambient & bounce occlusion at ~0 ms GPU cost
    bloom: true,
    pom: false,
    hexTiling: true,
    microDetail: true,
    shadowSize: 2048,
    pcssShadows: true,
    foliageShadows: true,
    volumetricRays: true,
    volumetricSteps: 10,
    groundSsr: true,
    ssrSteps: 12,
    maxIesLanterns: 12,
    lensOptics: 'full',
    shadowIntervalSec: 1 / 30,
    maxResidentScenes: 1, // Evict inactive scenes strictly to avoid mobile OOM
    maxPointLights: 4,
    sharpenStrength: 0.12,
  },
};

const DEDICATED_GPU_RE = /\b(RTX|GTX|Radeon RX|Radeon Pro|Apple M[1-9]\s*(Pro|Max|Ultra)|Arc A\d{3})\b/i;

function readRequestedProfile() {
  if (typeof window === 'undefined') return null;
  try {
    const q = new URLSearchParams(window.location.search).get('quality');
    if (q && QUALITY_PROFILES[q.toLowerCase()]) {
      return q.toLowerCase();
    }
  } catch {
    // ignore URL access error
  }
  return null;
}

function detectGpuRendererString(renderer) {
  try {
    const gl = renderer?.getContext?.();
    if (!gl) return '';
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    return dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : '';
  } catch {
    return '';
  }
}

export function detectInitialQualityProfile(renderer) {
  const override = readRequestedProfile();
  if (override) return override;

  if (isMobileDevice()) return 'mobile';

  const gpuStr = detectGpuRendererString(renderer);
  const memGb = typeof navigator !== 'undefined' ? navigator.deviceMemory || 8 : 8;
  if (DEDICATED_GPU_RE.test(gpuStr) && memGb >= 4) {
    return 'ultra';
  }
  return 'high';
}

export function createQualityManager(renderer) {
  let activeId = detectInitialQualityProfile(renderer);
  const listeners = new Set();

  function getProfile() {
    return QUALITY_PROFILES[activeId] || QUALITY_PROFILES.high;
  }

  function setProfile(nextId) {
    const norm = String(nextId || '').toLowerCase();
    if (!QUALITY_PROFILES[norm] || norm === activeId) {
      return getProfile();
    }
    activeId = norm;
    const profile = getProfile();
    for (const cb of listeners) {
      try {
        cb(profile);
      } catch (err) {
        console.warn('[QualityManager] Listener error:', err);
      }
    }
    return profile;
  }

  function onChange(cb) {
    if (typeof cb === 'function') {
      listeners.add(cb);
    }
    return () => listeners.delete(cb);
  }

  return {
    getProfile,
    setProfile,
    onChange,
    getProfileId: () => activeId,
  };
}
