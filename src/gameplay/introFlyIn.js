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
 * C2-continuous FPV speed-ramp & exact analytical derivative:
 * Silky lift-off -> thrilling sweeping dive -> buttery braking flare.
 * Using exact analytical speed removes discrete frame-time jitter from FOV & blur.
 */
function easeFpvSpeedRamp(t) {
  const x = clamp(t, 0, 1);
  const quintic =
    x < 0.5
      ? 16 * x * x * x * x * x
      : 1 - Math.pow(2 - 2 * x, 5) * 0.5;
  const softOut = 1 - Math.pow(1 - x, 3.0);
  return clamp(quintic * 0.70 + softOut * 0.30, 0, 1);
}

function easeFpvSpeedRampPrime(t) {
  const x = clamp(t, 0, 1);
  const qPrime = x < 0.5 ? 80 * x * x * x * x : 5 * Math.pow(2 - 2 * x, 4);
  const sPrime = 3 * Math.pow(1 - x, 2);
  return Math.max(0, qPrime * 0.70 + sPrime * 0.30);
}

/**
 * Cinema FPV drone drop-in transition with bespoke choreography per plaza:
 * - iparragirre-plaza: SE sky dive -> Iglesia bell tower -> Monument -> behind avatar
 * - pagoeta-plaza: NW hill corkscrew -> Ikastola & ASPACE mural -> Pergola -> behind avatar
 * - gernikako-arbola-plaza: NE Labeaga crest -> Ikurrina & Gradas -> Eroski & Tree -> behind avatar
 */
export function createIntroFlyIn({
  camera,
  controller,
  renderer = null,
  onDroneWind = null,
  onBlurKinematics = null,
  onRenderFrame = null,
  onComplete = () => {},
}) {
  let activeDuration = 3.65;

  let active = false;
  let primed = false;
  let activeSceneId = 'iparragirre-plaza';
  let elapsed = 0;
  let filteredDt = 0.0167;
  let frameCount = 0;
  let baseFov = camera.fov || 75;
  let lastAppliedFov = baseFov;
  let avatarHiddenForMerge = false;
  let flightCurve = null;
  let flightLength = 65.0;
  let gazeCurve = null;
  let bankFirstDeg = -13.5;
  let bankSecondDeg = 8.5;
  let prevBankRad = 0;
  let smoothFwdBlur = 0;
  let smoothLatX = 0;
  let smoothLatY = 0;
  let smoothRollBlur = 0;
  let smoothBlurStrength = 0;
  let prevShadowAutoUpdate = null;

  const motionBlur = onBlurKinematics ? null : createFpvMotionBlur();

  // Preallocated scratch vectors & quaternions (zero per-frame allocations)
  const wp0 = new THREE.Vector3();
  const wp1 = new THREE.Vector3();
  const wp2 = new THREE.Vector3();
  const wp3 = new THREE.Vector3();
  const wp4 = new THREE.Vector3();
  const wp5 = new THREE.Vector3();

  const gaze0 = new THREE.Vector3();
  const gaze1 = new THREE.Vector3();
  const gaze2 = new THREE.Vector3();
  const gaze3 = new THREE.Vector3();
  const gaze4 = new THREE.Vector3();
  const curLookTarget = new THREE.Vector3();

  const targetEndPos = new THREE.Vector3();
  const targetQuat = new THREE.Quaternion();
  const desiredQuat = new THREE.Quaternion();
  const smoothQuat = new THREE.Quaternion();
  const rollQuat = new THREE.Quaternion();
  const forwardAxis = new THREE.Vector3(0, 0, -1);
  const upAxis = new THREE.Vector3(0, 1, 0);
  const lookMatrix = new THREE.Matrix4();

  const camForward = new THREE.Vector3();
  const camRight = new THREE.Vector3();
  const camUp = new THREE.Vector3();
  const prevForward = new THREE.Vector3();
  const tangentDir = new THREE.Vector3();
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
    if (onBlurKinematics) {
      onBlurKinematics({ strength: 0 });
    } else {
      motionBlur?.setKinematics({ strength: 0 });
    }
    onDroneWind?.(0);
  }

  function configureSceneProfile(sceneId, st, spawnConfig = null) {
    activeSceneId = sceneId || 'iparragirre-plaza';

    if (activeSceneId === 'pagoeta-plaza') {
      // Spiral NW-to-East amphitheater dive highlighting Ikastola, ASPACE mural & Pagoeta pergola
      activeDuration = 3.85;
      bankFirstDeg = 14.0;
      bankSecondDeg = -9.5;
      wp0.set(-29.5, 41.0, -14.5);
      wp1.set(-18.5, 21.5, 9.5);
      wp2.set(15.5, 10.5, 5.2);
      wp3.set(12.8, 5.2, 12.4);
      wp4.set(2.6, 3.0, 14.2);

      gaze0.set(-4.0, 8.5, -7.5);
      gaze1.set(16.5, 4.6, -5.5);
      gaze2.set(0.5, 4.5, -2.5);
    } else if (activeSceneId === 'gernikako-arbola-plaza') {
      // Dramatic NE Labeaga crest dive grazing Ikurrina & Gradas toward Eroski & Christmas tree
      activeDuration = 3.80;
      bankFirstDeg = -12.5;
      bankSecondDeg = 9.0;
      wp0.set(25.5, 42.0, -24.5);
      wp1.set(21.2, 22.5, 2.2);
      wp2.set(8.2, 7.2, 8.8);
      wp3.set(-8.0, 4.6, 4.4);
      wp4.set(-0.2, 3.0, 10.4);

      gaze0.set(-3.0, 7.5, -4.5);
      gaze1.set(9.5, 8.5, -4.0);
      gaze2.set(-8.5, 4.2, 2.0);
    } else {
      // Classic SE sky swoop over Iparragirre Plaza: Ayuntamiento -> Iglesia bell tower -> Monumento
      activeDuration = 3.65;
      bankFirstDeg = -13.5;
      bankSecondDeg = 8.5;
      wp0.set(st.x + 23.5, st.y + 42.0, st.z + 25.0);
      wp1.set(st.x + 15.5, st.y + 24.5, st.z + 6.5);
      wp2.set(-8.8, 12.8, -5.8);
      wp3.set(-11.8, 5.4, 8.6);
      wp4.set(st.x - 1.6, st.y + 2.8, st.z + 4.4);

      const la = spawnConfig?.lookAt;
      if (Array.isArray(la) && la.length >= 3) {
        gaze0.set(la[0], Math.max(4.8, la[1]), la[2] + 1.5);
      } else {
        gaze0.set(1.5, 4.8, -2.5);
      }
      gaze1.set(-5.5, 8.2, -13.0);
      gaze2.set(-1.2, 3.8, -3.5);
    }

    wp5.copy(targetEndPos);
    gaze3.set(st.x, st.y + 1.38, st.z);
  }

  function buildCurves(st, spawnConfig = null, sceneId = activeSceneId) {
    configureSceneProfile(sceneId, st, spawnConfig);

    flightCurve = new THREE.CatmullRomCurve3(
      [wp0, wp1, wp2, wp3, wp4, wp5],
      false,
      'centripetal',
      0.5
    );
    flightCurve.arcLengthDivisions = 400;
    flightLength = Math.max(1.0, flightCurve.getLength());

    gazeCurve = new THREE.CatmullRomCurve3(
      [gaze0, gaze1, gaze2, gaze3, gaze4],
      false,
      'centripetal',
      0.5
    );
    gazeCurve.arcLengthDivisions = 200;
  }

  function finish() {
    if (!active) return;
    active = false;
    primed = false;
    elapsed = activeDuration;
    resetBlurState();
    setShadowFrozen(false);

    camera.fov = baseFov;
    lastAppliedFov = baseFov;
    camera.updateProjectionMatrix();
    camera.position.copy(targetEndPos);
    camera.quaternion.copy(targetQuat);
    controller.setAvatarPreviewVisible?.(false);

    onComplete();
  }

  function start(spawnConfig = null, sceneId = null) {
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
    filteredDt = 0.0167;
    prevBankRad = 0;
    resetBlurState();

    targetEndPos.copy(camera.position);
    targetQuat.copy(camera.quaternion);
    tempDir.set(0, 0, -1).applyQuaternion(targetQuat).normalize();
    gaze4.copy(targetEndPos).addScaledVector(tempDir, 18.0);

    buildCurves(st, spawnConfig, sceneId || activeSceneId);
    controller.setAvatarPreviewVisible?.(true);

    camera.position.copy(wp0);
    lookMatrix.lookAt(wp0, gaze0, upAxis);
    smoothQuat.setFromRotationMatrix(lookMatrix);
    camera.quaternion.copy(smoothQuat);
    prevForward.set(0, 0, -1).applyQuaternion(smoothQuat).normalize();

    const startFov = baseFov - 5.5;
    camera.fov = startFov;
    lastAppliedFov = startFov;
    camera.updateProjectionMatrix();

    // Shadows were freshly rendered on prime()/switch; freeze static shadow pass during dive for locked 60 FPS
    setShadowFrozen(true);

    elapsed = 0;
    active = true;
  }

  function update(dt) {
    if (!active || !flightCurve || !gazeCurve) return false;

    // EMA-smoothed frame delta eliminates minor browser timer jitter without sluggishness
    frameCount += 1;
    const maxStep = frameCount <= 3 ? 0.0167 : 0.033;
    const rawStep = clamp(dt, 0.0005, maxStep);
    filteredDt = frameCount <= 2 ? rawStep : filteredDt + (rawStep - filteredDt) * 0.38;
    elapsed += filteredDt;
    controller.tickAvatarIdle?.(filteredDt);

    const rawT = clamp(elapsed / activeDuration, 0, 1);
    const moveT = easeFpvSpeedRamp(rawT);

    // 1. Exact arc-length spline position & analytical tangential velocity (zero frame-delta spikes!)
    flightCurve.getPointAt(moveT, camera.position);
    flightCurve.getTangentAt(moveT, tangentDir);
    const instSpeed = easeFpvSpeedRampPrime(rawT) * (flightLength / activeDuration);

    // 2. Smooth arc-length gaze spline + critically-damped quaternion slerp
    const gazeT = smoothstep(0.0, 1.0, rawT);
    gazeCurve.getPointAt(gazeT, curLookTarget);
    lookMatrix.lookAt(camera.position, curLookTarget, upAxis);
    desiredQuat.setFromRotationMatrix(lookMatrix);

    const orientAlpha = 1 - Math.exp(-11.0 * filteredDt);
    smoothQuat.slerp(desiredQuat, orientAlpha);

    // Seamless blend into exact player 3rd-person quaternion over final 24%
    if (rawT > 0.76) {
      const blend = smoothstep(0.76, 1.0, rawT);
      smoothQuat.slerp(targetQuat, blend * blend);
    }

    // 3. Smooth S-curve FPV banking roll tailored per plaza
    const bankEnvelope =
      smoothstep(0.03, 0.16, rawT) * (1 - smoothstep(0.72, 0.94, rawT));
    const sWave =
      bankFirstDeg * Math.sin(clamp(rawT / 0.56, 0, 1) * Math.PI) +
      bankSecondDeg * Math.sin(clamp((rawT - 0.42) / 0.48, 0, 1) * Math.PI);
    const bankRad = THREE.MathUtils.degToRad(sWave * bankEnvelope);
    const rollRate = (bankRad - prevBankRad) / filteredDt;
    prevBankRad = bankRad;

    camera.quaternion.copy(smoothQuat);
    if (Math.abs(bankRad) > 1e-4) {
      rollQuat.setFromAxisAngle(forwardAxis, bankRad);
      camera.quaternion.multiply(rollQuat);
    }

    // 4. Analytical FOV warp (only updates projection matrix when change is perceptible)
    const speedNorm = clamp((instSpeed - 5.0) / 30.0, 0, 1);
    const introTighten = (1 - smoothstep(0.0, 0.40, rawT)) * -5.5;
    const diveWave = Math.sin(Math.pow(rawT, 0.88) * Math.PI);
    const fovSurge =
      (diveWave * 0.45 + speedNorm * 0.55) * 14.5 * (1 - smoothstep(0.76, 1.0, rawT));
    const desiredFov = baseFov + introTighten + fovSurge;
    if (Math.abs(desiredFov - lastAppliedFov) > 0.008) {
      camera.fov = desiredFov;
      lastAppliedFov = desiredFov;
      camera.updateProjectionMatrix();
    }

    // 5. Feed smooth velocity & angular rates into lightweight 8-tap directional motion blur
    camForward.set(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
    camRight.set(1, 0, 0).applyQuaternion(camera.quaternion).normalize();
    camUp.set(0, 1, 0).applyQuaternion(camera.quaternion).normalize();

    const fwdSpeed = Math.max(0, instSpeed * tangentDir.dot(camForward));
    tempDir.subVectors(camForward, prevForward).divideScalar(filteredDt);
    const yawRate = tempDir.dot(camRight);
    const pitchRate = tempDir.dot(camUp);
    prevForward.copy(camForward);

    const targetFwd = clamp((fwdSpeed - 3.0) * 0.0019, 0, 0.056);
    const targetLatX = clamp(-yawRate * 0.015, -0.036, 0.036);
    const targetLatY = clamp(pitchRate * 0.011, -0.022, 0.022);
    const targetRoll = clamp(rollRate * 0.018, -0.026, 0.026);
    const blurEnvelope =
      smoothstep(0.04, 0.18, rawT) * (1 - smoothstep(0.74, 0.96, rawT));

    const mbAlpha = 1 - Math.exp(-9.5 * filteredDt);
    smoothFwdBlur += (targetFwd - smoothFwdBlur) * mbAlpha;
    smoothLatX += (targetLatX - smoothLatX) * mbAlpha;
    smoothLatY += (targetLatY - smoothLatY) * mbAlpha;
    smoothRollBlur += (targetRoll - smoothRollBlur) * mbAlpha;
    smoothBlurStrength += (blurEnvelope - smoothBlurStrength) * mbAlpha;

    const kine = {
      forward: smoothFwdBlur,
      lateralX: smoothLatX,
      lateralY: smoothLatY,
      roll: smoothRollBlur,
      strength: smoothBlurStrength,
      focusX: 0.5,
      focusY: 0.48,
      time: elapsed,
    };
    if (onBlurKinematics) {
      onBlurKinematics(kine);
    } else {
      motionBlur?.setKinematics(kine);
    }
    onDroneWind?.(clamp(speedNorm * blurEnvelope * 1.12, 0, 1));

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
    if (onRenderFrame) {
      onRenderFrame();
    } else {
      motionBlur?.render(ren, scene, cam);
    }
  }

  function warmUp(ren, scene, cam) {
    if (onBlurKinematics && onRenderFrame) {
      onBlurKinematics({ strength: 0.28, forward: 0.032 });
      onRenderFrame();
      onBlurKinematics({ strength: 0 });
    } else {
      motionBlur?.warmUp(ren, scene, cam);
    }
  }

  function cancel() {
    if (!active && !primed) return;
    active = false;
    primed = false;
    resetBlurState();
    setShadowFrozen(false);
    camera.fov = baseFov;
    lastAppliedFov = baseFov;
    camera.updateProjectionMatrix();
    controller.setAvatarPreviewVisible?.(false);
  }

  function prime(spawnConfig = null, sceneId = null) {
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
    targetEndPos.copy(camera.position);
    targetQuat.copy(camera.quaternion);
    configureSceneProfile(sceneId || activeSceneId, st, spawnConfig);

    resetBlurState();
    setShadowFrozen(false);
    controller.setAvatarPreviewVisible?.(true);
    camera.position.copy(wp0);
    lookMatrix.lookAt(wp0, gaze0, upAxis);
    camera.quaternion.setFromRotationMatrix(lookMatrix);
    const startFov = baseFov - 5.5;
    camera.fov = startFov;
    lastAppliedFov = startFov;
    camera.updateProjectionMatrix();
  }

  function dispose() {
    cancel();
    motionBlur?.dispose();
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
    getProgress: () => (active ? clamp(elapsed / activeDuration, 0, 1) : 1),
  };
}
