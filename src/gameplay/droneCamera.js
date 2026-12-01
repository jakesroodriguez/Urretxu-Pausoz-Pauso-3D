import * as THREE from 'three';
import '../ui/tokens.css';
import './droneCamera.css';

// Plaza center target & calibrated aerial orbit limits
const PLAZA_CENTER_X = -1.2;
const PLAZA_CENTER_Y = 3.0;
const PLAZA_CENTER_Z = -2.0;

const DEFAULT_RADIUS = 24.0;
const MIN_RADIUS = 14.0;
const MAX_RADIUS = 46.0;

const DEFAULT_PITCH_RAD = THREE.MathUtils.degToRad(42);
const MIN_PITCH_RAD = THREE.MathUtils.degToRad(18);
const MAX_PITCH_RAD = THREE.MathUtils.degToRad(82);

const TRANSITION_DURATION_SEC = 0.85;
const ORBIT_DAMP_RATE = 14.0;
const WHEEL_ZOOM_SENS = 0.018;
const EYE_HEIGHT_FALLBACK = 1.62;

const SVG_NS = 'http://www.w3.org/2000/svg';

function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function isEditableTarget(target) {
  if (!target || typeof target !== 'object') return false;
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    Boolean(target.isContentEditable)
  );
}

function createDroneIcon() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'pdc-pill-icon');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');

  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', 'M12 4v11m0 0-4-4m4 4 4-4M5 19h14');
  svg.appendChild(path);
  return svg;
}

/**
 * Creates the Txori-bista (aerial orbit drone camera) controller.
 * Smoothly transitions from the player's viewpoint to an interactive 360°
 * aerial orbit around Plaza Iparragirre's center, with mouse/touch drag,
 * pinch/wheel zoom (14m–46m), pitch clamping (18°–82°), and a Liquid Glass
 * return pill.
 */
export function createDroneCamera({ camera, domElement, hudRoot, onExit } = {}) {
  if (!camera || !domElement) {
    throw new Error('createDroneCamera behar ditu: { camera, domElement }');
  }

  // Preallocated math objects (zero per-frame allocations)
  const ORBIT_CENTER = new THREE.Vector3(PLAZA_CENTER_X, PLAZA_CENTER_Y, PLAZA_CENTER_Z);
  const UP_AXIS = new THREE.Vector3(0, 1, 0);
  const _startPos = new THREE.Vector3();
  const _startQuat = new THREE.Quaternion();
  const _orbitPos = new THREE.Vector3();
  const _orbitQuat = new THREE.Quaternion();
  const _lookMatrix = new THREE.Matrix4();
  const _euler = new THREE.Euler(0, 0, 0, 'YXZ');

  // Controller state
  let active = false;
  let disposed = false;
  let transitioning = false;
  let transitionElapsed = 0;

  let azimuth = 0;
  let targetAzimuth = 0;
  let pitch = DEFAULT_PITCH_RAD;
  let targetPitch = DEFAULT_PITCH_RAD;
  let radius = DEFAULT_RADIUS;
  let targetRadius = DEFAULT_RADIUS;

  // Pointer & pinch tracking (supports mouse drag, touch drag, and 2-finger pinch)
  const activePointers = new Map();
  let prevPinchDist = 0;
  let savedDomCursor = '';
  let hasSavedCursor = false;

  // Liquid Glass floating return pill UI
  const mountParent = hudRoot || (typeof document !== 'undefined' ? document.body : null);
  const rootEl = document.createElement('div');
  rootEl.className = 'pdc-root';

  const pillBtn = document.createElement('button');
  pillBtn.type = 'button';
  pillBtn.className = 'pdc-pill';
  pillBtn.setAttribute('aria-label', 'Txori-bista · Lurrera itzuli (B edo Esc)');
  pillBtn.setAttribute('aria-hidden', 'true');
  pillBtn.title = 'Lurrera itzuli (B / Esc)';

  const labelSpan = document.createElement('span');
  labelSpan.className = 'pdc-pill-label';
  labelSpan.textContent = 'Txori-bista · Lurrera itzuli';

  pillBtn.appendChild(createDroneIcon());
  pillBtn.appendChild(labelSpan);
  rootEl.appendChild(pillBtn);

  if (mountParent) {
    mountParent.appendChild(rootEl);
  }

  let suppressNextClick = false;
  let suppressClickTimer = null;
  let pressPulseTimer = null;

  function clearUiTimers() {
    if (suppressClickTimer !== null) {
      clearTimeout(suppressClickTimer);
      suppressClickTimer = null;
    }
    if (pressPulseTimer !== null) {
      clearTimeout(pressPulseTimer);
      pressPulseTimer = null;
    }
    suppressNextClick = false;
    pillBtn.classList.remove('is-pressed');
  }

  function syncPillVisibility(visible) {
    pillBtn.classList.toggle('is-visible', visible);
    pillBtn.setAttribute('aria-hidden', visible ? 'false' : 'true');
    pillBtn.tabIndex = visible ? 0 : -1;
  }

  function updateCursor() {
    if (!domElement?.style) return;
    if (!active) {
      if (hasSavedCursor) {
        domElement.style.cursor = savedDomCursor;
        hasSavedCursor = false;
      }
      return;
    }
    if (!hasSavedCursor) {
      savedDomCursor = domElement.style.cursor || '';
      hasSavedCursor = true;
    }
    let hasMouseDrag = false;
    for (const p of activePointers.values()) {
      if (p.type === 'mouse') {
        hasMouseDrag = true;
        break;
      }
    }
    domElement.style.cursor = hasMouseDrag ? 'grabbing' : 'grab';
  }

  function computeOrbitPose(az, el, rad) {
    const cosPitch = Math.cos(el);
    _orbitPos.set(
      ORBIT_CENTER.x + rad * cosPitch * Math.sin(az),
      ORBIT_CENTER.y + rad * Math.sin(el),
      ORBIT_CENTER.z + rad * cosPitch * Math.cos(az)
    );
    _lookMatrix.lookAt(_orbitPos, ORBIT_CENTER, UP_AXIS);
    _orbitQuat.setFromRotationMatrix(_lookMatrix);
  }

  function computePinchDistance() {
    if (activePointers.size < 2) return 0;
    const iter = activePointers.values();
    const p1 = iter.next().value;
    const p2 = iter.next().value;
    return Math.hypot(p1.x - p2.x, p1.y - p2.y);
  }

  function clearPointers() {
    for (const pointerId of activePointers.keys()) {
      if (typeof domElement.releasePointerCapture === 'function') {
        try {
          if (domElement.hasPointerCapture?.(pointerId)) {
            domElement.releasePointerCapture(pointerId);
          }
        } catch {
          // Ignore pointer capture release errors
        }
      }
    }
    activePointers.clear();
    prevPinchDist = 0;
  }

  // ---- Pill tap & click handlers (immediate touch response, zero canvas leak) ----
  function onPillPointerDown(e) {
    if (!active || disposed) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    e.stopPropagation();

    if (e.pointerType !== 'mouse') {
      e.preventDefault();
      suppressNextClick = true;
      if (suppressClickTimer !== null) clearTimeout(suppressClickTimer);
      suppressClickTimer = setTimeout(() => {
        suppressNextClick = false;
        suppressClickTimer = null;
      }, 400);

      pillBtn.classList.add('is-pressed');
      if (pressPulseTimer !== null) clearTimeout(pressPulseTimer);
      pressPulseTimer = setTimeout(() => {
        pillBtn.classList.remove('is-pressed');
        pressPulseTimer = null;
      }, 150);

      pillBtn.blur();
      exit();
    }
  }

  function onPillMouseDown(e) {
    e.stopPropagation();
  }

  function onPillClick(e) {
    e.stopPropagation();
    if (!active || disposed) return;
    if (suppressNextClick) {
      suppressNextClick = false;
      if (suppressClickTimer !== null) {
        clearTimeout(suppressClickTimer);
        suppressClickTimer = null;
      }
      return;
    }
    pillBtn.blur();
    exit();
  }

  // ---- Canvas orbit & zoom handlers ----
  function onPointerDown(e) {
    if (!active || disposed) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    const ptr = activePointers.get(e.pointerId);
    if (ptr) {
      ptr.x = e.clientX;
      ptr.y = e.clientY;
      ptr.type = e.pointerType;
    } else {
      activePointers.set(e.pointerId, {
        x: e.clientX,
        y: e.clientY,
        type: e.pointerType,
      });
    }

    if (typeof domElement.setPointerCapture === 'function') {
      try {
        domElement.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture failures on synthetic or unsupported pointers
      }
    }

    if (activePointers.size >= 2) {
      prevPinchDist = computePinchDistance();
    } else {
      prevPinchDist = 0;
    }

    updateCursor();
  }

  function onPointerMove(e) {
    if (!active || disposed) return;
    const ptr = activePointers.get(e.pointerId);
    if (!ptr) return;

    const dx = e.clientX - ptr.x;
    const dy = e.clientY - ptr.y;
    ptr.x = e.clientX;
    ptr.y = e.clientY;

    if (activePointers.size === 1) {
      const viewH = Math.max(
        domElement.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 720),
        320
      );
      const yawSens = (Math.PI * 1.35) / viewH;
      const pitchSens = (Math.PI * 0.75) / viewH;

      targetAzimuth -= dx * yawSens;
      targetPitch = clamp(targetPitch + dy * pitchSens, MIN_PITCH_RAD, MAX_PITCH_RAD);
    } else if (activePointers.size >= 2) {
      const dist = computePinchDistance();
      if (prevPinchDist > 4 && dist > 4) {
        const scale = prevPinchDist / dist;
        targetRadius = clamp(targetRadius * scale, MIN_RADIUS, MAX_RADIUS);
      }
      prevPinchDist = dist;
    }
  }

  function onPointerEnd(e) {
    if (!activePointers.has(e.pointerId)) return;
    activePointers.delete(e.pointerId);

    if (typeof domElement.releasePointerCapture === 'function') {
      try {
        if (domElement.hasPointerCapture?.(e.pointerId)) {
          domElement.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore release errors
      }
    }

    if (activePointers.size >= 2) {
      prevPinchDist = computePinchDistance();
    } else {
      prevPinchDist = 0;
    }

    updateCursor();
  }

  function onWheel(e) {
    if (!active || disposed) return;
    e.preventDefault();

    let delta = Number.isFinite(e.deltaY) ? e.deltaY : 0;
    if (e.deltaMode === 1) {
      delta *= 16;
    } else if (e.deltaMode === 2) {
      delta *= 400;
    }

    targetRadius = clamp(targetRadius + delta * WHEEL_ZOOM_SENS, MIN_RADIUS, MAX_RADIUS);
  }

  function onWindowKeyDown(e) {
    if (!active || disposed || e.repeat || isEditableTarget(e.target)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;

    if (e.code === 'KeyB' || e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      exit();
    }
  }

  // Attach listeners
  pillBtn.addEventListener('pointerdown', onPillPointerDown);
  pillBtn.addEventListener('mousedown', onPillMouseDown);
  pillBtn.addEventListener('click', onPillClick);

  domElement.addEventListener('pointerdown', onPointerDown);
  domElement.addEventListener('pointermove', onPointerMove);
  domElement.addEventListener('pointerup', onPointerEnd);
  domElement.addEventListener('pointercancel', onPointerEnd);
  domElement.addEventListener('lostpointercapture', onPointerEnd);
  domElement.addEventListener('wheel', onWheel, { passive: false });

  if (typeof window !== 'undefined') {
    window.addEventListener('keydown', onWindowKeyDown, true);
  }

  // Initialize hidden state
  syncPillVisibility(false);

  /**
   * Transitions from the current player viewpoint into the aerial Plaza orbit.
   */
  function enter(playerState) {
    if (disposed || active) return;

    // Release pointer lock so desktop users have a cursor for drag-orbit & pill click
    if (
      typeof document !== 'undefined' &&
      document.pointerLockElement === domElement &&
      typeof document.exitPointerLock === 'function'
    ) {
      try {
        document.exitPointerLock();
      } catch {
        // Ignore pointer lock exit errors
      }
    }

    // Snapshot starting camera pose (fallback to playerState if camera is at origin)
    _startPos.copy(camera.position);
    _startQuat.copy(camera.quaternion);
    if (
      _startPos.lengthSq() < 1e-8 &&
      playerState &&
      Number.isFinite(playerState.x) &&
      Number.isFinite(playerState.z)
    ) {
      const py = Number.isFinite(playerState.y) ? playerState.y + EYE_HEIGHT_FALLBACK : EYE_HEIGHT_FALLBACK;
      _startPos.set(playerState.x, py, playerState.z);
      if (Number.isFinite(playerState.yaw)) {
        _euler.set(
          Number.isFinite(playerState.pitch) ? playerState.pitch : 0,
          playerState.yaw,
          0,
          'YXZ'
        );
        _startQuat.setFromEuler(_euler);
      }
    }

    // Align initial orbit azimuth with player's side of the Plaza for a natural arc
    const dx = _startPos.x - PLAZA_CENTER_X;
    const dz = _startPos.z - PLAZA_CENTER_Z;
    let initialAzimuth = 0;
    if (dx * dx + dz * dz > 0.25) {
      initialAzimuth = Math.atan2(dx, dz);
    } else if (playerState && Number.isFinite(playerState.yaw)) {
      initialAzimuth = playerState.yaw;
    }

    azimuth = initialAzimuth;
    targetAzimuth = initialAzimuth;
    pitch = DEFAULT_PITCH_RAD;
    targetPitch = DEFAULT_PITCH_RAD;
    radius = DEFAULT_RADIUS;
    targetRadius = DEFAULT_RADIUS;

    clearPointers();
    clearUiTimers();

    active = true;
    transitioning = true;
    transitionElapsed = 0;

    syncPillVisibility(true);
    updateCursor();
  }

  /**
   * Exits aerial orbit mode, restores UI/cursor state, and invokes onExit().
   */
  function exit() {
    if (disposed || !active) return;

    active = false;
    transitioning = false;
    transitionElapsed = 0;

    clearPointers();
    clearUiTimers();
    syncPillVisibility(false);
    updateCursor();

    if (typeof onExit === 'function') {
      onExit();
    }
  }

  function isActive() {
    return active;
  }

  /**
   * Advances the entry transition and damped 360° aerial orbit (zero allocations).
   */
  function update(rawDt) {
    if (!active || disposed) return;

    const dt = clamp(Number.isFinite(rawDt) ? rawDt : 0, 0, 0.05);

    if (dt > 0) {
      const damp = 1 - Math.exp(-ORBIT_DAMP_RATE * dt);
      azimuth += (targetAzimuth - azimuth) * damp;
      pitch = clamp(pitch + (targetPitch - pitch) * damp, MIN_PITCH_RAD, MAX_PITCH_RAD);
      radius = clamp(radius + (targetRadius - radius) * damp, MIN_RADIUS, MAX_RADIUS);
    }

    computeOrbitPose(azimuth, pitch, radius);

    if (transitioning) {
      transitionElapsed += dt;
      const t = clamp(transitionElapsed / TRANSITION_DURATION_SEC, 0, 1);
      const ease = easeInOutCubic(t);

      camera.position.lerpVectors(_startPos, _orbitPos, ease);
      camera.quaternion.slerpQuaternions(_startQuat, _orbitQuat, ease);

      if (t >= 1) {
        transitioning = false;
      }
    } else {
      camera.position.copy(_orbitPos);
      camera.quaternion.copy(_orbitQuat);
    }
  }

  /**
   * Cleans up all DOM nodes and event listeners.
   */
  function dispose() {
    if (disposed) return;
    disposed = true;
    active = false;
    transitioning = false;

    clearPointers();
    clearUiTimers();
    syncPillVisibility(false);
    updateCursor();

    pillBtn.removeEventListener('pointerdown', onPillPointerDown);
    pillBtn.removeEventListener('mousedown', onPillMouseDown);
    pillBtn.removeEventListener('click', onPillClick);

    domElement.removeEventListener('pointerdown', onPointerDown);
    domElement.removeEventListener('pointermove', onPointerMove);
    domElement.removeEventListener('pointerup', onPointerEnd);
    domElement.removeEventListener('pointercancel', onPointerEnd);
    domElement.removeEventListener('lostpointercapture', onPointerEnd);
    domElement.removeEventListener('wheel', onWheel);

    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', onWindowKeyDown, true);
    }

    if (rootEl.parentNode) {
      rootEl.parentNode.removeChild(rootEl);
    }
  }

  return {
    enter,
    exit,
    isActive,
    update,
    dispose,
  };
}
