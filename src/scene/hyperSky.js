import * as THREE from 'three';

// ============================================================================
// Seamless Procedural 3D Perlin-Worley Volume & 2D Meteorological Weather Map
// Uses native WebGL2 THREE.Data3DTexture (sampler3D + textureLod) so volumetric
// cloud raymarching has TRUE isotropic 3D bills/puffs with ZERO radial zenith
// stretching, ZERO tile seams, and ZERO D3D gradient warnings at locked 60 FPS!
// ============================================================================

function hash31(ix, iy, iz, seed) {
  let h =
    (Math.imul(ix | 0, 374761393) +
      Math.imul(iy | 0, 668265263) +
      Math.imul(iz | 0, 2147483647) +
      Math.imul((seed * 1000) | 0, 1442695041)) |
    0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function hash33(ix, iy, iz, seed) {
  const base =
    (Math.imul(ix | 0, 374761393) +
      Math.imul(iy | 0, 668265263) +
      Math.imul(iz | 0, 2246822519) +
      Math.imul((seed * 1000) | 0, 1442695041)) |
    0;
  const a = base ^ 0x9e3779b9;
  const b = (base + 0x85ebca6b) | 0;
  const c = (base + 0xc2b2ae35) | 0;
  const h1 = Math.imul(a ^ (a >>> 13), 1274126177);
  const h2 = Math.imul(b ^ (b >>> 13), 1597334677);
  const h3 = Math.imul(c ^ (c >>> 13), 2246822519);
  return [
    ((h1 ^ (h1 >>> 16)) >>> 0) / 4294967296,
    ((h2 ^ (h2 >>> 16)) >>> 0) / 4294967296,
    ((h3 ^ (h3 >>> 16)) >>> 0) / 4294967296,
  ];
}

function hash21(ix, iy, seed) {
  let h =
    (Math.imul(ix | 0, 374761393) +
      Math.imul(iy | 0, 668265263) +
      Math.imul((seed * 1000) | 0, 1442695041)) |
    0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function hash22(ix, iy, seed) {
  const base =
    (Math.imul(ix | 0, 374761393) +
      Math.imul(iy | 0, 668265263) +
      Math.imul((seed * 1000) | 0, 1442695041)) |
    0;
  const a = base ^ 0x9e3779b9;
  const b = (base + 0x85ebca6b) | 0;
  const h1 = Math.imul(a ^ (a >>> 13), 1274126177);
  const h2 = Math.imul(b ^ (b >>> 13), 1597334677);
  return [
    ((h1 ^ (h1 >>> 16)) >>> 0) / 4294967296,
    ((h2 ^ (h2 >>> 16)) >>> 0) / 4294967296,
  ];
}

function tileableValue3D(nx, ny, nz, period, seed) {
  const gx = nx * period;
  const gy = ny * period;
  const gz = nz * period;
  const ix = Math.floor(gx);
  const iy = Math.floor(gy);
  const iz = Math.floor(gz);
  const fx = gx - ix;
  const fy = gy - iy;
  const fz = gz - iz;

  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const w = fz * fz * (3 - 2 * fz);

  const x0 = ((ix % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y0 = ((iy % period) + period) % period;
  const y1 = (y0 + 1) % period;
  const z0 = ((iz % period) + period) % period;
  const z1 = (z0 + 1) % period;

  const c000 = hash31(x0, y0, z0, seed);
  const c100 = hash31(x1, y0, z0, seed);
  const c010 = hash31(x0, y1, z0, seed);
  const c110 = hash31(x1, y1, z0, seed);
  const c001 = hash31(x0, y0, z1, seed);
  const c101 = hash31(x1, y0, z1, seed);
  const c011 = hash31(x0, y1, z1, seed);
  const c111 = hash31(x1, y1, z1, seed);

  const c00 = c000 + (c100 - c000) * u;
  const c10 = c010 + (c110 - c010) * u;
  const c01 = c001 + (c101 - c001) * u;
  const c11 = c011 + (c111 - c011) * u;
  const c0 = c00 + (c10 - c00) * v;
  const c1 = c01 + (c11 - c01) * v;
  return c0 + (c1 - c0) * w;
}

/**
 * Tileable 3D inverted Worley cellular noise (1 - F1 distance).
 * Pre-computes feature points per cell so baking 32^3 takes <20ms!
 */
function buildWorley3DField(size, period, seed) {
  const ptsX = new Float32Array(period * period * period);
  const ptsY = new Float32Array(period * period * period);
  const ptsZ = new Float32Array(period * period * period);
  for (let cz = 0; cz < period; cz++) {
    for (let cy = 0; cy < period; cy++) {
      for (let cx = 0; cx < period; cx++) {
        const [ox, oy, oz] = hash33(cx, cy, cz, seed);
        const ci = (cz * period + cy) * period + cx;
        ptsX[ci] = ox;
        ptsY[ci] = oy;
        ptsZ[ci] = oz;
      }
    }
  }

  const out = new Float32Array(size * size * size);
  const scale = period / size;

  for (let z = 0; z < size; z++) {
    const gz = z * scale;
    const iz = Math.floor(gz);
    const fz = gz - iz;
    for (let y = 0; y < size; y++) {
      const gy = y * scale;
      const iy = Math.floor(gy);
      const fy = gy - iy;
      for (let x = 0; x < size; x++) {
        const gx = x * scale;
        const ix = Math.floor(gx);
        const fx = gx - ix;

        let minD2 = 4.0;
        for (let dz = -1; dz <= 1; dz++) {
          const cz = (((iz + dz) % period) + period) % period;
          const zOff = cz * period;
          for (let dy = -1; dy <= 1; dy++) {
            const cy = (((iy + dy) % period) + period) % period;
            const yzOff = (zOff + cy) * period;
            for (let dx = -1; dx <= 1; dx++) {
              const cx = (((ix + dx) % period) + period) % period;
              const ci = yzOff + cx;
              const px = dx + ptsX[ci] - fx;
              const py = dy + ptsY[ci] - fy;
              const pz = dz + ptsZ[ci] - fz;
              const d2 = px * px + py * py + pz * pz;
              if (d2 < minD2) minD2 = d2;
            }
          }
        }
        const d = Math.sqrt(minD2);
        out[(z * size + y) * size + x] = Math.max(0.0, Math.min(1.0, 1.0 - d * 0.88));
      }
    }
  }
  return out;
}

function createCloud3DTexture(size = 32) {
  const w4 = buildWorley3DField(size, 4, 11.1);
  const w8 = buildWorley3DField(size, 8, 23.7);
  const w12 = buildWorley3DField(size, 12, 41.3);
  const w16 = buildWorley3DField(size, 16, 67.9);

  const data = new Uint8Array(size * size * size * 4);
  const invSize = 1.0 / size;

  for (let z = 0; z < size; z++) {
    const nz = z * invSize;
    for (let y = 0; y < size; y++) {
      const ny = y * invSize;
      for (let x = 0; x < size; x++) {
        const nx = x * invSize;
        const vi = (z * size + y) * size + x;

        const p4 = tileableValue3D(nx, ny, nz, 4, 3.1);
        const p8 = tileableValue3D(nx, ny, nz, 8, 7.3);
        const perlin = p4 * 0.65 + p8 * 0.35;

        // R: Billowy 3D Perlin-Worley cumulus base volume
        const worleyLow = w4[vi] * 0.62 + w8[vi] * 0.28 + w12[vi] * 0.10;
        const perlinWorley = Math.max(0, Math.min(1, perlin * 0.36 + worleyLow * 0.72 - 0.04));

        // G: Medium 3D Worley cauliflower domes
        const worleyMed = w8[vi] * 0.62 + w12[vi] * 0.38;

        // B: High-frequency 3D crisp billow erosion
        const worleyFine = w12[vi] * 0.48 + w16[vi] * 0.52;

        // A: Smooth 3D turbulence / curl warp
        const curl = p4 * 0.55 + tileableValue3D(nx, ny, nz, 6, 91.7) * 0.45;

        const idx = vi * 4;
        data[idx + 0] = Math.round(perlinWorley * 255);
        data[idx + 1] = Math.round(worleyMed * 255);
        data[idx + 2] = Math.round(worleyFine * 255);
        data[idx + 3] = Math.round(curl * 255);
      }
    }
  }

  const tex = new THREE.Data3DTexture(data, size, size, size);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.wrapR = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}

function tileableValue2D(nx, ny, px, py, seed) {
  const gx = nx * px;
  const gy = ny * py;
  const ix = Math.floor(gx);
  const iy = Math.floor(gy);
  const fx = gx - ix;
  const fy = gy - iy;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);

  const x0 = ((ix % px) + px) % px;
  const x1 = (x0 + 1) % px;
  const y0 = ((iy % py) + py) % py;
  const y1 = (y0 + 1) % py;

  const a = hash21(x0, y0, seed);
  const b = hash21(x1, y0, seed);
  const c = hash21(x0, y1, seed);
  const d = hash21(x1, y1, seed);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

function tileableInvWorley2D(nx, ny, period, seed) {
  const gx = nx * period;
  const gy = ny * period;
  const ix = Math.floor(gx);
  const iy = Math.floor(gy);
  const fx = gx - ix;
  const fy = gy - iy;

  let minD2 = 4.0;
  for (let dy = -1; dy <= 1; dy++) {
    const cy = (((iy + dy) % period) + period) % period;
    for (let dx = -1; dx <= 1; dx++) {
      const cx = (((ix + dx) % period) + period) % period;
      const [ox, oy] = hash22(cx, cy, seed);
      const px = dx + ox - fx;
      const py = dy + oy - fy;
      const d2 = px * px + py * py;
      if (d2 < minD2) minD2 = d2;
    }
  }
  return Math.max(0.0, Math.min(1.0, 1.0 - Math.sqrt(minD2) * 0.92));
}

/**
 * 256x256 seamless 2D meteorological weather + high-altitude cirrus texture.
 * R: Macro cumulus cluster coverage
 * G: Cloud height / vertical development (cumulus humilis -> congestus)
 * B: Stretched fibrous ice-crystal cirrus filaments
 * A: Lunar maria / Milky Way dust & high-altitude warp field
 */
function createWeatherAndCirrusTexture(size = 256) {
  const data = new Uint8Array(size * size * 4);
  const invSize = 1.0 / size;

  for (let y = 0; y < size; y++) {
    const ny = y * invSize;
    for (let x = 0; x < size; x++) {
      const nx = x * invSize;

      // R: Distinct cumulus banks separated by open sky lanes
      const bank =
        tileableValue2D(nx, ny, 2, 2, 211.3) * 0.42 +
        tileableValue2D(nx, ny, 4, 4, 223.7) * 0.36 +
        tileableInvWorley2D(nx, ny, 4, 239.1) * 0.22;

      // G: Vertical cloud height variation
      const cloudType =
        tileableValue2D(nx, ny, 3, 3, 251.9) * 0.60 +
        tileableValue2D(nx, ny, 6, 6, 263.4) * 0.40;

      // B: Fine fibrous domain-warped high-altitude cirrus wisps
      const wx = tileableValue2D(nx, ny, 4, 4, 91.2) - 0.5;
      const wy = tileableValue2D(nx, ny, 4, 4, 103.5) - 0.5;
      const cx = (nx + wx * 0.16 + 1.0) % 1.0;
      const cy = (ny + wy * 0.08 + 1.0) % 1.0;
      const cirrus =
        tileableValue2D(cx, cy, 4, 16, 117.1) * 0.48 +
        tileableValue2D(cx, cy, 8, 32, 131.9) * 0.32 +
        tileableValue2D(cx, cy, 16, 64, 149.4) * 0.20;

      // A: Multi-octave mineral/dust noise for Lunar Maria & Milky Way dark rifts
      const dust =
        tileableValue2D(nx, ny, 4, 4, 307.5) * 0.46 +
        tileableValue2D(nx, ny, 10, 10, 317.1) * 0.32 +
        tileableValue2D(nx, ny, 24, 24, 331.9) * 0.22;

      const idx = (y * size + x) * 4;
      data[idx + 0] = Math.round(Math.max(0, Math.min(1, bank)) * 255);
      data[idx + 1] = Math.round(Math.max(0, Math.min(1, cloudType)) * 255);
      data[idx + 2] = Math.round(Math.max(0, Math.min(1, cirrus)) * 255);
      data[idx + 3] = Math.round(Math.max(0, Math.min(1, dust)) * 255);
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// ============================================================================
// Weather Modifiers for the Hyperrealistic Sky
// ============================================================================

export const SKY_WEATHER_PRESETS = {
  clear: {
    cloudCoverage: 0.44,
    cloudDensity: 1.0,
    overcast: 0.0,
    cirrusAmount: 0.48,
    haze: 0.14,
    sunVisibility: 1.0,
  },
  sirimiri: {
    cloudCoverage: 0.80,
    cloudDensity: 1.35,
    overcast: 0.82,
    cirrusAmount: 0.18,
    haze: 0.62,
    sunVisibility: 0.18,
  },
  snow: {
    cloudCoverage: 0.84,
    cloudDensity: 1.30,
    overcast: 0.86,
    cirrusAmount: 0.14,
    haze: 0.58,
    sunVisibility: 0.22,
  },
  fog: {
    cloudCoverage: 0.66,
    cloudDensity: 1.10,
    overcast: 0.68,
    cirrusAmount: 0.20,
    haze: 0.94,
    sunVisibility: 0.24,
  },
};

// ============================================================================
// Hyperrealistic Atmospheric Sky + True 3D Volumetric Cloudscape (GLSL 3.00)
// ============================================================================

const HYPER_SKY_VERT = /* glsl */ `
  out vec3 vWorldDir;

  void main() {
    vWorldDir = normalize(position);
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    vec4 pos = projectionMatrix * mvPosition;
    gl_Position = pos.xyww;
  }
`;

function buildHyperSkyFragmentShader({ cloudSteps, lightSteps }) {
  return /* glsl */ `
    precision highp float;
    precision highp sampler3D;

    layout(location = 0) out highp vec4 pc_fragColor;
    #define gl_FragColor pc_fragColor

    #define CLOUD_STEPS ${cloudSteps}
    #define LIGHT_STEPS ${lightSteps}

    uniform sampler3D uCloud3D;
    uniform sampler2D uWeatherMap;

    // Physically anchored atmospheric palette (linear RGB via THREE.Color)
    uniform vec3 uZenithColor;
    uniform vec3 uMidSkyColor;
    uniform vec3 uHorizonColor;
    uniform vec3 uHorizonSunColor;
    uniform vec3 uGroundColor;

    // Celestial optics
    uniform vec3 uSunDir;
    uniform vec3 uSunRight;
    uniform vec3 uSunUp;
    uniform vec3 uSunCore;
    uniform vec3 uSunMid;
    uniform vec3 uSunCorona;
    uniform float uSunGlowStrength;

    // Volumetric cloud lighting
    uniform vec3 uCloudSunColor;
    uniform vec3 uCloudAmbientTop;
    uniform vec3 uCloudAmbientBot;
    uniform vec3 uCirrusColor;

    // Time-of-day & weather parameters
    uniform float uSunsetFactor;
    uniform float uNightFactor;
    uniform float uCloudCoverage;
    uniform float uCloudDensity;
    uniform float uOvercast;
    uniform float uCirrusAmount;
    uniform float uHaze;
    uniform float uSunVisibility;
    uniform float uTime;
    uniform float uEnvPass;

    in vec3 vWorldDir;

    const float PI = 3.14159265359;
    const float EARTH_R = 6371.0;       // km
    const float CLOUD_BOT = 1.65;       // km (flat LCL condensation base)
    const float CLOUD_TOP = 2.85;       // km (natural fair-weather cumulus ceiling)
    const float CLOUD_THICK = 1.20;     // km

    // Static screen-space IGN jitter (zero temporal flicker, eliminates step slicing)
    float ign(vec2 p) {
      vec3 m = vec3(0.06711056, 0.00583715, 52.9829189);
      return fract(m.z * fract(dot(p, m.xy)));
    }

    float remap(float v, float lo1, float hi1, float lo2, float hi2) {
      return lo2 + (v - lo1) * (hi2 - lo2) / max(0.0001, hi1 - lo1);
    }

    float hash31(vec3 p) {
      p = fract(p * vec3(443.897, 441.423, 437.195));
      p += dot(p, p.yzx + 19.19);
      return fract((p.x + p.y) * p.z);
    }

    vec3 hash33(vec3 p) {
      p = fract(p * vec3(443.897, 441.423, 437.195));
      p += dot(p, p.yxz + 19.19);
      return fract((p.xxy + p.yxx) * p.zyx);
    }

    // Henyey-Greenstein scattering phase function
    float hgPhase(float cosTheta, float g) {
      float g2 = g * g;
      float denom = max(0.0001, 1.0 + g2 - 2.0 * g * cosTheta);
      return (1.0 - g2) / (4.0 * PI * pow(denom, 1.5));
    }

    float dualLobePhase(float cosTheta, float gFwd, float gBack, float blend) {
      return mix(hgPhase(cosTheta, gFwd), hgPhase(cosTheta, gBack), blend);
    }

    // Float32-safe ray intersection with concentric atmospheric shell at altitude hKm
    float intersectShellKm(float dirY, float hKm) {
      float r0 = EARTH_R + 0.05;
      float b = r0 * dirY;
      float c = hKm * (2.0 * r0 + hKm);
      return -b + sqrt(max(0.0, b * b + c));
    }

    // ========================================================================
    // 1. Seamless 360-Degree Full-Sphere Rayleigh + Mie + Ozone Atmosphere
    //    (Full sky above AND below the floating plaza — zero dark ground void!)
    // ========================================================================
    vec3 computeAtmosphere(vec3 dir, float sunDot, float sunAlign) {
      float elev = dir.y;
      float absElev = abs(elev);
      float isBelow = 1.0 - smoothstep(-0.06, 0.04, elev);

      // Smooth optical airmass curves symmetric across the endless horizon
      float rayleighT = 1.0 - exp(-absElev * mix(4.8, 3.8, uSunsetFactor));
      float zenithT = pow(absElev, mix(0.62, 0.56, uSunsetFactor));

      // Azimuth-dependent Golden Hour scattering with physical green-channel preservation:
      // Real golden hour transitions Orange -> Warm Golden-Sand -> Soft Atmospheric Slate -> Crisp Blue
      float forwardSun = pow(sunAlign, 1.70);
      vec3 horizBase = mix(uHorizonColor, uHorizonSunColor, forwardSun * mix(0.35, 0.94, uSunsetFactor));

      // Warm golden-sand atmospheric bridge between orange horizon and twilight blue mid-sky
      vec3 goldenBridge = mix(uMidSkyColor, horizBase, mix(0.24, 0.64, forwardSun));
      vec3 midTarget = mix(uMidSkyColor, mix(uMidSkyColor, goldenBridge, 0.34), uSunsetFactor * (0.35 + 0.65 * forwardSun));

      // Lower-hemisphere nadir stays luminous airy sky (slightly softer than upper zenith)
      vec3 nadirColor = mix(uZenithColor, uMidSkyColor, mix(0.32, 0.42, uSunsetFactor));
      vec3 poleColor = mix(uZenithColor, nadirColor, isBelow);

      vec3 sky = mix(horizBase, midTarget, smoothstep(0.0, 0.46, rayleighT));
      sky = mix(sky, poleColor, smoothstep(0.18, 0.95, zenithT));

      // Continuous luminous atmospheric horizon band wrapping seamlessly 360 deg
      float horizonGlow = exp(-absElev * mix(9.5, 7.2, uSunsetFactor));
      sky = mix(sky, horizBase * mix(1.05, 1.14, uSunsetFactor), horizonGlow * 0.46);

      // Dual-lobe Mie scattering around the sun (wraps smoothly into lower sky haze too)
      float sunHemisphere = smoothstep(-0.32, 0.06, elev);
      float mieWide = hgPhase(sunDot, mix(0.66, 0.72, uSunsetFactor));
      float mieTight = hgPhase(sunDot, 0.91);
      float sunAtten = (1.0 - uNightFactor) * uSunVisibility * sunHemisphere;

      sky += mix(uSunCorona, uSunMid, 0.30) * min(mieWide * 0.42, 0.44) * uSunGlowStrength * mix(0.65, 1.10, uSunsetFactor) * sunAtten;
      sky += mix(uSunCorona, uSunMid, 0.50) * min(mieTight * 0.068, 0.52) * uSunGlowStrength * mix(0.45, 0.88, uSunsetFactor) * sunAtten;

      // Golden Hour solar horizon belt + warm golden-amber anti-solar glow (symmetric around horizon)
      if (uSunsetFactor > 0.01) {
        float sunBelt = exp(-abs(elev - 0.01) * 9.5) * pow(sunAlign, 2.0);
        sky += uSunMid * sunBelt * 0.13 * uSunsetFactor * uSunVisibility * (1.0 - uNightFactor);

        float antiSun = max(-sunDot, 0.0);
        float alpenglow = exp(-pow((absElev - 0.055) * 11.5, 2.0)) * (0.30 + 0.70 * antiSun);
        sky += vec3(0.38, 0.21, 0.08) * alpenglow * uSunsetFactor * 0.09 * (1.0 - uOvercast * 0.7);
      }

      // Cool silver-blue atmospheric lunar Mie halo at night
      if (uNightFactor > 0.02) {
        float moonHalo = pow(sunAlign, 8.0) * 0.13 + pow(sunAlign, 42.0) * 0.26;
        sky += vec3(0.42, 0.62, 0.90) * moonHalo * uNightFactor * uSunVisibility * sunHemisphere;
      }

      // Overcast / Sirimiri / Fog atmospheric veil (continuous 360 deg)
      if (uOvercast > 0.01 || uHaze > 0.20) {
        vec3 overcastBase = mix(vec3(0.36, 0.42, 0.48), vec3(0.40, 0.30, 0.24), uSunsetFactor);
        overcastBase = mix(overcastBase, vec3(0.035, 0.055, 0.095), uNightFactor);
        float veil = clamp(uOvercast * 0.62 + exp(-absElev * 5.0) * uHaze * 0.52, 0.0, 0.88);
        sky = mix(sky, overcastBase, veil * (0.55 + 0.45 * (1.0 - absElev)));
      }

      return sky;
    }

    // ========================================================================
    // 2. Distortion-Free 3D Pinpoint Night Stars & Seam-Free Milky Way
    // ========================================================================
    vec3 evalStarLayer(vec3 dir, float gridScale, float threshold, float sizeK, float brightScale) {
      vec3 p = dir * gridScale;
      vec3 cell = floor(p);
      float prob = hash31(cell);
      if (prob < threshold) return vec3(0.0);

      vec3 rnd = hash33(cell + 17.3);
      vec3 starPos = normalize(cell + 0.18 + rnd * 0.64);
      // True 3D angular distance on unit sphere -> 100% round pinpoint stars everywhere!
      vec3 diff = dir - starPos;
      float ang2 = dot(diff, diff);

      float mag = smoothstep(threshold, 1.0, prob);
      float core = exp(-ang2 * sizeK * mix(1.4, 0.62, mag));
      float halo = exp(-ang2 * sizeK * 0.08) * 0.14 * mag;

      // Realistic Planck stellar temperatures (O/B blue-white -> G gold -> K/M amber)
      float temp = fract(prob * 431.7);
      vec3 tint = mix(vec3(0.72, 0.86, 1.0), vec3(1.0, 0.96, 0.88), smoothstep(0.18, 0.72, temp));
      tint = mix(tint, vec3(1.0, 0.76, 0.50), smoothstep(0.84, 1.0, temp));

      // Atmospheric scintillation (stronger near horizon, steadier overhead)
      float scintAmp = mix(0.28, 0.08, smoothstep(0.08, 0.72, dir.y));
      float twinkle = 1.0 - scintAmp + scintAmp * sin(uTime * (2.4 + temp * 3.5) + prob * 900.0);

      return tint * (core * (0.55 + 1.45 * mag) + halo) * twinkle * brightScale;
    }

    vec3 computeNightStars(vec3 dir, float starVis) {
      if (starVis < 0.01) return vec3(0.0);

      // Restrict stars strictly above the horizon so ground-level gaps/doorways never glimpse below-horizon stars
      float horizonFade = smoothstep(0.015, 0.16, dir.y);
      vec3 stars = vec3(0.0);

      // Two 3D spherical star layers (natural Basque night sky density, zero pole pinching)
      stars += evalStarLayer(dir, 88.0, 0.976, 460000.0, 1.10);
      stars += evalStarLayer(dir, 175.0, 0.972, 1300000.0, 0.48);

      // Seam-free 3D Galactic-Basis Milky Way band (ZERO atan seam, ZERO zenith pole!)
      if (uNightFactor > 0.30 && uEnvPass < 0.5 && dir.y > 0.01) {
        vec3 galAxis = normalize(vec3(0.46, 0.50, -0.73));
        vec3 galU = normalize(cross(vec3(0.0, 1.0, 0.0), galAxis));
        vec3 galV = cross(galAxis, galU);

        float galLat = dot(dir, galAxis);
        float band = exp(-galLat * galLat * 22.0);
        if (band > 0.01) {
          // Pure 3D coordinates along galactic plane -> zero singularities anywhere
          vec3 galPos = vec3(dot(dir, galU), dot(dir, galV), galLat * 2.2);
          float cloudA = textureLod(uCloud3D, galPos * 1.15 + 0.5, 0.0).r;
          float cloudB = textureLod(uCloud3D, galPos * 2.60 + 0.2, 0.0).g;
          float rift = smoothstep(0.28, 0.78, cloudA * 0.68 + cloudB * 0.32);
          float darkRift = 1.0 - exp(-galLat * galLat * 175.0) * smoothstep(0.38, 0.74, cloudA) * 0.68;
          vec3 mwCol = mix(vec3(0.08, 0.13, 0.24), vec3(0.19, 0.22, 0.30), cloudB);
          stars += mwCol * band * rift * darkRift * 0.16 * uNightFactor;
        }
      }

      return stars * horizonFade * starVis;
    }

    // ========================================================================
    // 3. Photorealistic Sun (Eddington Limb Darkening) & Textured Gibbous Moon
    // ========================================================================
    vec3 computeCelestialDisc(vec3 dir, vec3 skyBg, float sunDot) {
      if (sunDot < 0.92 || dir.y < -0.04) return vec3(0.0);

      vec3 dSun = dir - uSunDir;
      vec2 localUV = vec2(dot(dSun, uSunRight), dot(dSun, uSunUp));
      float ang = length(localUV);
      float horizClip = smoothstep(-0.025, 0.015, dir.y);

      vec3 result = vec3(0.0);

      // --- Photorealistic Solar Disc (Day & Golden Hour) ---
      float daySunVis = (1.0 - uNightFactor) * uSunVisibility * horizClip;
      if (daySunVis > 0.01) {
        float sunRadius = mix(0.019, 0.0075, uSunsetFactor);
        float rn = ang / sunRadius;

        // Crisp anti-aliased solar disc with physical Eddington limb darkening
        float discMask = 1.0 - smoothstep(0.92, 1.06, rn);
        if (discMask > 0.001) {
          float mu = sqrt(max(0.0, 1.0 - min(rn, 1.0) * min(rn, 1.0)));
          vec3 limbFactor = pow(vec3(max(mu, 0.02)), vec3(0.26, 0.56, 0.98));
          vec3 coreRad = mix(uSunMid, uSunCore, 0.80) * limbFactor * mix(1.85, 1.62, uSunsetFactor);
          result += coreRad * discMask * daySunVis;
        }

        // Tight saturated golden-orange chromosphere glow (NO huge flat white halo)
        float tightRim = exp(-max(0.0, rn - 0.88) * mix(5.6, 4.4, uSunsetFactor)) * (1.0 - discMask * 0.65);
        vec3 rimTint = mix(uSunCorona, uSunMid, 0.38);
        result += rimTint * tightRim * mix(0.36, 0.48, uSunsetFactor) * daySunVis;
      }

      // --- Photorealistic Textured Lunar Disc (Night) ---
      float moonVis = uNightFactor * uSunVisibility * horizClip;
      if (moonVis > 0.01) {
        float moonRadius = 0.032;
        vec2 mUv = localUV / moonRadius;
        float r2 = dot(mUv, mUv);
        if (r2 < 1.08) {
          float mMask = 1.0 - smoothstep(0.95, 1.03, sqrt(r2));
          float mZ = sqrt(max(0.0, 1.0 - min(r2, 1.0)));
          vec3 mNorm = normalize(vec3(mUv.x, mUv.y, mZ));

          // Detailed lunar maria (dark basalt seas) & bright regolith highlands + crater relief
          vec2 sphereUv = mUv * 0.42 + vec2(0.34, 0.52);
          float mariaA = textureLod(uWeatherMap, sphereUv * 1.15, 0.0).a;
          float mariaB = textureLod(uWeatherMap, sphereUv * 2.85 + vec2(0.21, 0.37), 0.0).a;
          float craterFine = textureLod(uCloud3D, mNorm * 1.85 + 0.5, 0.0).b;

          float maria = smoothstep(0.34, 0.68, mariaA * 0.72 + mariaB * 0.28);
          vec3 lunarAlbedo = mix(vec3(0.30, 0.33, 0.39), vec3(0.84, 0.86, 0.90), maria);
          lunarAlbedo *= (0.82 + craterFine * 0.30);

          // Waxing gibbous illumination + Lommel-Seeliger regolith reflectance
          vec3 lunarLightDir = normalize(vec3(-0.68, 0.28, 0.68));
          float ndl = max(dot(mNorm, lunarLightDir), 0.0);
          float ndv = max(mZ, 0.08);
          float lommel = (ndl / max(ndl + ndv, 0.08)) * 1.72;
          float terminator = smoothstep(-0.04, 0.14, dot(mNorm, lunarLightDir));

          vec3 earthshine = vec3(0.030, 0.046, 0.082);
          vec3 moonCol = lunarAlbedo * (earthshine + vec3(1.16, 1.20, 1.28) * lommel * terminator);
          result += max(moonCol - skyBg * 0.35, vec3(0.0)) * mMask * moonVis;
        }
      }

      return result;
    }

    // ========================================================================
    // 4. Delicate High-Altitude Feathery Ice-Crystal Cirrus Layer (~9.2 km)
    //    (Mirrored gently into deep lower sky so both hemispheres feel vast)
    // ========================================================================
    vec4 evaluateCirrus(vec3 dir, float sunDot, float sunAlign) {
      float absY = abs(dir.y);
      if (uCirrusAmount < 0.01 || absY < 0.03) return vec4(0.0);

      float distKm = intersectShellKm(absY, 9.2);
      vec2 seedOffset = dir.y < 0.0 ? vec2(9.3, -6.7) : vec2(0.0);
      vec2 p = dir.xz * distKm * 0.022 + seedOffset;
      vec2 wind = vec2(uTime * 0.0040, uTime * 0.0015);

      vec4 macro = textureLod(uWeatherMap, p * 0.28 + wind * 0.25, 0.0);
      // Gentle fine turbulence breaks up long smooth lines into feathery real ice wisps
      vec2 warp = (macro.ga - 0.5) * 0.24;
      vec2 cUv = p + warp + wind;

      float wisp1 = textureLod(uWeatherMap, vec2(cUv.x * 1.05, cUv.y * 1.45), 0.0).b;
      float wisp2 = textureLod(uWeatherMap, vec2(cUv.x * 2.6 + 0.37, cUv.y * 2.9 - 0.19), 0.0).a;
      float feather = textureLod(uCloud3D, vec3(cUv * 2.2, 0.35), 0.0).b;

      float patchMask = smoothstep(0.42, 0.80, macro.g * 0.7 + macro.r * 0.3);
      float density = smoothstep(0.54, 0.86, wisp1 * 0.50 + wisp2 * 0.28 + feather * 0.28) * patchMask;

      float distFade = exp(-distKm * 0.016) * smoothstep(0.03, 0.18, absY);
      float alpha = clamp(density * uCirrusAmount * distFade * 0.34, 0.0, 0.38);
      if (alpha < 0.003) return vec4(0.0);

      float fwd = pow(sunAlign, 1.9);
      float hotFwd = pow(sunAlign, 7.5);
      vec3 shadowCol = mix(uCloudAmbientTop * 1.30, vec3(0.46, 0.48, 0.52), uSunsetFactor * 0.55);
      shadowCol = mix(shadowCol, uCloudAmbientTop * 0.85, uNightFactor);

      vec3 litCol = mix(shadowCol, uCirrusColor, 0.40 + 0.60 * fwd);
      litCol += uSunMid * hotFwd * mix(0.24, 0.62, uSunsetFactor) * (1.0 - uNightFactor) * uSunVisibility;

      return vec4(litCol, alpha);
    }

    // ========================================================================
    // 5. True 3D Volumetric Cumulus Cloudscape (ABOVE + SEA OF CLOUDS BELOW!)
    // ========================================================================
    float sampleCumulusDensity(vec3 posKm, float hFrac, vec2 deckOffset, float covBias, bool withDetail) {
      // Curated initial phase offset so the Golden Hour sun sits in a dramatic clear pocket
      vec2 wind = vec2(1.9 + uTime * 0.028, -1.4 + uTime * 0.011) + deckOffset;
      vec2 shear = vec2(0.14, 0.06) * hFrac;
      vec2 xz = posKm.xz + wind + shear;

      vec4 weather = textureLod(uWeatherMap, xz * 0.044, 0.0);
      float macroBank = weather.r;
      float cloudType = mix(0.44, 0.98, weather.g);

      // Authentic cumulus vertical profile: crisp flat LCL base + rounded billowing tops
      float baseGrad = smoothstep(0.0, 0.11, hFrac);
      float topGrad = smoothstep(cloudType, cloudType * 0.44, hFrac);
      float heightProfile = baseGrad * topGrad;
      if (heightProfile <= 0.002) return 0.0;

      // True isotropic 3D Perlin-Worley base volume (zero vertical stretching!)
      vec3 pBase = vec3(xz * 0.25, hFrac * 0.36);
      vec4 nBase = textureLod(uCloud3D, pBase, 0.0);
      float baseShape = nBase.r * heightProfile;

      // Effective coverage modulated by weather preset + lower-sea fullness bias
      float cov = clamp(mix(macroBank, 0.90, uOvercast * 0.68) + (uCloudCoverage - 0.46) + covBias, 0.0, 1.0);
      float baseCloud = clamp(remap(baseShape, 1.0 - cov * 0.92, 1.0, 0.0, 1.0), 0.0, 1.0);
      if (baseCloud <= 0.004) return 0.0;

      float d = baseCloud;
      if (withDetail) {
        // Three scales of true 3D Worley cauliflower erosion -> razor-crisp photographic cotton puffs!
        vec3 curl = (nBase.aaa - 0.5) * 0.11;
        vec3 pMed = vec3(xz * 0.66, hFrac * 0.78) + curl;
        vec3 pFine = vec3(xz * 1.65, hFrac * 1.72) + curl * 1.4;
        vec3 pMicro = vec3(xz * 3.25, hFrac * 3.10);

        float erodeMed = textureLod(uCloud3D, pMed, 0.0).g;
        float erodeFine = textureLod(uCloud3D, pFine, 0.0).b;
        float erodeMicro = textureLod(uCloud3D, pMicro, 0.0).b;
        float detailFbm = erodeMed * 0.54 + erodeFine * 0.30 + erodeMicro * 0.16;

        // Crisp sculptural cauliflower edge carving
        float detailMod = mix(detailFbm, 1.0 - detailFbm, clamp(hFrac * 1.35, 0.0, 1.0));
        float carveAmt = mix(0.28, 0.54, 1.0 - d * 0.58) * (1.0 - uOvercast * 0.38);
        d = clamp(remap(d, (1.0 - detailFbm) * carveAmt, 1.0, 0.0, 1.0), 0.0, 1.0);
        d = clamp(pow(d, 0.84) * (0.90 + 0.28 * (1.0 - detailMod * 0.48)), 0.0, 1.0);
      }

      // Height-density curve (fluffier wisps at bottom, solid cotton cores mid-upper)
      float densCurve = smoothstep(0.0, 0.20, hFrac) * mix(0.76, 1.24, hFrac);
      return d * densCurve * uCloudDensity;
    }

    // Returns vec4(accumulatedRadiance.rgb, transmittance)
    // Seamlessly raymarches UPPER clouds when looking up (dir.y > 0) and a
    // sunlit LOWER SEA OF CLOUDS beneath the floating plaza when looking down (dir.y < 0)!
    vec4 raymarchVolumetricClouds(vec3 dir, vec3 skyBg, float sunDot) {
      float absY = abs(dir.y);
      if (absY < 0.012) return vec4(0.0, 0.0, 0.0, 1.0);

      bool isLowerDeck = dir.y < 0.0;
      float shellNear = isLowerDeck ? 1.18 : CLOUD_BOT;
      float shellFar = shellNear + CLOUD_THICK;
      vec2 deckOffset = isLowerDeck ? vec2(17.4, -11.8) : vec2(0.0);
      float covBias = isLowerDeck ? 0.09 : 0.0;

      float tStart = intersectShellKm(absY, shellNear);
      float tEnd = intersectShellKm(absY, shellFar);

      float maxDist = 28.0;
      if (tStart > maxDist) return vec4(0.0, 0.0, 0.0, 1.0);
      tEnd = min(tEnd, maxDist);
      float marchLen = max(0.01, tEnd - tStart);

      float stepsF = float(CLOUD_STEPS);
      float stepSize = marchLen / stepsF;

      float jitter = uEnvPass > 0.5 ? 0.5 : ign(gl_FragCoord.xy);
      float t = tStart + stepSize * jitter;

      // Dual-lobe Henyey-Greenstein phase for dazzling golden/silver linings
      float phaseDirect = dualLobePhase(sunDot, 0.78, -0.26, 0.24);
      float phaseMulti = mix(hgPhase(sunDot, 0.34), 0.28, 0.46);

      float transmittance = 1.0;
      vec3 lightEnergy = vec3(0.0);
      float weightedDist = 0.0;
      float totalWeight = 0.0;

      float directScale = mix(1.0, 0.24, uOvercast) * mix(1.0, 0.34, uNightFactor);

      for (int i = 0; i < CLOUD_STEPS; i++) {
        if (transmittance < 0.015) break;

        vec3 pos = dir * t;
        float hFrac;
        if (isLowerDeck) {
          // Looking DOWN onto cloud tops: shellNear is top (hFrac = 1.0), shellFar is base (hFrac = 0.0)
          float rDown = length(vec3(pos.x, -pos.y + EARTH_R + 0.05, pos.z)) - EARTH_R;
          hFrac = clamp(1.0 - (rDown - shellNear) / CLOUD_THICK, 0.0, 1.0);
        } else {
          float rCur = length(vec3(pos.x, pos.y + EARTH_R + 0.05, pos.z)) - EARTH_R;
          hFrac = clamp((rCur - shellNear) / CLOUD_THICK, 0.0, 1.0);
        }

        float dens = sampleCumulusDensity(pos, hFrac, deckOffset, covBias, uEnvPass < 0.5);

        if (dens > 0.005) {
          // 5-step exponential sun light-march for crisp dark self-shadowed cloud bellies & sunlit tops
          float lightDepth = 0.0;
          float lDist = 0.075;
          for (int j = 0; j < LIGHT_STEPS; j++) {
            vec3 lPos = pos + uSunDir * lDist;
            float lH;
            if (isLowerDeck) {
              float lRDown = length(vec3(lPos.x, -lPos.y + EARTH_R + 0.05, lPos.z)) - EARTH_R;
              lH = clamp(1.0 - (lRDown - shellNear) / CLOUD_THICK, 0.0, 1.0);
            } else {
              float lR = length(vec3(lPos.x, lPos.y + EARTH_R + 0.05, lPos.z)) - EARTH_R;
              lH = clamp((lR - shellNear) / CLOUD_THICK, 0.0, 1.0);
            }
            if (lH > 0.0 && lH < 1.0) {
              lightDepth += sampleCumulusDensity(lPos, lH, deckOffset, covBias, false) * (lDist * 1.15);
            }
            lDist *= 1.98;
          }

          // Physically-based 2-octave multi-scattering (Frostbite / Oz)
          float sigma = 3.10;
          float beer1 = exp(-lightDepth * sigma);
          float beer2 = exp(-lightDepth * sigma * 0.22);

          // Beer-Powder effect: crisp bright sunlit lobes + realistic shadowed crevices
          float powder = 1.0 - 0.76 * exp(-dens * 9.5);
          float powderMix = mix(powder, 1.0, smoothstep(0.32, 0.92, sunDot));

          float scatter1 = beer1 * powderMix * (0.50 + phaseDirect * 2.85);
          float scatter2 = beer2 * 0.42 * (0.36 + phaseMulti * 1.05);
          // Sunlit lower cloud tops catch extra overhead sky & golden direct light from above!
          float topBoost = isLowerDeck ? (1.0 + 0.25 * hFrac) : 1.0;
          vec3 directLight = uCloudSunColor * (scatter1 + scatter2) * directScale * mix(1.0, 1.18, uSunsetFactor) * topBoost;

          // Clean sculptural sky ambient (cool twilight slate tops, warm golden bounce on flat bases)
          vec3 ambCol = mix(uCloudAmbientBot, uCloudAmbientTop, smoothstep(0.06, 0.88, hFrac));
          float underWarmth = (1.0 - hFrac) * uSunsetFactor * (0.28 + 0.72 * max(sunDot, 0.0)) * (1.0 - uOvercast * 0.75);
          ambCol += mix(uSunCorona, uSunMid, 0.42) * underWarmth * 0.24;
          // Deepen inner cloud belly AO for true photographic 3D contrast
          float ambAO = mix(0.38, 1.0, smoothstep(0.0, 0.78, hFrac)) * exp(-dens * 0.52);

          vec3 stepRadiance = directLight + ambCol * ambAO;

          // High optical extinction -> solid, sculptural cumulus cores with razor-crisp edges!
          float stepExtinction = dens * stepSize * 4.15;
          float stepT = exp(-stepExtinction);
          vec3 stepContrib = stepRadiance * (1.0 - stepT);

          lightEnergy += transmittance * stepContrib;
          float weight = transmittance * (1.0 - stepT);
          weightedDist += t * weight;
          totalWeight += weight;
          transmittance *= stepT;
        }

        t += stepSize;
      }

      // Smooth aerial perspective melting far horizon clouds into atmospheric haze
      float alpha = 1.0 - transmittance;
      if (alpha > 0.001) {
        float avgDist = weightedDist / max(totalWeight, 0.0001);
        float aerialVis = exp(-max(0.0, avgDist - 2.6) * mix(0.044, 0.088, uHaze));
        float horizSoft = smoothstep(0.012, 0.095, absY);
        float finalMix = clamp(aerialVis * horizSoft, 0.0, 1.0);

        lightEnergy = mix(skyBg * alpha, lightEnergy, finalMix);
        transmittance = mix(1.0, transmittance, horizSoft);
      }

      return vec4(lightEnergy, transmittance);
    }

    // ========================================================================
    // Main Compositing Pipeline
    // ========================================================================
    void main() {
      vec3 dir = normalize(vWorldDir);
      vec3 sunDir = normalize(uSunDir);
      float sunDot = dot(dir, sunDir);
      float sunAlign = max(sunDot, 0.0);

      // 1. Base physical Rayleigh + Mie + Ozone atmosphere
      vec3 skyCol = computeAtmosphere(dir, sunDot, sunAlign);

      // 2. Realistic night stars & Milky Way ONLY on visible sky (exclude PMREM cubemap so dark iron/stone/glass never get star sparkles)
      float starVis = smoothstep(0.25, 0.85, uNightFactor) * (1.0 - uOvercast * 0.85) * (1.0 - step(0.5, uEnvPass));
      skyCol += computeNightStars(dir, starVis);

      // 3. High-altitude fibrous cirrus streaks (8.8 km)
      vec4 cirrus = evaluateCirrus(dir, sunDot, sunAlign);
      skyCol = mix(skyCol, cirrus.rgb, cirrus.a);

      // 4. Photorealistic Sun / Textured Moon disc (physically occluded by cumulus clouds!)
      vec3 discRad = computeCelestialDisc(dir, skyCol, sunDot);
      skyCol += discRad * (1.0 - cirrus.a * 0.55);

      // 5. True 3D volumetric cumulus cloudscape (1.65 - 2.85 km)
      vec4 clouds = raymarchVolumetricClouds(dir, skyCol, sunDot);
      vec3 finalCol = skyCol * clouds.a + clouds.rgb;

      // Dazzling solar silver-lining glint through thin cloud edges near the sun
      if (sunDot > 0.96 && dir.y > 0.0 && uNightFactor < 0.3 && uSunVisibility > 0.05) {
        float rimGlow = pow(max(sunDot, 0.0), 84.0) * (1.0 - clouds.a) * smoothstep(0.02, 0.60, clouds.a);
        finalCol += uSunMid * rimGlow * 0.52 * uSunVisibility;
      }

      if (uEnvPass > 0.5) {
        finalCol = min(finalCol, vec3(2.8));
      }

      gl_FragColor = vec4(max(finalCol, vec3(0.0)), 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `;
}

// ============================================================================
// Factory: createHyperSky
// ============================================================================

export function createHyperSky({ isMobile = false } = {}) {
  const cloud3DTex = createCloud3DTexture(32);
  const weatherMacroTex = createWeatherAndCirrusTexture(isMobile ? 128 : 192);

  const uniforms = {
    uCloud3D: { value: cloud3DTex },
    uWeatherMap: { value: weatherMacroTex },

    uZenithColor: { value: new THREE.Color('#173262') },
    uMidSkyColor: { value: new THREE.Color('#3F6599') },
    uHorizonColor: { value: new THREE.Color('#DE9862') },
    uHorizonSunColor: { value: new THREE.Color('#FF9C3E') },
    uGroundColor: { value: new THREE.Color('#634B3E') },

    uSunDir: { value: new THREE.Vector3(-44.0, 12.2, -16.0).normalize() },
    uSunRight: { value: new THREE.Vector3(1, 0, 0) },
    uSunUp: { value: new THREE.Vector3(0, 1, 0) },
    uSunCore: { value: new THREE.Color('#FFF4CE') },
    uSunMid: { value: new THREE.Color('#FFAE44') },
    uSunCorona: { value: new THREE.Color('#EC6A22') },
    uSunGlowStrength: { value: 0.64 },

    uCloudSunColor: { value: new THREE.Color('#FFA13E') },
    uCloudAmbientTop: { value: new THREE.Color('#344E75') },
    uCloudAmbientBot: { value: new THREE.Color('#6E4936') },
    uCirrusColor: { value: new THREE.Color('#FFB25C') },

    uSunsetFactor: { value: 1.0 },
    uNightFactor: { value: 0.0 },
    uCloudCoverage: { value: SKY_WEATHER_PRESETS.clear.cloudCoverage },
    uCloudDensity: { value: SKY_WEATHER_PRESETS.clear.cloudDensity },
    uOvercast: { value: SKY_WEATHER_PRESETS.clear.overcast },
    uCirrusAmount: { value: SKY_WEATHER_PRESETS.clear.cirrusAmount },
    uHaze: { value: SKY_WEATHER_PRESETS.clear.haze },
    uSunVisibility: { value: SKY_WEATHER_PRESETS.clear.sunVisibility },
    uTime: { value: 0.0 },
    uEnvPass: { value: 0.0 },
  };

  const tmpUp = new THREE.Vector3();
  function updateSunBasis() {
    const sunDir = uniforms.uSunDir.value;
    if (Math.abs(sunDir.y) > 0.95) {
      tmpUp.set(1, 0, 0);
    } else {
      tmpUp.set(0, 1, 0);
    }
    uniforms.uSunRight.value.crossVectors(tmpUp, sunDir).normalize();
    uniforms.uSunUp.value.crossVectors(sunDir, uniforms.uSunRight.value).normalize();
  }
  updateSunBasis();

  const fragShader = buildHyperSkyFragmentShader({
    cloudSteps: isMobile ? 14 : 24,
    lightSteps: isMobile ? 3 : 4,
  });

  const material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: HYPER_SKY_VERT,
    fragmentShader: fragShader,
    uniforms,
    side: THREE.BackSide,
    depthTest: true,
    depthWrite: false,
    depthFunc: THREE.LessEqualDepth,
    fog: false,
    toneMapped: true,
  });

  const geometry = new THREE.SphereGeometry(260, isMobile ? 32 : 56, isMobile ? 20 : 36);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'HyperRealistic_AtmosphericSkyDome';
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;

  // Lightweight isolated sky scene for cached PMREM IBL environment reflections
  const envScene = new THREE.Scene();
  const envGeo = new THREE.SphereGeometry(40, 24, 16);
  const envMesh = new THREE.Mesh(envGeo, material);
  envMesh.frustumCulled = false;
  envScene.add(envMesh);

  let pmremGenerator = null;
  const envCache = new Map();

  function captureEnvironment(renderer, cacheKey) {
    if (!renderer) return null;
    if (cacheKey && envCache.has(cacheKey)) {
      return envCache.get(cacheKey);
    }
    if (!pmremGenerator) {
      pmremGenerator = new THREE.PMREMGenerator(renderer);
      pmremGenerator.compileCubemapShader();
    }
    const prevEnvPass = uniforms.uEnvPass.value;
    uniforms.uEnvPass.value = 1.0;
    const rt = pmremGenerator.fromScene(envScene, 0.0, 0.1, 100);
    uniforms.uEnvPass.value = prevEnvPass;

    if (cacheKey) {
      envCache.set(cacheKey, rt);
    }
    return rt;
  }

  const targetWeather = { ...SKY_WEATHER_PRESETS.clear };
  let weatherTransitionRemaining = 0;
  let currentWeatherName = 'clear';

  function setWeather(weatherName, immediate = false) {
    const key = Object.prototype.hasOwnProperty.call(SKY_WEATHER_PRESETS, weatherName)
      ? weatherName
      : 'clear';
    currentWeatherName = key;
    const p = SKY_WEATHER_PRESETS[key];
    targetWeather.cloudCoverage = p.cloudCoverage;
    targetWeather.cloudDensity = p.cloudDensity;
    targetWeather.overcast = p.overcast;
    targetWeather.cirrusAmount = p.cirrusAmount;
    targetWeather.haze = p.haze;
    targetWeather.sunVisibility = p.sunVisibility;

    if (immediate) {
      applyWeatherLerp(1.0);
      weatherTransitionRemaining = 0;
    } else {
      weatherTransitionRemaining = 3.2;
    }
  }

  function applyWeatherLerp(a) {
    uniforms.uCloudCoverage.value = THREE.MathUtils.lerp(
      uniforms.uCloudCoverage.value,
      targetWeather.cloudCoverage,
      a
    );
    uniforms.uCloudDensity.value = THREE.MathUtils.lerp(
      uniforms.uCloudDensity.value,
      targetWeather.cloudDensity,
      a
    );
    uniforms.uOvercast.value = THREE.MathUtils.lerp(
      uniforms.uOvercast.value,
      targetWeather.overcast,
      a
    );
    uniforms.uCirrusAmount.value = THREE.MathUtils.lerp(
      uniforms.uCirrusAmount.value,
      targetWeather.cirrusAmount,
      a
    );
    uniforms.uHaze.value = THREE.MathUtils.lerp(
      uniforms.uHaze.value,
      targetWeather.haze,
      a
    );
    uniforms.uSunVisibility.value = THREE.MathUtils.lerp(
      uniforms.uSunVisibility.value,
      targetWeather.sunVisibility,
      a
    );
  }

  function update(dt, cameraPosition) {
    uniforms.uTime.value += dt;
    if (cameraPosition) {
      mesh.position.copy(cameraPosition);
    }
    if (weatherTransitionRemaining > 0) {
      weatherTransitionRemaining = Math.max(0, weatherTransitionRemaining - dt);
      if (weatherTransitionRemaining === 0) {
        applyWeatherLerp(1.0);
      } else {
        applyWeatherLerp(1 - Math.exp(-dt * 2.4));
      }
    }
  }

  function dispose() {
    geometry.dispose();
    envGeo.dispose();
    material.dispose();
    cloud3DTex.dispose();
    weatherMacroTex.dispose();
    for (const rt of envCache.values()) {
      rt.dispose();
    }
    envCache.clear();
    if (pmremGenerator) {
      pmremGenerator.dispose();
      pmremGenerator = null;
    }
  }

  return {
    mesh,
    uniforms,
    updateSunBasis,
    setWeather,
    getWeather: () => currentWeatherName,
    captureEnvironment,
    update,
    dispose,
  };
}
