import './tokens.css';
import './hud.css';
import { isMobileDevice } from '../utils/device.js';
import { formatHourHHMM } from '../scene/lighting/urretxuSolarClock.js';

const DEFAULT_BOUNDS = {
  minX: -25.5,
  maxX: 25.0,
  minZ: -25.0,
  maxZ: 25.5,
  groundY: 0.0,
};

const DEFAULT_LANDMARKS = [
  { id: 'centro', name: 'Plazaren Erdia', key: '1', mapPos: [0, 0] },
  { id: 'iglesia', name: 'San Martin Eliza', key: '2', mapPos: [0, -18] },
  { id: 'ayuntamiento', name: 'Udaletxea', key: '3', mapPos: [18, 0] },
  { id: 'monumento', name: 'Iparragirre', key: '4', mapPos: [-12, 8] },
];

const MINIMAP_INTERVAL_MS = 44; // ~22.7 Hz throttle cap (perf_spec §4)
const DEFAULT_MAP_CAPTION = 'Iparragirre Plaza · Sakatu joateko';

const ICONS = {
  map: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21"/><line x1="9" y1="3" x2="9" y2="18"/><line x1="15" y1="6" x2="15" y2="21"/></svg>`,
  sliders: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="4" y1="6" x2="20" y2="6"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="18" x2="20" y2="18"/><circle cx="9" cy="6" r="2" fill="currentColor" stroke="none"/><circle cx="15" cy="12" r="2" fill="currentColor" stroke="none"/><circle cx="11" cy="18" r="2" fill="currentColor" stroke="none"/></svg>`,
  sun: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M5.28 5.28l1.42 1.42M17.3 17.3l1.42 1.42M2.5 12h2M19.5 12h2M5.28 18.72l1.42-1.42M17.3 6.7l1.42-1.42"/></svg>`,
  sunset: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 9V3M5.5 11.5l1.4 1.4M18.5 11.5l-1.4 1.4M3 17h18M7 17a5 5 0 0 1 10 0M6 20.5h12"/></svg>`,
  moon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z"/></svg>`,
  close: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>`,
  chevronRight: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>`,
  alert: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"/><path d="M12 9v4M12 17h.01"/></svg>`,
};

const DESKTOP_CONTROLS = [
  { desc: 'Ibili', keys: ['W', 'A', 'S', 'D'] },
  { desc: 'Ingurura begiratu', keys: ['Sagua'] },
  { desc: 'Korrika egin', keys: ['Shift'] },
  { desc: 'Jauzi egin', keys: ['Zuriunea'] },
  { desc: 'Informazioa ikusi', keys: ['E'] },
  { desc: 'Ikuspegia / Tokiak', keys: ['V', '1–4'] },
];

const TOUCH_CONTROLS_GUIDE = [
  { desc: 'Ibili eta korrika', gesture: 'Ezkerreko erpurua' },
  { desc: 'Ingurura begiratu', gesture: 'Eskuineko aldea' },
  { desc: 'Jauzi / Korrika', gesture: 'Beheko botoiak' },
  { desc: 'Lentea aldatu', gesture: '0.5× / 1×' },
  { desc: 'Planoa eta tokiak', gesture: 'Mapa' },
  { desc: 'Argia eta ikuspegia', gesture: 'Ezarpenak' },
];

function shortLandmarkLabel(name) {
  if (!name) return '';
  const lower = name.toLowerCase();
  if (lower.includes('erdia') || lower.includes('centro')) return 'Erdia';
  if (lower.includes('eliza') || lower.includes('iglesia')) return 'Eliza';
  if (lower.includes('udaletxe') || lower.includes('ayuntamiento')) return 'Udaletxea';
  if (lower.includes('iparragirre') || lower.includes('monumento')) return 'Iparragirre';
  return name;
}

function shortMapLabel(name) {
  if (!name) return '';
  const lower = name.toLowerCase();
  if (lower.includes('erdia') || lower.includes('centro')) return 'Erdia';
  if (lower.includes('udaletxe') || lower.includes('ayuntamiento')) return 'Udaletxea';
  if (lower.includes('iparragirre') || lower.includes('monumento')) return 'Iparrag.';
  if (lower.includes('eliza') || lower.includes('iglesia')) return 'Eliza';
  return name.length > 9 ? `${name.slice(0, 8)}…` : name;
}

function isCompactViewport() {
  if (typeof window === 'undefined') return false;
  const coarse = Boolean(window.matchMedia?.('(pointer: coarse)').matches);
  return (
    window.innerWidth <= 768 ||
    isMobileDevice() ||
    (window.innerHeight <= 500 && coarse)
  );
}

function stopCanvasEvents(el) {
  const stop = (e) => e.stopPropagation();
  el.addEventListener('pointerdown', stop);
  el.addEventListener('mousedown', stop);
  el.addEventListener('click', stop);
}

/**
 * Zero-latency tactile mobile tap + desktop click/keyboard handler.
 * Fires immediately on touch/pen pointerdown with synthetic-click suppression
 * and triggers the 150ms iOS 27 Liquid Glass `.is-pressed` lift pulse.
 */
function bindHudTap(el, handler) {
  if (!el) return;
  let suppressNextClick = false;
  let suppressTimer = null;
  let pressTimer = null;

  const pulsePress = () => {
    el.classList.add('is-pressed');
    if (pressTimer) clearTimeout(pressTimer);
    pressTimer = setTimeout(() => {
      el.classList.remove('is-pressed');
      pressTimer = null;
    }, 150);
  };

  const invoke = (e) => {
    if (el.disabled) return;
    e.stopPropagation();
    el.blur();
    handler(e);
  };

  el.addEventListener('pointerdown', (e) => {
    if (el.disabled) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (e.pointerType !== 'mouse') {
      e.preventDefault();
      suppressNextClick = true;
      if (suppressTimer) clearTimeout(suppressTimer);
      suppressTimer = setTimeout(() => {
        suppressNextClick = false;
        suppressTimer = null;
      }, 400);
      pulsePress();
      invoke(e);
    } else {
      e.stopPropagation();
    }
  });

  el.addEventListener('click', (e) => {
    if (suppressNextClick) {
      e.stopPropagation();
      return;
    }
    invoke(e);
  });
}

function traceRoundedRect(ctx, x, y, w, h, r) {
  if (typeof ctx.roundRect === 'function') {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    return;
  }
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

export function createHUD(rootEl, callbacks = {}) {
  const {
    onStart = () => {},
    onToggleViewMode = () => {},
    onSetViewMode,
    onSetTimeOfDay = () => {},
    onSetTimeHour = () => {},
    onSetTimeLive = () => {},
    onSetLens,
    onToggleLens,
    onTeleport = () => {},
    onToggleTouch = () => {},
    onModalOpenChange = () => {},
    onToggleMuted,
    onSetWeather,
    onToggleDrone,
    onSetMusicEnabled,
    onTriggerBell,
    onOpenPhotoMode,
    onStartFireworks,
    onOpenUrretxuMap,
  } = callbacks || {};

  if (!rootEl) {
    throw new Error('createHUD requires a valid rootEl container');
  }

  const mobileHardware = isMobileDevice();

  // Internal UI state
  let isReady = false;
  let hasError = false;
  let hasDismissedWelcome = false;
  let welcomeModalOpen = true;
  let sheetOpen = false;
  let lastNotifiedOverlayOpen = true;
  let modalMode = 'welcome'; // 'welcome' | 'help'
  let isLocked = false;
  let viewMode = 'first'; // 'first' | 'third'
  let timeOfDay = 'sunset'; // 'day' | 'sunset' | 'night'
  let timeHour = 18.25;
  let timeLive = true;
  let currentLens = '0.5x'; // '0.5x' | '1x' | '2x' | '3x'
  let currentWeather = 'clear'; // 'clear' | 'sirimiri' | 'snow' | 'fog'
  let isMuted = false;
  let musicEnabled = false;
  let droneActive = false;
  let fireworksUnlocked = false;
  let chromeHidden = false;
  let touchEnabled = mobileHardware;
  let minimapOpen = !isCompactViewport();

  let bounds = { ...DEFAULT_BOUNDS };
  let landmarks = DEFAULT_LANDMARKS.map((lm) => ({ ...lm }));
  let hoveredLandmarkId = null;

  const player = {
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    pitch: 0,
    speed: 0,
    grounded: true,
  };

  // Minimap render cache & throttling state (perf_spec §4)
  let toastTimer = null;
  let mapCssSize = 164;
  let mapDpr = 1;
  let lastMinimapDraw = 0;
  let lastMapX = Number.NaN;
  let lastMapZ = Number.NaN;
  let lastMapYaw = Number.NaN;
  let lastMapHoverId = null;
  let lastMapLens = currentLens;
  let minimapDirty = true;
  let bgCacheKey = '';

  const bgCanvas = document.createElement('canvas');
  const bgCtx = bgCanvas.getContext('2d');

  // Root HUD overlay
  const hudEl = document.createElement('div');
  hudEl.className = 'plaza-hud';
  hudEl.innerHTML = `
    <!-- Minimal Editorial Top Bar (z-index: 24) -->
    <header class="ph-topbar" aria-label="Iparragirre Plazaren goiko barra">
      <div class="ph-brand-pill ph-surface">
        <span class="ph-brand-name">Iparragirre</span>
        <span class="ph-brand-sep" aria-hidden="true"></span>
        <span class="ph-brand-place">Urretxu</span>
      </div>

      <div class="ph-top-actions" data-ph="top-actions">
        <!-- iOS Pro Camera 0.5x / 1x / 2x / 3x Lens Pill -->
        <button
          type="button"
          class="ph-lens-pill ph-surface"
          data-ph="lens-toggle"
          aria-label="Lentea aldatu · Orain 0.5×"
          title="Lentea aldatu (0.5× / 1× / 2× / 3×)"
        >
          <span class="ph-lens-opt is-active" data-ph-lens-opt="0.5x">0.5×</span>
          <span class="ph-lens-opt" data-ph-lens-opt="1x">1</span>
          <span class="ph-lens-opt" data-ph-lens-opt="2x">2</span>
          <span class="ph-lens-opt" data-ph-lens-opt="3x">3</span>
        </button>

        <!-- Audio Mute / Unmute Pill -->
        <button
          type="button"
          class="ph-top-btn ph-top-btn--mute ph-surface"
          data-ph="mute-toggle"
          aria-label="Soinua mututu / aktibatu"
          aria-pressed="false"
          title="Soinua mututu / aktibatu"
        >
          <span class="ph-mute-icon" data-ph="mute-icon" aria-hidden="true">🔊</span>
        </button>

        <!-- Collapsible Minimap Toggle -->
        <button
          type="button"
          class="ph-top-btn ph-top-btn--map ph-surface"
          data-ph="map-toggle"
          aria-label="Mapa erakutsi edo ezkutatu"
          aria-expanded="false"
          title="Mapa"
        >
          ${ICONS.map}
          <span class="ph-top-btn-label">Mapa</span>
        </button>

        <!-- Quick Control Sheet Trigger -->
        <button
          type="button"
          class="ph-top-btn ph-top-btn--settings ph-surface"
          data-ph="sheet-toggle"
          aria-label="Ezarpenak ireki"
          aria-expanded="false"
          title="Ezarpenak"
        >
          ${ICONS.sliders}
          <span class="ph-top-btn-label">Ezarpenak</span>
        </button>
      </div>
    </header>

    <!-- Centered Continuous 24h Urretxu Solar/Lunar Slider Pill (z-index: 24) -->
    <div class="ph-time-pill ph-surface" data-ph="time-pill" role="group" aria-label="24 orduko argia">
      <span class="ph-time-val" data-ph="time-readout">18:15</span>
      <input type="range" class="ph-time-slider" data-ph-time-slider min="0" max="23.98" step="0.02" value="18.25" aria-label="Ordua 24h" />
      <button type="button" class="ph-time-live is-active" data-ph-time-live aria-pressed="true">LIVE</button>
    </div>

    <!-- Desktop Subtle Unlocked Hint Pill -->
    <div class="ph-hint-pill ph-surface" data-ph="hint-pill" role="status" aria-live="polite">
      <span>Egin klik begiratzeko</span>
      <span class="ph-hint-sep" aria-hidden="true">·</span>
      <span>WASD ibiltzeko</span>
      <span class="ph-hint-sep" aria-hidden="true">·</span>
      <span>E informazioa</span>
    </div>

    <!-- Collapsible Architectural Minimap (z-index: 28) -->
    <aside class="ph-minimap-card" data-ph="minimap-card" aria-label="Iparragirre Plazaren mapa">
      <div class="ph-minimap-wrap">
        <canvas class="ph-minimap-canvas" data-ph="minimap" width="328" height="328" aria-label="Interesguneen plano interaktiboa"></canvas>
      </div>
      <div class="ph-minimap-caption">
        <span class="ph-minimap-caption-text" data-ph="minimap-caption">${DEFAULT_MAP_CAPTION}</span>
      </div>
    </aside>

    <!-- Subtle Center Crosshair (1st person + pointer lock only) -->
    <div class="ph-crosshair" data-ph="crosshair" aria-hidden="true"></div>

    <!-- Editorial Toast Pill (z-index: 30 — zero dot, zero glow) -->
    <div class="ph-toast" data-ph="toast" role="status" aria-live="polite">
      <span data-ph="toast-text"></span>
    </div>

    <!-- Minimal Desktop Bottom Capsule (> 768px & non-coarse landscape only, z-index: 24) -->
    <nav class="ph-dock" data-ph="dock" aria-label="Ibilbidearen kontrolak">
      <div class="ph-dock-seg" role="group" aria-label="Lentea">
        <button type="button" class="ph-dock-btn ph-dock-btn--mono is-active" data-ph-lens="0.5x" aria-pressed="true" title="0.5× Zabala">0.5×</button>
        <button type="button" class="ph-dock-btn ph-dock-btn--mono" data-ph-lens="1x" aria-pressed="false" title="1× Arrunta">1×</button>
        <button type="button" class="ph-dock-btn ph-dock-btn--mono" data-ph-lens="2x" aria-pressed="false" title="2× Tele">2×</button>
        <button type="button" class="ph-dock-btn ph-dock-btn--mono" data-ph-lens="3x" aria-pressed="false" title="3× Tele Optikoa">3×</button>
      </div>

      <span class="ph-dock-sep" aria-hidden="true"></span>

      <div class="ph-dock-seg" role="group" aria-label="Ikuspegia">
        <button type="button" class="ph-dock-btn is-active" data-ph-view="first" aria-pressed="true" title="1. Pertsona (V)">1.</button>
        <button type="button" class="ph-dock-btn" data-ph-view="third" aria-pressed="false" title="3. Pertsona (V)">3.</button>
      </div>

      <span class="ph-dock-sep" aria-hidden="true"></span>

      <div class="ph-dock-seg ph-dock-seg--slider" role="group" aria-label="24h Argia">
        <span class="ph-time-val" data-ph="time-readout">18:15</span>
        <input type="range" class="ph-time-slider ph-time-slider--compact" data-ph-time-slider min="0" max="23.98" step="0.02" value="18.25" aria-label="Ordua 24h" />
        <button type="button" class="ph-time-live is-active" data-ph-time-live aria-pressed="true">LIVE</button>
      </div>

      <span class="ph-dock-sep" aria-hidden="true"></span>

      <div class="ph-dock-landmarks" role="group" aria-label="Joan hona" data-ph="dock-landmarks"></div>
    </nav>

    <!-- Mobile & Quick Control Sheet (z-index: 34) -->
    <div class="ph-sheet-backdrop" data-ph="sheet-backdrop" role="dialog" aria-modal="true" aria-labelledby="ph-sheet-title">
      <div class="ph-sheet" data-ph="sheet-card">
        <div class="ph-sheet-handle-row" aria-hidden="true">
          <span class="ph-sheet-handle"></span>
        </div>

        <div class="ph-sheet-header">
          <h2 class="ph-sheet-title" id="ph-sheet-title">Ezarpenak</h2>
          <button type="button" class="ph-circle-close" data-ph="sheet-close" aria-label="Ezarpenak itxi">
            ${ICONS.close}
          </button>
        </div>

        <div class="ph-sheet-body">
          <!-- Argia (24h Urretxu) -->
          <section class="ph-sheet-section" aria-label="Argia">
            <span class="ph-sheet-label">24h Argia · Urretxu</span>
            <div class="ph-group-card">
              <div class="ph-sheet-slider-row">
                <span class="ph-time-val" data-ph="time-readout">18:15</span>
                <input type="range" class="ph-time-slider" data-ph-time-slider min="0" max="23.98" step="0.02" value="18.25" aria-label="Ordua 24h" />
                <button type="button" class="ph-time-live is-active" data-ph-time-live aria-pressed="true">LIVE</button>
              </div>
            </div>
          </section>

          <!-- Eguraldia -->
          <section class="ph-sheet-section" aria-label="Eguraldia">
            <span class="ph-sheet-label">Eguraldia</span>
            <div class="ph-group-card">
              <div class="ph-seg-control ph-seg-control--weather" role="group" aria-label="Eguraldia aukeratu">
                <button type="button" class="ph-seg-btn is-active" data-ph-weather="clear" aria-pressed="true">Oskarbi</button>
                <button type="button" class="ph-seg-btn" data-ph-weather="sirimiri" aria-pressed="false">Sirimiri</button>
                <button type="button" class="ph-seg-btn" data-ph-weather="snow" aria-pressed="false">Elurra</button>
                <button type="button" class="ph-seg-btn" data-ph-weather="fog" aria-pressed="false">Lainoa</button>
              </div>
            </div>
          </section>

          <!-- Ikuspegia -->
          <section class="ph-sheet-section" aria-label="Ikuspegia">
            <span class="ph-sheet-label">Ikuspegia</span>
            <div class="ph-group-card">
              <div class="ph-seg-control ph-seg-control--view" role="group" aria-label="Kamera ikuspegia">
                <button type="button" class="ph-seg-btn is-active" data-ph-view="first" aria-pressed="true">1. Pertsona</button>
                <button type="button" class="ph-seg-btn" data-ph-view="third" aria-pressed="false">3. Pertsona</button>
                <button type="button" class="ph-seg-btn" data-ph="drone-toggle" aria-pressed="false">Txori-bista</button>
              </div>
            </div>
          </section>

          <!-- Lentea -->
          <section class="ph-sheet-section" aria-label="Lentea">
            <span class="ph-sheet-label">Lentea</span>
            <div class="ph-group-card">
              <div class="ph-seg-control" role="group" aria-label="Kameraren lentea">
                <button type="button" class="ph-seg-btn is-active" data-ph-lens="0.5x" aria-pressed="true">0.5×</button>
                <button type="button" class="ph-seg-btn" data-ph-lens="1x" aria-pressed="false">1×</button>
                <button type="button" class="ph-seg-btn" data-ph-lens="2x" aria-pressed="false">2×</button>
                <button type="button" class="ph-seg-btn" data-ph-lens="3x" aria-pressed="false">3×</button>
              </div>
            </div>
          </section>

          <!-- Joan hona (2x2 Inset Landmark Tiles) -->
          <section class="ph-sheet-section" aria-label="Joan hona">
            <span class="ph-sheet-label">Joan hona</span>
            <div class="ph-group-card ph-group-card--grid">
              <div class="ph-landmark-grid" data-ph="sheet-landmarks"></div>
            </div>
          </section>

          <!-- Soinua eta Musika -->
          <section class="ph-sheet-section" aria-label="Soinua eta Musika">
            <span class="ph-sheet-label">Soinua eta Musika</span>
            <div class="ph-group-card ph-group-card--rows">
              <div class="ph-sheet-row">
                <span class="ph-sheet-row-label" id="ph-music-switch-label">Iparragirre musika</span>
                <button
                  type="button"
                  class="ph-switch"
                  data-ph="music-switch"
                  role="switch"
                  aria-checked="false"
                  aria-labelledby="ph-music-switch-label"
                >
                  <span class="ph-switch-thumb" aria-hidden="true"></span>
                </button>
              </div>

              <div class="ph-sheet-row">
                <span class="ph-sheet-row-label">San Martingo kanpaiak</span>
                <button type="button" class="ph-action-pill" data-ph="bell-btn">
                  Kanpaiak jo
                </button>
              </div>
            </div>
          </section>

          <!-- Tresnak -->
          <section class="ph-sheet-section" aria-label="Tresnak">
            <span class="ph-sheet-label">Tresnak</span>
            <div class="ph-group-card ph-group-card--grid">
              <div class="ph-tools-grid">
                <button type="button" class="ph-tool-btn" data-ph="photo-mode-btn">
                  <span class="ph-tool-title">📸 Argazki Modua</span>
                </button>
                <button type="button" class="ph-tool-btn is-locked" data-ph="fireworks-btn" disabled aria-disabled="true">
                  <span class="ph-tool-title">🎆 Su Artifizialak</span>
                  <span class="ph-tool-badge" data-ph="fireworks-badge">🔒 Blokeatuta</span>
                </button>
                <button type="button" class="ph-tool-btn ph-tool-btn--wide" data-ph="urretxu-map-btn">
                  <span class="ph-tool-title">🗺️ Urretxuko Mapa</span>
                  <span class="ph-sheet-chevron" aria-hidden="true">${ICONS.chevronRight}</span>
                </button>
              </div>
            </div>
          </section>

          <!-- Kontrolak: Ukipen-kontrolak (iOS 27 GlassSwitch) + Kontrolen gida -->
          <section class="ph-sheet-section" aria-label="Kontrolak">
            <span class="ph-sheet-label">Kontrolak</span>
            <div class="ph-group-card ph-group-card--rows">
              <div class="ph-sheet-row">
                <span class="ph-sheet-row-label" id="ph-touch-switch-label">Ukipen-kontrolak</span>
                <button
                  type="button"
                  class="ph-switch"
                  data-ph="touch-switch"
                  role="switch"
                  aria-checked="false"
                  aria-labelledby="ph-touch-switch-label"
                >
                  <span class="ph-switch-thumb" aria-hidden="true"></span>
                </button>
              </div>

              <button type="button" class="ph-sheet-row ph-sheet-row-btn" data-ph="open-guide">
                <span class="ph-sheet-row-label">Kontrolen gida</span>
                <span class="ph-sheet-chevron" aria-hidden="true">${ICONS.chevronRight}</span>
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>

    <!-- Editorial Welcome / Controls Guide / Error Modal (z-index: 50) -->
    <div class="ph-modal-backdrop is-open" data-ph="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="ph-modal-title">
      <div class="ph-modal" data-ph="modal-card">
        <button type="button" class="ph-circle-close ph-modal-close" data-ph="modal-close" aria-label="Leihoa itxi" hidden>
          ${ICONS.close}
        </button>

        <div class="ph-modal-eyebrow">Urretxu · Gipuzkoa</div>
        <h1 class="ph-modal-title" id="ph-modal-title" data-ph="modal-title">Iparragirre Plaza</h1>
        <p class="ph-modal-subtitle" data-ph="modal-subtitle">Urretxu · Ibilaldi interaktiboa</p>

        <!-- Hairline Loading Progress -->
        <div class="ph-loader" data-ph="loader">
          <div class="ph-loader-header">
            <span class="ph-loader-label" data-ph="loader-label">Plaza kargatzen…</span>
            <span class="ph-loader-pct" data-ph="loader-pct">0%</span>
          </div>
          <div class="ph-loader-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" data-ph="loader-bar">
            <div class="ph-loader-fill" data-ph="loader-fill"></div>
          </div>
        </div>

        <!-- Error Card -->
        <div class="ph-error-card" data-ph="error-card" role="alert" hidden>
          <div class="ph-error-head">
            ${ICONS.alert}
            <span>Ezin izan da plaza kargatu</span>
          </div>
          <p class="ph-error-msg" data-ph="error-msg"></p>
          <button type="button" class="ph-error-retry" data-ph="error-retry">Berriro saiatu</button>
        </div>

        <!-- Controls Guide Grid (dynamically adapts to Desktop / Touch) -->
        <div class="ph-controls-grid" data-ph="controls-grid" aria-label="Kontrolen gida"></div>

        <!-- Modal CTAs -->
        <div class="ph-modal-actions" data-ph="modal-actions">
          <button type="button" class="ph-btn-primary" data-ph="start-btn" disabled>
            <span data-ph="start-btn-text">Plaza kargatzen…</span>
          </button>
          <button type="button" class="ph-btn-secondary" data-ph="free-btn" disabled>
            Aske esploratu
          </button>
        </div>

        <p class="ph-modal-tip" data-ph="modal-tip"></p>
      </div>
    </div>
  `;

  rootEl.appendChild(hudEl);

  // Query DOM elements
  const brandPillEl = hudEl.querySelector('.ph-brand-pill');
  const topActionsEl = hudEl.querySelector('[data-ph="top-actions"]');
  const lensToggleBtn = hudEl.querySelector('[data-ph="lens-toggle"]');
  const lensOptEls = Array.from(hudEl.querySelectorAll('[data-ph-lens-opt]'));
  const muteToggleBtn = hudEl.querySelector('[data-ph="mute-toggle"]');
  const muteIconEl = hudEl.querySelector('[data-ph="mute-icon"]');
  const mapToggleBtn = hudEl.querySelector('[data-ph="map-toggle"]');
  const sheetToggleBtn = hudEl.querySelector('[data-ph="sheet-toggle"]');

  const hintPillEl = hudEl.querySelector('[data-ph="hint-pill"]');
  const minimapCardEl = hudEl.querySelector('[data-ph="minimap-card"]');
  const minimapCanvas = hudEl.querySelector('[data-ph="minimap"]');
  const minimapCaptionEl = hudEl.querySelector('[data-ph="minimap-caption"]');
  const timePillEl = hudEl.querySelector('[data-ph="time-pill"]');
  const crosshairEl = hudEl.querySelector('[data-ph="crosshair"]');
  const toastEl = hudEl.querySelector('[data-ph="toast"]');
  const toastTextEl = hudEl.querySelector('[data-ph="toast-text"]');

  const dockEl = hudEl.querySelector('[data-ph="dock"]');
  const dockLandmarksEl = hudEl.querySelector('[data-ph="dock-landmarks"]');

  const sheetBackdropEl = hudEl.querySelector('[data-ph="sheet-backdrop"]');
  const sheetCardEl = hudEl.querySelector('[data-ph="sheet-card"]');
  const sheetCloseBtn = hudEl.querySelector('[data-ph="sheet-close"]');
  const sheetLandmarksEl = hudEl.querySelector('[data-ph="sheet-landmarks"]');
  const droneToggleBtn = hudEl.querySelector('[data-ph="drone-toggle"]');
  const musicSwitchBtn = hudEl.querySelector('[data-ph="music-switch"]');
  const bellBtn = hudEl.querySelector('[data-ph="bell-btn"]');
  const photoModeBtn = hudEl.querySelector('[data-ph="photo-mode-btn"]');
  const fireworksBtn = hudEl.querySelector('[data-ph="fireworks-btn"]');
  const fireworksBadgeEl = hudEl.querySelector('[data-ph="fireworks-badge"]');
  const urretxuMapBtn = hudEl.querySelector('[data-ph="urretxu-map-btn"]');
  const touchSwitchBtn = hudEl.querySelector('[data-ph="touch-switch"]');
  const openGuideBtn = hudEl.querySelector('[data-ph="open-guide"]');

  const allTimeBtns = Array.from(hudEl.querySelectorAll('[data-ph-time]'));
  const allTimeSliders = Array.from(hudEl.querySelectorAll('[data-ph-time-slider]'));
  const allTimeReadouts = Array.from(hudEl.querySelectorAll('[data-ph="time-readout"]'));
  const allTimeLiveBtns = Array.from(hudEl.querySelectorAll('[data-ph-time-live]'));
  const allWeatherBtns = Array.from(hudEl.querySelectorAll('[data-ph-weather]'));
  const allViewBtns = Array.from(hudEl.querySelectorAll('[data-ph-view]'));
  const allLensBtns = Array.from(hudEl.querySelectorAll('[data-ph-lens]'));

  const modalBackdropEl = hudEl.querySelector('[data-ph="modal-backdrop"]');
  const modalCardEl = hudEl.querySelector('[data-ph="modal-card"]');
  const modalCloseBtn = hudEl.querySelector('[data-ph="modal-close"]');
  const modalTitleEl = hudEl.querySelector('[data-ph="modal-title"]');
  const modalSubtitleEl = hudEl.querySelector('[data-ph="modal-subtitle"]');
  const loaderEl = hudEl.querySelector('[data-ph="loader"]');
  const loaderLabelEl = hudEl.querySelector('[data-ph="loader-label"]');
  const loaderPctEl = hudEl.querySelector('[data-ph="loader-pct"]');
  const loaderBarEl = hudEl.querySelector('[data-ph="loader-bar"]');
  const loaderFillEl = hudEl.querySelector('[data-ph="loader-fill"]');
  const errorCardEl = hudEl.querySelector('[data-ph="error-card"]');
  const errorMsgEl = hudEl.querySelector('[data-ph="error-msg"]');
  const errorRetryBtn = hudEl.querySelector('[data-ph="error-retry"]');
  const controlsGridEl = hudEl.querySelector('[data-ph="controls-grid"]');
  const modalActionsEl = hudEl.querySelector('[data-ph="modal-actions"]');
  const startBtn = hudEl.querySelector('[data-ph="start-btn"]');
  const startBtnText = hudEl.querySelector('[data-ph="start-btn-text"]');
  const freeBtn = hudEl.querySelector('[data-ph="free-btn"]');
  const modalTipEl = hudEl.querySelector('[data-ph="modal-tip"]');

  const mapCtx = minimapCanvas.getContext('2d');

  // Prevent pointer/click events on HUD surfaces from reaching the 3D canvas
  stopCanvasEvents(brandPillEl);
  stopCanvasEvents(topActionsEl);
  stopCanvasEvents(timePillEl);
  stopCanvasEvents(minimapCardEl);
  stopCanvasEvents(dockEl);
  stopCanvasEvents(sheetBackdropEl);
  stopCanvasEvents(modalBackdropEl);

  // =========================================================
  // OVERLAY & VISIBILITY SYNC HELPERS
  // =========================================================
  function getAnyOverlayOpen() {
    return welcomeModalOpen || sheetOpen;
  }

  function notifyOverlayChange() {
    const anyOpen = getAnyOverlayOpen();
    if (anyOpen !== lastNotifiedOverlayOpen) {
      lastNotifiedOverlayOpen = anyOpen;
      onModalOpenChange(anyOpen);
    }
  }

  function isTouchMode() {
    return touchEnabled || mobileHardware;
  }

  function syncCrosshair() {
    const show =
      isLocked &&
      viewMode === 'first' &&
      !droneActive &&
      !chromeHidden &&
      !getAnyOverlayOpen() &&
      !hasError;
    crosshairEl.classList.toggle('is-visible', show);
  }

  function syncHintPill() {
    const show =
      isReady &&
      !isLocked &&
      !isTouchMode() &&
      hasDismissedWelcome &&
      !chromeHidden &&
      !getAnyOverlayOpen() &&
      !hasError;
    hintPillEl.classList.toggle('is-visible', show);
  }

  function renderControlsGuide() {
    const useTouchGuide = isTouchMode();
    controlsGridEl.innerHTML = '';

    if (useTouchGuide) {
      for (const item of TOUCH_CONTROLS_GUIDE) {
        const row = document.createElement('div');
        row.className = 'ph-control-item';

        const desc = document.createElement('span');
        desc.className = 'ph-control-desc';
        desc.textContent = item.desc;

        const val = document.createElement('span');
        val.className = 'ph-gesture-val';
        val.textContent = item.gesture;

        row.appendChild(desc);
        row.appendChild(val);
        controlsGridEl.appendChild(row);
      }
    } else {
      for (const item of DESKTOP_CONTROLS) {
        const row = document.createElement('div');
        row.className = 'ph-control-item';

        const desc = document.createElement('span');
        desc.className = 'ph-control-desc';
        desc.textContent = item.desc;

        const cluster = document.createElement('span');
        cluster.className = 'ph-key-cluster';
        for (const keyText of item.keys) {
          const kbd = document.createElement('kbd');
          kbd.className = 'ph-keycap';
          kbd.textContent = keyText;
          cluster.appendChild(kbd);
        }

        row.appendChild(desc);
        row.appendChild(cluster);
        controlsGridEl.appendChild(row);
      }
    }
  }

  function syncModalCopy() {
    const touchUi = isTouchMode();
    renderControlsGuide();

    if (modalMode === 'help') {
      modalTitleEl.textContent = 'Kontrolen gida';
      modalSubtitleEl.textContent = 'Iparragirre Plaza · Urretxu';
      controlsGridEl.hidden = hasError;
      if (isReady) {
        startBtnText.textContent = 'Itzuli plazara';
        freeBtn.textContent = 'Itxi';
      }
      freeBtn.hidden = touchUi;
      modalTipEl.textContent = touchUi
        ? 'Ezarpenak botoitik argia, lentea eta tokiak alda ditzakezu.'
        : 'Sakatu ESC edozein unetan kurtsorea askatzeko.';
      modalTipEl.hidden = hasError;
    } else {
      modalTitleEl.textContent = 'Iparragirre Plaza';
      modalSubtitleEl.textContent = 'Urretxu · Ibilaldi interaktiboa';
      // Keep mobile welcome serene & compact (full touch guide is in Kontrolen gida)
      controlsGridEl.hidden = hasError || touchUi;
      if (isReady) {
        startBtnText.textContent = 'Plazan sartu';
        freeBtn.textContent = 'Aske esploratu';
      } else {
        startBtnText.textContent = 'Plaza kargatzen…';
      }
      freeBtn.hidden = touchUi;
      modalTipEl.textContent = 'Sakatu ESC edozein unetan kurtsorea askatzeko.';
      modalTipEl.hidden = hasError || touchUi;
    }

    modalCloseBtn.hidden = !isReady || hasError;
  }

  function openModal(mode) {
    modalMode = mode;
    if (sheetOpen) {
      sheetOpen = false;
      sheetBackdropEl.classList.remove('is-open');
      sheetToggleBtn.classList.remove('is-active');
      sheetToggleBtn.setAttribute('aria-expanded', 'false');
    }
    welcomeModalOpen = true;
    syncModalCopy();
    modalBackdropEl.classList.add('is-open');
    syncCrosshair();
    syncHintPill();
    notifyOverlayChange();
  }

  function closeModal() {
    if (!isReady && !hasError) return;
    welcomeModalOpen = false;
    hasDismissedWelcome = true;
    modalBackdropEl.classList.remove('is-open');
    syncCrosshair();
    syncHintPill();
    notifyOverlayChange();
    if (minimapOpen) {
      minimapDirty = true;
      drawMinimap();
    }
  }

  function dismissIntro() {
    if (hasError) return;
    welcomeModalOpen = false;
    hasDismissedWelcome = true;
    modalBackdropEl.classList.remove('is-open');
    syncCrosshair();
    syncHintPill();
    notifyOverlayChange();
    if (minimapOpen) {
      minimapDirty = true;
      drawMinimap();
    }
  }

  function setSheetOpen(open) {
    const next = Boolean(open);
    if (next === sheetOpen) return;
    if (next && hasError) return;

    sheetOpen = next;
    sheetBackdropEl.classList.toggle('is-open', sheetOpen);
    sheetToggleBtn.classList.toggle('is-active', sheetOpen);
    sheetToggleBtn.setAttribute('aria-expanded', sheetOpen ? 'true' : 'false');

    if (sheetOpen && isCompactViewport() && minimapOpen) {
      setMinimapOpen(false);
    }

    syncCrosshair();
    syncHintPill();
    notifyOverlayChange();

    if (!sheetOpen && minimapOpen) {
      minimapDirty = true;
      drawMinimap();
    }
  }

  function setMinimapOpen(open) {
    const next = Boolean(open);
    minimapOpen = next;
    minimapCardEl.classList.toggle('is-collapsed', !minimapOpen);
    timePillEl.classList.toggle('is-dimmed', minimapOpen);
    mapToggleBtn.classList.toggle('is-active', minimapOpen);
    mapToggleBtn.setAttribute('aria-expanded', minimapOpen ? 'true' : 'false');
    if (minimapOpen) {
      resizeMinimapCanvas();
      minimapDirty = true;
      drawMinimap();
    }
  }

  // =========================================================
  // LANDMARK CONTROLS (Desktop Capsule + Sheet 2x2 Stone Grid)
  // =========================================================
  function renderLandmarks() {
    dockLandmarksEl.innerHTML = '';
    sheetLandmarksEl.innerHTML = '';

    landmarks.forEach((lm, idx) => {
      const labelText = shortLandmarkLabel(lm.name);

      // Desktop capsule clean text button (zero rainbow dots)
      const dockBtn = document.createElement('button');
      dockBtn.type = 'button';
      dockBtn.className = 'ph-dock-lm-btn';
      dockBtn.dataset.landmarkId = lm.id;
      dockBtn.textContent = labelText;
      dockBtn.title = `${lm.name}${lm.key ? ` (${lm.key})` : ''}`;
      dockBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        dockBtn.blur();
        onTeleport(lm.id);
      });
      dockLandmarksEl.appendChild(dockBtn);

      // Sheet 2x2 matte architectural stone tile
      const tile = document.createElement('button');
      tile.type = 'button';
      tile.className = 'ph-stone-tile';
      tile.dataset.landmarkId = lm.id;

      const idxSpan = document.createElement('span');
      idxSpan.className = 'ph-stone-idx';
      idxSpan.textContent = String(idx + 1).padStart(2, '0');

      const nameSpan = document.createElement('span');
      nameSpan.className = 'ph-stone-name';
      nameSpan.textContent = labelText;

      tile.appendChild(idxSpan);
      tile.appendChild(nameSpan);
      tile.addEventListener('click', (e) => {
        e.stopPropagation();
        tile.blur();
        setSheetOpen(false);
        onTeleport(lm.id);
      });
      sheetLandmarksEl.appendChild(tile);
    });
  }

  // =========================================================
  // HIGH-PERFORMANCE ARCHITECTURAL 2D CANVAS MINIMAP
  // =========================================================
  function resizeMinimapCanvas() {
    const rect = minimapCanvas.getBoundingClientRect();
    const fallbackSize = isCompactViewport() ? 140 : 164;
    const cssSize = rect.width > 0 ? Math.round(rect.width) : fallbackSize;
    const dprCap = mobileHardware ? 1.5 : 2.0;
    const dpr = Math.min(window.devicePixelRatio || 1, dprCap);

    const targetW = Math.round(cssSize * dpr);
    if (cssSize !== mapCssSize || dpr !== mapDpr || minimapCanvas.width !== targetW) {
      mapCssSize = cssSize;
      mapDpr = dpr;
      minimapCanvas.width = targetW;
      minimapCanvas.height = targetW;
      bgCacheKey = '';
      minimapDirty = true;
    }
  }

  function getMapTransform() {
    const size = mapCssSize;
    const pad = Math.round(size * 0.145);
    const inner = size - pad * 2;
    const spanX = Math.max(1, bounds.maxX - bounds.minX);
    const spanZ = Math.max(1, bounds.maxZ - bounds.minZ);
    const scale = inner / Math.max(spanX, spanZ);
    const drawnW = spanX * scale;
    const drawnH = spanZ * scale;
    const offsetX = (size - drawnW) * 0.5;
    const offsetY = (size - drawnH) * 0.5;
    return { size, pad, scale, drawnW, drawnH, offsetX, offsetY };
  }

  function worldToMap(wx, wz, tf) {
    return {
      x: tf.offsetX + (wx - bounds.minX) * tf.scale,
      y: tf.offsetY + (wz - bounds.minZ) * tf.scale,
    };
  }

  function ensureStaticMapCache(tf) {
    if (!bgCtx) return;
    const key = `${mapCssSize}:${mapDpr}:${bounds.minX}:${bounds.maxX}:${bounds.minZ}:${bounds.maxZ}`;
    if (key === bgCacheKey) return;
    bgCacheKey = key;

    const { size, offsetX, offsetY, drawnW, drawnH } = tf;
    bgCanvas.width = Math.round(size * mapDpr);
    bgCanvas.height = Math.round(size * mapDpr);

    bgCtx.save();
    bgCtx.setTransform(mapDpr, 0, 0, mapDpr, 0, 0);
    bgCtx.clearRect(0, 0, size, size);

    // Deep obsidian glass ground matching iOS 27 Liquid Glass surfaces
    const bgGrad = bgCtx.createRadialGradient(
      size * 0.5,
      size * 0.5,
      size * 0.08,
      size * 0.5,
      size * 0.5,
      size * 0.74
    );
    bgGrad.addColorStop(0, '#1e2028');
    bgGrad.addColorStop(1, '#111318');
    bgCtx.fillStyle = bgGrad;
    bgCtx.fillRect(0, 0, size, size);

    // Plaza walkable footprint
    const cornerR = 8;
    traceRoundedRect(bgCtx, offsetX, offsetY, drawnW, drawnH, cornerR);
    bgCtx.fillStyle = 'rgba(255, 255, 255, 0.07)';
    bgCtx.fill();

    // Subtle stone paving grid clipped inside footprint
    bgCtx.save();
    bgCtx.clip();
    bgCtx.strokeStyle = 'rgba(255, 255, 255, 0.065)';
    bgCtx.lineWidth = 1;
    const divisions = 4;
    for (let i = 1; i < divisions; i += 1) {
      const gx = offsetX + (drawnW * i) / divisions;
      const gy = offsetY + (drawnH * i) / divisions;
      bgCtx.beginPath();
      bgCtx.moveTo(gx, offsetY);
      bgCtx.lineTo(gx, offsetY + drawnH);
      bgCtx.stroke();

      bgCtx.beginPath();
      bgCtx.moveTo(offsetX, gy);
      bgCtx.lineTo(offsetX + drawnW, gy);
      bgCtx.stroke();
    }

    // Subtle central architectural circle
    const centerPt = worldToMap(
      (bounds.minX + bounds.maxX) * 0.5,
      (bounds.minZ + bounds.maxZ) * 0.5,
      tf
    );
    bgCtx.beginPath();
    bgCtx.arc(centerPt.x, centerPt.y, Math.min(drawnW, drawnH) * 0.13, 0, Math.PI * 2);
    bgCtx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
    bgCtx.lineWidth = 1;
    bgCtx.stroke();
    bgCtx.restore();

    // Footprint hairline perimeter
    traceRoundedRect(bgCtx, offsetX, offsetY, drawnW, drawnH, cornerR);
    bgCtx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
    bgCtx.lineWidth = 1;
    bgCtx.stroke();

    // Euskara compass markers (I = Iparra, H = Hegoa, E = Ekialdea, M = Mendebaldea)
    bgCtx.font = '600 8.5px -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", sans-serif';
    bgCtx.textAlign = 'center';
    bgCtx.textBaseline = 'middle';

    bgCtx.fillStyle = '#ffd60a';
    bgCtx.fillText('I', size * 0.5, Math.max(8, offsetY * 0.48));

    bgCtx.fillStyle = 'rgba(235, 235, 245, 0.56)';
    bgCtx.fillText('H', size * 0.5, size - Math.max(8, offsetY * 0.48));
    bgCtx.fillText('M', Math.max(8, offsetX * 0.48), size * 0.5);
    bgCtx.fillText('E', size - Math.max(8, offsetX * 0.48), size * 0.5);

    bgCtx.restore();
  }

  function drawMinimap() {
    if (!mapCtx || !minimapOpen) return;
    const tf = getMapTransform();
    const { size } = tf;

    ensureStaticMapCache(tf);

    mapCtx.save();
    mapCtx.setTransform(mapDpr, 0, 0, mapDpr, 0, 0);
    mapCtx.clearRect(0, 0, size, size);

    // Blit pre-rendered static architectural layer
    mapCtx.drawImage(bgCanvas, 0, 0, size, size);

    // Landmark pins (iOS 27 crisp white/amber/accent, zero neon halos)
    for (const lm of landmarks) {
      if (!Array.isArray(lm.mapPos) || lm.mapPos.length < 2) continue;
      const pt = worldToMap(lm.mapPos[0], lm.mapPos[1], tf);
      const lx = Math.max(10, Math.min(size - 10, pt.x));
      const ly = Math.max(10, Math.min(size - 10, pt.y));
      const isHovered = hoveredLandmarkId === lm.id;

      if (isHovered) {
        mapCtx.beginPath();
        mapCtx.arc(lx, ly, 7.5, 0, Math.PI * 2);
        mapCtx.fillStyle = 'rgba(10, 132, 255, 0.22)';
        mapCtx.fill();
        mapCtx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
        mapCtx.lineWidth = 1;
        mapCtx.stroke();
      }

      mapCtx.beginPath();
      mapCtx.arc(lx, ly, isHovered ? 3.8 : 3.1, 0, Math.PI * 2);
      mapCtx.fillStyle = isHovered ? '#0a84ff' : '#ffd60a';
      mapCtx.fill();
      mapCtx.lineWidth = 1.25;
      mapCtx.strokeStyle = '#111318';
      mapCtx.stroke();

      // Subtle crisp micro-label
      const shortLbl = shortMapLabel(lm.name);
      mapCtx.font = `${isHovered ? '600' : '500'} 8px -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", sans-serif`;
      const textW = mapCtx.measureText(shortLbl).width;
      const labelY = ly > size * 0.72 ? ly - 9 : ly + 9.5;
      const clampedX = Math.max(textW * 0.5 + 4, Math.min(size - textW * 0.5 - 4, lx));

      mapCtx.textAlign = 'center';
      mapCtx.textBaseline = 'middle';
      mapCtx.lineWidth = 2.4;
      mapCtx.strokeStyle = 'rgba(17, 19, 24, 0.9)';
      mapCtx.strokeText(shortLbl, clampedX, labelY);
      mapCtx.fillStyle = isHovered ? '#ffffff' : 'rgba(255, 255, 255, 0.8)';
      mapCtx.fillText(shortLbl, clampedX, labelY);
    }

    // Player position + optical view cone + clean directional chevron
    const pRaw = worldToMap(player.x, player.z, tf);
    const px = Math.max(8, Math.min(size - 8, pRaw.x));
    const py = Math.max(8, Math.min(size - 8, pRaw.y));
    const headingRot = -(Number.isFinite(player.yaw) ? player.yaw : 0);

    mapCtx.save();
    mapCtx.translate(px, py);
    mapCtx.rotate(headingRot);

    // Subtle crystalline optical view cone (widens visually in 0.5x lens mode)
    const coneRadius = size * 0.21;
    const halfFov = ((currentLens === '0.5x' ? 46 : 31) * Math.PI) / 180;
    const coneGrad = mapCtx.createRadialGradient(0, 0, 2, 0, 0, coneRadius);
    coneGrad.addColorStop(0, 'rgba(255, 255, 255, 0.3)');
    coneGrad.addColorStop(0.62, 'rgba(10, 132, 255, 0.14)');
    coneGrad.addColorStop(1, 'rgba(10, 132, 255, 0)');

    mapCtx.beginPath();
    mapCtx.moveTo(0, 0);
    mapCtx.arc(0, 0, coneRadius, -Math.PI * 0.5 - halfFov, -Math.PI * 0.5 + halfFov);
    mapCtx.closePath();
    mapCtx.fillStyle = coneGrad;
    mapCtx.fill();

    // Directional crisp white chevron
    mapCtx.beginPath();
    mapCtx.moveTo(0, -6.8);
    mapCtx.lineTo(4.6, 4.8);
    mapCtx.lineTo(0, 2.2);
    mapCtx.lineTo(-4.6, 4.8);
    mapCtx.closePath();
    mapCtx.fillStyle = '#ffffff';
    mapCtx.fill();
    mapCtx.lineWidth = 1.3;
    mapCtx.strokeStyle = '#111318';
    mapCtx.stroke();

    // Crisp iOS blue anchor point
    mapCtx.beginPath();
    mapCtx.arc(0, 0.4, 1.5, 0, Math.PI * 2);
    mapCtx.fillStyle = '#0a84ff';
    mapCtx.fill();

    mapCtx.restore();
    mapCtx.restore();

    lastMinimapDraw = performance.now();
    lastMapX = player.x;
    lastMapZ = player.z;
    lastMapYaw = player.yaw;
    lastMapHoverId = hoveredLandmarkId;
    lastMapLens = currentLens;
    minimapDirty = false;
  }

  function findLandmarkAtCanvasPoint(clientX, clientY, radiusPx = 18) {
    const rect = minimapCanvas.getBoundingClientRect();
    const cx = clientX - rect.left;
    const cy = clientY - rect.top;
    const tf = getMapTransform();

    let best = null;
    let bestDistSq = radiusPx * radiusPx;

    for (const lm of landmarks) {
      if (!Array.isArray(lm.mapPos) || lm.mapPos.length < 2) continue;
      const pt = worldToMap(lm.mapPos[0], lm.mapPos[1], tf);
      const lx = Math.max(10, Math.min(tf.size - 10, pt.x));
      const ly = Math.max(10, Math.min(tf.size - 10, pt.y));
      const dx = cx - lx;
      const dy = cy - ly;
      const dSq = dx * dx + dy * dy;
      if (dSq <= bestDistSq) {
        bestDistSq = dSq;
        best = lm;
      }
    }
    return best;
  }

  function onMinimapMove(e) {
    if (!minimapOpen) return;
    const hit = findLandmarkAtCanvasPoint(e.clientX, e.clientY, 18);
    const nextId = hit ? hit.id : null;
    if (nextId !== hoveredLandmarkId) {
      hoveredLandmarkId = nextId;
      minimapCanvas.classList.toggle('is-hovering-landmark', Boolean(hit));
      if (hit) {
        minimapCaptionEl.textContent = hit.name;
        minimapCaptionEl.classList.add('is-active');
      } else {
        minimapCaptionEl.textContent = DEFAULT_MAP_CAPTION;
        minimapCaptionEl.classList.remove('is-active');
      }
      minimapDirty = true;
      drawMinimap();
    }
  }

  function onMinimapLeave() {
    if (hoveredLandmarkId !== null) {
      hoveredLandmarkId = null;
      minimapCanvas.classList.remove('is-hovering-landmark');
      minimapCaptionEl.textContent = DEFAULT_MAP_CAPTION;
      minimapCaptionEl.classList.remove('is-active');
      minimapDirty = true;
      drawMinimap();
    }
  }

  function onMinimapClick(e) {
    e.stopPropagation();
    const hit = findLandmarkAtCanvasPoint(e.clientX, e.clientY, 22);
    if (hit) {
      onTeleport(hit.id);
      if (isCompactViewport()) {
        setMinimapOpen(false);
      }
    }
  }

  // =========================================================
  // CONTROL DISPATCH HELPERS
  // =========================================================
  function requestViewMode(targetMode) {
    const normalized = targetMode === 'third' ? 'third' : 'first';
    if (normalized === viewMode) return;
    if (typeof onSetViewMode === 'function') {
      onSetViewMode(normalized);
    } else if (typeof onToggleViewMode === 'function') {
      onToggleViewMode();
    } else {
      setViewMode(normalized);
    }
  }

  function requestLens(targetLens) {
    const normalized = ['0.5x', '1x', '2x', '3x'].includes(targetLens) ? targetLens : '0.5x';
    if (normalized === currentLens) return;
    if (typeof onSetLens === 'function') {
      onSetLens(normalized);
    } else if (typeof onToggleLens === 'function') {
      onToggleLens();
    } else {
      setLens(normalized);
    }
  }

  function toggleLensAction() {
    const order = ['0.5x', '1x', '2x', '3x'];
    const next = order[(order.indexOf(currentLens) + 1) % order.length];
    if (typeof onToggleLens === 'function') {
      onToggleLens();
    } else if (typeof onSetLens === 'function') {
      onSetLens(next);
    } else {
      setLens(next);
    }
  }

  // =========================================================
  // EVENT LISTENERS (Zero-latency mobile tactile bindHudTap)
  // =========================================================
  bindHudTap(lensToggleBtn, (e) => {
    const optEl = e.target?.closest?.('[data-ph-lens-opt]');
    const clickedOpt = optEl?.dataset?.phLensOpt;
    if (clickedOpt && clickedOpt !== currentLens) {
      requestLens(clickedOpt);
    } else {
      toggleLensAction();
    }
  });

  bindHudTap(muteToggleBtn, () => {
    onToggleMuted?.();
  });

  bindHudTap(mapToggleBtn, () => {
    setMinimapOpen(!minimapOpen);
  });

  bindHudTap(sheetToggleBtn, () => {
    setSheetOpen(!sheetOpen);
  });

  bindHudTap(sheetCloseBtn, () => {
    setSheetOpen(false);
  });

  sheetBackdropEl.addEventListener('click', (e) => {
    if (e.target === sheetBackdropEl) {
      setSheetOpen(false);
    }
  });

  sheetCardEl.addEventListener('click', (e) => {
    e.stopPropagation();
  });

  bindHudTap(touchSwitchBtn, () => {
    onToggleTouch();
  });

  openGuideBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    openGuideBtn.blur();
    openModal('help');
  });

  for (const btn of allTimeBtns) {
    bindHudTap(btn, () => {
      const mode = btn.dataset.phTime;
      if (mode) onSetTimeOfDay(mode);
    });
  }

  for (const sliderEl of allTimeSliders) {
    sliderEl.addEventListener('pointerdown', (e) => e.stopPropagation());
    sliderEl.addEventListener('input', (e) => {
      e.stopPropagation();
      const h = Number(sliderEl.value);
      if (Number.isFinite(h)) {
        setTimeHourState({ hour: h, live: false });
        onSetTimeHour(h);
      }
    });
  }

  for (const liveEl of allTimeLiveBtns) {
    bindHudTap(liveEl, () => {
      onSetTimeLive();
    });
  }

  for (const btn of allWeatherBtns) {
    bindHudTap(btn, () => {
      const w = btn.dataset.phWeather;
      if (w) onSetWeather?.(w);
    });
  }

  for (const btn of allViewBtns) {
    bindHudTap(btn, () => {
      const mode = btn.dataset.phView;
      if (!mode) return;
      if (droneActive) {
        onToggleDrone?.();
      }
      requestViewMode(mode);
    });
  }

  bindHudTap(droneToggleBtn, () => {
    onToggleDrone?.();
  });

  bindHudTap(musicSwitchBtn, () => {
    onSetMusicEnabled?.(!musicEnabled);
  });

  bindHudTap(bellBtn, () => {
    onTriggerBell?.();
  });

  bindHudTap(photoModeBtn, () => {
    setSheetOpen(false);
    onOpenPhotoMode?.();
  });

  bindHudTap(fireworksBtn, () => {
    if (!fireworksUnlocked) return;
    setSheetOpen(false);
    onStartFireworks?.();
  });

  bindHudTap(urretxuMapBtn, () => {
    setSheetOpen(false);
    onOpenUrretxuMap?.();
  });

  for (const btn of allLensBtns) {
    bindHudTap(btn, () => {
      const lens = btn.dataset.phLens;
      if (lens) requestLens(lens);
    });
  }

  startBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    startBtn.blur();
    if (!isReady || hasError) return;
    closeModal();
    onStart();
  });

  freeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    freeBtn.blur();
    if (!isReady || hasError) return;
    closeModal();
  });

  bindHudTap(modalCloseBtn, () => {
    closeModal();
  });

  modalBackdropEl.addEventListener('click', (e) => {
    if (e.target === modalBackdropEl && isReady && !hasError) {
      closeModal();
    }
  });

  modalCardEl.addEventListener('click', (e) => {
    e.stopPropagation();
  });

  errorRetryBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    window.location.reload();
  });

  minimapCanvas.addEventListener('mousemove', onMinimapMove, { passive: true });
  minimapCanvas.addEventListener('mouseleave', onMinimapLeave, { passive: true });
  minimapCanvas.addEventListener('click', onMinimapClick);

  const onDocumentPointerDown = (e) => {
    if (!minimapOpen || !isCompactViewport()) return;
    if (minimapCardEl.contains(e.target) || mapToggleBtn.contains(e.target)) return;
    setMinimapOpen(false);
  };
  document.addEventListener('pointerdown', onDocumentPointerDown, { passive: true });

  const onWindowResize = () => {
    if (minimapOpen) {
      resizeMinimapCanvas();
      minimapDirty = true;
      drawMinimap();
    }
  };
  window.addEventListener('resize', onWindowResize, { passive: true });

  let resizeObserver = null;
  if (typeof ResizeObserver === 'function') {
    resizeObserver = new ResizeObserver(() => {
      if (minimapOpen) {
        resizeMinimapCanvas();
        minimapDirty = true;
        drawMinimap();
      }
    });
    resizeObserver.observe(minimapCanvas);
  }

  const onWindowKeyDown = (e) => {
    if (e.key !== 'Escape') return;
    if (sheetOpen) {
      setSheetOpen(false);
      return;
    }
    if (welcomeModalOpen && isReady && !hasError) {
      closeModal();
    }
  };
  window.addEventListener('keydown', onWindowKeyDown);

  // =========================================================
  // PUBLIC API METHODS
  // =========================================================
  function setLoadingProgress(pct, label) {
    const safePct = Number.isFinite(pct) ? Math.max(0, Math.min(100, pct)) : 0;
    const rounded = Math.round(safePct);
    loaderFillEl.style.width = `${safePct}%`;
    loaderPctEl.textContent = `${rounded}%`;
    loaderBarEl.setAttribute('aria-valuenow', String(rounded));
    if (typeof label === 'string' && label.trim().length > 0) {
      loaderLabelEl.textContent = label;
    }
  }

  function setReady(metadata) {
    isReady = true;
    hasError = false;

    if (metadata?.walkableBounds) {
      bounds = {
        ...DEFAULT_BOUNDS,
        ...metadata.walkableBounds,
      };
      bgCacheKey = '';
    }

    if (Array.isArray(metadata?.landmarks) && metadata.landmarks.length > 0) {
      landmarks = metadata.landmarks.map((lm) => ({ ...lm }));
    }

    setLoadingProgress(100, 'Plaza prest dago');
    loaderEl.hidden = true;
    errorCardEl.hidden = true;
    modalActionsEl.hidden = false;

    startBtn.disabled = false;
    freeBtn.disabled = false;
    syncModalCopy();

    renderLandmarks();
    if (minimapOpen) {
      resizeMinimapCanvas();
      minimapDirty = true;
      drawMinimap();
    }
    syncHintPill();
    syncCrosshair();
  }

  function setLocked(locked) {
    isLocked = Boolean(locked);
    if (isLocked && !hasError) {
      hasDismissedWelcome = true;
      if (sheetOpen) {
        sheetOpen = false;
        sheetBackdropEl.classList.remove('is-open');
        sheetToggleBtn.classList.remove('is-active');
        sheetToggleBtn.setAttribute('aria-expanded', 'false');
      }
      if (welcomeModalOpen) {
        welcomeModalOpen = false;
        modalBackdropEl.classList.remove('is-open');
      }
      notifyOverlayChange();
    }
    syncCrosshair();
    syncHintPill();
  }

  function syncViewModeButtons() {
    for (const btn of allViewBtns) {
      const isInSheet = btn.classList.contains('ph-seg-btn');
      const active = btn.dataset.phView === viewMode && (!isInSheet || !droneActive);
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
    if (droneToggleBtn) {
      droneToggleBtn.classList.toggle('is-active', droneActive);
      droneToggleBtn.setAttribute('aria-pressed', droneActive ? 'true' : 'false');
    }
  }

  function setViewMode(mode) {
    const normalized = mode === 'third' ? 'third' : 'first';
    viewMode = normalized;
    syncViewModeButtons();
    syncCrosshair();
  }

  function setTimeHourState({ hour = 18.25, live = true } = {}) {
    timeHour = (((Number(hour) || 0) % 24) + 24) % 24;
    timeLive = Boolean(live);
    const label = formatHourHHMM(timeHour);
    for (const r of allTimeReadouts) {
      r.textContent = label;
    }
    for (const s of allTimeSliders) {
      if (Math.abs(Number(s.value) - timeHour) > 0.01) {
        s.value = timeHour.toFixed(2);
      }
    }
    for (const lb of allTimeLiveBtns) {
      lb.classList.toggle('is-active', timeLive);
      lb.setAttribute('aria-pressed', timeLive ? 'true' : 'false');
    }
  }

  function setTimeOfDay(mode) {
    if (mode !== 'day' && mode !== 'sunset' && mode !== 'night') return;
    timeOfDay = mode;
    for (const btn of allTimeBtns) {
      const active = btn.dataset.phTime === timeOfDay;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
  }

  function setWeather(weather) {
    if (weather !== 'clear' && weather !== 'sirimiri' && weather !== 'snow' && weather !== 'fog') {
      return;
    }
    currentWeather = weather;
    for (const btn of allWeatherBtns) {
      const active = btn.dataset.phWeather === currentWeather;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
  }

  function setMuted(muted) {
    isMuted = Boolean(muted);
    if (muteIconEl) {
      muteIconEl.textContent = isMuted ? '🔇' : '🔊';
    }
    if (muteToggleBtn) {
      muteToggleBtn.classList.toggle('is-muted', isMuted);
      muteToggleBtn.setAttribute('aria-pressed', isMuted ? 'true' : 'false');
    }
  }

  function setMusicEnabled(enabled) {
    musicEnabled = Boolean(enabled);
    if (musicSwitchBtn) {
      musicSwitchBtn.classList.toggle('is-on', musicEnabled);
      musicSwitchBtn.setAttribute('aria-checked', musicEnabled ? 'true' : 'false');
    }
  }

  function setDroneActive(active) {
    droneActive = Boolean(active);
    syncViewModeButtons();
    syncCrosshair();
  }

  function setFireworksUnlocked(unlocked) {
    fireworksUnlocked = Boolean(unlocked);
    if (fireworksBtn) {
      fireworksBtn.disabled = !fireworksUnlocked;
      fireworksBtn.classList.toggle('is-locked', !fireworksUnlocked);
      fireworksBtn.setAttribute('aria-disabled', fireworksUnlocked ? 'false' : 'true');
    }
    if (fireworksBadgeEl) {
      fireworksBadgeEl.hidden = fireworksUnlocked;
    }
  }

  function setChromeHidden(hidden) {
    chromeHidden = Boolean(hidden);
    if (chromeHidden && sheetOpen) {
      setSheetOpen(false);
    }
    hudEl.classList.toggle('is-chrome-hidden', chromeHidden);
    syncCrosshair();
    syncHintPill();
  }

  function setLens(lens) {
    const normalized = ['0.5x', '1x', '2x', '3x'].includes(lens) ? lens : '0.5x';
    currentLens = normalized;

    for (const optEl of lensOptEls) {
      const opt = optEl.dataset.phLensOpt;
      const active = opt === currentLens;
      optEl.classList.toggle('is-active', active);
      const baseNum = opt.replace('x', '');
      optEl.textContent = active ? `${baseNum}×` : baseNum;
    }

    lensToggleBtn.setAttribute(
      'aria-label',
      `Lentea aldatu · Orain ${currentLens.replace('x', '×')}`
    );

    for (const btn of allLensBtns) {
      const active = btn.dataset.phLens === currentLens;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }

    minimapDirty = true;
    if (minimapOpen && !getAnyOverlayOpen()) {
      drawMinimap();
    }
  }

  function setTouchEnabled(enabled) {
    touchEnabled = Boolean(enabled);
    touchSwitchBtn.classList.toggle('is-on', touchEnabled);
    touchSwitchBtn.setAttribute('aria-checked', touchEnabled ? 'true' : 'false');
    syncModalCopy();
    syncHintPill();
  }

  function updatePlayerState(state, _fps) {
    if (state) {
      if (Number.isFinite(state.x)) player.x = state.x;
      if (Number.isFinite(state.y)) player.y = state.y;
      if (Number.isFinite(state.z)) player.z = state.z;
      if (Number.isFinite(state.yaw)) player.yaw = state.yaw;
      if (Number.isFinite(state.pitch)) player.pitch = state.pitch;
      if (Number.isFinite(state.speed)) player.speed = state.speed;
      if (typeof state.grounded === 'boolean') player.grounded = state.grounded;

      if ((state.viewMode === 'first' || state.viewMode === 'third') && state.viewMode !== viewMode) {
        setViewMode(state.viewMode);
      }
      if (['0.5x', '1x', '2x', '3x'].includes(state.lens) && state.lens !== currentLens) {
        setLens(state.lens);
      }
      if (typeof state.locked === 'boolean' && state.locked !== isLocked) {
        setLocked(state.locked);
      }
    }

    // 0 Hz when minimap is collapsed, hidden, chrome suppressed, or behind a modal/sheet (zero DOM layout reads)
    if (!minimapOpen || chromeHidden || getAnyOverlayOpen()) {
      return;
    }

    // ~22 Hz throttle + dirty-check
    const now = performance.now();
    if (!minimapDirty && now - lastMinimapDraw < MINIMAP_INTERVAL_MS) {
      return;
    }

    const moved =
      !Number.isFinite(lastMapX) ||
      Math.abs(player.x - lastMapX) >= 0.04 ||
      Math.abs(player.z - lastMapZ) >= 0.04 ||
      Math.abs(player.yaw - lastMapYaw) >= 0.01 ||
      hoveredLandmarkId !== lastMapHoverId ||
      currentLens !== lastMapLens;

    if (!minimapDirty && !moved) {
      return;
    }

    drawMinimap();
  }

  function showToast(msg) {
    if (!msg) return;
    if (toastTimer) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
    toastTextEl.textContent = String(msg);
    toastEl.classList.add('is-visible');
    toastTimer = setTimeout(() => {
      toastEl.classList.remove('is-visible');
      toastTimer = null;
    }, 2200);
  }

  function showError(msg) {
    hasError = true;
    sheetOpen = false;
    sheetBackdropEl.classList.remove('is-open');
    sheetToggleBtn.classList.remove('is-active');
    sheetToggleBtn.setAttribute('aria-expanded', 'false');

    welcomeModalOpen = true;
    loaderEl.hidden = true;
    controlsGridEl.hidden = true;
    modalActionsEl.hidden = true;
    modalTipEl.hidden = true;
    modalCloseBtn.hidden = true;
    errorCardEl.hidden = false;
    errorMsgEl.textContent =
      msg || 'Ustekabeko errorea gertatu da plazaren 3D eredua kargatzean.';
    modalBackdropEl.classList.add('is-open');
    syncCrosshair();
    syncHintPill();
    notifyOverlayChange();
  }

  function dispose() {
    if (toastTimer) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
    if (resizeObserver) {
      resizeObserver.disconnect();
      resizeObserver = null;
    }
    document.removeEventListener('pointerdown', onDocumentPointerDown);
    window.removeEventListener('resize', onWindowResize);
    window.removeEventListener('keydown', onWindowKeyDown);
    minimapCanvas.removeEventListener('mousemove', onMinimapMove);
    minimapCanvas.removeEventListener('mouseleave', onMinimapLeave);
    minimapCanvas.removeEventListener('click', onMinimapClick);
    if (hudEl.parentNode === rootEl) {
      rootEl.removeChild(hudEl);
    }
  }

  // Initial UI sync
  renderLandmarks();
  setLens(currentLens);
  setViewMode(viewMode);
  setTimeOfDay(timeOfDay);
  setWeather(currentWeather);
  setMuted(isMuted);
  setMusicEnabled(musicEnabled);
  setDroneActive(droneActive);
  setFireworksUnlocked(fireworksUnlocked);
  setTouchEnabled(touchEnabled);
  setMinimapOpen(minimapOpen);
  syncModalCopy();

  return {
    setLoadingProgress,
    setReady,
    setLocked,
    setViewMode,
    setTimeOfDay,
    setTimeHourState,
    setWeather,
    setLens,
    setMuted,
    setMusicEnabled,
    setDroneActive,
    setFireworksUnlocked,
    setChromeHidden,
    setTouchEnabled,
    dismissIntro,
    isModalOpen: () => getAnyOverlayOpen(),
    updatePlayerState,
    showToast,
    showError,
    dispose,
  };
}
