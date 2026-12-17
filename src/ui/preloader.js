import {
  GERNIKAKO_ARBOLA_POINT,
  IPARRAGIRRE_PLAZA_POINT,
  PAGOETA_PLAZA_POINT,
  SANTA_BARBARA_POINT,
  URRETXU_OUTLINE_PATH,
  URRETXU_REGIONS,
  URRETXU_SVG_VIEWBOX,
} from '../map/urretxuVectorGeo.js';
import './preloader.css';

const PLAZA_ENTRIES = [
  {
    sceneId: 'iparragirre-plaza',
    code: '01',
    label: '01 · IPARRAGIRRE PLAZA',
    point: IPARRAGIRRE_PLAZA_POINT,
    labelOffset: { dx: 11, dy: 4 },
  },
  {
    sceneId: 'pagoeta-plaza',
    code: '02',
    label: '02 · PAGOETA PLAZA',
    point: PAGOETA_PLAZA_POINT,
    labelOffset: { dx: -26, dy: 4 },
  },
  {
    sceneId: 'gernikako-arbola-plaza',
    code: '03',
    label: '03 · GERNIKAKO ARBOLA',
    point: GERNIKAKO_ARBOLA_POINT,
    labelOffset: { dx: 11, dy: -6 },
  },
  {
    sceneId: 'santa-barbara',
    code: '04',
    label: '04 · SANTA BÁRBARA',
    point: SANTA_BARBARA_POINT,
    labelOffset: { dx: -24, dy: -11 },
  },
];

function formatPct(pct) {
  const clamped = Math.max(0, Math.min(100, Math.round(Number.isFinite(pct) ? pct : 0)));
  return `${String(clamped).padStart(2, '0')}%`;
}

/**
 * Museum-grade Swiss editorial preloader matching Urretxu's Warm Paper Canvas
 * palette, architectural hairline grid, and real OpenStreetMap municipal geometry.
 *
 * @param {HTMLElement} [mountEl]
 * @returns {{
 *   setProgress: (pct: number, statusText?: string) => void,
 *   setPlazaState: (sceneId: string, state: string, detail?: number | string) => void,
 *   dismiss: () => Promise<void>,
 *   dispose: () => void,
 * }}
 */
export function createPreloader(mountEl = typeof document !== 'undefined' ? document.body : null) {
  if (!(mountEl instanceof HTMLElement)) {
    return {
      setProgress() {},
      setPlazaState() {},
      dismiss: () => Promise.resolve(),
      dispose() {},
    };
  }

  const sectorMarkup = URRETXU_REGIONS.map(
    (region) => `<path d="${region.d}" />`
  ).join('');

  const dotsMarkup = PLAZA_ENTRIES.map(
    (item) => `
      <g
        class="up-plaza-dot"
        data-plaza-dot="${item.sceneId}"
        transform="translate(${item.point.x}, ${item.point.y})"
      >
        <circle class="up-plaza-dot__pulse" cx="0" cy="0" r="14" />
        <circle class="up-plaza-dot__ring" cx="0" cy="0" r="12" />
        <line class="up-plaza-dot__tick" x1="-16" y1="0" x2="-9" y2="0" />
        <line class="up-plaza-dot__tick" x1="9" y1="0" x2="16" y2="0" />
        <line class="up-plaza-dot__tick" x1="0" y1="-16" x2="0" y2="-9" />
        <line class="up-plaza-dot__tick" x1="0" y1="9" x2="0" y2="16" />
        <circle class="up-plaza-dot__core" cx="0" cy="0" r="3.6" />
        <text class="up-plaza-dot__code" x="${item.labelOffset.dx}" y="${item.labelOffset.dy}">${item.code}</text>
      </g>
    `
  ).join('');

  const ledgerMarkup = PLAZA_ENTRIES.map(
    (item) => `
      <li class="up-ledger__row" data-plaza-row="${item.sceneId}">
        <span class="up-ledger__name">${item.label}</span>
        <span class="up-ledger__status" data-plaza-status>ITXOITEN</span>
        <span class="up-ledger__bar" data-plaza-bar aria-hidden="true"></span>
      </li>
    `
  ).join('');

  const el = document.createElement('div');
  el.className = 'up-preloader';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', 'Urretxu 3D kargatzen');

  el.innerHTML = `
    <div class="up-grid-lines" aria-hidden="true">
      <span class="up-grid-line up-grid-line--1"></span>
      <span class="up-grid-line up-grid-line--2"></span>
      <span class="up-grid-line up-grid-line--3"></span>
      <span class="up-grid-line up-grid-line--4"></span>
      <span class="up-grid-line up-grid-line--5"></span>
      <span class="up-grid-line up-grid-line--6"></span>
    </div>

    <header class="up-topbar">
      <div class="up-index-mark">
        <span class="up-menu-bars" aria-hidden="true">
          <span></span>
          <span></span>
        </span>
        <span class="up-top-label">URRETXU · GIPUZKOA</span>
      </div>

      <span class="up-coords">43.0928° N · 2.3182° W</span>

      <span class="up-edition-tag">
        <i class="up-edition-dot" aria-hidden="true"></i>
        <span>3D ARTXIBOA</span>
      </span>
    </header>

    <div class="up-title-block">
      <p class="up-eyebrow">ARKITEKTURA · 1:1 ESKALA</p>
      <h1 class="up-title">URRETXU</h1>
      <p class="up-subtitle">Pausoz pauso · 3D Arkitektura</p>
    </div>

    <div class="up-stage-wrap" aria-hidden="true">
      <div class="up-vector-stage">
        <svg
          class="up-svg"
          viewBox="0 0 ${URRETXU_SVG_VIEWBOX.width} ${URRETXU_SVG_VIEWBOX.height}"
          preserveAspectRatio="xMidYMid meet"
        >
          <defs>
            <clipPath id="up-exact-boundary">
              <path d="${URRETXU_OUTLINE_PATH}" />
            </clipPath>
          </defs>

          <path class="up-map-fill" d="${URRETXU_OUTLINE_PATH}" />
          <g clip-path="url(#up-exact-boundary)" class="up-map-sectors">
            ${sectorMarkup}
          </g>
          <path class="up-map-ghost-outline" d="${URRETXU_OUTLINE_PATH}" />
          <path class="up-map-outline" d="${URRETXU_OUTLINE_PATH}" pathLength="1000" />
          ${dotsMarkup}
        </svg>
      </div>
    </div>

    <aside class="up-ledger" aria-label="Plazen prestaketa">
      <div class="up-ledger__header">
        <span>EREMUAK</span>
        <span>EGOERA</span>
      </div>
      <ul class="up-ledger__list">
        ${ledgerMarkup}
      </ul>
    </aside>

    <div class="up-progress-block">
      <div class="up-pct" data-up-pct>00%</div>
      <div
        class="up-meter-track"
        role="progressbar"
        aria-valuemin="0"
        aria-valuemax="100"
        aria-valuenow="0"
        aria-label="Aurrerapen orokorra"
        data-up-progressbar
      >
        <div class="up-meter-fill"></div>
      </div>
      <p class="up-status-text" data-up-status aria-live="polite">3D motorra prestatzen…</p>
    </div>

    <div class="up-footnote" aria-hidden="true">
      UDAL MUGA BEKTORIALA · GLB + BVH
    </div>
  `;

  mountEl.appendChild(el);

  const pctEl = el.querySelector('[data-up-pct]');
  const progressBarEl = el.querySelector('[data-up-progressbar]');
  const statusEl = el.querySelector('[data-up-status]');

  const rowByScene = new Map();
  el.querySelectorAll('[data-plaza-row]').forEach((row) => {
    const id = row.getAttribute('data-plaza-row');
    rowByScene.set(id, {
      row,
      status: row.querySelector('[data-plaza-status]'),
      bar: row.querySelector('[data-plaza-bar]'),
    });
  });

  const dotByScene = new Map();
  el.querySelectorAll('[data-plaza-dot]').forEach((dot) => {
    dotByScene.set(dot.getAttribute('data-plaza-dot'), dot);
  });

  let disposed = false;
  let dismissPromise = null;
  let dismissTimer = null;

  function setProgress(pct, statusText) {
    if (disposed) return;
    const clamped = Math.max(0, Math.min(100, Number.isFinite(pct) ? pct : 0));
    const rounded = Math.round(clamped);

    el.style.setProperty('--up-progress', (clamped / 100).toFixed(4));
    el.classList.toggle('is-complete', rounded >= 100);

    if (pctEl) {
      pctEl.textContent = formatPct(rounded);
    }
    if (progressBarEl) {
      progressBarEl.setAttribute('aria-valuenow', String(rounded));
    }
    if (typeof statusText === 'string' && statusText.length > 0 && statusEl) {
      statusEl.textContent = statusText;
    }
  }

  function setPlazaState(sceneId, state, detail) {
    if (disposed || !sceneId) return;
    const entry = rowByScene.get(sceneId);
    const dot = dotByScene.get(sceneId);
    const normalized = String(state || 'pending').toLowerCase();

    const isDownloading =
      normalized === 'downloading' ||
      normalized === 'loading' ||
      normalized === 'building' ||
      normalized === 'parsing' ||
      normalized === 'processing';
    const isReady = normalized === 'ready' || normalized === 'done';
    const isError = normalized === 'error' || normalized === 'failed';

    if (entry) {
      const { row, status, bar } = entry;
      row.classList.toggle('is-downloading', isDownloading);
      row.classList.toggle('is-ready', isReady);
      row.classList.toggle('is-error', isError);

      if (status) {
        if (isReady) {
          status.textContent = 'PREST ✓';
        } else if (normalized === 'downloading' || normalized === 'loading') {
          if (typeof detail === 'number' && Number.isFinite(detail)) {
            const p = Math.max(0, Math.min(100, Math.round(detail)));
            status.textContent = `KARGATZEN ${String(p).padStart(2, '0')}%`;
            if (bar) bar.style.width = `${p}%`;
          } else if (typeof detail === 'string' && detail.length > 0) {
            status.textContent = detail;
          } else {
            status.textContent = 'KARGATZEN…';
          }
        } else if (isDownloading) {
          status.textContent =
            typeof detail === 'string' && detail.length > 0 ? detail : 'PRESTATZEN…';
          if (bar) bar.style.width = '100%';
        } else if (isError) {
          status.textContent =
            typeof detail === 'string' && detail.length > 0 ? detail : 'ONDOREN';
          if (bar) bar.style.width = '0%';
        } else {
          status.textContent = 'ITXOITEN';
          if (bar) bar.style.width = '0%';
        }
      }
    }

    if (dot) {
      dot.classList.toggle('is-downloading', isDownloading);
      dot.classList.toggle('is-ready', isReady);
    }
  }

  function dismiss() {
    if (disposed) return Promise.resolve();
    if (dismissPromise) return dismissPromise;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;

    el.setAttribute('aria-hidden', 'true');
    el.classList.add('is-dismissing');

    dismissPromise = new Promise((resolve) => {
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        if (dismissTimer) {
          clearTimeout(dismissTimer);
          dismissTimer = null;
        }
        el.removeEventListener('transitionend', onTransitionEnd);
        dispose();
        resolve();
      };

      const onTransitionEnd = (e) => {
        if (e.target === el && (e.propertyName === 'opacity' || e.propertyName === 'transform')) {
          finish();
        }
      };

      if (prefersReducedMotion) {
        requestAnimationFrame(finish);
        return;
      }

      el.addEventListener('transitionend', onTransitionEnd);
      dismissTimer = setTimeout(finish, 420);
    });

    return dismissPromise;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    if (dismissTimer) {
      clearTimeout(dismissTimer);
      dismissTimer = null;
    }
    el.remove();
    rowByScene.clear();
    dotByScene.clear();
  }

  return {
    setProgress,
    setPlazaState,
    dismiss,
    dispose,
  };
}
