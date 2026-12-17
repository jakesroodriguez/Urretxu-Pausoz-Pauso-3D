import {
  TOP_NAV_ITEMS,
  URRETXU_OVERVIEW,
  URRETXU_PINS,
  URRETXU_SECTOR_DETAILS,
} from './urretxuMapData.js';
import {
  URRETXU_GPS_CENTER,
  URRETXU_GPS_POINTS,
} from './urretxuVectorGeo.js';
import './urretxuMap.css';

const TILE_SIZE = 256;
const MIN_ZOOM = 14.0;
const MAX_ZOOM = 18.4;
const ESRI_SATELLITE_URL =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
const CARTO_LABELS_URL =
  'https://basemaps.cartocdn.com/rastertiles/voyager_only_labels/{z}/{x}/{y}@2x.png';

const escapeHtml = (value) =>
  String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

/** Convert WGS84 (lat, lon) to Web Mercator world pixel coordinates at zoom `z`. */
function latLonToWorldPx(lat, lon, z) {
  const scale = TILE_SIZE * Math.pow(2, z);
  const clampedLat = clamp(lat, -85.05112878, 85.05112878);
  const rad = (clampedLat * Math.PI) / 180;
  const x = ((lon + 180) / 360) * scale;
  const sinLat = Math.sin(rad);
  const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
  return { x, y };
}

/** Inverse Web Mercator from world pixel coordinates back to WGS84 (lat, lon). */
function worldPxToLatLon(wx, wy, z) {
  const scale = TILE_SIZE * Math.pow(2, z);
  const lon = (wx / scale) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * wy) / scale;
  const lat = (180 / Math.PI) * Math.atan(Math.sinh(n));
  return { lat: clamp(lat, -85.05, 85.05), lon: clamp(lon, -180, 180) };
}

const PIN_ALIGN_BY_SCENE = {
  'iparragirre-plaza': 'down-left',
  'gernikako-arbola-plaza': 'up-left',
  'pagoeta-plaza': 'down-left',
  'santa-barbara': 'up-right',
};

/**
 * Urretxuko mapa satelital interaktiboa (Google Maps Satellite estiloa).
 * Esri World Imagery ortofotoak + CartoDB etiketatze hibridoa + 3D GPS pinak.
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

  let activeKey = 'urretxu';
  let visible = false;
  let entering = false;
  let enterTimer = null;
  let loadReady = false;
  let loadProgress = 0;
  let pendingPin = null;

  // Slippy camera state (lat, lon, continuous zoom)
  let viewLat = URRETXU_GPS_CENTER.lat;
  let viewLon = URRETXU_GPS_CENTER.lon;
  let zoom = URRETXU_GPS_CENTER.zoom;
  let hybridLabels = true;
  let mapDirty = true;

  // Animation / inertia / dive state
  let rafId = 0;
  let flyAnim = null;
  let inertiaVx = 0;
  let inertiaVy = 0;
  let lastDragTime = 0;

  // Tile DOM caches keyed by `${z}/${x}/${y}`
  const baseTiles = new Map();
  const satTiles = new Map();
  const labelTiles = new Map();

  const navMarkup = TOP_NAV_ITEMS.map((key) => {
    const label =
      key === 'urretxu'
        ? URRETXU_OVERVIEW.navLabel
        : URRETXU_SECTOR_DETAILS[key]?.navLabel || key.toUpperCase();
    return `<button type="button" class="um-nav__item" data-nav-key="${escapeHtml(key)}">${escapeHtml(label)}</button>`;
  }).join('');

  const pinsMarkup = URRETXU_PINS.filter((p) => p.available)
    .map((pin) => {
      const align = PIN_ALIGN_BY_SCENE[pin.sceneId] || 'up-right';
      return `
        <button
          type="button"
          class="um-pin um-pin--${escapeHtml(align)}"
          data-action="enter-plaza"
          data-scene-id="${escapeHtml(pin.sceneId)}"
          aria-label="${escapeHtml(pin.name)} — Sakatu 3D plazan sartzeko"
        >
          <span class="um-pin__pulse" aria-hidden="true"></span>
          <span class="um-pin__beacon" aria-hidden="true">
            <span class="um-pin__core"></span>
          </span>
          <span class="um-pin__card">
            <span class="um-pin__title">${escapeHtml(pin.shortLabel || pin.name)}</span>
            <span class="um-pin__sub" data-marker-status>3D · SARTU ↗</span>
          </span>
        </button>
      `;
    })
    .join('');

  root.classList.add('urretxu-map-root');
  root.innerHTML = `
    <section class="urretxu-map" aria-label="Urretxu — Satelite Mapa Interaktiboa" aria-hidden="true">
      <!-- Top Liquid Glass Header -->
      <header class="um-topbar">
        <button type="button" class="um-menu-mark" data-action="reset-overview" title="Urretxu ikuspegi orokorra" aria-label="Urretxu ikuspegi orokorra">
          <span></span>
          <span></span>
        </button>

        <nav class="um-nav" aria-label="Urretxuko eremuak">
          ${navMarkup}
        </nav>

        <button type="button" class="um-corner-glyph" data-action="quick-enter" title="Gernikako Arbola / Iparragirre 3Dn sartu" aria-label="3D plazan sartu">
          <span class="um-corner-glyph__dots" aria-hidden="true"><i></i><i></i></span>
        </button>
      </header>

      <!-- Fullscreen Satellite Slippy Map Canvas -->
      <div class="um-sat-viewport" role="region" aria-label="Urretxuko aireko satelite mapa">
        <div class="um-sat-camera">
          <div class="um-tile-layer um-tile-layer--base" data-layer="base"></div>
          <div class="um-tile-layer um-tile-layer--sat" data-layer="sat"></div>
          <div class="um-tile-layer um-tile-layer--labels is-visible" data-layer="labels"></div>
        </div>
        <div class="um-sat-vignette" aria-hidden="true"></div>
        <div class="um-pins-layer" data-pins-layer>
          ${pinsMarkup}
        </div>
      </div>

      <!-- Bottom-Left Liquid Glass Editorial Card -->
      <article class="um-editorial" aria-live="polite">
        <div class="um-editorial__kicker">43.0928° N · 2.3182° W · URRETXU SATELITEA</div>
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

      <!-- Bottom-Right Satellite Layer Toggle, Scale & Zoom Controls -->
      <footer class="um-bottom-right">
        <button type="button" class="um-layer-toggle is-hybrid" data-action="toggle-labels" aria-pressed="true" title="Aldatu Satelite edo Hibridoa (kale-izenekin)">
          <span class="um-layer-toggle__dot" aria-hidden="true"></span>
          <span data-layer-label>HIBRIDOA</span>
        </button>

        <div class="um-zoom" aria-label="Mapa kontrolak">
          <button type="button" class="um-zoom__btn" data-zoom="in" title="Hurbildu" aria-label="Hurbildu">+</button>
          <button type="button" class="um-zoom__btn" data-zoom="out" title="Urrundu" aria-label="Urrundu">−</button>
          <button type="button" class="um-zoom__btn um-zoom__btn--center" data-action="reset-overview" title="Urretxu zentratu" aria-label="Urretxu zentratu">◎</button>
        </div>

        <div class="um-attribution">Ortofotoa © Esri · Etiketak © CARTO</div>
      </footer>
    </section>
  `;

  const mapSection = root.querySelector('.urretxu-map');
  const viewportEl = root.querySelector('.um-sat-viewport');
  const cameraEl = root.querySelector('.um-sat-camera');
  const baseLayerEl = root.querySelector('[data-layer="base"]');
  const satLayerEl = root.querySelector('[data-layer="sat"]');
  const labelsLayerEl = root.querySelector('[data-layer="labels"]');
  const pinEls = Array.from(root.querySelectorAll('.um-pin'));

  const navButtons = Array.from(root.querySelectorAll('[data-nav-key]'));
  const titleEl = root.querySelector('[data-ed-title]');
  const bodyEl = root.querySelector('[data-ed-body]');
  const statsEl = root.querySelector('[data-stats-list]');
  const ctaBtn = root.querySelector('.um-cta');
  const ctaTextEl = root.querySelector('[data-cta-text]');
  const loadMeterEl = root.querySelector('[data-load-meter]');
  const loadFillEl = root.querySelector('[data-load-fill]');
  const markerStatusEls = Array.from(root.querySelectorAll('[data-marker-status]'));
  const zoomBtns = Array.from(root.querySelectorAll('[data-zoom]'));
  const labelsToggleBtn = root.querySelector('[data-action="toggle-labels"]');
  const labelsToggleText = root.querySelector('[data-layer-label]');

  function clampCoords() {
    // Keep view safely centered around Urretxu / Irimo / Santa Barbara
    viewLat = clamp(viewLat, 43.070, 43.118);
    viewLon = clamp(viewLon, -2.355, -2.285);
    zoom = clamp(zoom, MIN_ZOOM, MAX_ZOOM);
  }

  function makeTileImg(src) {
    const img = document.createElement('img');
    img.className = 'um-tile';
    img.decoding = 'async';
    img.loading = 'eager';
    img.draggable = false;
    img.alt = '';
    img.addEventListener('load', () => {
      img.classList.add('is-loaded');
    });
    img.addEventListener('error', () => {
      img.classList.add('is-error');
    });
    img.src = src;
    if (img.complete && img.naturalWidth > 0) {
      img.classList.add('is-loaded');
    }
    return img;
  }

  function syncTileLayer(layerEl, cacheMap, urlTemplate, tileZoom, vw, vh, centerPx, maxTiles = 64) {
    const scale = Math.pow(2, zoom - tileZoom);
    const tileScreenSize = TILE_SIZE * scale;
    const centerTilePx = latLonToWorldPx(viewLat, viewLon, tileZoom);

    // World origin in tileZoom pixel space for top-left of viewport
    const leftPx = centerTilePx.x - vw / (2 * scale);
    const rightPx = centerTilePx.x + vw / (2 * scale);
    const topPx = centerTilePx.y - vh / (2 * scale);
    const bottomPx = centerTilePx.y + vh / (2 * scale);

    const maxTileIdx = (1 << tileZoom) - 1;
    const x0 = clamp(Math.floor(leftPx / TILE_SIZE) - 1, 0, maxTileIdx);
    const x1 = clamp(Math.floor(rightPx / TILE_SIZE) + 1, 0, maxTileIdx);
    const y0 = clamp(Math.floor(topPx / TILE_SIZE) - 1, 0, maxTileIdx);
    const y1 = clamp(Math.floor(bottomPx / TILE_SIZE) + 1, 0, maxTileIdx);

    const wantedKeys = new Set();
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const key = `${tileZoom}/${tx}/${ty}`;
        wantedKeys.add(key);

        let entry = cacheMap.get(key);
        if (!entry) {
          const url = urlTemplate
            .replace('{z}', String(tileZoom))
            .replace('{x}', String(tx))
            .replace('{y}', String(ty));
          const img = makeTileImg(url);
          entry = { key, img, lastUsed: performance.now() };
          cacheMap.set(key, entry);
          layerEl.appendChild(img);
        } else {
          entry.lastUsed = performance.now();
          if (!entry.img.parentElement) {
            layerEl.appendChild(entry.img);
          }
        }

        const worldTileX = tx * TILE_SIZE;
        const worldTileY = ty * TILE_SIZE;
        const screenX = vw * 0.5 + (worldTileX - centerTilePx.x) * scale;
        const screenY = vh * 0.5 + (worldTileY - centerTilePx.y) * scale;

        entry.img.style.width = `${Math.ceil(tileScreenSize + 0.8)}px`;
        entry.img.style.height = `${Math.ceil(tileScreenSize + 0.8)}px`;
        entry.img.style.transform = `translate3d(${screenX.toFixed(1)}px, ${screenY.toFixed(1)}px, 0)`;
        entry.img.style.display = '';
      }
    }

    // Hide offscreen tiles, evict oldest beyond cache limit
    for (const [key, entry] of cacheMap.entries()) {
      if (!wantedKeys.has(key)) {
        entry.img.style.display = 'none';
      }
    }
    if (cacheMap.size > maxTiles) {
      const sorted = Array.from(cacheMap.values())
        .filter((e) => !wantedKeys.has(e.key))
        .sort((a, b) => a.lastUsed - b.lastUsed);
      const excess = cacheMap.size - maxTiles;
      for (let i = 0; i < Math.min(excess, sorted.length); i++) {
        const drop = sorted[i];
        drop.img.remove();
        cacheMap.delete(drop.key);
      }
    }

    // Reference param avoids unused lint warning if ever checked
    void centerPx;
  }

  function renderMap() {
    if (!viewportEl) return;
    clampCoords();

    const vw = Math.max(1, viewportEl.clientWidth || window.innerWidth);
    const vh = Math.max(1, viewportEl.clientHeight || window.innerHeight);
    const centerPx = latLonToWorldPx(viewLat, viewLon, zoom);

    // Subtle Google-Earth / satellite camera tilt aesthetic stays 2D crisp for zero label blur
    const satZoom = clamp(Math.floor(zoom), 14, 18);
    // Keep z=15 always rendered beneath so zooming/panning never reveals bare background
    syncTileLayer(baseLayerEl, baseTiles, ESRI_SATELLITE_URL, 15, vw, vh, centerPx, 36);
    if (satZoom !== 15) {
      syncTileLayer(satLayerEl, satTiles, ESRI_SATELLITE_URL, satZoom, vw, vh, centerPx, 72);
    } else {
      for (const entry of satTiles.values()) {
        entry.img.style.display = 'none';
      }
    }

    if (hybridLabels) {
      const lblZoom = clamp(Math.floor(zoom), 14, 18);
      syncTileLayer(labelsLayerEl, labelTiles, CARTO_LABELS_URL, lblZoom, vw, vh, centerPx, 64);
    }

    // Project all 4 interactive 3D pins to screen pixels
    for (const pinEl of pinEls) {
      const sceneId = pinEl.dataset.sceneId;
      const gps = URRETXU_GPS_POINTS[sceneId];
      if (!gps) continue;
      const pPx = latLonToWorldPx(gps.lat, gps.lon, zoom);
      const sx = vw * 0.5 + (pPx.x - centerPx.x);
      const sy = vh * 0.5 + (pPx.y - centerPx.y);
      pinEl.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0)`;

      const pinMeta = pinBySceneId.get(sceneId);
      const isSelected = Boolean(pinMeta && activeKey === pinMeta.regionId);
      pinEl.classList.toggle('is-active', isSelected);
    }

    mapDirty = false;
  }

  function stopAnimations() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    flyAnim = null;
    inertiaVx = 0;
    inertiaVy = 0;
  }

  function startFrameLoop() {
    if (rafId) return;
    let prevTime = performance.now();

    const tick = (now) => {
      rafId = 0;
      if (!visible) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - prevTime) / 1000));
      prevTime = now;

      let keepRunning = false;

      if (flyAnim) {
        const t = clamp((now - flyAnim.startTime) / flyAnim.duration, 0, 1);
        const e = easeInOutCubic(t);
        viewLat = flyAnim.fromLat + (flyAnim.toLat - flyAnim.fromLat) * e;
        viewLon = flyAnim.fromLon + (flyAnim.toLon - flyAnim.fromLon) * e;
        zoom = flyAnim.fromZoom + (flyAnim.toZoom - flyAnim.fromZoom) * e;
        mapDirty = true;
        if (t < 1) {
          keepRunning = true;
        } else {
          flyAnim = null;
        }
      } else if (Math.abs(inertiaVx) > 1.5 || Math.abs(inertiaVy) > 1.5) {
        const centerPx = latLonToWorldPx(viewLat, viewLon, zoom);
        const nextGeo = worldPxToLatLon(centerPx.x - inertiaVx * dt, centerPx.y - inertiaVy * dt, zoom);
        viewLat = nextGeo.lat;
        viewLon = nextGeo.lon;
        const decay = Math.exp(-7.5 * dt);
        inertiaVx *= decay;
        inertiaVy *= decay;
        mapDirty = true;
        keepRunning = true;
      }

      if (mapDirty) {
        renderMap();
      }
      if (keepRunning) {
        rafId = requestAnimationFrame(tick);
      }
    };

    rafId = requestAnimationFrame(tick);
  }

  function flyTo(lat, lon, targetZoom, duration = 680) {
    flyAnim = {
      startTime: performance.now(),
      duration,
      fromLat: viewLat,
      fromLon: viewLon,
      fromZoom: zoom,
      toLat: clamp(lat, 43.070, 43.118),
      toLon: clamp(lon, -2.355, -2.285),
      toZoom: clamp(targetZoom, MIN_ZOOM, MAX_ZOOM),
    };
    inertiaVx = 0;
    inertiaVy = 0;
    startFrameLoop();
  }

  function zoomAtPoint(nextZoom, clientX = null, clientY = null) {
    const clampedZoom = clamp(nextZoom, MIN_ZOOM, MAX_ZOOM);
    if (Math.abs(clampedZoom - zoom) < 1e-4) return;
    flyAnim = null;
    inertiaVx = 0;
    inertiaVy = 0;

    if (clientX !== null && clientY !== null && viewportEl) {
      const rect = viewportEl.getBoundingClientRect();
      const dx = clientX - (rect.left + rect.width * 0.5);
      const dy = clientY - (rect.top + rect.height * 0.5);
      const beforeCenter = latLonToWorldPx(viewLat, viewLon, zoom);
      const cursorWorldOld = { x: beforeCenter.x + dx, y: beforeCenter.y + dy };
      const cursorGeo = worldPxToLatLon(cursorWorldOld.x, cursorWorldOld.y, zoom);
      zoom = clampedZoom;
      const cursorWorldNew = latLonToWorldPx(cursorGeo.lat, cursorGeo.lon, zoom);
      const newCenterGeo = worldPxToLatLon(cursorWorldNew.x - dx, cursorWorldNew.y - dy, zoom);
      viewLat = newCenterGeo.lat;
      viewLon = newCenterGeo.lon;
    } else {
      zoom = clampedZoom;
    }

    mapDirty = true;
    renderMap();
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

    for (const pinEl of pinEls) {
      const pinMeta = pinBySceneId.get(pinEl.dataset.sceneId);
      pinEl.classList.toggle('is-active', Boolean(pinMeta && activeKey === pinMeta.regionId));
    }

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
    onSelectLocation(targetPin);
  }

  function getOverviewView() {
    const vw = viewportEl?.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 1280);
    if (vw < 900) {
      const mobileZoom = clamp(15.6 - Math.log2(900 / Math.max(320, vw)) * 0.78, 14.35, 15.4);
      return {
        lat: URRETXU_GPS_CENTER.lat - 0.0014,
        lon: URRETXU_GPS_CENTER.lon,
        zoom: mobileZoom,
      };
    }
    return {
      lat: URRETXU_GPS_CENTER.lat,
      lon: URRETXU_GPS_CENTER.lon,
      zoom: URRETXU_GPS_CENTER.zoom,
    };
  }

  function focusKey(key) {
    activeKey = key || 'urretxu';
    renderEditorial();
    if (activeKey === 'urretxu') {
      const ov = getOverviewView();
      flyTo(ov.lat, ov.lon, ov.zoom, 650);
      return;
    }
    const gps = URRETXU_GPS_POINTS[activeKey] || URRETXU_GPS_CENTER;
    flyTo(gps.lat, gps.lon, gps.zoom, 650);
  }

  // Event bindings
  navButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      focusKey(btn.dataset.navKey || 'urretxu');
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

  root.querySelectorAll('[data-action="reset-overview"]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      focusKey('urretxu');
    });
  });

  zoomBtns.forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      flyAnim = null;
      const step = btn.dataset.zoom === 'in' ? 0.55 : -0.55;
      flyTo(viewLat, viewLon, zoom + step, 240);
    });
  });

  if (labelsToggleBtn) {
    labelsToggleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      hybridLabels = !hybridLabels;
      labelsLayerEl.classList.toggle('is-visible', hybridLabels);
      labelsToggleBtn.classList.toggle('is-hybrid', hybridLabels);
      labelsToggleBtn.setAttribute('aria-pressed', String(hybridLabels));
      if (labelsToggleText) {
        labelsToggleText.textContent = hybridLabels ? 'HIBRIDOA' : 'SATELITEA';
      }
      if (hybridLabels) {
        mapDirty = true;
        renderMap();
      }
    });
  }

  viewportEl.addEventListener(
    'wheel',
    (e) => {
      if (!visible || entering) return;
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.35 : -0.35;
      zoomAtPoint(zoom + delta, e.clientX, e.clientY);
    },
    { passive: false }
  );

  viewportEl.addEventListener('dblclick', (e) => {
    if (!visible || entering || e.target.closest('.um-pin')) return;
    e.preventDefault();
    zoomAtPoint(zoom + 0.9, e.clientX, e.clientY);
  });

  const activePointers = new Map();
  let dragging = false;
  let dragPointerId = null;
  let dragLastX = 0;
  let dragLastY = 0;
  let pinchLastDist = 0;
  let pinchLastMidX = 0;
  let pinchLastMidY = 0;

  function computePinchMetrics() {
    const pts = Array.from(activePointers.values());
    const dx = pts[1].x - pts[0].x;
    const dy = pts[1].y - pts[0].y;
    return {
      dist: Math.hypot(dx, dy),
      midX: (pts[0].x + pts[1].x) * 0.5,
      midY: (pts[0].y + pts[1].y) * 0.5,
    };
  }

  viewportEl.addEventListener('pointerdown', (e) => {
    if (entering || e.target.closest('.um-pin')) return;
    stopAnimations();
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try {
      viewportEl.setPointerCapture(e.pointerId);
    } catch (_) {
      // Ignore capture errors on synthetic events
    }

    if (activePointers.size === 2) {
      dragging = false;
      dragPointerId = null;
      inertiaVx = 0;
      inertiaVy = 0;
      const m = computePinchMetrics();
      pinchLastDist = m.dist;
      pinchLastMidX = m.midX;
      pinchLastMidY = m.midY;
      viewportEl.classList.add('is-dragging');
    } else if (activePointers.size === 1) {
      dragging = true;
      dragPointerId = e.pointerId;
      dragLastX = e.clientX;
      dragLastY = e.clientY;
      lastDragTime = performance.now();
      viewportEl.classList.add('is-dragging');
    }
  });

  viewportEl.addEventListener('pointermove', (e) => {
    if (!activePointers.has(e.pointerId)) return;
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointers.size >= 2) {
      const m = computePinchMetrics();
      if (pinchLastDist > 8 && m.dist > 8) {
        const panDx = m.midX - pinchLastMidX;
        const panDy = m.midY - pinchLastMidY;
        if (panDx !== 0 || panDy !== 0) {
          const centerPx = latLonToWorldPx(viewLat, viewLon, zoom);
          const nextGeo = worldPxToLatLon(centerPx.x - panDx, centerPx.y - panDy, zoom);
          viewLat = nextGeo.lat;
          viewLon = nextGeo.lon;
        }
        const zoomDelta = Math.log2(m.dist / pinchLastDist);
        if (Math.abs(zoomDelta) > 1e-4) {
          zoomAtPoint(zoom + zoomDelta, m.midX, m.midY);
        } else {
          renderMap();
        }
      }
      pinchLastDist = m.dist;
      pinchLastMidX = m.midX;
      pinchLastMidY = m.midY;
      return;
    }

    if (!dragging || e.pointerId !== dragPointerId) return;
    const now = performance.now();
    const dx = e.clientX - dragLastX;
    const dy = e.clientY - dragLastY;
    const dt = Math.max(0.008, (now - lastDragTime) / 1000);
    dragLastX = e.clientX;
    dragLastY = e.clientY;
    lastDragTime = now;

    const centerPx = latLonToWorldPx(viewLat, viewLon, zoom);
    const nextGeo = worldPxToLatLon(centerPx.x - dx, centerPx.y - dy, zoom);
    viewLat = nextGeo.lat;
    viewLon = nextGeo.lon;
    inertiaVx = clamp(dx / dt, -1600, 1600);
    inertiaVy = clamp(dy / dt, -1600, 1600);
    renderMap();
  });

  const endDrag = (e) => {
    if (!e || !activePointers.has(e.pointerId)) return;
    activePointers.delete(e.pointerId);
    try {
      viewportEl.releasePointerCapture?.(e.pointerId);
    } catch (_) {
      // Ignore release errors
    }

    if (activePointers.size === 1) {
      const [remId, remPt] = activePointers.entries().next().value;
      dragging = true;
      dragPointerId = remId;
      dragLastX = remPt.x;
      dragLastY = remPt.y;
      lastDragTime = performance.now();
      inertiaVx = 0;
      inertiaVy = 0;
      pinchLastDist = 0;
      return;
    }

    if (activePointers.size === 0) {
      const wasDragging = dragging;
      dragging = false;
      dragPointerId = null;
      pinchLastDist = 0;
      viewportEl.classList.remove('is-dragging');
      if (
        wasDragging &&
        performance.now() - lastDragTime < 80 &&
        (Math.abs(inertiaVx) > 25 || Math.abs(inertiaVy) > 25)
      ) {
        startFrameLoop();
      } else {
        inertiaVx = 0;
        inertiaVy = 0;
      }
    }
  };
  viewportEl.addEventListener('pointerup', endDrag);
  viewportEl.addEventListener('pointercancel', endDrag);

  const onResize = () => {
    if (visible) {
      mapDirty = true;
      renderMap();
    }
  };
  window.addEventListener('resize', onResize, { passive: true });

  renderEditorial();

  return {
    show() {
      visible = true;
      entering = false;
      pendingPin = null;
      if (enterTimer) {
        clearTimeout(enterTimer);
        enterTimer = null;
      }
      stopAnimations();
      activePointers.clear();
      dragging = false;
      dragPointerId = null;
      pinchLastDist = 0;
      activeKey = 'urretxu';
      const ov = getOverviewView();
      viewLat = ov.lat;
      viewLon = ov.lon;
      zoom = ov.zoom;
      renderEditorial();
      mapSection.classList.remove('is-entering');
      mapSection.classList.add('is-visible');
      mapSection.setAttribute('aria-hidden', 'false');
      cameraEl.style.setProperty('--dive-x', '50%');
      cameraEl.style.setProperty('--dive-y', '50%');
      requestAnimationFrame(() => {
        if (visible) renderMap();
      });
    },

    hide() {
      visible = false;
      entering = false;
      pendingPin = null;
      stopAnimations();
      activePointers.clear();
      dragging = false;
      dragPointerId = null;
      pinchLastDist = 0;
      if (enterTimer) {
        clearTimeout(enterTimer);
        enterTimer = null;
      }
      mapSection.classList.remove('is-visible', 'is-entering');
      mapSection.setAttribute('aria-hidden', 'true');
    },

    playDiveAndHide(requestedSceneId = null) {
      if (!visible) return Promise.resolve();
      stopAnimations();
      const targetSceneId =
        requestedSceneId ||
        pinByRegionId.get(activeKey)?.sceneId ||
        primaryPin.sceneId;
      const gps = URRETXU_GPS_POINTS[targetSceneId] || URRETXU_GPS_CENTER;
      const vw = Math.max(1, viewportEl.clientWidth || window.innerWidth);
      const vh = Math.max(1, viewportEl.clientHeight || window.innerHeight);
      const centerPx = latLonToWorldPx(viewLat, viewLon, zoom);
      const pinPx = latLonToWorldPx(gps.lat, gps.lon, zoom);
      const sx = ((vw * 0.5 + (pinPx.x - centerPx.x)) / vw) * 100;
      const sy = ((vh * 0.5 + (pinPx.y - centerPx.y)) / vh) * 100;
      cameraEl.style.setProperty('--dive-x', `${clamp(sx, 10, 90).toFixed(2)}%`);
      cameraEl.style.setProperty('--dive-y', `${clamp(sy, 10, 90).toFixed(2)}%`);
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
        }, 380);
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

    setLoadState({ ready, progress } = {}) {
      if (typeof ready === 'boolean') loadReady = ready;
      if (Number.isFinite(progress)) loadProgress = Math.max(0, Math.min(100, progress));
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
      stopAnimations();
      window.removeEventListener('resize', onResize);
      if (enterTimer) {
        clearTimeout(enterTimer);
        enterTimer = null;
      }
      baseTiles.clear();
      satTiles.clear();
      labelTiles.clear();
      root.classList.remove('urretxu-map-root');
      root.replaceChildren();
    },
  };
}
