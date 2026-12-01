import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import './handOverlay.css';
import { HandNoiseFilter } from './handNoiseFilter.js';
import { HandTracker, TRACKER_STATES } from './handTracker.js';
import { HandRetargeter } from './handRetargeter.js';

/**
 * Top-left fixed 3D Hand Studio Overlay.
 *
 * Renders ./models/rigged_hand.glb (or procedural articulated fallback) inside a
 * dedicated Three.js studio-lit viewport with real-time MediaPipe tracking and
 * multi-stage anti-noise filtering.
 */
export function createHandOverlay3D(
  rootEl,
  { modelUrl = './models/rigged_hand.glb' } = {}
) {
  const panel = document.createElement('aside');
  panel.className = 'hand-overlay';
  panel.setAttribute('aria-label', 'Eskuen 3D Tracking Ikuspegia');

  panel.innerHTML = `
    <div class="hand-overlay__header">
      <div class="hand-overlay__status">
        <span class="hand-overlay__led" data-ho="led" data-state="idle"></span>
        <span class="hand-overlay__title">Hand Rig 3D</span>
      </div>
      <div class="hand-overlay__header-actions">
        <button type="button" class="hand-overlay__icon-btn" data-ho="pip-btn" title="Erakutsi/ezkutatu kamera aurrebista" aria-label="Kamera aurrebista">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M23 7l-7 5 7 5V7z"></path>
            <rect x="1" y="5" width="15" height="14" rx="2" ry="2"></rect>
          </svg>
        </button>
        <button type="button" class="hand-overlay__icon-btn" data-ho="collapse-btn" title="Tolestu/Zabaldu" aria-label="Tolestu panela" aria-expanded="true">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <polyline points="18 15 12 9 6 15"></polyline>
          </svg>
        </button>
      </div>
    </div>

    <div class="hand-overlay__stage">
      <canvas class="hand-overlay__canvas" data-ho="canvas"></canvas>
      <video class="hand-overlay__pip" data-ho="pip" playsinline muted autoplay></video>
      <span class="hand-overlay__badge" data-ho="badge">IDLE</span>
    </div>

    <div class="hand-overlay__footer">
      <p class="hand-overlay__msg" data-ho="msg" role="status" aria-live="polite">Kamera prest · Klikatu aktibatzeko</p>
      <button type="button" class="hand-overlay__btn" data-ho="toggle-btn">
        Activar cámara
      </button>
    </div>
  `;

  rootEl.appendChild(panel);

  const ledEl = panel.querySelector('[data-ho="led"]');
  const msgEl = panel.querySelector('[data-ho="msg"]');
  const badgeEl = panel.querySelector('[data-ho="badge"]');
  const canvasEl = panel.querySelector('[data-ho="canvas"]');
  const pipVideoEl = panel.querySelector('[data-ho="pip"]');
  const pipBtn = panel.querySelector('[data-ho="pip-btn"]');
  const collapseBtn = panel.querySelector('[data-ho="collapse-btn"]');
  const toggleBtn = panel.querySelector('[data-ho="toggle-btn"]');

  // Prevent canvas click/pointer-lock propagation into the 3D plaza controller
  const stopEvt = (e) => e.stopPropagation();
  for (const evtName of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'click']) {
    panel.addEventListener(evtName, stopEvt);
  }

  // ---- Dedicated Three.js Studio Mini-Renderer ----
  const renderer = new THREE.WebGLRenderer({
    canvas: canvasEl,
    alpha: true,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  scene.environmentIntensity = 0.72;

  const camera = new THREE.PerspectiveCamera(34, 1, 0.05, 5);
  camera.position.set(0, 0.02, 0.48);
  camera.lookAt(0, 0, 0);

  // Studio 3-point lighting to sculpt palm & knuckle folds
  const hemiLight = new THREE.HemisphereLight('#dceeff', '#3b2d26', 0.9);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight('#fff2e3', 2.55);
  keyLight.position.set(-0.35, 0.45, 0.52);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.near = 0.1;
  keyLight.shadow.camera.far = 2.0;
  keyLight.shadow.camera.left = -0.22;
  keyLight.shadow.camera.right = 0.22;
  keyLight.shadow.camera.top = 0.22;
  keyLight.shadow.camera.bottom = -0.22;
  keyLight.shadow.bias = -0.0005;
  keyLight.shadow.normalBias = 0.015;
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight('#93c5fd', 1.35);
  rimLight.position.set(0.45, 0.28, -0.45);
  scene.add(rimLight);

  const bounceLight = new THREE.PointLight('#ffd8bc', 0.42, 1.5);
  bounceLight.position.set(0.08, -0.28, 0.25);
  scene.add(bounceLight);

  function syncRendererSize() {
    const rect = canvasEl.getBoundingClientRect();
    const w = Math.max(120, Math.round(rect.width || 192));
    const h = Math.max(100, Math.round(rect.height || 162));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  syncRendererSize();

  const resizeObserver =
    typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => syncRendererSize())
      : null;
  resizeObserver?.observe(canvasEl);

  // ---- Tracking + Noise Filter + Kinematic Retargeter ----
  const noiseFilter = new HandNoiseFilter({
    minConfidence: 0.55,
    maxJumpRatio: 0.72,
    holdMs: 220,
    decayMs: 480,
    handednessConfirmFrames: 4,
  });

  const retargeter = new HandRetargeter({
    modelUrl,
    onModelStatus: ({ isFallback }) => {
      if (tracker.state === TRACKER_STATES.IDLE && isFallback) {
        badgeEl.textContent = 'RIG DEMO';
      }
    },
  });
  scene.add(retargeter.getContainer());
  retargeter.load();

  let lastFilteredFrame = null;
  let lastRawTimestampMs = 0;
  let showPip = false;
  let collapsed = false;
  let pausedByExternalModal = false;
  let disposed = false;

  const tracker = new HandTracker({
    targetFps: 30,
    onStateChange: ({ state, message }) => {
      ledEl.dataset.state = state;
      msgEl.textContent = message;

      if (state === TRACKER_STATES.RUNNING) {
        toggleBtn.textContent = 'Pausar';
        toggleBtn.classList.add('is-active');
        toggleBtn.disabled = false;
        syncPipStream();
      } else if (
        state === TRACKER_STATES.REQUESTING_CAMERA ||
        state === TRACKER_STATES.LOADING_MODEL
      ) {
        toggleBtn.textContent = 'Cargando…';
        toggleBtn.disabled = true;
      } else if (state === TRACKER_STATES.PAUSED) {
        toggleBtn.textContent = 'Reanudar';
        toggleBtn.classList.remove('is-active');
        toggleBtn.disabled = false;
        noiseFilter.reset();
        lastFilteredFrame = null;
        badgeEl.textContent = 'PAUSA';
        syncPipStream();
      } else {
        toggleBtn.textContent = 'Activar cámara';
        toggleBtn.classList.remove('is-active');
        toggleBtn.disabled = false;
        noiseFilter.reset();
        lastFilteredFrame = null;
        badgeEl.textContent = state === TRACKER_STATES.IDLE ? 'IDLE' : 'ERROR';
        syncPipStream();
      }
    },
    onFrame: (frame) => {
      lastRawTimestampMs = frame.timestampMs;
      lastFilteredFrame = noiseFilter.process(frame.worldLandmarks, {
        confidence: frame.confidence,
        handedness: frame.handedness,
        timestampMs: frame.timestampMs,
      });

      if (lastFilteredFrame.active) {
        const handLabel = lastFilteredFrame.handedness === 'Left' ? 'IZQ' : 'DER';
        const gestureLabel = lastFilteredFrame.gesture?.gesture?.toUpperCase() || 'OPEN';
        const fpsLabel = frame.fps > 0 ? ` · ${frame.fps}fps` : '';
        badgeEl.textContent = `${handLabel} · ${gestureLabel}${fpsLabel}`;
        if (lastFilteredFrame.holding) {
          msgEl.textContent = 'Manteniendo pose…';
        } else {
          msgEl.textContent = `Tracking activo (${handLabel})`;
        }
      } else {
        badgeEl.textContent = frame.fps > 0 ? `BUSCANDO · ${frame.fps}fps` : 'BUSCANDO';
        msgEl.textContent = 'Muestra tu mano frente a la cámara';
      }
    },
  });

  function syncPipStream() {
    const activeStream = tracker.stream;
    if (showPip && activeStream && tracker.state === TRACKER_STATES.RUNNING) {
      if (pipVideoEl.srcObject !== activeStream) {
        pipVideoEl.srcObject = activeStream;
        pipVideoEl.play().catch(() => {});
      }
      pipVideoEl.classList.add('is-visible');
    } else {
      pipVideoEl.classList.remove('is-visible');
      if (pipVideoEl.srcObject) {
        pipVideoEl.srcObject = null;
      }
    }
  }

  toggleBtn.addEventListener('click', () => {
    tracker.toggle();
  });

  pipBtn.addEventListener('click', () => {
    showPip = !showPip;
    pipBtn.classList.toggle('is-active', showPip);
    syncPipStream();
  });

  collapseBtn.addEventListener('click', () => {
    collapsed = !collapsed;
    panel.classList.toggle('is-collapsed', collapsed);
    collapseBtn.setAttribute('aria-expanded', String(!collapsed));
    collapseBtn.innerHTML = collapsed
      ? `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"></polyline></svg>`
      : `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="18 15 12 9 6 15"></polyline></svg>`;
    if (!collapsed) {
      requestAnimationFrame(() => syncRendererSize());
    }
  });

  // ---- Render Loop ----
  let rafId = null;
  let lastRenderMs = performance.now();

  function renderLoop(nowMs) {
    if (disposed) return;
    rafId = requestAnimationFrame(renderLoop);

    if (collapsed || pausedByExternalModal || document.hidden) {
      lastRenderMs = nowMs;
      return;
    }

    const dtSec = Math.min(Math.max((nowMs - lastRenderMs) / 1000, 0.001), 0.05);
    lastRenderMs = nowMs;

    // Advance hold/decay even between 30fps tracker callbacks
    if (
      tracker.state === TRACKER_STATES.RUNNING &&
      lastFilteredFrame &&
      nowMs - lastRawTimestampMs > 60
    ) {
      lastFilteredFrame = noiseFilter.process(null, { timestampMs: nowMs });
    }

    retargeter.update(lastFilteredFrame, dtSec);
    renderer.render(scene, camera);
  }

  rafId = requestAnimationFrame(renderLoop);

  return {
    startCamera: () => tracker.start(),
    pauseCamera: () => tracker.pause(),
    reloadModel: () => retargeter.load(),
    setSuspended: (suspended) => {
      pausedByExternalModal = Boolean(suspended);
      panel.style.display = pausedByExternalModal ? 'none' : '';
    },
    getState: () => ({
      tracker: tracker.getState(),
      isFallbackModel: retargeter.isFallbackModel,
      collapsed,
      showPip,
    }),
    dispose: () => {
      disposed = true;
      if (rafId !== null) cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      tracker.dispose();
      retargeter.dispose();
      envTex.dispose();
      pmrem.dispose();
      renderer.dispose();
      panel.remove();
    },
  };
}
