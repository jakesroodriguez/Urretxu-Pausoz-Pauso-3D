import * as THREE from 'three';
import { createSoundSynth } from './soundSynth.js';

const DEFAULT_SCENE_ID = 'iparragirre-plaza';
const VALID_SCENES = new Set([
  'iparragirre-plaza',
  'pagoeta-plaza',
  'gernikako-arbola-plaza',
  'santa-barbara',
]);

// Calibrated real 3D coordinates of acoustic anchors in each Urretxu location
const SCENE_PANNER_PRESETS = {
  'iparragirre-plaza': {
    bell: [-14.26, 11.12, -15.03],
    fountain: [-16.13, 1.25, 11.20],
    treeEast: [2.8, 10.0, -5.5],
    treeWest: [-7.0, 8.8, -5.6],
    statue: [-1.2, 2.5, -4.75],
    flag: [12.5, 6.2, 2.0],
  },
  'pagoeta-plaza': {
    bell: [0.0, 21.0, -5.8],
    fountain: [0.0, -50.0, 0.0],
    treeEast: [18.0, 9.0, 4.0],
    treeWest: [-18.0, 9.0, 4.0],
    statue: [0.0, 2.0, -4.0],
    flag: [0.0, -50.0, 0.0],
  },
  'gernikako-arbola-plaza': {
    bell: [0.0, 14.0, -18.0],
    fountain: [0.0, -50.0, 0.0],
    treeEast: [18.2, 6.5, -1.8],
    treeWest: [-12.0, 8.0, 14.0],
    statue: [4.0, 2.0, -1.0],
    flag: [19.4, 12.8, 0.2],
  },
  'santa-barbara': {
    bell: [0.0, 7.8, -9.8],
    fountain: [6.5, 1.0, -2.5],
    treeEast: [14.0, 7.0, 4.0],
    treeWest: [-14.0, 7.0, -6.0],
    statue: [0.0, 1.5, -4.3],
    flag: [0.0, -50.0, 0.0],
  },
};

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

function setPannerPosition(panner, x, y, z, ctx = null, smooth = false) {
  if (!panner) return;
  const sx = Number.isFinite(x) ? x : 0;
  const sy = Number.isFinite(y) ? y : 0;
  const sz = Number.isFinite(z) ? z : 0;

  if (panner.positionX && typeof panner.positionX.value === 'number') {
    if (smooth && ctx && ctx.state === 'running') {
      const now = ctx.currentTime;
      panner.positionX.setTargetAtTime(sx, now, 0.08);
      panner.positionY.setTargetAtTime(sy, now, 0.08);
      panner.positionZ.setTargetAtTime(sz, now, 0.08);
    } else {
      panner.positionX.value = sx;
      panner.positionY.value = sy;
      panner.positionZ.value = sz;
    }
  } else if (typeof panner.setPosition === 'function') {
    panner.setPosition(sx, sy, sz);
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

function inspectRootBellsAndScene(root) {
  const entries = [];
  let detectedSceneId = null;

  if (!root || typeof root.traverse !== 'function') {
    return { entries, detectedSceneId };
  }

  if (typeof root.userData?.sceneId === 'string' && VALID_SCENES.has(root.userData.sceneId)) {
    detectedSceneId = root.userData.sceneId;
  }

  root.updateMatrixWorld(true);

  root.traverse((node) => {
    if (!node || typeof node.name !== 'string') return;
    const name = node.name;

    if (!detectedSceneId) {
      if (/M06_Mastil_Ikurrina|M01_Explanada_Granito|M03_Edificio_Eroski_City/i.test(name)) {
        detectedSceneId = 'gernikako-arbola-plaza';
      } else if (/Ermita_Campana_Bronce|Arbol_SB_Copas_Merged|Hierba_Campa_NoShadow/i.test(name)) {
        detectedSceneId = 'santa-barbara';
      } else if (/Arbol_Pagoeta_Copas_Merged|Iglesia_Campanario|Aspace_AlaBlanca_Estructura|Aspace_Convento_Merged/i.test(name)) {
        detectedSceneId = 'pagoeta-plaza';
      } else if (/Col_01_Base_Plaza|Iglesia_Campana_Este|Ayto_Banderas/i.test(name)) {
        detectedSceneId = 'iparragirre-plaza';
      }
    }

    if (!name.startsWith('Iglesia_Campana_') && name !== 'Ermita_Campana_Bronce') return;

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

  return { entries, detectedSceneId };
}

function syncListenerToCamera(camera, ctx) {
  if (!camera || !ctx || !ctx.listener || ctx.state === 'closed') return;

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
  const initialInspection = inspectRootBellsAndScene(root);
  let bellNodes = initialInspection.entries;

  let defaultCamera = camera;
  let audioCtx = null;
  let panners = null;
  let pigeonPoolCursor = 0;

  let disposed = false;
  let mutedState = false;
  let musicEnabledState = true;
  let currentSceneId = initialInspection.detectedSceneId || DEFAULT_SCENE_ID;
  let currentTimeOfDay = 'sunset';
  let currentWeather = 'clear';

  const envState = {
    timeOfDay: currentTimeOfDay,
    weather: currentWeather,
  };

  let bellIntervalTimer = 0;
  let bellSwingElapsed = 0;
  let bellSwingRemaining = 0;

  function applyPannerPreset(smooth = true) {
    if (!panners) return;
    const preset = SCENE_PANNER_PRESETS[currentSceneId] || SCENE_PANNER_PRESETS[DEFAULT_SCENE_ID];
    setPannerPosition(panners.bell, preset.bell[0], preset.bell[1], preset.bell[2], audioCtx, smooth);
    setPannerPosition(panners.statue, preset.statue[0], preset.statue[1], preset.statue[2], audioCtx, smooth);
    setPannerPosition(panners.treeEast, preset.treeEast[0], preset.treeEast[1], preset.treeEast[2], audioCtx, smooth);
    setPannerPosition(panners.treeWest, preset.treeWest[0], preset.treeWest[1], preset.treeWest[2], audioCtx, smooth);
    setPannerPosition(panners.fountain, preset.fountain[0], preset.fountain[1], preset.fountain[2], audioCtx, smooth);
    setPannerPosition(panners.flag, preset.flag[0], preset.flag[1], preset.flag[2], audioCtx, smooth);
  }

  function ensureSpatialGraph() {
    if (disposed || !synth) return false;

    if (!audioCtx) {
      audioCtx = synth.getContext();
    }
    if (!audioCtx || audioCtx.state === 'closed') return false;

    if (!panners) {
      const masterGain = synth.getMasterGain() || audioCtx.destination;
      const preset = SCENE_PANNER_PRESETS[currentSceneId] || SCENE_PANNER_PRESETS[DEFAULT_SCENE_ID];

      const bell = createSpatialPanner(audioCtx, preset.bell, {
        refDistance: 6.5,
        maxDistance: 85,
        rolloffFactor: 0.92,
      });
      const statue = createSpatialPanner(audioCtx, preset.statue, {
        refDistance: 3.0,
        maxDistance: 42,
        rolloffFactor: 1.15,
      });
      const treeEast = createSpatialPanner(audioCtx, preset.treeEast, {
        refDistance: 4.5,
        maxDistance: 45,
        rolloffFactor: 1.1,
      });
      const treeWest = createSpatialPanner(audioCtx, preset.treeWest, {
        refDistance: 4.5,
        maxDistance: 45,
        rolloffFactor: 1.1,
      });
      const fountain = createSpatialPanner(audioCtx, preset.fountain, {
        refDistance: 2.4,
        maxDistance: 30,
        rolloffFactor: 1.3,
      });
      const flag = createSpatialPanner(audioCtx, preset.flag, {
        refDistance: 3.2,
        maxDistance: 36,
        rolloffFactor: 1.25,
      });

      // Reusable 3D HRTF panner pool for dynamic flying & cooing pigeons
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
      flag.connect(masterGain);

      synth.attachFountainOutput?.(fountain);
      synth.attachTreeOutputs?.([treeEast, treeWest]);
      synth.attachFlagOutput?.(flag);

      panners = {
        bell,
        statue,
        treeEast,
        treeWest,
        fountain,
        flag,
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

  function setLocationPreset(sceneId) {
    if (disposed) return;
    const normalized = VALID_SCENES.has(sceneId) ? sceneId : DEFAULT_SCENE_ID;
    currentSceneId = normalized;
    applyPannerPreset(true);
    synth?.setLocationPreset?.(normalized);
  }

  function setRoot(nextRoot) {
    if (disposed) return;
    resetBellTransforms();
    const inspected = inspectRootBellsAndScene(nextRoot);
    bellNodes = inspected.entries;
    if (inspected.detectedSceneId) {
      setLocationPreset(inspected.detectedSceneId);
    }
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
    synth.setLocationPreset?.(currentSceneId);
    applyPannerPreset(false);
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
    if (disposed || !synth || !synth.isUnlocked()) return;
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
      if (state.sceneId && VALID_SCENES.has(state.sceneId) && state.sceneId !== currentSceneId) {
        setLocationPreset(state.sceneId);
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
        panners.flag?.disconnect();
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
    setLocationPreset,
    setTimeOfDay,
    setWeather,
    setMuted,
    isMuted,
    setMusicEnabled,
    setRoot,
    dispose,
  };
}
