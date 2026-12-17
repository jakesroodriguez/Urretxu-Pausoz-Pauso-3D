import { createUrretxuMap } from './map/urretxuMap.js';
import { createPreloader } from './ui/preloader.js';
import { isMobileDevice } from './utils/device.js';
import { DEFAULT_TIME_OF_DAY } from './scene/lighting/defaults.js';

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

const PRELOAD_ORDER = [
  'iparragirre-plaza',
  'pagoeta-plaza',
  'gernikako-arbola-plaza',
  'santa-barbara',
];

const EXPECTED_GLB_BYTES = {
  'iparragirre-plaza': 3896140,
  'pagoeta-plaza': 4196840,
  'gernikako-arbola-plaza': 2917904,
  'santa-barbara': 9249400,
};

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
  'santa-barbara': {
    metaUrl: './models/santa_barbara_metadata.json?v=8',
    glbUrl: './models/santa_barbara.glb?v=8',
    label: 'Santa Bárbara',
    fallbackSpawn: { position: [0.5, 0.0, 9.5], lookAt: [0.0, 3.2, -5.0] },
  },
  'gernikako-arbola-plaza': {
    metaUrl: './models/gernikako_arbola_metadata.json?v=4',
    glbUrl: './models/gernikako_arbola.glb?v=4',
    label: 'Gernikako Arbola Plaza',
    fallbackSpawn: { position: [1.5, 1.7, 6.0], lookAt: [-6.5, 4.5, -5.0] },
  },
};

function isEditableTarget(target) {
  if (!target || typeof target !== 'object') return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(target.isContentEditable);
}

function isTouchDevice() {
  if (typeof window === 'undefined') return false;
  return isMobileDevice();
}

async function bootstrap() {
  const canvas = document.getElementById('plaza-canvas');
  const hudRoot = document.getElementById('hud-root');

  if (!canvas || !hudRoot) {
    throw new Error('Ez dira aurkitu #plaza-canvas edo #hud-root edukiontziak.');
  }

  // Swiss editorial preloader mounted immediately over Warm Paper Canvas
  const preloader = createPreloader(document.body);
  preloader.setProgress(0, '3D motorra abiarazten…');
  let bootPreloading = true;
  let introWarmedUp = false;
  const compiledScenes = new Set();

  // Core state
  let metadata = null;
  let ready = false;
  let activeSceneId = null;
  let loadedRoot = null;
  let switchingScene = false;
  let activeLoadingLabel = 'Plaza';
  let currentTimeOfDay = DEFAULT_TIME_OF_DAY;
  let currentWeather = 'clear';
  let weatherSettlingTimer = 0;

  // Core 3D engine & UI instances (loaded asynchronously after 2D map paints)
  let hud = null;
  let minimalWorldUi = null;
  let plazaScene = null;
  let controller = null;
  let introFlyIn = null;
  let findNearestBenchFn = null;

  // Deferred ambient / life / weather / night / audio / POI subsystems
  let infoPoints = null;
  let spatialAudio = null;
  let voxelPigeons = null;
  let voxelNpcs = null;
  let plazaLivingDetails = null;
  let plazaPets = null;
  let weatherParticles = null;
  let weatherAtmosphere = null;
  let nightMagicVfx = null;
  let nightWindows = null;
  let createNightWindowsFn = null;

  // On-demand optional tools (loaded only when triggered / needed)
  let touchControls = null;
  let fireworks = null;
  let droneCamera = null;
  let photoMode = null;

  // Singleton promises to prevent duplicate dynamic imports
  let coreEnginePromise = null;
  let deferredSubsystemsPromise = null;
  let touchControlsPromise = null;
  let photoModePromise = null;
  let droneCameraPromise = null;
  let fireworksPromise = null;

  // UI modal flags
  let hudModalOpen = false;
  let poiModalOpen = false;
  let photoModeOpen = false;
  let urretxuMapOpen = true;
  let loopStarted = false;

  // Metadata cache & in-flight deduplication
  const metadataCache = new Map();
  const metadataInflight = new Map();

  // Audio unlock state (captured synchronously on first user gesture)
  let audioUnlocked = false;
  let pendingAudioUnlock = false;

  function removeAudioUnlockListeners() {
    window.removeEventListener('click', tryUnlockAudioFromPassiveGesture, true);
    window.removeEventListener('touchend', tryUnlockAudioFromPassiveGesture, true);
    window.removeEventListener('pointerdown', tryUnlockAudioFromPassiveGesture, true);
    window.removeEventListener('keydown', tryUnlockAudioFromPassiveGesture, true);
  }

  async function tryUnlockAudio() {
    if (bootPreloading) return false;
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

  function tryUnlockAudioFromPassiveGesture() {
    if (bootPreloading || urretxuMapOpen || audioUnlocked) return;
    tryUnlockAudio();
  }

  window.addEventListener('click', tryUnlockAudioFromPassiveGesture, { capture: true, passive: true });
  window.addEventListener('touchend', tryUnlockAudioFromPassiveGesture, { capture: true, passive: true });
  window.addEventListener('pointerdown', tryUnlockAudioFromPassiveGesture, { capture: true, passive: true });
  window.addEventListener('keydown', tryUnlockAudioFromPassiveGesture, { capture: true, passive: true });

  // ============================================================================
  // 1. Mount & paint 2D Urretxu Vector Map IMMEDIATELY (zero Three.js cost)
  // ============================================================================
  let urretxuMapRoot = document.getElementById('urretxu-map-root');
  if (!urretxuMapRoot) {
    urretxuMapRoot = document.createElement('div');
    urretxuMapRoot.id = 'urretxu-map-root';
    document.body.appendChild(urretxuMapRoot);
  }

  const urretxuMap = createUrretxuMap({
    root: urretxuMapRoot,
    onSelectLocation: enterLocation,
  });
  urretxuMap.show();
  urretxuMap.setLoadState({ ready: false, progress: 0, label: 'Kargatzen…' });
  urretxuMapOpen = true;

  function setLoadProgress(pct, label, isReady = ready) {
    hud?.setLoadingProgress?.(pct, label);
    urretxuMap?.setLoadState({ ready: isReady, progress: pct, label });
  }

  function fetchSceneMetadata(sceneId) {
    const targetId = SCENE_CONFIGS[sceneId] ? sceneId : 'iparragirre-plaza';
    if (metadataCache.has(targetId)) {
      return Promise.resolve(metadataCache.get(targetId));
    }
    if (metadataInflight.has(targetId)) {
      return metadataInflight.get(targetId);
    }
    const cfg = SCENE_CONFIGS[targetId];
    const req = fetch(cfg.metaUrl)
      .then((resp) => {
        if (!resp.ok) {
          throw new Error(`Ezin izan da ${cfg.metaUrl} kargatu (HTTP ${resp.status})`);
        }
        return resp.json();
      })
      .then((json) => {
        metadataCache.set(targetId, json);
        return json;
      })
      .finally(() => {
        metadataInflight.delete(targetId);
      });
    metadataInflight.set(targetId, req);
    return req;
  }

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
  }

  function applyLocationExtrasVisibility(sceneId) {
    const isCustomIsolated = sceneId === 'santa-barbara' || sceneId === 'gernikako-arbola-plaza';
    const hasInfoPoints = sceneId !== 'santa-barbara';

    spatialAudio?.setLocationPreset?.(sceneId);

    if (voxelPigeons?.group) voxelPigeons.group.visible = true;
    voxelPigeons?.setLocationPreset?.(sceneId, loadedRoot);

    infoPoints?.setLocationPreset?.(sceneId);
    infoPoints?.setHidden?.(!hasInfoPoints);

    if (isCustomIsolated) {
      // Hide Iparragirre/Pagoeta-specific NPCs, pets & clutter so they don't clip into custom geometry
      voxelNpcs?.setHidden?.(true);
      if (plazaPets?.group) plazaPets.group.visible = false;
      if (plazaLivingDetails?.group) plazaLivingDetails.group.visible = false;
      return;
    }
    voxelNpcs?.setLocationPreset?.(sceneId);
    if (!photoModeOpen) {
      voxelNpcs?.setHidden?.(false);
    }
    plazaPets?.setLocationPreset?.(sceneId);
    if (plazaPets?.group) plazaPets.group.visible = true;
    plazaLivingDetails?.setLocationPreset?.(sceneId);
    if (plazaLivingDetails?.group) plazaLivingDetails.group.visible = true;
  }

  function applyTimeOfDay(mode, showNotification = true, immediate = false) {
    currentTimeOfDay = TIME_ORDER.includes(mode) ? mode : DEFAULT_TIME_OF_DAY;
    if (!plazaScene) return;
    plazaScene.setTimeOfDay(currentTimeOfDay, immediate);
    hud?.setTimeOfDay?.(currentTimeOfDay);
    if (infoPoints) {
      infoPoints.setTimeOfDay(currentTimeOfDay);
    }
    if (spatialAudio) {
      spatialAudio.setTimeOfDay(currentTimeOfDay);
      if (showNotification) {
        spatialAudio.triggerBell();
      }
    }
    if (showNotification) {
      hud?.showToast?.(`Argia: ${TIME_LABELS[currentTimeOfDay] || currentTimeOfDay}`);
    }
  }

  function applyWeather(weather, showNotification = true) {
    const normalized = WEATHER_ORDER.includes(weather) ? weather : 'clear';
    const prevWeather = weatherAtmosphere ? weatherAtmosphere.getWeather() : currentWeather;
    currentWeather = normalized;
    plazaScene?.setWeather?.(normalized, !showNotification);
    weatherParticles?.setWeather(normalized);
    weatherAtmosphere?.setWeather(normalized);
    if (normalized !== prevWeather) {
      weatherSettlingTimer = 3.5;
    }
    spatialAudio?.setWeather(normalized);
    hud?.setWeather?.(normalized);
    if (showNotification) {
      hud?.showToast?.(`Eguraldia: ${WEATHER_LABELS[normalized] || normalized}`);
    }
  }

  function applyLens(lens, showNotification = true) {
    if (!plazaScene) return;
    const normalized = lens === '1x' ? '1x' : '0.5x';
    plazaScene.setLens(normalized);
    if (controller) {
      controller.setLensMode(normalized);
    }
    hud?.setLens?.(normalized);
    if (showNotification) {
      hud?.showToast?.(`Lentea: ${LENS_LABELS[normalized]}`);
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
    hud?.showToast?.(`Joan zara: ${lm.name}`);
  }

  function toggleBenchSit() {
    if (
      !ready ||
      !controller ||
      !findNearestBenchFn ||
      urretxuMapOpen ||
      introFlyIn?.isActive() ||
      droneCamera?.isActive()
    ) {
      return;
    }
    if (controller.getIsSitting?.()) {
      controller.exitSit();
      return;
    }
    const st = controller.getState();
    const bench = findNearestBenchFn(st.x, st.z, 2.25, activeSceneId || 'iparragirre-plaza');
    if (bench) {
      controller.enterSit(bench);
    }
  }

  // ============================================================================
  // 2. On-Demand Optional Tools (lazy dynamic import on first use)
  // ============================================================================
  function ensureTouchControls() {
    if (touchControls) return Promise.resolve(touchControls);
    if (!controller || !plazaScene) return Promise.resolve(null);
    if (!touchControlsPromise) {
      touchControlsPromise = import('./controls/touchControls.js')
        .then(({ createTouchControls }) => {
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
          touchControls.setViewMode(controller.getState().viewMode);
          hud?.setTouchEnabled?.(touchControls.isEnabled());
          syncModalState();
          return touchControls;
        })
        .catch((err) => {
          touchControlsPromise = null;
          console.error('[PlazaWalkthrough] Error loading touchControls:', err);
          return null;
        });
    }
    return touchControlsPromise;
  }

  function ensurePhotoMode() {
    if (photoMode) return Promise.resolve(photoMode);
    if (!plazaScene || !controller) return Promise.resolve(null);
    if (!photoModePromise) {
      photoModePromise = import('./photo/photoMode.js')
        .then(({ createPhotoMode }) => {
          photoMode = createPhotoMode({
            hudRoot,
            renderer: plazaScene.renderer,
            scene: plazaScene.scene,
            camera: plazaScene.camera,
            renderScene: () => plazaScene.render(),
            onOpenChange: (open) => {
              photoModeOpen = Boolean(open);
              if (photoModeOpen && controller.isLocked()) {
                controller.unlockPointer();
              }
              hud?.setChromeHidden?.(true);
              voxelNpcs?.setHidden?.(photoModeOpen);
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
              weather: weatherAtmosphere ? weatherAtmosphere.getWeather() : currentWeather,
              lens: plazaScene.getLens(),
              sceneLabel: (SCENE_CONFIGS[activeSceneId]?.label || 'Iparragirre Plaza').toUpperCase(),
            }),
          });
          return photoMode;
        })
        .catch((err) => {
          photoModePromise = null;
          console.error('[PlazaWalkthrough] Error loading photoMode:', err);
          return null;
        });
    }
    return photoModePromise;
  }

  function ensureDroneCamera() {
    if (droneCamera) return Promise.resolve(droneCamera);
    if (!plazaScene) return Promise.resolve(null);
    if (!droneCameraPromise) {
      droneCameraPromise = import('./gameplay/droneCamera.js')
        .then(({ createDroneCamera }) => {
          droneCamera = createDroneCamera({
            camera: plazaScene.camera,
            domElement: canvas,
            hudRoot,
            onExit: () => {
              hud?.setDroneActive?.(false);
              syncModalState();
            },
          });
          return droneCamera;
        })
        .catch((err) => {
          droneCameraPromise = null;
          console.error('[PlazaWalkthrough] Error loading droneCamera:', err);
          return null;
        });
    }
    return droneCameraPromise;
  }

  function ensureFireworks() {
    if (fireworks) return Promise.resolve(fireworks);
    if (!plazaScene) return Promise.resolve(null);
    if (!fireworksPromise) {
      fireworksPromise = import('./gameplay/fireworks.js')
        .then(({ createFireworks }) => {
          fireworks = createFireworks({
            scene: plazaScene.scene,
            onBurst: () => spatialAudio?.playFireworkPop?.(),
          });
          return fireworks;
        })
        .catch((err) => {
          fireworksPromise = null;
          console.error('[PlazaWalkthrough] Error loading fireworks:', err);
          return null;
        });
    }
    return fireworksPromise;
  }

  async function toggleDrone() {
    if (!ready || !controller) return;
    const drone = await ensureDroneCamera();
    if (!drone) return;
    if (photoModeOpen && photoMode) {
      photoMode.close();
    }
    if (drone.isActive()) {
      drone.exit();
    } else {
      if (controller.isLocked()) {
        controller.unlockPointer();
      }
      controller.setInputPaused(true);
      touchControls?.setModalOpen(true);
      drone.enter(controller.getState());
      hud?.setDroneActive?.(true);
      hud?.showToast?.('Drone ikuspegia aktibatuta');
    }
  }

  async function togglePhotoMode() {
    if (!ready || !plazaScene) return;
    const pm = await ensurePhotoMode();
    if (!pm) return;
    if (pm.isOpen()) {
      pm.close();
    } else {
      pm.open();
    }
  }

  async function openPhotoModeNow() {
    if (!ready || !plazaScene) return;
    const pm = await ensurePhotoMode();
    pm?.open();
  }

  async function startFireworksShow(durationSec = 18) {
    if (!ready || !plazaScene) return;
    const fw = await ensureFireworks();
    fw?.startShow(durationSec);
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
    spatialAudio?.setDroneWind?.(0);
    urretxuMapOpen = true;
    urretxuMap.show();
    urretxuMap.setLoadState({ ready: true, progress: 100, label: 'Prest' });
    if (ready && introFlyIn && activeSceneId) {
      const cfg = SCENE_CONFIGS[activeSceneId] || SCENE_CONFIGS['iparragirre-plaza'];
      introFlyIn.prime(metadata?.spawn || cfg.fallbackSpawn);
    }
    syncModalState();
  }

  // ============================================================================
  // 3. Core 3D Engine Loader (dynamically imported after 2D map paints)
  // ============================================================================
  function ensureCoreEngine() {
    if (coreEnginePromise) return coreEnginePromise;

    coreEnginePromise = (async () => {
      const [
        { createPlazaScene },
        { WalkController },
        { createIntroFlyIn },
        { findNearestBench },
        { createMinimalWorldUi },
        { createHUD },
        { getSharedDracoLoader },
      ] = await Promise.all([
        import('./scene/plazaScene.js'),
        import('./player/walkController.js'),
        import('./gameplay/introFlyIn.js'),
        import('./gameplay/benchSeats.js'),
        import('./ui/minimalWorldUi.js'),
        import('./ui/hud.js'),
        import('./utils/sharedDraco.js'),
      ]);

      // Pre-warm singleton Draco decoder worker pool while user browses the 2D map
      getSharedDracoLoader();
      findNearestBenchFn = findNearestBench;

      hud = createHUD(hudRoot, {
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
          openPhotoModeNow();
        },
        onStartFireworks: () => {
          startFireworksShow(18);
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
        onToggleTouch: async () => {
          const tc = await ensureTouchControls();
          if (!tc) return;
          const next = tc.toggle();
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

      minimalWorldUi = createMinimalWorldUi(hudRoot, {
        onOpenMap: () => openUrretxuMap(),
        onSitToggle: () => toggleBenchSit(),
      });

      plazaScene = createPlazaScene({
        canvas,
        onProgress: (pct) => {
          if (bootPreloading) return;
          const mapped = 15 + Math.round(Math.max(0, Math.min(100, pct)) * 0.72);
          setLoadProgress(mapped, `${activeLoadingLabel} deskargatzen (${Math.round(pct)}%)…`, false);
        },
      });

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

      // Only load touch controls on actual touch/mobile devices (zero desktop cost)
      if (isTouchDevice()) {
        ensureTouchControls();
      } else {
        hud.setTouchEnabled(false);
      }

      controller.onLockChange((locked) => {
        hud.setLocked(locked);
      });

      controller.onViewModeChange((mode) => {
        hud.setViewMode(mode);
        touchControls?.setViewMode(mode);
        hud.showToast(mode === 'third' ? 'Ikuspegia: 3. Pertsona' : 'Ikuspegia: 1. Pertsona');
      });

      // Click on canvas without dragging enters Pointer Lock on desktop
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
            touchControls?.isEnabled() ||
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

      // Global keyboard shortcuts for landmarks (1-9), lighting (L), lens (Z), audio (M/K), photo (P), drone (B), weather (G), bench (F), reset (R)
      window.addEventListener('keydown', (e) => {
        if (
          introFlyIn?.isActive() &&
          introFlyIn.getProgress() > 0.72 &&
          ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space'].includes(e.code)
        ) {
          introFlyIn.finish();
          return;
        }
        if (
          !ready ||
          e.repeat ||
          urretxuMapOpen ||
          poiModalOpen ||
          introFlyIn?.isActive() ||
          isEditableTarget(e.target)
        ) {
          return;
        }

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
          togglePhotoMode();
          return;
        }

        if (e.code === 'KeyB') {
          toggleDrone();
          return;
        }

        if (e.code === 'KeyG') {
          const current = weatherAtmosphere ? weatherAtmosphere.getWeather() : currentWeather;
          const next = WEATHER_ORDER[(WEATHER_ORDER.indexOf(current) + 1) % WEATHER_ORDER.length];
          applyWeather(next, true);
          return;
        }

        if (e.code === 'KeyF') {
          toggleBenchSit();
          return;
        }

        if (e.code === 'KeyR') {
          const cfg = SCENE_CONFIGS[activeSceneId] || SCENE_CONFIGS['iparragirre-plaza'];
          controller?.spawn?.(metadata?.spawn || cfg.fallbackSpawn);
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

      window.addEventListener(
        'resize',
        () => {
          plazaScene?.resize();
        },
        { passive: true }
      );

      syncModalState();
    })().catch((err) => {
      coreEnginePromise = null;
      throw err;
    });

    return coreEnginePromise;
  }

  // ============================================================================
  // 4. Deferred Ambient, Life, Weather, Night, Audio & POI Subsystems
  //    Loaded asynchronously AFTER the chosen plaza GLB + first 3D frame render!
  // ============================================================================
  function ensureDeferredSubsystems() {
    if (deferredSubsystemsPromise) return deferredSubsystemsPromise;
    if (!plazaScene || !loadedRoot) return Promise.resolve();

    deferredSubsystemsPromise = (async () => {
      const [
        { createVoxelPigeons },
        { createVoxelNpcs },
        { createPlazaPets },
        { createPlazaLivingDetails },
        { createInfoPoints },
        { createSpatialAudio },
        { createWeatherAtmosphere },
        { createWeatherParticles },
        { createNightMagicVfx },
        { createNightWindows },
      ] = await Promise.all([
        import('./life/voxelPigeons.js'),
        import('./life/voxelNpcs.js'),
        import('./life/plazaPets.js'),
        import('./life/plazaLivingDetails.js'),
        import('./poi/infoPoints.js'),
        import('./audio/spatialAudio.js'),
        import('./weather/weatherAtmosphere.js'),
        import('./weather/weatherParticles.js'),
        import('./night/nightMagicVfx.js'),
        import('./night/nightWindows.js'),
      ]);

      createNightWindowsFn = createNightWindows;
      const root = loadedRoot;
      const mobile = isMobileDevice();

      spatialAudio = createSpatialAudio({ scene: plazaScene.scene, camera: plazaScene.camera });
      spatialAudio.setRoot?.(root);
      spatialAudio.setLocationPreset?.(activeSceneId || 'iparragirre-plaza');
      spatialAudio.setTimeOfDay?.(currentTimeOfDay);
      spatialAudio.setWeather?.(currentWeather);
      hud?.setMusicEnabled?.(true);
      if (pendingAudioUnlock) {
        tryUnlockAudio();
      }

      infoPoints = createInfoPoints({
        scene: plazaScene.scene,
        hudRoot,
        onOpenChange: (isOpen) => {
          poiModalOpen = Boolean(isOpen);
          if (poiModalOpen && controller?.isLocked()) {
            controller.unlockPointer();
          }
          syncModalState();
        },
        onProximityChange: (poi) => {
          touchControls?.setNearbyPoi?.(poi);
        },
      });
      infoPoints.setTimeOfDay?.(currentTimeOfDay);

      voxelPigeons = createVoxelPigeons({
        scene: plazaScene.scene,
        onTakeoff: (pos, intensity) => spatialAudio?.playPigeonTakeoff?.(pos, intensity),
        onCoo: (pos) => spatialAudio?.playPigeonCoo?.(pos),
      });
      voxelNpcs = createVoxelNpcs({ scene: plazaScene.scene, camera: plazaScene.camera, hudRoot });
      plazaLivingDetails = createPlazaLivingDetails({
        scene: plazaScene.scene,
        root,
        isMobile: mobile,
      });
      plazaPets = createPlazaPets({ scene: plazaScene.scene });
      weatherParticles = createWeatherParticles({ scene: plazaScene.scene, isMobile: mobile });
      weatherAtmosphere = createWeatherAtmosphere({
        scene: plazaScene.scene,
        root,
        getClearFog: plazaScene.getVisualPreset,
      });
      nightMagicVfx = createNightMagicVfx({ scene: plazaScene.scene });
      nightWindows = createNightWindows({ root });

      // Sync deferred subsystems to the active scene, lighting & weather
      applyLocationExtrasVisibility(activeSceneId || 'iparragirre-plaza');
      nightWindows?.update?.(2.0, { timeOfDay: currentTimeOfDay });
      weatherParticles?.setWeather?.(currentWeather);
      weatherAtmosphere?.setWeather?.(currentWeather);
      if (photoModeOpen) {
        voxelNpcs?.setHidden?.(true);
      }
    })().catch((err) => {
      deferredSubsystemsPromise = null;
      console.error('[PlazaWalkthrough] Error loading deferred subsystems:', err);
    });

    return deferredSubsystemsPromise;
  }

  // ============================================================================
  // 5. Instant Cached Plaza Switching & On-Demand Fallback Loader
  // ============================================================================
  async function loadOrSwitchScene(sceneId) {
    const targetId = SCENE_CONFIGS[sceneId] ? sceneId : 'iparragirre-plaza';
    if (targetId === activeSceneId && ready) {
      return;
    }

    const cfg = SCENE_CONFIGS[targetId];
    const isFirstLoad = !ready;
    const isPreloaded = Boolean(plazaScene?.isScenePreloaded?.(targetId));
    activeLoadingLabel = cfg.label;
    if (!isPreloaded && !bootPreloading) {
      setLoadProgress(10, `${cfg.label} kargatzen…`, false);
    }

    // Fetch metadata JSON (cached if prefetched) and attach cached plaza (or load on demand)
    const nextMeta = await fetchSceneMetadata(targetId);
    if (!isPreloaded && !bootPreloading) {
      setLoadProgress(15, `${cfg.label} deskargatzen…`, false);
    }
    const { root } = await plazaScene.loadPlaza(cfg.glbUrl, nextMeta, targetId);

    metadata = nextMeta;
    activeSceneId = targetId;
    loadedRoot = root;

    if (controller.getIsSitting?.()) {
      controller.exitSit();
    }

    if (!isPreloaded) {
      if (!bootPreloading) {
        setLoadProgress(90, 'Plazaren talkak prestatzen…', false);
      }
      await new Promise((r) => requestAnimationFrame(r));
    }
    controller.buildCollider(root, metadata, targetId);

    if (!isPreloaded && !bootPreloading) {
      setLoadProgress(97, 'Ibilaldia prestatzen…', false);
    }
    if (isFirstLoad) {
      applyLens('0.5x', false);
    }
    const spawnCfg = metadata?.spawn || cfg.fallbackSpawn;
    controller.spawn(spawnCfg);

    // Sync already-loaded deferred subsystems if switching scenes later
    spatialAudio?.setRoot?.(root);
    if (createNightWindowsFn) {
      nightWindows?.dispose?.();
      nightWindows = createNightWindowsFn({ root });
    }
    applyLocationExtrasVisibility(targetId);

    // Sync unified 360° sky, lighting, shadow map & compile shaders BEFORE revealing canvas
    const targetTime = isFirstLoad ? DEFAULT_TIME_OF_DAY : plazaScene.getTimeOfDay();
    applyTimeOfDay(targetTime, false, true);
    if (isFirstLoad) {
      applyWeather(currentWeather, false);
    }
    nightWindows?.update?.(2.0, { timeOfDay: targetTime });
    plazaScene.renderer.shadowMap.needsUpdate = true;
    if (!compiledScenes.has(targetId)) {
      plazaScene.renderer.compile(plazaScene.scene, plazaScene.camera);
      compiledScenes.add(targetId);
    }

    const initialMode = controller.getState().viewMode;
    hud?.setViewMode?.(initialMode);
    touchControls?.setViewMode?.(initialMode);

    introFlyIn.prime(spawnCfg);
    plazaScene.resize();
    plazaScene.render();
    if (!introWarmedUp) {
      introFlyIn.warmUp(plazaScene.renderer, plazaScene.scene, plazaScene.camera);
      introWarmedUp = true;
    }

    ready = true;
    if (window.__PLAZA_APP__) {
      window.__PLAZA_APP__.metadata = metadata;
    }
    if (!bootPreloading) {
      hud?.setLoadingProgress?.(100, 'Plaza prest dago');
      hud?.setReady?.(metadata);
      urretxuMap.setLoadState({ ready: true, progress: 100, label: 'Plaza prest dago' });
    }
  }

  async function enterLocation(pin) {
    if (!pin?.available || switchingScene || bootPreloading) return;

    const targetSceneId = SCENE_CONFIGS[pin.sceneId] ? pin.sceneId : 'iparragirre-plaza';
    spatialAudio?.setLocationPreset?.(targetSceneId);

    // Invoke synchronously inside the user gesture for reliable mobile Web Audio unlock
    const unlockPromise = tryUnlockAudio();
    switchingScene = true;

    const cfg = SCENE_CONFIGS[targetSceneId];

    try {
      const alreadyPreloaded = Boolean(plazaScene?.isScenePreloaded?.(targetSceneId));
      if (!alreadyPreloaded) {
        setLoadProgress(5, `${cfg.label} abiarazten…`, false);
      }
      await ensureCoreEngine();

      // Keep all Liquid Glass HUD chrome completely hidden
      hud?.setChromeHidden?.(true);
      hud?.dismissIntro?.();
      minimalWorldUi?.hide?.();

      if (controller?.isLocked()) {
        controller.unlockPointer();
      }

      let switched = false;
      if (targetSceneId !== activeSceneId || !ready) {
        await loadOrSwitchScene(targetSceneId);
        switched = true;
      }

      // Prime and render frame 0 of the TARGET plaza while the 2D Urretxu map is still opaque
      const spawnCfg = metadata?.spawn || cfg.fallbackSpawn;
      if (!switched) {
        introFlyIn?.prime?.(spawnCfg);
        if (plazaScene) {
          plazaScene.render();
        }
      }

      startAnimationLoop();

      // Smoothly dive and fade out the 2D map revealing the already-rendered target plaza frame 0
      if (urretxuMap?.playDiveAndHide) {
        await urretxuMap.playDiveAndHide(targetSceneId);
      } else {
        urretxuMap?.hide();
      }

      introFlyIn?.start(spawnCfg);
      urretxuMapOpen = false;
      syncModalState();

      // Load ambient life, weather, night VFX, audio & POIs asynchronously AFTER first 3D frame is visible
      requestAnimationFrame(() => {
        ensureDeferredSubsystems();
      });
    } catch (err) {
      console.error('[PlazaWalkthrough] Error loading plaza:', err);
      urretxuMap?.cancelEntering?.();
      urretxuMap?.setLoadState({ ready: true, progress: 100, label: 'Prest' });
      hud?.showToast?.('Errorea plaza kargatzean');
    } finally {
      switchingScene = false;
      await unlockPromise;
    }
  }

  // ============================================================================
  // 6. Main 3D Animation Loop (started once first plaza is ready)
  // ============================================================================
  function startAnimationLoop() {
    if (loopStarted || !plazaScene || !controller) return;
    loopStarted = true;

    let lastTime = performance.now();
    let fpsFrames = 0;
    let fpsAccum = 0;
    let currentFps = 60;
    const framePlayerPos = { x: 0, y: 0, z: 0 };
    const frameContext = {
      playerPos: framePlayerPos,
      camera: plazaScene.camera,
      timeOfDay: currentTimeOfDay,
      weather: currentWeather,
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
        introFlyIn.update(dt);
      } else if (droneCamera && droneCamera.isActive()) {
        droneCamera.update(dt);
      } else {
        controller.update(dt);
      }

      const introStillActive = Boolean(introFlyIn && introFlyIn.isActive());
      const state = controller.getState();
      framePlayerPos.x = state.x;
      framePlayerPos.y = state.y;
      framePlayerPos.z = state.z;
      frameContext.camera = plazaScene.camera;
      frameContext.timeOfDay = plazaScene.getTimeOfDay();
      frameContext.weather = weatherAtmosphere ? weatherAtmosphere.getWeather() : currentWeather;
      frameContext.isRunning = state.speed > 4.2;

      plazaScene.update(dt);
      nightWindows?.update(dt, frameContext);
      spatialAudio?.update(dt, frameContext);

      if (introStillActive) {
        // Dedicate remaining frame budget to the 60 FPS drone dive and GPU motion blur
        introFlyIn.renderFrame(plazaScene.renderer, plazaScene.scene, plazaScene.camera);
        return;
      }

      // Contextual Swiss bench prompt (`F · ESERI` / `ALTXATU`)
      const isSittingNow = Boolean(controller.getIsSitting?.());
      const nearBench = isSittingNow
        ? true
        : Boolean(findNearestBenchFn?.(state.x, state.z, 2.25, activeSceneId || 'iparragirre-plaza'));
      minimalWorldUi?.setBenchPrompt({ visible: nearBench, sitting: isSittingNow });

      voxelPigeons?.update(dt, frameContext);
      voxelNpcs?.update(dt, frameContext);
      plazaLivingDetails?.update(dt, frameContext);
      plazaPets?.update(dt, frameContext);
      if (activeSceneId !== 'santa-barbara') {
        infoPoints?.update(dt, state);
      }

      // Skip particle simulation when weather has no precipitation
      if (frameContext.weather !== 'clear' && frameContext.weather !== 'fog') {
        weatherParticles?.update(dt, frameContext);
      }
      // Update atmosphere materials/fog only during active weather or clear-settle window
      if (frameContext.weather !== 'clear' || weatherSettlingTimer > 0) {
        if (frameContext.weather === 'clear') {
          weatherSettlingTimer = Math.max(0, weatherSettlingTimer - dt);
        }
        weatherAtmosphere?.update(dt, frameContext);
      }
      // Skip night VFX updates in daytime once hidden
      if (frameContext.timeOfDay !== 'day' || nightMagicVfx?.group?.visible) {
        nightMagicVfx?.update(dt, frameContext);
      }
      if (fireworks?.isActive()) {
        fireworks.update(dt);
      }

      plazaScene.render();
      hud?.updatePlayerState?.(state, currentFps);
    }

    requestAnimationFrame(animate);
  }

  // Expose read-only diagnostic handle for QA inspection
  window.__PLAZA_APP__ = {
    getState: () => controller?.getState?.() ?? null,
    getTimeOfDay: () => plazaScene?.getTimeOfDay?.() ?? currentTimeOfDay,
    setTimeOfDay: (m) => applyTimeOfDay(m, false),
    getWeather: () => (weatherAtmosphere ? weatherAtmosphere.getWeather() : currentWeather),
    setWeather: (w) => applyWeather(w, false),
    setMuted: (muted) => {
      if (!spatialAudio) return;
      const next = Boolean(muted);
      spatialAudio.setMuted(next);
      hud?.setMuted?.(next);
    },
    toggleDrone: () => toggleDrone(),
    openPhotoMode: () => openPhotoModeNow(),
    openUrretxuMap: () => openUrretxuMap(),
    isUrretxuMapOpen: () => Boolean(urretxuMap?.isVisible()),
    getActiveSceneId: () => activeSceneId,
    enterLocationBySceneId: (sceneId) => enterLocation({ available: true, sceneId }),
    startFireworks: (durationSec = 18) => startFireworksShow(durationSec),
    getLens: () => plazaScene?.getLens?.() ?? '0.5x',
    setLens: (l) => applyLens(l, false),
    getCurrentDpr: () => plazaScene?.getCurrentDpr?.() ?? 1,
    setViewMode: (m) => controller?.setViewMode?.(m),
    teleport: (id) => teleportById(id),
    openInfo: (id) => (id ? infoPoints?.openById?.(id) : infoPoints?.openActivePoint?.()),
    closeInfo: () => infoPoints?.closeModal?.(),
    getActivePoi: () => infoPoints?.getActivePoint?.() ?? null,
    setTouchEnabled: async (en) => {
      if (en) {
        const tc = await ensureTouchControls();
        tc?.setEnabled(true);
        hud?.setTouchEnabled?.(Boolean(tc?.isEnabled()));
      } else if (touchControls) {
        touchControls.setEnabled(false);
        hud?.setTouchEnabled?.(false);
      }
    },
    metadata,
  };

  async function fetchGlbBufferWithProgress(url, expectedBytes, onChunkProgress) {
    const resp = await fetch(url);
    if (!resp.ok) {
      throw new Error(`Ezin izan da ${url} deskargatu (HTTP ${resp.status})`);
    }
    const headerLen = Number(resp.headers?.get('content-length'));
    const total = Number.isFinite(headerLen) && headerLen > 0 ? headerLen : expectedBytes;

    if (!resp.body || typeof resp.body.getReader !== 'function') {
      const buf = await resp.arrayBuffer();
      onChunkProgress(buf.byteLength, buf.byteLength, true);
      return buf;
    }

    const reader = resp.body.getReader();
    const chunks = [];
    let received = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        chunks.push(value);
        received += value.byteLength;
        onChunkProgress(received, Math.max(total, received), false);
      }
    }

    const merged = new Uint8Array(received);
    let offset = 0;
    for (let i = 0; i < chunks.length; i++) {
      merged.set(chunks[i], offset);
      offset += chunks[i].byteLength;
    }
    onChunkProgress(received, received, true);
    return merged.buffer;
  }

  // ============================================================================
  // 7. Upfront Boot Preloader: All 4 Plazas (GLB + BVH + Shaders + Subsystems)
  // ============================================================================
  async function preloadAllLocations() {
    try {
      // Phase 1 (0% -> 8%): Core 3D engine + all 4 scene metadata JSONs in parallel
      preloader.setProgress(2, '3D motorra eta datuak abiarazten…');
      await Promise.all([
        ensureCoreEngine(),
        ...PRELOAD_ORDER.map((id) =>
          fetchSceneMetadata(id).catch((err) => {
            console.warn(`[PlazaWalkthrough] Metadata preload warning (${id}):`, err);
            return null;
          })
        ),
      ]);
      preloader.setProgress(8, 'Lau plazen 3D ereduak deskargatzen…');

      // Phase 2 (8% -> 62%): Stream-download all 4 GLB ArrayBuffers in parallel
      const totalExpectedBytes = PRELOAD_ORDER.reduce(
        (sum, id) => sum + (EXPECTED_GLB_BYTES[id] || 4000000),
        0
      );
      const sceneFrac = Object.fromEntries(PRELOAD_ORDER.map((id) => [id, 0]));
      const glbBuffers = new Map();

      const updatePhase2 = () => {
        let weighted = 0;
        for (const id of PRELOAD_ORDER) {
          const w = (EXPECTED_GLB_BYTES[id] || 4000000) / totalExpectedBytes;
          weighted += sceneFrac[id] * w;
        }
        preloader.setProgress(8 + weighted * 54, 'Lau plazen 3D ereduak deskargatzen…');
      };

      await Promise.all(
        PRELOAD_ORDER.map(async (sceneId) => {
          const cfg = SCENE_CONFIGS[sceneId];
          const expected = EXPECTED_GLB_BYTES[sceneId] || 4000000;
          preloader.setPlazaState(sceneId, 'downloading', 0);
          try {
            const buffer = await fetchGlbBufferWithProgress(
              cfg.glbUrl,
              expected,
              (received, total, isDone) => {
                const frac = isDone ? 1 : Math.min(0.99, received / Math.max(total, 1));
                if (frac > sceneFrac[sceneId]) {
                  sceneFrac[sceneId] = frac;
                }
                preloader.setPlazaState(
                  sceneId,
                  'downloading',
                  Math.round(sceneFrac[sceneId] * 100)
                );
                updatePhase2();
              }
            );
            glbBuffers.set(sceneId, buffer);
            sceneFrac[sceneId] = 1;
            preloader.setPlazaState(sceneId, 'downloading', 100);
            updatePhase2();
          } catch (err) {
            console.warn(`[PlazaWalkthrough] GLB preload warning (${sceneId}):`, err);
            sceneFrac[sceneId] = 1;
            preloader.setPlazaState(sceneId, 'error', 'ONDOREN');
            updatePhase2();
          }
        })
      );

      // Phase 3 (62% -> 88%): Sequentially parse GLB + prebuild BVH collider per plaza
      const sceneCount = PRELOAD_ORDER.length;
      for (let i = 0; i < sceneCount; i++) {
        const sceneId = PRELOAD_ORDER[i];
        const cfg = SCENE_CONFIGS[sceneId];
        const buffer = glbBuffers.get(sceneId) || null;
        glbBuffers.delete(sceneId);

        const basePct = 62 + (i / sceneCount) * 26;
        const endPct = 62 + ((i + 1) / sceneCount) * 26;

        if (!buffer) {
          preloader.setProgress(endPct, `${cfg.label} eskaerapean kargatuko da…`);
          continue;
        }

        try {
          const meta =
            metadataCache.get(sceneId) ||
            (await fetchSceneMetadata(sceneId).catch(() => null));
          preloader.setPlazaState(sceneId, 'building', 'DEKODETZEN…');
          preloader.setProgress(basePct + 1.5, `${cfg.label} geometria prestatzen…`);

          const { root } = await plazaScene.preloadPlaza(cfg.glbUrl, meta, sceneId, buffer);
          await new Promise((r) => requestAnimationFrame(r));

          preloader.setPlazaState(sceneId, 'building', 'TALKAK (BVH)…');
          preloader.setProgress((basePct + endPct) * 0.5 + 1.5, `${cfg.label} talkak eraikitzen…`);
          controller.prebuildCollider(sceneId, root, meta);

          preloader.setPlazaState(sceneId, 'ready');
          preloader.setProgress(endPct, `${cfg.label} prest`);
          await new Promise((r) => requestAnimationFrame(r));
        } catch (err) {
          console.warn(`[PlazaWalkthrough] Scene preload parse/BVH warning (${sceneId}):`, err);
          preloader.setPlazaState(sceneId, 'error', 'ONDOREN');
        }
      }

      // Phase 4 (88% -> 100%): Pre-warm shaders/IBL, attach Iparragirre + deferred subsystems
      preloader.setProgress(88, 'Soinu espaziala eta shaderrak prestatzen…');
      if (plazaScene && controller) {
        const secondaryIds = PRELOAD_ORDER.filter(
          (id) => id !== 'iparragirre-plaza' && plazaScene.isScenePreloaded(id)
        );
        for (let idx = 0; idx < secondaryIds.length; idx++) {
          const id = secondaryIds[idx];
          const cfg = SCENE_CONFIGS[id];
          const meta = metadataCache.get(id) || null;
          await plazaScene.loadPlaza(cfg.glbUrl, meta, id);
          if (!compiledScenes.has(id)) {
            plazaScene.renderer.compile(plazaScene.scene, plazaScene.camera);
            compiledScenes.add(id);
          }
          preloader.setProgress(89 + ((idx + 1) / Math.max(1, secondaryIds.length)) * 5);
          await new Promise((r) => requestAnimationFrame(r));
        }

        const primaryId = plazaScene.isScenePreloaded('iparragirre-plaza')
          ? 'iparragirre-plaza'
          : PRELOAD_ORDER.find((id) => plazaScene.isScenePreloaded(id)) || null;

        if (primaryId) {
          await loadOrSwitchScene(primaryId);
          preloader.setProgress(96, 'Usoak, audio espaziala eta xehetasunak abiarazten…');
          await ensureDeferredSubsystems();
          await new Promise((r) => requestAnimationFrame(r));
          plazaScene.renderer.compile(plazaScene.scene, plazaScene.camera);
          compiledScenes.add(primaryId);
        }
      }
    } catch (err) {
      console.warn('[PlazaWalkthrough] Boot preload warning:', err);
    } finally {
      bootPreloading = false;
      preloader.setProgress(100, 'Urretxu 3D prest dago');
      urretxuMap.setLoadState({ ready: true, progress: 100, label: 'Prest' });
      if (ready) {
        hud?.setLoadingProgress?.(100, 'Plaza prest dago');
        hud?.setReady?.(metadata);
      }
      await new Promise((r) => requestAnimationFrame(r));
      await preloader.dismiss();
    }
  }

  preloadAllLocations();
}

bootstrap();
