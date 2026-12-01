import * as THREE from 'three';
import '../ui/tokens.css';
import './musicHunt.css';
import { createFireworks } from './fireworks.js';

const COLLECT_RADIUS = 2.1;
const COLLECT_RADIUS_SQ = COLLECT_RADIUS * COLLECT_RADIUS;
const COLLECT_ANIM_DURATION = 0.42;
const NOTE_EMISSIVE_HEX = 0xffd60a;
const VOXEL_SIZE = 0.088;

// 5 real walkable spots across Plaza Iparragirre (100% Euskara labels)
const NOTE_SPOTS = [
  {
    id: 'eliza-ataria',
    name: 'San Martin Eliza ataria',
    position: [-9.5, 1.35, -10.2],
  },
  {
    id: 'udaletxeko-arkupeak',
    name: 'Udaletxeko arkupeak',
    position: [9.2, 1.35, 2.5],
  },
  {
    id: 'iparragirre-atzean',
    name: 'Iparragirreren atzean',
    position: [-1.2, 1.35, -7.2],
  },
  {
    id: 'mendebaldeko-eserlekuak',
    name: 'Mendebaldeko eserlekuak',
    position: [-13.0, 1.35, 7.0],
  },
  {
    id: 'hegoaldeko-sarrera',
    name: 'Hegoaldeko sarrera',
    position: [3.5, 1.35, 12.0],
  },
];

// Voxel eighth-note (kortxea) grid offsets [gx, gy]
const VOXEL_NOTE_CELLS = [
  // Note head (bottom-left)
  [-2, -2],
  [-1, -2],
  [0, -2],
  [-2, -1],
  [-1, -1],
  [0, -1],
  // Vertical stem
  [0, 0],
  [0, 1],
  [0, 2],
  [0, 3],
  [0, 4],
  // Top flag
  [1, 4],
  [1, 3],
  [2, 3],
  [2, 2],
];

function markNoCollision(root) {
  root.traverse((obj) => {
    obj.userData.noCollision = true;
    obj.castShadow = false;
    obj.receiveShadow = false;
  });
}

function stopCanvasEvents(el) {
  const stop = (e) => e.stopPropagation();
  el.addEventListener('pointerdown', stop);
  el.addEventListener('pointerup', stop);
  el.addEventListener('mousedown', stop);
  el.addEventListener('click', stop);
}

/**
 * Creates the golden voxel musical note treasure hunt across Plaza Iparragirre.
 * Auto-collects notes within < 2.1m, updates the Liquid Glass `🎵 X/5` pill,
 * and triggers celebratory Basque fireworks + `onComplete` at 5/5.
 */
export function createMusicHunt({
  scene,
  hudRoot,
  onCollect,
  onComplete,
  fireworks: externalFireworks,
  onBurst,
} = {}) {
  if (!scene) {
    throw new Error('createMusicHunt: beharrezkoa da baliozko Three.js scene bat pasatzea.');
  }
  if (!hudRoot) {
    throw new Error('createMusicHunt: beharrezkoa da baliozko hudRoot edukiontzi bat pasatzea.');
  }

  let disposed = false;
  let hidden = false;
  let popoverOpen = false;
  let elapsed = 0;
  let collectedCount = 0;
  let completed = false;
  let bumpTimer = null;
  let bannerTimer = null;

  const totalNotes = NOTE_SPOTS.length;

  // Fireworks controller (uses internal voxel fireworks unless external instance provided)
  const ownsFireworks = !externalFireworks;
  const fireworks = externalFireworks || createFireworks({ scene, onBurst });

  // =========================================================
  // 1. BUILD 5 GOLDEN VOXEL MUSICAL NOTES IN 3D
  // =========================================================
  const notesRoot = new THREE.Group();
  notesRoot.name = 'music-hunt-notes-root';
  notesRoot.userData.noCollision = true;

  const voxelGeo = new THREE.BoxGeometry(VOXEL_SIZE, VOXEL_SIZE, VOXEL_SIZE * 1.45);
  const ringGeo = new THREE.RingGeometry(0.35, 0.44, 24);
  ringGeo.rotateX(-Math.PI / 2);

  const noteMat = new THREE.MeshStandardMaterial({
    color: NOTE_EMISSIVE_HEX,
    emissive: NOTE_EMISSIVE_HEX,
    emissiveIntensity: 0.78,
    metalness: 0.36,
    roughness: 0.24,
  });

  const ringMats = [];
  const noteEntries = NOTE_SPOTS.map((spot, index) => {
    const [x, baseY, z] = spot.position;

    const anchorGroup = new THREE.Group();
    anchorGroup.name = `music-note-${spot.id}`;
    anchorGroup.position.set(x, 0, z);

    const spinGroup = new THREE.Group();
    spinGroup.position.y = baseY;

    for (let c = 0; c < VOXEL_NOTE_CELLS.length; c += 1) {
      const [gx, gy] = VOXEL_NOTE_CELLS[c];
      const voxelMesh = new THREE.Mesh(voxelGeo, noteMat);
      voxelMesh.position.set(gx * VOXEL_SIZE, (gy - 1) * VOXEL_SIZE, 0);
      spinGroup.add(voxelMesh);
    }

    const ringMat = new THREE.MeshBasicMaterial({
      color: NOTE_EMISSIVE_HEX,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    ringMats.push(ringMat);

    const groundRing = new THREE.Mesh(ringGeo, ringMat);
    groundRing.position.y = 0.035;

    anchorGroup.add(spinGroup);
    anchorGroup.add(groundRing);
    markNoCollision(anchorGroup);
    notesRoot.add(anchorGroup);

    return {
      index,
      id: spot.id,
      name: spot.name,
      x,
      baseY,
      z,
      phase: index * 1.25,
      anchorGroup,
      spinGroup,
      ringMat,
      collected: false,
      collectAnim: 0,
    };
  });

  markNoCollision(notesRoot);
  scene.add(notesRoot);

  // =========================================================
  // 2. BUILD COMPACT LIQUID GLASS PILL (`🎵 X/5`) + CHECKLIST
  // =========================================================
  const uiRoot = document.createElement('div');
  uiRoot.className = 'mh-root';
  uiRoot.innerHTML = `
    <button
      type="button"
      class="mh-pill"
      data-mh="pill"
      aria-expanded="false"
      aria-label="Musika noten bilaketa: 0/${totalNotes}"
      title="Urrezko doinuak (${totalNotes})"
    >
      <span class="mh-pill-text" data-mh="pill-text">🎵 0/${totalNotes}</span>
      <span class="mh-pill-dots" aria-hidden="true">
        ${NOTE_SPOTS.map((_, i) => `<span class="mh-pill-dot" data-mh-dot="${i}"></span>`).join('')}
      </span>
    </button>

    <aside
      class="mh-popover"
      data-mh="popover"
      role="region"
      aria-label="Urrezko doinuen zerrenda"
      aria-hidden="true"
    >
      <div class="mh-pop-header">
        <h3 class="mh-pop-title">Urrezko Doinuak</h3>
        <span class="mh-pop-badge" data-mh="badge">${totalNotes} falta dira</span>
      </div>
      <p class="mh-pop-sub">Hurbildu plazako 5 urrezko musika-notetara biltzeko.</p>
      <ul class="mh-spot-list" data-mh="spot-list">
        ${NOTE_SPOTS.map(
          (spot, i) => `
          <li class="mh-spot-item" data-mh-spot="${i}">
            <span class="mh-spot-check" data-mh-check="${i}" aria-hidden="true">${i + 1}</span>
            <span class="mh-spot-name">${spot.name}</span>
          </li>`
        ).join('')}
      </ul>
      <div class="mh-pop-actions">
        <button type="button" class="mh-pop-btn mh-pop-btn--fireworks" data-mh="fireworks-btn" hidden>
          🎆 Su-festak bota
        </button>
        <button type="button" class="mh-pop-btn" data-mh="reset-btn">
          Berriz hasi
        </button>
      </div>
    </aside>

    <div class="mh-banner" data-mh="banner" role="status" aria-live="polite">
      <span data-mh="banner-text"></span>
    </div>
  `;

  hudRoot.appendChild(uiRoot);

  const pillBtn = uiRoot.querySelector('[data-mh="pill"]');
  const pillTextEl = uiRoot.querySelector('[data-mh="pill-text"]');
  const dotEls = Array.from(uiRoot.querySelectorAll('[data-mh-dot]'));
  const popoverEl = uiRoot.querySelector('[data-mh="popover"]');
  const badgeEl = uiRoot.querySelector('[data-mh="badge"]');
  const spotEls = Array.from(uiRoot.querySelectorAll('[data-mh-spot]'));
  const checkEls = Array.from(uiRoot.querySelectorAll('[data-mh-check]'));
  const fireworksBtn = uiRoot.querySelector('[data-mh="fireworks-btn"]');
  const resetBtn = uiRoot.querySelector('[data-mh="reset-btn"]');
  const bannerEl = uiRoot.querySelector('[data-mh="banner"]');
  const bannerTextEl = uiRoot.querySelector('[data-mh="banner-text"]');

  stopCanvasEvents(pillBtn);
  stopCanvasEvents(popoverEl);

  function showBanner(message, isComplete = false, durationMs = 2800) {
    if (disposed || hidden) return;
    bannerTextEl.textContent = message;
    bannerEl.classList.toggle('is-complete', isComplete);
    bannerEl.classList.add('is-visible');

    if (bannerTimer) clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => {
      bannerEl.classList.remove('is-visible');
      bannerTimer = null;
    }, durationMs);
  }

  function triggerPillBump() {
    pillBtn.classList.remove('is-bump');
    // Force reflow only on discrete collection events (never per-frame)
    void pillBtn.offsetWidth;
    pillBtn.classList.add('is-bump');
    if (bumpTimer) clearTimeout(bumpTimer);
    bumpTimer = setTimeout(() => {
      pillBtn.classList.remove('is-bump');
      bumpTimer = null;
    }, 440);
  }

  function setPopoverOpen(open) {
    const next = Boolean(open) && !hidden && !disposed;
    if (next === popoverOpen) return;
    popoverOpen = next;
    popoverEl.classList.toggle('is-open', popoverOpen);
    popoverEl.setAttribute('aria-hidden', popoverOpen ? 'false' : 'true');
    pillBtn.classList.toggle('is-open', popoverOpen);
    pillBtn.setAttribute('aria-expanded', popoverOpen ? 'true' : 'false');
  }

  function syncHud() {
    pillTextEl.textContent = `🎵 ${collectedCount}/${totalNotes}`;
    pillBtn.setAttribute(
      'aria-label',
      `Musika noten bilaketa: ${collectedCount}/${totalNotes}`
    );
    pillBtn.classList.toggle('is-complete', completed);

    const remaining = totalNotes - collectedCount;
    badgeEl.textContent = completed
      ? `Osatuta · ${totalNotes}/${totalNotes}`
      : `${remaining} falta dira`;
    badgeEl.classList.toggle('is-complete', completed);

    fireworksBtn.hidden = !completed;

    for (let i = 0; i < noteEntries.length; i += 1) {
      const found = noteEntries[i].collected;
      if (dotEls[i]) {
        dotEls[i].classList.toggle('is-found', found);
      }
      if (spotEls[i]) {
        spotEls[i].classList.toggle('is-found', found);
      }
      if (checkEls[i]) {
        checkEls[i].textContent = found ? '✓' : String(i + 1);
      }
    }
  }

  // Reusable callback payloads to avoid per-collection churn
  const _collectPayload = {
    id: '',
    name: '',
    index: 0,
    collected: 0,
    total: totalNotes,
  };
  const _completePayload = {
    collected: totalNotes,
    total: totalNotes,
  };

  function collectNote(index) {
    const entry = noteEntries[index];
    if (!entry || entry.collected) return;

    entry.collected = true;
    entry.collectAnim = 0.0001;
    collectedCount += 1;

    if (collectedCount >= totalNotes) {
      completed = true;
    }

    syncHud();
    triggerPillBump();

    if (typeof onCollect === 'function') {
      _collectPayload.id = entry.id;
      _collectPayload.name = entry.name;
      _collectPayload.index = entry.index;
      _collectPayload.collected = collectedCount;
      _collectPayload.total = totalNotes;
      onCollect(_collectPayload);
    }

    if (completed) {
      showBanner(
        `🎆 Zorionak! ${totalNotes}/${totalNotes} doinuak bilduta — Su-festak hasi dira!`,
        true,
        5200
      );
      if (fireworks) {
        fireworks.startShow(18);
      }
      if (typeof onComplete === 'function') {
        _completePayload.collected = collectedCount;
        _completePayload.total = totalNotes;
        onComplete(_completePayload);
      }
    } else {
      showBanner(
        `🎵 Nota bilduta: ${entry.name} (${collectedCount}/${totalNotes})`,
        false,
        2800
      );
    }
  }

  // =========================================================
  // 3. UI INTERACTION HANDLERS
  // =========================================================
  const handlePillClick = (e) => {
    e.stopPropagation();
    pillBtn.blur();
    setPopoverOpen(!popoverOpen);
  };

  const handleResetClick = (e) => {
    e.stopPropagation();
    resetBtn.blur();
    reset();
    showBanner('🎵 Bilaketa berriz hasi da (0/5)', false, 2200);
  };

  const handleFireworksClick = (e) => {
    e.stopPropagation();
    fireworksBtn.blur();
    if (fireworks) {
      fireworks.startShow(18);
      showBanner('🎆 Su-festak piztu dira Iparragirre Plazan!', true, 3200);
    }
  };

  const handleDocumentPointerDown = (e) => {
    if (!popoverOpen) return;
    if (pillBtn.contains(e.target) || popoverEl.contains(e.target)) return;
    setPopoverOpen(false);
  };

  const handleWindowKeyDown = (e) => {
    if (e.code === 'Escape' && popoverOpen) {
      setPopoverOpen(false);
    }
  };

  pillBtn.addEventListener('click', handlePillClick);
  resetBtn.addEventListener('click', handleResetClick);
  fireworksBtn.addEventListener('click', handleFireworksClick);
  document.addEventListener('pointerdown', handleDocumentPointerDown, true);
  window.addEventListener('keydown', handleWindowKeyDown);

  // =========================================================
  // 4. PUBLIC API (ZERO PER-FRAME ALLOCATIONS IN update)
  // =========================================================
  function update(dt, context) {
    if (disposed) return;

    const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.05) : 0;
    elapsed += step;

    // Extract playerPos cleanly without allocating objects
    let px = NaN;
    let py = NaN;
    let pz = NaN;
    const rawPos =
      context && context.playerPos !== undefined ? context.playerPos : context;

    if (rawPos) {
      if (Array.isArray(rawPos)) {
        px = rawPos[0];
        py = rawPos[1];
        pz = rawPos[2];
      } else if (typeof rawPos === 'object') {
        px = rawPos.x;
        py = rawPos.y;
        pz = rawPos.z;
      }
    }

    const hasValidPos = Number.isFinite(px) && Number.isFinite(pz);
    const hasValidY = Number.isFinite(py);

    for (let i = 0; i < noteEntries.length; i += 1) {
      const entry = noteEntries[i];

      if (!entry.collected) {
        // Gentle floating bob + crisp voxel rotation
        entry.spinGroup.position.y =
          entry.baseY + Math.sin(elapsed * 2.4 + entry.phase) * 0.13;
        entry.spinGroup.rotation.y += step * 1.65;
        entry.spinGroup.rotation.z =
          Math.sin(elapsed * 1.8 + entry.phase) * 0.08;
        entry.ringMat.opacity =
          0.32 + 0.18 * Math.sin(elapsed * 2.8 + entry.phase);

        if (!hidden && hasValidPos) {
          const dx = px - entry.x;
          const dz = pz - entry.z;
          const distSq = dx * dx + dz * dz;
          if (
            distSq < COLLECT_RADIUS_SQ &&
            (!hasValidY || Math.abs(py + 1.0 - entry.baseY) < 2.8)
          ) {
            collectNote(i);
          }
        }
      } else if (entry.collectAnim > 0 && entry.collectAnim < 1) {
        entry.collectAnim = Math.min(
          1,
          entry.collectAnim + step / COLLECT_ANIM_DURATION
        );
        const t = entry.collectAnim;
        const popScale =
          t < 0.25 ? 1 + (t / 0.25) * 0.34 : 1.34 * (1 - (t - 0.25) / 0.75);
        const scaleVal = popScale > 0.001 ? popScale : 0.001;

        entry.spinGroup.scale.set(scaleVal, scaleVal, scaleVal);
        entry.spinGroup.position.y = entry.baseY + t * 0.65;
        entry.spinGroup.rotation.y += step * 11.0;
        entry.ringMat.opacity = 0.42 * (1 - t);

        if (t >= 1) {
          entry.anchorGroup.visible = false;
        }
      }
    }

    if (ownsFireworks && fireworks) {
      fireworks.update(step);
    }
  }

  function reset() {
    if (disposed) return;
    collectedCount = 0;
    completed = false;

    for (let i = 0; i < noteEntries.length; i += 1) {
      const entry = noteEntries[i];
      entry.collected = false;
      entry.collectAnim = 0;
      entry.anchorGroup.visible = true;
      entry.spinGroup.scale.set(1, 1, 1);
      entry.spinGroup.position.y = entry.baseY;
      entry.spinGroup.rotation.set(0, entry.phase, 0);
      entry.ringMat.opacity = 0.42;
    }

    syncHud();
  }

  function getProgress() {
    return {
      collected: collectedCount,
      total: totalNotes,
      completed,
      remaining: totalNotes - collectedCount,
      notes: noteEntries.map((entry) => ({
        id: entry.id,
        name: entry.name,
        collected: entry.collected,
      })),
    };
  }

  function setHidden(nextHidden) {
    if (disposed) return;
    hidden = Boolean(nextHidden);
    notesRoot.visible = !hidden;
    uiRoot.classList.toggle('is-hidden', hidden);
    if (hidden) {
      setPopoverOpen(false);
      bannerEl.classList.remove('is-visible');
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;

    if (bumpTimer) {
      clearTimeout(bumpTimer);
      bumpTimer = null;
    }
    if (bannerTimer) {
      clearTimeout(bannerTimer);
      bannerTimer = null;
    }

    pillBtn.removeEventListener('click', handlePillClick);
    resetBtn.removeEventListener('click', handleResetClick);
    fireworksBtn.removeEventListener('click', handleFireworksClick);
    document.removeEventListener('pointerdown', handleDocumentPointerDown, true);
    window.removeEventListener('keydown', handleWindowKeyDown);

    if (notesRoot.parent) {
      notesRoot.parent.remove(notesRoot);
    }

    voxelGeo.dispose();
    ringGeo.dispose();
    noteMat.dispose();
    for (let i = 0; i < ringMats.length; i += 1) {
      ringMats[i].dispose();
    }

    if (ownsFireworks && fireworks) {
      fireworks.dispose();
    }

    if (uiRoot.parentNode) {
      uiRoot.parentNode.removeChild(uiRoot);
    }
  }

  syncHud();

  return {
    update,
    reset,
    getProgress,
    setHidden,
    dispose,
  };
}
