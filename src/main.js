import { createUrretxuMap } from './map/urretxuMap.js';
import { createPreloader } from './ui/preloader.js';
import { isMobileDevice } from './utils/device.js';
import { DEFAULT_TIME_OF_DAY } from './scene/lighting/defaults.js';
import { isPerfPanelRequested } from './utils/perfPanel.js';
import { createNightWindows } from './night/nightWindows.js';

const TIME_LABELS = {
  day: 'Eguna',
  sunset: 'Ilunabarra',
  night: 'Gaua',
};

const LENS_LABELS = {
  '0.5x': '0.5× (13 mm Ultra Zabala)',
  '1x': '1× (24 mm Arrunta)',
  '2x': '2× (48 mm Tele)',
  '3x': '3× (77 mm Tele Optikoa)',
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
];

const EXPECTED_GLB_BYTES = {
  'iparragirre-plaza': 24488000,
  'pagoeta-plaza': 24499000,
  'gernikako-arbola-plaza': 22880000,
};

const SCENE_CONFIGS = {
  'iparragirre-plaza': {
    metaUrl: './models/plaza_metadata.json',
    glbUrl: './models/plaza.glb?v=2',
    label: 'Iparragirre Plaza',
    fallbackSpawn: { position: [-3.2, 1.7, 9.5], lookAt: [1.5, 4.2, -4.5] },
  },
  'pagoeta-plaza': {
    metaUrl: './models/pagoeta_metadata.json?v=3',
    glbUrl: './models/pagoeta_plaza.glb?v=3',
    label: 'Pagoeta Plaza',
    fallbackSpawn: { position: [-2.0, 1.7, 9.8], lookAt: [1.5, 5.5, -4.0] },
  },
  'gernikako-arbola-plaza': {
    metaUrl: './models/gernikako_arbola_metadata.json?v=8',
    glbUrl: './models/gernikako_arbola.glb?v=8',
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
  let switchGenerationId = 0;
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
  let createNightWindowsFn = createNightWindows;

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
    const isCustomIsolated = sceneId === 'gernikako-arbola-plaza';

    spatialAudio?.setLocationPreset?.(sceneId);

    if (voxelPigeons?.group) voxelPigeons.group.visible = true;
    voxelPigeons?.setLocationPreset?.(sceneId, loadedRoot);

    infoPoints?.setLocationPreset?.(sceneId);
    infoPoints?.setHidden?.(false);

    plazaLivingDetails?.attachRoot?.(loadedRoot);
    plazaLivingDetails?.setLocationPreset?.(sceneId);

    if (isCustomIsolated) {
      // Hide Iparragirre/Pagoeta-specific NPCs, pets & fountain/leaves clutter so they don't clip into custom geometry
      voxelNpcs?.setHidden?.(true);
      if (plazaPets?.group) plazaPets.group.visible = false;
      if (plazaLivingDetails?.group) plazaLivingDetails.group.visible = false;
      return;
    }
    voxelNpcs?.setLocationPreset?.(sceneId);
    voxelNpcs?.setHidden?.(photoModeOpen);
    plazaPets?.setLocationPreset?.(sceneId);
    if (plazaPets?.group) plazaPets.group.visible = true;
    if (plazaLivingDetails?.group) plazaLivingDetails.group.visible = true;
  }

  function applyTimeOfDay(mode, showNotification = true, immediate = false) {
    currentTimeOfDay = TIME_ORDER.includes(mode) ? mode : DEFAULT_TIME_OF_DAY;
    if (!plazaScene) return;
    plazaScene.setTimeOfDay(currentTimeOfDay, immediate);
    const ts = plazaScene.getTimeState?.();
    if (ts) {
      minimalWorldUi?.setTimeState?.(ts);
      hud?.setTimeHourState?.(ts);
    }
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

  function applyTimeHour(hour, immediate = false) {
    if (!plazaScene) return;
    plazaScene.setTimeHour(hour, { live: false, immediate });
    const ts = plazaScene.getTimeState();
    currentTimeOfDay = ts.categoricalMode;
    minimalWorldUi?.setTimeState?.(ts);
    hud?.setTimeHourState?.(ts);
    hud?.setTimeOfDay?.(currentTimeOfDay);
    infoPoints?.setTimeOfDay?.(currentTimeOfDay);
    spatialAudio?.setTimeOfDay?.(currentTimeOfDay);
  }

  function applyTimeLive(showNotification = true, immediate = false) {
    if (!plazaScene) return;
    plazaScene.setTimeLive(true, immediate);
    const ts = plazaScene.getTimeState();
    currentTimeOfDay = ts.categoricalMode;
    minimalWorldUi?.setTimeState?.(ts);
    hud?.setTimeHourState?.(ts);
    hud?.setTimeOfDay?.(currentTimeOfDay);
    infoPoints?.setTimeOfDay?.(currentTimeOfDay);
    spatialAudio?.setTimeOfDay?.(currentTimeOfDay);
    if (showNotification) {
      hud?.showToast?.(`Urretxuko zuzeneko ordua (${ts.formatted})`);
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
    minimalWorldUi?.setWeather?.(normalized);
    if (showNotification) {
      hud?.showToast?.(`Eguraldia: ${WEATHER_LABELS[normalized] || normalized}`);
    }
  }

  function applyLens(lens, showNotification = true) {
    if (!plazaScene) return;
    const normalized = ['0.5x', '1x', '2x', '3x'].includes(lens) ? lens : '0.5x';
    plazaScene.setLens(normalized);
    if (controller) {
      controller.setLensMode(normalized);
    }
    hud?.setLens?.(normalized);
    minimalWorldUi?.setLens?.(normalized);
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
            onWave: () => controller.triggerWave(),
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
              voxelNpcs?.setHidden?.(photoModeOpen || activeSceneId === 'gernikako-arbola-plaza');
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
        onSetTimeHour: (hour) => {
          applyTimeHour(hour, false);
        },
        onSetTimeLive: () => {
          applyTimeLive(true, false);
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
          const order = ['0.5x', '1x', '2x', '3x'];
          const cur = plazaScene.getLens();
          const next = order[(order.indexOf(cur) + 1) % order.length];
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
        onSetTimeHour: (h) => applyTimeHour(h, false),
        onSetTimeLive: () => applyTimeLive(true, false),
        onSetLens: (l) => applyLens(l, true),
        onSetWeather: (w) => applyWeather(w, true),
      });

      plazaScene = createPlazaScene({
        canvas,
        onProgress: (pct) => {
          if (bootPreloading || !switchingScene) return;
          const mapped = 12 + Math.round(Math.max(0, Math.min(100, pct)) * 0.76);
          setLoadProgress(mapped, `${activeLoadingLabel} deskargatzen (${Math.round(pct)}%)…`, false);
        },
        onEvictScene: (evictedId) => {
          controller?.evictColliderCache?.(evictedId);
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
        onBlurKinematics: (kine) => plazaScene.setFpvMotionBlur?.(kine),
        onRenderFrame: () => plazaScene.render(),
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
          const order = ['0.5x', '1x', '2x', '3x'];
          const cur = plazaScene.getLens();
          const next = order[(order.indexOf(cur) + 1) % order.length];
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
      ]);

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
      if (!nightWindows && root) {
        nightWindows = createNightWindowsFn({ root, sceneId: activeSceneId });
      }

      // Sync deferred subsystems to the active scene, lighting & weather
      applyLocationExtrasVisibility(activeSceneId || 'iparragirre-plaza');
      plazaScene.rebuildGtaoExclusions?.();
      nightWindows?.update?.(2.0, { timeOfDay: currentTimeOfDay });
      weatherParticles?.setWeather?.(currentWeather);
      weatherAtmosphere?.setWeather?.(currentWeather);
      if (photoModeOpen) {
        voxelNpcs?.setHidden?.(true);
      }
      await plazaScene.compileSceneAsync?.().catch(() => null);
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
    const genId = ++switchGenerationId;

    const cfg = SCENE_CONFIGS[targetId];
    const isFirstLoad = !ready;
    const isPreloaded = Boolean(plazaScene?.isScenePreloaded?.(targetId));
    activeLoadingLabel = cfg.label;
    if (!isPreloaded && !bootPreloading) {
      setLoadProgress(10, `${cfg.label} kargatzen…`, false);
    }

    // Fetch metadata JSON (cached if prefetched) and attach cached plaza (or load on demand)
    const nextMeta = await fetchSceneMetadata(targetId);
    if (genId !== switchGenerationId) return;
    if (!isPreloaded && !bootPreloading) {
      setLoadProgress(12, `${cfg.label} deskargatzen…`, false);
    }
    const expectedBytes = EXPECTED_GLB_BYTES[targetId] || 14000000;
    const { root } = await plazaScene.loadPlaza(cfg.glbUrl, nextMeta, targetId, { expectedBytes });
    if (genId !== switchGenerationId) return;

    metadata = nextMeta;
    activeSceneId = targetId;
    loadedRoot = root;

    if (controller.getIsSitting?.()) {
      controller.exitSit();
    }

    if (!isPreloaded && !bootPreloading) {
      setLoadProgress(88, 'Plazaren talkak eta xehetasunak prestatzen…', false);
    }

    // Run BVH physics worker without blocking entry on optional NPC/pet/pigeon GLBs
    await controller.buildColliderAsync(root, metadata, targetId);
    if (genId !== switchGenerationId) return;

    if (!isPreloaded && !bootPreloading) {
      setLoadProgress(95, 'Ibilaldia eta itzalak prestatzen…', false);
    }
    if (isFirstLoad) {
      applyLens('0.5x', false);
    }
    const spawnCfg = metadata?.spawn || cfg.fallbackSpawn;
    controller.spawn(spawnCfg);

    // Sync already-loaded deferred subsystems if switching scenes later
    spatialAudio?.setRoot?.(root);
    weatherAtmosphere?.setRoot?.(root);
    if (createNightWindowsFn) {
      nightWindows?.dispose?.();
      nightWindows = createNightWindowsFn({ root, sceneId: targetId });
    }
    applyLocationExtrasVisibility(targetId);
    plazaScene.rebuildGtaoExclusions?.();

    // Sync unified 360° sky, lighting & weather BEFORE compiling shaders asynchronously
    if (isFirstLoad) {
      applyTimeLive(false, true);
      applyWeather(currentWeather, false);
    } else if (plazaScene.getTimeLive?.()) {
      applyTimeLive(false, true);
    } else {
      applyTimeHour(plazaScene.getTimeHour?.() ?? 18.25, true);
    }
    const targetTime = plazaScene.getTimeOfDay();
    nightWindows?.update?.(2.0, { timeOfDay: targetTime });
    plazaScene.renderer.shadowMap.needsUpdate = true;
    if (!compiledScenes.has(targetId)) {
      await plazaScene.compileSceneAsync();
      compiledScenes.add(targetId);
    }

    const initialMode = controller.getState().viewMode;
    hud?.setViewMode?.(initialMode);
    touchControls?.setViewMode?.(initialMode);

    introFlyIn.prime(spawnCfg, targetId);
    plazaScene.resize();
    plazaScene.render();
    if (!introWarmedUp) {
      introFlyIn.warmUp(plazaScene.renderer, plazaScene.scene, plazaScene.camera);
      introWarmedUp = true;
    }

    ready = true;
    if (!bootPreloading) {
      hud?.setLoadingProgress?.(100, 'Plaza prest dago');
      hud?.setReady?.(metadata);
      urretxuMap.setLoadState({ ready: true, progress: 100, label: 'Plaza prest dago' });
    }
  }

  let prefetchAbort = null;
  let prefetchSceneId = null;

  function stopOrDetachPrefetch(targetSceneId = null) {
    if (!prefetchAbort) return;
    if (targetSceneId && prefetchSceneId === targetSceneId) {
      // User picked the scene currently downloading in background: detach abort so
      // loadPlaza seamlessly attaches to the same in-flight request (zero duplicate fetch).
      prefetchAbort = null;
      prefetchSceneId = null;
      return;
    }
    prefetchAbort.abort();
    prefetchAbort = null;
    prefetchSceneId = null;
  }

  async function enterLocation(pin) {
    if (!pin?.available || switchingScene || bootPreloading) return;

    const targetSceneId = SCENE_CONFIGS[pin.sceneId] ? pin.sceneId : 'iparragirre-plaza';
    stopOrDetachPrefetch(targetSceneId);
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

      if (targetSceneId !== activeSceneId || !ready) {
        await loadOrSwitchScene(targetSceneId);
      }

      plazaScene?.rebuildGtaoExclusions?.();
      applyLocationExtrasVisibility(targetSceneId);

      // Prime and render frame 0 of the TARGET plaza while the 2D Urretxu map is still opaque
      const spawnCfg = metadata?.spawn || cfg.fallbackSpawn;
      introFlyIn?.prime?.(spawnCfg, targetSceneId);
      if (plazaScene) {
        plazaScene.render();
      }

      startAnimationLoop();

      // Smoothly dive and fade out the 2D map revealing the already-rendered target plaza frame 0
      if (urretxuMap?.playDiveAndHide) {
        await urretxuMap.playDiveAndHide(targetSceneId);
      } else {
        urretxuMap?.hide();
      }

      introFlyIn?.start(spawnCfg, targetSceneId);
      urretxuMapOpen = false;
      syncModalState();

      // Load ambient NPCs, pigeons, pets, audio & POIs asynchronously during aerial fly-in
      setTimeout(() => {
        ensureDeferredSubsystems().catch(() => null);
      }, 40);

      // After first scene settles cleanly on Desktop, silently pre-warm remaining scenes
      const maxResident = plazaScene?.getQualityProfile?.()?.maxResidentScenes ?? 1;
      if (maxResident > 1) {
        setTimeout(() => {
          if (!switchingScene) backgroundPrefetchRemaining(PRELOAD_ORDER);
        }, 2800);
      }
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
    let perfPanel = null;
    if (isPerfPanelRequested()) {
      import('./utils/perfPanel.js').then(({ createPerfPanel }) => {
        perfPanel = createPerfPanel(plazaScene.renderer);
        window.__PLAZA_APP__.getPerfStats = () => perfPanel.getStats();
      });
    }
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
      perfPanel?.begin(now);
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
      frameContext.isRunning = state.speed > 2.75;

      plazaScene.update(dt, {
        introFlight: introStillActive,
        isSheltered: Boolean(state.sheltered),
        pitch: state.pitch,
        isSirimiri: frameContext.weather === 'sirimiri',
        groundY: Math.max(0, state.y),
      });
      if (!introStillActive && plazaScene.getTimeLive?.()) {
        const ts = plazaScene.getTimeState?.();
        if (ts) {
          minimalWorldUi?.setTimeState?.(ts);
          hud?.setTimeHourState?.(ts);
        }
      }
      nightWindows?.update(dt, frameContext);
      spatialAudio?.update(dt, frameContext);

      // Keep pigeons, NPCs, pets, flags, fountain & weather running smoothly DURING FPV intro dive!
      voxelPigeons?.update(dt, frameContext);
      voxelNpcs?.update(dt, frameContext);
      plazaLivingDetails?.update(dt, frameContext);
      plazaPets?.update(dt, frameContext);
      if (frameContext.weather !== 'clear' && frameContext.weather !== 'fog') {
        weatherParticles?.update(dt, frameContext);
      }
      if (frameContext.weather !== 'clear' || weatherSettlingTimer > 0) {
        if (frameContext.weather === 'clear') {
          weatherSettlingTimer = Math.max(0, weatherSettlingTimer - dt);
        }
        weatherAtmosphere?.update(dt, frameContext);
      }
      if (frameContext.timeOfDay !== 'day' || nightMagicVfx?.group?.visible) {
        nightMagicVfx?.update(dt, frameContext);
      }

      if (introStillActive) {
        introFlyIn.renderFrame(plazaScene.renderer, plazaScene.scene, plazaScene.camera);
        perfPanel?.end();
        return;
      }

      // Contextual Swiss bench prompt (`F · ESERI` / `ALTXATU`)
      const isSittingNow = Boolean(controller.getIsSitting?.());
      const nearBench = isSittingNow
        ? true
        : Boolean(findNearestBenchFn?.(state.x, state.z, 2.25, activeSceneId || 'iparragirre-plaza'));
      minimalWorldUi?.setBenchPrompt({ visible: nearBench, sitting: isSittingNow });

      infoPoints?.update(dt, state);

      if (fireworks?.isActive()) {
        fireworks.update(dt);
      }

      plazaScene.render();
      perfPanel?.end();
      hud?.updatePlayerState?.(state, currentFps);
    }

    requestAnimationFrame(animate);
  }

  // Expose read-only diagnostic handle for QA inspection
  window.__PLAZA_APP__ = {
    getState: () => controller?.getState?.() ?? null,
    getTimeOfDay: () => plazaScene?.getTimeOfDay?.() ?? currentTimeOfDay,
    setTimeOfDay: (m) => applyTimeOfDay(m, false, true),
    getTimeHour: () => plazaScene?.getTimeHour?.() ?? 18.25,
    getTimeState: () => plazaScene?.getTimeState?.() ?? null,
    setTimeHour: (h, immediate = true) => applyTimeHour(h, immediate),
    setTimeLive: (immediate = true) => applyTimeLive(false, immediate),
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
    teleport: (id) => (id && typeof id === 'object' ? controller?.teleportTo?.(id) : teleportById(id)),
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
    setQualityProfile: (p) => plazaScene?.setQualityProfile?.(p),
    getQualityProfile: () => plazaScene?.getQualityProfile?.() ?? null,
    get metadata() {
      return metadata;
    },
  };

  async function fetchManifest() {
    try {
      const resp = await fetch('./models/manifest.json', { cache: 'no-cache' });
      if (!resp.ok) return null;
      return await resp.json();
    } catch {
      return null;
    }
  }

  function applyManifestToConfigs(manifest) {
    if (!manifest?.scenes) return;
    const profileId = plazaScene?.getQualityProfile?.()?.assetTier || (isTouchDevice() ? 'mobile' : 'ultra');
    for (const sceneId of Object.keys(SCENE_CONFIGS)) {
      const entry = manifest.scenes[sceneId];
      if (!entry) continue;
      const tier = entry.tiers?.[profileId] || entry.tiers?.high || entry.default;
      if (tier?.glbUrl) SCENE_CONFIGS[sceneId].glbUrl = tier.glbUrl;
      if (Number.isFinite(tier?.bytes)) EXPECTED_GLB_BYTES[sceneId] = tier.bytes;
      if (entry.metaUrl) SCENE_CONFIGS[sceneId].metaUrl = entry.metaUrl;
    }
  }

  // ============================================================================
  // 7. Fast Non-Blocking Boot (< 0.6s) + Abortable Deduplicated Prefetch
  // ============================================================================
  async function backgroundPrefetchRemaining(targetQueue = ['iparragirre-plaza']) {
    if (!plazaScene || !controller || switchingScene) return;

    for (const sceneId of targetQueue) {
      if (switchingScene || plazaScene.isScenePreloaded(sceneId)) continue;
      const cfg = SCENE_CONFIGS[sceneId];
      const expectedBytes = EXPECTED_GLB_BYTES[sceneId] || 14000000;
      const ac = new AbortController();
      prefetchAbort = ac;
      prefetchSceneId = sceneId;
      try {
        const meta = await fetchSceneMetadata(sceneId);
        if (ac.signal.aborted || switchingScene || plazaScene.isScenePreloaded(sceneId)) continue;
        const { root } = await plazaScene.preloadPlaza(cfg.glbUrl, meta, sceneId, null, {
          signal: ac.signal,
          expectedBytes,
        });
        if (!ac.signal.aborted) {
          await controller.prebuildColliderAsync(sceneId, root, meta);
        }
      } catch (err) {
        if (err?.name !== 'AbortError') {
          console.warn(`[PlazaWalkthrough] Background prefetch warning (${sceneId}):`, err);
        }
      } finally {
        if (prefetchAbort === ac) {
          prefetchAbort = null;
          prefetchSceneId = null;
        }
      }
      if (ac.signal.aborted) break;
      await new Promise((r) => setTimeout(r, 40));
    }
  }

  async function preloadAllLocations() {
    try {
      preloader.setProgress(15, '3D motorra abiarazten…');
      const [manifest] = await Promise.all([fetchManifest(), ensureCoreEngine()]);
      applyManifestToConfigs(manifest);
      preloader.setProgress(100, 'Urretxu 3D prest dago');
    } catch (err) {
      console.warn('[PlazaWalkthrough] Boot warning:', err);
    } finally {
      bootPreloading = false;
      urretxuMap.setLoadState({ ready: true, progress: 100, label: 'Prest' });
      await preloader.dismiss();
      // Gently warm only primary Iparragirre while user views the 2D map;
      // aborts immediately if another plaza is clicked, or reuses inflight fetch if Iparragirre is clicked.
      setTimeout(() => {
        backgroundPrefetchRemaining(['iparragirre-plaza']);
      }, 150);
    }
  }

  preloadAllLocations();
}

bootstrap();
