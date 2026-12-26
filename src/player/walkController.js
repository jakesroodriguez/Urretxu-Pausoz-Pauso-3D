import * as THREE from 'three';
import { MeshBVH, CENTER } from 'three-mesh-bvh';
import { createSharedGLTFLoader } from '../utils/sharedDraco.js';
import { isMobileDevice } from '../utils/device.js';
import { computeOisMicroSway } from '../scene/iphone15ProOptics.js';

const EXCLUDED_COLLIDER_REGEX = /cloud|nube|sky|cielo|col_06|hojas_caidas|_copa|copas_merged|cesped_iglesia|follaje_|ayto_banderas|estatua_figura|static_col_07_props|ikastola_rotulo|mural_conduccion|silleria_almohadillada|ladera_este_arbustos|plomos_vidrieras|valla_galvanizada_malla|barandillas_totem|bicicleta_|prop_|alcorques_|farolas_|troncos_merged|montes_horizonte|ladera_extendida|hierba_campa|tirolina_cable_acero|tirolina_banda_arena|parque_torre_redes|m07_arbol_navidad|m07_luces_navidad|m06_topiarios|m06_mastil_ikurrina|ikurrina_bandera_viento/i;
const DEFAULT_MAX_COLLIDER_MIN_Y = 8.5;

const _triV0 = new THREE.Vector3();
const _triV1 = new THREE.Vector3();
const _triV2 = new THREE.Vector3();
const _colliderWorldBox = new THREE.Box3();

// Physics & Player Dimensions (meters / seconds)
const CAPSULE_RADIUS = 0.34;
const CAPSULE_HEIGHT = 1.75;
const EYE_HEIGHT = 1.62;
const MAX_STEP_HEIGHT = 0.38;
const MAX_SLOPE_COS = 0.65; // ~49.5 deg max walkable slope

const SNEAK_SPEED = 1.35;
const WALK_SPEED = 2.35;
const SPRINT_SPEED = 5.20;
// Speed measured from the captured actor's stride, scaled to this rig.
const CAPTURE_WALK_SPEED = 1.10;
const CAPTURE_RUN_SPEED = 2.84;
const GROUND_ACCEL = 36.0;
const GROUND_DECEL = 28.0;
const AIR_ACCEL = 12.0;
const JUMP_VELOCITY = 6.2;
const GRAVITY = -18.0;
const TERMINAL_VELOCITY = -28.0;
const COYOTE_TIME = 0.10;
const PHYSICS_SUBSTEPS = 4;

// Camera & Input Tuning
const FIRST_PERSON_PITCH_MIN = -1.42;
const FIRST_PERSON_PITCH_MAX = 1.42;
const THIRD_PERSON_PITCH_MIN = -1.15;
const THIRD_PERSON_PITCH_MAX = 0.55;

const POINTER_LOCK_SENSITIVITY = 0.0022;
const MAX_MOUSE_DELTA = 180;

// Optical Touch-Look Sensitivity & Velocity Damping (camera_spec.md §4)
const BASE_TOUCH_SENS = 0.0038; // rad / CSS px at 1x landscape (62 deg)
const PITCH_RATIO = 0.72; // vertical restraint vs horizontal yaw
const REF_HALF_TAN = Math.tan((62 * Math.PI) / 360);
const MAX_ANGULAR_VEL = 6.5; // rad/s inertia cap
const TOUCH_HOLD_THRESHOLD_SEC = 0.045;

// Lens-Aware 3rd-Person Camera Framing (camera_spec.md §3)
const DEFAULT_LENS = '0.5x';
const LENS_FRAMING_DAMP_RATE = 10; // s^-1 (~99% settled in 0.46s)

const THIRD_PERSON_FRAMING = {
  '0.5x': { dist: 2.85, pivotY: 1.45, heightBias: 0.20, shoulderX: 0.28, lookAhead: 5.5 },
  '1x': { dist: 3.90, pivotY: 1.60, heightBias: 0.35, shoulderX: 0.32, lookAhead: 6.0 },
  '2x': { dist: 4.55, pivotY: 1.64, heightBias: 0.38, shoulderX: 0.34, lookAhead: 7.0 },
  '3x': { dist: 5.10, pivotY: 1.66, heightBias: 0.40, shoulderX: 0.35, lookAhead: 8.5 },
};

const THIRD_PERSON_MIN_DIST = 0.68;
const CAMERA_WALL_MARGIN = 0.34;

const VOID_RESPAWN_Y = -8.0;

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function smoothstep(edge0, edge1, x) {
  const u = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return u * u * (3 - 2 * u);
}

/**
 * Computes FOV-scaled and aspect-aware touch-look angular sensitivity (rad / CSS px).
 */
export function computeTouchSensitivity(fovDeg, aspect) {
  const safeFov = clamp(Number.isFinite(fovDeg) ? fovDeg : 62, 10, 150);
  const safeAspect = Math.max(0.35, Number.isFinite(aspect) ? aspect : 16 / 9);
  const fovTan = Math.tan((safeFov * Math.PI) / 360);
  const fovScale = Math.pow(fovTan / REF_HALF_TAN, 0.60);
  const portraitBoost = 1 + 0.20 * (1 - smoothstep(0.46, 1.00, safeAspect));
  const yawSens = BASE_TOUCH_SENS * fovScale * portraitBoost;
  return { yawSens, pitchSens: yawSens * PITCH_RATIO };
}

function shortestAngleDelta(from, to) {
  let diff = (to - from) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

function isEditableElement(el) {
  if (!el) return false;
  const tag = el.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return Boolean(el.isContentEditable);
}

/**
 * Extracts valid walkable/collidable world-space triangles from `sourceGeometry`
 * directly into a compact Float32Array (zero intermediate Vector3/BufferGeometry GC).
 */
function extractWorldTriangles(sourceGeometry, worldMatrix, maxColliderMinY = DEFAULT_MAX_COLLIDER_MIN_Y) {
  const posAttr = sourceGeometry?.attributes?.position;
  if (!posAttr || posAttr.count < 3) return null;

  const indexAttr = sourceGeometry.index;
  const triCount = indexAttr
    ? Math.floor(indexAttr.count / 3)
    : Math.floor(posAttr.count / 3);

  if (triCount <= 0) return null;

  const flipWinding = worldMatrix.determinant() < 0;
  const positions = new Float32Array(triCount * 9);
  const e = worldMatrix.elements;
  const canFastScalar =
    !posAttr.isInterleavedBufferAttribute &&
    !posAttr.normalized &&
    posAttr.itemSize === 3 &&
    posAttr.array instanceof Float32Array &&
    e[3] === 0 &&
    e[7] === 0 &&
    e[11] === 0 &&
    e[15] === 1;

  let writeOffset = 0;

  if (canFastScalar) {
    const arr = posAttr.array;
    const idxArr = indexAttr ? indexAttr.array : null;
    const m0 = e[0], m4 = e[4], m8 = e[8], m12 = e[12];
    const m1 = e[1], m5 = e[5], m9 = e[9], m13 = e[13];
    const m2 = e[2], m6 = e[6], m10 = e[10], m14 = e[14];

    for (let t = 0; t < triCount; t++) {
      const base = t * 3;
      const i0 = (idxArr ? idxArr[base] : base) * 3;
      const b1 = idxArr ? idxArr[base + 1] : base + 1;
      const b2 = idxArr ? idxArr[base + 2] : base + 2;
      const i1 = (flipWinding ? b2 : b1) * 3;
      const i2 = (flipWinding ? b1 : b2) * 3;

      const ax = arr[i0], ay = arr[i0 + 1], az = arr[i0 + 2];
      const x0 = m0 * ax + m4 * ay + m8 * az + m12;
      const y0 = m1 * ax + m5 * ay + m9 * az + m13;
      const z0 = m2 * ax + m6 * ay + m10 * az + m14;

      const bx = arr[i1], by = arr[i1 + 1], bz = arr[i1 + 2];
      const x1 = m0 * bx + m4 * by + m8 * bz + m12;
      const y1 = m1 * bx + m5 * by + m9 * bz + m13;
      const z1 = m2 * bx + m6 * by + m10 * bz + m14;

      const cx = arr[i2], cy = arr[i2 + 1], cz = arr[i2 + 2];
      const x2 = m0 * cx + m4 * cy + m8 * cz + m12;
      const y2 = m1 * cx + m5 * cy + m9 * cz + m13;
      const z2 = m2 * cx + m6 * cy + m10 * cz + m14;

      if (
        !Number.isFinite(x0) || !Number.isFinite(y0) || !Number.isFinite(z0) ||
        !Number.isFinite(x1) || !Number.isFinite(y1) || !Number.isFinite(z1) ||
        !Number.isFinite(x2) || !Number.isFinite(y2) || !Number.isFinite(z2)
      ) {
        continue;
      }

      if (y0 > maxColliderMinY && y1 > maxColliderMinY && y2 > maxColliderMinY) {
        continue;
      }

      const e1x = x1 - x0, e1y = y1 - y0, e1z = z1 - z0;
      const e2x = x2 - x0, e2y = y2 - y0, e2z = z2 - z0;
      const nx = e1y * e2z - e1z * e2y;
      const ny = e1z * e2x - e1x * e2z;
      const nz = e1x * e2y - e1y * e2x;
      if (nx * nx + ny * ny + nz * nz < 1e-10) {
        continue;
      }

      positions[writeOffset++] = x0;
      positions[writeOffset++] = y0;
      positions[writeOffset++] = z0;
      positions[writeOffset++] = x1;
      positions[writeOffset++] = y1;
      positions[writeOffset++] = z1;
      positions[writeOffset++] = x2;
      positions[writeOffset++] = y2;
      positions[writeOffset++] = z2;
    }
  } else {
    for (let t = 0; t < triCount; t++) {
      const base = t * 3;
      const i0 = indexAttr ? indexAttr.getX(base) : base;
      const i1 = indexAttr ? indexAttr.getX(base + 1) : base + 1;
      const i2 = indexAttr ? indexAttr.getX(base + 2) : base + 2;

      _triV0.fromBufferAttribute(posAttr, i0).applyMatrix4(worldMatrix);
      if (flipWinding) {
        _triV1.fromBufferAttribute(posAttr, i2).applyMatrix4(worldMatrix);
        _triV2.fromBufferAttribute(posAttr, i1).applyMatrix4(worldMatrix);
      } else {
        _triV1.fromBufferAttribute(posAttr, i1).applyMatrix4(worldMatrix);
        _triV2.fromBufferAttribute(posAttr, i2).applyMatrix4(worldMatrix);
      }

      if (
        !Number.isFinite(_triV0.x) || !Number.isFinite(_triV0.y) || !Number.isFinite(_triV0.z) ||
        !Number.isFinite(_triV1.x) || !Number.isFinite(_triV1.y) || !Number.isFinite(_triV1.z) ||
        !Number.isFinite(_triV2.x) || !Number.isFinite(_triV2.y) || !Number.isFinite(_triV2.z)
      ) {
        continue;
      }

      if (_triV0.y > maxColliderMinY && _triV1.y > maxColliderMinY && _triV2.y > maxColliderMinY) {
        continue;
      }

      const e1x = _triV1.x - _triV0.x, e1y = _triV1.y - _triV0.y, e1z = _triV1.z - _triV0.z;
      const e2x = _triV2.x - _triV0.x, e2y = _triV2.y - _triV0.y, e2z = _triV2.z - _triV0.z;
      const nx = e1y * e2z - e1z * e2y;
      const ny = e1z * e2x - e1x * e2z;
      const nz = e1x * e2y - e1y * e2x;
      if (nx * nx + ny * ny + nz * nz < 1e-10) {
        continue;
      }

      positions[writeOffset++] = _triV0.x;
      positions[writeOffset++] = _triV0.y;
      positions[writeOffset++] = _triV0.z;
      positions[writeOffset++] = _triV1.x;
      positions[writeOffset++] = _triV1.y;
      positions[writeOffset++] = _triV1.z;
      positions[writeOffset++] = _triV2.x;
      positions[writeOffset++] = _triV2.y;
      positions[writeOffset++] = _triV2.z;
    }
  }

  if (writeOffset === 0) return null;
  return writeOffset === positions.length ? positions : positions.subarray(0, writeOffset);
}

/**
 * Checks whether a mesh or any of its ancestors up to root matches the
 * non-collidable exclusion rules.
 */
function shouldExcludeFromCollider(mesh, stopRoot) {
  let node = mesh;
  while (node) {
    if (node.userData && node.userData.noCollision === true) {
      return true;
    }
    if (node.name && EXCLUDED_COLLIDER_REGEX.test(node.name)) {
      return true;
    }
    if (node === stopRoot) break;
    node = node.parent;
  }
  return false;
}

/**
 * Parses walkableBounds from metadata (supporting multiple schema shapes)
 * with fallback to the BVH collider's bounding box.
 */
function parseWalkableBounds(metadata, colliderBox) {
  const wb = metadata?.walkableBounds;
  if (wb) {
    if (
      Number.isFinite(wb.minX) &&
      Number.isFinite(wb.maxX) &&
      Number.isFinite(wb.minZ) &&
      Number.isFinite(wb.maxZ)
    ) {
      return { minX: wb.minX, maxX: wb.maxX, minZ: wb.minZ, maxZ: wb.maxZ };
    }
    if (Array.isArray(wb.min) && Array.isArray(wb.max) && wb.min.length >= 3 && wb.max.length >= 3) {
      return { minX: wb.min[0], maxX: wb.max[0], minZ: wb.min[2], maxZ: wb.max[2] };
    }
    if (
      wb.min && wb.max &&
      Number.isFinite(wb.min.x) && Number.isFinite(wb.max.x) &&
      Number.isFinite(wb.min.z) && Number.isFinite(wb.max.z)
    ) {
      return { minX: wb.min.x, maxX: wb.max.x, minZ: wb.min.z, maxZ: wb.max.z };
    }
    if (Array.isArray(wb.x) && Array.isArray(wb.z) && wb.x.length >= 2 && wb.z.length >= 2) {
      return { minX: wb.x[0], maxX: wb.x[1], minZ: wb.z[0], maxZ: wb.z[1] };
    }
  }

  if (colliderBox && !colliderBox.isEmpty()) {
    return {
      minX: colliderBox.min.x,
      maxX: colliderBox.max.x,
      minZ: colliderBox.min.z,
      maxZ: colliderBox.max.z,
    };
  }

  return null;
}

export class WalkController {
  constructor({ camera, domElement, scene }) {
    if (!camera || !domElement || !scene) {
      throw new Error('WalkController requires { camera, domElement, scene }');
    }

    this.camera = camera;
    this.domElement = domElement;
    this.scene = scene;

    // Physics state
    this.position = new THREE.Vector3(0, 0, 0);
    this.velocity = new THREE.Vector3(0, 0, 0);
    this.visualY = 0;
    this.grounded = false;
    this.coyoteTimer = 0;
    this._physicsSubsteps = isMobileDevice() ? 2 : PHYSICS_SUBSTEPS;

    // Look & camera state
    this.yaw = 0;
    this.pitch = 0;
    this.viewMode = 'first';
    this.locked = false;
    this._lensMode = DEFAULT_LENS;

    // Touch-look velocity damping state
    this._lookVelYaw = 0;
    this._lookVelPitch = 0;
    this._lastTouchLookTime = 0;
    this._touchLookElapsed = 0;
    this._externalLookActive = false;

    // Head-bob & avatar animation state
    this.bobPhase = 0;
    this.bobWeight = 0;
    this.animPhase = 0;
    this.gaitPhase = 0;
    this.idleTime = 0;
    this.avatarYaw = 0;
    this.jumpBlend = 0;

    // Multi-gait locomotion state (crouch/sneak, greeting wave, bench sitting, turn banking, soft landing)
    this.isCrouching = false;
    this._crouchBlend = 0;
    this.isSitting = false;
    this._sitSeat = null;
    this._sitBlend = 0;
    this._waveTimer = 0;
    this._wasGrounded = true;
    this._airTime = 0;
    this._landingDipTimer = 0;
    this._landingDip = 0;
    this._turnBank = 0;

    // Spatial audio reactive callbacks (footsteps synced to gait phase, jump, landing thud, bench sit)
    this._audioCallbacks = { onFootstep: null, onJump: null, onLand: null, onSitChange: null };
    this._lastStepHalf = -1;
    this._stepCooldown = 0;

    // Third-person camera smoothing state (lens-aware)
    const initialFraming = THIRD_PERSON_FRAMING[DEFAULT_LENS];
    this._tpDist = initialFraming.dist;
    this._tpPivotY = initialFraming.pivotY;
    this._tpHeightBias = initialFraming.heightBias;
    this._tpShoulderX = initialFraming.shoulderX;
    this._tpLookAhead = initialFraming.lookAhead;
    this._thirdCamPos = new THREE.Vector3();
    this._thirdCamDist = initialFraming.dist;
    this._cameraNeedsSnap = true;
    this._oisTime = 0;
    this._oisQuat = new THREE.Quaternion();
    this._shelterAccum = 0;
    this._isSheltered = false;

    // Preallocated state snapshot for zero per-frame RAF allocations
    this._stateSnapshot = {
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      pitch: 0,
      speed: 0,
      viewMode: this.viewMode,
      grounded: this.grounded,
      locked: false,
      sheltered: false,
    };

    // Spawn & safety boundaries
    this._lastSpawn = { position: [0, 0.2, 0], lookAt: [0, 1.6, -5] };
    this._walkableBounds = null;

    // BVH Collider
    this.colliderGeometry = null;
    this.colliderBVH = null;
    this._colliderCache = new Map();

    // Input state
    this._keys = new Set();
    this._jumpQueued = false;
    this._virtualInput = { x: 0, z: 0, sprint: false };
    this._inputPaused = false;
    this._isDragging = false;
    this._dragPointerId = null;
    this._dragMoved = false;
    this._lastPointerX = 0;
    this._lastPointerY = 0;

    // Event listeners / subscribers
    this._lockListeners = new Set();
    this._viewModeListeners = new Set();

    // Scratch math objects (zero per-frame GC allocations)
    this._euler = new THREE.Euler(0, 0, 0, 'YXZ');
    this._forward = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._moveDir = new THREE.Vector3();
    this._lookDir = new THREE.Vector3();
    this._prevPos = new THREE.Vector3();
    this._capsuleSeg = new THREE.Line3();
    this._capsuleBox = new THREE.Box3();
    this._triPoint = new THREE.Vector3();
    this._segPoint = new THREE.Vector3();
    this._delta = new THREE.Vector3();
    this._triNormal = new THREE.Vector3();
    this._intoDir = new THREE.Vector3();
    this._stepSeg = new THREE.Line3();
    this._stepBox = new THREE.Box3();
    this._stepP1 = new THREE.Vector3();
    this._stepP2 = new THREE.Vector3();
    this._ray = new THREE.Ray();
    this._camPivot = new THREE.Vector3();
    this._camRayOrigin = new THREE.Vector3();
    this._camIdealPos = new THREE.Vector3();
    this._camToIdeal = new THREE.Vector3();
    this._camLookTarget = new THREE.Vector3();

    // Build stylized low-poly 3rd-person avatar (loads custom Iparragirre GLB with procedural fallback)
    this._avatarResources = { geometries: [], materials: [] };
    this._avatar = this._createAvatar();
    this._avatar.root.visible = this.viewMode === 'third';
    this.scene.add(this._avatar.root);
    this._loadCustomAvatar('./models/player_wooden.glb?v=3');

    // Bind & attach DOM/window/document events
    this._bindEvents();
  }

  /**
   * Builds a world-space BVH collider entry { geometry, bvh, walkableBounds }
   * from solid meshes inside plazaRoot.
   */
  _collectColliderPositions(plazaRoot, metadata = null) {
    if (!plazaRoot) {
      return {
        mergedArray: null,
        walkableBounds: parseWalkableBounds(metadata, null),
      };
    }

    plazaRoot.updateMatrixWorld(true);

    const chunks = [];
    let totalFloats = 0;
    const instanceMatrix = new THREE.Matrix4();
    const combinedMatrix = new THREE.Matrix4();

    const maxColliderMinY = Number.isFinite(metadata?.maxColliderMinY)
      ? metadata.maxColliderMinY
      : Number.isFinite(metadata?.walkableBounds?.maxY)
        ? metadata.walkableBounds.maxY + CAPSULE_HEIGHT + 2.5
        : DEFAULT_MAX_COLLIDER_MIN_Y;

    plazaRoot.traverse((obj) => {
      if (!obj.isMesh || !obj.geometry) return;
      if (shouldExcludeFromCollider(obj, plazaRoot)) return;

      if (obj.isInstancedMesh && obj.count > 0) {
        for (let i = 0; i < obj.count; i++) {
          obj.getMatrixAt(i, instanceMatrix);
          combinedMatrix.multiplyMatrices(obj.matrixWorld, instanceMatrix);
          const chunk = extractWorldTriangles(obj.geometry, combinedMatrix, maxColliderMinY);
          if (chunk) {
            chunks.push(chunk);
            totalFloats += chunk.length;
          }
        }
      } else {
        if (!obj.geometry.boundingBox) {
          obj.geometry.computeBoundingBox();
        }
        if (obj.geometry.boundingBox) {
          _colliderWorldBox.copy(obj.geometry.boundingBox).applyMatrix4(obj.matrixWorld);
          if (_colliderWorldBox.min.y > maxColliderMinY) return;
        }
        const chunk = extractWorldTriangles(obj.geometry, obj.matrixWorld, maxColliderMinY);
        if (chunk) {
          chunks.push(chunk);
          totalFloats += chunk.length;
        }
      }
    });

    if (totalFloats < 9) {
      return {
        mergedArray: null,
        walkableBounds: parseWalkableBounds(metadata, null),
      };
    }

    const mergedArray = new Float32Array(totalFloats);
    let offset = 0;
    for (let i = 0; i < chunks.length; i++) {
      mergedArray.set(chunks[i], offset);
      offset += chunks[i].length;
    }

    return {
      mergedArray,
      walkableBounds: parseWalkableBounds(metadata, null),
    };
  }

  _buildColliderData(plazaRoot, metadata = null) {
    const { mergedArray, walkableBounds } = this._collectColliderPositions(plazaRoot, metadata);
    if (!mergedArray) {
      return { geometry: null, bvh: null, walkableBounds };
    }

    const merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.BufferAttribute(mergedArray, 3));
    merged.computeBoundingBox();
    merged.computeBoundingSphere();

    let bvh = null;
    let geometry = merged;
    try {
      bvh = new MeshBVH(merged, { strategy: CENTER, maxLeafTris: 16 });
      merged.boundsTree = bvh;
    } catch (err) {
      console.error('[WalkController] Failed to construct MeshBVH:', err);
      merged.dispose();
      geometry = null;
      bvh = null;
    }

    return {
      geometry,
      bvh,
      walkableBounds: parseWalkableBounds(metadata, geometry?.boundingBox || null),
    };
  }

  _ensureBvhWorker() {
    if (!this._bvhWorkerPending) this._bvhWorkerPending = new Map();
    if (!this._bvhWorkerReqId) this._bvhWorkerReqId = 0;
    if (this._bvhWorker) return this._bvhWorker;
    if (typeof Worker === 'undefined') return null;
    try {
      const w = new Worker(new URL('./bvhWorker.js', import.meta.url), { type: 'module' });
      w.onmessage = (event) => {
        const { id, positionsBuffer, serialized, error } = event.data || {};
        const pending = this._bvhWorkerPending.get(id);
        if (!pending) return;
        this._bvhWorkerPending.delete(id);
        if (error) {
          pending.reject(new Error(error));
        } else {
          pending.resolve({ positionsBuffer, serialized });
        }
      };
      w.onerror = (err) => {
        for (const pending of this._bvhWorkerPending.values()) {
          pending.reject(err);
        }
        this._bvhWorkerPending.clear();
        this._bvhWorker = null;
      };
      this._bvhWorker = w;
      return w;
    } catch {
      return null;
    }
  }

  async _buildColliderDataAsync(plazaRoot, metadata = null) {
    const { mergedArray } = this._collectColliderPositions(plazaRoot, metadata);
    if (!mergedArray) {
      return { geometry: null, bvh: null, walkableBounds: parseWalkableBounds(metadata, null) };
    }

    const worker = this._ensureBvhWorker();
    if (!worker) {
      return this._buildColliderData(plazaRoot, metadata);
    }

    try {
      const reqId = ++this._bvhWorkerReqId;
      const result = await new Promise((resolve, reject) => {
        this._bvhWorkerPending.set(reqId, { resolve, reject });
        worker.postMessage({ id: reqId, positionsBuffer: mergedArray.buffer }, [mergedArray.buffer]);
      });

      const returnedPos = new Float32Array(result.positionsBuffer);
      const merged = new THREE.BufferGeometry();
      merged.setAttribute('position', new THREE.BufferAttribute(returnedPos, 3));
      merged.computeBoundingBox();
      merged.computeBoundingSphere();

      const bvh = MeshBVH.deserialize(result.serialized, merged);
      merged.boundsTree = bvh;

      return {
        geometry: merged,
        bvh,
        walkableBounds: parseWalkableBounds(metadata, merged.boundingBox || null),
      };
    } catch (err) {
      console.warn('[WalkController] BVH worker fallback to sync:', err);
      return this._buildColliderData(plazaRoot, metadata);
    }
  }

  async prebuildColliderAsync(sceneId, plazaRoot, metadata = null) {
    if (!sceneId || this._colliderCache.has(sceneId)) {
      return this._colliderCache.get(sceneId) || null;
    }
    const entry = await this._buildColliderDataAsync(plazaRoot, metadata);
    this._colliderCache.set(sceneId, entry);
    return entry;
  }

  async buildColliderAsync(plazaRoot, metadata = null, sceneId = null) {
    this._disposeCollider();
    if (sceneId && this._colliderCache.has(sceneId)) {
      const entry = this._colliderCache.get(sceneId);
      this.colliderGeometry = entry.geometry;
      this.colliderBVH = entry.bvh;
      this._walkableBounds = entry.walkableBounds;
      return;
    }
    const entry = await this._buildColliderDataAsync(plazaRoot, metadata);
    if (sceneId) {
      this._colliderCache.set(sceneId, entry);
    }
    this.colliderGeometry = entry.geometry;
    this.colliderBVH = entry.bvh;
    this._walkableBounds = entry.walkableBounds;
  }

  evictColliderCache(sceneId) {
    const entry = this._colliderCache.get(sceneId);
    if (!entry) return;
    this._colliderCache.delete(sceneId);
    if (entry.geometry && entry.geometry !== this.colliderGeometry) {
      entry.geometry.boundsTree = null;
      entry.geometry.dispose();
    }
  }

  /**
   * Pre-builds and caches the BVH collider for `sceneId` without changing the active collider.
   */
  prebuildCollider(sceneId, plazaRoot, metadata = null) {
    if (!sceneId || this._colliderCache.has(sceneId)) {
      return this._colliderCache.get(sceneId) || null;
    }
    const entry = this._buildColliderData(plazaRoot, metadata);
    this._colliderCache.set(sceneId, entry);
    return entry;
  }

  /**
   * Activates (or builds + caches) the merged world-space BVH collider for `plazaRoot`.
   */
  buildCollider(plazaRoot, metadata = null, sceneId = null) {
    this._disposeCollider();

    if (sceneId && this._colliderCache.has(sceneId)) {
      const entry = this._colliderCache.get(sceneId);
      this.colliderGeometry = entry.geometry;
      this.colliderBVH = entry.bvh;
      this._walkableBounds = entry.walkableBounds;
      return;
    }

    const entry = this._buildColliderData(plazaRoot, metadata);
    if (sceneId) {
      this._colliderCache.set(sceneId, entry);
    }
    this.colliderGeometry = entry.geometry;
    this.colliderBVH = entry.bvh;
    this._walkableBounds = entry.walkableBounds;
  }

  _isColliderCached(geo) {
    if (!geo) return false;
    for (const entry of this._colliderCache.values()) {
      if (entry.geometry === geo) return true;
    }
    return false;
  }

  _disposeCollider() {
    if (this.colliderGeometry) {
      if (!this._isColliderCached(this.colliderGeometry)) {
        this.colliderGeometry.boundsTree = null;
        this.colliderGeometry.dispose();
      }
      this.colliderGeometry = null;
    }
    this.colliderBVH = null;
  }

  /**
   * Places the player at spawnConfig and saves it as the emergency respawn point.
   */
  spawn(spawnConfig) {
    if (!spawnConfig || !Array.isArray(spawnConfig.position)) return;
    this._lastSpawn = {
      position: [...spawnConfig.position],
      lookAt: Array.isArray(spawnConfig.lookAt) ? [...spawnConfig.lookAt] : null,
    };
    this.teleportTo(spawnConfig);
  }

  /**
   * Instantly moves the player to { position: [x, y, z], lookAt: [lx, ly, lz] }.
   */
  teleportTo(target) {
    if (!target || !Array.isArray(target.position)) return;

    const [x = 0, y = 0, z = 0] = target.position;
    this.position.set(x, y, z);
    this.velocity.set(0, 0, 0);
    this.isSitting = false;
    this._sitSeat = null;
    this._sitBlend = 0;
    this._jumpQueued = false;
    this._resetLookVelocity();

    // Gently snap feet to nearby walkable floor so spawn/teleport never floats or embeds
    if (this.colliderBVH) {
      const groundY = this._probeWalkableGround(x, y + 1.1, z, 3.0);
      if (groundY !== null && groundY >= y - 2.0 && groundY <= y + 0.6) {
        this.position.y = groundY + 0.01;
        this.grounded = true;
        this.coyoteTimer = COYOTE_TIME;
      } else {
        this.grounded = false;
        this.coyoteTimer = 0;
      }
    } else {
      this.grounded = true;
      this.coyoteTimer = COYOTE_TIME;
    }

    this._enforceWalkableBounds();
    this.visualY = this.position.y;
    this.bobPhase = 0;
    this.bobWeight = 0;
    this.isCrouching = false;
    this._crouchBlend = 0;
    this._waveTimer = 0;
    this._wasGrounded = this.grounded;
    this._airTime = 0;
    this._landingDipTimer = 0;
    this._landingDip = 0;
    this._turnBank = 0;

    if (Array.isArray(target.lookAt) && target.lookAt.length >= 3) {
      const [lx, ly, lz] = target.lookAt;
      const eyeY = this.position.y + EYE_HEIGHT;
      const dx = lx - this.position.x;
      const dy = ly - eyeY;
      const dz = lz - this.position.z;
      const horiz = Math.hypot(dx, dz);

      if (horiz > 1e-4 || Math.abs(dy) > 1e-4) {
        this.yaw = Math.atan2(-dx, -dz);
        this.pitch = Math.atan2(dy, Math.max(horiz, 1e-4));
        this._clampPitch();
      }
    }

    const targetFraming = THIRD_PERSON_FRAMING[this._lensMode] || THIRD_PERSON_FRAMING[DEFAULT_LENS];
    this.avatarYaw = this.yaw;
    this._thirdCamDist = targetFraming.dist;
    this._cameraNeedsSnap = true;

    this._syncAvatar(0, 0);
    this._updateCamera(0);
  }

  /**
   * Switches 3rd-person framing preset for active camera lens ('0.5x' | '1x').
   */
  setLensMode(lens) {
    const normalized = String(lens || '').trim().toLowerCase().replace('×', 'x');
    if (!Object.prototype.hasOwnProperty.call(THIRD_PERSON_FRAMING, normalized)) return;
    if (this._lensMode === normalized) return;
    this._lensMode = normalized;
  }

  getLensMode() {
    return this._lensMode;
  }

  setViewMode(mode) {
    if (mode !== 'first' && mode !== 'third') return;
    if (this.viewMode === mode) return;

    this.viewMode = mode;
    this._clampPitch();
    this._avatar.root.visible = mode === 'third';
    this._cameraNeedsSnap = true;
    this._updateCamera(0);

    for (const cb of this._viewModeListeners) {
      try {
        cb(this.viewMode);
      } catch (err) {
        console.error('[WalkController] onViewModeChange callback error:', err);
      }
    }
  }

  toggleViewMode() {
    const next = this.viewMode === 'first' ? 'third' : 'first';
    this.setViewMode(next);
    return this.viewMode;
  }

  /**
   * Temporarily shows or hides the standing 3D person avatar (e.g. during cinematic drone drop-in).
   */
  setAvatarPreviewVisible(visible) {
    if (!this._avatar?.root) return;
    if (visible) {
      this._syncAvatar(0, 0);
      this._avatar.root.visible = true;
    } else {
      this._avatar.root.visible = this.viewMode === 'third';
    }
  }

  /**
   * Advances subtle idle skeletal animation while external cameras (e.g. intro drone) control view.
   */
  tickAvatarIdle(dt) {
    if (!this._avatar?.mixer || !this._avatar?.root?.visible) return;
    this._syncAvatar(dt, 0);
  }

  lockPointer() {
    this._resetLookVelocity();
    if (this.isLocked()) return;
    if (typeof this.domElement.requestPointerLock === 'function') {
      try {
        const result = this.domElement.requestPointerLock();
        if (result && typeof result.catch === 'function') {
          result.catch(() => {});
        }
      } catch {
        // Pointer lock may fail if not triggered by a user gesture; drag-look remains active.
      }
    }
  }

  unlockPointer() {
    if (this.isLocked() && typeof document.exitPointerLock === 'function') {
      try {
        document.exitPointerLock();
      } catch {
        // Ignore browser exit errors
      }
    }
  }

  isLocked() {
    return typeof document !== 'undefined' && document.pointerLockElement === this.domElement;
  }

  onLockChange(cb) {
    if (typeof cb === 'function') {
      this._lockListeners.add(cb);
    }
    return () => this._lockListeners.delete(cb);
  }

  onViewModeChange(cb) {
    if (typeof cb === 'function') {
      this._viewModeListeners.add(cb);
    }
    return () => this._viewModeListeners.delete(cb);
  }

  /**
   * Sets analog virtual joystick input from mobile touch controls.
   * x: -1 (left) .. +1 (right), z: -1 (back) .. +1 (forward), sprint: boolean
   */
  setVirtualInput({ x = 0, z = 0, sprint = false } = {}) {
    this._virtualInput.x = Number.isFinite(x) ? clamp(x, -1, 1) : 0;
    this._virtualInput.z = Number.isFinite(z) ? clamp(z, -1, 1) : 0;
    this._virtualInput.sprint = Boolean(sprint);
  }

  /**
   * Queues a jump from touch controls or external triggers.
   */
  triggerJump() {
    if (this._inputPaused) return;
    this._jumpQueued = true;
    this._waveTimer = 0;
  }

  /**
   * Toggles crouched stealth mode (`C` key).
   */
  toggleCrouch() {
    if (this._inputPaused) return;
    this.isCrouching = !this.isCrouching;
    if (this.isCrouching) {
      this._waveTimer = 0;
    }
  }

  /**
   * Triggers the friendly Wave greeting animation (`E` key, 1.6s).
   */
  triggerWave() {
    if (this._inputPaused || !this.grounded) return;
    const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    if (horizSpeed > 0.65) return;
    this.isCrouching = false;
    this._waveTimer = 1.6;
    const waveAct = this._avatar?.actions?.wave;
    if (waveAct) {
      waveAct.reset();
      waveAct.setLoop(THREE.LoopOnce, 1);
      waveAct.clampWhenFinished = true;
      waveAct.enabled = true;
      waveAct.setEffectiveTimeScale(1.0);
      waveAct.play();
    }
  }

  /**
   * Applies FOV-scaled, velocity-tracked touch-look delta (e.g. from mobile right-side look zone).
   */
  addLookDelta(dx, dy) {
    if (this._inputPaused) return;
    this._applyTouchLookDelta(dx, dy, true);
  }

  /**
   * Signals the end of an active touch-look gesture so inertial coast damping
   * engages immediately (optional; also engages seamlessly after 45ms inactivity).
   */
  endTouchLook() {
    this._externalLookActive = false;
    if (this._isDragging) {
      this._isDragging = false;
      this._dragPointerId = null;
    }
  }

  _resetLookVelocity() {
    this._lookVelYaw = 0;
    this._lookVelPitch = 0;
    this._externalLookActive = false;
    this._lastTouchLookTime = 0;
    this._touchLookElapsed = 0;
  }

  _applyTouchLookDelta(dx, dy, isExternal) {
    const clampedX = clamp(Number.isFinite(dx) ? dx : 0, -MAX_MOUSE_DELTA, MAX_MOUSE_DELTA);
    const clampedY = clamp(Number.isFinite(dy) ? dy : 0, -MAX_MOUSE_DELTA, MAX_MOUSE_DELTA);

    const fov = Number.isFinite(this.camera?.fov) ? this.camera.fov : 62;
    const aspect = Number.isFinite(this.camera?.aspect) ? this.camera.aspect : 16 / 9;
    const { yawSens, pitchSens } = computeTouchSensitivity(fov, aspect);

    const dYaw = -clampedX * yawSens;
    const dPitch = -clampedY * pitchSens;

    this.yaw += dYaw;
    this.pitch += dPitch;
    this._clampPitch();

    const nowSec = (typeof performance !== 'undefined' ? performance.now() : Date.now()) * 0.001;
    const wasActive = isExternal ? this._externalLookActive : this._isDragging;
    const dtSinceLast = this._lastTouchLookTime > 0 ? nowSec - this._lastTouchLookTime : Infinity;
    const isNewStroke = !wasActive || dtSinceLast > 0.12;

    if (isExternal && !this._externalLookActive) {
      this._lookVelYaw = 0;
      this._lookVelPitch = 0;
    }

    const sampleDt = isNewStroke ? 1 / 60 : clamp(dtSinceLast, 0.004, 0.05);
    const instAlpha = 1 - Math.exp(-22 * sampleDt);
    const instVelYaw = clamp(dYaw / sampleDt, -MAX_ANGULAR_VEL, MAX_ANGULAR_VEL);
    const instVelPitch = clamp(dPitch / sampleDt, -MAX_ANGULAR_VEL, MAX_ANGULAR_VEL);

    this._lookVelYaw += (instVelYaw - this._lookVelYaw) * instAlpha;
    this._lookVelPitch += (instVelPitch - this._lookVelPitch) * instAlpha;
    this._lookVelYaw = clamp(this._lookVelYaw, -MAX_ANGULAR_VEL, MAX_ANGULAR_VEL);
    this._lookVelPitch = clamp(this._lookVelPitch, -MAX_ANGULAR_VEL, MAX_ANGULAR_VEL);

    this._lastTouchLookTime = nowSec;
    this._touchLookElapsed = 0;
    if (isExternal) {
      this._externalLookActive = true;
    }
  }

  _updateTouchLookInertia(dt) {
    if (this._inputPaused || this.isLocked()) {
      this._resetLookVelocity();
      return;
    }

    const nowSec = (typeof performance !== 'undefined' ? performance.now() : Date.now()) * 0.001;
    this._touchLookElapsed += dt;
    const sinceLastLook =
      this._lastTouchLookTime > 0
        ? Math.max(nowSec - this._lastTouchLookTime, this._touchLookElapsed)
        : this._touchLookElapsed;

    if (this._externalLookActive && sinceLastLook > TOUCH_HOLD_THRESHOLD_SEC) {
      this._externalLookActive = false;
    }

    const isDraggingTouch = this._isDragging || this._externalLookActive;

    if (isDraggingTouch) {
      // Prevent drift if finger paused > 45ms before lift
      if (sinceLastLook > TOUCH_HOLD_THRESHOLD_SEC) {
        const holdDecay = Math.exp(-18 * dt);
        this._lookVelYaw *= holdDecay;
        this._lookVelPitch *= holdDecay;
        if (Math.abs(this._lookVelYaw) <= 0.002) this._lookVelYaw = 0;
        if (Math.abs(this._lookVelPitch) <= 0.002) this._lookVelPitch = 0;
      }
    } else if (Math.abs(this._lookVelYaw) > 0.002 || Math.abs(this._lookVelPitch) > 0.002) {
      this.yaw += this._lookVelYaw * dt;
      this.pitch += this._lookVelPitch * dt;
      this._clampPitch();
      const aspect = Number.isFinite(this.camera?.aspect) ? this.camera.aspect : 16 / 9;
      const dampRate = aspect < 1.0 ? 10.5 : 8.5; // s^-1 (snappier stop in portrait)
      const decay = Math.exp(-dampRate * dt);
      this._lookVelYaw *= decay;
      this._lookVelPitch *= decay;
    } else {
      this._lookVelYaw = 0;
      this._lookVelPitch = 0;
    }
  }

  /**
   * Temporarily pauses movement/look inputs while an info modal is open.
   */
  setInputPaused(paused) {
    this._inputPaused = Boolean(paused);
    if (this._inputPaused) {
      this._keys.clear();
      this._jumpQueued = false;
      this._virtualInput.x = 0;
      this._virtualInput.z = 0;
      this._virtualInput.sprint = false;
      this._isDragging = false;
      this._dragPointerId = null;
      this._resetLookVelocity();
    }
  }

  getState(out = this._stateSnapshot) {
    const target = out || this._stateSnapshot;
    target.x = this.position.x;
    target.y = this.position.y;
    target.z = this.position.z;
    target.yaw = this.yaw;
    target.pitch = this.pitch;
    target.speed = Math.hypot(this.velocity.x, this.velocity.z);
    target.viewMode = this.viewMode;
    target.grounded = this.grounded;
    target.locked = this.isLocked();
    target.sheltered = this._isSheltered;
    return target;
  }

  _probeOverheadShelter() {
    if (!this.colliderBVH) {
      this._isSheltered = false;
      return;
    }
    this._ray.origin.set(this.position.x, this.position.y + 1.85, this.position.z);
    this._ray.direction.set(0, 1, 0);
    const hit = this.colliderBVH.raycastFirst(this._ray, THREE.DoubleSide, 0.05, 11.5);
    this._isSheltered = Boolean(hit);
  }

  /**
   * Registers reactive spatial-audio callbacks for footsteps, jump landings, and bench sitting.
   */
  setAudioCallbacks({ onFootstep = null, onJump = null, onLand = null, onSitChange = null } = {}) {
    this._audioCallbacks.onFootstep = typeof onFootstep === 'function' ? onFootstep : null;
    this._audioCallbacks.onJump = typeof onJump === 'function' ? onJump : null;
    this._audioCallbacks.onLand = typeof onLand === 'function' ? onLand : null;
    this._audioCallbacks.onSitChange = typeof onSitChange === 'function' ? onSitChange : null;
  }

  /**
   * Smoothly seats the player on an interactive plaza bench (`Sit` clip + relaxed golden-hour camera).
   */
  enterSit(seat) {
    if (!seat || !this.grounded) return false;
    this.isSitting = true;
    this.isCrouching = false;
    this._waveTimer = 0;
    this._jumpQueued = false;
    this.velocity.set(0, 0, 0);
    this._sitSeat = {
      id: seat.id,
      label: seat.label,
      seatX: seat.seatX,
      seatY: seat.seatY,
      seatZ: seat.seatZ,
      standX: seat.standX,
      standY: Number.isFinite(seat.standY) ? seat.standY : 0.01,
      standZ: seat.standZ,
      faceYaw: seat.faceYaw,
    };
    // Gently turn camera to look out over the sunset plaza from the bench
    this.yaw = seat.faceYaw;
    this.pitch = -0.04;
    this._clampPitch();
    this._audioCallbacks.onSitChange?.(true, this._sitSeat);
    return true;
  }

  /**
   * Stands up smoothly from the bench onto the clear plaza floor in front of it.
   */
  exitSit() {
    if (!this.isSitting) return false;
    const seat = this._sitSeat;
    this.isSitting = false;
    this._sitSeat = null;
    if (seat) {
      this.position.x = seat.standX;
      this.position.z = seat.standZ;
      if (Number.isFinite(seat.standY)) {
        this.position.y = seat.standY + 0.02;
      }
      this.velocity.set(0, 0, 0);
      this._enforceWalkableBounds();
    }
    this._audioCallbacks.onSitChange?.(false, null);
    return true;
  }

  getIsSitting() {
    return this.isSitting;
  }

  /**
   * Main per-frame update: advances touch-look inertia, physics, BVH collisions, avatar animation, and camera.
   */
  update(rawDt) {
    const dt = clamp(Number.isFinite(rawDt) ? rawDt : 0, 0, 0.05);

    if (dt > 0) {
      const wasGrounded = this.grounded;
      this._updateTouchLookInertia(dt);

      if (this.isSitting && this._sitSeat) {
        // Auto-stand if user moves WASD, joystick, or presses Space
        const hasMoveKey =
          !this._inputPaused &&
          (this._keys.has('KeyW') ||
            this._keys.has('KeyA') ||
            this._keys.has('KeyS') ||
            this._keys.has('KeyD') ||
            this._keys.has('ArrowUp') ||
            this._keys.has('ArrowDown') ||
            this._keys.has('ArrowLeft') ||
            this._keys.has('ArrowRight') ||
            Math.hypot(this._virtualInput.x, this._virtualInput.z) > 0.25 ||
            this._jumpQueued);

        if (hasMoveKey) {
          this._jumpQueued = false;
          this.exitSit();
          this._updateMovementAndPhysics(dt);
        } else {
          const sitAlpha = 1 - Math.exp(-10 * dt);
          const targetFootY = Number.isFinite(this._sitSeat.seatY) ? this._sitSeat.seatY - 0.44 : 0.01;
          this.position.x += (this._sitSeat.seatX - this.position.x) * sitAlpha;
          this.position.z += (this._sitSeat.seatZ - this.position.z) * sitAlpha;
          this.position.y += (targetFootY - this.position.y) * sitAlpha;
          this.velocity.set(0, 0, 0);
          this.grounded = true;
          this.avatarYaw += shortestAngleDelta(this.avatarYaw, this._sitSeat.faceYaw) * sitAlpha;
        }
      } else {
        this._updateMovementAndPhysics(dt);
      }

      // Soft landing compression & landing audio thud on touchdown
      if (!wasGrounded) {
        this._airTime += dt;
      }
      if (!wasGrounded && this.grounded && this._airTime > 0.10) {
        this._landingDipTimer = 0.22;
        this._audioCallbacks.onLand?.(clamp(this._airTime * 1.9, 0.45, 1.15));
      }
      if (this.grounded) {
        this._airTime = 0;
      }
      this._wasGrounded = this.grounded;

      if (this._landingDipTimer > 0) {
        this._landingDipTimer = Math.max(0, this._landingDipTimer - dt);
        const u = 1 - this._landingDipTimer / 0.22;
        this._landingDip = -0.06 * Math.sin(Math.PI * Math.pow(u, 0.55)) * (1 - u * 0.3);
      } else {
        this._landingDip = 0;
      }

      this._oisTime += dt;
      this._shelterAccum += dt;
      if (this._shelterAccum >= 0.16) {
        this._shelterAccum = 0;
        this._probeOverheadShelter();
      }

      // Smooth crouch & sit posture height blends
      const targetCrouch = this.isCrouching && this.grounded && !this.isSitting ? 1 : 0;
      this._crouchBlend += (targetCrouch - this._crouchBlend) * (1 - Math.exp(-10 * dt));
      const targetSit = this.isSitting ? 1 : 0;
      this._sitBlend += (targetSit - this._sitBlend) * (1 - Math.exp(-9 * dt));

      // Smooth visual Y when stepping up/down stairs so camera & avatar glide effortlessly
      const ySmooth = 1 - Math.exp(-(this.grounded ? 22 : 35) * dt);
      if (Math.abs(this.position.y - this.visualY) > 1.2) {
        this.visualY = this.position.y;
      } else {
        this.visualY += (this.position.y - this.visualY) * ySmooth;
      }

      const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
      this._syncAvatar(dt, horizSpeed);
      this._updateCamera(dt);
    } else {
      this._updateCamera(0);
    }
  }

  _updateMovementAndPhysics(dt) {
    // 1. Compute horizontal input direction in camera yaw frame (keyboard + touch joystick)
    let forwardInput = 0;
    let strafeInput = 0;
    let isSprinting = false;

    if (!this._inputPaused) {
      const kbForward =
        (this._keys.has('KeyW') || this._keys.has('ArrowUp') ? 1 : 0) -
        (this._keys.has('KeyS') || this._keys.has('ArrowDown') ? 1 : 0);
      const kbStrafe =
        (this._keys.has('KeyD') || this._keys.has('ArrowRight') ? 1 : 0) -
        (this._keys.has('KeyA') || this._keys.has('ArrowLeft') ? 1 : 0);

      forwardInput = clamp(kbForward + this._virtualInput.z, -1, 1);
      strafeInput = clamp(kbStrafe + this._virtualInput.x, -1, 1);
      isSprinting =
        this._keys.has('ShiftLeft') ||
        this._keys.has('ShiftRight') ||
        this._virtualInput.sprint;
    }

    const inputMag = clamp(Math.hypot(forwardInput, strafeInput), 0, 1);

    // Holding Shift exits crouch automatically to sprint
    if (isSprinting && inputMag > 0.05) {
      this.isCrouching = false;
    }

    // Cancel a greeting on movement, even when sprint mode is left armed.
    if (inputMag > 0.05) {
      this._waveTimer = 0;
    }

    const baseSpeed = isSprinting
      ? SPRINT_SPEED
      : this.isCrouching
        ? SNEAK_SPEED
        : WALK_SPEED;
    const targetSpeed = baseSpeed * Math.max(inputMag, 0.25);

    this._forward.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this._right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));

    this._moveDir.set(0, 0, 0);
    if (Math.abs(forwardInput) > 1e-4) this._moveDir.addScaledVector(this._forward, forwardInput);
    if (Math.abs(strafeInput) > 1e-4) this._moveDir.addScaledVector(this._right, strafeInput);

    const hasMoveInput = this._moveDir.lengthSq() > 1e-6;
    if (hasMoveInput) {
      this._moveDir.normalize();
    }

    // 2. Coyote time & jump trigger
    if (this.grounded) {
      this.coyoteTimer = COYOTE_TIME;
    } else {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
    }

    if (this._jumpQueued) {
      if (this.grounded || this.coyoteTimer > 0) {
        this.velocity.y = JUMP_VELOCITY;
        this.grounded = false;
        this.coyoteTimer = 0;
        this._avatar?.actions?.jump?.reset();
        this._audioCallbacks.onJump?.();
      }
      this._jumpQueued = false;
    }

    // 3. BVH idle fast-path: when grounded and completely stationary, skip
    //    substep shapecasts & foot-probe raycasts for this frame.
    const isIdleGrounded =
      this.grounded &&
      !hasMoveInput &&
      !this._jumpQueued &&
      Math.abs(this.velocity.x) < 1e-4 &&
      Math.abs(this.velocity.z) < 1e-4 &&
      Math.abs(this.velocity.y) < 1e-4;

    if (isIdleGrounded) {
      this.velocity.set(0, 0, 0);
    } else {
      // Run physics substeps (2 mobile / 4 desktop) with BVH collision & stair climbing
      const substeps = this._physicsSubsteps;
      const subDt = dt / substeps;
      for (let step = 0; step < substeps; step++) {
        this._physicsSubstep(subDt, hasMoveInput, targetSpeed);
      }
    }

    // 4. World safety bounds & void respawn
    this._enforceWalkableBounds();
    if (this.position.y < VOID_RESPAWN_Y) {
      this.teleportTo(this._lastSpawn);
    }
  }

  _physicsSubstep(subDt, hasMoveInput, targetSpeed) {
    const wasGrounded = this.grounded;

    // Horizontal acceleration / deceleration
    const desiredVx = hasMoveInput ? this._moveDir.x * targetSpeed : 0;
    const desiredVz = hasMoveInput ? this._moveDir.z * targetSpeed : 0;

    const accel = this.grounded
      ? hasMoveInput
        ? GROUND_ACCEL
        : GROUND_DECEL
      : hasMoveInput
        ? AIR_ACCEL
        : 2.0;

    const blend = 1 - Math.exp(-accel * subDt);
    this.velocity.x += (desiredVx - this.velocity.x) * blend;
    this.velocity.z += (desiredVz - this.velocity.z) * blend;

    if (!hasMoveInput && Math.hypot(this.velocity.x, this.velocity.z) < 0.015) {
      this.velocity.x = 0;
      this.velocity.z = 0;
    }

    // Gravity
    this.velocity.y = Math.max(this.velocity.y + GRAVITY * subDt, TERMINAL_VELOCITY);

    this._prevPos.copy(this.position);

    // Integrate tentative position
    this.position.x += this.velocity.x * subDt;
    this.position.z += this.velocity.z * subDt;
    this.position.y += this.velocity.y * subDt;

    if (!this.colliderBVH) {
      // Fallback flat floor at y = 0 if no collider has been built yet
      if (this.position.y <= 0) {
        this.position.y = 0;
        this.velocity.y = 0;
        this.grounded = true;
      } else {
        this.grounded = false;
      }
      return;
    }

    // Resolve BVH capsule collisions (2 iterations for clean corner & wall sliding)
    let hitFloor = false;
    let steppedUp = false;

    for (let iter = 0; iter < 2; iter++) {
      const result = this._solveCapsuleBVH(wasGrounded && !steppedUp);
      if (result.hitFloor) hitFloor = true;
      if (result.steppedUp) steppedUp = true;
      if (!result.hadCollision) break;
    }

    // Foot-footprint ground & stair support (keeps player smoothly supported across
    // stair treads when ascending AND glued to steps when descending)
    if (this.velocity.y <= 0.05 && (wasGrounded || !hitFloor)) {
      const maxDown = wasGrounded ? MAX_STEP_HEIGHT + 0.06 : 0.05;
      const supportY = this._probeFootSupport(
        this.position.x,
        this._prevPos.y,
        this.position.z,
        wasGrounded ? MAX_STEP_HEIGHT : 0.04,
        maxDown,
        hasMoveInput
      );
      if (supportY !== null) {
        if (supportY >= this.position.y - 0.01) {
          this.position.y = supportY;
          this.velocity.y = 0;
          hitFloor = true;
        } else if (wasGrounded && !hitFloor && supportY >= this.position.y - maxDown) {
          this.position.y = supportY;
          this.velocity.y = 0;
          hitFloor = true;
        }
      }
    }

    this.grounded = hitFloor;
  }

  /**
   * Runs one BVH shapecast pass separating the player's capsule from all intersecting
   * triangles, with automatic step-up detection for stairs up to MAX_STEP_HEIGHT.
   */
  _solveCapsuleBVH(allowStepUp) {
    let hadCollision = false;
    let hitFloor = false;
    let steppedUp = false;

    const seg = this._capsuleSeg;
    const box = this._capsuleBox;
    const triPoint = this._triPoint;
    const segPoint = this._segPoint;
    const delta = this._delta;
    const triNormal = this._triNormal;
    const intoDir = this._intoDir;

    const updateCapsuleGeometry = () => {
      seg.start.set(this.position.x, this.position.y + CAPSULE_RADIUS, this.position.z);
      seg.end.set(
        this.position.x,
        this.position.y + CAPSULE_HEIGHT - CAPSULE_RADIUS,
        this.position.z
      );
      box.min.set(
        this.position.x - CAPSULE_RADIUS,
        this.position.y,
        this.position.z - CAPSULE_RADIUS
      );
      box.max.set(
        this.position.x + CAPSULE_RADIUS,
        this.position.y + CAPSULE_HEIGHT,
        this.position.z + CAPSULE_RADIUS
      );
    };

    updateCapsuleGeometry();

    let candidateStepY = -Infinity;

    this.colliderBVH.shapecast({
      intersectsBounds: (nodeBox) => nodeBox.intersectsBox(box),
      intersectsTriangle: (tri) => {
        const dist = tri.closestPointToSegment(seg, triPoint, segPoint);
        if (dist >= CAPSULE_RADIUS) return false;

        hadCollision = true;

        let nx = 0;
        let ny = 0;
        let nz = 0;
        let depth = CAPSULE_RADIUS - dist;

        if (dist > 1e-6) {
          delta.subVectors(segPoint, triPoint);
          const invDist = 1 / dist;
          nx = delta.x * invDist;
          ny = delta.y * invDist;
          nz = delta.z * invDist;
        } else {
          tri.getNormal(triNormal);
          // Orient normal toward capsule center
          delta.subVectors(seg.start, triPoint);
          if (triNormal.dot(delta) < 0) triNormal.negate();
          nx = triNormal.x;
          ny = triNormal.y;
          nz = triNormal.z;
          depth = CAPSULE_RADIUS * 0.5;
        }

        // Case 1: Walkable floor / stair tread / ramp
        if (ny >= MAX_SLOPE_COS) {
          // Lift vertically cleanly without sliding sideways down walkable slopes
          const verticalLift = Math.min(depth / Math.max(ny, 0.72), CAPSULE_RADIUS);
          this.position.y += verticalLift;
          if (this.velocity.y < 0) this.velocity.y = 0;
          hitFloor = true;
          updateCapsuleGeometry();
          return false;
        }

        // Case 2: Ceiling / underside overhang
        if (ny <= -0.5) {
          this.position.x += nx * depth;
          this.position.y += ny * depth;
          this.position.z += nz * depth;
          if (this.velocity.y > 0) this.velocity.y = 0;
          updateCapsuleGeometry();
          return false;
        }

        // Case 3: Near-vertical wall or stair riser
        // Check if this low obstacle is a climbable stair step (<= MAX_STEP_HEIGHT)
        if (
          allowStepUp &&
          this.velocity.y <= 0.15 &&
          triPoint.y <= this._prevPos.y + MAX_STEP_HEIGHT + 0.02
        ) {
          const horizLen = Math.hypot(nx, nz);
          if (horizLen > 1e-4) {
            intoDir.set(-nx / horizLen, 0, -nz / horizLen);
            const movingIntoStep =
              this.velocity.x * intoDir.x + this.velocity.z * intoDir.z > 0.05;
            if (movingIntoStep) {
              const probeStepY = this._findClimbableStep(intoDir);
              if (probeStepY !== null && probeStepY > candidateStepY) {
                candidateStepY = probeStepY;
                return false;
              }
            }
          }
        }

        // Pure horizontal wall slide push-out so player never climbs vertical walls
        const horizLen = Math.hypot(nx, nz);
        if (horizLen > 1e-5) {
          const hnx = nx / horizLen;
          const hnz = nz / horizLen;
          // Push out along horizontal normal
          const pushDist = depth * horizLen + 0.0005;
          this.position.x += hnx * pushDist;
          this.position.z += hnz * pushDist;

          // Remove only the velocity component pointing INTO the wall (silky wall slide)
          const vn = this.velocity.x * hnx + this.velocity.z * hnz;
          if (vn < 0) {
            this.velocity.x -= hnx * vn;
            this.velocity.z -= hnz * vn;
          }
        } else {
          this.position.x += nx * depth;
          this.position.y += ny * depth;
          this.position.z += nz * depth;
        }

        updateCapsuleGeometry();
        return false;
      },
    });

    // Apply verified stair step-up if a climbable tread was detected
    if (candidateStepY > this.position.y + 0.002 && candidateStepY <= this._prevPos.y + MAX_STEP_HEIGHT + 0.02) {
      this.position.y = candidateStepY + 0.004;
      if (this.velocity.y < 0) this.velocity.y = 0;
      hitFloor = true;
      steppedUp = true;
    }

    return { hadCollision, hitFloor, steppedUp };
  }

  /**
   * Probes for a walkable stair tread ahead of the capsule and verifies upper-body clearance.
   */
  _findClimbableStep(intoDir) {
    const startY = this._prevPos.y + MAX_STEP_HEIGHT + 0.04;
    const maxDist = MAX_STEP_HEIGHT + 0.12;

    // Probe slightly ahead of capsule edge in direction of the stair riser, plus center
    const probeX = this.position.x + intoDir.x * (CAPSULE_RADIUS * 0.92 + 0.05);
    const probeZ = this.position.z + intoDir.z * (CAPSULE_RADIUS * 0.92 + 0.05);

    let stepY = this._probeWalkableGround(probeX, startY, probeZ, maxDist);
    if (stepY === null) {
      stepY = this._probeWalkableGround(this.position.x, startY, this.position.z, maxDist);
    }

    if (stepY === null) return null;
    if (stepY <= this.position.y + 0.005) return null;
    if (stepY > this._prevPos.y + MAX_STEP_HEIGHT + 0.01) return null;

    // Ensure upper body is free of walls/ceilings at the lifted step height
    if (!this._hasStepClearance(this.position.x, stepY, this.position.z)) {
      return null;
    }

    return stepY;
  }

  /**
   * Checks whether the upper torso/head capsule is unobstructed at a candidate step height.
   */
  _hasStepClearance(x, stepY, z) {
    const testRadius = CAPSULE_RADIUS - 0.045;
    const minTestY = stepY + MAX_STEP_HEIGHT + 0.04;
    const maxTestY = stepY + CAPSULE_HEIGHT - CAPSULE_RADIUS;

    if (maxTestY <= minTestY) return true;

    const seg = this._stepSeg;
    const box = this._stepBox;
    const p1 = this._stepP1;
    const p2 = this._stepP2;

    seg.start.set(x, minTestY, z);
    seg.end.set(x, maxTestY, z);
    box.min.set(x - testRadius, minTestY - testRadius, z - testRadius);
    box.max.set(x + testRadius, maxTestY + testRadius, z + testRadius);

    let blocked = false;
    this.colliderBVH.shapecast({
      intersectsBounds: (nodeBox) => nodeBox.intersectsBox(box),
      intersectsTriangle: (tri) => {
        const dist = tri.closestPointToSegment(seg, p1, p2);
        if (dist < testRadius) {
          blocked = true;
          return true; // early exit
        }
        return false;
      },
    });

    return !blocked;
  }

  /**
   * Probes across the player's foot footprint (center + perimeter ring) and returns
   * the highest walkable ground surface within [refY - maxDown, refY + maxUp].
   */
  _probeFootSupport(x, refY, z, maxUp, maxDown, includeMoveLead) {
    if (!this.colliderBVH) return null;

    const startY = refY + maxUp + 0.05;
    const maxRayDist = maxUp + maxDown + 0.08;
    const r = CAPSULE_RADIUS * 0.92;

    let bestY = -Infinity;

    const check = (px, pz) => {
      const y = this._probeWalkableGround(px, startY, pz, maxRayDist);
      if (y === null) return;
      if (y > refY + maxUp + 0.01) return;
      if (y < refY - maxDown - 0.01) return;
      if (y > bestY) {
        bestY = y;
      }
    };

    check(x, z);
    check(x + r, z);
    check(x - r, z);
    check(x, z + r);
    check(x, z - r);

    if (includeMoveLead) {
      check(x + this._moveDir.x * CAPSULE_RADIUS, z + this._moveDir.z * CAPSULE_RADIUS);
    }

    if (bestY === -Infinity) return null;

    // If stepping upward, confirm upper torso/head has wall/ceiling clearance
    if (bestY > refY + 0.015 && !this._hasStepClearance(x, bestY, z)) {
      // Fall back to center-only ground support without stepping up
      const centerY = this._probeWalkableGround(x, refY + 0.08, z, maxDown + 0.1);
      return centerY !== null && centerY <= refY + 0.02 ? centerY : null;
    }

    return bestY;
  }

  /**
   * Casts a downward BVH ray and returns the highest walkable floor Y within maxDist, or null.
   */
  _probeWalkableGround(x, startY, z, maxDist) {
    if (!this.colliderBVH) return null;

    this._ray.origin.set(x, startY, z);
    this._ray.direction.set(0, -1, 0);

    const hit = this.colliderBVH.raycastFirst(this._ray, THREE.DoubleSide, 0, maxDist);
    if (!hit || !hit.point) return null;

    // Absolute normal Y handles DoubleSide meshes even if Blender winding was flipped
    const normalY = hit.face ? Math.abs(hit.face.normal.y) : 1.0;
    if (normalY < MAX_SLOPE_COS) return null;

    return hit.point.y;
  }

  _enforceWalkableBounds() {
    if (!this._walkableBounds) return;
    const margin = CAPSULE_RADIUS + 0.1;
    const minX = this._walkableBounds.minX + margin;
    const maxX = this._walkableBounds.maxX - margin;
    const minZ = this._walkableBounds.minZ + margin;
    const maxZ = this._walkableBounds.maxZ - margin;

    if (minX < maxX) {
      if (this.position.x < minX) {
        this.position.x = minX;
        if (this.velocity.x < 0) this.velocity.x = 0;
      } else if (this.position.x > maxX) {
        this.position.x = maxX;
        if (this.velocity.x > 0) this.velocity.x = 0;
      }
    }

    if (minZ < maxZ) {
      if (this.position.z < minZ) {
        this.position.z = minZ;
        if (this.velocity.z < 0) this.velocity.z = 0;
      } else if (this.position.z > maxZ) {
        this.position.z = maxZ;
        if (this.velocity.z > 0) this.velocity.z = 0;
      }
    }
  }

  _clampPitch() {
    if (this.viewMode === 'first') {
      this.pitch = clamp(this.pitch, FIRST_PERSON_PITCH_MIN, FIRST_PERSON_PITCH_MAX);
    } else {
      this.pitch = clamp(this.pitch, THIRD_PERSON_PITCH_MIN, THIRD_PERSON_PITCH_MAX);
    }
  }

  _updateCamera(dt) {
    if (this.viewMode === 'first') {
      const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
      const targetBobWeight =
        this.grounded && horizSpeed > 0.15
          ? clamp(horizSpeed / WALK_SPEED, 0, 1.35)
          : 0;

      if (dt > 0) {
        const bobDamp = 1 - Math.exp(-10 * dt);
        this.bobWeight += (targetBobWeight - this.bobWeight) * bobDamp;
        if (this.grounded && horizSpeed > 0.15) {
          this.bobPhase += horizSpeed * dt * 2.45;
        }
      }

      const bobY = Math.sin(this.bobPhase) * 0.036 * this.bobWeight;
      const bobX = Math.cos(this.bobPhase * 0.5) * 0.016 * this.bobWeight;

      this._right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));

      this.camera.position.set(
        this.position.x + this._right.x * bobX,
        this.visualY +
          EYE_HEIGHT -
          0.24 * this._crouchBlend -
          0.38 * this._sitBlend +
          this._landingDip * 0.55 +
          bobY,
        this.position.z + this._right.z * bobX
      );

      // Subtle iPhone Sensor-Shift OIS breathing (< 0.06 deg) keeping exact same angles
      if (dt > 0 && !this._cameraNeedsSnap) {
        const ois = computeOisMicroSway(this._oisTime, horizSpeed);
        this._euler.set(this.pitch + ois.pitch, this.yaw + ois.yaw, ois.roll, 'YXZ');
      } else {
        this._euler.set(this.pitch, this.yaw, 0, 'YXZ');
        this._cameraNeedsSnap = false;
      }
      this.camera.quaternion.setFromEuler(this._euler);
      return;
    }

    // 3rd-Person Over-the-Shoulder Camera with Lens-Aware Framing & BVH Pullback
    const targetFraming = THIRD_PERSON_FRAMING[this._lensMode] || THIRD_PERSON_FRAMING[DEFAULT_LENS];
    if (this._cameraNeedsSnap || dt <= 0) {
      this._tpDist = targetFraming.dist;
      this._tpPivotY = targetFraming.pivotY;
      this._tpHeightBias = targetFraming.heightBias;
      this._tpShoulderX = targetFraming.shoulderX;
      this._tpLookAhead = targetFraming.lookAhead;
    } else {
      const framingAlpha = 1 - Math.exp(-LENS_FRAMING_DAMP_RATE * dt);
      this._tpDist += (targetFraming.dist - this._tpDist) * framingAlpha;
      this._tpPivotY += (targetFraming.pivotY - this._tpPivotY) * framingAlpha;
      this._tpHeightBias += (targetFraming.heightBias - this._tpHeightBias) * framingAlpha;
      this._tpShoulderX += (targetFraming.shoulderX - this._tpShoulderX) * framingAlpha;
      this._tpLookAhead += (targetFraming.lookAhead - this._tpLookAhead) * framingAlpha;
    }

    const cosPitch = Math.cos(this.pitch);
    this._lookDir.set(
      -Math.sin(this.yaw) * cosPitch,
      Math.sin(this.pitch),
      -Math.cos(this.yaw) * cosPitch
    );
    this._right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));

    this._camPivot.set(
      this.position.x + this._right.x * this._tpShoulderX,
      this.visualY +
        this._tpPivotY -
        0.14 * this._crouchBlend -
        0.28 * this._sitBlend +
        this._landingDip * 0.35,
      this.position.z + this._right.z * this._tpShoulderX
    );

    // Ideal camera sits lens-scaled distance behind and above feet at level pitch
    this._camIdealPos
      .copy(this._camPivot)
      .addScaledVector(this._lookDir, -this._tpDist);
    this._camIdealPos.y += this._tpHeightBias;

    // Prevent camera from dipping below ground plane
    const minCamY = this.visualY + 0.32;
    if (this._camIdealPos.y < minCamY) {
      this._camIdealPos.y = minCamY;
    }

    // Raycast from player's upper chest/head to ideal camera position
    this._camRayOrigin.set(this.position.x, this.visualY + 1.52, this.position.z);
    this._camToIdeal.subVectors(this._camIdealPos, this._camRayOrigin);
    const idealRayLen = this._camToIdeal.length();

    let targetDist = idealRayLen;
    if (this.colliderBVH && idealRayLen > 0.05) {
      this._ray.origin.copy(this._camRayOrigin);
      this._ray.direction.copy(this._camToIdeal).multiplyScalar(1 / idealRayLen);
      const hit = this.colliderBVH.raycastFirst(this._ray, THREE.DoubleSide, 0.05, idealRayLen);
      if (hit && hit.distance < idealRayLen) {
        targetDist = clamp(hit.distance - CAMERA_WALL_MARGIN, THIRD_PERSON_MIN_DIST, idealRayLen);
      }
    }

    // Pull in rapidly when hitting a wall; ease back smoothly when clear
    if (this._cameraNeedsSnap || dt <= 0) {
      this._thirdCamDist = targetDist;
    } else {
      const distRate = targetDist < this._thirdCamDist ? 24 : 7.5;
      this._thirdCamDist += (targetDist - this._thirdCamDist) * (1 - Math.exp(-distRate * dt));
    }

    const desiredPos = this._camIdealPos;
    if (idealRayLen > 1e-4) {
      desiredPos
        .copy(this._camRayOrigin)
        .addScaledVector(this._camToIdeal, this._thirdCamDist / idealRayLen);
    }

    if (this._cameraNeedsSnap || dt <= 0) {
      this._thirdCamPos.copy(desiredPos);
      this._cameraNeedsSnap = false;
    } else {
      const posRate = targetDist < idealRayLen ? 24 : 15;
      this._thirdCamPos.lerp(desiredPos, 1 - Math.exp(-posRate * dt));
    }

    this.camera.position.copy(this._thirdCamPos);
    if (this._avatar?.root) {
      this._avatar.root.visible = this.viewMode === 'third' && this._thirdCamDist >= 0.78;
    }

    // Look slightly ahead along the player's aim direction through the shoulder pivot
    this._camLookTarget
      .copy(this._camPivot)
      .addScaledVector(this._lookDir, this._tpLookAhead);
    this.camera.lookAt(this._camLookTarget);
    if (dt > 0) {
      const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
      const ois = computeOisMicroSway(this._oisTime, horizSpeed);
      this._euler.set(ois.pitch, ois.yaw, ois.roll, 'YXZ');
      this._oisQuat.setFromEuler(this._euler);
      this.camera.quaternion.multiply(this._oisQuat);
    }
  }

  /**
   * Builds a cohesive stylized low-poly character avatar matching the plaza's
   * warm sandstone, terracotta, wood, and slate architectural palette.
   */
  _createAvatar() {
    const geometries = this._avatarResources.geometries;
    const materials = this._avatarResources.materials;

    const regGeo = (g) => {
      geometries.push(g);
      return g;
    };
    const regMat = (m) => {
      materials.push(m);
      return m;
    };

    const jacketMat = regMat(
      new THREE.MeshStandardMaterial({ color: 0x2a4563, roughness: 0.72, metalness: 0.05 })
    );
    const shirtMat = regMat(
      new THREE.MeshStandardMaterial({ color: 0xf2e2ce, roughness: 0.8, metalness: 0.0 })
    );
    const scarfMat = regMat(
      new THREE.MeshStandardMaterial({ color: 0xe85d3f, roughness: 0.7, metalness: 0.0 })
    );
    const pantsMat = regMat(
      new THREE.MeshStandardMaterial({ color: 0x333b45, roughness: 0.82, metalness: 0.05 })
    );
    const bootMat = regMat(
      new THREE.MeshStandardMaterial({ color: 0x6b442a, roughness: 0.7, metalness: 0.05 })
    );
    const packMat = regMat(
      new THREE.MeshStandardMaterial({ color: 0xb87a4b, roughness: 0.72, metalness: 0.05 })
    );
    const strapMat = regMat(
      new THREE.MeshStandardMaterial({ color: 0x73482b, roughness: 0.8, metalness: 0.05 })
    );
    const buckleMat = regMat(
      new THREE.MeshStandardMaterial({ color: 0xe3b582, roughness: 0.45, metalness: 0.35 })
    );
    const skinMat = regMat(
      new THREE.MeshStandardMaterial({ color: 0xebc09d, roughness: 0.78, metalness: 0.0 })
    );
    const hairMat = regMat(
      new THREE.MeshStandardMaterial({ color: 0x3d291d, roughness: 0.85, metalness: 0.0 })
    );
    const eyeMat = regMat(
      new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.4, metalness: 0.0 })
    );
    const shadowMat = regMat(
      new THREE.MeshBasicMaterial({
        color: 0x1a1410,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      })
    );

    const enableShadow = (mesh) => {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      return mesh;
    };

    const root = new THREE.Group();
    root.name = 'PlayerAvatar';

    // Subtle ground contact shadow disc
    const shadowDisc = new THREE.Mesh(regGeo(new THREE.CircleGeometry(0.32, 18)), shadowMat);
    shadowDisc.rotation.x = -Math.PI / 2;
    shadowDisc.position.y = 0.018;
    shadowDisc.renderOrder = 1;
    root.add(shadowDisc);

    const bodyRoot = new THREE.Group();
    root.add(bodyRoot);

    const proceduralGroup = new THREE.Group();
    bodyRoot.add(proceduralGroup);

    // Legs (pivoted at hips, y = 0.76)
    const legGeo = regGeo(new THREE.BoxGeometry(0.145, 0.62, 0.165));
    const bootGeo = regGeo(new THREE.BoxGeometry(0.155, 0.14, 0.23));

    const makeLeg = (xOffset) => {
      const pivot = new THREE.Group();
      pivot.position.set(xOffset, 0.76, 0);

      const leg = enableShadow(new THREE.Mesh(legGeo, pantsMat));
      leg.position.set(0, -0.31, 0);
      pivot.add(leg);

      const boot = enableShadow(new THREE.Mesh(bootGeo, bootMat));
      boot.position.set(0, -0.69, -0.025);
      pivot.add(boot);

      return pivot;
    };

    const leftLeg = makeLeg(-0.105);
    const rightLeg = makeLeg(0.105);
    proceduralGroup.add(leftLeg, rightLeg);

    // Upper body group (pivoted at waist for subtle sprint lean)
    const upperBody = new THREE.Group();
    upperBody.position.set(0, 0.76, 0);
    proceduralGroup.add(upperBody);

    // Torso / Jacket
    const torso = enableShadow(
      new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.42, 0.54, 0.24)), jacketMat)
    );
    torso.position.set(0, 0.28, 0);
    upperBody.add(torso);

    // Warm cream inner shirt front panel
    const shirtFront = enableShadow(
      new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.14, 0.46, 0.02)), shirtMat)
    );
    shirtFront.position.set(0, 0.29, -0.118);
    upperBody.add(shirtFront);

    // Terracotta scarf/collar accent matching plaza roofs
    const scarf = enableShadow(
      new THREE.Mesh(regGeo(new THREE.CylinderGeometry(0.145, 0.175, 0.09, 10)), scarfMat)
    );
    scarf.position.set(0, 0.56, 0);
    upperBody.add(scarf);

    // Stylized traveler backpack (+Z back of torso)
    const backpack = enableShadow(
      new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.30, 0.38, 0.15)), packMat)
    );
    backpack.position.set(0, 0.30, 0.185);
    upperBody.add(backpack);

    const packFlap = enableShadow(
      new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.31, 0.12, 0.165)), strapMat)
    );
    packFlap.position.set(0, 0.45, 0.185);
    upperBody.add(packFlap);

    const buckle = enableShadow(
      new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.06, 0.05, 0.02)), buckleMat)
    );
    buckle.position.set(0, 0.38, 0.268);
    upperBody.add(buckle);

    // Arms (pivoted at shoulders)
    const sleeveGeo = regGeo(new THREE.BoxGeometry(0.125, 0.44, 0.135));
    const handGeo = regGeo(new THREE.BoxGeometry(0.10, 0.11, 0.10));

    const makeArm = (xOffset) => {
      const pivot = new THREE.Group();
      pivot.position.set(xOffset, 0.50, 0);

      const sleeve = enableShadow(new THREE.Mesh(sleeveGeo, jacketMat));
      sleeve.position.set(0, -0.22, 0);
      pivot.add(sleeve);

      const hand = enableShadow(new THREE.Mesh(handGeo, skinMat));
      hand.position.set(0, -0.48, 0);
      pivot.add(hand);

      return pivot;
    };

    const leftArm = makeArm(-0.275);
    const rightArm = makeArm(0.275);
    upperBody.add(leftArm, rightArm);

    // Head (pivoted at neck)
    const headPivot = new THREE.Group();
    headPivot.position.set(0, 0.61, 0);
    upperBody.add(headPivot);

    const headMesh = enableShadow(
      new THREE.Mesh(regGeo(new THREE.IcosahedronGeometry(0.155, 1)), skinMat)
    );
    headMesh.position.set(0, 0.14, 0);
    headMesh.scale.set(0.96, 1.04, 0.98);
    headPivot.add(headMesh);

    // Stylized hair cap + top tuft
    const hairCap = enableShadow(
      new THREE.Mesh(
        regGeo(new THREE.SphereGeometry(0.162, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.56)),
        hairMat
      )
    );
    hairCap.position.set(0, 0.16, 0.015);
    hairCap.rotation.x = 0.22;
    headPivot.add(hairCap);

    const hairBack = enableShadow(
      new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.24, 0.14, 0.10)), hairMat)
    );
    hairBack.position.set(0, 0.13, 0.115);
    headPivot.add(hairBack);

    // Minimal charming eyes on front (-Z)
    const eyeGeo = regGeo(new THREE.BoxGeometry(0.028, 0.032, 0.016));
    const leftEye = new THREE.Mesh(eyeGeo, eyeMat);
    leftEye.position.set(-0.052, 0.145, -0.142);
    const rightEye = new THREE.Mesh(eyeGeo, eyeMat);
    rightEye.position.set(0.052, 0.145, -0.142);
    headPivot.add(leftEye, rightEye);

    const customModelPivot = new THREE.Group();
    customModelPivot.name = 'CustomPlayerAvatarPivot';
    bodyRoot.add(customModelPivot);

    return {
      root,
      bodyRoot,
      proceduralGroup,
      customModelPivot,
      hasCustomModel: false,
      mixer: null,
      actions: null,
      animWeights: { idle: 1, walk: 0, run: 0, sneak: 0, jump: 0, wave: 0, sit: 0 },
      upperBody,
      leftLeg,
      rightLeg,
      leftArm,
      rightArm,
      headPivot,
      shadowDisc,
    };
  }

  _loadCustomAvatar(url) {
    const loader = createSharedGLTFLoader();
    loader.load(
      url,
      (gltf) => {
        if (!this._avatar?.customModelPivot || !gltf?.scene) return;
        const model = gltf.scene;
        let hasSkinnedMesh = false;

        model.traverse((child) => {
          if (!child.isMesh) return;
          if (child.isSkinnedMesh) {
            hasSkinnedMesh = true;
            child.frustumCulled = false;
          }
          child.castShadow = true;
          child.receiveShadow = true;
          if (child.geometry) {
            this._avatarResources.geometries.push(child.geometry);
          }
          if (child.material) {
            const mats = Array.isArray(child.material) ? child.material : [child.material];
            for (const mat of mats) {
              if ('roughness' in mat && typeof mat.roughness === 'number') {
                mat.roughness = Math.max(mat.roughness, 0.78);
              }
              if ('metalness' in mat && typeof mat.metalness === 'number') {
                mat.metalness = 0.0;
              }
              this._avatarResources.materials.push(mat);
            }
          }
        });

        // Static non-skinned models get auto-grounded; pre-normalized SkinnedMeshes stay at exact skeleton origin
        if (!hasSkinnedMesh) {
          model.updateMatrixWorld(true);
          const box = new THREE.Box3().setFromObject(model);
          const size = new THREE.Vector3();
          const center = new THREE.Vector3();
          box.getSize(size);
          box.getCenter(center);
          if (size.y > 0.05) {
            const scale = CAPSULE_HEIGHT / size.y;
            model.scale.setScalar(scale);
            model.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
          }
        }

        // Bind all 6 skeletal animations (Idle / Walk / Run / Sneak / Jump / Wave) via Three.js AnimationMixer
        if (Array.isArray(gltf.animations) && gltf.animations.length > 0) {
          const mixer = new THREE.AnimationMixer(model);
          const findClip = (name) =>
            gltf.animations.find((c) => c.name.toLowerCase() === name.toLowerCase()) ||
            gltf.animations.find((c) => c.name.toLowerCase().includes(name.toLowerCase())) ||
            null;

          const makeAction = (clip, initialWeight, loopMode = THREE.LoopRepeat) => {
            if (!clip) return null;
            const act = mixer.clipAction(clip);
            act.setLoop(loopMode, loopMode === THREE.LoopOnce ? 1 : Infinity);
            act.clampWhenFinished = loopMode === THREE.LoopOnce;
            act.enabled = true;
            act.setEffectiveTimeScale(1);
            act.setEffectiveWeight(initialWeight);
            act.play();
            return act;
          };

          const actions = {
            idle: makeAction(findClip('Idle') || gltf.animations[0], 1.0),
            walk: makeAction(findClip('Walk'), 0.0),
            run: makeAction(findClip('Run'), 0.0),
            sneak: makeAction(findClip('Sneak'), 0.0),
            jump: makeAction(findClip('Jump'), 0.0, THREE.LoopOnce),
            wave: makeAction(findClip('Wave'), 0.0, THREE.LoopOnce),
            sit: makeAction(findClip('Sit'), 0.0),
          };

          // Both captured gaits start on left heel strike. Drive their phase
          // together so blending at the start of a run keeps the same lead foot.
          actions.walk?.setEffectiveTimeScale(0);
          actions.run?.setEffectiveTimeScale(0);

          mixer.update(0);
          this._avatar.mixer = mixer;
          this._avatar.actions = actions;
          this._avatar.animWeights = { idle: 1, walk: 0, run: 0, sneak: 0, jump: 0, wave: 0, sit: 0 };
        }

        this._avatar.customModelPivot.add(model);
        this._avatar.proceduralGroup.visible = false;
        this._avatar.hasCustomModel = true;
      },
      undefined,
      (err) => {
        console.warn('[WalkController] Could not load custom player avatar GLB, keeping fallback:', err);
      }
    );
  }

  _syncAvatar(dt, horizSpeed) {
    const a = this._avatar;
    a.root.position.set(this.position.x, this.visualY, this.position.z);

    // Smoothly rotate avatar toward horizontal movement direction & measure angular velocity for turn banking
    const prevAvatarYaw = this.avatarYaw;
    if (horizSpeed > 0.18) {
      const targetYaw = Math.atan2(-this.velocity.x, -this.velocity.z);
      if (dt > 0) {
        const turnAlpha = 1 - Math.exp(-12 * dt);
        this.avatarYaw += shortestAngleDelta(this.avatarYaw, targetYaw) * turnAlpha;
      } else {
        this.avatarYaw = targetYaw;
      }
    }
    a.root.rotation.y = this.avatarYaw;

    // Natural turn banking roll (lean inward into corners when walking/running, max ±0.08 rad)
    const omegaY = dt > 1e-4 ? shortestAngleDelta(prevAvatarYaw, this.avatarYaw) / dt : 0;
    const bankSpeedFactor = this.grounded ? smoothstep(0.6, SPRINT_SPEED * 0.85, horizSpeed) : 0;
    const targetBank = clamp(omegaY * bankSpeedFactor * 0.032, -0.08, 0.08);
    if (dt > 0) {
      this._turnBank += (targetBank - this._turnBank) * (1 - Math.exp(-9 * dt));
    } else {
      this._turnBank = 0;
    }

    // Fade contact shadow slightly when jumping higher
    const targetJump = this.grounded ? 0 : 1;
    if (dt > 0) {
      this.jumpBlend += (targetJump - this.jumpBlend) * (1 - Math.exp(-14 * dt));
      this.idleTime += dt;
      if (this.grounded && horizSpeed > 0.12) {
        this.animPhase += horizSpeed * dt * 2.8;
      }
      if (!this.grounded || horizSpeed > 0.45) {
        this._waveTimer = 0;
      } else if (this._waveTimer > 0) {
        this._waveTimer = Math.max(0, this._waveTimer - dt);
      }
    }

    const walkAmp = clamp(horizSpeed / WALK_SPEED, 0, 1.45);
    const groundWeight = 1 - this.jumpBlend;

    if (a.hasCustomModel && a.mixer && a.actions) {
      // Smooth 7-clip exponential weight cross-fading: Idle, Walk, Run, Sneak, Jump, Wave, Sit
      const moveBlend = smoothstep(0.12, 1.20, horizSpeed);
      const runBlend = smoothstep(WALK_SPEED * 1.05, SPRINT_SPEED * 0.85, horizSpeed);

      const tSit = a.actions.sit ? this._sitBlend : 0;
      const tActive = 1 - tSit;
      const tJump = this.jumpBlend * tActive;
      const tGround = (1 - this.jumpBlend) * tActive;
      const waveFade = this._waveTimer > 0 ? smoothstep(0.0, 0.18, this._waveTimer) : 0;
      const tWave = a.actions.wave ? tGround * waveFade : 0;
      const tLoco = tGround * (1 - waveFade);

      let tIdle = 0;
      let tWalk = 0;
      let tRun = 0;
      let tSneak = 0;

      if (this.isCrouching && a.actions.sneak && !this.isSitting) {
        const sneakBias = 0.75 + 0.25 * moveBlend;
        tSneak = tLoco * sneakBias;
        tIdle = tLoco * (1 - sneakBias);
      } else {
        tIdle = tLoco * (1 - moveBlend);
        tWalk = tLoco * moveBlend * (1 - runBlend);
        tRun = tLoco * moveBlend * runBlend;
      }

      const blendRate = dt > 0 ? 1 - Math.exp(-11 * dt) : 1;
      const w = a.animWeights;
      w.idle += (tIdle - w.idle) * blendRate;
      w.walk += (tWalk - w.walk) * blendRate;
      w.run += (tRun - w.run) * blendRate;
      w.sneak += (tSneak - w.sneak) * blendRate;
      w.jump += (tJump - w.jump) * blendRate;
      w.wave += (tWave - w.wave) * blendRate;
      w.sit += (tSit - w.sit) * blendRate;

      const sumW = Math.max(1e-4, w.idle + w.walk + w.run + w.sneak + w.jump + w.wave + w.sit);
      const nIdle = w.idle / sumW;
      const nWalk = w.walk / sumW;
      const nRun = w.run / sumW;
      const nSneak = w.sneak / sumW;
      const nJump = w.jump / sumW;
      const nWave = w.wave / sumW;
      const nSit = w.sit / sumW;

      const walkDuration = a.actions.walk?.getClip().duration || 1;
      const runDuration = a.actions.run?.getClip().duration || 1;
      const walkCycles = clamp(horizSpeed / CAPTURE_WALK_SPEED, 0, 1.95) / walkDuration;
      const runCycles = clamp(horizSpeed / CAPTURE_RUN_SPEED, 0, 1.85) / runDuration;
      if (this.grounded) {
        const cyclesPerSecond = THREE.MathUtils.lerp(walkCycles, runCycles, runBlend);
        this.gaitPhase = (this.gaitPhase + dt * cyclesPerSecond) % 1;
      }

      if (a.actions.idle) {
        a.actions.idle.setEffectiveWeight(nIdle);
      }
      if (a.actions.walk) {
        a.actions.walk.setEffectiveWeight(nWalk);
        a.actions.walk.time = this.gaitPhase * walkDuration;
      }
      if (a.actions.run) {
        a.actions.run.setEffectiveWeight(nRun);
        a.actions.run.time = this.gaitPhase * runDuration;
      }
      if (a.actions.sneak) {
        a.actions.sneak.setEffectiveWeight(nSneak);
        const sneakScale = horizSpeed > 0.12 ? clamp(horizSpeed / 0.95, 0.45, 1.50) : 0.04;
        a.actions.sneak.setEffectiveTimeScale(sneakScale);
      }
      if (a.actions.jump) {
        a.actions.jump.setEffectiveWeight(nJump);
      }
      if (a.actions.wave) {
        a.actions.wave.setEffectiveWeight(nWave);
      }
      if (a.actions.sit) {
        a.actions.sit.setEffectiveWeight(nSit);
      }

      if (dt > 0) {
        a.mixer.update(dt);

        // Gait-synced limestone footsteps: fire exactly on L (0.0) & R (0.5) heel strikes!
        if (this._stepCooldown > 0) {
          this._stepCooldown = Math.max(0, this._stepCooldown - dt);
        }
        if (this.grounded && !this.isSitting && horizSpeed > 0.45 && this._audioCallbacks.onFootstep) {
          let activeMode = 'walk';
          let activeAct = a.actions.walk;
          if (nRun > nWalk && nRun > nSneak && a.actions.run) {
            activeMode = 'run';
            activeAct = a.actions.run;
          } else if (nSneak > nWalk && nSneak > nRun && a.actions.sneak) {
            activeMode = 'sneak';
            activeAct = a.actions.sneak;
          }
          const clipDur = activeAct?.getClip?.()?.duration || 1.0;
          if (activeAct && clipDur > 0.05) {
            const phase = (activeAct.time % clipDur) / clipDur;
            const half = phase < 0.5 ? 0 : 1;
            if (this._lastStepHalf !== -1 && half !== this._lastStepHalf && this._stepCooldown <= 0) {
              this._audioCallbacks.onFootstep({ mode: activeMode, foot: half === 0 ? 'L' : 'R' });
              this._stepCooldown = activeMode === 'run' ? 0.16 : 0.22;
            }
            this._lastStepHalf = half;
          }
        } else {
          this._lastStepHalf = -1;
        }
      }
      // Apply soft landing compression dip & subtle corner turn-banking roll
      a.bodyRoot.position.y = this._landingDip;
      a.customModelPivot.rotation.set(0, 0, this._turnBank);
    } else if (a.hasCustomModel) {
      // Fallback subtle motion for static unrigged GLB
      const walkBounce = Math.abs(Math.sin(this.animPhase)) * 0.042 * walkAmp;
      const idleBreath = Math.sin(this.idleTime * 2.2) * 0.008 * (1 - clamp(walkAmp, 0, 1));
      const swagger = Math.sin(this.animPhase) * 0.042 * walkAmp * groundWeight;
      const strideTwist = Math.sin(this.animPhase) * 0.048 * walkAmp * groundWeight;
      const forwardLean = (-0.055 * walkAmp * groundWeight) + (-0.07 * this.jumpBlend);
      a.bodyRoot.position.y = (walkBounce + idleBreath) * groundWeight;
      a.customModelPivot.rotation.set(forwardLean, strideTwist, swagger);
    } else {
      // Procedural fallback avatar limb animation
      const walkLegAngle = Math.sin(this.animPhase) * 0.62 * walkAmp;
      const walkArmAngle = -Math.sin(this.animPhase) * 0.52 * walkAmp;
      const walkBounce = Math.abs(Math.sin(this.animPhase)) * 0.042 * walkAmp;
      const idleBreath = Math.sin(this.idleTime * 2.2) * 0.008 * (1 - clamp(walkAmp, 0, 1));

      const jumpLeftLeg = 0.36;
      const jumpRightLeg = -0.28;
      const jumpArmForward = 0.34;
      const jumpArmOut = 0.24;

      a.leftLeg.rotation.x = walkLegAngle * groundWeight + jumpLeftLeg * this.jumpBlend;
      a.rightLeg.rotation.x = -walkLegAngle * groundWeight + jumpRightLeg * this.jumpBlend;

      a.leftArm.rotation.x = walkArmAngle * groundWeight + jumpArmForward * this.jumpBlend;
      a.rightArm.rotation.x = -walkArmAngle * groundWeight + jumpArmForward * this.jumpBlend;
      a.leftArm.rotation.z = -0.05 - jumpArmOut * this.jumpBlend;
      a.rightArm.rotation.z = 0.05 + jumpArmOut * this.jumpBlend;

      a.upperBody.rotation.x = -0.065 * walkAmp * groundWeight;
      a.bodyRoot.position.y = (walkBounce + idleBreath) * groundWeight;
      a.headPivot.rotation.x = clamp(this.pitch * 0.22, -0.25, 0.25);
    }

    // Scale contact shadow down slightly when airborne
    const shadowScale = 1 - 0.35 * this.jumpBlend;
    a.shadowDisc.scale.set(shadowScale, shadowScale, 1);
  }

  _bindEvents() {
    this._onKeyDown = (e) => {
      if (this._inputPaused || isEditableElement(e.target)) return;

      const code = e.code;
      if (
        code === 'Space' ||
        code === 'ArrowUp' ||
        code === 'ArrowDown' ||
        code === 'ArrowLeft' ||
        code === 'ArrowRight'
      ) {
        e.preventDefault();
      }

      if (code === 'Space' && !e.repeat) {
        this._jumpQueued = true;
        this._waveTimer = 0;
      }

      if (code === 'KeyC' && !e.repeat) {
        this.toggleCrouch();
      }

      if (code === 'KeyE' && !e.repeat) {
        this.triggerWave();
      }

      if (code === 'KeyV' && !e.repeat) {
        this.toggleViewMode();
      }

      this._keys.add(code);
    };

    this._onKeyUp = (e) => {
      this._keys.delete(e.code);
    };

    this._onWindowBlur = () => {
      this._keys.clear();
      this._jumpQueued = false;
      this._isDragging = false;
      this._dragPointerId = null;
      this._resetLookVelocity();
    };

    this._onVisibilityChange = () => {
      if (document.hidden) {
        this._onWindowBlur();
      }
    };

    this._onPointerLockChange = () => {
      const nowLocked = this.isLocked();
      if (nowLocked === this.locked) return;
      this.locked = nowLocked;
      if (nowLocked) {
        this._isDragging = false;
        this._dragPointerId = null;
        this._resetLookVelocity();
      }
      for (const cb of this._lockListeners) {
        try {
          cb(nowLocked);
        } catch (err) {
          console.error('[WalkController] onLockChange callback error:', err);
        }
      }
    };

    this._onLockedMouseMove = (e) => {
      if (!this.isLocked()) return;
      const mx = Number.isFinite(e.movementX) ? e.movementX : 0;
      const my = Number.isFinite(e.movementY) ? e.movementY : 0;
      // Guard against occasional browser Pointer Lock first-frame spike bugs
      if (Math.abs(mx) > 350 || Math.abs(my) > 350) return;

      const clampedX = clamp(mx, -MAX_MOUSE_DELTA, MAX_MOUSE_DELTA);
      const clampedY = clamp(my, -MAX_MOUSE_DELTA, MAX_MOUSE_DELTA);

      this.yaw -= clampedX * POINTER_LOCK_SENSITIVITY;
      this.pitch -= clampedY * POINTER_LOCK_SENSITIVITY;
      this._clampPitch();
    };

    this._onPointerDown = (e) => {
      if (this._inputPaused || this.isLocked()) return;
      // Left button (0), right button (2), or touch pointer
      if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 2) return;

      this._resetLookVelocity();
      this._isDragging = true;
      this._dragPointerId = e.pointerId;
      this._dragMoved = false;
      this._lastPointerX = e.clientX;
      this._lastPointerY = e.clientY;
    };

    this._onPointerMove = (e) => {
      if (this._inputPaused || this.isLocked() || !this._isDragging) return;
      if (this._dragPointerId !== null && e.pointerId !== this._dragPointerId) return;

      const dx = e.clientX - this._lastPointerX;
      const dy = e.clientY - this._lastPointerY;
      this._lastPointerX = e.clientX;
      this._lastPointerY = e.clientY;

      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
        this._dragMoved = true;
      }

      this._applyTouchLookDelta(dx, dy, false);
    };

    this._onPointerUp = (e) => {
      if (this._dragPointerId !== null && e.pointerId !== this._dragPointerId) return;
      this._isDragging = false;
      this._dragPointerId = null;
    };

    this._onContextMenu = (e) => {
      if (this._dragMoved || this.isLocked()) {
        e.preventDefault();
      }
    };

    window.addEventListener('keydown', this._onKeyDown, { passive: false });
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', this._onWindowBlur);
    document.addEventListener('visibilitychange', this._onVisibilityChange);
    document.addEventListener('pointerlockchange', this._onPointerLockChange);
    document.addEventListener('mousemove', this._onLockedMouseMove, { passive: true });

    this.domElement.addEventListener('pointerdown', this._onPointerDown, { passive: true });
    window.addEventListener('pointermove', this._onPointerMove, { passive: true });
    window.addEventListener('pointerup', this._onPointerUp, { passive: true });
    window.addEventListener('pointercancel', this._onPointerUp, { passive: true });
    this.domElement.addEventListener('contextmenu', this._onContextMenu);
  }

  dispose() {
    this._resetLookVelocity();
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('blur', this._onWindowBlur);
    document.removeEventListener('visibilitychange', this._onVisibilityChange);
    document.removeEventListener('pointerlockchange', this._onPointerLockChange);
    document.removeEventListener('mousemove', this._onLockedMouseMove);

    this.domElement.removeEventListener('pointerdown', this._onPointerDown);
    window.removeEventListener('pointermove', this._onPointerMove);
    window.removeEventListener('pointerup', this._onPointerUp);
    window.removeEventListener('pointercancel', this._onPointerUp);
    this.domElement.removeEventListener('contextmenu', this._onContextMenu);

    this.unlockPointer();
    if (this._bvhWorker) {
      this._bvhWorker.terminate();
      this._bvhWorker = null;
    }
    this._bvhWorkerPending.clear();
    this._disposeCollider();
    for (const entry of this._colliderCache.values()) {
      if (entry.geometry) {
        entry.geometry.boundsTree = null;
        entry.geometry.dispose();
      }
    }
    this._colliderCache.clear();

    if (this._avatar?.mixer) {
      this._avatar.mixer.stopAllAction();
      this._avatar.mixer = null;
    }
    if (this._avatar?.root) {
      this.scene.remove(this._avatar.root);
    }
    for (const geo of this._avatarResources.geometries) {
      geo.dispose();
    }
    for (const mat of this._avatarResources.materials) {
      mat.dispose();
    }
    this._avatarResources.geometries.length = 0;
    this._avatarResources.materials.length = 0;

    this._keys.clear();
    this._lockListeners.clear();
    this._viewModeListeners.clear();
  }
}
