/**
 * Urretxuko Mapa Editorial Minimalista — Guneen datu-katalogoa eta metrikak.
 * Etorkizuneko 3D kokapenak gehitzeko egitura modularra.
 */

export const URRETXU_OVERVIEW = {
  id: 'urretxu',
  navLabel: 'URRETXU',
  title: 'URRETXU',
  description:
    'Urola Garaiko udalerri historikoa, Gipuzkoako bihotzean. Irimo mendiaren magalean kokatua, bere alde zaharrak San Martin eliza, Udaletxea eta Iparragirre plaza biltzen ditu.',
  stats: [
    { value: '6 812', label: 'biztanle · Gipuzkoa, Euskal Herria' },
    { value: '7,71 km²', label: 'udalerriaren azalera osoa' },
    { value: '896 m', label: 'Irimo mendiaren garaiera maximoa' },
  ],
};

/**
 * @typedef {Object} UrretxuPin
 * @property {string} id
 * @property {string} regionId
 * @property {string} navLabel
 * @property {string} name
 * @property {string} shortLabel
 * @property {string} description
 * @property {boolean} available
 * @property {string} sceneId
 * @property {{ value: string, label: string }[]} stats
 */

/** @type {UrretxuPin[]} */
export const URRETXU_PINS = [
  {
    id: 'iparragirre-plaza',
    regionId: 'iparragirre',
    navLabel: 'IPARRAGIRRE',
    name: 'IPARRAGIRRE PLAZA',
    shortLabel: 'IPARRAGIRRE PLAZA',
    description:
      'Urretxuko erdigune historikoa: San Martin de Tours eliza, Udaletxea, iturri monumentala eta Joxe Mari Iparragirreren estatua, 3D ibilaldi osoan esploratzeko prest.',
    available: true,
    sceneId: 'iparragirre-plaza',
    stats: [
      { value: '1890', label: 'Iparragirreren estatua inauguratu zen urtea' },
      { value: 'XVI. m.', label: 'San Martin de Tours elizaren jatorria' },
      { value: '3D · 1:1', label: 'plaza osoa esploratzeko erabilgarri' },
    ],
  },
  {
    id: 'pagoeta-plaza',
    regionId: 'pagoeta',
    navLabel: 'PAGOETA',
    name: 'PAGOETA PLAZA',
    shortLabel: 'PAGOETA PLAZA',
    description:
      'Pagoeta Gunea (Pasiotarren eliza zaharra), ASPACE egoitza, Urretxu-Zumarraga Ikastola eta UDA TXO 2025 murala biltzen dituen plaza, 3D ibilaldi osoan esploratzeko prest.',
    available: true,
    sceneId: 'pagoeta-plaza',
    stats: [
      { value: '3 gune', label: 'Pagoeta Gunea, ASPACE eta Ikastola' },
      { value: 'UDA TXO', label: '2025eko komunitate-murala horman' },
      { value: '3D · 1:1', label: 'plaza osoa esploratzeko erabilgarri' },
    ],
  },
  {
    id: 'santa-barbara',
    regionId: 'santa-barbara',
    navLabel: 'SANTA BÁRBARA',
    name: 'SANTA BÁRBARA',
    shortLabel: 'SANTA BÁRBARA',
    description:
      'Santa Barbara baseliza historikoa, merendalekua parrillarekin, haur-parke berritua, 22 m-ko tirolina eta 5 metroko eserleku erraldoia, 3D ibilaldi osoan esploratzeko prest.',
    available: true,
    sceneId: 'santa-barbara',
    stats: [
      { value: '560 m', label: 'baselizaren eta miradorearen garaiera' },
      { value: '5,00 m', label: 'Douglas pinuzko eserleku erraldoia' },
      { value: '3D · 1:1', label: 'baseliza eta eserlekua esploratzeko prest' },
    ],
  },
  {
    id: 'gernikako-arbola-plaza',
    regionId: 'labeaga',
    navLabel: 'GERNIKAKO ARBOLA',
    name: 'GERNIKAKO ARBOLA PLAZA',
    shortLabel: 'GERNIKAKO ARBOLA',
    description:
      'Urretxuko erdigune bizi-bizia: 9 mailako harmailadia, igogailu panoramikoa, Gabonetako zuhaitz erraldoia, Eroski City, arkupeetako dendak (Polita, MIA, Euskal Ogia, Farmazia) eta Ikurriña, 3D ibilaldi osoan esploratzeko prest.',
    available: true,
    sceneId: 'gernikako-arbola-plaza',
    stats: [
      { value: '9 maila', label: 'Labeaga kalera igotzen den harmailadia' },
      { value: '5 arku', label: 'arkupe komertzialak eta Eroski City' },
      { value: '3D · 1:1', label: 'plaza osoa esploratzeko erabilgarri' },
    ],
  },
];

export const URRETXU_SECTOR_DETAILS = {
  iparragirre: {
    id: 'iparragirre',
    navLabel: 'IPARRAGIRRE',
    title: 'IPARRAGIRRE PLAZA',
    description:
      'Urretxuko erdigune historikoa: San Martin de Tours eliza, Udaletxea, iturri monumentala eta Joxe Mari Iparragirreren estatua, 3D ibilaldi osoan esploratzeko prest.',
    pinId: 'iparragirre-plaza',
    stats: [
      { value: '1890', label: 'Iparragirreren estatua inauguratu zen urtea' },
      { value: 'XVI. m.', label: 'San Martin de Tours elizaren jatorria' },
      { value: '3D · 1:1', label: 'plaza osoa esploratzeko erabilgarri' },
    ],
  },
  irimo: {
    id: 'irimo',
    navLabel: 'IRIMO',
    title: 'IRIMO',
    description:
      'Urretxuko mendigune adierazgarriena, ipar-mendebaldeko mugan. Zazpi puntako gailur-lerroak eta gurutzeak haran osoaren ikuspegi panoramikoa eskaintzen dute.',
    pinId: null,
    stats: [
      { value: '896 m', label: 'gailur nagusiaren garaiera itsas mailatik' },
      { value: '7 punta', label: 'Irimoko gailur-lerro tradizionala' },
      { value: 'Laster', label: 'hurrengo 3D kokapenen artean' },
    ],
  },
  'santa-barbara': {
    id: 'santa-barbara',
    navLabel: 'SANTA BÁRBARA',
    title: 'SANTA BÁRBARA',
    description:
      'Santa Barbara baseliza historikoa, merendalekua parrillarekin, haur-parke berritua, 22 m-ko tirolina eta 5 metroko eserleku erraldoia, 3D ibilaldi osoan esploratzeko prest.',
    pinId: 'santa-barbara',
    stats: [
      { value: '560 m', label: 'baselizaren eta miradorearen garaiera' },
      { value: '5,00 m', label: 'Douglas pinuzko eserleku erraldoia' },
      { value: '3D · 1:1', label: 'baseliza eta eserlekua esploratzeko prest' },
    ],
  },
  labeaga: {
    id: 'labeaga',
    navLabel: 'GERNIKAKO ARBOLA',
    title: 'GERNIKAKO ARBOLA PLAZA',
    description:
      'Urretxuko erdigune bizi-bizia: 9 mailako harmailadia, igogailu panoramikoa, Gabonetako zuhaitz erraldoia, Eroski City, arkupeetako dendak (Polita, MIA, Euskal Ogia, Farmazia) eta Ikurriña, 3D ibilaldi osoan esploratzeko prest.',
    pinId: 'gernikako-arbola-plaza',
    stats: [
      { value: '9 maila', label: 'Labeaga kalera igotzen den harmailadia' },
      { value: '5 arku', label: 'arkupe komertzialak eta Eroski City' },
      { value: '3D · 1:1', label: 'plaza osoa esploratzeko erabilgarri' },
    ],
  },
  elizalde: {
    id: 'elizalde',
    navLabel: 'ELIZALDE',
    title: 'ELIZALDE',
    description:
      'San Martin ingurutik gora igotzen den bizitegi-hegala, alde zaharraren eta Santa Bárbararako bidearen arteko trantsizio lasaia.',
    pinId: null,
    stats: [
      { value: '390 m', label: 'auzoaren batez besteko kotan' },
      { value: 'Iparra', label: 'alde zaharrarekiko orientazioa' },
      { value: 'Laster', label: 'hurrengo 3D kokapenen artean' },
    ],
  },
  pagoeta: {
    id: 'pagoeta',
    navLabel: 'PAGOETA',
    title: 'PAGOETA PLAZA',
    description:
      'Pagoeta Gunea (Pasiotarren eliza zaharra), ASPACE egoitza, Urretxu-Zumarraga Ikastola eta UDA TXO 2025 murala biltzen dituen plaza, 3D ibilaldi osoan esploratzeko prest.',
    pinId: 'pagoeta-plaza',
    stats: [
      { value: '3 gune', label: 'Pagoeta Gunea, ASPACE eta Ikastola' },
      { value: 'UDA TXO', label: '2025eko komunitate-murala horman' },
      { value: '3D · 1:1', label: 'plaza osoa esploratzeko erabilgarri' },
    ],
  },
  mendebaldea: {
    id: 'mendebaldea',
    navLabel: 'AIZPURUTXO',
    title: 'AIZPURUTXO',
    description:
      'Hego-mendebaldeko mendi-hegalak eta bide zaharrak, haranaren lasaitasuna eta landa-ondarea babesten duten muino berdeak.',
    pinId: null,
    stats: [
      { value: '510 m', label: 'muinoen batez besteko garaiera' },
      { value: 'Landa', label: 'baserri-eremu eta larre tradizionalak' },
      { value: 'Laster', label: 'hurrengo 3D kokapenen artean' },
    ],
  },
  hegoaldea: {
    id: 'hegoaldea',
    navLabel: 'HEGOALDEA',
    title: 'HEGOALDEA',
    description:
      'Urola haranaren hegoaldeko sarrera eta zelaiak, herriaren eta inguruko mendien arteko lotura naturala.',
    pinId: null,
    stats: [
      { value: '365 m', label: 'haran-sarrerako kotan' },
      { value: 'Hegoa', label: 'udalerriaren hegoaldeko ertza' },
      { value: 'Laster', label: 'hurrengo 3D kokapenen artean' },
    ],
  },
  iparraldea: {
    id: 'iparraldea',
    navLabel: 'IPARRALDEA',
    title: 'IPARRALDEA',
    description:
      'Irimo ekialdeko magalak eta iparraldeko baso-eremuak, ur-erreka txikiz eta mendi-bidez zeharkatutako paisaia.',
    pinId: null,
    stats: [
      { value: '680 m', label: 'iparraldeko gailur-hegalen kotan' },
      { value: 'Iparra', label: 'Irimo mendilerroaren jarraipena' },
      { value: 'Laster', label: 'hurrengo 3D kokapenen artean' },
    ],
  },
};

export const TOP_NAV_ITEMS = ['urretxu', 'iparragirre', 'labeaga', 'pagoeta', 'santa-barbara', 'irimo', 'elizalde'];

export function getAvailablePins() {
  return URRETXU_PINS.filter((pin) => pin.available);
}

export function getPinById(id) {
  return URRETXU_PINS.find((pin) => pin.id === id);
}
