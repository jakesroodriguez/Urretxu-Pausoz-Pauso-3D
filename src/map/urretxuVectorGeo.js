/**
 * Urretxuko udal-mugaren benetako geometria bektoriala (OpenStreetMap)
 * eta auzoen/guneen zatiketa editorial garbia (SVG viewBox 0 0 600 680).
 */

export const URRETXU_SVG_VIEWBOX = { width: 600, height: 680 };

export const URRETXU_OUTLINE_PATH = "M 66.6 447.3 L 70.3 482.1 L 132.2 488.1 L 136.3 496.6 L 151.1 509.4 L 184.7 517.7 L 241.5 550.9 L 275.8 599.6 L 292.3 606.4 L 336.3 632.5 L 361.5 641.7 L 378.2 644.0 L 383.6 633.9 L 396.8 582.9 L 394.1 563.2 L 403.5 550.9 L 425.9 482.7 L 449.3 460.8 L 466.3 458.2 L 482.5 451.9 L 494.7 436.8 L 508.6 428.6 L 533.4 383.7 L 533.1 365.6 L 529.1 361.5 L 512.5 356.2 L 503.0 332.2 L 480.4 312.5 L 473.9 296.5 L 462.9 283.2 L 469.5 263.7 L 466.2 248.1 L 470.6 243.5 L 485.5 209.0 L 483.2 203.0 L 468.6 197.3 L 463.8 190.9 L 476.9 160.1 L 474.1 137.3 L 450.0 132.7 L 433.4 133.5 L 428.1 119.6 L 416.0 109.3 L 402.7 90.0 L 396.9 67.3 L 389.7 54.8 L 384.3 50.7 L 380.0 49.3 L 374.8 53.9 L 365.1 82.0 L 356.3 83.4 L 349.9 77.0 L 347.1 47.5 L 307.7 36.0 L 293.4 39.1 L 289.9 43.3 L 282.4 73.5 L 275.9 87.8 L 268.1 90.3 L 247.5 78.3 L 227.9 79.4 L 217.9 74.7 L 185.7 104.1 L 110.2 153.6 L 110.3 222.0 L 131.4 237.0 L 148.6 261.3 L 120.7 280.6 L 71.1 421.2 Z";

export const IPARRAGIRRE_PLAZA_POINT = { x: 510.0, y: 391.1 };
export const PAGOETA_PLAZA_POINT = { x: 185.3, y: 398.8 };
export const SANTA_BARBARA_POINT = { x: 375.4, y: 331.6 };
export const GERNIKAKO_ARBOLA_POINT = { x: 467.4, y: 286.3 };

export const URRETXU_GPS_CENTER = { lat: 43.0928, lon: -2.3182, zoom: 15.6 };

export const URRETXU_GPS_POINTS = {
  urretxu:                  { lat: 43.09280, lon: -2.31820, zoom: 15.60 },
  'iparragirre-plaza':      { lat: 43.09152, lon: -2.31492, zoom: 17.60 },
  'gernikako-arbola-plaza': { lat: 43.09196, lon: -2.31438, zoom: 17.60 },
  'pagoeta-plaza':          { lat: 43.09128, lon: -2.32105, zoom: 17.50 },
  'santa-barbara':          { lat: 43.09565, lon: -2.32380, zoom: 16.80 },
  iparragirre:              { lat: 43.09152, lon: -2.31492, zoom: 17.20 },
  labeaga:                  { lat: 43.09196, lon: -2.31438, zoom: 17.20 },
  pagoeta:                  { lat: 43.09128, lon: -2.32105, zoom: 17.20 },
  irimo:                    { lat: 43.10350, lon: -2.33400, zoom: 15.00 },
  elizalde:                 { lat: 43.09400, lon: -2.31650, zoom: 16.40 },
};

export const URRETXU_REGIONS = [
  {
    "id": "iparragirre",
    "name": "Iparragirre Plaza",
    "cx": 507.8,
    "cy": 392.1,
    "fill": "#8A6943",
    "d": "M 444.4 355.7 L 600.0 296.3 L 600.0 541.6 L 407.9 435.6 Z"
  },
  {
    "id": "labeaga",
    "name": "Labeaga",
    "cx": 467.4,
    "cy": 286.3,
    "fill": "#A18661",
    "d": "M 444.4 355.7 L 392.9 251.1 L 600.0 121.5 L 600.0 296.3 Z"
  },
  {
    "id": "elizalde",
    "name": "Elizalde",
    "cx": 393.8,
    "cy": 168.7,
    "fill": "#B9A282",
    "d": "M 392.9 251.1 L 307.7 241.5 L 302.1 180.5 L 495.6 0.0 L 600.0 0.0 L 600.0 121.5 Z"
  },
  {
    "id": "santa-barbara",
    "name": "Santa Bárbara",
    "cx": 375.4,
    "cy": 331.6,
    "fill": "#AE9573",
    "d": "M 444.4 355.7 L 407.9 435.6 L 360.5 446.6 L 299.2 418.6 L 256.9 299.0 L 307.7 241.5 L 392.9 251.1 Z"
  },
  {
    "id": "irimo",
    "name": "Irimo",
    "cx": 209.8,
    "cy": 185.5,
    "fill": "#DFD6C5",
    "d": "M 302.1 180.5 L 307.7 241.5 L 256.9 299.0 L 0.0 269.5 L 0.0 0.0 L 145.7 0.0 Z"
  },
  {
    "id": "pagoeta",
    "name": "Pagoeta",
    "cx": 185.3,
    "cy": 398.8,
    "fill": "#D1C4AD",
    "d": "M 0.0 637.1 L 0.0 269.5 L 256.9 299.0 L 299.2 418.6 Z"
  },
  {
    "id": "mendebaldea",
    "name": "Aizpurutxo",
    "cx": 283.4,
    "cy": 533.2,
    "fill": "#C9B89D",
    "d": "M 343.7 680.0 L 0.0 680.0 L 0.0 637.1 L 299.2 418.6 L 360.5 446.6 Z"
  },
  {
    "id": "hegoaldea",
    "name": "Hegoaldea",
    "cx": 424.4,
    "cy": 543.3,
    "fill": "#C1AE90",
    "d": "M 407.9 435.6 L 600.0 541.6 L 600.0 680.0 L 343.7 680.0 L 360.5 446.6 Z"
  },
  {
    "id": "iparraldea",
    "name": "Iparraldea",
    "cx": 320.2,
    "cy": 89.8,
    "fill": "#D7CCB8",
    "d": "M 145.7 0.0 L 495.6 0.0 L 302.1 180.5 Z"
  }
];
