import * as THREE from 'three';
import { isMobileDevice } from '../utils/device.js';
import '../ui/tokens.css';
import './infoPoints.css';

const LANDMARKS = [
  {
    id: 'monumento',
    index: '01',
    title: 'Iparragirreren Monumentua',
    shortTitle: 'Iparragirre',
    tabLabel: 'Iparragirre',
    eyebrow: 'Kultura Ondarea · Urretxu',
    subtitle: 'José María Iparragirre Balerdi euskal bardoaren omenezko estatua',
    position: [-1.2, 1.55, -1.65],
    triggerRadius: 5.4,
    color: '#c6a474',
    facts: [
      { label: 'Urtea', value: '1890' },
      { label: 'Protagonista', value: 'J. M. Iparragirre' },
      { label: 'Altuera', value: '~6 m' },
    ],
    paragraphs: [
      'Plaza honen bihotzean dago José María Iparragirre Balerdi (Urretxu, 1820–1881) euskal bardo ospetsuaren omenezko monumentua. Bere gitarra eskuan duela, «Gernikako Arbola» ereserki unibertsalaren eta euskal kantagintza tradizionalaren hainbat harribitxiren egilea gogoratzen du.',
      'Francisco Font eskultoreak landutako brontzezko estatua 1890eko irailaren 28an inauguratu zen, herriaren eta euskal kulturaren omenaldi gisa. Harrizko idulki dotore baten gainean altxatuta, Urretxuren eta Euskal Herriaren nortasunaren ikur kuttunena bihurtu da.',
    ],
    highlightTitle: 'Xehetasun artistikoa',
    highlightText:
      'Bardoa zutik ageri da, gitarra aldean eta begirada herriari zuzenduta, bere bertso eta doinuekin askatasuna eta euskaltzaletasuna zabaldu zituenaren oroigarri.',
    emblem: 'monumento',
  },
  {
    id: 'iglesia',
    index: '02',
    title: 'San Martin de Tours Eliza',
    shortTitle: 'San Martin Eliza',
    tabLabel: 'Eliza',
    eyebrow: 'Arkitektura Historikoa · Urretxu',
    subtitle: 'XVI. mendeko parrokia-eliza monumentala, gotiko eta errenazentista estiloen artekoa',
    position: [-9.0, 1.55, -9.8],
    triggerRadius: 6.5,
    color: '#c8553d',
    facts: [
      { label: 'Garaia', value: 'XVI. mendea' },
      { label: 'Estiloa', value: 'Gotiko-errenazentista' },
      { label: 'Altuera', value: '15 m' },
    ],
    paragraphs: [
      'San Martin de Tours parrokia-eliza XVI. mendean eraiki zen, euskal gotiko berantiarraren eta Errenazimentuaren arteko trantsizio-estilo bikainean. Bere harlanduzko fatxada sendoak, kanpandorre lirainak eta atari dotoreak izaera paregabea ematen diote Iparragirre plazako ipar-mendebaldeko bazterrari.',
      'Barrualdean egurrezko estalki historiko ikusgarria eta zutabe lerdenak nabarmentzen dira, garaiko zurgintza eta hargintza maisulanak agerian utziz. Mendeetan zehar, tenplua Urretxuko elizkizunen, topaketen eta bizitza sozial zein kulturalaren ardatz nagusia izan da.',
    ],
    highlightTitle: 'Arkitektura-ezaugarria',
    highlightText:
      'Euskal Herriko areto-elizen eredu nabarmena da, kareharrizko horma sendoak eta itsasontzi baten kroskoaren itxurako zurezko ganga berezia uztartzen dituena.',
    emblem: 'iglesia',
  },
  {
    id: 'ayuntamiento',
    index: '03',
    title: 'Urretxuko Udaletxea',
    shortTitle: 'Udaletxea',
    tabLabel: 'Udaletxea',
    eyebrow: 'Jauregi Zibila · Urretxu',
    subtitle: 'Corral-Ipeñarrieta jauregi historikoan kokatutako herriko etxea',
    position: [9.8, 1.55, 2.0],
    triggerRadius: 6.2,
    color: '#d8b88e',
    facts: [
      { label: 'Eraikina', value: 'Corral-Ipeñarrieta jauregia' },
      { label: 'Garaia', value: 'XVII. mendea' },
      { label: 'Estiloa', value: 'Barroko klasikoa' },
    ],
    paragraphs: [
      'Urretxuko Udaletxea XVII. mendeko Corral-Ipeñarrieta jauregi barroko ederrean dago kokatuta, Iparragirre plazaren ekialdeko aldea dotoreziaz jantziz. Bere beheko solairuko harlanduzko arkupeak babesleku eta bilgune biziak dira herritarrentzat.',
      'Fatxada nagusian harriz landutako armarri noblea, burdin forjatuzko balkoi finak eta urte osoan zehar kolorea ematen dioten loradun balkoiak nabarmentzen dira. Euskal arkitektura zibil barrokoaren adibide bikaina da, gaur egun herriko administrazioaren egoitza.',
    ],
    highlightTitle: 'Ondare-xehetasuna',
    highlightText:
      'Simetria orekatua, kareharrizko harlandu landua eta hegalkin zabaleko egurrezko teilatu-hegala dira Gipuzkoako jauregi-etxe honen ezaugarri bereizgarrienak.',
    emblem: 'ayuntamiento',
  },
];

// Restrained museum-grade architectural calibration per lighting preset
const TIME_PROFILES = {
  day: {
    brassEmissive: 0.0,
    stoneEmissive: 0.0,
    ringEmissive: 0.0,
    ringOpacity: 0.84,
    innerRingOpacity: 0.42,
    stemOpacity: 0.76,
    badgeOpacity: 0.94,
  },
  sunset: {
    brassEmissive: 0.14,
    stoneEmissive: 0.1,
    ringEmissive: 0.1,
    ringOpacity: 0.9,
    innerRingOpacity: 0.5,
    stemOpacity: 0.82,
    badgeOpacity: 0.97,
  },
  night: {
    brassEmissive: 0.22,
    stoneEmissive: 0.18,
    ringEmissive: 0.15,
    ringOpacity: 0.94,
    innerRingOpacity: 0.56,
    stemOpacity: 0.86,
    badgeOpacity: 1.0,
  },
};

const BRASS_HEX = 0xc6a474;
const SANDSTONE_HEX = 0xd8b88e;
const LIMESTONE_HEX = 0xf5f0e8;

const EMBLEM_SVGS = {
  monumento: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18h6M7 21h10M10 18v-3.5M14 18v-3.5"/><circle cx="12" cy="6.2" r="2.2"/><path d="M9.5 14.5 10 9.6a2 2 0 0 1 2-1.6h0a2 2 0 0 1 2 1.6l.5 4.9"/><path d="m14.2 10.6 3.3-2.6M16.8 6.5l1.4 1.4"/><circle cx="15.8" cy="11.2" r="1.4"/></svg>`,
  iglesia: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2.5v4M10.2 4.5h3.6"/><path d="M8.5 9.5 12 6.5l3.5 3v11.5h-7V9.5Z"/><path d="M4 21v-7.5L8.5 11M20 21v-7.5L15.5 11"/><path d="M10.5 21v-3.5a1.5 1.5 0 0 1 3 0V21"/><circle cx="12" cy="11.8" r="1.1"/></svg>`,
  ayuntamiento: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8.5 12 4l9 4.5"/><path d="M4.5 8.5V20h15V8.5"/><path d="M3 20h18"/><path d="M8 20v-4.2a1.8 1.8 0 0 1 3.6 0V20M12.4 20v-4.2a1.8 1.8 0 0 1 3.6 0V20"/><rect x="8" y="10.2" width="8" height="2.4" rx="0.6"/></svg>`,
};

const UI_ICONS = {
  close: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>`,
  chevron: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>`,
};

function isEditableTarget(target) {
  if (!target || typeof target !== 'object') return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(target.isContentEditable);
}

function stopInteractionEvents(el) {
  const stop = (e) => e.stopPropagation();
  for (const evt of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click']) {
    el.addEventListener(evt, stop);
  }
  for (const evt of ['wheel', 'touchstart']) {
    el.addEventListener(evt, stop, { passive: true });
  }
}

function markNoCollision(root) {
  root.traverse((obj) => {
    obj.userData.noCollision = true;
    obj.castShadow = false;
    obj.receiveShadow = false;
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

/**
 * Renders a matte warm obsidian & limestone architectural signage plate
 * for the 3D sprite label (editorial serif Basque title, hairline border,
 * brushed-brass vertical rule — zero neon dots or glow).
 */
function createMuseumLabelTexture(shortTitle, indexLabel, accentHex, isMobile) {
  const canvas = document.createElement('canvas');
  const width = 560;
  const height = 120;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  ctx.clearRect(0, 0, width, height);

  const serifFont = '500 34px "Iowan Old Style", "Palatino Linotype", "Book Antiqua", Palatino, Georgia, serif';
  const indexFont = '600 20px -apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, sans-serif';

  ctx.font = indexFont;
  const indexW = Math.ceil(ctx.measureText(indexLabel).width);
  ctx.font = serifFont;
  const titleW = Math.ceil(ctx.measureText(shortTitle).width);

  const padLeft = 24;
  const padRight = 28;
  const barW = 3;
  const barGap = 15;
  const dividerGap = 14;
  const plaqueH = 78;
  const plaqueW = Math.min(
    width - 28,
    Math.max(220, padLeft + barW + barGap + indexW + dividerGap * 2 + 1 + titleW + padRight)
  );
  const plaqueX = Math.round((width - plaqueW) * 0.5);
  const plaqueY = Math.round((height - plaqueH) * 0.5);
  const radius = 12;

  // Soft neutral ambient shadow (zero colored glow)
  ctx.save();
  ctx.shadowColor = 'rgba(10, 8, 6, 0.44)';
  ctx.shadowBlur = 16;
  ctx.shadowOffsetY = 5;
  traceRoundedRect(ctx, plaqueX, plaqueY, plaqueW, plaqueH, radius);
  ctx.fillStyle = 'rgba(22, 20, 18, 0.89)';
  ctx.fill();
  ctx.restore();

  // Crisp warm limestone hairline border
  traceRoundedRect(ctx, plaqueX + 0.75, plaqueY + 0.75, plaqueW - 1.5, plaqueH - 1.5, radius);
  ctx.strokeStyle = 'rgba(245, 240, 232, 0.24)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Subtle top warm brass hairline highlight inside top edge
  ctx.fillStyle = 'rgba(216, 184, 142, 0.28)';
  ctx.fillRect(plaqueX + radius, plaqueY + 1.5, plaqueW - radius * 2, 1);

  // Left architectural vertical brass/accent rule
  const ruleX = plaqueX + padLeft;
  const ruleY = plaqueY + 18;
  const ruleH = plaqueH - 36;
  ctx.fillStyle = accentHex || '#c6a474';
  traceRoundedRect(ctx, ruleX, ruleY, barW, ruleH, 1.5);
  ctx.fill();

  const cy = plaqueY + plaqueH * 0.5;

  // Editorial index numeral (01 / 02 / 03)
  const idxX = ruleX + barW + barGap;
  ctx.font = indexFont;
  ctx.fillStyle = '#d8b88e';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(indexLabel, idxX, cy + 1);

  // Thin vertical stone divider
  const divX = idxX + indexW + dividerGap;
  ctx.fillStyle = 'rgba(245, 240, 232, 0.18)';
  ctx.fillRect(divX, plaqueY + 24, 1, plaqueH - 48);

  // Editorial serif Basque landmark title
  ctx.font = serifFont;
  ctx.fillStyle = '#f5f0e8';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(shortTitle, divX + 1 + dividerGap, cy + 1);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = isMobile ? 2 : 4;
  tex.needsUpdate = true;

  return { texture: tex, aspect: width / height };
}

/**
 * Builds an understated Basque architectural museum marker:
 * - Brushed-brass inlay ring flush on the stone pavement (y = 0.03)
 * - Slender anodized brass architectural stem rising from a machined floor collar
 * - Floating double-ring brushed-brass & honed limestone compass medallion (y = 1.48)
 * - Crisp warm obsidian & limestone editorial sprite signage plate (y = 2.18)
 */
function buildArchitecturalMarker3D(landmark, phaseOffset, isMobile) {
  const accentColor = new THREE.Color(landmark.color || '#c6a474');
  const brassColor = new THREE.Color(BRASS_HEX);
  const sandstoneColor = new THREE.Color(SANDSTONE_HEX);
  const limestoneColor = new THREE.Color(LIMESTONE_HEX);

  const ringSegs = isMobile ? 24 : 48;
  const cylSegs = isMobile ? 12 : 24;
  const torusRadial = isMobile ? 6 : 12;
  const torusTubular = isMobile ? 24 : 48;

  const root = new THREE.Group();
  root.name = `poi-beacon-${landmark.id}`;
  root.position.set(landmark.position[0], 0, landmark.position[2]);

  const disposables = {
    geometries: [],
    materials: [],
    textures: [],
  };

  const trackGeo = (g) => {
    disposables.geometries.push(g);
    return g;
  };
  const trackMat = (m) => {
    disposables.materials.push(m);
    return m;
  };
  const trackTex = (t) => {
    disposables.textures.push(t);
    return t;
  };

  // 1. Primary brushed-brass inlay ring flush on the pavement (y = 0.03)
  const groundRingGeo = trackGeo(new THREE.RingGeometry(0.42, 0.48, ringSegs));
  groundRingGeo.rotateX(-Math.PI / 2);
  const groundRingMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: brassColor,
      emissive: brassColor,
      emissiveIntensity: TIME_PROFILES.day.ringEmissive,
      metalness: 0.72,
      roughness: 0.36,
      transparent: true,
      opacity: TIME_PROFILES.day.ringOpacity,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  const groundRing = new THREE.Mesh(groundRingGeo, groundRingMat);
  groundRing.position.y = 0.03;
  root.add(groundRing);

  // Subtle concentric hairline inlay inside pavement ring
  const innerRingGeo = trackGeo(new THREE.RingGeometry(0.31, 0.326, ringSegs));
  innerRingGeo.rotateX(-Math.PI / 2);
  const innerRingMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: sandstoneColor,
      emissive: sandstoneColor,
      emissiveIntensity: TIME_PROFILES.day.ringEmissive,
      metalness: 0.65,
      roughness: 0.4,
      transparent: true,
      opacity: TIME_PROFILES.day.innerRingOpacity,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  const innerRing = new THREE.Mesh(innerRingGeo, innerRingMat);
  innerRing.position.y = 0.028;
  root.add(innerRing);

  // 2. Machined brass base collar + slender anodized architectural stem
  const collarGeo = trackGeo(new THREE.CylinderGeometry(0.034, 0.048, 0.036, cylSegs));
  const brassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: brassColor,
      emissive: brassColor,
      emissiveIntensity: TIME_PROFILES.day.brassEmissive,
      metalness: 0.76,
      roughness: 0.34,
    })
  );
  const baseCollar = new THREE.Mesh(collarGeo, brassMat);
  baseCollar.position.y = 0.046;
  root.add(baseCollar);

  const stemHeight = 1.14;
  const stemGeo = trackGeo(new THREE.CylinderGeometry(0.009, 0.012, stemHeight, cylSegs));
  const stemMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: brassColor,
      emissive: brassColor,
      emissiveIntensity: TIME_PROFILES.day.brassEmissive,
      metalness: 0.74,
      roughness: 0.35,
      transparent: true,
      opacity: TIME_PROFILES.day.stemOpacity,
    })
  );
  const stem = new THREE.Mesh(stemGeo, stemMat);
  stem.position.y = 0.064 + stemHeight * 0.5;
  root.add(stem);

  // Small brass finial cap at top of stem
  const capGeo = trackGeo(new THREE.CylinderGeometry(0.022, 0.014, 0.028, cylSegs));
  const stemCap = new THREE.Mesh(capGeo, brassMat);
  stemCap.position.y = 0.064 + stemHeight + 0.012;
  root.add(stemCap);

  // 3. Refined architectural compass-medallion floating calmly at y = 1.48
  const baseFloatY = 1.48;
  const floatGroup = new THREE.Group();
  floatGroup.position.y = baseFloatY;
  root.add(floatGroup);

  // Outer brushed-brass compass ring
  const outerCompassGeo = trackGeo(new THREE.TorusGeometry(0.22, 0.014, torusRadial, torusTubular));
  const outerCompass = new THREE.Mesh(outerCompassGeo, brassMat);
  floatGroup.add(outerCompass);

  // Inner warm sandstone-accented architectural ring
  const innerCompassGeo = trackGeo(new THREE.TorusGeometry(0.15, 0.0085, torusRadial, torusTubular));
  const innerCompassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: accentColor,
      emissive: accentColor,
      emissiveIntensity: TIME_PROFILES.day.brassEmissive,
      metalness: 0.64,
      roughness: 0.38,
    })
  );
  const innerCompass = new THREE.Mesh(innerCompassGeo, innerCompassMat);
  innerCompass.rotation.x = 0.32;
  floatGroup.add(innerCompass);

  // Central honed limestone architectural plumb-pin diamond
  const stonePinGeo = trackGeo(new THREE.OctahedronGeometry(0.088, 0));
  const stonePinMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: limestoneColor,
      emissive: sandstoneColor,
      emissiveIntensity: TIME_PROFILES.day.stoneEmissive,
      roughness: 0.58,
      metalness: 0.08,
    })
  );
  const stonePin = new THREE.Mesh(stonePinGeo, stonePinMat);
  stonePin.scale.set(0.74, 1.32, 0.74);
  floatGroup.add(stonePin);

  // 4. Crisp matte obsidian & limestone editorial sprite signage plate (y = 2.18)
  const { texture: badgeTex, aspect: badgeAspect } = createMuseumLabelTexture(
    landmark.shortTitle,
    landmark.index,
    landmark.color,
    isMobile
  );
  trackTex(badgeTex);

  const badgeMat = trackMat(
    new THREE.SpriteMaterial({
      map: badgeTex,
      transparent: true,
      opacity: TIME_PROFILES.day.badgeOpacity,
      depthTest: true,
      depthWrite: false,
      fog: false,
    })
  );
  const badgeSprite = new THREE.Sprite(badgeMat);
  const badgeHeight = 0.42;
  const badgeWidth = badgeHeight * badgeAspect;
  badgeSprite.scale.set(badgeWidth, badgeHeight, 1);
  badgeSprite.position.y = 2.18;
  root.add(badgeSprite);

  markNoCollision(root);

  return {
    landmark,
    root,
    floatGroup,
    outerCompass,
    innerCompass,
    stonePin,
    groundRing,
    innerRing,
    stem,
    badgeSprite,
    materials: {
      brassMat,
      innerCompassMat,
      stonePinMat,
      groundRingMat,
      innerRingMat,
      stemMat,
      badgeMat,
    },
    baseFloatY,
    baseBadgeY: 2.18,
    baseBadgeWidth: badgeWidth,
    baseBadgeHeight: badgeHeight,
    phaseOffset,
    proximityBlend: 0,
    lastDistance: Infinity,
    farAccum: 0,
    dispose() {
      for (const g of disposables.geometries) g.dispose();
      for (const m of disposables.materials) m.dispose();
      for (const t of disposables.textures) t.dispose();
    },
  };
}

export function createInfoPoints({
  scene,
  hudRoot,
  onOpenChange,
  onProximityChange,
} = {}) {
  if (!scene) {
    throw new Error('createInfoPoints: beharrezkoa da baliozko Three.js scene bat pasatzea.');
  }
  if (!hudRoot) {
    throw new Error('createInfoPoints: beharrezkoa da baliozko hudRoot edukiontzi bat pasatzea.');
  }

  const isMobile = isMobileDevice();

  let disposed = false;
  let elapsed = 0;
  let timeMode = 'day';
  let modalOpen = false;
  let currentModalId = LANDMARKS[0].id;
  let activePointId = null;

  // Preallocated scratch structures — zero per-frame allocations in update()
  const _lastPlayerPos = { x: 0, y: 0, z: 0 };
  let hasLastPlayerPos = false;
  const _nearestTmp = { id: null, title: '', shortTitle: '', color: '', distance: Infinity };
  const _activePoint = { id: null, title: '', shortTitle: '', color: '', distance: Infinity };
  let lastDistanceLabel = '';
  let lastDistanceNear = null;

  // =========================================================
  // 1. BUILD 3D ARCHITECTURAL MARKERS AND ATTACH TO SCENE
  // =========================================================
  const beaconsRoot = new THREE.Group();
  beaconsRoot.name = 'poi-beacons-root';
  beaconsRoot.userData.noCollision = true;

  const beacons = LANDMARKS.map((lm, idx) => {
    const marker = buildArchitecturalMarker3D(lm, idx * 2.1, isMobile);
    beaconsRoot.add(marker.root);
    return marker;
  });

  markNoCollision(beaconsRoot);
  scene.add(beaconsRoot);

  // =========================================================
  // 2. BUILD PROXIMITY PROMPT + BASQUE MUSEUM PLAQUE / SHEET
  // =========================================================
  const uiRoot = document.createElement('div');
  uiRoot.className = 'poi-root';
  uiRoot.innerHTML = `
    <button
      type="button"
      class="poi-prompt"
      data-poi="prompt"
      aria-label="Informazio puntua ireki"
      aria-hidden="true"
    >
      <kbd class="poi-prompt-key" aria-hidden="true">E</kbd>
      <span class="poi-prompt-copy">
        <span class="poi-prompt-action">Informazioa ikusi</span>
        <span class="poi-prompt-sep" aria-hidden="true">·</span>
        <span class="poi-prompt-title" data-poi="prompt-title"></span>
      </span>
      <span class="poi-prompt-chevron" aria-hidden="true">${UI_ICONS.chevron}</span>
    </button>

    <div
      class="poi-modal-backdrop"
      data-poi="backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="poi-modal-title"
      aria-hidden="true"
    >
      <article class="poi-modal" data-poi="modal">
        <div class="poi-modal-rule" aria-hidden="true"></div>
        <div class="poi-sheet-handle" aria-hidden="true"></div>

        <div class="poi-modal-topbar">
          <div class="poi-tabs" role="tablist" aria-label="Interesguneak hautatu" data-poi="tabs">
            ${LANDMARKS.map(
              (lm) => `
              <button
                type="button"
                role="tab"
                class="poi-tab-btn"
                data-poi-tab="${lm.id}"
                aria-selected="false"
              >
                <span class="poi-tab-index" aria-hidden="true">${lm.index}</span>
                <span>${lm.tabLabel}</span>
              </button>`
            ).join('')}
          </div>

          <button
            type="button"
            class="poi-close-icon-btn"
            data-poi="close-icon"
            aria-label="Leihoa itxi"
            title="Itxi (E / ESC)"
          >
            ${UI_ICONS.close}
          </button>
        </div>

        <div class="poi-modal-scroll" data-poi="scroll">
          <header class="poi-header">
            <div class="poi-emblem" data-poi="emblem" aria-hidden="true"></div>
            <div class="poi-header-text">
              <div class="poi-eyebrow">
                <span class="poi-eyebrow-line" aria-hidden="true"></span>
                <span data-poi="eyebrow"></span>
              </div>
              <h2 class="poi-title" id="poi-modal-title" data-poi="title"></h2>
              <p class="poi-subtitle" data-poi="subtitle"></p>
            </div>
          </header>

          <section class="poi-facts" data-poi="facts" aria-label="Datu nagusiak"></section>

          <section class="poi-body" data-poi="body" aria-label="Azalpen historikoa"></section>

          <aside class="poi-callout" aria-label="Xehetasun nabarmena">
            <div class="poi-callout-title" data-poi="callout-title"></div>
            <p class="poi-callout-text" data-poi="callout-text"></p>
          </aside>
        </div>

        <footer class="poi-footer">
          <div class="poi-distance-readout" data-poi="distance-pill">
            <span data-poi="distance-text">Urretxu · Iparragirre Plaza</span>
          </div>

          <button type="button" class="poi-close-btn" data-poi="close-btn">
            <span>Itxi</span>
            <span class="poi-close-keys" aria-hidden="true">E / ESC</span>
          </button>
        </footer>
      </article>
    </div>
  `;

  hudRoot.appendChild(uiRoot);

  const promptEl = uiRoot.querySelector('[data-poi="prompt"]');
  const promptTitleEl = uiRoot.querySelector('[data-poi="prompt-title"]');
  const backdropEl = uiRoot.querySelector('[data-poi="backdrop"]');
  const modalEl = uiRoot.querySelector('[data-poi="modal"]');
  const scrollEl = uiRoot.querySelector('[data-poi="scroll"]');
  const tabButtons = Array.from(uiRoot.querySelectorAll('[data-poi-tab]'));
  const closeIconBtn = uiRoot.querySelector('[data-poi="close-icon"]');
  const closeBtn = uiRoot.querySelector('[data-poi="close-btn"]');
  const emblemEl = uiRoot.querySelector('[data-poi="emblem"]');
  const eyebrowEl = uiRoot.querySelector('[data-poi="eyebrow"]');
  const titleEl = uiRoot.querySelector('[data-poi="title"]');
  const subtitleEl = uiRoot.querySelector('[data-poi="subtitle"]');
  const factsEl = uiRoot.querySelector('[data-poi="facts"]');
  const bodyEl = uiRoot.querySelector('[data-poi="body"]');
  const calloutTitleEl = uiRoot.querySelector('[data-poi="callout-title"]');
  const calloutTextEl = uiRoot.querySelector('[data-poi="callout-text"]');
  const distancePillEl = uiRoot.querySelector('[data-poi="distance-pill"]');
  const distanceTextEl = uiRoot.querySelector('[data-poi="distance-text"]');

  // Prevent canvas click/drag/pointer-lock propagation (with passive wheel & touchstart)
  stopInteractionEvents(promptEl);
  stopInteractionEvents(backdropEl);
  stopInteractionEvents(modalEl);

  // =========================================================
  // 3. UI RENDERING & STATE SYNCHRONIZATION
  // =========================================================
  function getLandmarkById(id) {
    for (let i = 0; i < LANDMARKS.length; i += 1) {
      if (LANDMARKS[i].id === id) return LANDMARKS[i];
    }
    return null;
  }

  function updateModalDistanceReadout(force = false) {
    if (!modalOpen && !force) return;
    const lm = getLandmarkById(currentModalId);
    if (!lm) return;

    let nextNear = false;
    let nextLabel = 'Urretxu · Iparragirre Plaza';

    if (hasLastPlayerPos) {
      const dx = _lastPlayerPos.x - lm.position[0];
      const dz = _lastPlayerPos.z - lm.position[2];
      const dist = Math.hypot(dx, dz);
      nextNear = dist <= lm.triggerRadius;
      nextLabel = nextNear
        ? 'Hemen zaude · Interesgunean'
        : `${dist.toFixed(1).replace('.', ',')} m-ra zaude`;
    }

    if (force || nextNear !== lastDistanceNear) {
      lastDistanceNear = nextNear;
      distancePillEl.classList.toggle('is-near', nextNear);
    }
    if (force || nextLabel !== lastDistanceLabel) {
      lastDistanceLabel = nextLabel;
      distanceTextEl.textContent = nextLabel;
    }
  }

  function renderModalContent(landmark) {
    currentModalId = landmark.id;

    emblemEl.innerHTML = EMBLEM_SVGS[landmark.emblem] || EMBLEM_SVGS.monumento;
    eyebrowEl.textContent = landmark.eyebrow;
    titleEl.textContent = landmark.title;
    subtitleEl.textContent = landmark.subtitle;

    factsEl.innerHTML = landmark.facts
      .map(
        (fact) => `
        <div class="poi-fact-chip">
          <span class="poi-fact-label">${fact.label}</span>
          <span class="poi-fact-value">${fact.value}</span>
        </div>`
      )
      .join('');

    bodyEl.innerHTML = landmark.paragraphs
      .map((p) => `<p class="poi-paragraph">${p}</p>`)
      .join('');

    calloutTitleEl.textContent = landmark.highlightTitle;
    calloutTextEl.textContent = landmark.highlightText;

    for (const btn of tabButtons) {
      const isActive = btn.dataset.poiTab === landmark.id;
      btn.classList.toggle('is-active', isActive);
      btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
    }

    updateModalDistanceReadout(true);
    scrollEl.scrollTop = 0;
    modalEl.scrollTop = 0;
  }

  function syncPromptVisibility() {
    const show = activePointId !== null && !modalOpen;
    if (activePointId !== null) {
      promptTitleEl.textContent = _activePoint.title;
      promptEl.setAttribute('aria-label', `Informazioa ikusi · ${_activePoint.title}`);
    }
    promptEl.classList.toggle('is-visible', show);
    promptEl.setAttribute('aria-hidden', show ? 'false' : 'true');
  }

  function openById(id) {
    if (disposed) return false;
    const landmark = getLandmarkById(id);
    if (!landmark) return false;

    const wasOpen = modalOpen;
    renderModalContent(landmark);
    modalOpen = true;
    backdropEl.classList.add('is-open');
    backdropEl.setAttribute('aria-hidden', 'false');
    syncPromptVisibility();

    // Release pointer lock cleanly so user can read and interact with tabs/buttons
    try {
      if (document.pointerLockElement && typeof document.exitPointerLock === 'function') {
        document.exitPointerLock();
      }
    } catch {
      // Ignore pointer lock exit errors in restricted environments
    }

    if (!wasOpen && typeof onOpenChange === 'function') {
      onOpenChange(true);
    }
    return true;
  }

  function openActivePoint() {
    if (disposed || activePointId === null) return false;
    return openById(activePointId);
  }

  function closeModal() {
    if (disposed || !modalOpen) return;
    modalOpen = false;
    backdropEl.classList.remove('is-open');
    backdropEl.setAttribute('aria-hidden', 'true');
    syncPromptVisibility();

    if (typeof onOpenChange === 'function') {
      onOpenChange(false);
    }
  }

  // =========================================================
  // 4. EVENT LISTENERS (MOUSE / TOUCH / KEYBOARD)
  // =========================================================
  promptEl.addEventListener('click', (e) => {
    e.stopPropagation();
    promptEl.blur();
    openActivePoint();
  });

  for (const btn of tabButtons) {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const targetId = btn.dataset.poiTab;
      if (targetId) {
        openById(targetId);
      }
    });
  }

  closeIconBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    closeIconBtn.blur();
    closeModal();
  });

  closeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    closeBtn.blur();
    closeModal();
  });

  backdropEl.addEventListener('click', (e) => {
    if (e.target === backdropEl) {
      closeModal();
    }
  });

  const onKeyDown = (e) => {
    if (disposed || e.repeat || isEditableTarget(e.target)) return;

    if (e.code === 'KeyE') {
      if (modalOpen) {
        e.preventDefault();
        e.stopPropagation();
        closeModal();
      } else if (activePointId !== null) {
        e.preventDefault();
        e.stopPropagation();
        openActivePoint();
      }
      return;
    }

    if (e.key === 'Escape' && modalOpen) {
      e.preventDefault();
      e.stopPropagation();
      closeModal();
    }
  };

  window.addEventListener('keydown', onKeyDown, true);

  // Render default landmark content once so DOM is populated
  renderModalContent(LANDMARKS[0]);

  // =========================================================
  // 5. PER-FRAME UPDATE & TIME-OF-DAY ADAPTATION (ZERO-ALLOC)
  // =========================================================
  function setTimeOfDay(mode) {
    if (TIME_PROFILES[mode]) {
      timeMode = mode;
    }
  }

  function update(dt, playerState) {
    if (disposed) return;

    const safeDt = Number.isFinite(dt) ? Math.min(Math.max(dt, 0), 0.1) : 0.016;
    elapsed += safeDt;

    const profile = TIME_PROFILES[timeMode] || TIME_PROFILES.day;

    const hasPlayer =
      playerState !== null &&
      playerState !== undefined &&
      Number.isFinite(playerState.x) &&
      Number.isFinite(playerState.z);

    if (hasPlayer) {
      _lastPlayerPos.x = playerState.x;
      _lastPlayerPos.y = Number.isFinite(playerState.y) ? playerState.y : 0;
      _lastPlayerPos.z = playerState.z;
      hasLastPlayerPos = true;
    }

    let foundNearest = false;
    _nearestTmp.id = null;
    _nearestTmp.distance = Infinity;

    for (let i = 0; i < beacons.length; i += 1) {
      const b = beacons[i];
      const lm = b.landmark;

      let dist = Infinity;
      if (hasPlayer) {
        const dx = playerState.x - lm.position[0];
        const dz = playerState.z - lm.position[2];
        dist = Math.hypot(dx, dz);
      }
      b.lastDistance = dist;

      const inRange = dist <= lm.triggerRadius;
      if (inRange && dist < _nearestTmp.distance) {
        foundNearest = true;
        _nearestTmp.id = lm.id;
        _nearestTmp.title = lm.title;
        _nearestTmp.shortTitle = lm.shortTitle;
        _nearestTmp.color = lm.color;
        _nearestTmp.distance = dist;
      }

      // Throttle distant marker animation updates to ~30 Hz when > 14m away
      let stepDt = safeDt;
      if (dist > 14) {
        b.farAccum += safeDt;
        if (b.farAccum < 0.033) {
          continue;
        }
        stepDt = b.farAccum;
        b.farAccum = 0;
      } else {
        b.farAccum = 0;
      }

      // Smooth proximity engagement (0 -> 1)
      const targetBlend = inRange ? 1 : 0;
      const lerpAlpha = 1 - Math.exp(-6.5 * stepDt);
      b.proximityBlend += (targetBlend - b.proximityBlend) * lerpAlpha;
      const prox = b.proximityBlend;

      // Calm architectural vertical float (±0.036 m)
      const bob = Math.sin(elapsed * 1.15 + b.phaseOffset) * 0.036;
      b.floatGroup.position.y = b.baseFloatY + bob + prox * 0.04;

      // Measured mechanical compass rotation
      b.outerCompass.rotation.y += stepDt * (0.36 + prox * 0.32);
      b.innerCompass.rotation.y -= stepDt * (0.28 + prox * 0.24);
      b.stonePin.rotation.y += stepDt * (0.22 + prox * 0.18);

      const medallionScale = 1 + prox * 0.08;
      b.floatGroup.scale.setScalar(medallionScale);

      // Gentle breathing pavement brass inlay ring on visitor approach
      const breath = Math.sin(elapsed * 1.35 + b.phaseOffset) * 0.012;
      const ringScale = 1 + prox * 0.085 + breath * (0.35 + prox * 0.65);
      b.groundRing.scale.setScalar(ringScale);
      b.innerRing.scale.setScalar(1 + prox * 0.05);

      // Restrained time-of-day + proximity material calibration (zero radioactive glow)
      b.materials.groundRingMat.opacity = Math.min(0.98, profile.ringOpacity + prox * 0.12);
      b.materials.innerRingMat.opacity = Math.min(0.75, profile.innerRingOpacity + prox * 0.16);
      b.materials.groundRingMat.emissiveIntensity = profile.ringEmissive + prox * 0.08;
      b.materials.innerRingMat.emissiveIntensity = profile.ringEmissive + prox * 0.06;

      b.materials.brassMat.emissiveIntensity = profile.brassEmissive + prox * 0.08;
      b.materials.innerCompassMat.emissiveIntensity = profile.brassEmissive + prox * 0.08;
      b.materials.stonePinMat.emissiveIntensity = profile.stoneEmissive + prox * 0.08;
      b.materials.stemMat.opacity = Math.min(0.92, profile.stemOpacity + prox * 0.1);
      b.materials.stemMat.emissiveIntensity = profile.brassEmissive * 0.7;

      // Editorial label plate glides gently and enlarges slightly when near
      b.badgeSprite.position.y = b.baseBadgeY + bob * 0.65 + prox * 0.055;
      const badgeScale = 1 + prox * 0.09;
      b.badgeSprite.scale.set(
        b.baseBadgeWidth * badgeScale,
        b.baseBadgeHeight * badgeScale,
        1
      );
      b.materials.badgeMat.opacity = Math.min(1, profile.badgeOpacity + prox * 0.06);
    }

    // Track proximity state change without per-frame object allocation
    const prevId = activePointId;
    const nextId = foundNearest ? _nearestTmp.id : null;

    if (foundNearest) {
      _activePoint.id = _nearestTmp.id;
      _activePoint.title = _nearestTmp.title;
      _activePoint.shortTitle = _nearestTmp.shortTitle;
      _activePoint.color = _nearestTmp.color;
      _activePoint.distance = _nearestTmp.distance;
      activePointId = nextId;
    } else {
      activePointId = null;
    }

    if (prevId !== nextId) {
      syncPromptVisibility();
      if (typeof onProximityChange === 'function') {
        onProximityChange(activePointId !== null ? { ..._activePoint } : null);
      }
    }

    if (modalOpen) {
      updateModalDistanceReadout(false);
    }
  }

  function getActivePoint() {
    return activePointId !== null ? { ..._activePoint } : null;
  }

  function isModalOpen() {
    return modalOpen;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;

    window.removeEventListener('keydown', onKeyDown, true);

    for (const b of beacons) {
      b.dispose();
    }
    scene.remove(beaconsRoot);

    if (uiRoot.parentNode) {
      uiRoot.parentNode.removeChild(uiRoot);
    }

    activePointId = null;
    modalOpen = false;
  }

  let hidden = false;
  function setHidden(flag) {
    hidden = Boolean(flag);
    beaconsRoot.visible = !hidden;
    if (hidden) {
      closeModal();
      uiRoot.style.display = 'none';
    } else {
      uiRoot.style.display = '';
    }
  }

  return {
    update,
    getActivePoint,
    isModalOpen,
    openActivePoint,
    openById,
    closeModal,
    setTimeOfDay,
    setHidden,
    dispose,
  };
}
