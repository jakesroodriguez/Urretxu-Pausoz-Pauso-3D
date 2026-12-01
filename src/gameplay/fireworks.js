import * as THREE from 'three';

const MAX_ROCKETS = 10;
const MAX_SPARKS = 840;
const TOTAL_POINTS = MAX_ROCKETS + MAX_SPARKS;

// Vibrant Basque (ikurriña) & Urretxuko jaiak festive RGB palette (linearized bright values)
const FESTIVE_PALETTE = [
  [1.0, 0.16, 0.24], // Gorri bizia (Basque crimson)
  [0.18, 0.92, 0.45], // Berde bizia (Basque emerald)
  [1.0, 0.98, 0.94], // Zuri argia (Pure white)
  [1.0, 0.84, 0.04], // Urrezkoa (Festive gold)
  [0.22, 0.76, 1.0], // Urdin argia (Sky azure)
  [1.0, 0.31, 0.85], // Magenta alaia (Festive magenta)
];

// Curated Basque & fiesta color pairs [primaryIdx, accentIdx]
const BURST_THEMES = [
  [0, 1], // Gorria + Berdea (Ikurriña)
  [0, 2], // Gorria + Zuria
  [1, 2], // Berdea + Zuria
  [3, 0], // Urrea + Gorria
  [3, 2], // Urrea + Zuria
  [4, 3], // Urdina + Urrea
  [5, 3], // Magenta + Urrea
];

function createVoxelParticleTexture() {
  const size = 32;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.clearRect(0, 0, size, size);

  // Outer soft voxel glow square
  ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.fillRect(3, 3, 26, 26);

  // Mid glowing voxel body
  ctx.fillStyle = 'rgba(255, 255, 255, 0.62)';
  ctx.fillRect(6, 6, 20, 20);

  // Crisp bright voxel core
  ctx.fillStyle = 'rgba(255, 255, 255, 1.0)';
  ctx.fillRect(9, 9, 14, 14);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Creates a lightweight THREE.Points voxel fireworks system above Plaza Iparragirre.
 * Zero per-frame heap allocations during update(dt).
 */
export function createFireworks({ scene, onBurst } = {}) {
  if (!scene) {
    throw new Error('createFireworks: beharrezkoa da baliozko Three.js scene bat pasatzea.');
  }

  let disposed = false;
  let showRemaining = 0;
  let launchCooldown = 0;
  let elapsed = 0;
  let hasLiveParticles = false;

  // Preallocated GPU attribute buffers
  const positions = new Float32Array(TOTAL_POINTS * 3);
  const colors = new Float32Array(TOTAL_POINTS * 3);

  for (let i = 0; i < TOTAL_POINTS; i += 1) {
    const i3 = i * 3;
    positions[i3] = 0;
    positions[i3 + 1] = -9999;
    positions[i3 + 2] = 0;
    colors[i3] = 0;
    colors[i3 + 1] = 0;
    colors[i3 + 2] = 0;
  }

  const geometry = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  const colAttr = new THREE.BufferAttribute(colors, 3);
  colAttr.setUsage(THREE.DynamicDrawUsage);

  geometry.setAttribute('position', posAttr);
  geometry.setAttribute('color', colAttr);
  // Wide static bounding sphere so frustum culling never clips high bursts
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 18, 0), 64);

  const texture = createVoxelParticleTexture();
  const material = new THREE.PointsMaterial({
    size: 0.56,
    map: texture,
    vertexColors: true,
    transparent: true,
    opacity: 1.0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true,
    fog: false,
  });

  const points = new THREE.Points(geometry, material);
  points.name = 'plaza-voxel-fireworks';
  points.frustumCulled = false;
  points.visible = false;
  points.userData.noCollision = true;
  scene.add(points);

  // Preallocated flat TypedArrays for rockets (zero GC pressure)
  const rActive = new Uint8Array(MAX_ROCKETS);
  const rX = new Float32Array(MAX_ROCKETS);
  const rY = new Float32Array(MAX_ROCKETS);
  const rZ = new Float32Array(MAX_ROCKETS);
  const rVx = new Float32Array(MAX_ROCKETS);
  const rVy = new Float32Array(MAX_ROCKETS);
  const rVz = new Float32Array(MAX_ROCKETS);
  const rTargetY = new Float32Array(MAX_ROCKETS);
  const rTheme = new Uint8Array(MAX_ROCKETS);
  const rPattern = new Uint8Array(MAX_ROCKETS);
  const rTrailAccum = new Float32Array(MAX_ROCKETS);

  // Preallocated flat TypedArrays for sparks (zero GC pressure)
  const sActive = new Uint8Array(MAX_SPARKS);
  const sX = new Float32Array(MAX_SPARKS);
  const sY = new Float32Array(MAX_SPARKS);
  const sZ = new Float32Array(MAX_SPARKS);
  const sVx = new Float32Array(MAX_SPARKS);
  const sVy = new Float32Array(MAX_SPARKS);
  const sVz = new Float32Array(MAX_SPARKS);
  const sR = new Float32Array(MAX_SPARKS);
  const sG = new Float32Array(MAX_SPARKS);
  const sB = new Float32Array(MAX_SPARKS);
  const sAge = new Float32Array(MAX_SPARKS);
  const sLife = new Float32Array(MAX_SPARKS);
  const sDrag = new Float32Array(MAX_SPARKS);
  const sGravity = new Float32Array(MAX_SPARKS);
  const sFlicker = new Float32Array(MAX_SPARKS);

  let sparkCursor = 0;

  // Reusable burst notification payload (zero per-burst allocation)
  const _burstPayload = {
    x: 0,
    y: 0,
    z: 0,
    r: 1,
    g: 1,
    b: 1,
  };

  function allocSpark(
    x,
    y,
    z,
    vx,
    vy,
    vz,
    r,
    g,
    b,
    life,
    drag,
    gravity,
    flicker
  ) {
    // Ring-buffer search for a free spark slot, falling back to overwriting oldest cursor
    let slot = -1;
    for (let attempt = 0; attempt < MAX_SPARKS; attempt += 1) {
      const idx = (sparkCursor + attempt) % MAX_SPARKS;
      if (sActive[idx] === 0) {
        slot = idx;
        sparkCursor = (idx + 1) % MAX_SPARKS;
        break;
      }
    }
    if (slot === -1) {
      slot = sparkCursor;
      sparkCursor = (sparkCursor + 1) % MAX_SPARKS;
    }

    sActive[slot] = 1;
    sX[slot] = x;
    sY[slot] = y;
    sZ[slot] = z;
    sVx[slot] = vx;
    sVy[slot] = vy;
    sVz[slot] = vz;
    sR[slot] = r;
    sG[slot] = g;
    sB[slot] = b;
    sAge[slot] = 0;
    sLife[slot] = life;
    sDrag[slot] = drag;
    sGravity[slot] = gravity;
    sFlicker[slot] = flicker;
  }

  function launchRocket() {
    let slot = -1;
    for (let i = 0; i < MAX_ROCKETS; i += 1) {
      if (rActive[i] === 0) {
        slot = i;
        break;
      }
    }
    if (slot === -1) return;

    const targetY = 20.0 + Math.random() * 12.0; // Burst height: 20m - 32m
    const startY = 2.0 + Math.random() * 1.2;
    const startX = (Math.random() - 0.5) * 22.0;
    const startZ = (Math.random() - 0.5) * 22.0;
    const riseHeight = targetY - startY;
    const rocketGravity = 9.8;
    const vy = Math.sqrt(2 * rocketGravity * riseHeight) + 2.2;

    rActive[slot] = 1;
    rX[slot] = startX;
    rY[slot] = startY;
    rZ[slot] = startZ;
    rVx[slot] = (Math.random() - 0.5) * 2.4;
    rVy[slot] = vy;
    rVz[slot] = (Math.random() - 0.5) * 2.4;
    rTargetY[slot] = targetY;
    rTheme[slot] = Math.floor(Math.random() * BURST_THEMES.length);
    rPattern[slot] = Math.floor(Math.random() * 3); // 0: sphere, 1: dual-ring, 2: willow
    rTrailAccum[slot] = 0;

    hasLiveParticles = true;
    points.visible = true;
  }

  function detonateRocket(slot) {
    const x = rX[slot];
    const y = rY[slot];
    const z = rZ[slot];
    const theme = BURST_THEMES[rTheme[slot]];
    const pattern = rPattern[slot];
    const primary = FESTIVE_PALETTE[theme[0]];
    const accent = FESTIVE_PALETTE[theme[1]];
    const white = FESTIVE_PALETTE[2];

    rActive[slot] = 0;
    const rIdx3 = slot * 3;
    positions[rIdx3 + 1] = -9999;
    colors[rIdx3] = 0;
    colors[rIdx3 + 1] = 0;
    colors[rIdx3 + 2] = 0;

    const count = pattern === 2 ? 78 : 88;
    const baseSpeed = pattern === 2 ? 7.8 : 9.4;

    for (let i = 0; i < count; i += 1) {
      let dirX = 0;
      let dirY = 0;
      let dirZ = 0;
      let speed = baseSpeed;
      let col = primary;

      if (pattern === 1 && i < 32) {
        // Horizontal celebratory ring + bright core
        const angle = (i / 32) * Math.PI * 2;
        dirX = Math.cos(angle);
        dirY = (Math.random() - 0.5) * 0.14;
        dirZ = Math.sin(angle);
        speed = 10.6 + (Math.random() - 0.5) * 1.4;
        col = accent;
      } else {
        // Uniform spherical distribution (Marsaglia / rejection-free trig)
        const u = Math.random() * 2 - 1;
        const theta = Math.random() * Math.PI * 2;
        const root = Math.sqrt(Math.max(0, 1 - u * u));
        dirX = root * Math.cos(theta);
        dirY = u;
        dirZ = root * Math.sin(theta);

        const isCore = i % 5 === 0;
        if (isCore) {
          speed = baseSpeed * (0.45 + Math.random() * 0.25);
          col = i % 10 === 0 ? white : accent;
        } else {
          speed = baseSpeed * (0.78 + Math.random() * 0.36);
          col = i % 3 === 0 ? accent : primary;
        }
      }

      const life = pattern === 2 ? 1.55 + Math.random() * 0.55 : 1.15 + Math.random() * 0.5;
      const drag = pattern === 2 ? 1.65 : 2.15;
      const gravity = pattern === 2 ? 5.6 : 4.2;

      allocSpark(
        x,
        y,
        z,
        dirX * speed,
        dirY * speed + 0.8,
        dirZ * speed,
        col[0],
        col[1],
        col[2],
        life,
        drag,
        gravity,
        Math.random() * Math.PI * 2
      );
    }

    if (typeof onBurst === 'function') {
      _burstPayload.x = x;
      _burstPayload.y = y;
      _burstPayload.z = z;
      _burstPayload.r = primary[0];
      _burstPayload.g = primary[1];
      _burstPayload.b = primary[2];
      onBurst(_burstPayload);
    }
  }

  function startShow(durationSec = 18) {
    if (disposed) return;
    const duration = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 18;
    showRemaining = Math.max(showRemaining, duration);
    launchCooldown = 0;
    hasLiveParticles = true;
    points.visible = true;

    // Immediate opening salvo so celebration feels instantaneous
    launchRocket();
    launchRocket();
  }

  function update(dt) {
    if (disposed) return;
    const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.05) : 0;
    if (step <= 0) return;

    elapsed += step;

    if (showRemaining > 0) {
      showRemaining = Math.max(0, showRemaining - step);
      launchCooldown -= step;
      if (launchCooldown <= 0) {
        launchRocket();
        // Grand finale double-salvo during final 3 seconds
        if (showRemaining > 0 && showRemaining < 3.0) {
          launchRocket();
          launchCooldown = 0.28 + Math.random() * 0.24;
        } else {
          launchCooldown = 0.48 + Math.random() * 0.45;
        }
      }
    }

    if (!hasLiveParticles && showRemaining <= 0) {
      return;
    }

    let anyAlive = false;

    // 1. Advance rockets & write into points slots [0 .. MAX_ROCKETS - 1]
    for (let i = 0; i < MAX_ROCKETS; i += 1) {
      const i3 = i * 3;
      if (rActive[i] === 0) {
        positions[i3 + 1] = -9999;
        colors[i3] = 0;
        colors[i3 + 1] = 0;
        colors[i3 + 2] = 0;
        continue;
      }

      anyAlive = true;
      rVy[i] -= 9.8 * step;
      rX[i] += rVx[i] * step;
      rY[i] += rVy[i] * step;
      rZ[i] += rVz[i] * step;

      // Spawn subtle gold ascent tail sparks
      rTrailAccum[i] += step;
      if (rTrailAccum[i] >= 0.038) {
        rTrailAccum[i] = 0;
        allocSpark(
          rX[i],
          rY[i],
          rZ[i],
          (Math.random() - 0.5) * 0.9,
          -1.6 - Math.random() * 0.8,
          (Math.random() - 0.5) * 0.9,
          1.0,
          0.84,
          0.25,
          0.26,
          1.5,
          3.2,
          0
        );
      }

      if (rY[i] >= rTargetY[i] || rVy[i] <= 1.2) {
        detonateRocket(i);
      } else {
        positions[i3] = rX[i];
        positions[i3 + 1] = rY[i];
        positions[i3 + 2] = rZ[i];
        colors[i3] = 1.0;
        colors[i3 + 1] = 0.92;
        colors[i3 + 2] = 0.55;
      }
    }

    // 2. Advance burst sparks & write into points slots [MAX_ROCKETS .. TOTAL_POINTS - 1]
    for (let i = 0; i < MAX_SPARKS; i += 1) {
      const slot = MAX_ROCKETS + i;
      const i3 = slot * 3;
      if (sActive[i] === 0) {
        positions[i3 + 1] = -9999;
        colors[i3] = 0;
        colors[i3 + 1] = 0;
        colors[i3 + 2] = 0;
        continue;
      }

      const age = sAge[i] + step;
      const life = sLife[i];
      if (age >= life) {
        sActive[i] = 0;
        positions[i3 + 1] = -9999;
        colors[i3] = 0;
        colors[i3 + 1] = 0;
        colors[i3 + 2] = 0;
        continue;
      }

      anyAlive = true;
      sAge[i] = age;

      const damp = Math.exp(-sDrag[i] * step);
      sVx[i] *= damp;
      sVy[i] = sVy[i] * damp - sGravity[i] * step;
      sVz[i] *= damp;

      sX[i] += sVx[i] * step;
      sY[i] += sVy[i] * step;
      sZ[i] += sVz[i] * step;

      const progress = age / life;
      // Bright early flash decaying smoothly; subtle voxel twinkle near tail end
      const fade = (1 - progress) * (1 - progress * 0.45);
      const twinkle =
        progress > 0.58
          ? 0.72 + 0.28 * Math.sin(elapsed * 26.0 + sFlicker[i])
          : 1.0;
      const intensity = fade * twinkle;

      positions[i3] = sX[i];
      positions[i3 + 1] = sY[i];
      positions[i3 + 2] = sZ[i];
      colors[i3] = sR[i] * intensity;
      colors[i3 + 1] = sG[i] * intensity;
      colors[i3 + 2] = sB[i] * intensity;
    }

    hasLiveParticles = anyAlive;
    points.visible = anyAlive || showRemaining > 0;
    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
  }

  function isActive() {
    return !disposed && (showRemaining > 0 || hasLiveParticles);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    showRemaining = 0;
    hasLiveParticles = false;
    if (points.parent) {
      points.parent.remove(points);
    }
    geometry.dispose();
    material.dispose();
    texture.dispose();
  }

  return {
    startShow,
    update,
    isActive,
    dispose,
  };
}
