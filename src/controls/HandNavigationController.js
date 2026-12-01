import * as THREE from 'three';

const DEADZONE = 0.22;
const MAX_SPEED = 5.4; // u/s
const DEFAULT_FOV = 58;
const ZOOM_FOV = 32;
const WAVE_HISTORY_MS = 800;
const WAVE_AMPLITUDE_THRESHOLD = 0.07;
const WAVE_COOLDOWN_MS = 2000;
const WAVE_DISPLAY_MS = 1200;
const WAVE_BRAKE_MS = 600;
const PEACE_COOLDOWN_MS = 1100;

export const GESTURE_COLORS = {
  open: '#00e5ff',
  wave: '#22c55e',
  fist: '#ff6d00',
  pinch: '#bb86fc',
  peace: '#ffd54f',
  idle: '#d6cfc2',
};

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function dist2D(a, b) {
  if (!a || !b) return 0;
  return Math.hypot((a.x ?? 0) - (b.x ?? 0), (a.y ?? 0) - (b.y ?? 0));
}

/**
 * Pure static gesture classifier over MediaPipe 21 hand landmarks.
 * Returns: 'peace' | 'pinch' | 'open' | 'fist'
 */
export function classifyHandGesture(lm) {
  if (!Array.isArray(lm) || lm.length < 21) return 'fist';

  const wrist = lm[0];
  const indexExt = dist2D(lm[8], wrist) > dist2D(lm[6], wrist) * 1.15;
  const middleExt = dist2D(lm[12], wrist) > dist2D(lm[10], wrist) * 1.15;
  const ringExt = dist2D(lm[16], wrist) > dist2D(lm[14], wrist) * 1.15;
  const pinkyExt = dist2D(lm[20], wrist) > dist2D(lm[18], wrist) * 1.15;

  if (indexExt && middleExt && !ringExt && !pinkyExt) {
    return 'peace';
  }

  if (dist2D(lm[4], lm[8]) < 0.055 && (middleExt || ringExt)) {
    return 'pinch';
  }

  if (indexExt && middleExt && ringExt && pinkyExt) {
    return 'open';
  }

  return 'fist';
}

function getDirectionalLabel(nx, ny) {
  if (Math.abs(ny) >= Math.abs(nx)) {
    return ny < 0 ? 'AURRERA' : 'ATZERA';
  }
  return nx < 0 ? 'EZKERRA' : 'ESKUINA';
}

/**
 * Decoupled 360° gesture-driven camera navigation & action controller.
 * Supports Mode A (1-hand virtual joystick + grab look) and Mode B (2-hand dual stick).
 */
export class HandNavigationController {
  constructor({
    camera = null,
    mode = 'single', // 'single' | 'dual'
    bounds = null,
    initialPose = null,
    onStateChange = () => {},
    onToggleDayNight = () => {},
    onWave = () => {},
  } = {}) {
    this.camera = camera;
    this.mode = mode === 'dual' ? 'dual' : 'single';
    this.bounds = bounds ? { ...bounds } : null;
    this.onStateChange = onStateChange;
    this.onToggleDayNight = onToggleDayNight;
    this.onWave = onWave;

    this.initialPose = {
      position: initialPose?.position
        ? new THREE.Vector3().fromArray(initialPose.position)
        : new THREE.Vector3(0, 1.7, 0),
      yaw: initialPose?.yaw ?? 0,
      pitch: initialPose?.pitch ?? 0,
      fov: initialPose?.fov ?? DEFAULT_FOV,
    };

    this.targetPos = this.initialPose.position.clone();
    this.camYaw = this.initialPose.yaw;
    this.camPitch = this.initialPose.pitch;
    this.targetFov = this.initialPose.fov;

    this.multiHandLandmarks = [];
    this.hasActiveHand = false;

    // Smoothed joystick coords
    this.handX = 0;
    this.handY = 0;
    this.rightHandX = 0;
    this.rightHandY = 0;

    // Fist grab tracking
    this.prevFistX = null;
    this.prevFistY = null;

    // Dynamic wave detection state
    this._waveHistory = [];
    this._lastWaveTimeMs = -Infinity;
    this._waveDisplayUntilMs = -Infinity;
    this._waveBrakeUntilMs = -Infinity;

    // Peace day/night cooldown
    this._lastPeaceTimeMs = -Infinity;

    // Cached state notification to avoid redundant callbacks
    this._lastEmittedKey = '';
    this._currentState = {
      gesture: 'idle',
      actionLabel: 'GELDITUTA',
      colorHex: GESTURE_COLORS.idle,
    };

    this._euler = new THREE.Euler(0, 0, 0, 'YXZ');
    this._forward = new THREE.Vector3();
    this._right = new THREE.Vector3();
  }

  setCamera(camera) {
    this.camera = camera;
  }

  setMode(mode) {
    this.mode = mode === 'dual' ? 'dual' : 'single';
    this.prevFistX = null;
    this.prevFistY = null;
    this._waveHistory.length = 0;
  }

  getMode() {
    return this.mode;
  }

  setBounds(bounds) {
    this.bounds = bounds ? { ...bounds } : null;
    this._clampTargetToBounds();
  }

  setInitialPose({ position, lookAt, yaw, pitch, fov } = {}) {
    if (position) {
      if (Array.isArray(position)) {
        this.initialPose.position.fromArray(position);
      } else if (position.isVector3) {
        this.initialPose.position.copy(position);
      }
    }
    if (Array.isArray(lookAt) && lookAt.length >= 3) {
      const dx = lookAt[0] - this.initialPose.position.x;
      const dy = lookAt[1] - this.initialPose.position.y;
      const dz = lookAt[2] - this.initialPose.position.z;
      const horiz = Math.hypot(dx, dz);
      this.initialPose.yaw = Math.atan2(-dx, -dz);
      this.initialPose.pitch = clamp(Math.atan2(dy, Math.max(horiz, 1e-4)), -0.75, 0.75);
    } else {
      if (typeof yaw === 'number') this.initialPose.yaw = yaw;
      if (typeof pitch === 'number') this.initialPose.pitch = clamp(pitch, -0.75, 0.75);
    }
    if (typeof fov === 'number') {
      this.initialPose.fov = fov;
    }
  }

  /**
   * Seeds internal target pose from the active scene camera without snapping.
   */
  syncFromCamera(camera = this.camera) {
    if (!camera) return;
    this.targetPos.copy(camera.position);
    this._euler.setFromQuaternion(camera.quaternion, 'YXZ');
    this.camYaw = this._euler.y;
    this.camPitch = clamp(this._euler.x, -0.75, 0.75);
    this.targetFov = Number.isFinite(camera.fov) ? camera.fov : DEFAULT_FOV;
    this._clampTargetToBounds();
  }

  /**
   * Resets camera target pose, angles, and FOV to the current map's initial point.
   */
  reset() {
    this.targetPos.copy(this.initialPose.position);
    this.camYaw = this.initialPose.yaw;
    this.camPitch = this.initialPose.pitch;
    this.targetFov = this.initialPose.fov ?? DEFAULT_FOV;
    this.handX = 0;
    this.handY = 0;
    this.rightHandX = 0;
    this.rightHandY = 0;
    this.prevFistX = null;
    this.prevFistY = null;
    this._waveHistory.length = 0;
    this._clampTargetToBounds();

    if (this.camera) {
      this.camera.position.copy(this.targetPos);
      this._euler.set(this.camPitch, this.camYaw, 0, 'YXZ');
      this.camera.quaternion.setFromEuler(this._euler);
      if (Math.abs(this.camera.fov - this.targetFov) > 0.01) {
        this.camera.fov = this.targetFov;
        this.camera.updateProjectionMatrix();
      }
    }

    this._emitState('idle', 'GELDITUTA', GESTURE_COLORS.idle);
  }

  /**
   * Receives MediaPipe results.multiHandLandmarks (array of 21-point normalized arrays).
   */
  updateLandmarks(multiHandLandmarks) {
    this.multiHandLandmarks = Array.isArray(multiHandLandmarks) ? multiHandLandmarks : [];
    this.hasActiveHand = this.multiHandLandmarks.some(
      (hand) => Array.isArray(hand) && hand.length >= 21
    );
    if (!this.hasActiveHand) {
      this.prevFistX = null;
      this.prevFistY = null;
      this._waveHistory.length = 0;
      this.targetFov = DEFAULT_FOV;
      this._emitState('idle', 'GELDITUTA', GESTURE_COLORS.idle);
    }
  }

  /**
   * Detects rapid horizontal oscillation of an open hand within an 800 ms window.
   */
  detectWave(lm, nowMs = performance.now()) {
    if (!Array.isArray(lm) || lm.length < 21) return false;

    const swingX = (lm[12].x - lm[0].x) * 0.65 + (lm[9].x - 0.5) * 0.35;
    this._waveHistory.push({ t: nowMs, x: swingX });

    // Prune entries older than 800 ms
    while (this._waveHistory.length > 0 && nowMs - this._waveHistory[0].t > WAVE_HISTORY_MS) {
      this._waveHistory.shift();
    }

    if (this._waveHistory.length < 4) return false;

    // Identify extrema & count direction reversals exceeding WAVE_AMPLITUDE_THRESHOLD
    let lastPivotX = this._waveHistory[0].x;
    let currentDir = 0;
    let reversals = 0;
    let extremeX = lastPivotX;

    for (let i = 1; i < this._waveHistory.length; i++) {
      const x = this._waveHistory[i].x;
      const diff = x - extremeX;

      if (currentDir === 0) {
        if (Math.abs(x - lastPivotX) >= WAVE_AMPLITUDE_THRESHOLD) {
          currentDir = x > lastPivotX ? 1 : -1;
          extremeX = x;
        }
      } else if (currentDir > 0) {
        if (x > extremeX) {
          extremeX = x;
        } else if (extremeX - x >= WAVE_AMPLITUDE_THRESHOLD) {
          reversals += 1;
          currentDir = -1;
          lastPivotX = extremeX;
          extremeX = x;
        }
      } else {
        if (x < extremeX) {
          extremeX = x;
        } else if (x - extremeX >= WAVE_AMPLITUDE_THRESHOLD) {
          reversals += 1;
          currentDir = 1;
          lastPivotX = extremeX;
          extremeX = x;
        }
      }
      void diff;
    }

    if (reversals >= 2 && nowMs - this._lastWaveTimeMs >= WAVE_COOLDOWN_MS) {
      this._lastWaveTimeMs = nowMs;
      this._waveDisplayUntilMs = nowMs + WAVE_DISPLAY_MS;
      this._waveBrakeUntilMs = nowMs + WAVE_BRAKE_MS;
      this._waveHistory.length = 0;
      this._emitState('wave', 'AGURRA 👋', GESTURE_COLORS.wave);
      this.onWave();
      return true;
    }

    return false;
  }

  _emitState(gesture, actionLabel, colorHex) {
    const key = `${gesture}|${actionLabel}|${colorHex}`;
    if (key === this._lastEmittedKey) return;
    this._lastEmittedKey = key;
    this._currentState = { gesture, actionLabel, colorHex };
    this.onStateChange(this._currentState);
  }

  getState() {
    return this._currentState;
  }

  _clampTargetToBounds() {
    if (!this.bounds) return;
    if (Number.isFinite(this.bounds.minX) && Number.isFinite(this.bounds.maxX)) {
      this.targetPos.x = clamp(this.targetPos.x, this.bounds.minX, this.bounds.maxX);
    }
    if (Number.isFinite(this.bounds.minZ) && Number.isFinite(this.bounds.maxZ)) {
      this.targetPos.z = clamp(this.targetPos.z, this.bounds.minZ, this.bounds.maxZ);
    }
  }

  _applyOmnidirectionalMove(nx, ny, dt, speedScale = 1.0) {
    const mag = Math.hypot(nx, ny);
    if (mag <= DEADZONE) return false;

    const normMag = clamp((mag - DEADZONE) / (1 - DEADZONE), 0, 1);
    const speed = MAX_SPEED * normMag * speedScale * dt;

    const dirX = nx / mag;
    const dirY = ny / mag;
    const moveForward = -dirY;
    const moveRight = dirX;

    this._forward.set(-Math.sin(this.camYaw), 0, -Math.cos(this.camYaw));
    this._right.set(Math.cos(this.camYaw), 0, -Math.sin(this.camYaw));

    this.targetPos.addScaledVector(this._forward, moveForward * speed);
    this.targetPos.addScaledVector(this._right, moveRight * speed);
    this._clampTargetToBounds();
    return true;
  }

  _updateSingleHand(lm, dt, nowMs) {
    const rawX = clamp((0.5 - lm[9].x) * 2.2, -1, 1);
    const rawY = clamp((lm[9].y - 0.5) * 2.2, -1, 1);

    this.handX = lerp(this.handX, rawX, 0.25);
    this.handY = lerp(this.handY, rawY, 0.25);

    const gesture = classifyHandGesture(lm);

    // Check dynamic wave while hand is open
    if (gesture === 'open') {
      this.detectWave(lm, nowMs);
    } else {
      this._waveHistory.length = 0;
    }

    // Reset fist drag tracking when not in fist
    if (gesture !== 'fist') {
      this.prevFistX = null;
      this.prevFistY = null;
    }

    // FOV target: pinch zooms in (32°), all other gestures relax to default (58°)
    this.targetFov = gesture === 'pinch' ? ZOOM_FOV : DEFAULT_FOV;

    const waveDisplayActive = nowMs < this._waveDisplayUntilMs;
    const waveBrakeActive = nowMs < this._waveBrakeUntilMs;

    if (gesture === 'open') {
      const brakeFactor = waveBrakeActive ? 0.35 : 1.0;
      const moved = this._applyOmnidirectionalMove(this.handX, this.handY, dt, brakeFactor);
      if (waveDisplayActive) {
        this._emitState('wave', 'AGURRA 👋', GESTURE_COLORS.wave);
      } else if (moved) {
        this._emitState('open', getDirectionalLabel(this.handX, this.handY), GESTURE_COLORS.open);
      } else {
        this._emitState('open', 'GELDITUTA', GESTURE_COLORS.open);
      }
      return;
    }

    if (gesture === 'fist') {
      if (this.prevFistX !== null && this.prevFistY !== null) {
        this.camYaw -= (this.handX - this.prevFistX) * 2.4;
        this.camPitch = clamp(
          this.camPitch - (this.handY - this.prevFistY) * 1.4,
          -0.75,
          0.75
        );
      }
      this.prevFistX = this.handX;
      this.prevFistY = this.handY;

      // Continuous edge spin beyond 0.25 from center for full 360° turns
      const mag = Math.hypot(this.handX, this.handY);
      if (mag > 0.25) {
        const edgeRatio = clamp((mag - 0.25) / 0.75, 0, 1);
        this.camYaw -= (this.handX / mag) * edgeRatio * 1.9 * dt;
        this.camPitch = clamp(
          this.camPitch - (this.handY / mag) * edgeRatio * 1.1 * dt,
          -0.75,
          0.75
        );
      }

      if (waveDisplayActive) {
        this._emitState('wave', 'AGURRA 👋', GESTURE_COLORS.wave);
      } else {
        this._emitState('fist', 'KAMERA BIRATZEN 360°', GESTURE_COLORS.fist);
      }
      return;
    }

    if (gesture === 'pinch') {
      this._emitState('pinch', 'ZOOM', GESTURE_COLORS.pinch);
      return;
    }

    if (gesture === 'peace') {
      if (nowMs - this._lastPeaceTimeMs >= PEACE_COOLDOWN_MS) {
        this._lastPeaceTimeMs = nowMs;
        this.onToggleDayNight();
      }
      this._emitState('peace', 'EGUNA / GAUA', GESTURE_COLORS.peace);
    }
  }

  _updateDualHands(dt, nowMs) {
    let leftLm = null;
    let rightLm = null;

    for (const hand of this.multiHandLandmarks) {
      if (!Array.isArray(hand) || hand.length < 21) continue;
      const screenX = 1 - hand[9].x;
      if (screenX < 0.5) {
        if (!leftLm) leftLm = hand;
      } else if (!rightLm) {
        rightLm = hand;
      }
    }

    let leftGesture = 'idle';
    let rightGesture = 'idle';
    let leftMoved = false;
    let rightRotated = false;

    // Left hand (screenX < 0.5, centered at 0.25): 360° movement when open; fist brakes
    if (leftLm) {
      const screenX = 1 - leftLm[9].x;
      const rawX = clamp((screenX - 0.25) * 4.2, -1, 1);
      const rawY = clamp((leftLm[9].y - 0.5) * 2.2, -1, 1);
      this.handX = lerp(this.handX, rawX, 0.25);
      this.handY = lerp(this.handY, rawY, 0.25);
      leftGesture = classifyHandGesture(leftLm);

      if (leftGesture === 'open') {
        leftMoved = this._applyOmnidirectionalMove(this.handX, this.handY, dt, 1.0);
      }
    }

    // Right hand (screenX >= 0.5, centered at 0.75): continuous 360° camera look + wave + pinch zoom + peace
    if (rightLm) {
      const screenX = 1 - rightLm[9].x;
      const rawRX = clamp((screenX - 0.75) * 4.2, -1, 1);
      const rawRY = clamp((rightLm[9].y - 0.5) * 2.2, -1, 1);
      this.rightHandX = lerp(this.rightHandX, rawRX, 0.25);
      this.rightHandY = lerp(this.rightHandY, rawRY, 0.25);
      rightGesture = classifyHandGesture(rightLm);

      if (rightGesture === 'open') {
        this.detectWave(rightLm, nowMs);
      } else {
        this._waveHistory.length = 0;
      }

      this.targetFov = rightGesture === 'pinch' ? ZOOM_FOV : DEFAULT_FOV;

      if (rightGesture === 'peace' && nowMs - this._lastPeaceTimeMs >= PEACE_COOLDOWN_MS) {
        this._lastPeaceTimeMs = nowMs;
        this.onToggleDayNight();
      }

      const rMag = Math.hypot(this.rightHandX, this.rightHandY);
      if (rMag > DEADZONE) {
        const edgeRatio = clamp((rMag - DEADZONE) / (1 - DEADZONE), 0, 1);
        this.camYaw -= (this.rightHandX / rMag) * edgeRatio * 1.9 * dt;
        this.camPitch = clamp(
          this.camPitch - (this.rightHandY / rMag) * edgeRatio * 1.1 * dt,
          -0.75,
          0.75
        );
        rightRotated = true;
      }
    } else {
      this.targetFov = DEFAULT_FOV;
      this._waveHistory.length = 0;
    }

    const waveDisplayActive = nowMs < this._waveDisplayUntilMs;
    if (waveDisplayActive) {
      this._emitState('wave', 'AGURRA 👋', GESTURE_COLORS.wave);
    } else if (rightGesture === 'pinch') {
      this._emitState('pinch', 'ZOOM', GESTURE_COLORS.pinch);
    } else if (rightGesture === 'peace') {
      this._emitState('peace', 'EGUNA / GAUA', GESTURE_COLORS.peace);
    } else if (rightRotated) {
      this._emitState('fist', 'KAMERA BIRATZEN 360°', GESTURE_COLORS.fist);
    } else if (leftMoved) {
      this._emitState('open', getDirectionalLabel(this.handX, this.handY), GESTURE_COLORS.open);
    } else {
      const activeG = leftGesture !== 'idle' ? leftGesture : rightGesture;
      this._emitState(activeG, 'GELDITUTA', GESTURE_COLORS[activeG] || GESTURE_COLORS.idle);
    }
  }

  /**
   * Advances gesture mobility, camera smoothing, FOV zoom, and Euler YXZ orientation.
   * Call inside requestAnimationFrame. Returns true when actively controlling camera.
   */
  update(rawDt, nowMs = performance.now()) {
    const dt = Math.min(Math.max(rawDt || 0, 0.0001), 0.05);
    const validHands = this.multiHandLandmarks.filter(
      (h) => Array.isArray(h) && h.length >= 21
    );

    if (validHands.length === 0) {
      this.hasActiveHand = false;
      if (this.camera && Math.abs(this.camera.fov - DEFAULT_FOV) > 0.05) {
        this.targetFov = DEFAULT_FOV;
        this.camera.fov = lerp(this.camera.fov, this.targetFov, Math.min(1, dt * 6));
        this.camera.updateProjectionMatrix();
      }
      return false;
    }

    this.hasActiveHand = true;

    if (this.mode === 'dual' && validHands.length >= 2) {
      this._updateDualHands(dt, nowMs);
    } else {
      this._updateSingleHand(validHands[0], dt, nowMs);
    }

    if (this.camera) {
      this.camera.position.lerp(this.targetPos, Math.min(1, dt * 10));
      this._euler.set(this.camPitch, this.camYaw, 0, 'YXZ');
      this.camera.quaternion.setFromEuler(this._euler);

      if (Math.abs(this.camera.fov - this.targetFov) > 0.02) {
        this.camera.fov = lerp(this.camera.fov, this.targetFov, Math.min(1, dt * 6));
        this.camera.updateProjectionMatrix();
      }
    }

    return true;
  }
}
