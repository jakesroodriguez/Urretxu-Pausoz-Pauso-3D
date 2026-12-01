import './minimalWorldUi.css';
import { isMobileDevice } from '../utils/device.js';

/**
 * Interfaz editorial ultraminimalista dentro del mundo 3D (cero Liquid Glass):
 * - Esquina superior izquierda: enlace tipográfico `← URRETXU` para volver al mapa vectorial.
 * - Botón contextual discreto al acercarse a un banco (`F · ESERI` / `ALTXATU`, táctil en móvil).
 * - Parte inferior (solo PC): pista discreta de controles que se desvanece al moverse.
 */
export function createMinimalWorldUi(
  rootEl,
  { onOpenMap = () => {}, onSitToggle = () => {} } = {}
) {
  const el = document.createElement('div');
  el.className = 'mw-ui';
  el.setAttribute('aria-hidden', 'true');

  const mobile = isMobileDevice();
  el.innerHTML = `
    <button type="button" class="mw-back" data-mw="back" aria-label="Urretxuko mapara itzuli">
      <span class="mw-back__arrow" aria-hidden="true">←</span>
      <span class="mw-back__label">URRETXU</span>
    </button>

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
        <span>F</span> ESERI
        <i>·</i>
        <span>C</span> MAKURTU
        <i>·</i>
        <span>E</span> AGURTU
        <i>·</i>
        <span>SPACE</span> JAUZI
        <i>·</i>
        <span>V</span> KAMERA
      </div>
    `
    }
  `;

  rootEl.appendChild(el);

  const backBtn = el.querySelector('[data-mw="back"]');
  const sitBtn = el.querySelector('[data-mw="sit"]');
  const sitLabelEl = el.querySelector('[data-mw="sit-label"]');
  const hintEl = el.querySelector('[data-mw="hint"]');

  let hintTimer = null;
  let visible = false;
  let lastBenchVisible = false;
  let lastBenchSitting = false;

  const stopProp = (e) => e.stopPropagation();
  backBtn.addEventListener('pointerdown', stopProp);
  backBtn.addEventListener('mousedown', stopProp);
  backBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    backBtn.blur();
    onOpenMap();
  });

  sitBtn.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    if (mobile) {
      e.preventDefault();
      onSitToggle();
    }
  });
  sitBtn.addEventListener('mousedown', stopProp);
  sitBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    sitBtn.blur();
    if (!mobile) {
      onSitToggle();
    }
  });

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

  window.addEventListener('keydown', onFirstInput, { passive: true });
  window.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement) hideHint();
  });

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
      window.removeEventListener('keydown', onFirstInput);
      el.remove();
    },
  };
}
