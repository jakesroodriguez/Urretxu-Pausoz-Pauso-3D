import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';

/**
 * Webcam + MediaPipe HandLandmarker lifecycle manager.
 *
 * - Explicit user-triggered camera permission request (getUserMedia)
 * - Offline-first WASM/model loading from ./mediapipe/ with CDN model fallback
 * - GPU -> CPU delegate fallback
 * - Frame-rate throttling + tab visibility pause
 * - Clean error reporting for permission denied, missing camera, or insecure context
 */

const LOCAL_WASM_DIR = './mediapipe/wasm';
const LOCAL_MODEL_PATH = './mediapipe/hand_landmarker.task';
const FALLBACK_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

export const TRACKER_STATES = {
  IDLE: 'idle',
  REQUESTING_CAMERA: 'requesting_camera',
  LOADING_MODEL: 'loading_model',
  RUNNING: 'running',
  PAUSED: 'paused',
  PERMISSION_DENIED: 'permission_denied',
  NO_CAMERA: 'no_camera',
  ERROR: 'error',
};

export class HandTracker {
  constructor({
    targetFps = 30,
    numHands = 1,
    minDetectionConfidence = 0.58,
    minPresenceConfidence = 0.58,
    minTrackingConfidence = 0.55,
    onStateChange = () => {},
    onFrame = () => {},
  } = {}) {
    this.targetFps = targetFps;
    this.numHands = numHands === 2 ? 2 : 1;
    this.minDetectionConfidence = minDetectionConfidence;
    this.minPresenceConfidence = minPresenceConfidence;
    this.minTrackingConfidence = minTrackingConfidence;
    this.onStateChange = onStateChange;
    this.onFrame = onFrame;

    this.state = TRACKER_STATES.IDLE;
    this.statusMessage = 'Kamera prest · Klikatu aktibatzeko';

    this.videoEl = document.createElement('video');
    this.videoEl.playsInline = true;
    this.videoEl.muted = true;
    this.videoEl.autoplay = true;

    this.stream = null;
    this.handLandmarker = null;
    this.rafId = null;
    this.lastVideoTime = -1;
    this.lastInferenceMs = 0;
    this._lastDetectTs = 0;
    this.fpsAccum = 0;
    this.fpsCount = 0;
    this.currentFps = 0;
    this.lastError = null;
    this._disposed = false;
  }

  _setState(state, message = '') {
    this.state = state;
    this.statusMessage = message;
    this.onStateChange({ state, message, fps: this.currentFps });
  }

  getVideoElement() {
    return this.videoEl;
  }

  getState() {
    return {
      state: this.state,
      message: this.statusMessage,
      fps: this.currentFps,
      error: this.lastError,
    };
  }

  async _resolveModelBufferOrPath() {
    try {
      const headResp = await fetch(LOCAL_MODEL_PATH, { method: 'HEAD' });
      const size = Number(headResp.headers.get('content-length') || 0);
      if (headResp.ok && size > 100_000) {
        return LOCAL_MODEL_PATH;
      }
      // Fallback: check actual GET if HEAD omits content-length
      if (headResp.ok) {
        const probe = await fetch(LOCAL_MODEL_PATH);
        if (probe.ok) {
          const buf = new Uint8Array(await probe.arrayBuffer());
          if (buf.byteLength > 100_000) {
            return { buffer: buf };
          }
        }
      }
    } catch {
      // Ignore and use fallback URL
    }
    return FALLBACK_MODEL_URL;
  }

  async _ensureLandmarker() {
    if (this.handLandmarker) return this.handLandmarker;

    this._setState(TRACKER_STATES.LOADING_MODEL, 'MediaPipe modeloa kargatzen…');

    const vision = await FilesetResolver.forVisionTasks(LOCAL_WASM_DIR);
    const resolvedModel = await this._resolveModelBufferOrPath();

    const baseOptions =
      typeof resolvedModel === 'string'
        ? { modelAssetPath: resolvedModel }
        : { modelAssetBuffer: resolvedModel.buffer };

    const commonOpts = {
      runningMode: 'VIDEO',
      numHands: this.numHands,
      minHandDetectionConfidence: this.minDetectionConfidence,
      minHandPresenceConfidence: this.minPresenceConfidence,
      minTrackingConfidence: this.minTrackingConfidence,
    };

    try {
      this.handLandmarker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: { ...baseOptions, delegate: 'GPU' },
        ...commonOpts,
      });
    } catch (gpuErr) {
      console.warn('[HandTracker] GPU delegate failed, falling back to CPU:', gpuErr);
      this.handLandmarker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: { ...baseOptions, delegate: 'CPU' },
        ...commonOpts,
      });
    }

    return this.handLandmarker;
  }

  async _requestCameraStream() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      const err = new Error('Nabigatzaileak ez du kamera APIa onartzen (HTTPS behar da).');
      err.code = 'UNSUPPORTED';
      throw err;
    }

    this._setState(TRACKER_STATES.REQUESTING_CAMERA, 'Kamera baimena eskatzen…');

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: 'user',
        width: { ideal: 640, max: 960 },
        height: { ideal: 480, max: 720 },
        frameRate: { ideal: 30, max: 60 },
      },
    });

    if (this._disposed) {
      stream.getTracks().forEach((t) => t.stop());
      return null;
    }

    this.stream = stream;
    this.videoEl.srcObject = stream;

    await new Promise((resolve, reject) => {
      const onLoaded = () => {
        cleanup();
        resolve();
      };
      const onErr = (e) => {
        cleanup();
        reject(e);
      };
      const cleanup = () => {
        this.videoEl.removeEventListener('loadeddata', onLoaded);
        this.videoEl.removeEventListener('error', onErr);
      };
      if (this.videoEl.readyState >= 2) {
        resolve();
      } else {
        this.videoEl.addEventListener('loadeddata', onLoaded);
        this.videoEl.addEventListener('error', onErr);
      }
    });

    await this.videoEl.play();
    return stream;
  }

  /**
   * Explicit user action to request camera permissions, load MediaPipe, and start tracking.
   */
  async start() {
    if (this._disposed) return false;
    if (this.state === TRACKER_STATES.RUNNING) return true;
    if (
      this.state === TRACKER_STATES.REQUESTING_CAMERA ||
      this.state === TRACKER_STATES.LOADING_MODEL
    ) {
      return false;
    }

    this.lastError = null;

    try {
      if (!this.stream) {
        await this._requestCameraStream();
      } else {
        await this.videoEl.play();
      }

      if (this._disposed) return false;

      await this._ensureLandmarker();
      if (this._disposed) return false;

      this.lastVideoTime = -1;
      this.lastInferenceMs = 0;
      this._setState(TRACKER_STATES.RUNNING, 'Eskua bilatzen…');
      this._scheduleLoop();
      return true;
    } catch (err) {
      this.lastError = err;
      const name = err?.name || '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
        this._setState(
          TRACKER_STATES.PERMISSION_DENIED,
          'Kamera baimena ukatuta. Baimendu nabigatzailean.'
        );
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        this._setState(TRACKER_STATES.NO_CAMERA, 'Ez da web kamerarik aurkitu.');
      } else if (name === 'NotReadableError' || name === 'TrackStartError') {
        this._setState(TRACKER_STATES.ERROR, 'Kamera beste aplikazio batek darabil.');
      } else {
        this._setState(
          TRACKER_STATES.ERROR,
          err?.message || 'Errorea kamera edo tracking-a abiaraztean.'
        );
      }
      this._stopStreamOnly();
      return false;
    }
  }

  async setNumHands(n) {
    const next = n === 2 ? 2 : 1;
    if (this.numHands === next) return;
    this.numHands = next;
    if (this.handLandmarker) {
      try {
        await this.handLandmarker.setOptions({ numHands: next });
      } catch (err) {
        console.warn('[HandTracker] setNumHands warning:', err);
      }
    }
  }

  pause() {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this._stopStreamOnly();
    this.currentFps = 0;
    if (this.state === TRACKER_STATES.RUNNING) {
      this._setState(TRACKER_STATES.PAUSED, 'Tracking pausatuta');
    }
  }

  async toggle() {
    if (this.state === TRACKER_STATES.RUNNING) {
      this.pause();
      return false;
    }
    return this.start();
  }

  _stopStreamOnly() {
    if (this.stream) {
      this.stream.getTracks().forEach((track) => track.stop());
      this.stream = null;
    }
    if (this.videoEl.srcObject) {
      this.videoEl.srcObject = null;
    }
  }

  _scheduleLoop() {
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    const minIntervalMs = 1000 / Math.max(10, this.targetFps);

    const tick = (nowMs) => {
      if (this._disposed || this.state !== TRACKER_STATES.RUNNING) {
        this.rafId = null;
        return;
      }

      this.rafId = requestAnimationFrame(tick);

      if (document.hidden) return;
      if (this.videoEl.readyState < 2 || !this.handLandmarker) return;
      if (nowMs - this.lastInferenceMs < minIntervalMs * 0.88) return;

      const videoTime = this.videoEl.currentTime;
      if (videoTime === this.lastVideoTime) return;
      this.lastVideoTime = videoTime;

      const t0 = performance.now();
      const detectTs = Math.max(this._lastDetectTs + 1, Math.round(t0));
      this._lastDetectTs = detectTs;
      let result = null;
      try {
        result = this.handLandmarker.detectForVideo(this.videoEl, detectTs);
      } catch (err) {
        console.warn('[HandTracker] detectForVideo warning:', err);
        return;
      }

      const dtMs = t0 - (this.lastInferenceMs || t0);
      this.lastInferenceMs = t0;

      if (dtMs > 0 && dtMs < 1000) {
        this.fpsAccum += dtMs;
        this.fpsCount += 1;
        if (this.fpsAccum >= 600) {
          this.currentFps = Math.round((this.fpsCount * 1000) / this.fpsAccum);
          this.fpsAccum = 0;
          this.fpsCount = 0;
        }
      }

      const worldLandmarks = result?.worldLandmarks?.[0] || null;
      const imageLandmarks = result?.landmarks?.[0] || null;
      const multiHandLandmarks = Array.isArray(result?.landmarks) ? result.landmarks : [];
      const handednessEntry = result?.handedness?.[0]?.[0] || result?.handednesses?.[0]?.[0] || null;

      this.onFrame({
        timestampMs: t0,
        fps: this.currentFps,
        worldLandmarks,
        imageLandmarks,
        multiHandLandmarks,
        handedness: handednessEntry?.categoryName || 'Right',
        confidence: handednessEntry?.score ?? (worldLandmarks ? 0.9 : 0),
      });
    };

    this.rafId = requestAnimationFrame(tick);
  }

  dispose() {
    this._disposed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this._stopStreamOnly();
    if (this.handLandmarker) {
      try {
        this.handLandmarker.close();
      } catch {
        // ignore close errors
      }
      this.handLandmarker = null;
    }
  }
}
