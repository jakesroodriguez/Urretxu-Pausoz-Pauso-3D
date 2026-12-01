import * as THREE from 'three';

/**
 * Multi-stage anti-noise, anti-jitter, and anti-bug pipeline for 21-landmark
 * 3D hand tracking + skeletal retargeting.
 *
 * Combines techniques from:
 * - casiez/OneEuroFilter (adaptive velocity-aware low-pass filtering)
 * - yeemachine/kalidokit (anatomical angle bounds + rig stabilization)
 * - bandinopla/three-mediapipe-rig (delta-time quaternion SLERP)
 * - andypotato/fingerpose & Syntecxhub (hysteresis + majority vote anti-flicker)
 */

export const HAND_BONE_SEGMENTS = [
  [0, 1], [1, 2], [2, 3], [3, 4],       // Thumb
  [0, 5], [5, 6], [6, 7], [7, 8],       // Index
  [0, 9], [9, 10], [10, 11], [11, 12],  // Middle
  [0, 13], [13, 14], [14, 15], [15, 16],// Ring
  [0, 17], [17, 18], [18, 19], [19, 20],// Pinky
  [5, 9], [9, 13], [13, 17],            // Palm arch
];

export const ANATOMICAL_LIMITS = {
  thumb: {
    cmcFlex: [-0.45, 1.15],
    cmcAbduct: [-0.35, 1.05],
    mcpFlex: [-0.2, 1.25],
    ipFlex: [-0.18, 1.45],
  },
  finger: {
    mcpFlex: [-0.26, 1.66],   // -15 deg .. +95 deg
    mcpSplay: [-0.42, 0.42],  // -24 deg .. +24 deg
    pipFlex: [0.0, 1.92],     // 0 deg .. +110 deg
    dipFlex: [-0.08, 1.48],   // -5 deg .. +85 deg
  },
};

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function dist3(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.hypot(dx, dy, dz);
}

/**
 * Classic Low-Pass Filter used internally by OneEuroFilter.
 */
class LowPassFilter {
  constructor(alpha, initVal = 0) {
    this.y = initVal;
    this.s = initVal;
    this.initialized = false;
    this.alpha = clamp(alpha, 1e-4, 1);
  }

  filter(value, alpha) {
    this.alpha = clamp(alpha, 1e-4, 1);
    if (!this.initialized) {
      this.s = value;
      this.initialized = true;
    } else {
      this.s = this.alpha * value + (1 - this.alpha) * this.s;
    }
    this.y = value;
    return this.s;
  }

  reset() {
    this.initialized = false;
    this.y = 0;
    this.s = 0;
  }
}

/**
 * 1D One Euro Filter (Casiez et al., CHI 2012).
 * Heavy smoothing at rest (low jitter), high cutoff at fast motion (low latency).
 */
export class OneEuroFilter {
  constructor({ minCutOff = 1.4, beta = 0.05, dCutOff = 1.0, freq = 30 } = {}) {
    this.minCutOff = minCutOff;
    this.beta = beta;
    this.dCutOff = dCutOff;
    this.freq = freq;
    this.x = new LowPassFilter(this._alpha(minCutOff));
    this.dx = new LowPassFilter(this._alpha(dCutOff));
    this.lastTimeMs = null;
  }

  _alpha(cutoff) {
    const te = 1 / Math.max(1, this.freq);
    const tau = 1 / (2 * Math.PI * Math.max(0.01, cutoff));
    return 1 / (1 + tau / te);
  }

  filter(value, timestampMs = null) {
    if (!Number.isFinite(value)) {
      return this.x.initialized ? this.x.s : 0;
    }
    if (this.lastTimeMs !== null && timestampMs !== null) {
      const dtSec = clamp((timestampMs - this.lastTimeMs) / 1000, 1 / 240, 0.25);
      this.freq = 1 / dtSec;
    }
    if (timestampMs !== null) {
      this.lastTimeMs = timestampMs;
    }

    const prev = this.x.initialized ? this.x.s : value;
    const dvalue = this.x.initialized ? (value - prev) * this.freq : 0;
    const edvalue = this.dx.filter(dvalue, this._alpha(this.dCutOff));
    const cutoff = this.minCutOff + this.beta * Math.abs(edvalue);
    return this.x.filter(value, this._alpha(cutoff));
  }

  reset() {
    this.x.reset();
    this.dx.reset();
    this.lastTimeMs = null;
  }
}

/**
 * 3D One Euro Filter for a single (x, y, z) landmark.
 */
export class OneEuroFilter3D {
  constructor(opts = {}) {
    this.fx = new OneEuroFilter(opts);
    this.fy = new OneEuroFilter(opts);
    this.fz = new OneEuroFilter(opts);
  }

  filter(point, timestampMs) {
    return {
      x: this.fx.filter(point.x, timestampMs),
      y: this.fy.filter(point.y, timestampMs),
      z: this.fz.filter(point.z, timestampMs),
    };
  }

  reset() {
    this.fx.reset();
    this.fy.reset();
    this.fz.reset();
  }
}

/**
 * Hysteresis + Majority-Vote filter to prevent gesture/pose label flickering.
 */
export class GestureHysteresisFilter {
  constructor({ bufferSize = 6, confirmRatio = 0.65, enterPinch = 0.32, exitPinch = 0.46 } = {}) {
    this.bufferSize = bufferSize;
    this.confirmRatio = confirmRatio;
    this.enterPinch = enterPinch;
    this.exitPinch = exitPinch;
    this.pinching = false;
    this.history = [];
    this.stableGesture = 'open';
  }

  update(landmarks) {
    if (!landmarks || landmarks.length < 21) {
      return { gesture: 'none', pinching: false, pinchStrength: 0 };
    }

    const palmRef = Math.max(0.025, dist3(landmarks[0], landmarks[9]));
    const pinchDist = dist3(landmarks[4], landmarks[8]) / palmRef;

    // Dual-threshold hysteresis for pinch
    if (!this.pinching && pinchDist <= this.enterPinch) {
      this.pinching = true;
    } else if (this.pinching && pinchDist >= this.exitPinch) {
      this.pinching = false;
    }

    const avgTipDist =
      (dist3(landmarks[0], landmarks[8]) +
        dist3(landmarks[0], landmarks[12]) +
        dist3(landmarks[0], landmarks[16]) +
        dist3(landmarks[0], landmarks[20])) /
      (4 * palmRef);

    let instantGesture = 'open';
    if (this.pinching) {
      instantGesture = 'pinch';
    } else if (avgTipDist < 1.05) {
      instantGesture = 'fist';
    } else if (
      dist3(landmarks[0], landmarks[8]) / palmRef > 1.45 &&
      dist3(landmarks[0], landmarks[12]) / palmRef < 1.15 &&
      dist3(landmarks[0], landmarks[16]) / palmRef < 1.15
    ) {
      instantGesture = 'point';
    }

    this.history.push(instantGesture);
    if (this.history.length > this.bufferSize) {
      this.history.shift();
    }

    const counts = new Map();
    for (const g of this.history) {
      counts.set(g, (counts.get(g) || 0) + 1);
    }

    let best = this.stableGesture;
    let bestCount = 0;
    for (const [g, count] of counts.entries()) {
      if (count > bestCount) {
        best = g;
        bestCount = count;
      }
    }

    if (bestCount / this.history.length >= this.confirmRatio) {
      this.stableGesture = best;
    }

    const pinchStrength = clamp(1 - (pinchDist - 0.18) / (0.85 - 0.18), 0, 1);
    return {
      gesture: this.stableGesture,
      pinching: this.pinching,
      pinchStrength,
    };
  }

  reset() {
    this.pinching = false;
    this.history.length = 0;
    this.stableGesture = 'open';
  }
}

/**
 * Full 21-landmark noise & bug filter pipeline.
 */
export class HandNoiseFilter {
  constructor(options = {}) {
    this.minConfidence = options.minConfidence ?? 0.25;
    this.maxJumpRatio = options.maxJumpRatio ?? 1.45;
    this.holdMs = options.holdMs ?? 240;
    this.decayMs = options.decayMs ?? 480;
    this.handednessConfirmFrames = options.handednessConfirmFrames ?? 5;

    // Separate One Euro profiles: snappy enough for real-time tracking, steady at rest
    const tipIndices = new Set([4, 8, 12, 16, 20]);
    this.landmarkFilters = Array.from({ length: 21 }, (_, idx) =>
      new OneEuroFilter3D(
        tipIndices.has(idx)
          ? { minCutOff: 2.4, beta: 0.16, dCutOff: 1.0 }
          : { minCutOff: 1.7, beta: 0.09, dCutOff: 1.0 }
      )
    );

    this.baselineBoneLengths = new Float32Array(HAND_BONE_SEGMENTS.length);
    this.hasBaseline = false;

    this.lastFilteredLandmarks = null;
    this.lastValidTimeMs = 0;
    this.consecutiveSpikes = 0;

    this.stableHandedness = 'Right';
    this.pendingHandedness = 'Right';
    this.handednessStreak = 0;

    this.gestureFilter = new GestureHysteresisFilter();
  }

  /**
   * Validates raw landmarks against NaN, collapse, and low confidence.
   */
  _isRawFrameValid(rawLandmarks, confidence) {
    if (!Array.isArray(rawLandmarks) || rawLandmarks.length !== 21) return false;
    if (Number.isFinite(confidence) && confidence < this.minConfidence) return false;

    for (let i = 0; i < 21; i++) {
      const lm = rawLandmarks[i];
      if (!lm || !Number.isFinite(lm.x) || !Number.isFinite(lm.y) || !Number.isFinite(lm.z)) {
        return false;
      }
    }

    const palmSpan = dist3(rawLandmarks[0], rawLandmarks[9]);
    if (palmSpan < 0.02 || palmSpan > 0.45) {
      return false;
    }

    return true;
  }

  /**
   * Rejects or clamps impossible single-frame landmark teleportations and bone-length spikes.
   */
  _sanitizeOutliers(rawLandmarks) {
    const palmSpan = Math.max(0.03, dist3(rawLandmarks[0], rawLandmarks[9]));

    if (!this.lastFilteredLandmarks) {
      return rawLandmarks.map((p) => ({ x: p.x, y: p.y, z: p.z }));
    }

    // Check total frame displacement to catch sudden wild MediaPipe misdetections
    let maxDisplacement = 0;
    for (let i = 0; i < 21; i++) {
      const d = dist3(rawLandmarks[i], this.lastFilteredLandmarks[i]);
      if (d > maxDisplacement) maxDisplacement = d;
    }

    // If single-frame jump exceeds anatomical max unless sustained across 3 frames (real fast reposition)
    if (maxDisplacement > palmSpan * this.maxJumpRatio && this.consecutiveSpikes < 2) {
      this.consecutiveSpikes += 1;
      // Blend weakly toward outlier instead of hard-snapping
      return rawLandmarks.map((p, i) => ({
        x: this.lastFilteredLandmarks[i].x * 0.8 + p.x * 0.2,
        y: this.lastFilteredLandmarks[i].y * 0.8 + p.y * 0.2,
        z: this.lastFilteredLandmarks[i].z * 0.8 + p.z * 0.2,
      }));
    }

    this.consecutiveSpikes = 0;

    // Bone-length sanity clamp against learned baseline
    const sanitized = rawLandmarks.map((p) => ({ x: p.x, y: p.y, z: p.z }));
    if (this.hasBaseline) {
      for (let s = 0; s < HAND_BONE_SEGMENTS.length; s++) {
        const [aIdx, bIdx] = HAND_BONE_SEGMENTS[s];
        const expectedLen = this.baselineBoneLengths[s];
        if (expectedLen <= 1e-4) continue;
        const currLen = dist3(sanitized[aIdx], sanitized[bIdx]);
        const ratio = currLen / expectedLen;
        if (ratio < 0.45 || ratio > 1.85) {
          // Pull child landmark back toward valid bone length along current direction
          const clampedLen = clamp(currLen, expectedLen * 0.55, expectedLen * 1.65);
          const inv = currLen > 1e-6 ? clampedLen / currLen : 1;
          sanitized[bIdx] = {
            x: sanitized[aIdx].x + (sanitized[bIdx].x - sanitized[aIdx].x) * inv,
            y: sanitized[aIdx].y + (sanitized[bIdx].y - sanitized[aIdx].y) * inv,
            z: sanitized[aIdx].z + (sanitized[bIdx].z - sanitized[aIdx].z) * inv,
          };
        }
      }
    }

    return sanitized;
  }

  _updateBoneBaseline(landmarks) {
    const alpha = this.hasBaseline ? 0.04 : 1.0;
    for (let s = 0; s < HAND_BONE_SEGMENTS.length; s++) {
      const [aIdx, bIdx] = HAND_BONE_SEGMENTS[s];
      const len = dist3(landmarks[aIdx], landmarks[bIdx]);
      this.baselineBoneLengths[s] =
        this.baselineBoneLengths[s] * (1 - alpha) + len * alpha;
    }
    this.hasBaseline = true;
  }

  _updateHandedness(rawHandedness) {
    const norm = rawHandedness === 'Left' ? 'Left' : 'Right';
    if (norm === this.stableHandedness) {
      this.pendingHandedness = norm;
      this.handednessStreak = 0;
      return this.stableHandedness;
    }
    if (norm === this.pendingHandedness) {
      this.handednessStreak += 1;
    } else {
      this.pendingHandedness = norm;
      this.handednessStreak = 1;
    }
    if (this.handednessStreak >= this.handednessConfirmFrames) {
      this.stableHandedness = norm;
      this.handednessStreak = 0;
    }
    return this.stableHandedness;
  }

  /**
   * Processes one frame of tracking output (or null if no hand detected).
   * Returns { active, holding, decayFactor, handedness, landmarks, gesture }
   */
  process(rawLandmarks, { confidence = 1.0, handedness = 'Right', timestampMs = performance.now() } = {}) {
    const valid = this._isRawFrameValid(rawLandmarks, confidence);

    if (valid) {
      const sanitized = this._sanitizeOutliers(rawLandmarks);
      const filtered = new Array(21);
      for (let i = 0; i < 21; i++) {
        filtered[i] = this.landmarkFilters[i].filter(sanitized[i], timestampMs);
      }

      this._updateBoneBaseline(filtered);
      this.lastFilteredLandmarks = filtered;
      this.lastValidTimeMs = timestampMs;

      const stableHand = this._updateHandedness(handedness);
      const gesture = this.gestureFilter.update(filtered);

      return {
        active: true,
        holding: false,
        decayFactor: 0,
        handedness: stableHand,
        landmarks: filtered,
        gesture,
      };
    }

    // Tracking lost or rejected: hold briefly, then smoothly decay toward rest pose
    if (this.lastFilteredLandmarks) {
      const elapsed = Math.max(0, timestampMs - this.lastValidTimeMs);
      if (elapsed <= this.holdMs) {
        return {
          active: true,
          holding: true,
          decayFactor: 0,
          handedness: this.stableHandedness,
          landmarks: this.lastFilteredLandmarks,
          gesture: this.gestureFilter.update(this.lastFilteredLandmarks),
        };
      }
      if (elapsed <= this.holdMs + this.decayMs) {
        const decayFactor = clamp((elapsed - this.holdMs) / this.decayMs, 0, 1);
        return {
          active: true,
          holding: true,
          decayFactor,
          handedness: this.stableHandedness,
          landmarks: this.lastFilteredLandmarks,
          gesture: { gesture: 'none', pinching: false, pinchStrength: 0 },
        };
      }
    }

    return {
      active: false,
      holding: false,
      decayFactor: 1,
      handedness: this.stableHandedness,
      landmarks: null,
      gesture: { gesture: 'none', pinching: false, pinchStrength: 0 },
    };
  }

  /**
   * Clamps finger or thumb joint angles to anatomical human limits.
   */
  static clampFingerAngles(fingerName, angles) {
    if (fingerName === 'thumb') {
      const L = ANATOMICAL_LIMITS.thumb;
      return {
        cmcFlex: clamp(angles.cmcFlex ?? 0, L.cmcFlex[0], L.cmcFlex[1]),
        cmcAbduct: clamp(angles.cmcAbduct ?? 0, L.cmcAbduct[0], L.cmcAbduct[1]),
        mcpFlex: clamp(angles.mcpFlex ?? 0, L.mcpFlex[0], L.mcpFlex[1]),
        ipFlex: clamp(angles.ipFlex ?? 0, L.ipFlex[0], L.ipFlex[1]),
      };
    }
    const L = ANATOMICAL_LIMITS.finger;
    return {
      mcpFlex: clamp(angles.mcpFlex ?? 0, L.mcpFlex[0], L.mcpFlex[1]),
      mcpSplay: clamp(angles.mcpSplay ?? 0, L.mcpSplay[0], L.mcpSplay[1]),
      pipFlex: clamp(angles.pipFlex ?? 0, L.pipFlex[0], L.pipFlex[1]),
      dipFlex: clamp(angles.dipFlex ?? 0, L.dipFlex[0], L.dipFlex[1]),
    };
  }

  /**
   * Frame-rate independent SLERP alpha helper for quaternion smoothing.
   */
  static slerpAlpha(dtSec, lambda = 18) {
    return 1 - Math.exp(-lambda * clamp(dtSec, 0.001, 0.1));
  }

  /**
   * Smoothly slerps a bone quaternion toward targetQuat.
   */
  static slerpQuaternion(currentQuat, targetQuat, dtSec, lambda = 18) {
    if (currentQuat.dot(targetQuat) < 0) {
      targetQuat.set(-targetQuat.x, -targetQuat.y, -targetQuat.z, -targetQuat.w);
    }
    return currentQuat.slerp(targetQuat, HandNoiseFilter.slerpAlpha(dtSec, lambda));
  }

  reset() {
    for (const f of this.landmarkFilters) f.reset();
    this.baselineBoneLengths.fill(0);
    this.hasBaseline = false;
    this.lastFilteredLandmarks = null;
    this.lastValidTimeMs = 0;
    this.consecutiveSpikes = 0;
    this.handednessStreak = 0;
    this.gestureFilter.reset();
  }
}
