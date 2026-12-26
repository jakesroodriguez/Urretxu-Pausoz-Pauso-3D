import * as THREE from 'three';

/**
 * Generates an optical Sapphire Lens Imperfections texture (512x512 RGBA DataTexture):
 *   - R: Subtle out-of-focus Airy dust motes + micro edge pocket smudge (0 in center)
 *   - G: Fine ~34 deg directional cloth-wipe micro-streaks for soft starlight/lantern bloom
 *   - B: Radial sapphire ring scatter modulation
 * Completely invisible (0%) on normal shaded views; only awakens softly under strong HDR graze!
 */
export function createIphoneSapphireLensTexture() {
  const size = 512;
  const data = new Uint8Array(size * size * 4);

  // Deterministic PRNG for clean optical dust distribution biased away from central 22%
  let seed = 152831;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const motes = [];
  for (let i = 0; i < 42; i += 1) {
    const ang = rand() * Math.PI * 2;
    const rad = 0.24 + Math.pow(rand(), 0.72) * 0.44;
    motes.push({
      x: 0.5 + Math.cos(ang) * rad,
      y: 0.5 + Math.sin(ang) * rad,
      r: 0.008 + rand() * 0.022,
      amp: 0.30 + rand() * 0.55,
      ring: rand() > 0.45,
    });
  }

  // Smudge clouds on perimeter (barely perceptible veil unless backlit)
  const smudges = [
    { x: 0.78, y: 0.24, sx: 0.22, sy: 0.14, rot: 0.55, amp: 0.38 },
    { x: 0.20, y: 0.74, sx: 0.19, sy: 0.13, rot: -0.42, amp: 0.28 },
  ];

  const streakAng = 0.58; // ~33 deg diagonal wipe angle
  const ca = Math.cos(streakAng);
  const sa = Math.sin(streakAng);

  for (let y = 0; y < size; y += 1) {
    const v = (y + 0.5) / size;
    for (let x = 0; x < size; x += 1) {
      const u = (x + 0.5) / size;
      const dxC = u - 0.5;
      const dyC = v - 0.5;
      const rC = Math.hypot(dxC, dyC);

      // R: micro dust bokeh circles + perimeter pocket veil
      let rVal = 0.0;
      for (let m = 0; m < motes.length; m += 1) {
        const mt = motes[m];
        const d = Math.hypot(u - mt.x, v - mt.y) / mt.r;
        if (d < 1.0) {
          const core = (1.0 - d * d) * (1.0 - d * d);
          const rim = mt.ring ? Math.exp(-Math.pow((d - 0.72) / 0.16, 2.0)) * 0.65 : 0.0;
          rVal += (core * 0.55 + rim) * mt.amp;
        }
      }
      for (let s = 0; s < smudges.length; s += 1) {
        const sm = smudges[s];
        const lx = u - sm.x;
        const ly = v - sm.y;
        const c = Math.cos(sm.rot);
        const sn = Math.sin(sm.rot);
        const rx = (lx * c - ly * sn) / sm.sx;
        const ry = (lx * sn + ly * c) / sm.sy;
        const d2 = rx * rx + ry * ry;
        if (d2 < 2.2) {
          rVal += Math.exp(-d2 * 1.4) * sm.amp;
        }
      }

      // G: whisper-subtle cloth-wipe micro-streaks along rotated axis
      const su = (u * ca - v * sa) * 140.0;
      const sv = (u * sa + v * ca) * 14.0;
      const streak =
        0.5 +
        0.26 * Math.sin(su + Math.sin(sv * 1.7) * 0.4) +
        0.16 * Math.sin(su * 2.37 + 1.1) +
        0.08 * Math.sin(su * 4.91 - sv * 0.6);
      const streakEnvelope = THREE.MathUtils.smoothstep(rC, 0.14, 0.62);
      const gVal = Math.max(0.0, Math.min(1.0, streak * streakEnvelope * 0.85 + rVal * 0.25));

      // B: clean peripheral sapphire scatter curve (0 in center -> soft bloom halo near corners)
      const bVal = THREE.MathUtils.smoothstep(rC, 0.16, 0.68);

      const idx = (y * size + x) * 4;
      data[idx] = Math.round(Math.min(1.0, rVal) * 255);
      data[idx + 1] = Math.round(gVal * 255);
      data[idx + 2] = Math.round(bVal * 255);
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

export const MAX_RAIN_DROPS = 5;

/**
 * Simulates 0..5 very subtle out-of-focus drizzle droplets on the iPhone camera glass
 * strictly during `sirimiri` weather when NOT standing under an arcade/roof cover.
 */
export function createSirimiriDropsController() {
  const dropVecs = Array.from({ length: MAX_RAIN_DROPS }, () => new THREE.Vector4(0.5, 0.5, 0.02, 0.0));
  const dropStates = Array.from({ length: MAX_RAIN_DROPS }, () => ({
    u: 0.5,
    v: 0.5,
    radius: 0.024,
    alpha: 0.0,
    targetAlpha: 0.0,
    vy: 0.008,
    age: 0.0,
    life: 6.0,
  }));

  let spawnTimer = 1.4;
  let activeCount = 0;

  function pickPeripheralCoord() {
    // Keep center 28% clear so text/POI clarity stays crystal clean
    const ang = Math.random() * Math.PI * 2;
    const rad = 0.24 + Math.random() * 0.22;
    return {
      u: THREE.MathUtils.clamp(0.5 + Math.cos(ang) * rad * 1.15, 0.08, 0.92),
      v: THREE.MathUtils.clamp(0.5 + Math.sin(ang) * rad * 0.95, 0.10, 0.90),
    };
  }

  function update(dt, { isSirimiri = false, isSheltered = false, pitch = 0 } = {}) {
    const safeDt = Math.min(Math.max(dt || 0, 0), 0.1);
    const lookUpBoost = pitch > 0.08 ? 1.0 + Math.min(1.2, (pitch - 0.08) * 1.8) : 1.0;

    if (isSirimiri && !isSheltered) {
      spawnTimer -= safeDt * lookUpBoost;
      if (spawnTimer <= 0) {
        spawnTimer = 1.9 + Math.random() * 2.6;
        // Find an inactive slot
        const slot = dropStates.find((d) => d.alpha < 0.02 && d.targetAlpha <= 0.01);
        if (slot) {
          const pt = pickPeripheralCoord();
          slot.u = pt.u;
          slot.v = pt.v;
          slot.radius = 0.016 + Math.random() * 0.018;
          slot.targetAlpha = 0.42 + Math.random() * 0.36;
          slot.vy = 0.004 + Math.random() * 0.006;
          slot.age = 0.0;
          slot.life = 4.5 + Math.random() * 4.5;
        }
      }
    }

    let visibleCount = 0;
    for (let i = 0; i < MAX_RAIN_DROPS; i += 1) {
      const d = dropStates[i];
      if (!isSirimiri || isSheltered) {
        d.targetAlpha = 0.0;
      } else if (d.targetAlpha > 0) {
        d.age += safeDt;
        d.v -= d.vy * safeDt;
        if (d.age > d.life || d.v < 0.06) {
          d.targetAlpha = 0.0;
        }
      }

      const rate = d.targetAlpha > d.alpha ? 3.2 : (isSheltered ? 0.55 : 0.35);
      d.alpha += (d.targetAlpha - d.alpha) * (1.0 - Math.exp(-rate * safeDt));
      if (d.alpha < 0.005) d.alpha = 0.0;

      if (d.alpha > 0.005) {
        dropVecs[visibleCount].set(d.u, d.v, d.radius, d.alpha);
        visibleCount += 1;
      }
    }
    activeCount = visibleCount;
    for (let i = visibleCount; i < MAX_RAIN_DROPS; i += 1) {
      dropVecs[i].set(0.5, 0.5, 0.01, 0.0);
    }
  }

  return {
    update,
    getDropVecs: () => dropVecs,
    getDropCount: () => activeCount,
    clearAll() {
      for (const d of dropStates) {
        d.alpha = 0;
        d.targetAlpha = 0;
      }
      activeCount = 0;
    },
  };
}

/**
 * Whisper-subtle Sensor-Shift OIS breathing (< 0.06 deg) that preserves exact framing & angles
 * without looking like loose handheld shaky-cam.
 */
export function computeOisMicroSway(elapsedTime, moveSpeed = 0) {
  const stepEnergy = Math.min(1.0, moveSpeed / 4.2);
  const amp = 1.0 + stepEnergy * 0.45;
  const pitch = (Math.sin(elapsedTime * 0.78) * 0.00042 + Math.sin(elapsedTime * 1.93) * 0.00018) * amp;
  const yaw = (Math.cos(elapsedTime * 0.61) * 0.00050 + Math.sin(elapsedTime * 1.47) * 0.00022) * amp;
  const roll = (Math.sin(elapsedTime * 0.49 + 0.8) * 0.00055) * amp;
  return { pitch, yaw, roll };
}
