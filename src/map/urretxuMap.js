import {
  TOP_NAV_ITEMS,
  URRETXU_OVERVIEW,
  URRETXU_PINS,
  URRETXU_SECTOR_DETAILS,
} from './urretxuMapData.js';
import {
  GERNIKAKO_ARBOLA_POINT,
  IPARRAGIRRE_PLAZA_POINT,
  PAGOETA_PLAZA_POINT,
  SANTA_BARBARA_POINT,
  URRETXU_OUTLINE_PATH,
  URRETXU_REGIONS,
  URRETXU_SVG_VIEWBOX,
} from './urretxuVectorGeo.js';
import './urretxuMap.css';

const escapeHtml = (value) =>
  String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');

/**
 * Urretxuko mapa editorial bektorial ultraminimalista sortzen du.
 * Benetako OpenStreetMap udal-geometria erabiltzen du SVG garbian,
 * inolako IA irudi edo ikono astunik gabe.
 *
 * @param {{ root: HTMLElement, onSelectLocation?: (pin: import('./urretxuMapData.js').UrretxuPin) => void }} options
 */
export function createUrretxuMap({ root, onSelectLocation = () => {} } = {}) {
  if (!(root instanceof HTMLElement)) {
    throw new Error('Urretxuko mapak HTML edukiontzi bat behar du.');
  }

  const primaryPin = URRETXU_PINS.find((pin) => pin.available) ?? URRETXU_PINS[0];
  const pinByRegionId = new Map(URRETXU_PINS.map((pin) => [pin.regionId, pin]));
  const pinBySceneId = new Map(URRETXU_PINS.map((pin) => [pin.sceneId, pin]));
  const pointBySceneId = {
    'iparragirre-plaza': IPARRAGIRRE_PLAZA_POINT,
    'pagoeta-plaza': PAGOETA_PLAZA_POINT,
    'santa-barbara': SANTA_BARBARA_POINT,
    'gernikako-arbola-plaza': GERNIKAKO_ARBOLA_POINT,
  };
  let activeKey = 'urretxu';
  let visible = false;
  let entering = false;
  let enterTimer = null;
  let loadReady = false;
  let loadProgress = 0;
  let loadLabel = '';
  let pendingPin = null;

  // Clean vector zoom & pan
  let zoom = 1;
  let panX = 0;
  let panY = 0;
  const MIN_ZOOM = 1;
  const MAX_ZOOM = 2.4;

  const navMarkup = TOP_NAV_ITEMS.map((key) => {
    const label =
      key === 'urretxu'
        ? URRETXU_OVERVIEW.navLabel
        : URRETXU_SECTOR_DETAILS[key]?.navLabel || key.toUpperCase();
    return `<button type="button" class="um-nav__item" data-nav-key="${escapeHtml(key)}">${escapeHtml(label)}</button>`;
  }).join('');

  const regionsMarkup = URRETXU_REGIONS.map((region) => {
    const isPlaza = pinByRegionId.has(region.id);
    return `
      <path
        class="um-region ${isPlaza ? 'is-plaza-zone' : ''}"
        data-region-id="${escapeHtml(region.id)}"
        d="${region.d}"
        fill="${region.fill}"
        role="button"
        tabindex="0"
        aria-label="${escapeHtml(region.name)}${isPlaza ? ' — 3D plazan sartu' : ''}"
      />
    `;
  }).join('');

  const px = IPARRAGIRRE_PLAZA_POINT.x;
  const py = IPARRAGIRRE_PLAZA_POINT.y;
  const ppx = PAGOETA_PLAZA_POINT.x;
  const ppy = PAGOETA_PLAZA_POINT.y;
  const sbx = SANTA_BARBARA_POINT.x;
  const sby = SANTA_BARBARA_POINT.y;
  const gax = GERNIKAKO_ARBOLA_POINT.x;
  const gay = GERNIKAKO_ARBOLA_POINT.y;

  root.classList.add('urretxu-map-root');
  root.innerHTML = `
    <section class="urretxu-map" aria-label="Urretxu — Mapa Editoriala" aria-hidden="true">
      <!-- Architectural vertical Swiss hairline grid -->
      <div class="um-grid-lines" aria-hidden="true">
        <span class="um-grid-line um-grid-line--1"></span>
        <span class="um-grid-line um-grid-line--2"></span>
        <span class="um-grid-line um-grid-line--3"></span>
        <span class="um-grid-line um-grid-line--4"></span>
        <span class="um-grid-line um-grid-line--5"></span>
        <span class="um-grid-line um-grid-line--6"></span>
      </div>

      <!-- Top Editorial Bar -->
      <header class="um-topbar">
        <button type="button" class="um-menu-mark" data-action="reset-overview" title="Urretxu ikuspegi orokorra" aria-label="Urretxu ikuspegi orokorra">
          <span></span>
          <span></span>
        </button>

        <nav class="um-nav" aria-label="Urretxuko eremuak">
          ${navMarkup}
        </nav>

        <button type="button" class="um-corner-glyph" data-action="quick-enter" title="Iparragirre Plaza 3Dn sartu" aria-label="Iparragirre Plaza 3Dn sartu">
          <span class="um-corner-glyph__dots" aria-hidden="true"><i></i><i></i></span>
        </button>
      </header>

      <!-- Main Editorial Canvas -->
      <div class="um-stage-wrap" role="region" aria-label="Urretxuko mapa bektoriala">
        <div class="um-vector-stage">
          <svg
            class="um-svg"
            viewBox="0 0 ${URRETXU_SVG_VIEWBOX.width} ${URRETXU_SVG_VIEWBOX.height}"
            preserveAspectRatio="xMidYMid meet"
            role="img"
            aria-label="Urretxuko udalerriaren mapa bektoriala"
          >
            <defs>
              <clipPath id="urretxu-exact-boundary">
                <path d="${URRETXU_OUTLINE_PATH}" />
              </clipPath>
            </defs>

            <!-- Interlocking matte vector regions clipped to exact real Urretxu municipal outline -->
            <g clip-path="url(#urretxu-exact-boundary)" class="um-regions-group">
              ${regionsMarkup}
            </g>

            <!-- Clean outer perimeter hairline -->
            <path class="um-outline" d="${URRETXU_OUTLINE_PATH}" />

            <!-- Ultra-minimalist architectural marker for Iparragirre Plaza -->
            <g
              class="um-marker"
              data-action="enter-plaza"
              data-scene-id="iparragirre-plaza"
              role="button"
              tabindex="0"
              aria-label="Iparragirre Plaza — Sakatu 3D plazan sartzeko"
              transform="translate(${px}, ${py})"
            >
              <!-- Invisible generous 48px hit target -->
              <circle class="um-marker__hit" cx="0" cy="0" r="28" />
              <!-- Subtle architectural ring + hairline crosshair -->
              <circle class="um-marker__halo" cx="0" cy="0" r="14" />
              <line class="um-marker__tick" x1="-19" y1="0" x2="-11" y2="0" />
              <line class="um-marker__tick" x1="11" y1="0" x2="19" y2="0" />
              <line class="um-marker__tick" x1="0" y1="-19" x2="0" y2="-11" />
              <line class="um-marker__tick" x1="0" y1="11" x2="0" y2="19" />
              <circle class="um-marker__core-outer" cx="0" cy="0" r="6.5" />
              <circle class="um-marker__core-inner" cx="0" cy="0" r="2.6" />

              <!-- Precision hairline leader line & editorial callout -->
              <polyline class="um-marker__leader" points="-10,-10 -34,-34 -168,-34" />
              <text class="um-marker__label" x="-168" y="-42">IPARRAGIRRE PLAZA</text>
              <text class="um-marker__sublabel" data-marker-status x="-168" y="-21">3D · SARTU ↗</text>
            </g>

            <!-- Ultra-minimalist architectural marker for Pagoeta Plaza -->
            <g
              class="um-marker"
              data-action="enter-plaza"
              data-scene-id="pagoeta-plaza"
              role="button"
              tabindex="0"
              aria-label="Pagoeta Plaza — Sakatu 3D plazan sartzeko"
              transform="translate(${ppx}, ${ppy})"
            >
              <circle class="um-marker__hit" cx="0" cy="0" r="28" />
              <circle class="um-marker__halo" cx="0" cy="0" r="14" />
              <line class="um-marker__tick" x1="-19" y1="0" x2="-11" y2="0" />
              <line class="um-marker__tick" x1="11" y1="0" x2="19" y2="0" />
              <line class="um-marker__tick" x1="0" y1="-19" x2="0" y2="-11" />
              <line class="um-marker__tick" x1="0" y1="11" x2="0" y2="19" />
              <circle class="um-marker__core-outer" cx="0" cy="0" r="6.5" />
              <circle class="um-marker__core-inner" cx="0" cy="0" r="2.6" />

              <polyline class="um-marker__leader" points="-10,-10 -34,-34 -168,-34" />
              <text class="um-marker__label" x="-168" y="-42">PAGOETA PLAZA</text>
              <text class="um-marker__sublabel" data-marker-status x="-168" y="-21">3D · SARTU ↗</text>
            </g>

            <!-- Ultra-minimalist architectural marker for Santa Barbara -->
            <g
              class="um-marker"
              data-action="enter-plaza"
              data-scene-id="santa-barbara"
              role="button"
              tabindex="0"
              aria-label="Santa Bárbara — Sakatu 3D eremuan sartzeko"
              transform="translate(${sbx}, ${sby})"
            >
              <circle class="um-marker__hit" cx="0" cy="0" r="28" />
              <circle class="um-marker__halo" cx="0" cy="0" r="14" />
              <line class="um-marker__tick" x1="-19" y1="0" x2="-11" y2="0" />
              <line class="um-marker__tick" x1="11" y1="0" x2="19" y2="0" />
              <line class="um-marker__tick" x1="0" y1="-19" x2="0" y2="-11" />
              <line class="um-marker__tick" x1="0" y1="11" x2="0" y2="19" />
              <circle class="um-marker__core-outer" cx="0" cy="0" r="6.5" />
              <circle class="um-marker__core-inner" cx="0" cy="0" r="2.6" />

              <polyline class="um-marker__leader" points="-10,-10 -34,-34 -168,-34" />
              <text class="um-marker__label" x="-168" y="-42">SANTA BÁRBARA</text>
              <text class="um-marker__sublabel" data-marker-status x="-168" y="-21">3D · SARTU ↗</text>
            </g>

            <!-- Ultra-minimalist architectural marker for Gernikako Arbola Plaza -->
            <g
              class="um-marker"
              data-action="enter-plaza"
              data-scene-id="gernikako-arbola-plaza"
              role="button"
              tabindex="0"
              aria-label="Gernikako Arbola Plaza — Sakatu 3D plazan sartzeko"
              transform="translate(${gax}, ${gay})"
            >
              <circle class="um-marker__hit" cx="0" cy="0" r="28" />
              <circle class="um-marker__halo" cx="0" cy="0" r="14" />
              <line class="um-marker__tick" x1="-19" y1="0" x2="-11" y2="0" />
              <line class="um-marker__tick" x1="11" y1="0" x2="19" y2="0" />
              <line class="um-marker__tick" x1="0" y1="-19" x2="0" y2="-11" />
              <line class="um-marker__tick" x1="0" y1="11" x2="0" y2="19" />
              <circle class="um-marker__core-outer" cx="0" cy="0" r="6.5" />
              <circle class="um-marker__core-inner" cx="0" cy="0" r="2.6" />

              <polyline class="um-marker__leader" points="-10,-10 -34,-34 -188,-34" />
              <text class="um-marker__label" x="-188" y="-42">GERNIKAKO ARBOLA</text>
              <text class="um-marker__sublabel" data-marker-status x="-188" y="-21">3D · SARTU ↗</text>
            </g>
          </svg>
        </div>
      </div>

      <!-- Bottom-Left Editorial Copy Block -->
      <article class="um-editorial" aria-live="polite">
        <h1 class="um-editorial__title" data-ed-title></h1>
        <p class="um-editorial__body" data-ed-body></p>
        <div class="um-editorial__action-row">
          <button type="button" class="um-cta" data-action="enter-plaza">
            <span class="um-cta__text" data-cta-text>SARTU 3D</span>
            <span class="um-cta__arrow" aria-hidden="true">↗</span>
          </button>
          <span class="um-load-meter" data-load-meter aria-hidden="true">
            <span class="um-load-meter__fill" data-load-fill></span>
          </span>
        </div>
      </article>

      <!-- Right Column Typographic KPI Stack -->
      <aside class="um-stats" aria-live="polite" data-stats-list></aside>

      <!-- Bottom-Right Scale Legend & Minimal Square Zoom Controls -->
      <footer class="um-bottom-right">
        <div class="um-legend" aria-label="Garaiera eta aktibitate eskala">
          <div class="um-legend__bar" aria-hidden="true">
            <span style="background: #dfd6c5"></span>
            <span style="background: #c7b69b"></span>
            <span style="background: #ae9573"></span>
            <span style="background: #8a6943"></span>
          </div>
          <div class="um-legend__labels">
            <span>MENDIA</span>
            <span>PLAZA 3D</span>
          </div>
        </div>

        <div class="um-zoom" aria-label="Zoom kontrolak">
          <button type="button" class="um-zoom__btn" data-zoom="in" aria-label="Hurbildu">+</button>
          <button type="button" class="um-zoom__btn" data-zoom="out" aria-label="Urrundu">−</button>
        </div>
      </footer>
    </section>
  `;

  const mapSection = root.querySelector('.urretxu-map');
  const stageWrap = root.querySelector('.um-stage-wrap');
  const vectorStage = root.querySelector('.um-vector-stage');
  const navButtons = Array.from(root.querySelectorAll('[data-nav-key]'));
  const regionPaths = Array.from(root.querySelectorAll('[data-region-id]'));
  const titleEl = root.querySelector('[data-ed-title]');
  const bodyEl = root.querySelector('[data-ed-body]');
  const statsEl = root.querySelector('[data-stats-list]');
  const ctaBtn = root.querySelector('.um-cta');
  const ctaTextEl = root.querySelector('[data-cta-text]');
  const loadMeterEl = root.querySelector('[data-load-meter]');
  const loadFillEl = root.querySelector('[data-load-fill]');
  const markerStatusEls = Array.from(root.querySelectorAll('[data-marker-status]'));
  const zoomBtns = Array.from(root.querySelectorAll('[data-zoom]'));

  function clampPan() {
    if (zoom <= 1.01) {
      panX = 0;
      panY = 0;
      return;
    }
    const maxOffset = (vectorStage.clientWidth || 480) * 0.34 * (zoom - 1);
    panX = Math.max(-maxOffset, Math.min(maxOffset, panX));
    panY = Math.max(-maxOffset, Math.min(maxOffset, panY));
  }

  function applyTransform() {
    clampPan();
    vectorStage.style.setProperty('--map-zoom', String(zoom));
    vectorStage.style.setProperty('--map-pan-x', `${panX.toFixed(1)}px`);
    vectorStage.style.setProperty('--map-pan-y', `${panY.toFixed(1)}px`);
  }

  function setZoom(next) {
    zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, next));
    applyTransform();
  }

  function resetView() {
    zoom = 1;
    panX = 0;
    panY = 0;
    applyTransform();
  }

  function getActiveEntry() {
    if (activeKey === 'urretxu') return URRETXU_OVERVIEW;
    return URRETXU_SECTOR_DETAILS[activeKey] || URRETXU_OVERVIEW;
  }

  function renderEditorial() {
    const entry = getActiveEntry();
    titleEl.textContent = entry.title;
    bodyEl.textContent = entry.description;

    statsEl.innerHTML = entry.stats
      .map(
        (stat) => `
          <div class="um-stat">
            <div class="um-stat__value">${escapeHtml(stat.value)}</div>
            <div class="um-stat__label">${escapeHtml(stat.label)}</div>
          </div>
        `
      )
      .join('');

    navButtons.forEach((btn) => {
      const isCurrent = btn.dataset.navKey === activeKey;
      btn.classList.toggle('is-active', isCurrent);
      btn.setAttribute('aria-current', isCurrent ? 'page' : 'false');
    });

    regionPaths.forEach((path) => {
      const rid = path.dataset.regionId;
      const isSelected = activeKey !== 'urretxu' && rid === activeKey;
      const isDimmed = activeKey !== 'urretxu' && rid !== activeKey;
      path.classList.toggle('is-selected', isSelected);
      path.classList.toggle('is-dimmed', isDimmed);
    });

    syncLoadUi();
  }

  function syncLoadUi() {
    const pct = Math.max(0, Math.min(100, Math.round(loadProgress)));
    if (loadFillEl) {
      loadFillEl.style.width = `${pct}%`;
    }
    if (loadMeterEl) {
      loadMeterEl.classList.toggle('is-complete', loadReady);
    }

    const selectedPin = pinByRegionId.get(activeKey) || primaryPin;
    const setMarkerStatus = (txt) => {
      markerStatusEls.forEach((el) => {
        el.textContent = txt;
      });
    };

    if (entering) {
      ctaTextEl.textContent = 'KARGATZEN…';
      setMarkerStatus('KARGATZEN…');
    } else if (loadReady) {
      ctaTextEl.textContent =
        activeKey === 'pagoeta'
          ? 'SARTU PAGOETA 3Dn'
          : activeKey === 'santa-barbara'
            ? 'SARTU SANTA BARBARA 3Dn'
            : activeKey === 'labeaga'
              ? 'SARTU GERNIKAKO ARBOLAN 3Dn'
              : activeKey === 'iparragirre'
                ? 'SARTU 3D PLAZAN'
                : `${selectedPin.navLabel} 3D`;
      setMarkerStatus('3D · SARTU ↗');
    } else if (pendingPin) {
      ctaTextEl.textContent = `KARGATZEN · ${pct}%`;
      setMarkerStatus(`KARGATZEN · ${pct}%`);
    } else {
      ctaTextEl.textContent = `${selectedPin.navLabel} 3D · ${pct}%`;
      setMarkerStatus(`3D · ${pct}%`);
    }

    ctaBtn?.classList.toggle('is-ready', loadReady);
  }

  function triggerEnterPlaza(requestedSceneId = null) {
    const targetPin =
      (requestedSceneId && pinBySceneId.get(requestedSceneId)) ||
      pinByRegionId.get(activeKey) ||
      primaryPin;
    if (!targetPin?.available || entering) return;

    if (!loadReady) {
      pendingPin = targetPin;
      activeKey = targetPin.regionId;
      renderEditorial();
      onSelectLocation(targetPin);
      return;
    }

    entering = true;
    pendingPin = null;
    activeKey = targetPin.regionId;
    renderEditorial();

    // Keep the 2D Urretxu map 100% opaque while main.js loads/compiles the target plaza
    // so the previous 3D plaza (e.g. Ayuntamiento) NEVER flashes behind the transition!
    // main.js calls playDiveAndHide(sceneId) once the target plaza frame 0 is rendered.
    onSelectLocation(targetPin);
  }

  // Event bindings
  navButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      activeKey = btn.dataset.navKey || 'urretxu';
      renderEditorial();
    });
  });

  regionPaths.forEach((path) => {
    const handleRegionActivate = () => {
      const rid = path.dataset.regionId;
      if (!rid) return;
      const regionPin = pinByRegionId.get(rid);
      if (regionPin?.available) {
        triggerEnterPlaza(regionPin.sceneId);
      } else {
        activeKey = activeKey === rid ? 'urretxu' : rid;
        renderEditorial();
      }
    };

    path.addEventListener('click', (e) => {
      e.stopPropagation();
      handleRegionActivate();
    });

    path.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        handleRegionActivate();
      }
    });
  });

  root.querySelectorAll('[data-action="enter-plaza"], [data-action="quick-enter"]').forEach((el) => {
    const sceneId = el.dataset.sceneId || null;
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      triggerEnterPlaza(sceneId);
    });
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        triggerEnterPlaza(sceneId);
      }
    });
  });

  root.querySelector('[data-action="reset-overview"]')?.addEventListener('click', () => {
    activeKey = 'urretxu';
    resetView();
    renderEditorial();
  });

  zoomBtns.forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      setZoom(btn.dataset.zoom === 'in' ? zoom + 0.3 : zoom - 0.3);
    });
  });

  stageWrap.addEventListener(
    'wheel',
    (e) => {
      if (!visible || entering) return;
      e.preventDefault();
      setZoom(zoom + (e.deltaY < 0 ? 0.16 : -0.16));
    },
    { passive: false }
  );

  // Subtle drag pan when zoomed
  let dragging = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let origPanX = 0;
  let origPanY = 0;

  stageWrap.addEventListener('pointerdown', (e) => {
    if (entering || zoom <= 1.01 || e.target.closest('.um-marker')) return;
    dragging = true;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    origPanX = panX;
    origPanY = panY;
  });

  stageWrap.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    panX = origPanX + (e.clientX - dragStartX);
    panY = origPanY + (e.clientY - dragStartY);
    applyTransform();
  });

  const endDrag = () => {
    dragging = false;
  };
  stageWrap.addEventListener('pointerup', endDrag);
  stageWrap.addEventListener('pointercancel', endDrag);

  renderEditorial();
  applyTransform();

  return {
    show() {
      visible = true;
      entering = false;
      pendingPin = null;
      if (enterTimer) {
        clearTimeout(enterTimer);
        enterTimer = null;
      }
      activeKey = 'urretxu';
      resetView();
      renderEditorial();
      mapSection.classList.remove('is-entering');
      mapSection.classList.add('is-visible');
      mapSection.setAttribute('aria-hidden', 'false');
    },

    hide() {
      visible = false;
      entering = false;
      pendingPin = null;
      if (enterTimer) {
        clearTimeout(enterTimer);
        enterTimer = null;
      }
      mapSection.classList.remove('is-visible', 'is-entering');
      mapSection.setAttribute('aria-hidden', 'true');
    },

    playDiveAndHide(requestedSceneId = null) {
      if (!visible) return Promise.resolve();
      const targetSceneId =
        requestedSceneId ||
        (pinByRegionId.get(activeKey)?.sceneId) ||
        primaryPin.sceneId;
      const pt = pointBySceneId[targetSceneId] || IPARRAGIRRE_PLAZA_POINT;
      const diveX = ((pt.x / URRETXU_SVG_VIEWBOX.width) * 100).toFixed(2);
      const diveY = ((pt.y / URRETXU_SVG_VIEWBOX.height) * 100).toFixed(2);
      vectorStage.style.setProperty('--dive-x', `${diveX}%`);
      vectorStage.style.setProperty('--dive-y', `${diveY}%`);
      mapSection.classList.add('is-entering');

      if (enterTimer) clearTimeout(enterTimer);
      return new Promise((resolve) => {
        enterTimer = setTimeout(() => {
          enterTimer = null;
          visible = false;
          entering = false;
          pendingPin = null;
          mapSection.classList.remove('is-visible', 'is-entering');
          mapSection.setAttribute('aria-hidden', 'true');
          resolve();
        }, 360);
      });
    },

    cancelEntering() {
      entering = false;
      pendingPin = null;
      if (enterTimer) {
        clearTimeout(enterTimer);
        enterTimer = null;
      }
      mapSection.classList.remove('is-entering');
      renderEditorial();
    },

    isVisible: () => visible,

    selectPin(id) {
      if (id === 'iparragirre-plaza' || id === 'iparragirre') {
        activeKey = 'iparragirre';
        renderEditorial();
      } else if (id === 'pagoeta-plaza' || id === 'pagoeta') {
        activeKey = 'pagoeta';
        renderEditorial();
      } else if (id === 'santa-barbara') {
        activeKey = 'santa-barbara';
        renderEditorial();
      } else if (id === 'gernikako-arbola-plaza' || id === 'labeaga') {
        activeKey = 'labeaga';
        renderEditorial();
      }
    },

    setLoadState({ ready, progress, label } = {}) {
      if (typeof ready === 'boolean') loadReady = ready;
      if (Number.isFinite(progress)) loadProgress = Math.max(0, Math.min(100, progress));
      if (typeof label === 'string') loadLabel = label;
      syncLoadUi();

      if (loadReady && pendingPin && visible && !entering) {
        const targetSceneId = pendingPin.sceneId;
        pendingPin = null;
        triggerEnterPlaza(targetSceneId);
      }
    },

    dispose() {
      visible = false;
      entering = false;
      pendingPin = null;
      if (enterTimer) {
        clearTimeout(enterTimer);
        enterTimer = null;
      }
      root.classList.remove('urretxu-map-root');
      root.replaceChildren();
    },
  };
}
