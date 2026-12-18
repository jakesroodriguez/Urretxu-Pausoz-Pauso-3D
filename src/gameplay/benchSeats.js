/**
 * Bench seating anchors for Plaza Iparragirre 3D (Urretxu).
 * Coordinates measured directly from `plaza_completa.blend` in Three.js Y-up space.
 * Supports both freestanding plaza benches and continuous seating along the
 * 16m West Wall wooden bench (`Muro_Oeste_Banco_Madera`).
 */

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

// Freestanding Brussels plaza benches (seatTopZ = 0.45 m, seat center +0.072 m forward of bench origin)
const STATIC_BENCHES = [
  {
    id: 'banco_central_izq',
    label: 'Parterreko bankua',
    seatX: -5.50,
    seatY: 0.45,
    seatZ: -1.08,
    standX: -5.50,
    standZ: -0.34,
    // Facing +Z (south, looking across the sunset plaza & fountain); avatar forward is -Z -> yaw = PI
    faceYaw: Math.PI,
  },
  {
    id: 'banco_central_der',
    label: 'Parterreko bankua',
    seatX: 2.20,
    seatY: 0.45,
    seatZ: -1.08,
    standX: 2.20,
    standZ: -0.34,
    faceYaw: Math.PI,
  },
  {
    id: 'banco_oeste_1',
    label: 'Plazako bankua',
    seatX: -15.13,
    seatY: 0.45,
    seatZ: 6.50,
    standX: -14.32,
    standZ: 6.50,
    // Facing +X (east, looking toward Town Hall & monument); avatar forward is -Z -> yaw = -PI/2
    faceYaw: -Math.PI / 2,
  },
  {
    id: 'banco_oeste_2',
    label: 'Plazako bankua',
    seatX: -15.13,
    seatY: 0.45,
    seatZ: 1.50,
    standX: -14.32,
    standZ: 1.50,
    faceYaw: -Math.PI / 2,
  },
  {
    id: 'banco_oeste_3',
    label: 'Plazako bankua',
    seatX: -15.13,
    seatY: 0.45,
    seatZ: -3.50,
    standX: -14.32,
    standZ: -3.50,
    faceYaw: -Math.PI / 2,
  },
];

// Pagoeta Plaza perimeter benches (Three.js Y-up coords: X=BlenderX, Z=-BlenderY)
const PAGOETA_BENCHES = [
  {
    id: 'pagoeta_banco_1',
    label: 'Pagoetako bankua',
    seatX: -10.50,
    seatY: 0.44,
    seatZ: 14.48,
    standX: -10.50,
    standZ: 13.55,
    // Facing -Z (north toward Church & Ikastola); avatar forward is -Z -> yaw = 0
    faceYaw: 0,
  },
  {
    id: 'pagoeta_banco_2',
    label: 'Pagoetako bankua',
    seatX: 10.50,
    seatY: 0.44,
    seatZ: 14.48,
    standX: 10.50,
    standZ: 13.55,
    faceYaw: 0,
  },
  {
    id: 'pagoeta_banco_3',
    label: 'Pagoetako bankua',
    seatX: 21.72,
    seatY: 0.44,
    seatZ: 8.20,
    standX: 20.85,
    standZ: 8.20,
    // Facing -X (west across Pagoeta esplanade); avatar forward is -Z -> yaw = +PI/2
    faceYaw: Math.PI / 2,
  },
];

// Continuous West Wall wooden bench (`Muro_Oeste_Banco_Madera`: X=[-16.77, -16.32], Z=[-9.20, +6.80])
// Keep seated zones cleanly between freestanding west benches when player approaches the wall bench directly.
const WALL_BENCH = {
  id: 'muro_oeste_banco',
  label: 'Horma nagusiko bankua',
  seatX: -16.42,
  seatY: 0.50,
  zMin: -8.65,
  zMax: 6.15,
  standX: -15.72,
  faceYaw: -Math.PI / 2, // Facing +X toward the sunset plaza & Town Hall
};

// Santa Barbara Giant Bench (5.00 m x 0.87 m, seatTopY = -0.60 + 1.20 = +0.60 m in Three.js Y-up)
// Center in Three.js: (-1.50, -0.60, +25.50), Blender rotZ = -12 deg ->
// Longitudinal axis in Three.js (X, Z): (cos 12°, sin 12°)
// Front facing normal in Three.js (X, Z): (-sin 12°, +cos 12°) -> faceYaw = PI - 12°
const SANTA_BARBARA_GIANT_BENCH = {
  id: 'santa_barbara_banco_gigante',
  label: 'Santa Barbarako eserleku erraldoia',
  centerX: -1.50,
  centerZ: 25.50,
  dirX: Math.cos((12 * Math.PI) / 180),
  dirZ: Math.sin((12 * Math.PI) / 180),
  fwdX: -Math.sin((12 * Math.PI) / 180),
  fwdZ: Math.cos((12 * Math.PI) / 180),
  halfSpan: 2.15, // Comfortable seated span inside the 5.00 m planks
  seatY: 0.60,    // -0.60 m ground + 1.20 m giant seat height
  standY: -0.60,  // Ground level in front of the giant bench
  standOffset: 1.25,
  faceYaw: Math.PI - (12 * Math.PI) / 180,
};

const GERNIKAKO_BENCHES = [
  {
    id: 'gernikako_grada_1',
    label: 'Gernikako Arbola harmaila',
    seatX: 4.0,
    seatY: 0.48,
    seatZ: -3.95,
    standX: 4.0,
    standZ: -2.85,
    faceYaw: Math.PI,
  },
  {
    id: 'gernikako_jardinera_se',
    label: 'Lorategiko eserlekua',
    seatX: 16.0,
    seatY: 0.48,
    seatZ: 5.5,
    standX: 14.8,
    standZ: 5.5,
    faceYaw: Math.PI / 2,
  },
  {
    id: 'gernikako_banco_este_1',
    label: 'Lorategi ondoko bankua (Hegoa)',
    seatX: 14.15,
    seatY: 0.47,
    seatZ: 4.8,
    standX: 13.05,
    standZ: 4.8,
    faceYaw: Math.PI / 2,
  },
  {
    id: 'gernikako_banco_este_2',
    label: 'Lorategi ondoko bankua (Iparra)',
    seatX: 14.15,
    seatY: 0.47,
    seatZ: -0.2,
    standX: 13.05,
    standZ: -0.2,
    faceYaw: Math.PI / 2,
  },
];

const _bestSeat = {
  id: '',
  label: '',
  seatX: 0,
  seatY: 0,
  seatZ: 0,
  standX: 0,
  standY: 0,
  standZ: 0,
  faceYaw: 0,
  dist: Infinity,
};

/**
 * Finds the closest interactive bench seat within `maxDist` meters of `(x, z)`.
 * Returns a reused seat descriptor object (zero per-frame allocations) or `null`.
 */
export function findNearestBench(x, z, maxDist = 2.15, sceneId = 'iparragirre-plaza') {
  let bestDist = maxDist;
  let found = false;

  if (sceneId === 'santa-barbara') {
    const gb = SANTA_BARBARA_GIANT_BENCH;
    const dx = x - gb.centerX;
    const dz = z - gb.centerZ;
    const along = clamp(dx * gb.dirX + dz * gb.dirZ, -gb.halfSpan, gb.halfSpan);
    const sx = gb.centerX + gb.dirX * along;
    const sz = gb.centerZ + gb.dirZ * along;
    const d = Math.hypot(x - sx, z - sz);
    if (d < Math.max(maxDist, 2.75)) {
      _bestSeat.id = gb.id;
      _bestSeat.label = gb.label;
      _bestSeat.seatX = sx + gb.fwdX * 0.14;
      _bestSeat.seatY = gb.seatY;
      _bestSeat.seatZ = sz + gb.fwdZ * 0.14;
      _bestSeat.standX = sx + gb.fwdX * gb.standOffset;
      _bestSeat.standY = gb.standY;
      _bestSeat.standZ = sz + gb.fwdZ * gb.standOffset;
      _bestSeat.faceYaw = gb.faceYaw;
      _bestSeat.dist = d;
      return _bestSeat;
    }
    return null;
  }

  const isPagoeta = sceneId === 'pagoeta-plaza';
  const isGernikako = sceneId === 'gernikako-arbola-plaza';
  const benches = isGernikako ? GERNIKAKO_BENCHES : isPagoeta ? PAGOETA_BENCHES : STATIC_BENCHES;

  for (let i = 0; i < benches.length; i++) {
    const b = benches[i];
    // Allow sitting comfortably anywhere along the 1.9 m bench width
    const isEastWest = Math.abs(b.faceYaw - Math.PI) < 0.2 || Math.abs(b.faceYaw) < 0.2;
    const clampedX = isEastWest ? clamp(x, b.seatX - 0.58, b.seatX + 0.58) : b.seatX;
    const clampedZ = isEastWest ? b.seatZ : clamp(z, b.seatZ - 0.58, b.seatZ + 0.58);
    const d = Math.hypot(x - clampedX, z - clampedZ);
    if (d < bestDist) {
      bestDist = d;
      _bestSeat.id = b.id;
      _bestSeat.label = b.label;
      _bestSeat.seatX = clampedX;
      _bestSeat.seatY = b.seatY;
      _bestSeat.seatZ = clampedZ;
      _bestSeat.standX = isEastWest ? clampedX : b.standX;
      _bestSeat.standY = 0.01;
      _bestSeat.standZ = isEastWest ? b.standZ : clampedZ;
      _bestSeat.faceYaw = b.faceYaw;
      _bestSeat.dist = d;
      found = true;
    }
  }

  // Check continuous West Wall wood bench (Iparragirre Plaza only)
  if (!isPagoeta && !isGernikako) {
    const wallZ = clamp(z, WALL_BENCH.zMin, WALL_BENCH.zMax);
    const dWall = Math.hypot(x - WALL_BENCH.seatX, z - wallZ);
    if (dWall < bestDist) {
      bestDist = dWall;
      _bestSeat.id = WALL_BENCH.id;
      _bestSeat.label = WALL_BENCH.label;
      _bestSeat.seatX = WALL_BENCH.seatX;
      _bestSeat.seatY = WALL_BENCH.seatY;
      _bestSeat.seatZ = wallZ;
      _bestSeat.standX = WALL_BENCH.standX;
      _bestSeat.standY = 0.01;
      _bestSeat.standZ = wallZ;
      _bestSeat.faceYaw = WALL_BENCH.faceYaw;
      _bestSeat.dist = dWall;
      found = true;
    }
  }

  return found ? _bestSeat : null;
}
