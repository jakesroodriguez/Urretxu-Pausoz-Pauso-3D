import * as THREE from 'three';
import { createSoundSynth } from './soundSynth.js';

const BELL_TOWER_POS = [-14.26, 11.12, -15.03];
const STATUE_POS = [-1.2, 2.5, -4.75];
const TREE_CANOPY_EAST_POS = [2.8, 10.0, -5.5];
const TREE_CANOPY_WEST_POS = [-7.0, 8.8, -5.6];
const FOUNTAIN_POS = [-16.13, 1.25, 11.20];

const BELL_INTERVAL_SECONDS = 90;
const BELL_SWING_DURATION = 6.5;
const BELL_SWING_FREQ = 3.2; // rad/s kulunka leuna
const BELL_SWING_MAX_RAD = 0.14; // ~8 graduko kulunka

const VALID_TIME_MODES = new Set(['day', 'sunset', 'night']);
const PIGEON_PANNER_POOL_SIZE = 4;

// Pre-allocated scratch vectors (zero per-frame allocations)
const _listenerPos = new THREE.Vector3();
const _listenerQuat = new THREE.Quaternion();
const _listenerForward = new THREE.Vector3();
const _listenerUp = new THREE.Vector3();

const _swingAxis = new THREE.Vector3(0, 0, 1);
const _swingQuat = new THREE.Quaternion();
const _rotatedPivot = new THREE.Vector3();
const _initBox = new THREE.Box3();
const _initPivotWorld = new THREE.Vector3();
const _initPivotLocal = new THREE.Vector3();

function setPannerPosition(panner, x, y, z) {
  if (!panner) return;
  if (panner.positionX && typeof panner.positionX.value === 'number') {
    panner.positionX.value = x;
    panner.positionY.value = y;
    panner.positionZ.value = z;
  } else if (typeof panner.setPosition === 'function') {
    panner.setPosition(x, y, z);
  }
}

function createSpatialPanner(ctx, position, { refDistance = 4, maxDistance = 50, rolloffFactor = 1.0 } = {}) {
  const panner = ctx.createPanner();
  panner.panningModel = 'HRTF';
  panner.distanceModel = 'inverse';
  panner.refDistance = refDistance;
  panner.maxDistance = maxDistance;
  panner.rolloffFactor = rolloffFactor;
  panner.coneInnerAngle = 360;
  panner.coneOuterAngle = 360;
  panner.coneOuterGain = 0;
  setPannerPosition(panner, position[0], position[1], position[2]);
  return panner;
}

function collectBellNodes(root) {
  const entries = [];
  if (!root || typeof root.traverse !== 'function') {
    return entries;
  }

  root.updateMatrixWorld(true);

  root.traverse((node) => {
    if (!node || typeof node.name !== 'string') return;
    if (!node.name.startsWith('Iglesia_Campana_')) return;

    node.matrixAutoUpdate = true;

    const basePos = node.position.clone();
    const baseQuat = node.quaternion.clone();

    _initBox.setFromObject(node);
    const scaledPivotLocal = new THREE.Vector3(0, 0, 0);
    if (!_initBox.isEmpty()) {
      _initPivotWorld.set(
        (_initBox.min.x + _initBox.max.x) * 0.5,
        _initBox.max.y,
        (_initBox.min.z + _initBox.max.z) * 0.5
      );
      _initPivotLocal.copy(_initPivotWorld);
      node.worldToLocal(_initPivotLocal);
      scaledPivotLocal.copy(_initPivotLocal).multiply(node.scale);
    }

    const pivotInParent = scaledPivotLocal.clone().applyQuaternion(baseQuat).add(basePos);

    entries.push({
      node,
      basePos,
      baseQuat,
      scaledPivotLocal,
      pivotInParent,
    });
  });

  return entries;
}

function syncListenerToCamera(camera, ctx) {
  if (!camera || !ctx || !ctx.listener) return;

  camera.getWorldPosition(_listenerPos);
  camera.getWorldQuaternion(_listenerQuat);

  _listenerForward.set(0, 0, -1).applyQuaternion(_listenerQuat).normalize();
  _listenerUp.set(0, 1, 0).applyQuaternion(_listenerQuat).normalize();

  const px = _listenerPos.x;
  const py = _listenerPos.y;
  const pz = _listenerPos.z;
  const fx = _listenerForward.x;
  const fy = _listenerForward.y;
  const fz = _listenerForward.z;
  const ux = _listenerUp.x;
  const uy = _listenerUp.y;
  const uz = _listenerUp.z;

  if (
    !Number.isFinite(px) ||
    !Number.isFinite(py) ||
    !Number.isFinite(pz) ||
    !Number.isFinite(fx) ||
    !Number.isFinite(fy) ||
    !Number.isFinite(fz) ||
    !Number.isFinite(ux) ||
    !Number.isFinite(uy) ||
    !Number.isFinite(uz)
  ) {
    return;
  }

  const listener = ctx.listener;
  if (listener.positionX && typeof listener.positionX.value === 'number') {
    listener.positionX.value = px;
    listener.positionY.value = py;
    listener.positionZ.value = pz;
    listener.forwardX.value = fx;
    listener.forwardY.value = fy;
    listener.forwardZ.value = fz;
    listener.upX.value = ux;
    listener.upY.value = uy;
    listener.upZ.value = uz;
  } else {
    if (typeof listener.setPosition === 'function') {
      listener.setPosition(px, py, pz);
    }
    if (typeof listener.setOrientation === 'function') {
      listener.setOrientation(fx, fy, fz, ux, uy, uz);
    }
  }
}

export function createSpatialAudio({ scene = null, camera = null, root = null } = {}) {
  const synth = createSoundSynth();
  let bellNodes = collectBellNodes(root);

  let defaultCamera = camera;
  let audioCtx = null;
  let panners = null;
  let pigeonPoolCursor = 0;

  let disposed = false;
  let mutedState = false;
  let musicEnabledState = true;
  let currentTimeOfDay = 'sunset';
  let currentWeather = 'clear';

  const envState = {
    timeOfDay: currentTimeOfDay,
    weather: currentWeather,
  };

  let bellIntervalTimer = 0;
  let bellSwingElapsed = 0;
  let bellSwingRemaining = 0;

  function ensureSpatialGraph() {
    if (disposed || !synth) return false;

    if (!audioCtx) {
      audioCtx = synth.getContext();
    }
    if (!audioCtx) return false;

    if (!panners) {
      const masterGain = synth.getMasterGain() || audioCtx.destination;

      const bell = createSpatialPanner(audioCtx, BELL_TOWER_POS, {
        refDistance: 6.5,
        maxDistance: 85,
        rolloffFactor: 0.92,
      });
      const statue = createSpatialPanner(audioCtx, STATUE_POS, {
        refDistance: 3.0,
        maxDistance: 42,
        rolloffFactor: 1.15,
      });
      const treeEast = createSpatialPanner(audioCtx, TREE_CANOPY_EAST_POS, {
        refDistance: 4.5,
        maxDistance: 45,
        rolloffFactor: 1.1,
      });
      const treeWest = createSpatialPanner(audioCtx, TREE_CANOPY_WEST_POS, {
        refDistance: 4.5,
        maxDistance: 45,
        rolloffFactor: 1.1,
      });
      const fountain = createSpatialPanner(audioCtx, FOUNTAIN_POS, {
        refDistance: 2.4,
        maxDistance: 30,
        rolloffFactor: 1.3,
      });

      // Reusable 3D HRTF panner pool for dynamic flying & cooing pigeons!
      const pigeonPool = [];
      for (let i = 0; i < PIGEON_PANNER_POOL_SIZE; i++) {
        const pp = createSpatialPanner(audioCtx, [0, 1, 0], {
          refDistance: 2.4,
          maxDistance: 36,
          rolloffFactor: 1.25,
        });
        pp.connect(masterGain);
        pigeonPool.push(pp);
      }

      bell.connect(masterGain);
      statue.connect(masterGain);
      treeEast.connect(masterGain);
      treeWest.connect(masterGain);
      fountain.connect(masterGain);

      synth.attachFountainOutput?.(fountain);
      synth.attachTreeOutputs?.([treeEast, treeWest]);

      panners = {
        bell,
        statue,
        treeEast,
        treeWest,
        fountain,
        pigeonPool,
      };
    }

    return true;
  }

  function acquirePigeonPanner(pos) {
    if (!ensureSpatialGraph() || !panners?.pigeonPool?.length) return undefined;
    const pp = panners.pigeonPool[pigeonPoolCursor % panners.pigeonPool.length];
    pigeonPoolCursor = (pigeonPoolCursor + 1) % panners.pigeonPool.length;
    if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.y) && Number.isFinite(pos.z)) {
      setPannerPosition(pp, pos.x, pos.y, pos.z);
    }
    return pp;
  }

  function resetBellTransforms() {
    for (let i = 0; i < bellNodes.length; i++) {
      const entry = bellNodes[i];
      entry.node.position.copy(entry.basePos);
      entry.node.quaternion.copy(entry.baseQuat);
    }
  }

  function setRoot(nextRoot) {
    resetBellTransforms();
    bellNodes = collectBellNodes(nextRoot);
  }

  function updateBellSwing(dt) {
    bellSwingElapsed += dt;
    bellSwingRemaining -= dt;

    if (bellSwingRemaining <= 0) {
      bellSwingRemaining = 0;
      resetBellTransforms();
      return;
    }

    if (bellNodes.length === 0) return;

    const progress = bellSwingElapsed / BELL_SWING_DURATION;
    const attack = bellSwingElapsed < 0.35 ? bellSwingElapsed / 0.35 : 1;
    const decay = Math.exp(-0.5 * bellSwingElapsed) * (1 - progress * progress);
    const angle = Math.sin(bellSwingElapsed * BELL_SWING_FREQ) * BELL_SWING_MAX_RAD * attack * decay;

    _swingQuat.setFromAxisAngle(_swingAxis, angle);

    for (let i = 0; i < bellNodes.length; i++) {
      const entry = bellNodes[i];
      entry.node.quaternion.copy(entry.baseQuat).multiply(_swingQuat);
      _rotatedPivot.copy(entry.scaledPivotLocal).applyQuaternion(entry.node.quaternion);
      entry.node.position.copy(entry.pivotInParent).sub(_rotatedPivot);
    }
  }

  function syncSynthEnvironment() {
    if (!synth) return;
    envState.timeOfDay = currentTimeOfDay;
    envState.weather = currentWeather;
    synth.setEnvironmentState(envState);
  }

  async function unlock() {
    if (disposed || !synth) return false;

    const ok = await synth.unlock();
    ensureSpatialGraph();

    if (defaultCamera && audioCtx) {
      syncListenerToCamera(defaultCamera, audioCtx);
    }

    synth.setMuted(mutedState);
    synth.setMusicEnabled(musicEnabledState);
    syncSynthEnvironment();

    return Boolean(ok);
  }

  function triggerBell() {
    if (disposed) return;

    bellSwingElapsed = 0;
    bellSwingRemaining = BELL_SWING_DURATION;

    if (!synth || !synth.isUnlocked()) return;
    ensureSpatialGraph();
    synth.playBell(panners ? panners.bell : undefined);
  }

  function playPigeonTakeoff(pos, intensity = 1.0) {
    if (disposed || !synth || !synth.isUnlocked()) return;
    const panner = acquirePigeonPanner(pos);
    synth.playPigeonTakeoff?.(panner, intensity);
  }

  function playPigeonCoo(pos) {
    if (disposed || !synth || !synth.isUnlocked()) return;
    const panner = acquirePigeonPanner(pos);
    synth.playPigeonCoo?.(panner);
  }

  function playNoteChime(idx = 0) {
    if (disposed || !synth || !synth.isUnlocked()) return;
    ensureSpatialGraph();
    synth.playNoteChime(idx);
  }

  function playFireworkPop() {
    if (disposed || !synth || !synth.isUnlocked()) return;
    ensureSpatialGraph();
    synth.playFireworkPop();
  }

  function playFootstep(opts) {
    if (disposed || !synth || !synth.isUnlocked()) return;
    synth.playFootstep?.(opts);
  }

  function playJump() {
    if (disposed || !synth || !synth.isUnlocked()) return;
    synth.playJump?.();
  }

  function playLandThud(impact = 1.0) {
    if (disposed || !synth || !synth.isUnlocked()) return;
    synth.playLandThud?.(impact);
  }

  function playSitSound(sittingDown = true) {
    if (disposed || !synth || !synth.isUnlocked()) return;
    synth.playSitSound?.(sittingDown);
  }

  function setDroneWind(intensity = 0) {
    if (disposed || !synth) return;
    synth.setDroneWind?.(intensity);
  }

  function setTimeOfDay(mode) {
    if (disposed) return;
    const normalized = VALID_TIME_MODES.has(mode) ? mode : 'day';
    if (normalized === currentTimeOfDay) return;
    currentTimeOfDay = normalized;
    syncSynthEnvironment();
  }

  function setWeather(weather) {
    if (disposed) return;
    const normalized = typeof weather === 'string' && weather.length > 0 ? weather : 'clear';
    if (normalized === currentWeather) return;
    currentWeather = normalized;
    syncSynthEnvironment();
  }

  function setMuted(muted) {
    if (disposed) return;
    mutedState = Boolean(muted);
    if (synth) {
      synth.setMuted(mutedState);
    }
  }

  function isMuted() {
    return mutedState;
  }

  function setMusicEnabled(en) {
    if (disposed) return;
    musicEnabledState = Boolean(en);
    if (synth) {
      synth.setMusicEnabled(musicEnabledState);
    }
  }

  function update(dt, state) {
    if (disposed) return;

    const safeDt = Number.isFinite(dt) && dt > 0 ? (dt > 0.1 ? 0.1 : dt) : 0;

    let activeCamera = defaultCamera;
    if (state) {
      if (state.camera) {
        activeCamera = state.camera;
        defaultCamera = state.camera;
      }
      if (state.timeOfDay !== undefined && state.timeOfDay !== currentTimeOfDay) {
        setTimeOfDay(state.timeOfDay);
      }
      if (state.weather !== undefined && state.weather !== currentWeather) {
        setWeather(state.weather);
      }
    }

    if (!audioCtx && synth) {
      ensureSpatialGraph();
    }

    if (audioCtx && activeCamera) {
      syncListenerToCamera(activeCamera, audioCtx);
    }

    bellIntervalTimer += safeDt;
    if (bellIntervalTimer >= BELL_INTERVAL_SECONDS) {
      bellIntervalTimer -= BELL_INTERVAL_SECONDS;
      triggerBell();
    }

    if (bellSwingRemaining > 0) {
      updateBellSwing(safeDt);
    }

    if (synth) {
      synth.update(safeDt);
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    bellSwingRemaining = 0;

    resetBellTransforms();
    bellNodes.length = 0;

    if (panners) {
      try {
        panners.bell.disconnect();
        panners.statue.disconnect();
        panners.treeEast.disconnect();
        panners.treeWest.disconnect();
        panners.fountain?.disconnect();
        if (panners.pigeonPool) {
          for (let i = 0; i < panners.pigeonPool.length; i++) {
            panners.pigeonPool[i].disconnect();
          }
        }
      } catch {
        // Already disconnected
      }
      panners = null;
    }

    if (synth) {
      synth.dispose();
    }

    audioCtx = null;
    defaultCamera = null;
  }

  void scene;

  return {
    unlock,
    update,
    triggerBell,
    playPigeonTakeoff,
    playPigeonCoo,
    playNoteChime,
    playFireworkPop,
    playFootstep,
    playJump,
    playLandThud,
    playSitSound,
    setDroneWind,
    setTimeOfDay,
    setWeather,
    setMuted,
    isMuted,
    setMusicEnabled,
    setRoot,
    dispose,
  };
}
