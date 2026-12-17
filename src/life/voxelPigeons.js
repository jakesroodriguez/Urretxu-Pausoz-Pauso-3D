import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';

/**
 * Plaza Iparragirreko usoak (Rigged 3D Rock Pigeons — Columba livia).
 * Uses the user's rigged Crow_rig model recolored as authentic Rock Pigeons with
 * 5 baked skeletal animations: Idle, Walk, Peck, Fly, Glide.
 *
 * States: 'pecking' | 'takeoff' | 'soaring' | 'perched' | 'landing'
 * Includes chain-reaction flock startle, graceful overhead soaring circles,
 * subtle natural plumage variants, and 3D spatial takeoff wing-clap & coo callbacks.
 */

const FLOCK_COUNT = 14;

// Open plaza ground spots (y = 0.0) + realistic perches (church eaves, town hall, west wall, central parterre ledge!)
const PIGEON_SPOTS_IPARRAGIRRE = [
  { homeX: -2.0, homeZ:  4.0,  perchX: -3.2,  perchY: 10.6, perchZ: -12.1 },
  { homeX: -2.7, homeZ:  1.6,  perchX:  0.65, perchY:  0.34, perchZ: -1.88 },
  { homeX:  3.0, homeZ:  7.0,  perchX: 11.9,  perchY:  9.8, perchZ:   6.8 },
  { homeX: -1.8, homeZ:  2.1,  perchX: -3.85, perchY:  0.34, perchZ: -1.88 },
  { homeX: -6.0, homeZ:  1.0,  perchX: -9.8,  perchY: 10.2, perchZ: -12.2 },
  { homeX: -0.6, homeZ:  5.9,  perchX:  1.8,  perchY: 11.4, perchZ: -12.3 },
  { homeX:  4.4, homeZ:  3.8,  perchX: 12.0,  perchY: 10.4, perchZ:   1.4 },
  { homeX: -4.2, homeZ:  5.2,  perchX: -7.2,  perchY:  9.4, perchZ:  -5.8 },
  { homeX:  1.2, homeZ:  8.4,  perchX: 11.8,  perchY:  9.5, perchZ:  10.2 },
  { homeX: -8.8, homeZ:  8.6,  perchX: -15.4, perchY:  2.82, perchZ:  4.6 },
  { homeX: -1.4, homeZ:  2.2,  perchX: -15.4, perchY:  2.82, perchZ: -3.8 },
  { homeX:  3.2, homeZ:  5.8,  perchX:  6.4,  perchY:  0.96, perchZ: -5.2 },
  { homeX:  3.9, homeZ:  5.3,  perchX:  0.65, perchY:  0.34, perchZ: -1.88 },
  { homeX: -12.2, homeZ: 1.1,  perchX: -15.4, perchY:  2.82, perchZ:  0.4 },
];

// Pagoeta Plaza widely scattered ground spots (Three.js Y-up: X=BlenderX, Z=-BlenderY)
// Spread naturally across the full 52m x 26m open esplanade (Ikastola, church, ASPACE, mural, south edge)
const PIGEON_SPOTS_PAGOETA = [
  { homeX: -22.5, homeZ:  7.8,  perchX: -19.5, perchY:  1.62, perchZ: -11.2 },
  { homeX: -16.8, homeZ:  2.2,  perchX: -14.8, perchY:  1.62, perchZ: -11.2 },
  { homeX: -14.2, homeZ: 10.6,  perchX: -10.5, perchY:  0.86, perchZ:  14.55 },
  { homeX:  -8.4, homeZ:  4.6,  perchX:  -4.4, perchY:  0.30, perchZ:   0.10 },
  { homeX:  -4.6, homeZ: 11.4,  perchX:  -7.5, perchY: 12.20, perchZ:  -4.55 },
  { homeX:  -1.8, homeZ:  3.4,  perchX:  -4.4, perchY:  0.30, perchZ:   0.10 },
  { homeX:   1.9, homeZ:  7.2,  perchX:   4.2, perchY:  0.30, perchZ:   0.10 },
  { homeX:   4.8, homeZ:  2.8,  perchX:   0.0, perchY:  6.50, perchZ:  -2.20 },
  { homeX:   7.4, homeZ: 11.8,  perchX:  10.5, perchY:  0.86, perchZ:  14.55 },
  { homeX:  11.2, homeZ:  5.4,  perchX:  11.2, perchY:  4.65, perchZ:  -4.80 },
  { homeX:  15.6, homeZ:  1.6,  perchX:  17.8, perchY: 13.85, perchZ:  -8.60 },
  { homeX:  17.4, homeZ:  8.8,  perchX:  21.8, perchY:  0.86, perchZ:   8.20 },
  { homeX:  20.6, homeZ:  3.6,  perchX:  24.5, perchY:  4.34, perchZ:   0.80 },
  { homeX: -27.2, homeZ:  3.5,  perchX: -24.5, perchY:  0.86, perchZ:  13.10 },
];

// Gernikako Arbola Plaza (12 on lower granite esplanade y=0 + 2 on upper Labeaga promenade y=4.35)
const PIGEON_SPOTS_GERNIKAKO = [
  { homeX: -5.8, homeZ:  1.4, homeY: 0.0,  perchX: -7.2,  perchY: 5.38, perchZ:  -6.5 },
  { homeX: -3.4, homeZ:  4.2, homeY: 0.0,  perchX: -8.1,  perchY: 7.02, perchZ:  -8.6 },
  { homeX: -1.2, homeZ:  0.8, homeY: 0.0,  perchX: -1.5,  perchY: 1.92, perchZ:  -5.4 },
  { homeX:  1.6, homeZ:  3.6, homeY: 0.0,  perchX:  3.8,  perchY: 2.40, perchZ:  -6.3 },
  { homeX:  4.2, homeZ: -1.2, homeY: 0.0,  perchX:  7.5,  perchY: 3.36, perchZ:  -8.1 },
  { homeX:  6.4, homeZ:  2.4, homeY: 0.0,  perchX: 11.5,  perchY: 1.44, perchZ:  -4.5 },
  { homeX:  9.2, homeZ:  5.8, homeY: 0.0,  perchX: 16.0,  perchY: 0.50, perchZ:   5.5 },
  { homeX: 12.1, homeZ:  1.8, homeY: 0.0,  perchX: 16.2,  perchY: 0.50, perchZ:   1.2 },
  { homeX:  2.2, homeZ:  7.4, homeY: 0.0,  perchX: -2.5,  perchY: 4.35, perchZ:  12.6 },
  { homeX: -2.6, homeZ:  8.2, homeY: 0.0,  perchX: -6.8,  perchY: 4.35, perchZ:  12.6 },
  { homeX: -7.1, homeZ:  5.6, homeY: 0.0,  perchX: -9.8,  perchY: 4.35, perchZ:   1.5 },
  { homeX: 10.6, homeZ: -1.6, homeY: 0.0,  perchX: 14.5,  perchY: 5.35, perchZ: -12.8 },
  { homeX:  1.4, homeZ: -14.2, homeY: 4.35, perchX:  1.5,  perchY: 5.35, perchZ: -13.0 },
  { homeX:  9.8, homeZ: -14.4, homeY: 4.35, perchX: 10.2,  perchY: 5.35, perchZ: -13.0 },
];

// Santa Barbara recreational sanctuary (meadow, Ermita terrace, picnic tables, west lawn & giant bench)
const PIGEON_SPOTS_SANTA_BARBARA = [
  { homeX: -3.2, homeZ:  2.4, homeY: 0.0, perchX:  -4.8, perchY: 6.28, perchZ: -10.5 },
  { homeX:  1.8, homeZ:  4.2, homeY: 0.0, perchX:   4.8, perchY: 6.28, perchZ: -12.0 },
  { homeX: -0.6, homeZ:  7.8, homeY: 0.0, perchX:  0.65, perchY: 9.42, perchZ:  -9.9 },
  { homeX:  3.4, homeZ: 10.5, homeY: 0.0, perchX:   6.5, perchY: 1.62, perchZ:  -2.5 },
  { homeX: -3.8, homeZ: 13.6, homeY: 0.0, perchX: -11.4, perchY: 2.52, perchZ:  -2.6 },
  { homeX:  1.4, homeZ: 15.2, homeY: 0.0, perchX:  -6.5, perchY: 1.42, perchZ:   3.7 },
  { homeX: -2.4, homeZ: -7.4, homeY: 0.55, perchX: -3.2, perchY: 6.28, perchZ:  -9.6 },
  { homeX:  2.6, homeZ: -7.2, homeY: 0.55, perchX:  3.2, perchY: 6.28, perchZ:  -9.6 },
  { homeX:  4.8, homeZ:  6.4, homeY: 0.0, perchX:   7.2, perchY: 0.88, perchZ:   6.8 },
  { homeX:  8.6, homeZ:  9.2, homeY: 0.0, perchX:  10.5, perchY: 3.12, perchZ:  -2.8 },
  { homeX: 12.8, homeZ: 12.4, homeY: 0.0, perchX:  10.2, perchY: 0.88, perchZ:  11.4 },
  { homeX: -12.8, homeZ: 8.6, homeY: 0.0, perchX: -11.4, perchY: 2.52, perchZ:  -2.6 },
  { homeX: -1.8, homeZ: 20.4, homeY: 0.0, perchX:  -1.4, perchY: 1.72, perchZ:  25.8 },
  { homeX:  2.4, homeZ: 21.8, homeY: 0.0, perchX:  -2.2, perchY: 1.72, perchZ:  25.8 },
];

const PIGEON_SPOTS_BY_SCENE = {
  'iparragirre-plaza': PIGEON_SPOTS_IPARRAGIRRE,
  'pagoeta-plaza': PIGEON_SPOTS_PAGOETA,
  'gernikako-arbola-plaza': PIGEON_SPOTS_GERNIKAKO,
  'santa-barbara': PIGEON_SPOTS_SANTA_BARBARA,
};

function getOrbitCenter(sceneId) {
  if (sceneId === 'pagoeta-plaza') return { x: -1.0, z: 4.5 };
  if (sceneId === 'gernikako-arbola-plaza') return { x: 1.5, z: 2.0 };
  if (sceneId === 'santa-barbara') return { x: 0.0, z: 4.0 };
  return { x: -1.5, z: 1.5 };
}

const PIGEON_SPOTS = PIGEON_SPOTS_IPARRAGIRRE;

const GROUND_Y = 0.0;
const SPOOK_RADIUS_WALK = 3.1;
const SPOOK_RADIUS_RUN = 5.2;
const SPOOK_RADIUS_WALK_SQ = SPOOK_RADIUS_WALK * SPOOK_RADIUS_WALK;
const SPOOK_RADIUS_RUN_SQ = SPOOK_RADIUS_RUN * SPOOK_RADIUS_RUN;
const FLOCK_CONTAGION_RADIUS_SQ = 2.8 * 2.8;
const MAX_VERTICAL_SPOOK_DELTA = 4.5;

const PERCH_MIN_SEC = 5.5;
const PERCH_MAX_SEC = 10.5;
const TAU = Math.PI * 2;

const ANIM_FULL_DIST_SQ = 22 * 22;
const ANIM_CULL_DIST_SQ = 65 * 65;
const ANIM_FAR_STEP_SEC = 0.05;

function enableSafeFrustumCulling(node, scaleFactor = 2.5, minRadius = 1.8) {
  if (!node.isMesh || !node.geometry) return;
  if (!node.geometry.boundingSphere) {
    node.geometry.computeBoundingSphere();
  }
  const baseSphere = node.geometry.boundingSphere;
  if (baseSphere && Number.isFinite(baseSphere.radius)) {
    if (!node.geometry.userData._expandedBoundingSphere) {
      baseSphere.radius = Math.max(baseSphere.radius * scaleFactor, minRadius);
      node.geometry.userData._expandedBoundingSphere = true;
    }
    if (node.isSkinnedMesh) {
      node.boundingSphere = baseSphere.clone();
    }
    node.frustumCulled = true;
  }
}

function stepPigeonMixer(p, dt, refPos) {
  if (!p.mixer) return;
  if (!refPos) {
    p.mixer.update(dt);
    return;
  }
  const dx = p.x - refPos.x;
  const dy = p.y - refPos.y;
  const dz = p.z - refPos.z;
  const distSq = dx * dx + dy * dy + dz * dz;

  if (distSq > ANIM_CULL_DIST_SQ) {
    p.animAccum = 0;
    return;
  }
  if (distSq <= ANIM_FULL_DIST_SQ) {
    const step = dt + p.animAccum;
    p.animAccum = 0;
    p.mixer.update(step);
    return;
  }
  p.animAccum += dt;
  if (p.animAccum >= ANIM_FAR_STEP_SEC) {
    const step = p.animAccum;
    p.animAccum = 0;
    p.mixer.update(step);
  }
}

function clamp01(t) {
  return t < 0 ? 0 : t > 1 ? 1 : t;
}

function easeInOutQuad(t) {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) * 0.5;
}

function shortestAngleDiff(current, target) {
  let diff = (target - current) % TAU;
  if (diff > Math.PI) diff -= TAU;
  if (diff < -Math.PI) diff += TAU;
  return diff;
}

function isShelteringConditions(timeOfDay, weather) {
  if (timeOfDay === 'night') return true;
  if (!weather) return false;

  if (typeof weather === 'string') {
    const w = weather.toLowerCase();
    if (w.indexOf('light') !== -1 || w === 'clear' || w === 'sunny' || w === 'cloudy' || w === 'overcast') {
      return false;
    }
    return (
      w.indexOf('sirimiri') !== -1 ||
      w.indexOf('snow') !== -1 ||
      w.indexOf('storm') !== -1 ||
      w.indexOf('heavy') !== -1 ||
      w === 'rain'
    );
  }

  if (typeof weather === 'object') {
    const rawType = weather.type || weather.mode || weather.kind || weather.name || '';
    const w = typeof rawType === 'string' ? rawType.toLowerCase() : '';
    const intensity = typeof weather.intensity === 'number' ? weather.intensity : null;
    if (weather.heavy === true) return true;
    if (typeof weather.snow === 'number' && weather.snow >= 0.6) return true;
    if (typeof weather.sirimiri === 'number' && weather.sirimiri >= 0.6) return true;
    if (w.indexOf('heavy') !== -1 || w.indexOf('storm') !== -1) return true;
    if (w.indexOf('sirimiri') !== -1 || w.indexOf('snow') !== -1 || w.indexOf('rain') !== -1) {
      return intensity === null ? true : intensity >= 0.6;
    }
  }

  return false;
}

/**
 * Creates the Plaza Iparragirre rigged Rock Pigeon flock (9 animated 3D pigeons).
 * Preserves the exact `createVoxelPigeons` factory signature for drop-in compatibility.
 *
 * @param {{ scene?: THREE.Scene, onTakeoff?: (pos, intensity) => void, onCoo?: (pos) => void }} options
 */
export function createVoxelPigeons({ scene, onTakeoff = null, onCoo = null } = {}) {
  const group = new THREE.Group();
  group.name = 'PlazaPigeonsFlock';

  if (scene) {
    scene.add(group);
  }

  const pigeons = [];
  const disposableResources = [];
  let loaded = false;
  let initialized = false;
  let wasSheltered = false;
  let disposed = false;
  let cooCooldown = 2.8;
  let takeoffSoundCooldown = 0;
  let activeLocationId = 'iparragirre-plaza';
  let activeRoot = null;
  let groundMeshes = [];

  // Scratch coordinates & terrain raycaster (zero per-frame allocations)
  const _audioPos = { x: 0, y: 0, z: 0 };
  const _groundRaycaster = new THREE.Raycaster();
  const _rayOrigin = new THREE.Vector3();
  const _rayDown = new THREE.Vector3(0, -1, 0);
  const _rayHits = [];

  function refreshGroundMeshes(sceneId, root) {
    groundMeshes = [];
    if (sceneId !== 'santa-barbara' || !root || typeof root.traverse !== 'function') {
      return;
    }
    root.traverse((obj) => {
      if (
        obj.isMesh &&
        obj.visible &&
        /M01_Terreno|M01_Explanada|M01_Escalinata/i.test(obj.name || '') &&
        !/_NoShadow/i.test(obj.name || '')
      ) {
        groundMeshes.push(obj);
      }
    });
  }

  function sampleGroundY(x, z, fallbackY = GROUND_Y) {
    if (groundMeshes.length === 0) return fallbackY;
    _rayOrigin.set(x, 12.0, z);
    _groundRaycaster.set(_rayOrigin, _rayDown);
    _groundRaycaster.far = 24.0;
    _rayHits.length = 0;
    _groundRaycaster.intersectObjects(groundMeshes, false, _rayHits);
    if (_rayHits.length > 0) {
      const y = _rayHits[0].point.y;
      if (Number.isFinite(y)) {
        return Math.max(-1.5, Math.min(3.0, y));
      }
    }
    return fallbackY;
  }

  function playClip(p, clipName, fadeSec = 0.16, timeScale = 1.0) {
    if (!p.actions || !p.actions[clipName]) return;
    if (p.currentClip === clipName) {
      p.actions[clipName].timeScale = timeScale;
      return;
    }
    const nextAction = p.actions[clipName];
    const prevAction = p.currentClip ? p.actions[p.currentClip] : null;

    nextAction.reset();
    nextAction.setEffectiveWeight(1.0);
    nextAction.timeScale = timeScale;
    nextAction.play();

    if (prevAction && prevAction !== nextAction) {
      prevAction.crossFadeTo(nextAction, fadeSec, false);
    }
    p.currentClip = clipName;
  }

  function triggerTakeoffAudio(p, intensity = 1.0) {
    if (typeof onTakeoff !== 'function' || takeoffSoundCooldown > 0) return;
    _audioPos.x = p.x;
    _audioPos.y = p.y + 0.35;
    _audioPos.z = p.z;
    onTakeoff(_audioPos, intensity);
    // Avoid audio clipping when multiple birds spook simultaneously
    takeoffSoundCooldown = 0.085;
  }

  function beginTakeoff(p, { startled = false, soarAfter = false } = {}) {
    p.state = 'takeoff';
    p.startX = p.x;
    p.startY = p.y;
    p.startZ = p.z;
    p.wantSoar = soarAfter;

    if (soarAfter) {
      // Launch upward into a sweeping aerial orbit point above the active plaza
      const orbit = getOrbitCenter(activeLocationId);
      const orbitCx = orbit.x;
      const orbitCz = orbit.z;
      const orbitAngle = Math.atan2(p.z - orbitCz, p.x - orbitCx) + (Math.random() > 0.5 ? 0.85 : -0.85);
      const orbitR = 7.5 + Math.random() * 5.0;
      p.orbitDir = Math.random() > 0.5 ? 1 : -1;
      p.orbitAngle = orbitAngle;
      p.orbitRadius = orbitR;
      p.orbitHeight = 9.0 + Math.random() * 4.2;
      p.soarDuration = 4.2 + Math.random() * 3.8;
      p.soarElapsed = 0;

      p.destX = orbitCx + Math.cos(orbitAngle) * orbitR;
      p.destY = orbit.height ?? p.orbitHeight;
      p.destZ = orbitCz + Math.sin(orbitAngle) * orbitR;
      p.flightDuration = 1.45 + Math.random() * 0.35;
      p.arcApex = 1.4 + Math.random() * 0.8;
    } else {
      p.destX = p.perchX;
      p.destY = p.perchY;
      p.destZ = p.perchZ;
      const dx = p.destX - p.startX;
      const dz = p.destZ - p.startZ;
      const horizDist = Math.sqrt(dx * dx + dz * dz);
      p.flightDuration = 1.25 + Math.min(0.65, horizDist * 0.025) + Math.random() * 0.22;
      p.arcApex = 1.9 + Math.random() * 1.1;
    }

    p.flightT = 0;
    p.wandering = false;
    p.pendingSpookDelay = -1;
    playClip(p, 'Fly', 0.10, 1.35 + Math.random() * 0.25);

    if (startled) {
      triggerTakeoffAudio(p, 1.0);
    }
  }

  function beginLanding(p) {
    p.state = 'landing';
    p.startX = p.x;
    p.startY = p.y;
    p.startZ = p.z;
    p.destX = p.homeX + (Math.random() - 0.5) * 1.1;
    p.destZ = p.homeZ + (Math.random() - 0.5) * 1.1;
    p.destY = sampleGroundY(p.destX, p.destZ, p.homeY ?? GROUND_Y);
    p.flightT = 0;
    const dx = p.destX - p.startX;
    const dz = p.destZ - p.startZ;
    const horizDist = Math.sqrt(dx * dx + dz * dz);
    p.flightDuration = 1.55 + Math.min(0.65, horizDist * 0.028) + Math.random() * 0.25;
    p.arcApex = 1.2 + Math.random() * 0.7;
    playClip(p, 'Glide', 0.18, 1.0);
  }

  function snapToPerch(p) {
    const orbit = getOrbitCenter(activeLocationId);
    p.state = 'perched';
    p.x = p.perchX;
    p.y = p.perchY;
    p.z = p.perchZ;
    p.yaw = Math.atan2(orbit.x - p.perchX, orbit.z - p.perchZ);
    p.bank = 0;
    p.root.position.set(p.x, p.y, p.z);
    p.root.rotation.set(0, p.yaw, 0);
    p.perchTimer = PERCH_MIN_SEC + Math.random() * (PERCH_MAX_SEC - PERCH_MIN_SEC);
    playClip(p, 'Idle', 0.12, 0.85 + Math.random() * 0.25);
  }

  // Load rigged Rock Pigeon GLB asynchronously with local Draco decoder
  let dracoDisposed = false;
  const dracoLoader = new DRACOLoader();
  dracoLoader.setDecoderPath('./draco/');
  const disposeDracoLoader = () => {
    if (!dracoDisposed) {
      dracoDisposed = true;
      dracoLoader.dispose();
    }
  };
  const gltfLoader = new GLTFLoader();
  gltfLoader.setDRACOLoader(dracoLoader);

  gltfLoader.load(
    './models/pigeon.glb?v=1',
    (gltf) => {
      disposeDracoLoader();
      if (disposed) return;

      const templateScene = gltf.scene;
      const clips = gltf.animations || [];

      // All pigeons share the exact same authentic classic Rock Pigeon plumage
      templateScene.traverse((node) => {
        if (!node.isMesh) return;
        node.castShadow = true;
        node.receiveShadow = false;
        enableSafeFrustumCulling(node, 2.5, 1.8);
      });

      for (let i = 0; i < FLOCK_COUNT; i++) {
        const spot = PIGEON_SPOTS[i % PIGEON_SPOTS.length];
        const root = new THREE.Group();
        root.name = `RiggedPigeon_${i}`;

        const model = SkeletonUtils.clone(templateScene);

        model.traverse((node) => {
          if (!node.isMesh) return;
          node.castShadow = i < 8; // Keep shadow draw budget lean while grounding main plaza birds
          node.receiveShadow = false;
          enableSafeFrustumCulling(node, 2.5, 1.8);
        });

        root.add(model);

        const mixer = new THREE.AnimationMixer(model);
        const actions = {};
        for (let c = 0; c < clips.length; c++) {
          const clip = clips[c];
          const action = mixer.clipAction(clip);
          action.setLoop(THREE.LoopRepeat, Infinity);
          actions[clip.name] = action;
        }

        const initialYaw = ((i * 2.17) % TAU) - Math.PI;
        root.scale.setScalar(0.96);
        root.position.set(spot.homeX, GROUND_Y, spot.homeZ);
        root.rotation.y = initialYaw;
        group.add(root);

        const p = {
          root,
          model,
          mixer,
          actions,
          currentClip: null,
          state: i === 7 || i === 10 ? 'soaring' : 'pecking',
          homeX: spot.homeX,
          homeY: spot.homeY ?? GROUND_Y,
          homeZ: spot.homeZ,
          perchX: spot.perchX,
          perchY: spot.perchY,
          perchZ: spot.perchZ,
          x: spot.homeX,
          y: spot.homeY ?? GROUND_Y,
          z: spot.homeZ,
          yaw: initialYaw,
          targetYaw: initialYaw,
          bank: 0,
          startX: spot.homeX,
          startY: spot.homeY ?? GROUND_Y,
          startZ: spot.homeZ,
          destX: spot.homeX,
          destY: spot.homeY ?? GROUND_Y,
          destZ: spot.homeZ,
          arcApex: 2.0,
          flightT: 0,
          flightDuration: 1.5,
          wantSoar: false,
          orbitDir: i % 2 === 0 ? 1 : -1,
          orbitAngle: i * 1.1,
          orbitRadius: 9.5,
          orbitHeight: 10.5,
          soarDuration: 9.0,
          soarElapsed: 0,
          perchTimer: PERCH_MIN_SEC + i * 0.6,
          peckTimer: 0.4 + (i % 4) * 0.55,
          isPeckingBurst: false,
          peckBurstRemaining: 0,
          wandering: false,
          wanderX: spot.homeX,
          wanderY: spot.homeY ?? GROUND_Y,
          wanderZ: spot.homeZ,
          wanderTimer: 1.2 + i * 0.55,
          pendingSpookDelay: -1,
          animAccum: 0,
        };

        if (p.state === 'soaring') {
          p.x = -1.5 + Math.cos(p.orbitAngle) * p.orbitRadius;
          p.y = p.orbitHeight;
          p.z = 1.5 + Math.sin(p.orbitAngle) * p.orbitRadius;
          p.root.position.set(p.x, p.y, p.z);
          playClip(p, 'Glide', 0.01, 1.0);
        } else {
          playClip(p, 'Idle', 0.01, 0.9 + (i % 3) * 0.12);
          // Desync initial animation phase across flock
          if (p.actions.Idle) {
            p.actions.Idle.time = (i * 0.37) % p.actions.Idle.getClip().duration;
          }
        }

        pigeons.push(p);
      }

      loaded = true;
      refreshGroundMeshes(activeLocationId, activeRoot);
      if (activeLocationId !== 'iparragirre-plaza' || groundMeshes.length > 0) {
        applyLocationSpotsToFlock(activeLocationId);
      }
    },
    undefined,
    (err) => {
      disposeDracoLoader();
      console.warn('[PlazaPigeons] Failed to load ./models/pigeon.glb:', err);
    }
  );

  function update(dt, context = {}) {
    if (disposed || !loaded || pigeons.length === 0) return;

    const safeDt = dt > 0 && dt < 0.2 ? dt : 0.016;
    const playerPos = context.playerPos || null;
    const refPos = context.camera?.position || playerPos || null;
    const isRunning = Boolean(context.isRunning);
    const timeOfDay = context.timeOfDay || 'sunset';
    const weather = context.weather || 'clear';

    if (takeoffSoundCooldown > 0) {
      takeoffSoundCooldown = Math.max(0, takeoffSoundCooldown - safeDt);
    }

    const shelter = isShelteringConditions(timeOfDay, weather);
    const hasPlayer =
      playerPos !== null &&
      typeof playerPos.x === 'number' &&
      typeof playerPos.z === 'number';
    const playerX = hasPlayer ? playerPos.x : 0;
    const playerY = hasPlayer && typeof playerPos.y === 'number' ? playerPos.y : 0;
    const playerZ = hasPlayer ? playerPos.z : 0;
    const spookSq = isRunning ? SPOOK_RADIUS_RUN_SQ : SPOOK_RADIUS_WALK_SQ;

    if (!initialized) {
      initialized = true;
      wasSheltered = shelter;
      if (shelter) {
        for (let i = 0; i < pigeons.length; i++) {
          snapToPerch(pigeons[i]);
        }
        return;
      }
    }

    if (shelter && !wasSheltered) {
      for (let i = 0; i < pigeons.length; i++) {
        const p = pigeons[i];
        if (p.state === 'pecking' || p.state === 'landing' || p.state === 'soaring') {
          beginTakeoff(p, { startled: false, soarAfter: false });
        }
      }
    } else if (!shelter && wasSheltered) {
      for (let i = 0; i < pigeons.length; i++) {
        pigeons[i].perchTimer = 0.5 + i * 0.45;
      }
    }
    wasSheltered = shelter;

    // Periodic spatial pigeon cooing from a calm ground or perched bird
    if (!shelter && typeof onCoo === 'function') {
      cooCooldown -= safeDt;
      if (cooCooldown <= 0) {
        cooCooldown = 5.5 + Math.random() * 6.5;
        const candidates = [];
        for (let i = 0; i < pigeons.length; i++) {
          if (pigeons[i].state === 'pecking' || pigeons[i].state === 'perched') {
            candidates.push(pigeons[i]);
          }
        }
        if (candidates.length > 0) {
          const chosen = candidates[Math.floor(Math.random() * candidates.length)];
          _audioPos.x = chosen.x;
          _audioPos.y = chosen.y + 0.25;
          _audioPos.z = chosen.z;
          onCoo(_audioPos);
        }
      }
    }

    for (let i = 0; i < pigeons.length; i++) {
      const p = pigeons[i];
      stepPigeonMixer(p, safeDt, refPos);

      if (p.state === 'pecking') {
        if (shelter) {
          beginTakeoff(p, { startled: false, soarAfter: false });
          continue;
        }

        // Delayed chain-reaction contagion spook from neighboring startled pigeon
        if (p.pendingSpookDelay >= 0) {
          p.pendingSpookDelay -= safeDt;
          if (p.pendingSpookDelay <= 0) {
            beginTakeoff(p, { startled: true, soarAfter: Math.random() < 0.48 });
            continue;
          }
        }

        // Player proximity startle check
        if (hasPlayer) {
          const dx = p.x - playerX;
          const dz = p.z - playerZ;
          const dy = playerY - p.y;
          const distSq = dx * dx + dz * dz;
          if (distSq < spookSq && Math.abs(dy) < MAX_VERTICAL_SPOOK_DELTA) {
            beginTakeoff(p, { startled: true, soarAfter: Math.random() < 0.45 });
            // Trigger realistic ripple startle to nearby ground pigeons!
            for (let j = 0; j < pigeons.length; j++) {
              if (j === i) continue;
              const other = pigeons[j];
              if (other.state === 'pecking' && other.pendingSpookDelay < 0) {
                const odx = other.x - p.x;
                const odz = other.z - p.z;
                if (odx * odx + odz * odz < FLOCK_CONTAGION_RADIUS_SQ) {
                  other.pendingSpookDelay = 0.08 + Math.random() * 0.16;
                }
              }
            }
            continue;
          }
        }

        // Organic foraging: alternating head-bobbing Walk, Peck bursts, and curious Idle
        p.wanderTimer -= safeDt;
        if (!p.wandering && !p.isPeckingBurst && p.wanderTimer <= 0) {
          p.wandering = true;
          const angle = Math.random() * TAU;
          const radius = 0.45 + Math.random() * 0.95;
          p.wanderX = p.homeX + Math.cos(angle) * radius;
          p.wanderZ = p.homeZ + Math.sin(angle) * radius;
          p.wanderY = sampleGroundY(p.wanderX, p.wanderZ, p.homeY ?? GROUND_Y);
          p.wanderTimer = 2.4 + Math.random() * 2.8;
          playClip(p, 'Walk', 0.14, 1.15);
        }

        if (p.wandering) {
          const dx = p.wanderX - p.x;
          const dz = p.wanderZ - p.z;
          const distSq = dx * dx + dz * dz;
          if (distSq < 0.004) {
            p.wandering = false;
            p.y = p.wanderY ?? p.y;
            p.peckTimer = 0.25 + Math.random() * 0.6;
            playClip(p, 'Idle', 0.16, 1.0);
          } else {
            const dist = Math.sqrt(distSq);
            const step = Math.min(dist, 0.58 * safeDt);
            p.x += (dx / dist) * step;
            p.z += (dz / dist) * step;
            p.y += ((p.wanderY ?? p.homeY ?? GROUND_Y) - p.y) * Math.min(1, safeDt * 8);
            const desiredYaw = Math.atan2(dx, dz);
            p.yaw += shortestAngleDiff(p.yaw, desiredYaw) * Math.min(1, safeDt * 10);
          }
        } else if (p.isPeckingBurst) {
          p.peckBurstRemaining -= safeDt;
          if (p.peckBurstRemaining <= 0) {
            p.isPeckingBurst = false;
            p.peckTimer = 0.9 + Math.random() * 1.8;
            p.targetYaw = p.yaw + (Math.random() - 0.5) * 1.5;
            playClip(p, 'Idle', 0.16, 0.95);
          }
        } else {
          p.peckTimer -= safeDt;
          if (p.peckTimer <= 0) {
            p.isPeckingBurst = true;
            p.peckBurstRemaining = 1.05 + Math.random() * 0.85;
            playClip(p, 'Peck', 0.12, 1.1);
          } else {
            p.yaw += shortestAngleDiff(p.yaw, p.targetYaw) * Math.min(1, safeDt * 4.2);
          }
        }

        p.bank += (0 - p.bank) * Math.min(1, safeDt * 10);
        p.root.position.set(p.x, p.y, p.z);
        p.root.rotation.set(0, p.yaw, p.bank);
      } else if (p.state === 'takeoff' || p.state === 'landing') {
        const isTakeoff = p.state === 'takeoff';
        p.flightT += safeDt / p.flightDuration;
        const t = clamp01(p.flightT);
        const eased = easeInOutQuad(t);
        const invT = 1 - t;

        const nextX = p.startX + (p.destX - p.startX) * eased;
        const nextZ = p.startZ + (p.destZ - p.startZ) * eased;
        const nextY = p.startY + (p.destY - p.startY) * eased + 4 * t * invT * p.arcApex;

        const vx = (nextX - p.x) / safeDt;
        const vy = (nextY - p.y) / safeDt;
        const vz = (nextZ - p.z) / safeDt;

        p.x = nextX;
        p.y = nextY;
        p.z = nextZ;

        const horizSpeed = Math.sqrt(vx * vx + vz * vz);
        let turnDelta = 0;
        if (horizSpeed > 0.05) {
          const desiredYaw = Math.atan2(vx, vz);
          turnDelta = shortestAngleDiff(p.yaw, desiredYaw);
          p.yaw += turnDelta * Math.min(1, safeDt * 10);
        }

        // Switch from Glide to braking Fly wingbeats right before touching down
        if (!isTakeoff && t > 0.72) {
          playClip(p, 'Fly', 0.16, 1.25);
        }

        const pitchTarget = Math.max(-0.42, Math.min(0.38, -Math.atan2(vy, Math.max(0.8, horizSpeed)) * 0.72));
        const bankTarget = Math.max(-0.45, Math.min(0.45, -turnDelta * 0.7));
        p.bank += (bankTarget - p.bank) * Math.min(1, safeDt * 7);
        p.root.rotation.x += (pitchTarget - p.root.rotation.x) * Math.min(1, safeDt * 8);
        p.root.rotation.y = p.yaw;
        p.root.rotation.z = p.bank;
        p.root.position.set(p.x, p.y, p.z);

        if (t >= 1) {
          if (isTakeoff) {
            if (p.wantSoar && !shelter) {
              p.state = 'soaring';
              p.soarElapsed = 0;
              playClip(p, 'Glide', 0.28, 1.0);
            } else {
              const orbit = getOrbitCenter(activeLocationId);
              p.state = 'perched';
              p.x = p.destX;
              p.y = p.destY;
              p.z = p.destZ;
              p.perchTimer = PERCH_MIN_SEC + Math.random() * (PERCH_MAX_SEC - PERCH_MIN_SEC);
              p.yaw = Math.atan2(orbit.x - p.x, orbit.z - p.z);
              p.bank = 0;
              p.root.position.set(p.x, p.y, p.z);
              p.root.rotation.set(0, p.yaw, 0);
              playClip(p, 'Idle', 0.18, 0.9);
            }
          } else {
            p.state = 'pecking';
            p.x = p.destX;
            p.y = p.destY;
            p.z = p.destZ;
            p.wanderY = p.destY;
            p.targetYaw = p.yaw;
            p.bank = 0;
            p.peckTimer = 0.4 + Math.random() * 0.9;
            p.isPeckingBurst = false;
            p.wanderTimer = 1.6 + Math.random() * 2.2;
            p.root.position.set(p.x, p.y, p.z);
            p.root.rotation.set(0, p.yaw, 0);
            playClip(p, 'Idle', 0.18, 1.0);
          }
        }
      } else if (p.state === 'soaring') {
        // Graceful wide circular thermal glide over the active Urretxu plaza with occasional flap bursts!
        p.soarElapsed += safeDt;
        const angularSpeed = (0.46 + (i % 3) * 0.06) * p.orbitDir;
        p.orbitAngle += angularSpeed * safeDt;

        const orbit = getOrbitCenter(activeLocationId);
        const orbitCx = orbit.x;
        const orbitCz = orbit.z;
        const nextX = orbitCx + Math.cos(p.orbitAngle) * p.orbitRadius;
        const nextZ = orbitCz + Math.sin(p.orbitAngle) * p.orbitRadius;
        const nextY = p.orbitHeight + Math.sin(p.soarElapsed * 1.15 + i) * 0.85;

        const vx = (nextX - p.x) / safeDt;
        const vy = (nextY - p.y) / safeDt;
        const vz = (nextZ - p.z) / safeDt;

        p.x = nextX;
        p.y = nextY;
        p.z = nextZ;

        const desiredYaw = Math.atan2(vx, vz);
        p.yaw += shortestAngleDiff(p.yaw, desiredYaw) * Math.min(1, safeDt * 8);

        // Alternate smoothly between gliding and 1.1s wingbeat bursts every ~3.4s
        const cycleMod = (p.soarElapsed + i * 0.9) % 3.6;
        if (cycleMod < 1.05) {
          playClip(p, 'Fly', 0.22, 1.1);
        } else {
          playClip(p, 'Glide', 0.28, 1.0);
        }

        const pitchTarget = Math.max(-0.24, Math.min(0.24, -Math.atan2(vy, 4.5) * 0.55));
        const bankTarget = -p.orbitDir * 0.32;
        p.bank += (bankTarget - p.bank) * Math.min(1, safeDt * 5);
        p.root.rotation.x += (pitchTarget - p.root.rotation.x) * Math.min(1, safeDt * 6);
        p.root.rotation.y = p.yaw;
        p.root.rotation.z = p.bank;
        p.root.position.set(p.x, p.y, p.z);

        if (shelter || p.soarElapsed >= p.soarDuration) {
          if (shelter || Math.random() < 0.55) {
            beginTakeoff(p, { startled: false, soarAfter: false });
          } else {
            beginLanding(p);
          }
        }
      } else if (p.state === 'perched') {
        p.root.rotation.x += (0 - p.root.rotation.x) * Math.min(1, safeDt * 8);
        p.root.rotation.z += (0 - p.root.rotation.z) * Math.min(1, safeDt * 8);

        if (shelter) {
          continue;
        }

        p.perchTimer -= safeDt;
        if (p.perchTimer <= 0) {
          if (Math.random() < 0.30) {
            beginTakeoff(p, { startled: false, soarAfter: true });
          } else {
            beginLanding(p);
          }
        }
      }
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    disposeDracoLoader();

    if (group.parent) {
      group.parent.remove(group);
    }

    for (let i = 0; i < pigeons.length; i++) {
      pigeons[i].mixer.stopAllAction();
    }
    for (let i = 0; i < disposableResources.length; i++) {
      disposableResources[i].dispose?.();
    }
    pigeons.length = 0;
  }

  function applyLocationSpotsToFlock(sceneId) {
    const spots = PIGEON_SPOTS_BY_SCENE[sceneId] || PIGEON_SPOTS_IPARRAGIRRE;
    const orbit = getOrbitCenter(sceneId);
    const orbitCx = orbit.x;
    const orbitCz = orbit.z;
    for (let i = 0; i < pigeons.length; i++) {
      const p = pigeons[i];
      const sp = spots[i % spots.length];
      const resolvedY = sampleGroundY(sp.homeX, sp.homeZ, sp.homeY ?? GROUND_Y);
      p.homeX = sp.homeX;
      p.homeY = resolvedY;
      p.homeZ = sp.homeZ;
      p.perchX = sp.perchX;
      p.perchY = sp.perchY;
      p.perchZ = sp.perchZ;
      p.wandering = false;
      p.isPeckingBurst = false;
      p.pendingSpookDelay = -1;
      p.wanderX = sp.homeX;
      p.wanderY = resolvedY;
      p.wanderZ = sp.homeZ;
      p.startX = sp.homeX;
      p.startY = resolvedY;
      p.startZ = sp.homeZ;
      p.destX = sp.homeX;
      p.destY = resolvedY;
      p.destZ = sp.homeZ;
      p.wanderTimer = 1.4 + (i % 5) * 0.7;
      if (i === 7 || i === 10) {
        p.state = 'soaring';
        p.x = orbitCx + Math.cos(p.orbitAngle) * p.orbitRadius;
        p.y = p.orbitHeight;
        p.z = orbitCz + Math.sin(p.orbitAngle) * p.orbitRadius;
        p.root.position.set(p.x, p.y, p.z);
        playClip(p, 'Glide', 0.05, 1.0);
      } else {
        p.state = 'pecking';
        p.x = sp.homeX;
        p.y = resolvedY;
        p.z = sp.homeZ;
        p.yaw = ((i * 2.17) % TAU) - Math.PI;
        p.root.position.set(p.x, p.y, p.z);
        p.root.rotation.set(0, p.yaw, 0);
        playClip(p, i % 3 === 0 ? 'Peck' : 'Idle', 0.08, 0.9 + (i % 3) * 0.12);
      }
    }
  }

  function setLocationPreset(sceneId, root = null) {
    activeLocationId = sceneId || 'iparragirre-plaza';
    if (root) {
      activeRoot = root;
    }
    refreshGroundMeshes(activeLocationId, activeRoot);
    if (loaded && pigeons.length > 0) {
      applyLocationSpotsToFlock(activeLocationId);
    }
  }

  return {
    group,
    pigeons,
    setLocationPreset,
    update,
    dispose,
  };
}
