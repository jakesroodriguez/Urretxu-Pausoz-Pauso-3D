/**
 * Exact optical Liquid Glass engine ported from nikdelvin/liquid-glass:
 * - Procedural SVG displacement map (screen-blended R/G gradients + blurred inset depth)
 * - 3-channel RGB <feDisplacementMap> + <feColorMatrix> chromatic aberration filter
 * - `backdrop-filter: blur(...) url(#displace) blur(...) brightness(...) saturate(...)`
 * - Automatic Safari/Firefox graceful fallback + ResizeObserver & MutationObserver sync
 */

const FILTER_CACHE = new Map();
const MAX_CACHE_ENTRIES = 240;

export const supportsBackdropFilterUrl = (() => {
  if (typeof document === 'undefined') return false;
  const testEl = document.createElement('div');
  testEl.style.cssText = 'backdrop-filter: url(#test)';
  return (
    testEl.style.backdropFilter === 'url(#test)' ||
    testEl.style.backdropFilter === 'url("#test")'
  );
})();

export function getDisplacementMap({ height, width, radius, depth }) {
  const safeH = Math.max(8, Math.round(height));
  const safeW = Math.max(8, Math.round(width));
  const safeR = Math.max(0, Math.min(Math.round(radius), Math.floor(Math.min(safeW, safeH) / 2)));
  const safeD = Math.max(1, Math.min(Math.round(depth), Math.floor(Math.min(safeW, safeH) / 2) - 1));

  const yStart = Math.ceil((safeR / safeH) * 15);
  const yEnd = Math.floor(100 - (safeR / safeH) * 15);
  const xStart = Math.ceil((safeR / safeW) * 15);
  const xEnd = Math.floor(100 - (safeR / safeW) * 15);

  return (
    'data:image/svg+xml;utf8,' +
    encodeURIComponent(`<svg height="${safeH}" width="${safeW}" viewBox="0 0 ${safeW} ${safeH}" xmlns="http://www.w3.org/2000/svg">
    <style>
        .mix { mix-blend-mode: screen; }
    </style>
    <defs>
        <linearGradient
          id="Y"
          x1="0"
          x2="0"
          y1="${yStart}%"
          y2="${yEnd}%">
            <stop offset="0%" stop-color="#0F0" />
            <stop offset="100%" stop-color="#000" />
        </linearGradient>
        <linearGradient
          id="X"
          x1="${xStart}%"
          x2="${xEnd}%"
          y1="0"
          y2="0">
            <stop offset="0%" stop-color="#F00" />
            <stop offset="100%" stop-color="#000" />
        </linearGradient>
    </defs>

    <rect x="0" y="0" height="${safeH}" width="${safeW}" fill="#808080" />
    <g filter="blur(2px)">
      <rect x="0" y="0" height="${safeH}" width="${safeW}" fill="#000080" />
      <rect
          x="0"
          y="0"
          height="${safeH}"
          width="${safeW}"
          fill="url(#Y)"
          class="mix"
      />
      <rect
          x="0"
          y="0"
          height="${safeH}"
          width="${safeW}"
          fill="url(#X)"
          class="mix"
      />
      <rect
          x="${safeD}"
          y="${safeD}"
          height="${Math.max(2, safeH - 2 * safeD)}"
          width="${Math.max(2, safeW - 2 * safeD)}"
          fill="#808080"
          rx="${safeR}"
          ry="${safeR}"
          filter="blur(${safeD}px)"
      />
    </g>
</svg>`)
  );
}

export function getDisplacementFilter({
  height,
  width,
  radius,
  depth,
  strength = 100,
  chromaticAberration = 0,
}) {
  const safeH = Math.max(8, Math.round(height));
  const safeW = Math.max(8, Math.round(width));
  const safeR = Math.max(0, Math.round(radius));
  const safeD = Math.max(1, Math.round(depth));
  const cacheKey = `${safeW}x${safeH}_r${safeR}_d${safeD}_s${strength}_c${chromaticAberration}`;

  if (FILTER_CACHE.has(cacheKey)) {
    return FILTER_CACHE.get(cacheKey);
  }

  const mapHref = getDisplacementMap({
    height: safeH,
    width: safeW,
    radius: safeR,
    depth: safeD,
  });

  const filterUrl =
    'data:image/svg+xml;utf8,' +
    encodeURIComponent(`<svg height="${safeH}" width="${safeW}" viewBox="0 0 ${safeW} ${safeH}" xmlns="http://www.w3.org/2000/svg">
    <defs>
        <filter id="displace" color-interpolation-filters="sRGB">
            <feImage x="0" y="0" height="${safeH}" width="${safeW}" href="${mapHref}" result="displacementMap" />
            <feDisplacementMap
                transform-origin="center"
                in="SourceGraphic"
                in2="displacementMap"
                scale="${strength + chromaticAberration * 2}"
                xChannelSelector="R"
                yChannelSelector="G"
            />
            <feColorMatrix
            type="matrix"
            values="1 0 0 0 0
                    0 0 0 0 0
                    0 0 0 0 0
                    0 0 0 1 0"
            result="displacedR"
                    />
            <feDisplacementMap
                in="SourceGraphic"
                in2="displacementMap"
                scale="${strength + chromaticAberration}"
                xChannelSelector="R"
                yChannelSelector="G"
            />
            <feColorMatrix
            type="matrix"
            values="0 0 0 0 0
                    0 1 0 0 0
                    0 0 0 0 0
                    0 0 0 1 0"
            result="displacedG"
                    />
            <feDisplacementMap
                    in="SourceGraphic"
                    in2="displacementMap"
                    scale="${strength}"
                    xChannelSelector="R"
                    yChannelSelector="G"
                />
                <feColorMatrix
                type="matrix"
                values="0 0 0 0 0
                        0 0 0 0 0
                        0 0 1 0 0
                        0 0 0 1 0"
                result="displacedB"
                        />
              <feBlend in="displacedR" in2="displacedG" mode="screen"/>
              <feBlend in2="displacedB" mode="screen"/>
        </filter>
    </defs>
</svg>`) +
    '#displace';

  if (FILTER_CACHE.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = FILTER_CACHE.keys().next().value;
    FILTER_CACHE.delete(oldestKey);
  }
  FILTER_CACHE.set(cacheKey, filterUrl);
  return filterUrl;
}

const TARGET_SELECTOR = [
  'button',
  '.poi-prompt',
  '.poi-modal',
  '.poi-tab-btn',
  '.poi-close-icon-btn',
  '.poi-close-btn',
  '.mw-back',
  '.mw-sit-btn',
  '.umap-card',
  '.umap-pin',
  '.umap-enter-btn',
].join(',');

function shouldSkipElement(el) {
  if (!(el instanceof HTMLElement)) return true;
  if (el.dataset.noLiquidGlass === 'true') return true;
  if (el.classList.contains('poi-modal-backdrop')) return true;
  if (el.classList.contains('preloader-backdrop')) return true;
  return false;
}

function getProfileForElement(el) {
  const isModal = el.classList.contains('poi-modal') || el.classList.contains('umap-card');
  const isInfoPill = el.classList.contains('poi-prompt') || el.classList.contains('mw-sit-btn');
  if (isModal) {
    return {
      depth: 12,
      strength: 52,
      chromaticAberration: 2.0,
      blur: 6,
      saturate: 1.5,
      brightness: 1.06,
      isButton: false,
    };
  }
  if (isInfoPill) {
    return {
      depth: 9,
      strength: 72,
      chromaticAberration: 2.5,
      blur: 3,
      saturate: 1.45,
      brightness: 1.18,
      isButton: true,
    };
  }
  return {
    depth: 7,
    strength: 62,
    chromaticAberration: 2.2,
    blur: 2.5,
    saturate: 1.25,
    brightness: 1.15,
    isButton: true,
  };
}

function applyLiquidGlassToElement(el) {
  if (shouldSkipElement(el)) return;
  const rect = el.getBoundingClientRect();
  const width = Math.round(rect.width);
  const height = Math.round(rect.height);
  if (width < 18 || height < 18) return;

  const profile = getProfileForElement(el);
  const computed = getComputedStyle(el);
  let radius = parseFloat(computed.borderTopLeftRadius || '12');
  if (!Number.isFinite(radius) || radius < 0) radius = 10;
  // Cap SVG rounded rect radius cleanly for pill buttons
  radius = Math.min(radius, Math.floor(Math.min(width, height) / 2));

  const sig = `${width}x${height}_r${Math.round(radius)}_d${profile.depth}`;
  if (el.dataset.lgSig === sig) return;
  el.dataset.lgSig = sig;

  el.classList.add('lg-surface');
  if (profile.isButton) {
    el.classList.add('lg-button');
  } else {
    el.classList.add('lg-panel');
  }

  if (supportsBackdropFilterUrl) {
    const filterUrl = getDisplacementFilter({
      height,
      width,
      radius,
      depth: profile.depth,
      strength: profile.strength,
      chromaticAberration: profile.chromaticAberration,
    });
    const filterValue = `blur(${profile.blur / 2}px) url('${filterUrl}') blur(${profile.blur}px) brightness(${profile.brightness}) saturate(${profile.saturate})`;
    el.style.backdropFilter = filterValue;
    el.style.webkitBackdropFilter = filterValue;
  } else {
    const fallbackBlur = Math.max(8, Math.min(24, Math.round(width / 10)));
    const fallbackVal = `blur(${fallbackBlur}px) saturate(180%)`;
    el.style.webkitBackdropFilter = fallbackVal;
    el.style.backdropFilter = fallbackVal;
  }
}

export function initLiquidGlass(root = document.body) {
  if (typeof window === 'undefined' || !root) return () => {};

  const observed = new WeakSet();
  const pending = new Set();
  let rafId = 0;

  const flushPending = () => {
    rafId = 0;
    pending.forEach((el) => {
      if (el.isConnected) {
        applyLiquidGlassToElement(el);
      }
    });
    pending.clear();
  };

  const scheduleElement = (el) => {
    if (shouldSkipElement(el)) return;
    pending.add(el);
    if (!rafId) {
      rafId = requestAnimationFrame(flushPending);
    }
  };

  const resizeObserver = new ResizeObserver((entries) => {
    for (let i = 0; i < entries.length; i += 1) {
      scheduleElement(entries[i].target);
    }
  });

  const registerElement = (el) => {
    if (shouldSkipElement(el) || observed.has(el)) return;
    observed.add(el);
    resizeObserver.observe(el);
    scheduleElement(el);
  };

  const scanSubtree = (node) => {
    if (!(node instanceof HTMLElement)) return;
    if (node.matches(TARGET_SELECTOR)) {
      registerElement(node);
    }
    const nested = node.querySelectorAll(TARGET_SELECTOR);
    for (let i = 0; i < nested.length; i += 1) {
      registerElement(nested[i]);
    }
  };

  scanSubtree(root);

  const mutationObserver = new MutationObserver((mutations) => {
    for (let m = 0; m < mutations.length; m += 1) {
      const mut = mutations[m];
      if (mut.type === 'childList') {
        mut.addedNodes.forEach((n) => scanSubtree(n));
      } else if (mut.type === 'attributes' && mut.target instanceof HTMLElement) {
        if (mut.target.matches(TARGET_SELECTOR)) {
          scheduleElement(mut.target);
        }
      }
    }
  });

  mutationObserver.observe(root, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['class', 'style', 'aria-hidden'],
  });

  return () => {
    if (rafId) cancelAnimationFrame(rafId);
    resizeObserver.disconnect();
    mutationObserver.disconnect();
  };
}
