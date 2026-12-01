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

const _bestSeat = {
  id: '',
  label: '',
  seatX: 0,
  seatY: 0,
  seatZ: 0,
  standX: 0,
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

  const isPagoeta = sceneId === 'pagoeta-plaza';
  const benches = isPagoeta ? PAGOETA_BENCHES : STATIC_BENCHES;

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
      _bestSeat.standZ = isEastWest ? b.standZ : clampedZ;
      _bestSeat.faceYaw = b.faceYaw;
      _bestSeat.dist = d;
      found = true;
    }
  }

  // Check continuous West Wall wood bench (Iparragirre Plaza only)
  if (!isPagoeta) {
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
      _bestSeat.standZ = wallZ;
      _bestSeat.faceYaw = WALL_BENCH.faceYaw;
      _bestSeat.dist = dWall;
      found = true;
    }
  }

  return found ? _bestSeat : null;
}
