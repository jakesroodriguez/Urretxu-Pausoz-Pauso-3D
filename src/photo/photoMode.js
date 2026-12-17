import { capturePlazaPhoto } from './photoCapture.js';
import './photoMode.css';

const FILTERS = [
  { id: 'original', label: 'Jatorrizkoa' },
  { id: 'postcard', label: 'Postala' },
  { id: 'bw', label: 'Zuri-beltza' },
  { id: 'vivid', label: 'Pixel Bizia' },
];

const SVG_NS = 'http://www.w3.org/2000/svg';

function createSvgIcon(paths, viewBox = '0 0 24 24') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', viewBox);
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.9');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');

  for (let i = 0; i < paths.length; i += 1) {
    const spec = paths[i];
    const el = document.createElementNS(SVG_NS, spec.tag || 'path');
    for (const [key, val] of Object.entries(spec)) {
      if (key === 'tag') continue;
      el.setAttribute(key, String(val));
    }
    svg.appendChild(el);
  }
  return svg;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function normalizeLens(value, camera) {
  if (typeof value === 'string') {
    const cleaned = value.trim().toLowerCase().replace('×', 'x');
    if (cleaned === '0.5x' || cleaned === '1x') return cleaned;
  }
  if (camera && Number.isFinite(camera.fov)) {
    return camera.fov >= 68 ? '0.5x' : '1x';
  }
  return '0.5x';
}

function formatLensLabel(lens) {
  return lens === '1x' ? '1×' : '0.5×';
}

function buildPhotoFilename() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `iparragirre-plaza-${stamp}.png`;
}

async function canvasToPngBlob(canvas) {
  return new Promise((resolve, reject) => {
    if (!canvas || typeof canvas.toBlob !== 'function') {
      reject(new Error('Oihala ez dago erabilgarri.'));
      return;
    }
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error('Ezin izan da PNG irudia sortu.'));
      }
    }, 'image/png');
  });
}

async function urlToBlob(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error('Ezin izan da irudia irakurri.');
  }
  return response.blob();
}

async function normalizeCaptureResult(result) {
  const defaultFilename = buildPhotoFilename();

  if (result instanceof Blob) {
    const objectUrl = URL.createObjectURL(result);
    return {
      blob: result,
      previewUrl: objectUrl,
      revokeUrl: objectUrl,
      filename: defaultFilename,
    };
  }

  if (typeof HTMLCanvasElement !== 'undefined' && result instanceof HTMLCanvasElement) {
    const blob = await canvasToPngBlob(result);
    const objectUrl = URL.createObjectURL(blob);
    return {
      blob,
      previewUrl: objectUrl,
      revokeUrl: objectUrl,
      filename: defaultFilename,
    };
  }

  if (typeof result === 'string' && result.length > 0) {
    const blob = await urlToBlob(result);
    const objectUrl = URL.createObjectURL(blob);
    return {
      blob,
      previewUrl: objectUrl,
      revokeUrl: objectUrl,
      filename: defaultFilename,
    };
  }

  if (result && typeof result === 'object') {
    const filename = typeof result.filename === 'string' && result.filename.trim()
      ? result.filename.trim()
      : defaultFilename;

    let blob = result.blob instanceof Blob ? result.blob : null;
    if (!blob && typeof HTMLCanvasElement !== 'undefined' && result.canvas instanceof HTMLCanvasElement) {
      blob = await canvasToPngBlob(result.canvas);
    }

    const rawUrl =
      (typeof result.dataUrl === 'string' && result.dataUrl) ||
      (typeof result.url === 'string' && result.url) ||
      '';

    if (!blob && rawUrl) {
      blob = await urlToBlob(rawUrl);
    }

    if (blob) {
      const objectUrl = URL.createObjectURL(blob);
      return {
        blob,
        previewUrl: objectUrl,
        revokeUrl: objectUrl,
        filename,
      };
    }

    if (rawUrl) {
      return {
        blob: null,
        previewUrl: rawUrl,
        revokeUrl: rawUrl.startsWith('blob:') ? rawUrl : null,
        filename,
      };
    }
  }

  throw new Error('Argazkiaren formatua baliogabea da.');
}

function triggerDownload(url, filename) {
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

/**
 * Liquid Glass iOS Camera-style viewfinder overlay for Iparragirre Plaza 3D.
 */
export function createPhotoMode({
  hudRoot,
  renderer,
  scene,
  camera,
  renderScene,
  onOpenChange,
  onToggleLens,
  getState,
} = {}) {
  const mountTarget = hudRoot || document.body;

  let disposed = false;
  let openState = false;
  let previewOpen = false;
  let capturing = false;
  let gridVisible = true;
  let activeFilter = FILTERS[0];
  let activeLens = normalizeLens(getState?.()?.lens, camera);
  let activeCapture = null;

  let statusTimer = null;
  let flashTimer = null;
  let feedbackTimer = null;

  // --- Root overlay ---
  const root = el('div', 'pm-overlay');
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', 'Argazki modua');
  root.setAttribute('aria-hidden', 'true');

  // --- Viewfinder stage (filter preview + reticles + 3x3 grid) ---
  const stage = el('div', 'pm-viewfinder-stage');
  const filterLayer = el('div', 'pm-filter-layer');
  filterLayer.dataset.filter = activeFilter.id;

  const vignette = el('div', 'pm-frame-vignette');
  const reticleFrame = el('div', 'pm-reticle-frame');
  reticleFrame.append(
    el('span', 'pm-corner pm-corner--tl'),
    el('span', 'pm-corner pm-corner--tr'),
    el('span', 'pm-corner pm-corner--bl'),
    el('span', 'pm-corner pm-corner--br')
  );

  const gridEl = el('div', 'pm-grid is-visible');
  gridEl.append(
    el('span', 'pm-grid-line pm-grid-line--v1'),
    el('span', 'pm-grid-line pm-grid-line--v2'),
    el('span', 'pm-grid-line pm-grid-line--h1'),
    el('span', 'pm-grid-line pm-grid-line--h2')
  );
  reticleFrame.appendChild(gridEl);
  stage.append(filterLayer, vignette, reticleFrame);

  // --- Optical Flash ---
  const flashEl = el('div', 'pm-flash');

  // --- Top bar: Itxi | Sareta + 0.5x / 1x ---
  const topbar = el('div', 'pm-topbar');

  const leftGroup = el('div', 'pm-topbar-group');
  const closeBtn = el('button', 'pm-glass-pill');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', 'Itxi argazki modua');
  closeBtn.append(
    createSvgIcon([
      { tag: 'path', d: 'M18 6L6 18' },
      { tag: 'path', d: 'M6 6l12 12' },
    ]),
    el('span', '', 'Itxi')
  );
  leftGroup.appendChild(closeBtn);

  const rightGroup = el('div', 'pm-topbar-group');
  const gridBtn = el('button', 'pm-glass-pill is-active');
  gridBtn.type = 'button';
  gridBtn.setAttribute('aria-pressed', 'true');
  gridBtn.setAttribute('aria-label', 'Erakutsi edo ezkutatu sareta');
  gridBtn.append(
    createSvgIcon([
      { tag: 'rect', x: '3', y: '3', width: '18', height: '18', rx: '2' },
      { tag: 'path', d: 'M9 3v18' },
      { tag: 'path', d: 'M15 3v18' },
      { tag: 'path', d: 'M3 9h18' },
      { tag: 'path', d: 'M3 15h18' },
    ]),
    el('span', '', 'Sareta')
  );

  const lensBtn = el('button', 'pm-lens-pill');
  lensBtn.type = 'button';
  lensBtn.setAttribute('aria-label', 'Aldatu lentea: 0.5× edo 1×');
  const lensChipWide = el('span', 'pm-lens-chip', '0.5×');
  const lensChipStd = el('span', 'pm-lens-chip', '1×');
  lensBtn.append(lensChipWide, lensChipStd);

  rightGroup.append(gridBtn, lensBtn);
  topbar.append(leftGroup, rightGroup);

  // --- Bottom dock: Status + 4 Filter Pills + Central Shutter Button ---
  const bottomDock = el('div', 'pm-bottom-dock');
  const statusPill = el('div', 'pm-status-pill');
  statusPill.setAttribute('role', 'status');
  statusPill.setAttribute('aria-live', 'polite');

  const filtersScroll = el('div', 'pm-filters-scroll');
  const filtersBar = el('div', 'pm-filters-bar');
  filtersBar.setAttribute('role', 'radiogroup');
  filtersBar.setAttribute('aria-label', 'Argazki iragazkiak');

  const filterButtons = FILTERS.map((filter) => {
    const btn = el('button', 'pm-filter-pill', filter.label);
    btn.type = 'button';
    btn.dataset.filterId = filter.id;
    btn.setAttribute('role', 'radio');
    const isSelected = filter.id === activeFilter.id;
    btn.classList.toggle('is-active', isSelected);
    btn.setAttribute('aria-checked', String(isSelected));
    filtersBar.appendChild(btn);
    return btn;
  });
  filtersScroll.appendChild(filtersBar);

  const shutterWrap = el('div', 'pm-shutter-wrap');
  const shutterBtn = el('button', 'pm-shutter-btn');
  shutterBtn.type = 'button';
  shutterBtn.setAttribute('aria-label', 'Atera argazkia');
  shutterBtn.title = 'Atera argazkia';
  shutterBtn.appendChild(el('span', 'pm-shutter-core'));
  shutterWrap.appendChild(shutterBtn);

  bottomDock.append(statusPill, filtersScroll, shutterWrap);

  // --- Post-capture preview card ---
  const previewBackdrop = el('div', 'pm-preview-backdrop');
  previewBackdrop.setAttribute('aria-hidden', 'true');

  const previewCard = el('div', 'pm-preview-card');
  previewCard.setAttribute('role', 'region');
  previewCard.setAttribute('aria-label', 'Argazkiaren aurrebista');

  const previewHeader = el('div', 'pm-preview-header');
  const previewMeta = el('div', 'pm-preview-meta');
  const previewTitle = el('h2', 'pm-preview-title', 'Iparragirre Plaza 3D');
  const previewSubtitle = el('span', 'pm-preview-subtitle', '');
  previewMeta.append(previewTitle, previewSubtitle);

  const previewCloseBtn = el('button', 'pm-glass-pill');
  previewCloseBtn.type = 'button';
  previewCloseBtn.setAttribute('aria-label', 'Itxi aurrebista');
  previewCloseBtn.append(
    createSvgIcon([
      { tag: 'path', d: 'M18 6L6 18' },
      { tag: 'path', d: 'M6 6l12 12' },
    ]),
    el('span', '', 'Itxi')
  );
  previewHeader.append(previewMeta, previewCloseBtn);

  const previewFrame = el('div', 'pm-preview-frame');
  const previewImg = document.createElement('img');
  previewImg.className = 'pm-preview-img';
  previewImg.alt = 'Iparragirre Plazako argazkia';
  previewFrame.appendChild(previewImg);

  const previewFeedback = el('div', 'pm-preview-feedback');
  previewFeedback.setAttribute('role', 'status');
  previewFeedback.setAttribute('aria-live', 'polite');

  const previewActions = el('div', 'pm-preview-actions');

  const saveBtn = el('button', 'pm-action-btn pm-action-btn--primary');
  saveBtn.type = 'button';
  saveBtn.append(
    createSvgIcon([
      { tag: 'path', d: 'M12 3v12' },
      { tag: 'path', d: 'm7 10 5 5 5-5' },
      { tag: 'path', d: 'M5 20h14' },
    ]),
    el('span', '', 'Gorde (PNG)')
  );

  const shareBtn = el('button', 'pm-action-btn pm-action-btn--glass');
  shareBtn.type = 'button';
  shareBtn.append(
    createSvgIcon([
      { tag: 'path', d: 'M12 3v11' },
      { tag: 'path', d: 'm8 7 4-4 4 4' },
      { tag: 'path', d: 'M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5' },
    ]),
    el('span', '', 'Partekatu')
  );

  const retakeBtn = el('button', 'pm-action-btn pm-action-btn--glass pm-action-btn--retake');
  retakeBtn.type = 'button';
  retakeBtn.append(
    createSvgIcon([
      { tag: 'path', d: 'M3 12a9 9 0 1 0 3-6.7L3 8' },
      { tag: 'path', d: 'M3 3v5h5' },
    ]),
    el('span', '', 'Berriro atera')
  );

  previewActions.append(saveBtn, shareBtn, retakeBtn);
  previewCard.append(previewHeader, previewFrame, previewFeedback, previewActions);
  previewBackdrop.appendChild(previewCard);

  root.append(stage, flashEl, topbar, bottomDock, previewBackdrop);
  mountTarget.appendChild(root);

  // --- Helpers ---
  function syncLensUI(explicitLens) {
    activeLens = normalizeLens(explicitLens ?? getState?.()?.lens, camera);
    lensChipWide.classList.toggle('is-active', activeLens === '0.5x');
    lensChipStd.classList.toggle('is-active', activeLens === '1x');
  }

  function syncGridUI() {
    gridEl.classList.toggle('is-visible', gridVisible);
    gridBtn.classList.toggle('is-active', gridVisible);
    gridBtn.setAttribute('aria-pressed', String(gridVisible));
  }

  function setActiveFilter(filterId) {
    const found = FILTERS.find((item) => item.id === filterId) || FILTERS[0];
    activeFilter = found;
    filterLayer.dataset.filter = found.id;
    for (let i = 0; i < filterButtons.length; i += 1) {
      const btn = filterButtons[i];
      const selected = btn.dataset.filterId === found.id;
      btn.classList.toggle('is-active', selected);
      btn.setAttribute('aria-checked', String(selected));
    }
  }

  function showStatus(message, durationMs = 2200) {
    clearTimeout(statusTimer);
    statusPill.textContent = message;
    statusPill.classList.add('is-visible');
    if (durationMs > 0) {
      statusTimer = setTimeout(() => {
        statusPill.classList.remove('is-visible');
      }, durationMs);
    }
  }

  function clearStatus() {
    clearTimeout(statusTimer);
    statusPill.classList.remove('is-visible');
  }

  function showPreviewFeedback(message) {
    clearTimeout(feedbackTimer);
    previewFeedback.textContent = message;
    previewFeedback.classList.add('is-visible');
    feedbackTimer = setTimeout(() => {
      previewFeedback.classList.remove('is-visible');
    }, 2600);
  }

  function triggerFlash() {
    clearTimeout(flashTimer);
    flashEl.classList.remove('is-flashing');
    // Force reflow so rapid consecutive captures replay the optical flash cleanly
    void flashEl.offsetWidth;
    flashEl.classList.add('is-flashing');
    flashTimer = setTimeout(() => {
      flashEl.classList.remove('is-flashing');
    }, 280);
  }

  function releaseCapture() {
    if (activeCapture?.revokeUrl) {
      URL.revokeObjectURL(activeCapture.revokeUrl);
    }
    activeCapture = null;
    previewImg.removeAttribute('src');
  }

  function closePreview() {
    if (!previewOpen) return;
    previewOpen = false;
    previewBackdrop.classList.remove('is-visible');
    previewBackdrop.setAttribute('aria-hidden', 'true');
    previewFeedback.classList.remove('is-visible');
    previewFeedback.textContent = '';
    releaseCapture();
  }

  function openPreview(captureData) {
    releaseCapture();
    activeCapture = captureData;
    previewImg.src = captureData.previewUrl;
    previewSubtitle.textContent = `${activeFilter.label} · ${formatLensLabel(activeLens)} lentea`;
    previewFeedback.classList.remove('is-visible');
    previewFeedback.textContent = '';
    previewOpen = true;
    previewBackdrop.setAttribute('aria-hidden', 'false');
    previewBackdrop.classList.add('is-visible');
    saveBtn.focus();
  }

  async function handleCapture() {
    if (!openState || capturing || disposed) return;
    if (typeof capturePlazaPhoto !== 'function') {
      showStatus('Ezin izan da argazki-motorra kargatu.');
      return;
    }

    capturing = true;
    shutterBtn.disabled = true;
    shutterBtn.classList.add('is-capturing');
    clearStatus();

    try {
      syncLensUI();
      triggerFlash();

      const currentState = typeof getState === 'function' ? getState() : undefined;
      const rawResult = await capturePlazaPhoto({
        renderer,
        scene,
        camera,
        renderScene,
        filter: activeFilter.id,
        filterLabel: activeFilter.label,
        lens: activeLens,
        sceneLabel: currentState?.sceneLabel || 'IPARRAGIRRE PLAZA',
        state: currentState,
      });

      if (disposed || !openState) return;
      const normalized = await normalizeCaptureResult(rawResult);
      if (disposed || !openState) {
        if (normalized.revokeUrl) URL.revokeObjectURL(normalized.revokeUrl);
        return;
      }
      openPreview(normalized);
    } catch (err) {
      console.error('[PhotoMode] Errorea argazkia ateratzean:', err);
      showStatus(err?.message || 'Ezin izan da argazkia atera.');
    } finally {
      capturing = false;
      shutterBtn.disabled = false;
      shutterBtn.classList.remove('is-capturing');
    }
  }

  function handleSave() {
    if (!activeCapture) return;
    triggerDownload(activeCapture.previewUrl, activeCapture.filename);
    showPreviewFeedback('Argazkia PNG gisa gorde da.');
  }

  async function handleShare() {
    if (!activeCapture) return;
    const { blob, previewUrl, filename } = activeCapture;
    const shareTitle = 'Iparragirre Plaza 3D';
    const shareText = 'Iparragirre Plaza (Urretxu) — 3D argazkia';

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        if (blob && typeof File === 'function') {
          const file = new File([blob], filename, { type: blob.type || 'image/png' });
          if (!navigator.canShare || navigator.canShare({ files: [file] })) {
            await navigator.share({
              title: shareTitle,
              text: shareText,
              files: [file],
            });
            showPreviewFeedback('Argazkia partekatu da.');
            return;
          }
        }

        await navigator.share({
          title: shareTitle,
          text: shareText,
          url: window.location.href,
        });
        showPreviewFeedback('Esteka partekatu da.');
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') {
          return;
        }
      }
    }

    // Fallback: copy PNG image to clipboard if available, otherwise download PNG
    if (
      blob &&
      typeof navigator !== 'undefined' &&
      navigator.clipboard &&
      typeof navigator.clipboard.write === 'function' &&
      typeof ClipboardItem === 'function'
    ) {
      try {
        await navigator.clipboard.write([
          new ClipboardItem({ [blob.type || 'image/png']: blob }),
        ]);
        showPreviewFeedback('Irudia arbelean kopiatu da.');
        return;
      } catch {
        // Fall through to PNG download fallback
      }
    }

    triggerDownload(previewUrl, filename);
    showPreviewFeedback('Partekatzea ez dago erabilgarri; PNG gisa gorde da.');
  }

  function handleLensToggle() {
    if (typeof onToggleLens === 'function') {
      const result = onToggleLens();
      if (typeof result === 'string') {
        syncLensUI(result);
        return;
      }
    } else {
      syncLensUI(activeLens === '0.5x' ? '1x' : '0.5x');
      return;
    }

    const stateLens = getState?.()?.lens;
    if (typeof stateLens === 'string') {
      syncLensUI(stateLens);
    } else {
      syncLensUI(activeLens === '0.5x' ? '1x' : '0.5x');
    }
  }

  function handleKeyDown(e) {
    if (!openState || disposed) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (previewOpen) {
        closePreview();
        shutterBtn.focus();
      } else {
        close();
      }
    }
  }

  // --- Wire event listeners ---
  closeBtn.addEventListener('click', () => {
    close();
  });

  gridBtn.addEventListener('click', () => {
    gridVisible = !gridVisible;
    syncGridUI();
  });

  lensBtn.addEventListener('click', handleLensToggle);

  for (let i = 0; i < filterButtons.length; i += 1) {
    filterButtons[i].addEventListener('click', (e) => {
      const target = e.currentTarget;
      setActiveFilter(target.dataset.filterId);
    });
  }

  shutterBtn.addEventListener('click', handleCapture);
  saveBtn.addEventListener('click', handleSave);
  shareBtn.addEventListener('click', handleShare);

  retakeBtn.addEventListener('click', () => {
    closePreview();
    shutterBtn.focus();
  });

  previewCloseBtn.addEventListener('click', () => {
    closePreview();
    shutterBtn.focus();
  });

  previewBackdrop.addEventListener('click', (e) => {
    if (e.target === previewBackdrop) {
      closePreview();
      shutterBtn.focus();
    }
  });

  window.addEventListener('keydown', handleKeyDown, true);

  syncGridUI();
  syncLensUI();

  // --- Public API ---
  function open() {
    if (disposed || openState) return;
    openState = true;
    syncLensUI();
    clearStatus();
    root.setAttribute('aria-hidden', 'false');
    root.classList.add('is-open');
    if (typeof onOpenChange === 'function') {
      onOpenChange(true);
    }
    shutterBtn.focus();
  }

  function close() {
    if (disposed || !openState) return;
    openState = false;
    closePreview();
    clearStatus();
    root.classList.remove('is-open');
    root.setAttribute('aria-hidden', 'true');
    if (typeof onOpenChange === 'function') {
      onOpenChange(false);
    }
  }

  function isOpen() {
    return openState;
  }

  function dispose() {
    if (disposed) return;
    if (openState) {
      close();
    } else {
      releaseCapture();
    }
    disposed = true;
    clearTimeout(statusTimer);
    clearTimeout(flashTimer);
    clearTimeout(feedbackTimer);
    window.removeEventListener('keydown', handleKeyDown, true);
    if (root.parentNode) {
      root.parentNode.removeChild(root);
    }
  }

  return {
    open,
    close,
    isOpen,
    dispose,
  };
}
