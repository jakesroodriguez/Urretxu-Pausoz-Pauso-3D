/**
 * Argazki-harrapaketa eta iragazki editorialak — Iparragirre Plaza (Urretxu).
 *
 * `preserveDrawingBuffer: false` mantentzen du mugikorretan 60fps lortzeko:
 * kaptura egiteko unean bertan `renderer.render(scene, camera)` sinkronoki
 * exekutatzen du, irudia offscreen `<canvas>` batean marrazten du eta
 * hautatutako iragazkia + ur-marka editoriala gehitzen ditu.
 */

export const PHOTO_FILTERS = Object.freeze([
  { id: 'jatorrizkoa', label: 'Jatorrizkoa' },
  { id: 'postala', label: 'Postala' },
  { id: 'zuri-beltza', label: 'Zuri-beltza' },
  { id: 'pixel-bizia', label: 'Pixel bizia' },
]);

const VALID_FILTERS = new Set(PHOTO_FILTERS.map((f) => f.id));

const TIME_LABELS_EU = Object.freeze({
  day: 'Eguna',
  eguna: 'Eguna',
  morning: 'Goiza',
  noon: 'Eguerdia',
  afternoon: 'Arratsaldea',
  sunset: 'Ilunabarra',
  ilunabarra: 'Ilunabarra',
  dusk: 'Iluntzea',
  night: 'Gaua',
  gaua: 'Gaua',
});

const WEATHER_LABELS_EU = Object.freeze({
  clear: 'Oskarbi',
  oskarbi: 'Oskarbi',
  sunny: 'Eguzkitsu',
  eguzkitsu: 'Eguzkitsu',
  cloudy: 'Lainotua',
  lainotua: 'Lainotua',
  overcast: 'Estalia',
  rain: 'Euria',
  euria: 'Euria',
  drizzle: 'Zirimiria',
  fog: 'Lainoa',
  lainoa: 'Lainoa',
  mist: 'Lanbroa',
  wind: 'Haizetsua',
  storm: 'Ekaitza',
  snow: 'Elurra',
});

function clampByte(value) {
  if (value <= 0) return 0;
  if (value >= 255) return 255;
  return value | 0;
}

function resolveEuskaraLabel(dictionary, rawValue, fallback) {
  if (typeof rawValue !== 'string' || !rawValue.trim()) {
    return fallback;
  }
  const normalized = rawValue.trim().toLowerCase();
  if (Object.prototype.hasOwnProperty.call(dictionary, normalized)) {
    return dictionary[normalized];
  }
  // Balioa jada euskarazko etiketa pertsonalizatua bada, lehen letra larriz itzuli
  const trimmed = rawValue.trim();
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

function dataUrlToBlob(dataUrl) {
  const parts = dataUrl.split(',');
  const mimeMatch = parts[0].match(/:(.*?);/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/png';
  const binary = atob(parts[1]);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

function canvasToBlobPromise(canvas, mimeType, fallbackDataUrl) {
  return new Promise((resolve, reject) => {
    if (typeof canvas.toBlob === 'function') {
      canvas.toBlob((blob) => {
        if (blob) {
          resolve(blob);
          return;
        }
        try {
          resolve(dataUrlToBlob(fallbackDataUrl));
        } catch (err) {
          reject(err);
        }
      }, mimeType);
      return;
    }

    try {
      resolve(dataUrlToBlob(fallbackDataUrl));
    } catch (err) {
      reject(err);
    }
  });
}

function drawVignette(ctx, x, y, w, h, strength) {
  const cx = x + w * 0.5;
  const cy = y + h * 0.5;
  const innerRadius = Math.min(w, h) * 0.34;
  const outerRadius = Math.hypot(w * 0.5, h * 0.5);

  const grad = ctx.createRadialGradient(cx, cy, innerRadius, cx, cy, outerRadius);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0)');
  grad.addColorStop(0.7, `rgba(22, 16, 10, ${strength * 0.35})`);
  grad.addColorStop(1, `rgba(16, 11, 7, ${strength})`);

  ctx.save();
  ctx.fillStyle = grad;
  ctx.fillRect(x, y, w, h);
  ctx.restore();
}

function applyPostalaFilter(ctx, sourceCanvas, width, height) {
  const minDim = Math.min(width, height);
  const sidePad = Math.max(12, Math.round(minDim * 0.036));
  const topPad = sidePad;
  const bottomPad = Math.max(46, Math.round(minDim * 0.115));

  // Postalaren kremazko marko editoriala (#f5f0e6)
  ctx.fillStyle = '#f5f0e6';
  ctx.fillRect(0, 0, width, height);

  const innerX = sidePad;
  const innerY = topPad;
  const innerW = Math.max(1, width - sidePad * 2);
  const innerH = Math.max(1, height - topPad - bottomPad);

  // Aspektu-erlazioa mantenduz mozketa garbia (object-fit: cover)
  const srcAspect = sourceCanvas.width / sourceCanvas.height;
  const dstAspect = innerW / innerH;
  let sx = 0;
  let sy = 0;
  let sw = sourceCanvas.width;
  let sh = sourceCanvas.height;

  if (srcAspect > dstAspect) {
    sw = sourceCanvas.height * dstAspect;
    sx = (sourceCanvas.width - sw) * 0.5;
  } else if (srcAspect < dstAspect) {
    sh = sourceCanvas.width / dstAspect;
    sy = (sourceCanvas.height - sh) * 0.5;
  }

  ctx.drawImage(sourceCanvas, sx, sy, sw, sh, innerX, innerY, innerW, innerH);

  // Vintage tonu epela, beltz leunak eta kontraste goxoa
  const imgData = ctx.getImageData(innerX, innerY, innerW, innerH);
  const data = imgData.data;

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];

    // Sepia / film epel nahasketa suabea + itzal altxatuak
    const warmR = r * 0.96 + g * 0.12 + b * 0.02 + 12;
    const warmG = r * 0.08 + g * 0.91 + b * 0.04 + 7;
    const warmB = r * 0.02 + g * 0.08 + b * 0.78 + 2;

    // Kontraste leuna erdiko tonuetan
    data[i] = clampByte((warmR - 128) * 1.05 + 130);
    data[i + 1] = clampByte((warmG - 128) * 1.03 + 128);
    data[i + 2] = clampByte((warmB - 128) * 0.98 + 124);
  }
  ctx.putImageData(imgData, innerX, innerY);

  drawVignette(ctx, innerX, innerY, innerW, innerH, 0.24);

  // Barruko lerro fin editoriala argazkiaren inguruan
  ctx.save();
  ctx.strokeStyle = 'rgba(107, 92, 74, 0.28)';
  ctx.lineWidth = Math.max(1, Math.round(minDim * 0.0018));
  ctx.strokeRect(innerX + 0.5, innerY + 0.5, innerW - 1, innerH - 1);
  ctx.restore();

  return {
    contentBottom: innerY + innerH,
    borderTop: innerY + innerH,
    borderHeight: bottomPad,
    sidePad,
  };
}

function applyZuriBeltzaFilter(ctx, sourceCanvas, width, height) {
  ctx.drawImage(sourceCanvas, 0, 0, width, height);

  const imgData = ctx.getImageData(0, 0, width, height);
  const data = imgData.data;

  for (let i = 0; i < data.length; i += 4) {
    // Rec.709 luminantzia pertzeptuala
    const luma = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];

    // Zilar-gelatina artxiboko S-kurba leuna (kontraste orekatua)
    const normalized = luma / 255;
    const sCurve = normalized + 0.14 * Math.sin(Math.PI * (normalized - 0.5) * 2) * -0.5;
    const contrasted = (sCurve * 255 - 128) * 1.14 + 128;

    // Euskal artxiboko paper zaharraren ukitu ia hautemanezina
    data[i] = clampByte(contrasted + 3);
    data[i + 1] = clampByte(contrasted + 1);
    data[i + 2] = clampByte(contrasted - 3);
  }
  ctx.putImageData(imgData, 0, 0);

  drawVignette(ctx, 0, 0, width, height, 0.34);
}

function applyPixelBiziaFilter(ctx, sourceCanvas, width, height) {
  const aspect = width / height;
  const maxGridSide = 210;
  let pixelW;
  let pixelH;

  if (aspect >= 1) {
    pixelW = maxGridSide;
    pixelH = Math.max(1, Math.round(maxGridSide / aspect));
  } else {
    pixelH = maxGridSide;
    pixelW = Math.max(1, Math.round(maxGridSide * aspect));
  }

  const smallCanvas = document.createElement('canvas');
  smallCanvas.width = pixelW;
  smallCanvas.height = pixelH;
  const smallCtx = smallCanvas.getContext('2d', { willReadFrequently: true });

  smallCtx.imageSmoothingEnabled = true;
  smallCtx.imageSmoothingQuality = 'medium';
  smallCtx.drawImage(sourceCanvas, 0, 0, pixelW, pixelH);

  // Saturazio eta kontraste bizia pixel sare txikiaren gainean (oso azkarra)
  const imgData = smallCtx.getImageData(0, 0, pixelW, pixelH);
  const data = imgData.data;
  const contrast = 1.24;
  const saturation = 1.48;
  const quantStep = 14; // Pixel-art paleta garbiagoa

  for (let i = 0; i < data.length; i += 4) {
    let r = (data[i] - 128) * contrast + 128;
    let g = (data[i + 1] - 128) * contrast + 128;
    let b = (data[i + 2] - 128) * contrast + 128;

    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    r = lum + (r - lum) * saturation;
    g = lum + (g - lum) * saturation;
    b = lum + (b - lum) * saturation;

    data[i] = clampByte(Math.round(r / quantStep) * quantStep);
    data[i + 1] = clampByte(Math.round(g / quantStep) * quantStep);
    data[i + 2] = clampByte(Math.round(b / quantStep) * quantStep);
  }
  smallCtx.putImageData(imgData, 0, 0);

  // Nearest-neighbor eskalatzea pixel zorrotzak mantentzeko
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.mozImageSmoothingEnabled = false;
  ctx.webkitImageSmoothingEnabled = false;
  ctx.msImageSmoothingEnabled = false;
  ctx.drawImage(smallCanvas, 0, 0, width, height);
  ctx.restore();
}

function stampEditorialWatermark(ctx, { width, height, filter, timeLabel, weatherLabel, postalaMetrics, sceneLabel }) {
  const minDim = Math.min(width, height);
  const titleText = `URRETXU · ${sceneLabel || 'IPARRAGIRRE PLAZA'}`;
  const metaText = `${timeLabel} · ${weatherLabel}`;

  const titleSize = Math.max(11, Math.min(24, Math.round(minDim * 0.022)));
  const metaSize = Math.max(10, Math.min(18, Math.round(titleSize * 0.8)));

  ctx.save();
  ctx.textBaseline = 'middle';

  if (filter === 'postala' && postalaMetrics) {
    const { borderTop, borderHeight, sidePad } = postalaMetrics;
    const centerY = borderTop + borderHeight * 0.5;
    const narrow = width < 560;

    if (narrow) {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#2c241d';
      ctx.font = `600 ${titleSize}px "Inter", "SF Pro Display", -apple-system, BlinkMacSystemFont, sans-serif`;
      ctx.fillText(titleText, width * 0.5, centerY - titleSize * 0.58);

      ctx.fillStyle = '#6f6254';
      ctx.font = `500 ${metaSize}px "Inter", "SF Pro Text", -apple-system, BlinkMacSystemFont, sans-serif`;
      ctx.fillText(metaText, width * 0.5, centerY + metaSize * 0.72);
    } else {
      ctx.textAlign = 'left';
      ctx.fillStyle = '#2c241d';
      ctx.font = `600 ${titleSize}px "Inter", "SF Pro Display", -apple-system, BlinkMacSystemFont, sans-serif`;
      ctx.fillText(titleText, sidePad, centerY);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#6f6254';
      ctx.font = `500 ${metaSize}px "Inter", "SF Pro Text", -apple-system, BlinkMacSystemFont, sans-serif`;
      ctx.fillText(metaText, width - sidePad, centerY);
    }

    ctx.restore();
    return;
  }

  // Beheko ezker/erdialdeko ur-marka editoriala gainerako iragazkietan
  const padX = Math.max(18, Math.round(minDim * 0.038));
  const padY = Math.max(18, Math.round(minDim * 0.036));

  // Beheko gradiente sotila irakurgarritasuna bermatzeko argazki argietan ere
  const scrimH = Math.max(72, Math.round(height * 0.16));
  const scrim = ctx.createLinearGradient(0, height - scrimH, 0, height);
  scrim.addColorStop(0, 'rgba(10, 14, 22, 0)');
  scrim.addColorStop(1, 'rgba(10, 14, 22, 0.52)');
  ctx.fillStyle = scrim;
  ctx.fillRect(0, height - scrimH, width, scrimH);

  const lineGap = Math.max(4, Math.round(titleSize * 0.28));
  const metaY = height - padY - metaSize * 0.5;
  const titleY = metaY - metaSize * 0.5 - lineGap - titleSize * 0.5;

  // Marra bertikal editorial sotila ezkerrean
  const accentX = padX;
  const accentW = Math.max(2, Math.round(titleSize * 0.14));
  const textX = accentX + accentW + Math.round(titleSize * 0.55);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
  ctx.fillRect(accentX, titleY - titleSize * 0.45, accentW, metaY + metaSize * 0.45 - (titleY - titleSize * 0.45));

  ctx.textAlign = 'left';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
  ctx.shadowBlur = Math.max(4, Math.round(titleSize * 0.35));
  ctx.shadowOffsetY = 1;

  ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
  ctx.font = `600 ${titleSize}px "Inter", "SF Pro Display", -apple-system, BlinkMacSystemFont, sans-serif`;
  ctx.fillText(titleText, textX, titleY);

  ctx.fillStyle = 'rgba(229, 236, 245, 0.88)';
  ctx.font = `500 ${metaSize}px "Inter", "SF Pro Text", -apple-system, BlinkMacSystemFont, sans-serif`;
  ctx.fillText(metaText, textX, metaY);

  ctx.restore();
}

/**
 * Plaza Iparragirreko unean uneko ikuspegia argazki bihurtzen du.
 *
 * @param {object} options
 * @param {import('three').WebGLRenderer} options.renderer
 * @param {import('three').Scene} options.scene
 * @param {import('three').Camera} options.camera
 * @param {'jatorrizkoa'|'postala'|'zuri-beltza'|'pixel-bizia'} [options.filter='jatorrizkoa']
 * @param {string} [options.timeOfDay='day']
 * @param {string} [options.weather='clear']
 * @returns {{ dataUrl: string, blobPromise: Promise<Blob> }}
 */
export function capturePlazaPhoto({
  renderer,
  scene,
  camera,
  renderScene = null,
  filter = 'jatorrizkoa',
  timeOfDay = 'day',
  weather = 'clear',
  sceneLabel = 'IPARRAGIRRE PLAZA',
} = {}) {
  if (!renderer || typeof renderer.render !== 'function' || !renderer.domElement) {
    throw new Error('capturePlazaPhoto: baliozko Three.js renderer bat behar da.');
  }
  if (!scene || !camera) {
    throw new Error('capturePlazaPhoto: scene eta camera parametroak beharrezkoak dira.');
  }

  const activeFilter = VALID_FILTERS.has(filter) ? filter : 'jatorrizkoa';

  // preserveDrawingBuffer: false denean ere bufferra irakurgarri egoteko render sinkronoa
  if (typeof renderScene === 'function') {
    renderScene();
  } else {
    renderer.render(scene, camera);
  }

  const sourceCanvas = renderer.domElement;
  const width = Math.max(1, sourceCanvas.width || sourceCanvas.clientWidth || 1280);
  const height = Math.max(1, sourceCanvas.height || sourceCanvas.clientHeight || 720);

  const outputCanvas = document.createElement('canvas');
  outputCanvas.width = width;
  outputCanvas.height = height;

  const ctx = outputCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('capturePlazaPhoto: ezin izan da 2D canvas testuingurua sortu.');
  }

  let postalaMetrics = null;

  switch (activeFilter) {
    case 'postala':
      postalaMetrics = applyPostalaFilter(ctx, sourceCanvas, width, height);
      break;
    case 'zuri-beltza':
      applyZuriBeltzaFilter(ctx, sourceCanvas, width, height);
      break;
    case 'pixel-bizia':
      applyPixelBiziaFilter(ctx, sourceCanvas, width, height);
      break;
    case 'jatorrizkoa':
    default:
      ctx.drawImage(sourceCanvas, 0, 0, width, height);
      break;
  }

  const timeLabel = resolveEuskaraLabel(TIME_LABELS_EU, timeOfDay, 'Eguna');
  const weatherLabel = resolveEuskaraLabel(WEATHER_LABELS_EU, weather, 'Oskarbi');

  stampEditorialWatermark(ctx, {
    width,
    height,
    filter: activeFilter,
    timeLabel,
    weatherLabel,
    postalaMetrics,
    sceneLabel,
  });

  const mimeType = 'image/png';
  const dataUrl = outputCanvas.toDataURL(mimeType);
  const blobPromise = canvasToBlobPromise(outputCanvas, mimeType, dataUrl);

  return { dataUrl, blobPromise };
}
