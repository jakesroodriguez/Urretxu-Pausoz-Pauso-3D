import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';

/**
 * Low-Poly Rigged & Animated Plaza Dogs and Cats for Plaza Iparragirre (Urretxu).
 *
 * CC0 Models sourced from public GitHub repositories:
 * - Dogs (`./models/dog_shiba.glb`, `./models/dog_husky.glb`):
 *   Quaternius Ultimate Animated Animals Pack (CC0) via `trebeljahr/quaternius-showcase`.
 *   12 skeletal animations: AnimalArmature|Idle, Idle_2, Idle_2_HeadLow, Walk, Gallop, Eating...
 * - Cats (`./models/cat_lowpoly.glb`):
 *   Low-Poly Animated Cat (CC0) via `Vuena/free-low-poly-animals-cc0`.
 *   12 skeletal animations: idle, idle_alt, walk, run, sit, sleep, eat, call...
 */

const TAU = Math.PI * 2;
const ANIM_FULL_DIST_SQ = 22 * 22;
const ANIM_CULL_DIST_SQ = 65 * 65;
const ANIM_FAR_STEP_SEC = 0.05;

function enableSafeFrustumCulling(node, scaleFactor = 2.4, minRadius = 1.5) {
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

function stepPetMixer(actor, dt, refPos) {
  if (!actor.mixer) return;
  if (!refPos) {
    actor.mixer.update(dt);
    return;
  }
  const dx = actor.x - refPos.x;
  const dy = 0 - refPos.y;
  const dz = actor.z - refPos.z;
  const distSq = dx * dx + dy * dy + dz * dz;

  if (distSq > ANIM_CULL_DIST_SQ) {
    actor.animAccum = 0;
    return;
  }
  if (distSq <= ANIM_FULL_DIST_SQ) {
    const step = dt + actor.animAccum;
    actor.animAccum = 0;
    actor.mixer.update(step);
    return;
  }
  actor.animAccum += dt;
  if (actor.animAccum >= ANIM_FAR_STEP_SEC) {
    const step = actor.animAccum;
    actor.animAccum = 0;
    actor.mixer.update(step);
  }
}

function shortestAngleDiff(current, target) {
  let diff = (target - current) % TAU;
  if (diff > Math.PI) diff -= TAU;
  if (diff < -Math.PI) diff += TAU;
  return diff;
}

function findClip(actions, candidates) {
  for (let i = 0; i < candidates.length; i++) {
    const wanted = candidates[i];
    if (actions[wanted]) return wanted;
  }
  // Case-insensitive substring fallback
  const keys = Object.keys(actions);
  for (let i = 0; i < candidates.length; i++) {
    const needle = candidates[i].toLowerCase();
    const match = keys.find((k) => k.toLowerCase().includes(needle));
    if (match) return match;
  }
  return keys[0] || null;
}

function playClip(actor, candidates, fadeSec = 0.22, timeScale = 1.0) {
  if (!actor.actions) return;
  const clipName = findClip(actor.actions, candidates);
  if (!clipName || !actor.actions[clipName]) return;
  if (actor.currentClip === clipName) {
    actor.actions[clipName].timeScale = timeScale;
    return;
  }
  const nextAction = actor.actions[clipName];
  const prevAction = actor.currentClip ? actor.actions[actor.currentClip] : null;

  nextAction.reset();
  nextAction.setEffectiveWeight(1.0);
  nextAction.timeScale = timeScale;
  nextAction.play();

  if (prevAction && prevAction !== nextAction) {
    prevAction.crossFadeTo(nextAction, fadeSec, false);
  }
  actor.currentClip = clipName;
}

function prepareSkinnedModel(sceneObj, { tintHex = null, hideLod1 = false } = {}, disposables = []) {
  sceneObj.traverse((node) => {
    if (!node.isMesh) return;
    if (hideLod1 && /lod1/i.test(node.name || '')) {
      node.visible = false;
      return;
    }
    node.castShadow = true;
    node.receiveShadow = false;
    enableSafeFrustumCulling(node, 2.4, 1.5);

    if (tintHex !== null && node.material) {
      const applyTint = (m) => {
        const cloned = m.clone();
        cloned.color.multiply(new THREE.Color(tintHex));
        cloned.needsUpdate = true;
        disposables.push(cloned);
        return cloned;
      };
      node.material = Array.isArray(node.material)
        ? node.material.map(applyTint)
        : applyTint(node.material);
    }
  });
}

// Safe open-plaza routes (Three.js Y-up coords: X same as Blender, Z = -BlenderY)
const DOG_CONFIGS = [
  {
    name: 'Plaza_LowPoly_ShibaInu',
    url: './models/dog_shiba.glb?v=1',
    scale: 0.205, // ~0.62 m tall real-world Shiba Inu
    walkSpeed: 1.08,
    waypoints: [
      { x: -4.2, z: 0.6 },
      { x: 1.6, z: 1.0 },
      { x: 4.8, z: 4.4 },
      { x: -1.6, z: 6.4 },
      { x: -7.6, z: 3.4 },
      { x: -9.6, z: 0.2 },
    ],
    pagoetaWaypoints: [
      { x: -15.5, z: 7.4 },
      { x: -7.2, z: 3.8 },
      { x: 1.4, z: 6.8 },
      { x: 8.6, z: 4.2 },
      { x: 2.2, z: 11.4 },
      { x: -11.4, z: 10.6 },
    ],
  },
  {
    name: 'Plaza_LowPoly_Husky',
    url: './models/dog_husky.glb?v=1',
    scale: 0.228, // ~0.71 m tall real-world Husky
    walkSpeed: 1.22,
    waypoints: [
      { x: 6.8, z: 7.4 },
      { x: 7.4, z: 1.6 },
      { x: 3.4, z: 2.4 },
      { x: 2.2, z: 8.6 },
      { x: -3.4, z: 9.2 },
      { x: 4.2, z: 10.2 },
    ],
    pagoetaWaypoints: [
      { x: 15.2, z: 5.4 },
      { x: 12.6, z: 10.8 },
      { x: 4.4, z: 8.2 },
      { x: -4.2, z: 5.2 },
      { x: -18.8, z: 4.4 },
      { x: -2.4, z: 11.8 },
    ],
  },
];

const CAT_CONFIGS = [
  {
    name: 'Plaza_LowPoly_Cat_Ginger',
    scale: 0.60, // ~0.34 m tall cozy cat
    tintHex: null, // Original warm ginger tabby coat
    walkSpeed: 0.62,
    initialState: 'lounge',
    spots: [
      { x: -13.6, z: -0.4 }, // Sunny spot near west benches & lamp
      { x: -12.6, z: -5.4 }, // Beside west edge of central parterre
      { x: -11.4, z: -10.2 }, // Sunny steps near church portico
      { x: -13.8, z: 4.2 }, // Near west bench & blue bicycle
    ],
    pagoetaSpots: [
      { x: -12.2, z: 13.0 }, // Near south-west Pagoeta bench
      { x: -20.4, z: 5.6 }, // Near Ikastola sunny esplanade
      { x: -6.4, z: 1.8 }, // Near Pagoeta church steps
      { x: -9.0, z: 12.6 }, // South promenade edge
    ],
  },
  {
    name: 'Plaza_LowPoly_Cat_Cream',
    scale: 0.56, // Slightly smaller sleek cat
    tintHex: 0xd8dce8, // Soft cool silver-cream variant
    walkSpeed: 0.58,
    initialState: 'sit',
    spots: [
      { x: 7.8, z: -3.8 }, // Near east lamp & central parterre corner
      { x: 8.2, z: -7.6 }, // Sunny corner toward Ayuntamiento / church passage
      { x: 5.4, z: -0.4 }, // Near central-right bench
      { x: 8.6, z: 0.8 }, // Sunny Ayuntamiento walkway
    ],
    pagoetaSpots: [
      { x: 11.8, z: 12.8 }, // Near south-east Pagoeta bench
      { x: 18.8, z: 7.4 }, // Near east bench & mural promenade
      { x: 9.4, z: 1.8 }, // Near ASPACE sunny corner
      { x: 14.2, z: 10.2 }, // South-east open pavers
    ],
  },
];

export function createPlazaPets({ scene } = {}) {
  const group = new THREE.Group();
  group.name = 'PlazaLowPolyPetsGroup';
  if (scene) scene.add(group);

  const dogs = [];
  const cats = [];
  const disposables = [];
  let disposed = false;
  let activeLocationId = 'iparragirre-plaza';

  function getDogWaypoints(cfg, sceneId) {
    return sceneId === 'pagoeta-plaza' && cfg.pagoetaWaypoints ? cfg.pagoetaWaypoints : cfg.waypoints;
  }

  function getCatSpots(cfg, sceneId) {
    return sceneId === 'pagoeta-plaza' && cfg.pagoetaSpots ? cfg.pagoetaSpots : cfg.spots;
  }

  function applyDogPreset(dog, sceneId) {
    const wps = getDogWaypoints(dog.cfg, sceneId);
    dog.waypoints = wps;
    dog.wpIndex = 1 % wps.length;
    const startWp = wps[0];
    const nextWp = wps[dog.wpIndex];
    dog.x = startWp.x;
    dog.z = startWp.z;
    dog.yaw = Math.atan2(nextWp.x - startWp.x, nextWp.z - startWp.z);
    dog.state = 'walk';
    dog.stateTimer = 0;
    dog.root.position.set(dog.x, 0, dog.z);
    dog.root.rotation.y = dog.yaw;
    playClip(dog, ['AnimalArmature|Walk', 'Walk'], 0.05, 1.05);
  }

  function applyCatPreset(cat, cIdx, sceneId) {
    const spots = getCatSpots(cat.cfg, sceneId);
    cat.spots = spots;
    cat.spotIndex = 0;
    const startSpot = spots[0];
    cat.x = startSpot.x;
    cat.z = startSpot.z;
    cat.yaw = cIdx === 0 ? 1.35 : -1.15;
    cat.state = cat.cfg.initialState;
    cat.stateTimer = 7.5 + cIdx * 3.0;
    cat.root.position.set(cat.x, 0, cat.z);
    cat.root.rotation.y = cat.yaw;
    if (cat.state === 'lounge') {
      playClip(cat, ['sleep', 'sit', 'idle'], 0.05, 0.85);
    } else {
      playClip(cat, ['sit', 'idle'], 0.05, 0.95);
    }
  }

  const dracoLoader = new DRACOLoader();
  dracoLoader.setDecoderPath('./draco/');
  let dracoDisposed = false;
  let pendingLoads = DOG_CONFIGS.length + 1;
  const disposeDracoLoader = () => {
    if (!dracoDisposed) {
      dracoDisposed = true;
      dracoLoader.dispose();
    }
  };
  const onAssetSettled = () => {
    pendingLoads--;
    if (pendingLoads <= 0) {
      disposeDracoLoader();
    }
  };

  const loader = new GLTFLoader();
  loader.setDRACOLoader(dracoLoader);

  // 1. Load Quaternius CC0 Low-Poly Dogs (Shiba Inu & Husky)
  for (let dIdx = 0; dIdx < DOG_CONFIGS.length; dIdx++) {
    const cfg = DOG_CONFIGS[dIdx];
    loader.load(
      cfg.url,
      (gltf) => {
        onAssetSettled();
        if (disposed) return;
        const model = gltf.scene;
        prepareSkinnedModel(model, {}, disposables);

        const root = new THREE.Group();
        root.name = cfg.name;
        model.scale.setScalar(cfg.scale);
        root.add(model);

        const mixer = new THREE.AnimationMixer(model);
        const actions = {};
        for (const clip of gltf.animations || []) {
          const act = mixer.clipAction(clip);
          act.setLoop(THREE.LoopRepeat, Infinity);
          actions[clip.name] = act;
        }

        const activeWps = getDogWaypoints(cfg, activeLocationId);
        const startWp = activeWps[0];
        const nextWp = activeWps[1];
        const initYaw = Math.atan2(nextWp.x - startWp.x, nextWp.z - startWp.z);
        root.position.set(startWp.x, 0, startWp.z);
        root.rotation.y = initYaw;
        group.add(root);

        const dog = {
          cfg,
          root,
          mixer,
          actions,
          currentClip: null,
          waypoints: activeWps,
          wpIndex: 1,
          x: startWp.x,
          z: startWp.z,
          yaw: initYaw,
          walkSpeed: cfg.walkSpeed,
          state: 'walk', // 'walk' | 'sniff' | 'greet'
          stateTimer: 0,
          animAccum: 0,
        };
        playClip(dog, ['AnimalArmature|Walk', 'Walk'], 0.01, 1.05);
        dogs.push(dog);
      },
      undefined,
      (err) => {
        onAssetSettled();
        console.warn(`[PlazaPets] Failed to load ${cfg.url}:`, err);
      }
    );
  }

  // 2. Load Vuena CC0 Low-Poly Cat once and clone into 2 distinct animated cats
  loader.load(
    './models/cat_lowpoly.glb?v=1',
    (gltf) => {
      onAssetSettled();
      if (disposed) return;
      const templateScene = gltf.scene;
      const clips = gltf.animations || [];

      for (let cIdx = 0; cIdx < CAT_CONFIGS.length; cIdx++) {
        const cfg = CAT_CONFIGS[cIdx];
        const model = SkeletonUtils.clone(templateScene);
        prepareSkinnedModel(model, { tintHex: cfg.tintHex, hideLod1: true }, disposables);

        const root = new THREE.Group();
        root.name = cfg.name;
        model.scale.setScalar(cfg.scale);
        root.add(model);

        const mixer = new THREE.AnimationMixer(model);
        const actions = {};
        for (const clip of clips) {
          const act = mixer.clipAction(clip);
          act.setLoop(THREE.LoopRepeat, Infinity);
          actions[clip.name] = act;
        }

        const activeSpots = getCatSpots(cfg, activeLocationId);
        const startSpot = activeSpots[0];
        const initYaw = cIdx === 0 ? 1.35 : -1.15;
        root.position.set(startSpot.x, 0, startSpot.z);
        root.rotation.y = initYaw;
        group.add(root);

        const cat = {
          cfg,
          cIdx,
          root,
          mixer,
          actions,
          currentClip: null,
          spots: activeSpots,
          spotIndex: 0,
          x: startSpot.x,
          z: startSpot.z,
          yaw: initYaw,
          walkSpeed: cfg.walkSpeed,
          state: cfg.initialState, // 'lounge' | 'sit' | 'walk' | 'greet'
          stateTimer: 9.0 + cIdx * 3.5,
          animAccum: 0,
        };

        if (cat.state === 'lounge') {
          playClip(cat, ['sleep', 'sit', 'idle'], 0.01, 0.85);
        } else {
          playClip(cat, ['sit', 'idle'], 0.01, 0.95);
        }
        cats.push(cat);
      }
    },
    undefined,
    (err) => {
      onAssetSettled();
      console.warn('[PlazaPets] Failed to load ./models/cat_lowpoly.glb:', err);
    }
  );

  function updateDog(dog, dt, playerPos, refPos) {
    stepPetMixer(dog, dt, refPos);
    const hasPlayer = playerPos && typeof playerPos.x === 'number';
    const distToPlayer = hasPlayer
      ? Math.hypot(playerPos.x - dog.x, playerPos.z - dog.z)
      : 99;

    if (distToPlayer < 3.4) {
      if (dog.state !== 'greet') {
        dog.state = 'greet';
        playClip(dog, ['AnimalArmature|Idle_2', 'AnimalArmature|Idle', 'Idle'], 0.22, 1.15);
      }
    } else if (dog.state === 'greet' && distToPlayer > 4.4) {
      dog.state = 'walk';
      playClip(dog, ['AnimalArmature|Walk', 'Walk'], 0.22, 1.05);
    }

    if (dog.state === 'greet') {
      const targetYaw = Math.atan2(playerPos.x - dog.x, playerPos.z - dog.z);
      dog.yaw += shortestAngleDiff(dog.yaw, targetYaw) * Math.min(1, dt * 5.5);
    } else if (dog.state === 'sniff') {
      dog.stateTimer -= dt;
      if (dog.stateTimer <= 0) {
        dog.state = 'walk';
        dog.wpIndex = (dog.wpIndex + 1) % dog.waypoints.length;
        playClip(dog, ['AnimalArmature|Walk', 'Walk'], 0.24, 1.05);
      }
    } else {
      const wp = dog.waypoints[dog.wpIndex];
      const dx = wp.x - dog.x;
      const dz = wp.z - dog.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.28) {
        dog.state = 'sniff';
        dog.stateTimer = 3.0 + (dog.wpIndex % 3) * 1.4;
        const pauseClip = dog.wpIndex % 2 === 0
          ? ['AnimalArmature|Eating', 'AnimalArmature|Idle_2_HeadLow', 'Idle']
          : ['AnimalArmature|Idle_2', 'AnimalArmature|Idle', 'Idle'];
        playClip(dog, pauseClip, 0.25, 0.95);
      } else {
        const step = Math.min(dist, dog.walkSpeed * dt);
        dog.x += (dx / dist) * step;
        dog.z += (dz / dist) * step;
        const desiredYaw = Math.atan2(dx, dz);
        dog.yaw += shortestAngleDiff(dog.yaw, desiredYaw) * Math.min(1, dt * 5.5);
      }
    }

    dog.root.position.set(dog.x, 0, dog.z);
    dog.root.rotation.y = dog.yaw;
  }

  function updateCat(cat, dt, playerPos, refPos) {
    stepPetMixer(cat, dt, refPos);
    const hasPlayer = playerPos && typeof playerPos.x === 'number';
    const distToPlayer = hasPlayer
      ? Math.hypot(playerPos.x - cat.x, playerPos.z - cat.z)
      : 99;

    // When player walks right up to a resting cat, it sits up and greets curiously!
    if (distToPlayer < 2.8 && cat.state !== 'walk') {
      if (cat.state !== 'greet') {
        cat.state = 'greet';
        playClip(cat, ['sit', 'idle_alt', 'idle'], 0.28, 1.0);
      }
      const targetYaw = Math.atan2(playerPos.x - cat.x, playerPos.z - cat.z);
      cat.yaw += shortestAngleDiff(cat.yaw, targetYaw) * Math.min(1, dt * 4.2);
    } else if (cat.state === 'greet' && distToPlayer > 3.8) {
      cat.state = 'sit';
      cat.stateTimer = 5.0;
      playClip(cat, ['sit', 'idle'], 0.25, 0.9);
    } else if (cat.state === 'lounge' || cat.state === 'sit') {
      cat.stateTimer -= dt;
      if (cat.stateTimer <= 0) {
        cat.state = 'walk';
        cat.spotIndex = (cat.spotIndex + 1) % cat.spots.length;
        playClip(cat, ['walk', 'idle'], 0.25, 1.0);
      }
    } else if (cat.state === 'walk') {
      const target = cat.spots[cat.spotIndex];
      const dx = target.x - cat.x;
      const dz = target.z - cat.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.22) {
        const shouldNap = cat.spotIndex % 2 === 0;
        cat.state = shouldNap ? 'lounge' : 'sit';
        cat.stateTimer = 10.0 + (cat.spotIndex % 3) * 3.5;
        playClip(cat, shouldNap ? ['sleep', 'sit', 'idle'] : ['sit', 'idle_alt', 'idle'], 0.30, 0.9);
      } else {
        const step = Math.min(dist, cat.walkSpeed * dt);
        cat.x += (dx / dist) * step;
        cat.z += (dz / dist) * step;
        const desiredYaw = Math.atan2(dx, dz);
        cat.yaw += shortestAngleDiff(cat.yaw, desiredYaw) * Math.min(1, dt * 4.5);
      }
    }

    cat.root.position.set(cat.x, 0, cat.z);
    cat.root.rotation.y = cat.yaw;
  }

  return {
    group,
    dogs,
    cats,
    setLocationPreset(sceneId) {
      activeLocationId = sceneId || 'iparragirre-plaza';
      group.visible = true;
      for (let i = 0; i < dogs.length; i++) {
        applyDogPreset(dogs[i], activeLocationId);
      }
      for (let i = 0; i < cats.length; i++) {
        applyCatPreset(cats[i], cats[i].cIdx ?? i, activeLocationId);
      }
    },
    update(dt, context = {}) {
      if (disposed) return;
      const safeDt = dt > 0 && dt < 0.2 ? dt : 0.016;
      const playerPos = context.playerPos || null;
      const refPos = context.camera?.position || playerPos || null;
      for (let i = 0; i < dogs.length; i++) {
        updateDog(dogs[i], safeDt, playerPos, refPos);
      }
      for (let i = 0; i < cats.length; i++) {
        updateCat(cats[i], safeDt, playerPos, refPos);
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      disposeDracoLoader();
      for (const d of dogs) d.mixer.stopAllAction();
      for (const c of cats) c.mixer.stopAllAction();
      for (const r of disposables) r.dispose?.();
      if (group.parent) group.parent.remove(group);
    },
  };
}
