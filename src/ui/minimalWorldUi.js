import './minimalWorldUi.css';
import { isMobileDevice } from '../utils/device.js';
import { formatHourHHMM } from '../scene/lighting/urretxuSolarClock.js';

const WEATHER_LABELS = {
  clear: 'Oskarbi',
  sirimiri: 'Sirimiri',
  snow: 'Elurra',
  fog: 'Lainoa',
};

const WEATHER_ORDER = ['clear', 'sirimiri', 'snow', 'fog'];

/**
 * Interfaz editorial ultraminimalista dentro del mundo 3D:
 * - Esquina superior izquierda: enlace tipográfico `← URRETXU` para volver al mapa.
 * - Cápsula superior central: deslizador continuo de 24 h (Sol y Luna en tiempo real + LIVE Urretxu).
 * - Esquina superior derecha: selector óptico iPhone 15 Pro (`0.5× · 1× · 2× · 3×`) + clima `Oskarbi/Sirimiri`.
 * - Botón contextual discreto al acercarse a un banco (`F · ESERI` / `ALTXATU`).
 */
export function createMinimalWorldUi(
  rootEl,
  {
    onOpenMap = () => {},
    onSitToggle = () => {},
    onSetTimeHour = () => {},
    onSetTimeLive = () => {},
    onSetLens = () => {},
    onSetWeather = () => {},
  } = {}
) {
  const el = document.createElement('div');
  el.className = 'mw-ui';
  el.setAttribute('aria-hidden', 'true');

  const mobile = isMobileDevice();
  el.innerHTML = `
    <div class="mw-topbar">
      <button type="button" class="mw-back" data-mw="back" aria-label="Urretxuko mapara itzuli">
        <span class="mw-back__arrow" aria-hidden="true">←</span>
        <span class="mw-back__label">URRETXU</span>
      </button>

      <div class="mw-time-bar" data-mw="time-bar" role="group" aria-label="24 orduko eguzki eta ilargi erlojua">
        <span class="mw-time-icon" data-mw="time-icon" aria-hidden="true">🌇</span>
        <span class="mw-time-val" data-mw="time-val">18:15</span>
        <input
          type="range"
          class="mw-time-slider"
          data-mw="time-slider"
          min="0"
          max="23.98"
          step="0.02"
          value="18.25"
          aria-label="Ordua 24h"
        />
        <button type="button" class="mw-live-btn is-active" data-mw="live-btn" aria-pressed="true" title="Urretxuko benetako ordua">
          LIVE
        </button>
      </div>

      <div class="mw-right-cluster">
        <div class="mw-lens-bar" data-mw="lens-bar" role="group" aria-label="iPhone 15 Pro lenteak">
          <button type="button" class="mw-lens-btn is-active" data-mw-lens="0.5x" aria-pressed="true">0.5×</button>
          <button type="button" class="mw-lens-btn" data-mw-lens="1x" aria-pressed="false">1×</button>
          <button type="button" class="mw-lens-btn" data-mw-lens="2x" aria-pressed="false">2×</button>
          <button type="button" class="mw-lens-btn" data-mw-lens="3x" aria-pressed="false">3×</button>
        </div>

        <button type="button" class="mw-weather-btn" data-mw="weather-btn" title="Eguraldia aldatu">
          <span data-mw="weather-label">Oskarbi</span>
        </button>
      </div>
    </div>

    <button type="button" class="mw-sit-btn ${mobile ? 'is-mobile' : ''}" data-mw="sit" aria-label="Bankuan eseri">
      ${mobile ? '' : '<kbd class="mw-sit-btn__key">F</kbd>'}
      <span class="mw-sit-btn__label" data-mw="sit-label">ESERI</span>
    </button>

    ${
      mobile
        ? ''
        : `
      <div class="mw-hint" data-mw="hint" role="status" aria-live="polite">
        <span>WASD</span> IBILI
        <i>·</i>
        <span>SHIFT</span> KORRIKA
        <i>·</i>
        <span>Z</span> LENTEA
        <i>·</i>
        <span>G</span> EGURALDIA
        <i>·</i>
        <span>F</span> ESERI
        <i>·</i>
        <span>V</span> KAMERA
      </div>
    `
    }
  `;

  rootEl.appendChild(el);

  const backBtn = el.querySelector('[data-mw="back"]');
  const timeBar = el.querySelector('[data-mw="time-bar"]');
  const timeIconEl = el.querySelector('[data-mw="time-icon"]');
  const timeValEl = el.querySelector('[data-mw="time-val"]');
  const timeSlider = el.querySelector('[data-mw="time-slider"]');
  const liveBtn = el.querySelector('[data-mw="live-btn"]');
  const lensBar = el.querySelector('[data-mw="lens-bar"]');
  const lensBtns = Array.from(el.querySelectorAll('[data-mw-lens]'));
  const weatherBtn = el.querySelector('[data-mw="weather-btn"]');
  const weatherLabelEl = el.querySelector('[data-mw="weather-label"]');
  const sitBtn = el.querySelector('[data-mw="sit"]');
  const sitLabelEl = el.querySelector('[data-mw="sit-label"]');
  const hintEl = el.querySelector('[data-mw="hint"]');

  let hintTimer = null;
  let visible = false;
  let lastBenchVisible = false;
  let lastBenchSitting = false;
  let currentWeather = 'clear';
  let currentLens = '0.5x';
  let isScrubbingTime = false;
  const ac = new AbortController();
  const { signal } = ac;

  const stopProp = (e) => e.stopPropagation();
  for (const interactiveEl of [backBtn, timeBar, lensBar, weatherBtn, sitBtn]) {
    if (!interactiveEl) continue;
    interactiveEl.addEventListener('pointerdown', stopProp, { signal });
    interactiveEl.addEventListener('mousedown', stopProp, { signal });
    interactiveEl.addEventListener('touchstart', stopProp, { passive: true, signal });
    interactiveEl.addEventListener('click', stopProp, { signal });
  }

  backBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    backBtn.blur();
    onOpenMap();
  }, { signal });

  sitBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    sitBtn.blur();
    onSitToggle();
  }, { signal });

  timeSlider.addEventListener('pointerdown', () => { isScrubbingTime = true; }, { signal });
  window.addEventListener('pointerup', () => { isScrubbingTime = false; }, { signal });
  timeSlider.addEventListener('input', (e) => {
    e.stopPropagation();
    const h = Number(timeSlider.value);
    if (Number.isFinite(h)) {
      syncTimeDisplay(h, false);
      onSetTimeHour(h);
    }
  }, { signal });

  liveBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    liveBtn.blur();
    onSetTimeLive(true);
  }, { signal });

  for (const btn of lensBtns) {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      btn.blur();
      const lens = btn.dataset.mwLens;
      if (lens) onSetLens(lens);
    }, { signal });
  }

  weatherBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    weatherBtn.blur();
    const next = WEATHER_ORDER[(WEATHER_ORDER.indexOf(currentWeather) + 1) % WEATHER_ORDER.length];
    onSetWeather(next);
  }, { signal });

  function syncTimeDisplay(hourFloat, live = true) {
    const wrapped = (((Number(hourFloat) || 0) % 24) + 24) % 24;
    if (!isScrubbingTime && Math.abs(Number(timeSlider.value) - wrapped) > 0.01) {
      timeSlider.value = wrapped.toFixed(2);
    }
    timeValEl.textContent = formatHourHHMM(wrapped);
    if (wrapped >= 6.4 && wrapped < 9.0) {
      timeIconEl.textContent = '🌅';
    } else if (wrapped >= 9.0 && wrapped < 16.8) {
      timeIconEl.textContent = '☀️';
    } else if (wrapped >= 16.8 && wrapped < 20.6) {
      timeIconEl.textContent = '🌇';
    } else {
      timeIconEl.textContent = '🌙';
    }
    liveBtn.classList.toggle('is-active', Boolean(live));
    liveBtn.setAttribute('aria-pressed', Boolean(live) ? 'true' : 'false');
  }

  function setLens(lens) {
    currentLens = lens || '0.5x';
    for (const btn of lensBtns) {
      const act = btn.dataset.mwLens === currentLens;
      btn.classList.toggle('is-active', act);
      btn.setAttribute('aria-pressed', act ? 'true' : 'false');
    }
  }

  function setWeather(weather) {
    currentWeather = WEATHER_LABELS[weather] ? weather : 'clear';
    weatherLabelEl.textContent = WEATHER_LABELS[currentWeather];
    weatherBtn.classList.toggle('is-sirimiri', currentWeather === 'sirimiri');
  }

  function hideHint() {
    if (hintTimer) {
      clearTimeout(hintTimer);
      hintTimer = null;
    }
    hintEl?.classList.remove('is-visible');
  }

  const onFirstInput = (e) => {
    if (!visible) return;
    if (
      e.type === 'keydown' &&
      !['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'KeyC', 'KeyE', 'KeyF'].includes(
        e.code
      )
    ) {
      return;
    }
    hideHint();
  };

  window.addEventListener('keydown', onFirstInput, { passive: true, signal });
  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement) hideHint();
  }, { signal });

  return {
    show({ showHint = true } = {}) {
      visible = true;
      el.classList.add('is-visible');
      el.setAttribute('aria-hidden', 'false');

      if (hintEl && showHint) {
        hintEl.classList.add('is-visible');
        if (hintTimer) clearTimeout(hintTimer);
        hintTimer = setTimeout(() => {
          hintTimer = null;
          hintEl.classList.remove('is-visible');
        }, 5600);
      }
    },

    hide() {
      visible = false;
      el.classList.remove('is-visible');
      el.setAttribute('aria-hidden', 'true');
      sitBtn.classList.remove('is-visible');
      lastBenchVisible = false;
      hideHint();
    },

    setTimeState({ hour = 18.25, live = true } = {}) {
      syncTimeDisplay(hour, live);
    },

    setLens,
    setWeather,

    setBenchPrompt({ visible: showPrompt = false, sitting = false } = {}) {
      const nextVis = Boolean(visible && showPrompt);
      const nextSit = Boolean(sitting);
      if (nextVis === lastBenchVisible && nextSit === lastBenchSitting) return;
      lastBenchVisible = nextVis;
      lastBenchSitting = nextSit;

      sitBtn.classList.toggle('is-visible', nextVis);
      sitBtn.classList.toggle('is-sitting', nextSit);
      if (sitLabelEl) {
        sitLabelEl.textContent = nextSit ? 'ALTXATU' : 'ESERI';
      }
      sitBtn.setAttribute('aria-label', nextSit ? 'Bankutik altxatu' : 'Bankuan eseri');
    },

    dispose() {
      hideHint();
      ac.abort();
      el.remove();
    },
  };
}
