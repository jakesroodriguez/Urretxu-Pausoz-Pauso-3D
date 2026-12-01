import { createPlazaScene } from './scene/plazaScene.js';
import { WalkController } from './player/walkController.js';
import { createHUD } from './ui/hud.js';
import { createInfoPoints } from './poi/infoPoints.js';
import { createTouchControls } from './controls/touchControls.js';
import { isMobileDevice } from './utils/device.js';
import { createSpatialAudio } from './audio/spatialAudio.js';
import { createVoxelPigeons } from './life/voxelPigeons.js';
import { createVoxelNpcs } from './life/voxelNpcs.js';
import { createPlazaLivingDetails } from './life/plazaLivingDetails.js';
import { createPlazaPets } from './life/plazaPets.js';
import { createWeatherParticles } from './weather/weatherParticles.js';
import { createWeatherAtmosphere } from './weather/weatherAtmosphere.js';
import { createNightMagicVfx } from './night/nightMagicVfx.js';
import { createNightWindows } from './night/nightWindows.js';
import { createFireworks } from './gameplay/fireworks.js';
import { createMusicHunt } from './gameplay/musicHunt.js';
import { createDroneCamera } from './gameplay/droneCamera.js';
import { createIntroFlyIn } from './gameplay/introFlyIn.js';
import { findNearestBench } from './gameplay/benchSeats.js';
import { createSunsetGodRays } from './scene/sunsetGodRays.js';
import { createPhotoMode } from './photo/photoMode.js';
import { createMinimalWorldUi } from './ui/minimalWorldUi.js';
import { createUrretxuMap } from './map/urretxuMap.js';
import { createHandOverlay3D } from './hand/handOverlay3D.js';
import { HandNavigationController } from './controls/HandNavigationController.js';

const TIME_LABELS = {
  day: 'Eguna',
  sunset: 'Ilunabarra',
  night: 'Gaua',
};

const LENS_LABELS = {
  '0.5x': '0.5× (Zabala)',
  '1x': '1× (Arrunta)',
};

const WEATHER_LABELS = {
  clear: 'Oskarbi',
  sirimiri: 'Sirimiria',
  snow: 'Elurra',
  fog: 'Lainoa',
};

const TIME_ORDER = ['day', 'sunset', 'night'];
const WEATHER_ORDER = ['clear', 'sirimiri', 'snow', 'fog'];

function isEditableTarget(target) {
  if (!target || typeof target !== 'object') return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(target.isContentEditable);
}

async function bootstrap() {
  const canvas = document.getElementById('plaza-canvas');
  const hudRoot = document.getElementById('hud-root');

  if (!canvas || !hudRoot) {
    throw new Error('Ez dira aurkitu #plaza-canvas edo #hud-root edukiontziak.');
  }

  let metadata = null;
  let ready = false;
  let plazaScene = null;
  let controller = null;
  let infoPoints = null;
  let touchControls = null;
  let spatialAudio = null;
  let voxelPigeons = null;
  let voxelNpcs = null;
  let plazaLivingDetails = null;
  let plazaPets = null;
  let weatherParticles = null;
  let weatherAtmosphere = null;
  let nightMagicVfx = null;
  let nightWindows = null;
  let fireworks = null;
  let musicHunt = null;
  let droneCamera = null;
  let introFlyIn = null;
  let sunsetGodRays = null;
  let photoMode = null;
  let minimalWorldUi = null;
  let urretxuMap = null;
  let handOverlay = null;
  let navController = null;
  let wasHandNavActive = false;

  let hudModalOpen = true;
  let poiModalOpen = false;
  let photoModeOpen = false;
  let urretxuMapOpen = true;
  let pendingEnterPin = null;
  let weatherSettlingTimer = 0;
  let activeSceneId = 'iparragirre-plaza';
  let switchingScene = false;
  const metadataCache = new Map();

  const SCENE_CONFIGS = {
    'iparragirre-plaza': {
      metaUrl: './models/plaza_metadata.json',
      glbUrl: './models/plaza.glb',
      label: 'Iparragirre Plaza',
      fallbackSpawn: { position: [-3.2, 1.7, 9.5], lookAt: [1.5, 4.2, -4.5] },
    },
    'pagoeta-plaza': {
      metaUrl: './models/pagoeta_metadata.json?v=3',
      glbUrl: './models/pagoeta_plaza.glb?v=3',
      label: 'Pagoeta Plaza',
      fallbackSpawn: { position: [-2.0, 1.7, 9.8], lookAt: [1.5, 5.5, -4.0] },
    },
  };

  function resolveNavBounds(meta, walkCtrl) {
    const wb = meta?.walkableBounds || walkCtrl?._walkableBounds;
    if (!wb) return null;
    if (Array.isArray(wb.min) && Array.isArray(wb.max)) {
      return { minX: wb.min[0], maxX: wb.max[0], minZ: wb.min[2] ?? wb.min[1], maxZ: wb.max[2] ?? wb.max[1] };
    }
    if (Number.isFinite(wb.minX) && Number.isFinite(wb.maxX)) {
      return { minX: wb.minX, maxX: wb.maxX, minZ: wb.minZ, maxZ: wb.maxZ };
    }
    return null;
  }

  function syncNavMapConfig(meta, spawnCfg) {
    if (!navController) return;
    navController.setBounds(resolveNavBounds(meta, controller));
    if (spawnCfg) {
      navController.setInitialPose({
        position: [spawnCfg.position?.[0] ?? 0, (spawnCfg.position?.[1] ?? 0) + 1.68, spawnCfg.position?.[2] ?? 0],
        lookAt: spawnCfg.lookAt,
        fov: 58,
      });
    }
  }

  function applyLocationExtrasVisibility(sceneId) {
    const isIparragirre = sceneId === 'iparragirre-plaza';
    voxelNpcs?.setLocationPreset?.(sceneId);
    if (!photoModeOpen) {
      voxelNpcs?.setHidden?.(false);
    }
    plazaPets?.setLocationPreset?.(sceneId);
    if (plazaPets?.group) plazaPets.group.visible = true;
    plazaLivingDetails?.setLocationPreset?.(sceneId);
    if (plazaLivingDetails?.group) plazaLivingDetails.group.visible = true;
    infoPoints?.setHidden?.(!isIparragirre);
    voxelPigeons?.setLocationPreset?.(sceneId);
  }

  async function switchLocationScene(sceneId) {
    const targetId = SCENE_CONFIGS[sceneId] ? sceneId : 'iparragirre-plaza';
    if (targetId === activeSceneId || switchingScene || !plazaScene || !controller) {
      return;
    }
    switchingScene = true;
    try {
      const cfg = SCENE_CONFIGS[targetId];
      hud?.showToast?.(`${cfg.label} kargatzen…`);
      let nextMeta = metadataCache.get(targetId);
      if (!nextMeta) {
        const resp = await fetch(cfg.metaUrl);
        if (!resp.ok) {
          throw new Error(`Ezin izan da ${cfg.metaUrl} kargatu (HTTP ${resp.status})`);
        }
        nextMeta = await resp.json();
        metadataCache.set(targetId, nextMeta);
      }

      const { root } = await plazaScene.loadPlaza(cfg.glbUrl, nextMeta);
      metadata = nextMeta;
      activeSceneId = targetId;

      if (controller.getIsSitting?.()) {
        controller.exitSit();
      }
      controller.buildCollider(root, metadata);
      const spawnCfg = metadata?.spawn || cfg.fallbackSpawn;
      controller.spawn(spawnCfg);
      syncNavMapConfig(metadata, spawnCfg);
      wasHandNavActive = false;

      spatialAudio?.setRoot?.(root);
      nightWindows?.dispose?.();
      nightWindows = createNightWindows({ root });
      applyLocationExtrasVisibility(targetId);

      // Re-sync unified 360° sky, lighting, shadow map & precompile all shaders
      // BEFORE revealing the 3D canvas so the FPV fly-in starts at 60 FPS with zero flicker!
      const currentTime = plazaScene.getTimeOfDay();
      plazaScene.setTimeOfDay(currentTime, true);
      nightWindows?.update?.(2.0, { timeOfDay: currentTime });
      plazaScene.renderer.shadowMap.needsUpdate = true;
      plazaScene.renderer.compile(plazaScene.scene, plazaScene.camera);
      introFlyIn?.prime?.(spawnCfg);
      plazaScene.resize();
      plazaScene.renderer.render(plazaScene.scene, plazaScene.camera);
      introFlyIn?.warmUp?.(plazaScene.renderer, plazaScene.scene, plazaScene.camera);

      if (window.__PLAZA_APP__) {
        window.__PLAZA_APP__.metadata = metadata;
      }
      hud?.setReady?.(metadata);
    } finally {
      switchingScene = false;
    }
  }

  let audioUnlocked = false;
  let pendingAudioUnlock = false;

  function removeAudioUnlockListeners() {
    window.removeEventListener('click', tryUnlockAudio, true);
    window.removeEventListener('touchend', tryUnlockAudio, true);
    window.removeEventListener('pointerdown', tryUnlockAudio, true);
    window.removeEventListener('keydown', tryUnlockAudio, true);
  }

  async function tryUnlockAudio() {
    if (audioUnlocked) return true;
    if (!spatialAudio) {
      pendingAudioUnlock = true;
      return false;
    }
    pendingAudioUnlock = false;
    const ok = await spatialAudio.unlock();
    if (ok) {
      audioUnlocked = true;
      removeAudioUnlockListeners();
    }
    return Boolean(ok);
  }

  window.addEventListener('click', tryUnlockAudio, { capture: true, passive: true });
  window.addEventListener('touchend', tryUnlockAudio, { capture: true, passive: true });
  window.addEventListener('pointerdown', tryUnlockAudio, { capture: true, passive: true });
  window.addEventListener('keydown', tryUnlockAudio, { capture: true, passive: true });

  function syncModalState() {
    const droneActive = Boolean(droneCamera?.isActive());
    const introActive = Boolean(introFlyIn?.isActive());
    const anyModalOpen =
      urretxuMapOpen || hudModalOpen || poiModalOpen || photoModeOpen || droneActive || introActive;
    if (touchControls) {
      touchControls.setModalOpen(anyModalOpen);
    }
    if (controller) {
      controller.setInputPaused(
        urretxuMapOpen || poiModalOpen || photoModeOpen || droneActive || introActive
      );
    }
    handOverlay?.setSuspended?.(Boolean(photoModeOpen));
  }

  function openUrretxuMap() {
    introFlyIn?.cancel();
    minimalWorldUi?.hide();
    if (controller?.getIsSitting?.()) {
      controller.exitSit();
    }
    if (controller?.isLocked()) {
      controller.unlockPointer();
    }
    if (infoPoints?.isModalOpen()) {
      infoPoints.closeModal();
    }
    if (photoModeOpen && photoMode) {
      photoMode.close();
    }
    if (droneCamera?.isActive()) {
      droneCamera.exit();
    }
    urretxuMapOpen = true;
    urretxuMap?.show();
    if (ready && introFlyIn) {
      const cfg = SCENE_CONFIGS[activeSceneId] || SCENE_CONFIGS['iparragirre-plaza'];
      introFlyIn.prime(metadata?.spawn || cfg.fallbackSpawn);
    }
    syncModalState();
  }

  async function enterLocation(pin) {
    if (!pin?.available) return;

    // Invoke synchronously inside the user gesture for reliable mobile Web Audio unlock
    const unlockPromise = tryUnlockAudio();

    if (!ready) {
      pendingEnterPin = pin;
      await unlockPromise;
      return;
    }

    pendingEnterPin = null;
    // Keep all Liquid Glass HUD chrome completely hidden
    hud.setChromeHidden?.(true);
    hud.dismissIntro?.();
    musicHunt?.setHidden?.(true);
    minimalWorldUi?.hide();

    if (controller?.isLocked()) {
      controller.unlockPointer();
    }

    const targetSceneId = pin.sceneId || 'iparragirre-plaza';
    if (targetSceneId !== activeSceneId) {
      try {
        await switchLocationScene(targetSceneId);
      } catch (err) {
        console.error('[PlazaWalkthrough] Error switching plaza:', err);
        urretxuMap?.cancelEntering?.();
        hud?.showToast?.('Errorea plaza kargatzean');
        await unlockPromise;
        return;
      }
    }

    // Prime and render frame 0 of the TARGET plaza while the 2D Urretxu map is still opaque
    // so the previous plaza (e.g. Ayuntamiento) NEVER appears at the start of the dive!
    const cfg = SCENE_CONFIGS[activeSceneId] || SCENE_CONFIGS['iparragirre-plaza'];
    const spawnCfg = metadata?.spawn || cfg.fallbackSpawn;
    introFlyIn?.prime?.(spawnCfg);
    if (plazaScene) {
      plazaScene.renderer.render(plazaScene.scene, plazaScene.camera);
    }

    // Smoothly dive and fade out the 2D map revealing the already-rendered target plaza frame 0
    if (urretxuMap?.playDiveAndHide) {
      await urretxuMap.playDiveAndHide(activeSceneId);
    } else {
      urretxuMap?.hide();
    }

    introFlyIn?.start(spawnCfg);
    urretxuMapOpen = false;
    syncModalState();

    await unlockPromise;
  }

  function applyTimeOfDay(mode, showNotification = true, immediate = false) {
    if (!plazaScene) return;
    plazaScene.setTimeOfDay(mode, immediate);
    hud.setTimeOfDay(mode);
    if (infoPoints) {
      infoPoints.setTimeOfDay(mode);
    }
    if (spatialAudio) {
      spatialAudio.setTimeOfDay(mode);
      spatialAudio.triggerBell();
    }
    if (showNotification) {
      hud.showToast(`Argia: ${TIME_LABELS[mode] || mode}`);
    }
  }

  function applyWeather(weather, showNotification = true) {
    const normalized = WEATHER_ORDER.includes(weather) ? weather : 'clear';
    const prevWeather = weatherAtmosphere ? weatherAtmosphere.getWeather() : 'clear';
    plazaScene?.setWeather?.(normalized, !showNotification);
    weatherParticles?.setWeather(normalized);
    weatherAtmosphere?.setWeather(normalized);
    if (normalized !== prevWeather) {
      weatherSettlingTimer = 3.5;
    }
    spatialAudio?.setWeather(normalized);
    hud.setWeather?.(normalized);
    if (showNotification) {
      hud.showToast(`Eguraldia: ${WEATHER_LABELS[normalized] || normalized}`);
    }
  }

  function toggleDrone() {
    if (!ready || !droneCamera || !controller) return;
    if (photoModeOpen && photoMode) {
      photoMode.close();
    }
    if (droneCamera.isActive()) {
      droneCamera.exit();
    } else {
      if (controller.isLocked()) {
        controller.unlockPointer();
      }
      controller.setInputPaused(true);
      touchControls?.setModalOpen(true);
      droneCamera.enter(controller.getState());
      hud.setDroneActive?.(true);
      hud.showToast('Drone ikuspegia aktibatuta');
    }
  }

  function applyLens(lens, showNotification = true) {
    if (!plazaScene) return;
    const normalized = lens === '1x' ? '1x' : '0.5x';
    plazaScene.setLens(normalized);
    if (controller) {
      controller.setLensMode(normalized);
    }
    hud.setLens(normalized);
    if (showNotification) {
      hud.showToast(`Lentea: ${LENS_LABELS[normalized]}`);
    }
  }

  function teleportById(landmarkId) {
    if (!ready || !controller || !metadata?.landmarks) return;
    const lm = metadata.landmarks.find((item) => item.id === landmarkId);
    if (!lm) return;
    if (infoPoints?.isModalOpen()) {
      infoPoints.closeModal();
    }
    controller.teleportTo(lm);
    hud.showToast(`Joan zara: ${lm.name}`);
  }

  const hud = createHUD(hudRoot, {
    onStart: () => {
      if (!ready || !controller) return;
      if (touchControls?.isEnabled()) {
        return;
      }
      controller.lockPointer();
    },
    onOpenUrretxuMap: () => openUrretxuMap(),
    onToggleViewMode: () => {
      if (!controller) return;
      controller.toggleViewMode();
    },
    onSetViewMode: (mode) => {
      if (!controller) return;
      controller.setViewMode(mode);
    },
    onSetTimeOfDay: (mode) => {
      applyTimeOfDay(mode, true);
    },
    onSetWeather: (w) => {
      applyWeather(w, true);
    },
    onToggleMuted: () => {
      if (!spatialAudio) return;
      const next = !spatialAudio.isMuted();
      spatialAudio.setMuted(next);
      hud.setMuted?.(next);
      tryUnlockAudio();
    },
    onSetMusicEnabled: (en) => {
      if (!spatialAudio) return;
      spatialAudio.setMusicEnabled(en);
      hud.setMusicEnabled?.(en);
      tryUnlockAudio();
    },
    onTriggerBell: async () => {
      if (!spatialAudio) return;
      await tryUnlockAudio();
      spatialAudio.triggerBell();
    },
    onToggleDrone: () => {
      toggleDrone();
    },
    onOpenPhotoMode: () => {
      photoMode?.open();
    },
    onStartFireworks: () => {
      fireworks?.startShow(18);
    },
    onSetLens: (lens) => {
      applyLens(lens, true);
    },
    onToggleLens: () => {
      if (!plazaScene) return;
      const next = plazaScene.getLens() === '0.5x' ? '1x' : '0.5x';
      applyLens(next, true);
    },
    onTeleport: (landmarkId) => {
      teleportById(landmarkId);
    },
    onToggleTouch: () => {
      if (!touchControls) return;
      const next = touchControls.toggle();
      hud.setTouchEnabled(next);
      if (next && controller?.isLocked()) {
        controller.unlockPointer();
      }
      hud.showToast(next ? 'Ukipen-kontrolak aktibatuta' : 'Ukipen-kontrolak ezkutatuta');
    },
    onModalOpenChange: (isOpen) => {
      hudModalOpen = Boolean(isOpen);
      syncModalState();
    },
  });

  // Keep all Liquid Glass HUD chrome suppressed (pure 3D world + minimal typographic back link)
  hud.setChromeHidden?.(true);

  function toggleBenchSit() {
    if (!ready || !controller || urretxuMapOpen || introFlyIn?.isActive() || droneCamera?.isActive()) {
      return;
    }
    if (controller.getIsSitting?.()) {
      controller.exitSit();
      return;
    }
    const st = controller.getState();
    const bench = findNearestBench(st.x, st.z, 2.25, activeSceneId);
    if (bench) {
      controller.enterSit(bench);
    }
  }

  minimalWorldUi = createMinimalWorldUi(hudRoot, {
    onOpenMap: () => openUrretxuMap(),
    onSitToggle: () => toggleBenchSit(),
  });

  const handOverlayRoot = document.getElementById('hand-overlay-root') || hudRoot;
  handOverlay = createHandOverlay3D(handOverlayRoot, {
    modelUrl: './models/rigged_hand.glb',
    onLandmarks: (multiHandLandmarks) => {
      navController?.updateLandmarks?.(multiHandLandmarks);
    },
    onModeChange: (mode) => {
      navController?.setMode?.(mode);
    },
  });
  handOverlay.setSuspended(false);
  // Request camera permission automatically so the top-left 3D hand mirrors live motion immediately
  setTimeout(() => {
    handOverlay?.startCamera?.();
  }, 350);

  let urretxuMapRoot = document.getElementById('urretxu-map-root');
  if (!urretxuMapRoot) {
    urretxuMapRoot = document.createElement('div');
    urretxuMapRoot.id = 'urretxu-map-root';
    document.body.appendChild(urretxuMapRoot);
  }

  urretxuMap = createUrretxuMap({
    root: urretxuMapRoot,
    onSelectLocation: enterLocation,
  });
  urretxuMap.show();
  urretxuMapOpen = true;

  function setLoadProgress(pct, label) {
    hud.setLoadingProgress(pct, label);
    urretxuMap?.setLoadState({ ready, progress: pct, label });
  }

  try {
    setLoadProgress(5, '3D motorra abiarazten…');

    plazaScene = createPlazaScene({
      canvas,
      onProgress: (pct) => {
        const mapped = 15 + Math.round(Math.max(0, Math.min(100, pct)) * 0.7);
        setLoadProgress(mapped, `Iparragirre Plaza deskargatzen (${Math.round(pct)}%)…`);
      },
    });

    // Create the audio graph before the 3D model finishes loading. This
    // preserves the user gesture on the introductory map for mobile audio.
    spatialAudio = createSpatialAudio({ scene: plazaScene.scene, camera: plazaScene.camera });
    hud.setMusicEnabled?.(true);
    if (pendingAudioUnlock) {
      tryUnlockAudio();
    }

    controller = new WalkController({
      camera: plazaScene.camera,
      domElement: canvas,
      scene: plazaScene.scene,
    });
    controller.setAudioCallbacks({
      onFootstep: (opts) => spatialAudio?.playFootstep?.(opts),
      onJump: () => spatialAudio?.playJump?.(),
      onLand: (impact) => spatialAudio?.playLandThud?.(impact),
      onSitChange: (sittingDown) => spatialAudio?.playSitSound?.(sittingDown),
    });

    navController = new HandNavigationController({
      camera: plazaScene.camera,
      mode: 'single',
      onStateChange: (navState) => {
        handOverlay?.setNavigationState?.(navState);
      },
      onToggleDayNight: () => {
        if (!ready || !plazaScene) return;
        const current = plazaScene.getTimeOfDay();
        const next = TIME_ORDER[(TIME_ORDER.indexOf(current) + 1) % TIME_ORDER.length];
        applyTimeOfDay(next, true);
      },
      onWave: () => {
        if (!ready || !controller) return;
        controller.triggerWave();
      },
    });

    touchControls = createTouchControls(hudRoot, {
      onMove: (vec) => controller.setVirtualInput(vec),
      onLookDelta: (dx, dy) => controller.addLookDelta(dx, dy),
      onLookEnd: () => controller.endTouchLook(),
      onJump: () => controller.triggerJump(),
      onToggleView: () => controller.toggleViewMode(),
      onInteract: () => {
        if (infoPoints) {
          infoPoints.openActivePoint();
        }
      },
      onPinchLens: (lens) => {
        if (plazaScene && plazaScene.getLens() !== lens) {
          applyLens(lens, true);
        }
      },
    });

    hud.setTouchEnabled(touchControls.isEnabled());
    syncModalState();

    infoPoints = createInfoPoints({
      scene: plazaScene.scene,
      hudRoot,
      onOpenChange: (isOpen) => {
        poiModalOpen = Boolean(isOpen);
        if (poiModalOpen && controller.isLocked()) {
          controller.unlockPointer();
        }
        syncModalState();
      },
      onProximityChange: (poi) => {
        touchControls.setNearbyPoi(poi);
      },
    });

    controller.onLockChange((locked) => {
      hud.setLocked(locked);
    });

    controller.onViewModeChange((mode) => {
      hud.setViewMode(mode);
      touchControls.setViewMode(mode);
      hud.showToast(mode === 'third' ? 'Ikuspegia: 3. Pertsona' : 'Ikuspegia: 1. Pertsona');
    });

    // Click on canvas without dragging enters Pointer Lock on desktop (skipped in touch mode or open modals)
    let downX = 0;
    let downY = 0;
    let downTime = 0;
    canvas.addEventListener(
      'pointerdown',
      (e) => {
        if (e.pointerType !== 'mouse' || e.button !== 0) return;
        downX = e.clientX;
        downY = e.clientY;
        downTime = performance.now();
      },
      { passive: true }
    );
    canvas.addEventListener(
      'pointerup',
      (e) => {
        if (
          !ready ||
          e.pointerType !== 'mouse' ||
          e.button !== 0 ||
          controller.isLocked() ||
          touchControls.isEnabled() ||
          urretxuMapOpen ||
          hudModalOpen ||
          poiModalOpen ||
          photoModeOpen ||
          droneCamera?.isActive() ||
          introFlyIn?.isActive()
        ) {
          return;
        }
        const dist = Math.hypot(e.clientX - downX, e.clientY - downY);
        const elapsed = performance.now() - downTime;
        if (dist < 5 && elapsed < 260) {
          controller.lockPointer();
        }
      },
      { passive: true }
    );

    // Global keyboard shortcuts for landmarks (1-4), lighting (L), lens (Z), audio (M/K), photo (P), drone (B), weather (G)
    window.addEventListener('keydown', (e) => {
      if (
        introFlyIn?.isActive() &&
        introFlyIn.getProgress() > 0.72 &&
        ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space'].includes(e.code)
      ) {
        introFlyIn.finish();
        return;
      }
      if (!ready || e.repeat || urretxuMapOpen || poiModalOpen || introFlyIn?.isActive() || isEditableTarget(e.target)) return;

      if (metadata?.landmarks) {
        const digitMatch = /^Digit([1-9])$/.exec(e.code);
        if (digitMatch) {
          const key = digitMatch[1];
          const lm = metadata.landmarks.find((item) => String(item.key) === key);
          if (lm) {
            teleportById(lm.id);
          }
          return;
        }
      }

      if (e.code === 'KeyL') {
        const current = plazaScene.getTimeOfDay();
        const next = TIME_ORDER[(TIME_ORDER.indexOf(current) + 1) % TIME_ORDER.length];
        applyTimeOfDay(next, true);
        return;
      }

      if (e.code === 'KeyZ') {
        const next = plazaScene.getLens() === '0.5x' ? '1x' : '0.5x';
        applyLens(next, true);
        return;
      }

      if (e.code === 'KeyM') {
        if (!spatialAudio) return;
        const next = !spatialAudio.isMuted();
        spatialAudio.setMuted(next);
        hud.setMuted?.(next);
        tryUnlockAudio();
        hud.showToast(next ? 'Soinua isilduta' : 'Soinua aktibatuta');
        return;
      }

      if (e.code === 'KeyP') {
        if (!photoMode) return;
        if (photoMode.isOpen()) {
          photoMode.close();
        } else {
          photoMode.open();
        }
        return;
      }

      if (e.code === 'KeyB') {
        toggleDrone();
        return;
      }

      if (e.code === 'KeyG') {
        const current = weatherAtmosphere ? weatherAtmosphere.getWeather() : 'clear';
        const next = WEATHER_ORDER[(WEATHER_ORDER.indexOf(current) + 1) % WEATHER_ORDER.length];
        applyWeather(next, true);
        return;
      }

      if (e.code === 'KeyF') {
        toggleBenchSit();
        return;
      }

      if (e.code === 'KeyR') {
        if (navController) {
          navController.reset();
        }
        const cfg = SCENE_CONFIGS[activeSceneId] || SCENE_CONFIGS['iparragirre-plaza'];
        controller?.spawn?.(metadata?.spawn || cfg.fallbackSpawn);
        wasHandNavActive = false;
        hud?.showToast?.('Kamera berrezarrita');
        return;
      }

      if (e.code === 'KeyK') {
        if (!spatialAudio) return;
        tryUnlockAudio().then(() => {
          spatialAudio?.triggerBell();
        });
      }
    });

    // 1. Load metadata JSON
    setLoadProgress(10, 'Mapa eta interesguneak kargatzen…');
    const metaResp = await fetch('./models/plaza_metadata.json');
    if (!metaResp.ok) {
      throw new Error(`Ezin izan da plaza_metadata.json kargatu (HTTP ${metaResp.status})`);
    }
    metadata = await metaResp.json();
    metadataCache.set('iparragirre-plaza', metadata);

    // 2. Load GLB scene
    setLoadProgress(15, 'Iparragirre Plazaren geometria kargatzen…');
    const { root } = await plazaScene.loadPlaza('./models/plaza.glb', metadata);

    // 2b. Initialize audio, life, weather, night VFX, gameplay, and photo mode
    spatialAudio.setRoot?.(root);
    voxelPigeons = createVoxelPigeons({
      scene: plazaScene.scene,
      onTakeoff: (pos, intensity) => spatialAudio?.playPigeonTakeoff?.(pos, intensity),
      onCoo: (pos) => spatialAudio?.playPigeonCoo?.(pos),
    });
    voxelNpcs = createVoxelNpcs({ scene: plazaScene.scene, camera: plazaScene.camera, hudRoot });
    plazaLivingDetails = createPlazaLivingDetails({
      scene: plazaScene.scene,
      root,
      isMobile: isMobileDevice(),
    });
    plazaPets = createPlazaPets({ scene: plazaScene.scene });
    weatherParticles = createWeatherParticles({ scene: plazaScene.scene, isMobile: isMobileDevice() });
    weatherAtmosphere = createWeatherAtmosphere({ scene: plazaScene.scene, root });
    nightMagicVfx = createNightMagicVfx({ scene: plazaScene.scene });
    nightWindows = createNightWindows({ root });
    fireworks = createFireworks({
      scene: plazaScene.scene,
      onBurst: () => spatialAudio?.playFireworkPop(),
    });
    musicHunt = createMusicHunt({
      scene: plazaScene.scene,
      hudRoot,
      onCollect: (count, total) => {
        spatialAudio?.playNoteChime(count - 1);
        hud.showToast(`Nota aurkitua (${count}/${total})`);
      },
      onComplete: () => {
        fireworks?.startShow(18);
        hud.setFireworksUnlocked?.(true);
        hud.showToast('Zorionak! Iparragirreren 5 notak aurkitu dituzu!');
      },
    });
    musicHunt.setHidden(true);
    sunsetGodRays = createSunsetGodRays({
      scene: plazaScene.scene,
      isMobile: isMobileDevice(),
    });
    introFlyIn = createIntroFlyIn({
      camera: plazaScene.camera,
      controller,
      renderer: plazaScene.renderer,
      onDroneWind: (intensity) => spatialAudio?.setDroneWind?.(intensity),
      onComplete: () => {
        syncModalState();
        minimalWorldUi?.show({ showHint: true });
        spatialAudio?.triggerBell?.();
      },
    });
    droneCamera = createDroneCamera({
      camera: plazaScene.camera,
      domElement: canvas,
      hudRoot,
      onExit: () => {
        hud.setDroneActive?.(false);
        syncModalState();
      },
    });
    photoMode = createPhotoMode({
      hudRoot,
      renderer: plazaScene.renderer,
      scene: plazaScene.scene,
      camera: plazaScene.camera,
      onOpenChange: (open) => {
        photoModeOpen = Boolean(open);
        if (photoModeOpen && controller.isLocked()) {
          controller.unlockPointer();
        }
        hud.setChromeHidden?.(true);
        voxelNpcs?.setHidden(photoModeOpen);
        musicHunt?.setHidden(true);
        syncModalState();
      },
      onToggleLens: () => {
        if (!plazaScene) return;
        const next = plazaScene.getLens() === '0.5x' ? '1x' : '0.5x';
        applyLens(next, true);
        return next;
      },
      getState: () => ({
        timeOfDay: plazaScene.getTimeOfDay(),
        weather: weatherAtmosphere ? weatherAtmosphere.getWeather() : 'clear',
        lens: plazaScene.getLens(),
      }),
    });

    // 3. Build BVH collision mesh
    setLoadProgress(90, 'Plazaren talkak prestatzen…');
    await new Promise((r) => requestAnimationFrame(r));
    controller.buildCollider(root, metadata);

    // 4. Spawn player at verified open plaza spot with iPhone 0.5x ultra-wide default
    setLoadProgress(98, 'Ibilaldia prestatzen…');
    applyLens('0.5x', false);
    const defaultSpawn = metadata.spawn || { position: [-3.2, 1.7, 9.5], lookAt: [1.5, 4.2, -4.5] };
    controller.spawn(defaultSpawn);
    syncNavMapConfig(metadata, defaultSpawn);

    // Initial lighting (Ilunabarra / Sunset by default, immediate so frame 0 is golden twilight), weather & prime aerial drone overview
    applyTimeOfDay('sunset', false, true);
    sunsetGodRays?.setImmediate(true);
    nightWindows?.update(2.0, { timeOfDay: 'sunset' });
    applyWeather('clear', false);
    const initialMode = controller.getState().viewMode;
    hud.setViewMode(initialMode);
    touchControls.setViewMode(initialMode);
    introFlyIn.prime(defaultSpawn);
    plazaScene.resize();
    plazaScene.renderer.render(plazaScene.scene, plazaScene.camera);
    introFlyIn.warmUp(plazaScene.renderer, plazaScene.scene, plazaScene.camera);

    ready = true;
    hud.setLoadingProgress(100, 'Plaza prest dago');
    hud.setReady(metadata);
    urretxuMap?.setLoadState({ ready: true, progress: 100, label: 'Plaza prest dago' });
    if (pendingEnterPin && urretxuMapOpen) {
      const pinToEnter = pendingEnterPin;
      pendingEnterPin = null;
      enterLocation(pinToEnter);
    }

    // Expose read-only diagnostic handle for QA inspection
    window.__PLAZA_APP__ = {
      getState: () => controller.getState(),
      getTimeOfDay: () => plazaScene.getTimeOfDay(),
      setTimeOfDay: (m) => applyTimeOfDay(m, false),
      getWeather: () => (weatherAtmosphere ? weatherAtmosphere.getWeather() : 'clear'),
      setWeather: (w) => applyWeather(w, false),
      setMuted: (muted) => {
        if (!spatialAudio) return;
        const next = Boolean(muted);
        spatialAudio.setMuted(next);
        hud.setMuted?.(next);
      },
      toggleDrone: () => toggleDrone(),
      openPhotoMode: () => photoMode?.open(),
      openUrretxuMap: () => openUrretxuMap(),
      isUrretxuMapOpen: () => Boolean(urretxuMap?.isVisible()),
      getActiveSceneId: () => activeSceneId,
      enterLocationBySceneId: (sceneId) =>
        enterLocation({ available: true, sceneId }),
      startFireworks: (durationSec = 18) => fireworks?.startShow(durationSec),
      getLens: () => plazaScene.getLens(),
      setLens: (l) => applyLens(l, false),
      getCurrentDpr: () => plazaScene.getCurrentDpr(),
      setViewMode: (m) => controller.setViewMode(m),
      teleport: (id) => teleportById(id),
      openInfo: (id) => (id ? infoPoints.openById(id) : infoPoints.openActivePoint()),
      closeInfo: () => infoPoints.closeModal(),
      getActivePoi: () => infoPoints.getActivePoint(),
      setTouchEnabled: (en) => {
        touchControls.setEnabled(en);
        hud.setTouchEnabled(touchControls.isEnabled());
      },
      handOverlay,
      navController,
      metadata,
    };

    // Main animation loop (pre-allocated scratch objects for zero per-frame allocations)
    let lastTime = performance.now();
    let fpsFrames = 0;
    let fpsAccum = 0;
    let currentFps = 60;
    const framePlayerPos = { x: 0, y: 0, z: 0 };
    const frameContext = {
      playerPos: framePlayerPos,
      camera: plazaScene.camera,
      timeOfDay: 'sunset',
      weather: 'clear',
      isRunning: false,
    };

    function animate(now) {
      requestAnimationFrame(animate);

      // Pause 3D rendering and all simulation updates while the 2D Urretxu
      // vector map covers the screen (zero idle GPU/CPU waste).
      if (urretxuMapOpen && !(introFlyIn && introFlyIn.isActive())) {
        lastTime = now;
        fpsFrames = 0;
        fpsAccum = 0;
        return;
      }

      const rawDt = (now - lastTime) / 1000;
      lastTime = now;
      const dt = Math.min(Math.max(rawDt, 0.0001), 0.05);

      fpsFrames += 1;
      fpsAccum += rawDt;
      if (fpsAccum >= 0.4) {
        currentFps = Math.round(fpsFrames / fpsAccum);
        fpsFrames = 0;
        fpsAccum = 0;
      }

      const introRunning = Boolean(introFlyIn && introFlyIn.isActive());
      if (introRunning) {
        wasHandNavActive = false;
        introFlyIn.update(dt);
      } else if (droneCamera && droneCamera.isActive()) {
        wasHandNavActive = false;
        droneCamera.update(dt);
      } else if (navController && navController.hasActiveHand && !poiModalOpen && !photoModeOpen) {
        if (!wasHandNavActive) {
          navController.syncFromCamera(plazaScene.camera);
          wasHandNavActive = true;
        }
        navController.update(dt, now);
        controller.position.x = plazaScene.camera.position.x;
        controller.position.z = plazaScene.camera.position.z;
        controller.yaw = navController.camYaw;
        controller.pitch = navController.camPitch;
        controller.tickAvatarIdle?.(dt);
      } else {
        wasHandNavActive = false;
        controller.update(dt);
      }

      const introStillActive = Boolean(introFlyIn && introFlyIn.isActive());
      const state = controller.getState();
      framePlayerPos.x = state.x;
      framePlayerPos.y = state.y;
      framePlayerPos.z = state.z;
      frameContext.camera = plazaScene.camera;
      frameContext.timeOfDay = plazaScene.getTimeOfDay();
      frameContext.weather = weatherAtmosphere ? weatherAtmosphere.getWeather() : 'clear';
      frameContext.isRunning = state.speed > 4.2;

      plazaScene.update(dt);
      nightWindows.update(dt, frameContext);
      sunsetGodRays?.update(dt, frameContext);
      spatialAudio.update(dt, frameContext);

      if (introStillActive) {
        // Dedicate remaining frame budget to the 60 FPS drone dive + GPU motion blur + golden god rays
        introFlyIn.renderFrame(plazaScene.renderer, plazaScene.scene, plazaScene.camera);
        return;
      }

      // Contextual Swiss bench prompt (`F · ESERI` / `ALTXATU`) — active in BOTH plazas
      const isIparragirre = activeSceneId === 'iparragirre-plaza';
      const isSittingNow = Boolean(controller.getIsSitting?.());
      const nearBench = isSittingNow
        ? true
        : Boolean(findNearestBench(state.x, state.z, 2.25, activeSceneId));
      minimalWorldUi?.setBenchPrompt({ visible: nearBench, sitting: isSittingNow });

      voxelPigeons.update(dt, frameContext);
      voxelNpcs.update(dt, frameContext);
      plazaLivingDetails?.update(dt, frameContext);
      plazaPets?.update(dt, frameContext);
      if (isIparragirre) {
        infoPoints.update(dt, state);
      }

      // Skip particle simulation when weather has no precipitation
      if (frameContext.weather !== 'clear' && frameContext.weather !== 'fog') {
        weatherParticles.update(dt, frameContext);
      }
      // Update atmosphere materials/fog only during active weather or clear-settle window
      if (frameContext.weather !== 'clear' || weatherSettlingTimer > 0) {
        if (frameContext.weather === 'clear') {
          weatherSettlingTimer = Math.max(0, weatherSettlingTimer - dt);
        }
        weatherAtmosphere.update(dt, frameContext);
      }
      // Skip night VFX updates in daytime once hidden
      if (frameContext.timeOfDay !== 'day' || nightMagicVfx.group?.visible) {
        nightMagicVfx.update(dt, frameContext);
      }
      // musicHunt is hidden in minimal world mode — skip per-frame work
      if (fireworks.isActive()) {
        fireworks.update(dt);
      }

      plazaScene.renderer.render(plazaScene.scene, plazaScene.camera);
      hud.updatePlayerState(state, currentFps);
    }

    requestAnimationFrame(animate);

    window.addEventListener(
      'resize',
      () => {
        plazaScene.resize();
      },
      { passive: true }
    );
  } catch (err) {
    console.error('[PlazaWalkthrough] Errorea abiaraztean:', err);
    urretxuMap?.hide();
    urretxuMapOpen = false;
    syncModalState();
    hud.showError(err?.message || 'Ustekabeko errorea gertatu da 3D plaza kargatzean.');
  }
}

bootstrap();
