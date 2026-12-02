import * as THREE from 'three';
import { createFpvMotionBlur } from './fpvMotionBlur.js';

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function smoothstep(edge0, edge1, x) {
  const u = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return u * u * (3 - 2 * u);
}

/**
 * Silky C2-continuous FPV speed-ramp:
 * Smooth lift-off -> thrilling high-speed sweeping S-dive -> buttery braking flare.
 */
function easeFpvSpeedRamp(t) {
  const x = clamp(t, 0, 1);
  const quintic =
    x < 0.5
      ? 16 * x * x * x * x * x
      : 1 - Math.pow(-2 * x + 2, 5) / 2;
  const softOut = 1 - Math.pow(1 - x, 3.0);
  return clamp(quintic * 0.70 + softOut * 0.30, 0, 1);
}

/**
 * Cinema FPV drone drop-in transition (3.65 s sweeping S-curve over Plaza Iparragirre):
 * - Exact arc-length Catmull-Rom spline (`getPointAt`) for zero velocity hitches
 * - Smooth spline-driven gaze + critically-damped quaternion slerp (zero angular kinks)
 * - Fast 8-tap WebGL GPU directional motion blur shader (zero CSS backdrop-filter lag,
 *   zero comic lines, completely bypassed once gameplay starts)
 * - Freezes static shadow-map re-rendering during the 3.65 s flight for locked 60 FPS
 */
export function createIntroFlyIn({
  camera,
  controller,
  renderer = null,
  onDroneWind = null,
  onComplete = () => {},
}) {
  const DURATION = 3.65;

  let active = false;
  let primed = false;
  let elapsed = 0;
  let frameCount = 0;
  let baseFov = camera.fov || 75;
  let avatarHiddenForMerge = false;
  let flightCurve = null;
  let gazeCurve = null;
  let prevBankRad = 0;
  let smoothFwdBlur = 0;
  let smoothLatX = 0;
  let smoothLatY = 0;
  let smoothRollBlur = 0;
  let smoothBlurStrength = 0;
  let prevShadowAutoUpdate = null;

  const motionBlur = createFpvMotionBlur();

  // Preallocated scratch vectors & quaternions (zero per-frame allocations)
  const wp0 = new THREE.Vector3();
  const wp1 = new THREE.Vector3();
  const wp2 = new THREE.Vector3();
  const wp3 = new THREE.Vector3();
  const wp4 = new THREE.Vector3();
  const wp5 = new THREE.Vector3();

  const prevCamPos = new THREE.Vector3();
  const camVel = new THREE.Vector3();
  const camForward = new THREE.Vector3();
  const camRight = new THREE.Vector3();
  const camUp = new THREE.Vector3();
  const prevForward = new THREE.Vector3();

  const lookSkyPlaza = new THREE.Vector3(0.5, 4.5, -2.5);
  const lookChurchTower = new THREE.Vector3(-4.5, 6.2, -9.0);
  const lookAvatarShoulders = new THREE.Vector3();
  const lookFinalTarget = new THREE.Vector3();
  const curLookTarget = new THREE.Vector3();

  const targetEndPos = new THREE.Vector3();
  const targetQuat = new THREE.Quaternion();
  const desiredQuat = new THREE.Quaternion();
  const smoothQuat = new THREE.Quaternion();
  const rollQuat = new THREE.Quaternion();
  const forwardAxis = new THREE.Vector3(0, 0, -1);
  const upAxis = new THREE.Vector3(0, 1, 0);
  const lookMatrix = new THREE.Matrix4();
  const tempDir = new THREE.Vector3();

  function setShadowFrozen(frozen) {
    if (!renderer?.shadowMap) return;
    if (frozen) {
      if (prevShadowAutoUpdate === null) {
        prevShadowAutoUpdate = renderer.shadowMap.autoUpdate;
      }
      renderer.shadowMap.autoUpdate = false;
    } else {
      if (prevShadowAutoUpdate !== null) {
        renderer.shadowMap.autoUpdate = prevShadowAutoUpdate;
        prevShadowAutoUpdate = null;
      }
      renderer.shadowMap.needsUpdate = true;
    }
  }

  function resetBlurState() {
    smoothFwdBlur = 0;
    smoothLatX = 0;
    smoothLatY = 0;
    smoothRollBlur = 0;
    smoothBlurStrength = 0;
    motionBlur.setKinematics({ strength: 0 });
    onDroneWind?.(0);
  }

  function buildCurves(st, spawnConfig = null) {
    // Dynamic gaze landmarks derived from spawnConfig so both Iparragirre & Pagoeta frame their own architecture!
    const la = spawnConfig?.lookAt;
    if (Array.isArray(la) && la.length >= 3) {
      lookSkyPlaza.set(la[0], Math.max(4.5, la[1]), la[2] + 1.5);
      lookChurchTower.set(la[0] - 2.0, Math.max(7.2, la[1] + 2.4), la[2] - 4.0);
    } else {
      lookSkyPlaza.set(0.5, 4.5, -2.5);
      lookChurchTower.set(-4.5, 6.2, -9.0);
    }

    // Signature sweeping 6-waypoint high-to-low S-curve over the active Urretxu plaza
    wp0.set(st.x + 23.0, st.y + 44.0, st.z + 26.0);
    wp1.set(st.x + 15.5, st.y + 26.5, st.z + 6.5);
    wp2.set(st.x - 10.5, st.y + 13.5, st.z - 5.5);
    wp3.set(st.x - 11.2, st.y + 5.6, st.z + 8.8);
    wp4.set(st.x - 2.4, st.y + 3.2, st.z + 6.2);
    wp5.copy(targetEndPos);

    flightCurve = new THREE.CatmullRomCurve3(
      [wp0, wp1, wp2, wp3, wp4, wp5],
      false,
      'centripetal',
      0.5
    );
    flightCurve.arcLengthDivisions = 300;

    // Continuous smooth gaze spline (eliminates piecewise angular jumps!)
    gazeCurve = new THREE.CatmullRomCurve3(
      [lookSkyPlaza, lookChurchTower, lookAvatarShoulders, lookFinalTarget],
      false,
      'centripetal',
      0.5
    );
  }

  function finish() {
    if (!active) return;
    active = false;
    primed = false;
    elapsed = DURATION;
    resetBlurState();
    setShadowFrozen(false);

    camera.fov = baseFov;
    camera.updateProjectionMatrix();
    camera.position.copy(targetEndPos);
    camera.quaternion.copy(targetQuat);
    controller.setAvatarPreviewVisible?.(false);

    onComplete();
  }

  function start(spawnConfig = null) {
    if (controller.getState().viewMode !== 'third') {
      controller.setViewMode('third');
    }
    if (spawnConfig) {
      controller.spawn(spawnConfig);
    }

    const st = controller.getState();
    if (!primed && !active) {
      baseFov = camera.fov || 75;
    }
    primed = false;
    avatarHiddenForMerge = false;
    frameCount = 0;
    prevBankRad = 0;
    resetBlurState();

    targetEndPos.copy(camera.position);
    targetQuat.copy(camera.quaternion);
    tempDir.set(0, 0, -1).applyQuaternion(targetQuat).normalize();
    lookFinalTarget.copy(targetEndPos).addScaledVector(tempDir, 18.0);
    lookAvatarShoulders.set(st.x, st.y + 1.38, st.z);

    buildCurves(st, spawnConfig);
    controller.setAvatarPreviewVisible?.(true);

    camera.position.copy(wp0);
    prevCamPos.copy(wp0);
    lookMatrix.lookAt(wp0, lookSkyPlaza, upAxis);
    smoothQuat.setFromRotationMatrix(lookMatrix);
    camera.quaternion.copy(smoothQuat);
    prevForward.set(0, 0, -1).applyQuaternion(smoothQuat).normalize();
    camera.fov = baseFov - 6;
    camera.updateProjectionMatrix();

    // Shadows were already freshly rendered on prime(); freeze shadow pass during 3.65s dive for 60 FPS!
    setShadowFrozen(true);

    elapsed = 0;
    active = true;
  }

  function update(dt) {
    if (!active || !flightCurve || !gazeCurve) return false;

    // Guard first 2 frames from any click-transition dt spike so launch is glass-smooth
    frameCount += 1;
    const maxDt = frameCount <= 2 ? 0.0167 : 0.04;
    const clampedDt = Math.min(Math.max(dt, 0.0001), maxDt);
    elapsed += clampedDt;
    controller.tickAvatarIdle?.(clampedDt);

    const rawT = clamp(elapsed / DURATION, 0, 1);
    const moveT = easeFpvSpeedRamp(rawT);

    // 1. Exact arc-length spline position (zero speed bumps!)
    prevCamPos.copy(camera.position);
    flightCurve.getPointAt(moveT, camera.position);
    camVel.subVectors(camera.position, prevCamPos).divideScalar(clampedDt);
    const instSpeed = camVel.length();

    // 2. Smooth continuous gaze spline + critically-damped quaternion slerp
    const gazeT = smoothstep(0.0, 1.0, rawT);
    gazeCurve.getPoint(gazeT, curLookTarget);
    lookMatrix.lookAt(camera.position, curLookTarget, upAxis);
    desiredQuat.setFromRotationMatrix(lookMatrix);

    const orientAlpha = 1 - Math.exp(-10.5 * clampedDt);
    smoothQuat.slerp(desiredQuat, orientAlpha);

    // Seamless blend into exact player 3rd-person quaternion over final 24%
    if (rawT > 0.76) {
      const blend = smoothstep(0.76, 1.0, rawT);
      smoothQuat.slerp(targetQuat, blend * blend);
    }

    // 3. Smooth S-curve FPV banking roll (-13.5 deg -> +8.5 deg -> 0 deg)
    const bankEnvelope =
      smoothstep(0.03, 0.16, rawT) * (1 - smoothstep(0.72, 0.94, rawT));
    const sWave =
      -13.5 * Math.sin(clamp(rawT / 0.56, 0, 1) * Math.PI) +
      8.5 * Math.sin(clamp((rawT - 0.42) / 0.48, 0, 1) * Math.PI);
    const bankRad = THREE.MathUtils.degToRad(sWave * bankEnvelope);
    const rollRate = (bankRad - prevBankRad) / clampedDt;
    prevBankRad = bankRad;

    camera.quaternion.copy(smoothQuat);
    if (Math.abs(bankRad) > 1e-4) {
      rollQuat.setFromAxisAngle(forwardAxis, bankRad);
      camera.quaternion.multiply(rollQuat);
    }

    // 4. Dynamic FOV warp synced to real dive velocity
    const speedNorm = clamp((instSpeed - 5.0) / 30.0, 0, 1);
    const introTighten = (1 - smoothstep(0.0, 0.40, rawT)) * -6.0;
    const diveWave = Math.sin(Math.pow(rawT, 0.88) * Math.PI);
    const fovSurge =
      (diveWave * 0.45 + speedNorm * 0.55) * 16.0 * (1 - smoothstep(0.76, 1.0, rawT));
    camera.fov = baseFov + introTighten + fovSurge;
    camera.updateProjectionMatrix();

    // 5. Feed true camera velocity & angular velocity into 8-tap GPU directional motion blur
    camForward.set(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
    camRight.set(1, 0, 0).applyQuaternion(camera.quaternion).normalize();
    camUp.set(0, 1, 0).applyQuaternion(camera.quaternion).normalize();

    const fwdSpeed = Math.max(0, camVel.dot(camForward));
    tempDir.subVectors(camForward, prevForward).divideScalar(clampedDt);
    const yawRate = tempDir.dot(camRight);
    const pitchRate = tempDir.dot(camUp);
    prevForward.copy(camForward);

    const targetFwd = clamp((fwdSpeed - 3.0) * 0.0020, 0, 0.060);
    const targetLatX = clamp(-yawRate * 0.016, -0.038, 0.038);
    const targetLatY = clamp(pitchRate * 0.012, -0.024, 0.024);
    const targetRoll = clamp(rollRate * 0.020, -0.028, 0.028);
    const blurEnvelope =
      smoothstep(0.04, 0.18, rawT) * (1 - smoothstep(0.74, 0.96, rawT));

    const mbAlpha = 1 - Math.exp(-11.0 * clampedDt);
    smoothFwdBlur += (targetFwd - smoothFwdBlur) * mbAlpha;
    smoothLatX += (targetLatX - smoothLatX) * mbAlpha;
    smoothLatY += (targetLatY - smoothLatY) * mbAlpha;
    smoothRollBlur += (targetRoll - smoothRollBlur) * mbAlpha;
    smoothBlurStrength += (blurEnvelope - smoothBlurStrength) * mbAlpha;

    motionBlur.setKinematics({
      forward: smoothFwdBlur,
      lateralX: smoothLatX,
      lateralY: smoothLatY,
      roll: smoothRollBlur,
      strength: smoothBlurStrength,
      focusX: 0.5,
      focusY: 0.48,
      time: elapsed,
    });
    onDroneWind?.(clamp(speedNorm * blurEnvelope * 1.15, 0, 1));

    if (!avatarHiddenForMerge && rawT >= 0.91 && controller.getState().viewMode === 'first') {
      avatarHiddenForMerge = true;
      controller.setAvatarPreviewVisible?.(false);
    }

    if (rawT >= 1) {
      finish();
      return false;
    }

    return true;
  }

  function renderFrame(ren, scene, cam) {
    motionBlur.render(ren, scene, cam);
  }

  function warmUp(ren, scene, cam) {
    motionBlur.warmUp(ren, scene, cam);
  }

  function cancel() {
    if (!active && !primed) return;
    active = false;
    primed = false;
    resetBlurState();
    setShadowFrozen(false);
    camera.fov = baseFov;
    camera.updateProjectionMatrix();
    controller.setAvatarPreviewVisible?.(false);
  }

  function prime(spawnConfig = null) {
    if (controller.getState().viewMode !== 'third') {
      controller.setViewMode('third');
    }
    if (spawnConfig) {
      controller.spawn(spawnConfig);
    }
    const st = controller.getState();
    if (!primed && !active) {
      baseFov = camera.fov || 75;
    }
    primed = true;
    const la = spawnConfig?.lookAt;
    if (Array.isArray(la) && la.length >= 3) {
      lookSkyPlaza.set(la[0], Math.max(4.5, la[1]), la[2] + 1.5);
    } else {
      lookSkyPlaza.set(0.5, 4.5, -2.5);
    }
    wp0.set(st.x + 23.0, st.y + 44.0, st.z + 26.0);
    resetBlurState();
    setShadowFrozen(false);
    controller.setAvatarPreviewVisible?.(true);
    camera.position.copy(wp0);
    lookMatrix.lookAt(wp0, lookSkyPlaza, upAxis);
    camera.quaternion.setFromRotationMatrix(lookMatrix);
    camera.fov = baseFov - 6;
    camera.updateProjectionMatrix();
  }

  function dispose() {
    cancel();
    motionBlur.dispose();
  }

  return {
    prime,
    warmUp,
    start,
    update,
    renderFrame,
    finish,
    cancel,
    dispose,
    isActive: () => active,
    getProgress: () => (active ? clamp(elapsed / DURATION, 0, 1) : 1),
  };
}
