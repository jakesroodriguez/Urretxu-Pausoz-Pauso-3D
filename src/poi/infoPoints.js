import * as THREE from 'three';
import { isMobileDevice } from '../utils/device.js';
import '../ui/tokens.css';
import './infoPoints.css';

const SCENE_FOOTER_LABELS = {
  'iparragirre-plaza': 'Urretxu · Iparragirre Plaza',
  'pagoeta-plaza': 'Urretxu · Pagoeta Plaza',
  'gernikako-arbola-plaza': 'Urretxu · Gernikako Arbola Plaza',
};

const LANDMARKS_BY_SCENE = {
  'iparragirre-plaza': [
    {
      id: 'monumento',
      index: '01',
      title: 'Iparragirreren Monumentua',
      shortTitle: 'Iparragirre',
      tabLabel: 'Iparragirre',
      eyebrow: 'Kultura Ondarea · Urretxu',
      subtitle: 'José María Iparragirre Balerdi euskal bardoaren omenezko estatua',
      position: [-1.2, 1.55, -1.65],
      groundY: 0.0,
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
      groundY: 0.0,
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
      groundY: 0.0,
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
  ],
  'pagoeta-plaza': [
    {
      id: 'pagoeta-gunea',
      index: '01',
      title: 'Pagoeta Gunea',
      shortTitle: 'Pagoeta Gunea',
      tabLabel: 'Pagoeta Gunea',
      eyebrow: 'Kultura eta Ondarea · Urretxu',
      subtitle: 'Pasiotarren eliza zaharretik komunitatearentzako kultur gune berritura',
      position: [0.0, 1.55, 3.2],
      groundY: 0.0,
      triggerRadius: 5.8,
      color: '#c8553d',
      facts: [
        { label: 'Eraikina', value: 'Pasiotarren eliza' },
        { label: 'Funtzioa', value: 'Kultur eta gizarte gunea' },
        { label: 'Kanpandorrea', value: '~28 m' },
      ],
      paragraphs: [
        'Pagoeta plazako irudi adierazgarriena Pasiotarren eliza eta komentu zaharrak osatzen duen multzo monumentala da. Bere dorre garaia, horma-bular sendoak eta fatxadako beirate bertikalak Urretxuko auzo honetako erreferentzia bisual nagusia dira.',
        'Gaur egun Pagoeta Gunea izenarekin bizitza berria hartu du eraikinak, kultura-jarduerak, topaketak eta auzotarrentzako ekimen komunitarioak hartzen dituen elkargune ireki gisa.',
      ],
      highlightTitle: 'Arkitektura-ezaugarria',
      highlightText:
        'Sarrera-atariaren gainean ageri diren hiru bao zorrotzek, harlanduzko dorre oktagonalak eta gurutzeak silueta berezia ematen diote plazari.',
      emblem: 'iglesia',
    },
    {
      id: 'ikastola',
      index: '02',
      title: 'Urretxu-Zumarraga Ikastola',
      shortTitle: 'Ikastola',
      tabLabel: 'Ikastola',
      eyebrow: 'Euskal Hezkuntza · Urretxu',
      subtitle: 'Urretxu eta Zumarragako euskal hezkuntzaren eta komunitatearen egoitza historikoa',
      position: [-14.2, 1.55, -4.2],
      groundY: 0.0,
      triggerRadius: 6.0,
      color: '#c23b75',
      facts: [
        { label: 'Sorrera', value: '1966' },
        { label: 'Izaera', value: 'Kooperatiba · Ikastola' },
        { label: 'Eremua', value: 'Urretxu - Zumarraga' },
      ],
      paragraphs: [
        'Mendebaldeko hegalean Urretxu-Zumarraga Ikastolaren eraikina eta bere harrizko harmailadia daude kokatuta. Belaunaldiz belaunaldi, Urola Garaiko ikasle eta familien eguneroko bizitzaren eta euskarazko irakaskuntzaren motorra izan da.',
        'Plazara ematen duen terrazak eta errotulu nagusiak ikastetxearen eta auzoko zabalgune irekiaren arteko lotura zuzena sortzen dute eskola-orduetan zein jai-egunetan.',
      ],
      highlightTitle: 'Komunitate-lotura',
      highlightText:
        'Herritarren auzolanean sortua eta euskal kulturan errotua, gaur egun ere Pagoeta plazako mugimendu eta bizitasunaren zutabe nagusietako bat da.',
      emblem: 'ikastola',
    },
    {
      id: 'aspace-murala',
      index: '03',
      title: 'ASPACE & UDA TXO Murala',
      shortTitle: 'ASPACE & Murala',
      tabLabel: 'ASPACE',
      eyebrow: 'Inklusioa eta Artea · Urretxu',
      subtitle: 'ASPACE Gipuzkoa egoitza eta 2025eko «UDA TXO» horma-irudi komunitarioa',
      position: [18.2, 1.55, -2.5],
      groundY: 0.0,
      triggerRadius: 6.2,
      color: '#de4e3d',
      facts: [
        { label: 'Zentroa', value: 'ASPACE Gipuzkoa' },
        { label: 'Horma-irudia', value: 'UDA TXO · 2025' },
        { label: 'Kokapena', value: 'Ekialdeko hegala' },
      ],
      paragraphs: [
        'Plazaren ekialdean ASPACE Gipuzkoaren egoitza dago, garun-paralisia duten pertsonen eta haien familien arreta, autonomia eta gizarteratzea sustatzen duen erakunde erreferentea eskualdean.',
        'Bere ondoan luzatzen den horman «UDA TXO 2025» mural koloretsua nabarmentzen da: arte urbanoa, inklusioa eta auzoaren identitate partekatua uztartzen dituen artelan bizia.',
      ],
      highlightTitle: 'Muralaren esanahia',
      highlightText:
        'Kolore biziek eta trazu irekiek aniztasunaren ospakizuna eta auzokideen arteko elkarbizitza beroa islatzen dituzte plazako pasealeku osoan zehar.',
      emblem: 'mural',
    },
  ],
  'gernikako-arbola-plaza': [
    {
      id: 'gernikako-gradas',
      index: '01',
      title: 'Harmailadia & Igogailua',
      shortTitle: 'Harmailadia',
      tabLabel: 'Harmailadia',
      eyebrow: 'Hirigintza eta Topagunea · Urretxu',
      subtitle: 'Bederatzi mailako harmailadia, igogailu panoramikoa eta Labeagako lotura',
      position: [-2.2, 1.55, -1.2],
      groundY: 0.0,
      triggerRadius: 5.8,
      color: '#c6a474',
      facts: [
        { label: 'Mailak', value: '9 harmaila' },
        { label: 'Lotura', value: 'Labeaga kalea' },
        { label: 'Irisgarritasuna', value: 'Igogailu panoramikoa' },
      ],
      paragraphs: [
        'Bederatzi mailako harmailadi zabalak Gernikako Arbola plaza beheko zabalgunetik Labeaga kaleko goiko pasealekuarekin lotzen du. Urte osoan zehar herritarrentzako topagune, esertoki eta agertoki naturala da kontzertu, jaialdi eta ekitaldietan.',
        'Alboan altxatzen den beirazko igogailu panoramikoak bi mailen arteko irisgarritasun unibertsala bermatzen du, neguan gabonetako argiztapenarekin eta argizko zuhaitzarekin giro berezia sortuz.',
      ],
      highlightTitle: 'Hirigintza-diseinua',
      highlightText:
        'Granitozko bastioi-hegalak, zurezko harmaila jarraituek eta beirazko barandak plaza ireki baina babestua osatzen dute herriaren bihotzean.',
      emblem: 'gradas',
    },
    {
      id: 'gernikako-soportales',
      index: '02',
      title: 'Arkupeak & Eroski City',
      shortTitle: 'Arkupeak',
      tabLabel: 'Arkupeak',
      eyebrow: 'Tokiko Merkataritza · Urretxu',
      subtitle: 'Bost arkupeetako saltokiak (Polita, MIA, Euskal Ogia, Farmazia) eta Eroski City',
      position: [-6.8, 1.55, 8.8],
      groundY: 0.0,
      triggerRadius: 6.0,
      color: '#c8553d',
      facts: [
        { label: 'Arkupeak', value: '5 arku komertzial' },
        { label: 'Saltokiak', value: 'Polita, MIA, Euskal Ogia, Farmazia' },
        { label: 'Supermerkatua', value: 'Eroski City' },
      ],
      paragraphs: [
        'Plazaren hegoaldeko eta mendebaldeko fronteek Urretxuko merkataritza-ehun biziena biltzen dute: bost arkupeetan kokatutako Polita, MIA, Euskal Ogia eta Farmazia, baita Eroski City supermerkatua ere.',
        'Arkupe estaliek egun euritsuetan ere kale-bizitza, erosketak eta kafetegietako solasaldiak mantentzeko aukera paregabea eskaintzen diete bizilagunei.',
      ],
      highlightTitle: 'Bizitza komertziala',
      highlightText:
        'Betiko dendek, okindegiko terrazak eta fatxadako adreilu gorrixkak auzo-giro hurbila eta etxekoa ematen diote Gernikako Arbola plazari.',
      emblem: 'ayuntamiento',
    },
    {
      id: 'gernikako-ikurrina',
      index: '03',
      title: 'Ikurriña & Lorategia',
      shortTitle: 'Ikurriña',
      tabLabel: 'Ikurriña',
      eyebrow: 'Ikurra eta Atsedengunea · Urretxu',
      subtitle: 'Iparragirreren «Gernikako Arbola» ereserkiari izena zor dion plaza eta bere Ikurriña',
      position: [14.8, 1.55, 0.4],
      groundY: 0.0,
      triggerRadius: 6.2,
      color: '#2e8b57',
      facts: [
        { label: 'Izena', value: 'Gernikako Arbola' },
        { label: 'Ikurra', value: 'Masta eta Ikurriña' },
        { label: 'Eremua', value: 'Lorategia & bankua' },
      ],
      paragraphs: [
        'Plazaren izenak José María Iparragirre urretxuarraren ereserki ospetsuenari egiten dio ohore. Ekialdeko lorategiaren ertzean altxatzen den masta garaiak Ikurriña darama haizean, plazaren irudi ezagunenetako bat osatuz.',
        'Zuhaitz topiarioen, eserlekuaren eta beirazko eskaileraren ondoan, gune lasai honek ikuspegi zabala eskaintzen du plaza osoaren eta inguruko fatxaden gainetik.',
      ],
      highlightTitle: 'Memoriaren ikurra',
      highlightText:
        'Eguneroko pasealekuak eta herriko ospakizun nagusiak elkartzen dira hemen, Iparragirreren ondare musikalaren oroimen biziarekin bat eginez.',
      emblem: 'ikurrina',
    },
  ],
};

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
  ikastola: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 9.5 12 5l9.5 4.5L12 14 2.5 9.5Z"/><path d="M6.5 11.4v4.8c0 1.6 2.5 2.8 5.5 2.8s5.5-1.2 5.5-2.8v-4.8"/><path d="M20 10.5v5.5"/></svg>`,
  mural: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4.5" width="18" height="15" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="m21 15.5-4.5-4.5L7 19.5"/><path d="m3 16 3.5-3 3 3"/></svg>`,
  gradas: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 19h4v-3.5h4V12h4V8.5h4V5h2"/><path d="M3 19h18"/><path d="M18.5 19v-7.5"/></svg>`,
  ikurrina: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 3.5v17"/><rect x="5" y="4.5" width="14" height="9" rx="1"/><path d="M12 4.5v9M5 9h14"/><path d="m5 4.5 14 9M19 4.5 5 13.5"/></svg>`,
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
  root.position.set(landmark.position[0], landmark.groundY ?? 0, landmark.position[2]);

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
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );
  const groundRing = new THREE.Mesh(groundRingGeo, groundRingMat);
  groundRing.position.y = 0.045;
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
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );
  const innerRing = new THREE.Mesh(innerRingGeo, innerRingMat);
  innerRing.position.y = 0.042;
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
  root.userData.__skipGtao = true;
  root.traverse((child) => {
    child.userData.__skipGtao = true;
  });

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
  let hidden = false;
  let activeSceneId = 'iparragirre-plaza';
  let activeLandmarks = LANDMARKS_BY_SCENE[activeSceneId] || [];
  let currentModalId = activeLandmarks[0]?.id || null;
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

  const beaconsByScene = new Map();
  let beacons = [];

  function ensureSceneBeacons(sceneId) {
    if (beaconsByScene.has(sceneId)) return beaconsByScene.get(sceneId);
    const list = LANDMARKS_BY_SCENE[sceneId];
    if (!Array.isArray(list) || list.length === 0) return null;

    const sceneGroup = new THREE.Group();
    sceneGroup.name = `poi-beacons-${sceneId}`;
    sceneGroup.userData.noCollision = true;

    const created = list.map((lm, idx) => {
      const marker = buildArchitecturalMarker3D(lm, idx * 2.1, isMobile);
      sceneGroup.add(marker.root);
      return marker;
    });

    markNoCollision(sceneGroup);
    beaconsRoot.add(sceneGroup);

    const entry = { group: sceneGroup, beacons: created };
    beaconsByScene.set(sceneId, entry);
    return entry;
  }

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
          <div class="poi-tabs" role="tablist" aria-label="Interesguneak hautatu" data-poi="tabs"></div>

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
  const tabsEl = uiRoot.querySelector('[data-poi="tabs"]');
  let tabButtons = [];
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

  function renderTabs(landmarks) {
    if (!landmarks || landmarks.length === 0) {
      tabsEl.innerHTML = '';
      tabButtons = [];
      return;
    }
    tabsEl.innerHTML = landmarks
      .map(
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
      )
      .join('');
    tabButtons = Array.from(tabsEl.querySelectorAll('[data-poi-tab]'));
  }

  // Prevent canvas click/drag/pointer-lock propagation (with passive wheel & touchstart)
  stopInteractionEvents(promptEl);
  stopInteractionEvents(backdropEl);
  stopInteractionEvents(modalEl);

  // =========================================================
  // 3. UI RENDERING & STATE SYNCHRONIZATION
  // =========================================================
  function getLandmarkById(id) {
    for (let i = 0; i < activeLandmarks.length; i += 1) {
      if (activeLandmarks[i].id === id) return activeLandmarks[i];
    }
    return null;
  }

  function updateModalDistanceReadout(force = false) {
    if (!modalOpen && !force) return;
    const lm = getLandmarkById(currentModalId);
    if (!lm) return;

    let nextNear = false;
    let nextLabel = SCENE_FOOTER_LABELS[activeSceneId] || 'Urretxu';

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

  tabsEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-poi-tab]');
    if (!btn) return;
    e.stopPropagation();
    const targetId = btn.dataset.poiTab;
    if (targetId) {
      openById(targetId);
    }
  });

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
      } else if (!hidden && beacons.length > 0 && activePointId !== null) {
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

  function setLocationPreset(sceneId) {
    if (modalOpen) {
      closeModal();
    }
    if (activePointId !== null) {
      activePointId = null;
      syncPromptVisibility();
      if (typeof onProximityChange === 'function') {
        onProximityChange(null);
      }
    }

    activeSceneId = sceneId || 'iparragirre-plaza';
    for (const entry of beaconsByScene.values()) {
      entry.group.visible = false;
    }

    const list = LANDMARKS_BY_SCENE[activeSceneId];
    if (Array.isArray(list) && list.length > 0) {
      activeLandmarks = list;
      const entry = ensureSceneBeacons(activeSceneId);
      entry.group.visible = true;
      beacons = entry.beacons;
      renderTabs(activeLandmarks);
      renderModalContent(activeLandmarks[0]);
    } else {
      activeLandmarks = [];
      beacons = [];
      renderTabs([]);
    }

    beaconsRoot.visible = !hidden && beacons.length > 0;
    uiRoot.style.display = hidden || beacons.length === 0 ? 'none' : '';
  }

  setLocationPreset('iparragirre-plaza');

  // =========================================================
  // 5. PER-FRAME UPDATE & TIME-OF-DAY ADAPTATION (ZERO-ALLOC)
  // =========================================================
  function setTimeOfDay(mode) {
    if (TIME_PROFILES[mode]) {
      timeMode = mode;
    }
  }

  function update(dt, playerState) {
    if (disposed || hidden || beacons.length === 0) return;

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
      let verticalOk = true;
      if (hasPlayer) {
        const dx = playerState.x - lm.position[0];
        const dz = playerState.z - lm.position[2];
        dist = Math.hypot(dx, dz);
        if (Number.isFinite(playerState.y)) {
          verticalOk = Math.abs(playerState.y - (lm.groundY ?? 0)) < 3.4;
        }
      }
      b.lastDistance = dist;

      const inRange = dist <= lm.triggerRadius && verticalOk;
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

    for (const entry of beaconsByScene.values()) {
      for (const b of entry.beacons) {
        b.dispose();
      }
    }
    beaconsByScene.clear();
    beacons = [];
    scene.remove(beaconsRoot);

    if (uiRoot.parentNode) {
      uiRoot.parentNode.removeChild(uiRoot);
    }

    activePointId = null;
    modalOpen = false;
  }

  function setHidden(flag) {
    hidden = Boolean(flag);
    beaconsRoot.visible = !hidden && beacons.length > 0;
    if (hidden) {
      closeModal();
      if (activePointId !== null) {
        activePointId = null;
        syncPromptVisibility();
        if (typeof onProximityChange === 'function') {
          onProximityChange(null);
        }
      }
      uiRoot.style.display = 'none';
    } else {
      uiRoot.style.display = beacons.length > 0 ? '' : 'none';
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
    setLocationPreset,
    setHidden,
    dispose,
  };
}
