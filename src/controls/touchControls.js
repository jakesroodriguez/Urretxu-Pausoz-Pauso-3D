import '../ui/tokens.css';
import './touchControls.css';
import { isMobileDevice } from '../utils/device.js';

const JOYSTICK_ACTIVE_REF_PX = 112;
const JOYSTICK_MAX_RADIUS_PX = 42;
const JOYSTICK_DEADZONE = 0.12;
const JOYSTICK_AUTO_SPRINT_THRESHOLD = 0.88;
const JOYSTICK_EDGE_MARGIN_PX = 64;

const MAX_LOOK_DELTA_PX = 180;
const PINCH_THRESHOLD_PX = 32;

const SVG_NS = 'http://www.w3.org/2000/svg';

function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

function createSvgIcon(paths, { viewBox = '0 0 24 24', strokeWidth = '1.8' } = {}) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', viewBox);
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', strokeWidth);
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');

  for (const item of paths) {
    const el = document.createElementNS(SVG_NS, item.tag);
    for (const [k, v] of Object.entries(item.attrs)) {
      el.setAttribute(k, v);
    }
    svg.appendChild(el);
  }
  return svg;
}

/**
 * Attaches tactile pointer handlers to an action button so taps fire immediately
 * on pointerdown without double-firing on synthesized click, while preserving
 * keyboard/programmatic clicks and preventing leaks to the 3D canvas or look zone.
 */
function bindTactileButton(btn, onTrigger, isInteractive) {
  let activePointerId = null;
  let suppressNextClick = false;
  let clearSuppressTimer = null;

  const scheduleClearSuppress = () => {
    if (clearSuppressTimer !== null) {
      clearTimeout(clearSuppressTimer);
    }
    clearSuppressTimer = setTimeout(() => {
      suppressNextClick = false;
      clearSuppressTimer = null;
    }, 120);
  };

  const release = () => {
    activePointerId = null;
    btn.classList.remove('is-pressed');
  };

  const handlePointerDown = (e) => {
    if (!isInteractive() || btn.disabled) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    e.stopPropagation();
    e.preventDefault();

    activePointerId = e.pointerId;
    suppressNextClick = true;
    btn.classList.add('is-pressed');
    onTrigger();
  };

  const handlePointerEnd = (e) => {
    e.stopPropagation();
    if (activePointerId !== null && e.pointerId === activePointerId) {
      release();
      scheduleClearSuppress();
    }
  };

  const handleMouseDown = (e) => {
    e.stopPropagation();
  };

  const handleClick = (e) => {
    e.stopPropagation();
    if (!isInteractive() || btn.disabled) return;
    if (suppressNextClick) {
      suppressNextClick = false;
      if (clearSuppressTimer !== null) {
        clearTimeout(clearSuppressTimer);
        clearSuppressTimer = null;
      }
      return;
    }
    onTrigger();
  };

  btn.addEventListener('pointerdown', handlePointerDown);
  btn.addEventListener('pointerup', handlePointerEnd);
  btn.addEventListener('pointercancel', handlePointerEnd);
  btn.addEventListener('pointerleave', handlePointerEnd);
  btn.addEventListener('mousedown', handleMouseDown);
  btn.addEventListener('click', handleClick);

  return {
    release,
    dispose() {
      if (clearSuppressTimer !== null) {
        clearTimeout(clearSuppressTimer);
        clearSuppressTimer = null;
      }
      btn.removeEventListener('pointerdown', handlePointerDown);
      btn.removeEventListener('pointerup', handlePointerEnd);
      btn.removeEventListener('pointercancel', handlePointerEnd);
      btn.removeEventListener('pointerleave', handlePointerEnd);
      btn.removeEventListener('mousedown', handleMouseDown);
      btn.removeEventListener('click', handleClick);
    },
  };
}

export function createTouchControls(rootEl, callbacks = {}) {
  const {
    onMove,
    onLookDelta,
    onLookEnd,
    onJump,
    onWave,
    onToggleView,
    onInteract,
    onPinchLens,
  } = callbacks || {};

  const mountTarget = rootEl || document.body;
  if (!mountTarget) {
    throw new Error('Ezin izan da ukipen-kontrolen edukiontzia muntatu.');
  }

  // ---- Internal state ----
  let enabled = isMobileDevice();
  let modalOpen = false;
  let viewMode = 'first';
  let sprintToggled = false;
  let nearbyPoi = null;
  let disposed = false;

  // Dynamic floating left-thumb joystick tracking
  let joyPointerId = null;
  let joyCenterX = 0;
  let joyCenterY = 0;
  let joyMaxRadius = JOYSTICK_MAX_RADIUS_PX;
  let joyX = 0;
  let joyZ = 0;
  let joyAutoSprint = false;
  let lastEmittedActive = false;

  // Dedicated right-side look + optional two-finger pinch-lens tracking
  const lookPointers = new Map();
  let primaryLookId = null;
  let pinchActive = false;
  let pinchStartDist = 0;
  let pinchTriggered = false;

  const isOverlayActive = () => !disposed && enabled && !modalOpen;

  // ---- DOM Construction ----
  const root = document.createElement('div');
  root.className = 'ptc-root';
  root.setAttribute('role', 'region');
  root.setAttribute('aria-label', 'Ukipen-kontrolak');

  // 1. Dedicated Right-Side Touch-Look & Pinch Zone (z-index: 12)
  const lookZoneEl = document.createElement('div');
  lookZoneEl.className = 'ptc-look-zone';
  lookZoneEl.setAttribute('aria-label', 'Kamera biratzeko eremua');
  root.appendChild(lookZoneEl);

  // 2. Dynamic Floating Left-Thumb Joystick Zone (z-index: 18)
  const joyZoneEl = document.createElement('div');
  joyZoneEl.className = 'ptc-joystick-zone';
  joyZoneEl.setAttribute('role', 'group');
  joyZoneEl.setAttribute('aria-label', 'Mugimendu-palanka');
  joyZoneEl.setAttribute('title', 'Arrastatu mugitzeko');

  const joyAnchorEl = document.createElement('div');
  joyAnchorEl.className = 'ptc-joystick-anchor';

  const joyBaseEl = document.createElement('div');
  joyBaseEl.className = 'ptc-joystick-base';

  for (const dir of ['n', 's', 'w', 'e']) {
    const tick = document.createElement('span');
    tick.className = `ptc-joy-tick ptc-joy-tick--${dir}`;
    tick.setAttribute('aria-hidden', 'true');
    joyBaseEl.appendChild(tick);
  }

  const joyKnobEl = document.createElement('div');
  joyKnobEl.className = 'ptc-joystick-knob';
  joyBaseEl.appendChild(joyKnobEl);

  joyAnchorEl.appendChild(joyBaseEl);
  joyZoneEl.appendChild(joyAnchorEl);
  root.appendChild(joyZoneEl);

  // 3. Bottom-Right Matte Hardware Action Arc (z-index: 18)
  const actionsEl = document.createElement('div');
  actionsEl.className = 'ptc-actions';
  actionsEl.setAttribute('role', 'group');
  actionsEl.setAttribute('aria-label', 'Ekintza-botoiak');

  // 3a. Contextual Monument Info Pill (Informazioa) — appears only when near a POI
  const poiBtn = document.createElement('button');
  poiBtn.type = 'button';
  poiBtn.className = 'ptc-btn ptc-btn-poi';
  poiBtn.disabled = true;
  poiBtn.setAttribute('tabindex', '-1');
  poiBtn.setAttribute('aria-label', 'Informazioa');
  poiBtn.setAttribute('title', 'Informazioa');

  const poiIconEl = document.createElement('span');
  poiIconEl.className = 'ptc-poi-icon';
  poiIconEl.setAttribute('aria-hidden', 'true');
  poiIconEl.appendChild(
    createSvgIcon(
      [
        { tag: 'line', attrs: { x1: '12', y1: '11', x2: '12', y2: '17', 'stroke-width': '2.2' } },
        { tag: 'circle', attrs: { cx: '12', cy: '7.5', r: '1.1', fill: 'currentColor', stroke: 'none' } },
      ],
      { strokeWidth: '2' }
    )
  );

  const poiLabelEl = document.createElement('span');
  poiLabelEl.className = 'ptc-poi-label';
  poiLabelEl.textContent = 'Informazioa';

  poiBtn.appendChild(poiIconEl);
  poiBtn.appendChild(poiLabelEl);
  actionsEl.appendChild(poiBtn);

  // 3b. Secondary hardware toggles row: 1./3. + Korrika
  const secondaryRow = document.createElement('div');
  secondaryRow.className = 'ptc-actions-row';

  const cameraBtn = document.createElement('button');
  cameraBtn.type = 'button';
  cameraBtn.className = 'ptc-btn ptc-btn-camera';
  cameraBtn.setAttribute('aria-label', 'Ikuspegia aldatu (1. pertsona)');
  cameraBtn.setAttribute('title', 'Ikuspegia aldatu');

  const cameraModeEl = document.createElement('span');
  cameraModeEl.className = 'ptc-cam-mode';
  cameraModeEl.textContent = '1.';
  cameraBtn.appendChild(cameraModeEl);

  const sprintBtn = document.createElement('button');
  sprintBtn.type = 'button';
  sprintBtn.className = 'ptc-btn ptc-btn-sprint';
  sprintBtn.setAttribute('aria-pressed', 'false');
  sprintBtn.setAttribute('aria-label', 'Korrika modua txandakatu');
  sprintBtn.setAttribute('title', 'Korrika modua');
  sprintBtn.appendChild(
    createSvgIcon(
      [
        { tag: 'polyline', attrs: { points: '13 6 19 12 13 18' } },
        { tag: 'polyline', attrs: { points: '6 6 12 12 6 18' } },
      ],
      { strokeWidth: '1.8' }
    )
  );
  const sprintTextEl = document.createElement('span');
  sprintTextEl.textContent = 'Korrika';
  sprintBtn.appendChild(sprintTextEl);

  secondaryRow.appendChild(cameraBtn);
  secondaryRow.appendChild(sprintBtn);
  actionsEl.appendChild(secondaryRow);

  // 3c. Primary actions within reach of the right thumb
  const primaryRow = document.createElement('div');
  primaryRow.className = 'ptc-actions-row';

  const waveBtn = document.createElement('button');
  waveBtn.type = 'button';
  waveBtn.className = 'ptc-btn ptc-btn-wave';
  waveBtn.textContent = 'Agurtu';
  primaryRow.appendChild(waveBtn);

  const jumpBtn = document.createElement('button');
  jumpBtn.type = 'button';
  jumpBtn.className = 'ptc-btn ptc-btn-jump';
  jumpBtn.setAttribute('aria-label', 'Jauzi egin');
  jumpBtn.setAttribute('title', 'Jauzi egin');
  jumpBtn.appendChild(
    createSvgIcon(
      [
        { tag: 'path', attrs: { d: 'M12 18.5V5.5' } },
        { tag: 'polyline', attrs: { points: '6.5 11 12 5.5 17.5 11' } },
      ],
      { strokeWidth: '1.85' }
    )
  );
  const jumpLabelEl = document.createElement('span');
  jumpLabelEl.className = 'ptc-btn-jump-label';
  jumpLabelEl.textContent = 'Jauzi';
  jumpBtn.appendChild(jumpLabelEl);

  primaryRow.appendChild(jumpBtn);
  actionsEl.appendChild(primaryRow);

  root.appendChild(actionsEl);
  mountTarget.appendChild(root);

  // ---- Helpers ----
  function syncVisibility() {
    const visible = isOverlayActive();
    root.classList.toggle('is-visible', visible);
    root.setAttribute('aria-hidden', String(!visible));
  }

  function syncSprintVisual() {
    const activeSprint =
      joyPointerId !== null && (joyX !== 0 || joyZ !== 0)
        ? sprintToggled || joyAutoSprint
        : false;
    joyBaseEl.classList.toggle('is-sprinting', activeSprint);
    sprintBtn.classList.toggle('is-active', sprintToggled);
    sprintBtn.setAttribute('aria-pressed', String(sprintToggled));
  }

  function emitMoveState(forceZero = false) {
    if (forceZero) {
      lastEmittedActive = false;
      onMove?.({ x: 0, z: 0, sprint: false });
      return;
    }

    const moving = joyX !== 0 || joyZ !== 0;
    const sprint = moving ? sprintToggled || joyAutoSprint : sprintToggled;
    lastEmittedActive = moving || sprint;
    onMove?.({ x: joyX, z: joyZ, sprint });
  }

  function getLookPointerDistance() {
    if (lookPointers.size < 2) return 0;
    const iter = lookPointers.values();
    const a = iter.next().value;
    const b = iter.next().value;
    return Math.hypot(b.x - a.x, b.y - a.y);
  }

  function updateJoystickFromClient(clientX, clientY) {
    const dx = clientX - joyCenterX;
    const dy = clientY - joyCenterY;
    const dist = Math.hypot(dx, dy);
    const maxR = joyMaxRadius > 0 ? joyMaxRadius : JOYSTICK_MAX_RADIUS_PX;
    const clampedDist = Math.min(dist, maxR);

    let knobX = 0;
    let knobY = 0;
    if (dist > 1e-4) {
      const inv = 1 / dist;
      knobX = dx * inv * clampedDist;
      knobY = dy * inv * clampedDist;
    }

    joyKnobEl.style.transform = `translate3d(${knobX.toFixed(1)}px, ${knobY.toFixed(1)}px, 0) scale(1)`;

    const rawMag = clamp(dist / maxR, 0, 1);
    if (rawMag <= JOYSTICK_DEADZONE || dist <= 1e-4) {
      joyX = 0;
      joyZ = 0;
      joyAutoSprint = false;
    } else {
      const scaledMag = (rawMag - JOYSTICK_DEADZONE) / (1 - JOYSTICK_DEADZONE);
      const nx = dx / dist;
      const ny = dy / dist;
      // Right is +x; dragging UP (negative screen dy) is +z (forward)
      joyX = clamp(nx * scaledMag, -1, 1);
      joyZ = clamp(-ny * scaledMag, -1, 1);
      joyAutoSprint = rawMag > JOYSTICK_AUTO_SPRINT_THRESHOLD;
    }

    syncSprintVisual();
    emitMoveState(false);
  }

  function resetJoystick(emitIfNeeded = true) {
    const hadJoy =
      joyPointerId !== null || joyX !== 0 || joyZ !== 0 || joyAutoSprint || lastEmittedActive;
    if (joyPointerId !== null) {
      try {
        joyZoneEl.releasePointerCapture(joyPointerId);
      } catch {
        // Ignore if capture was already released or synthetic pointer was used
      }
    }
    joyPointerId = null;
    joyX = 0;
    joyZ = 0;
    joyAutoSprint = false;

    joyKnobEl.classList.remove('is-dragging');
    joyKnobEl.style.transform = '';
    joyBaseEl.classList.remove('is-active', 'is-sprinting');
    joyBaseEl.style.transform = '';

    if (emitIfNeeded && hadJoy) {
      emitMoveState(true);
    }
  }

  function resetLook(notifyEnd = true) {
    const wasLooking = !pinchActive && primaryLookId !== null;
    for (const id of lookPointers.keys()) {
      try {
        lookZoneEl.releasePointerCapture(id);
      } catch {
        // Ignore if capture was already released
      }
    }
    lookPointers.clear();
    primaryLookId = null;
    pinchActive = false;
    pinchStartDist = 0;
    pinchTriggered = false;
    lookZoneEl.classList.remove('is-looking');

    if (notifyEnd && wasLooking) {
      onLookEnd?.();
    }
  }

  // ---- Dynamic Floating Joystick Pointer Handler ----
  const handleJoyPointerDown = (e) => {
    if (!isOverlayActive()) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (joyPointerId !== null || lookPointers.has(e.pointerId)) return;

    e.stopPropagation();
    e.preventDefault();

    const vw = window.innerWidth || 375;
    const vh = window.innerHeight || 667;
    const anchorRect = joyAnchorEl.getBoundingClientRect();
    const restCenterX = anchorRect.left + anchorRect.width * 0.5;
    const restCenterY = anchorRect.top + anchorRect.height * 0.5;

    // Clamp active floating center >= 64px from every viewport edge
    const minEdge = JOYSTICK_EDGE_MARGIN_PX;
    joyCenterX = clamp(e.clientX, minEdge, Math.max(minEdge, vw - minEdge));
    joyCenterY = clamp(e.clientY, minEdge, Math.max(minEdge, vh - minEdge));

    const activeRingSize = joyBaseEl.offsetWidth || JOYSTICK_ACTIVE_REF_PX;
    joyMaxRadius = clamp(
      Math.round(activeRingSize * (JOYSTICK_MAX_RADIUS_PX / JOYSTICK_ACTIVE_REF_PX)),
      36,
      JOYSTICK_MAX_RADIUS_PX
    );

    const offsetX = joyCenterX - restCenterX;
    const offsetY = joyCenterY - restCenterY;

    joyPointerId = e.pointerId;
    joyBaseEl.classList.add('is-active');
    joyBaseEl.style.transform = `translate3d(${offsetX.toFixed(1)}px, ${offsetY.toFixed(1)}px, 0) scale(1)`;
    joyKnobEl.classList.add('is-dragging');

    try {
      joyZoneEl.setPointerCapture(e.pointerId);
    } catch {
      // Synthetic PointerEvent fallback relies on window listeners
    }

    updateJoystickFromClient(e.clientX, e.clientY);
  };

  // ---- Right-Side Look & Pinch Pointer Handler ----
  const handleLookPointerDown = (e) => {
    if (!isOverlayActive()) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (e.pointerId === joyPointerId || lookPointers.has(e.pointerId)) return;
    if (lookPointers.size >= 2) return;

    e.stopPropagation();
    e.preventDefault();

    lookPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    try {
      lookZoneEl.setPointerCapture(e.pointerId);
    } catch {
      // Synthetic PointerEvent fallback relies on window listeners
    }

    if (lookPointers.size === 1) {
      primaryLookId = e.pointerId;
      pinchActive = false;
      pinchTriggered = false;
      lookZoneEl.classList.add('is-looking');
    } else if (lookPointers.size === 2) {
      // Second finger landed: enter clean pinch gesture without camera rotation jitter
      const wasLooking = !pinchActive && primaryLookId !== null;
      pinchActive = true;
      pinchTriggered = false;
      pinchStartDist = getLookPointerDistance();
      lookZoneEl.classList.remove('is-looking');
      if (wasLooking) {
        onLookEnd?.();
      }
    }
  };

  const stopBubble = (e) => {
    e.stopPropagation();
  };

  const preventContextMenu = (e) => {
    e.preventDefault();
  };

  // ---- Global Passive Pointer Listeners (independent multi-touch dispatch) ----
  const handleWindowPointerMove = (e) => {
    if (disposed) return;

    if (joyPointerId !== null && e.pointerId === joyPointerId) {
      e.stopPropagation();
      updateJoystickFromClient(e.clientX, e.clientY);
      return;
    }

    const tracked = lookPointers.get(e.pointerId);
    if (!tracked) return;

    e.stopPropagation();
    const prevX = tracked.x;
    const prevY = tracked.y;
    tracked.x = e.clientX;
    tracked.y = e.clientY;

    if (pinchActive) {
      if (lookPointers.size === 2 && !pinchTriggered) {
        const dist = getLookPointerDistance();
        const deltaDist = dist - pinchStartDist;
        if (deltaDist < -PINCH_THRESHOLD_PX) {
          pinchTriggered = true;
          onPinchLens?.('0.5x');
        } else if (deltaDist > PINCH_THRESHOLD_PX) {
          pinchTriggered = true;
          onPinchLens?.('1x');
        }
      }
      return;
    }

    if (lookPointers.size === 1 && e.pointerId === primaryLookId) {
      const dx = clamp(e.clientX - prevX, -MAX_LOOK_DELTA_PX, MAX_LOOK_DELTA_PX);
      const dy = clamp(e.clientY - prevY, -MAX_LOOK_DELTA_PX, MAX_LOOK_DELTA_PX);
      if (dx !== 0 || dy !== 0) {
        onLookDelta?.(dx, dy);
      }
    }
  };

  const handleWindowPointerEnd = (e) => {
    if (disposed) return;

    if (joyPointerId !== null && e.pointerId === joyPointerId) {
      e.stopPropagation();
      resetJoystick(true);
      return;
    }

    if (!lookPointers.has(e.pointerId)) return;

    e.stopPropagation();
    try {
      lookZoneEl.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if capture was already released
    }
    lookPointers.delete(e.pointerId);

    if (lookPointers.size === 0) {
      const wasLooking = !pinchActive && primaryLookId !== null;
      primaryLookId = null;
      pinchActive = false;
      pinchStartDist = 0;
      pinchTriggered = false;
      lookZoneEl.classList.remove('is-looking');
      if (wasLooking) {
        onLookEnd?.();
      }
    }
    // Note: if 1 finger remains while pinchActive is true, keep pinchActive locked
    // until both fingers lift so lifting fingers slightly staggered never jerks the camera.
  };

  // ---- Tactile Action Button Bindings ----
  const jumpBinding = bindTactileButton(
    jumpBtn,
    () => {
      onJump?.();
    },
    isOverlayActive
  );

  const waveBinding = bindTactileButton(waveBtn, () => onWave?.(), isOverlayActive);

  const sprintBinding = bindTactileButton(
    sprintBtn,
    () => {
      sprintToggled = !sprintToggled;
      syncSprintVisual();
      emitMoveState(false);
    },
    isOverlayActive
  );

  const cameraBinding = bindTactileButton(
    cameraBtn,
    () => {
      onToggleView?.();
    },
    isOverlayActive
  );

  const poiBinding = bindTactileButton(
    poiBtn,
    () => {
      if (!nearbyPoi) return;
      onInteract?.();
    },
    isOverlayActive
  );

  function resetAllTouches() {
    resetJoystick(true);
    resetLook(true);
    jumpBinding.release();
    waveBinding.release();
    sprintBinding.release();
    cameraBinding.release();
    poiBinding.release();
  }

  const handleWindowBlur = () => {
    resetAllTouches();
  };

  const handleOrientationChange = () => {
    resetAllTouches();
  };

  const handleVisibilityChange = () => {
    if (document.hidden) {
      resetAllTouches();
    }
  };

  // ---- Attach Event Listeners ----
  root.addEventListener('contextmenu', preventContextMenu);

  joyZoneEl.addEventListener('pointerdown', handleJoyPointerDown);
  joyZoneEl.addEventListener('mousedown', stopBubble);
  joyZoneEl.addEventListener('click', stopBubble);

  lookZoneEl.addEventListener('pointerdown', handleLookPointerDown);
  lookZoneEl.addEventListener('mousedown', stopBubble);
  lookZoneEl.addEventListener('click', stopBubble);

  window.addEventListener('pointermove', handleWindowPointerMove, { passive: true });
  window.addEventListener('pointerup', handleWindowPointerEnd, { passive: true });
  window.addEventListener('pointercancel', handleWindowPointerEnd, { passive: true });
  window.addEventListener('blur', handleWindowBlur);
  window.addEventListener('orientationchange', handleOrientationChange);
  document.addEventListener('visibilitychange', handleVisibilityChange);

  // Apply initial visibility
  syncVisibility();

  // ---- Public API ----
  return {
    setEnabled(nextEnabled) {
      if (disposed) return;
      const next = Boolean(nextEnabled);
      if (next === enabled) return;
      enabled = next;
      if (!enabled) {
        resetAllTouches();
      }
      syncVisibility();
    },

    isEnabled() {
      return enabled;
    },

    toggle() {
      if (disposed) return false;
      this.setEnabled(!enabled);
      return enabled;
    },

    setViewMode(mode) {
      if (disposed) return;
      viewMode = mode === 'third' ? 'third' : 'first';
      const isThird = viewMode === 'third';
      cameraModeEl.textContent = isThird ? '3.' : '1.';
      cameraBtn.classList.toggle('is-third', isThird);
      cameraBtn.setAttribute(
        'aria-label',
        isThird ? 'Ikuspegia aldatu (3. pertsona)' : 'Ikuspegia aldatu (1. pertsona)'
      );
    },

    setNearbyPoi(poi) {
      if (disposed) return;
      nearbyPoi = poi && typeof poi === 'object' ? poi : null;

      if (nearbyPoi) {
        const shortLabel =
          (typeof nearbyPoi.shortTitle === 'string' && nearbyPoi.shortTitle.trim()) ||
          (typeof nearbyPoi.title === 'string' && nearbyPoi.title.trim()) ||
          'Informazioa';
        const fullTitle =
          (typeof nearbyPoi.title === 'string' && nearbyPoi.title.trim()) || shortLabel;

        poiLabelEl.textContent = shortLabel;
        poiBtn.setAttribute('aria-label', `Informazioa ireki: ${fullTitle}`);
        poiBtn.setAttribute('title', fullTitle);
        poiBtn.disabled = false;
        poiBtn.removeAttribute('tabindex');
        poiBtn.classList.add('is-visible');
      } else {
        poiBtn.classList.remove('is-visible', 'is-pressed');
        poiBtn.disabled = true;
        poiBtn.setAttribute('tabindex', '-1');
        poiBtn.setAttribute('aria-label', 'Informazioa');
        poiBtn.setAttribute('title', 'Informazioa');
      }
    },

    setModalOpen(isOpen) {
      if (disposed) return;
      const next = Boolean(isOpen);
      if (next === modalOpen) return;
      modalOpen = next;
      if (modalOpen) {
        resetAllTouches();
      }
      syncVisibility();
    },

    dispose() {
      if (disposed) return;
      resetAllTouches();
      disposed = true;

      jumpBinding.dispose();
      waveBinding.dispose();
      sprintBinding.dispose();
      cameraBinding.dispose();
      poiBinding.dispose();

      root.removeEventListener('contextmenu', preventContextMenu);
      joyZoneEl.removeEventListener('pointerdown', handleJoyPointerDown);
      joyZoneEl.removeEventListener('mousedown', stopBubble);
      joyZoneEl.removeEventListener('click', stopBubble);

      lookZoneEl.removeEventListener('pointerdown', handleLookPointerDown);
      lookZoneEl.removeEventListener('mousedown', stopBubble);
      lookZoneEl.removeEventListener('click', stopBubble);

      window.removeEventListener('pointermove', handleWindowPointerMove);
      window.removeEventListener('pointerup', handleWindowPointerEnd);
      window.removeEventListener('pointercancel', handleWindowPointerEnd);
      window.removeEventListener('blur', handleWindowBlur);
      window.removeEventListener('orientationchange', handleOrientationChange);
      document.removeEventListener('visibilitychange', handleVisibilityChange);

      if (root.parentNode) {
        root.parentNode.removeChild(root);
      }
    },
  };
}
