import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { HandNoiseFilter } from './handNoiseFilter.js';

/**
 * Kinematic hand retargeting solver for 21 MediaPipe worldLandmarks -> 3D rigged hand.
 *
 * - Loads ./models/rigged_hand.glb (with DRACOLoader) and falls back safely to a
 *   studio-shaded procedural articulated 3D hand if the GLB is not yet present.
 * - Auto-discovers & logs bones + morph targets, calibrating local curl/splay axes
 *   from each bone's rest geometry so any Blender/Mixamo/OpenXR orientation works cleanly.
 * - Drives wrist orientation, 5x3 finger joints + thumb CMC opposition, and skin crease morphs
 *   with anatomical angle clamping and frame-rate-independent quaternion SLERP.
 */

const DEFAULT_MODEL_URL = './models/rigged_hand.glb';

const FINGER_LANDMARK_INDICES = {
  thumb: [1, 2, 3, 4],
  index: [5, 6, 7, 8],
  middle: [9, 10, 11, 12],
  ring: [13, 14, 15, 16],
  pinky: [17, 18, 19, 20],
};

const FINGER_ALIASES = {
  thumb: ['thumb', 'pulgar', 'pollex'],
  index: ['index', 'indice', 'ind'],
  middle: ['middle', 'medio', 'corazon', 'mid'],
  ring: ['ring', 'anular'],
  pinky: ['pinky', 'little', 'menique', 'meñique', 'pinkie'],
};

const WRIST_ALIASES = ['wrist', 'hand', 'palm', 'muneca', 'muñeca', 'root_hand'];

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function toVec3(lm, mirrorX = true) {
  return new THREE.Vector3(mirrorX ? -lm.x : lm.x, -lm.y, -lm.z);
}

// Natural resting finger splay angles (radians) in hand.L space (thumb=-X, pinky=+X)
// Subtracted from rawSplay so resting open fingers do not double-splay or cross
const FINGER_REST_SPLAY = {
  index: 0.14,
  middle: 0.0,
  ring: -0.1,
  pinky: -0.22,
};

function signedAngleBetween(v1, v2, planeNormal) {
  const n = planeNormal.clone().normalize();
  const a = v1.clone().addScaledVector(n, -v1.dot(n));
  const b = v2.clone().addScaledVector(n, -v2.dot(n));
  if (a.lengthSq() < 1e-6 || b.lengthSq() < 1e-6) return 0;
  a.normalize();
  b.normalize();
  const cross = new THREE.Vector3().crossVectors(a, b);
  const sin = cross.dot(n);
  const cos = clamp(a.dot(b), -1, 1);
  return Math.atan2(sin, cos);
}

function normalizeName(name) {
  return String(name || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/**
 * Matches bone list to canonical hand slots:
 * wrist, thumb: [cmc, mcp, ip], index/middle/ring/pinky: [mcp, pip, dip]
 */
function autoMapHandBones(bones) {
  const mapping = {
    wrist: null,
    thumb: [null, null, null],
    index: [null, null, null],
    middle: [null, null, null],
    ring: [null, null, null],
    pinky: [null, null, null],
  };

  // Find wrist / root hand bone
  for (const b of bones) {
    const n = normalizeName(b.name);
    if (WRIST_ALIASES.some((alias) => n.includes(alias)) && !n.includes('tip')) {
      mapping.wrist = b;
      break;
    }
  }
  if (!mapping.wrist && bones.length > 0) {
    mapping.wrist = bones[0];
  }

  // Match each finger's chain of bones
  for (const finger of Object.keys(FINGER_ALIASES)) {
    const aliases = FINGER_ALIASES[finger];
    const candidates = bones.filter((b) => {
      const n = normalizeName(b.name);
      return aliases.some((a) => n.includes(a)) && !n.includes('tip') && !n.includes('end');
    });

    if (candidates.length === 0) continue;

    // Sort hierarchically (parent depth) then alphabetically/numerically
    const getDepth = (obj) => {
      let d = 0;
      let cur = obj;
      while (cur.parent) {
        d += 1;
        cur = cur.parent;
      }
      return d;
    };
    candidates.sort((a, b) => getDepth(a) - getDepth(b) || a.name.localeCompare(b.name));

    // If a rig includes 4 bones (metacarpal + 3 phalanges), use the last 3 for non-thumb fingers
    let selected = candidates;
    if (finger !== 'thumb' && candidates.length >= 4) {
      selected = candidates.slice(candidates.length - 3);
    } else if (candidates.length > 3) {
      selected = candidates.slice(0, 3);
    }

    for (let i = 0; i < Math.min(3, selected.length); i++) {
      mapping[finger][i] = selected[i];
    }
  }

  return mapping;
}

/**
 * Discovers morph targets across all meshes and maps them to biomechanical drivers.
 */
function autoMapMorphTargets(root) {
  const bindings = [];
  const allNames = [];

  root.traverse((obj) => {
    if (!obj.isMesh || !obj.morphTargetDictionary || !obj.morphTargetInfluences) return;
    const dict = obj.morphTargetDictionary;
    for (const [rawKey, index] of Object.entries(dict)) {
      allNames.push(`${obj.name || 'Mesh'}:${rawKey}`);
      const k = normalizeName(rawKey);
      let driver = null;

      if (k.includes('pinch') || k.includes('pinza')) driver = 'pinch';
      else if (k.includes('fist') || k.includes('puno') || k.includes('cerrar')) driver = 'fist';
      else if (k.includes('thenar') || k.includes('tenar')) driver = 'thenarFold';
      else if (k.includes('knuckle') || k.includes('nudillo')) driver = 'knuckleTension';
      else if (k.includes('finger') && (k.includes('crease') || k.includes('fold')))
        driver = 'fingerCrease';
      else if (k.includes('palm') || k.includes('palma') || k.includes('fold') || k.includes('pliegue'))
        driver = 'palmFold';
      else if (k.includes('spread') || k.includes('abduct')) driver = 'spread';
      else if (k.includes('thumb') || k.includes('pulgar')) driver = 'thumbCrease';
      else if (k.includes('index') || k.includes('indice')) driver = 'indexCrease';
      else if (k.includes('middle') || k.includes('medio')) driver = 'middleCrease';
      else if (k.includes('ring') || k.includes('anular')) driver = 'ringCrease';
      else if (k.includes('pinky') || k.includes('little') || k.includes('menique'))
        driver = 'pinkyCrease';
      else if (k.includes('flex') || k.includes('curl') || k.includes('crease'))
        driver = 'fingerCrease';

      if (driver) {
        bindings.push({
          mesh: obj,
          index,
          rawKey,
          driver,
        });
      }
    }
  });

  return { bindings, allNames };
}

/**
 * Builds a clean studio-shaded procedural articulated 3D hand fallback
 * so the top-left 3D view works immediately even before rigged_hand.glb is placed.
 */
function createProceduralArticulatedHand() {
  const root = new THREE.Group();
  root.name = 'ProceduralHandFallback';

  const skinMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#d8a78c'),
    roughness: 0.48,
    metalness: 0.04,
  });
  const creaseMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#b67d62'),
    roughness: 0.62,
    metalness: 0.02,
  });

  const wrist = new THREE.Group();
  wrist.name = 'Wrist';
  root.add(wrist);

  // Sculpted palm block
  const palmGeo = new THREE.BoxGeometry(0.082, 0.092, 0.026);
  const palmMesh = new THREE.Mesh(palmGeo, skinMat);
  palmMesh.position.set(0, 0.048, 0);
  palmMesh.castShadow = true;
  palmMesh.receiveShadow = true;
  wrist.add(palmMesh);

  // Subtle palmar crease indicator bar
  const palmCreaseGeo = new THREE.BoxGeometry(0.068, 0.004, 0.028);
  const palmCrease = new THREE.Mesh(palmCreaseGeo, creaseMat);
  palmCrease.position.set(0, 0.064, 0.001);
  wrist.add(palmCrease);

  const fingerSpecs = [
    { name: 'thumb', base: [-0.044, 0.024, 0.01], lengths: [0.032, 0.028, 0.024], radii: [0.011, 0.0095, 0.008], tiltZ: 0.52 },
    { name: 'index', base: [-0.03, 0.096, 0], lengths: [0.038, 0.024, 0.019], radii: [0.0095, 0.0085, 0.0072], tiltZ: 0.06 },
    { name: 'middle', base: [-0.009, 0.099, 0], lengths: [0.042, 0.027, 0.021], radii: [0.01, 0.0088, 0.0075], tiltZ: 0.01 },
    { name: 'ring', base: [0.013, 0.096, 0], lengths: [0.039, 0.025, 0.02], radii: [0.0092, 0.0082, 0.007], tiltZ: -0.04 },
    { name: 'pinky', base: [0.033, 0.091, 0], lengths: [0.031, 0.02, 0.017], radii: [0.008, 0.0072, 0.0062], tiltZ: -0.1 },
  ];

  const bones = [wrist];

  for (const spec of fingerSpecs) {
    let parent = wrist;
    for (let j = 0; j < 3; j++) {
      const joint = new THREE.Group();
      joint.name = `${spec.name}_0${j + 1}`;
      if (j === 0) {
        joint.position.set(spec.base[0], spec.base[1], spec.base[2]);
        joint.rotation.z = spec.tiltZ;
      } else {
        joint.position.set(0, spec.lengths[j - 1], 0);
      }
      parent.add(joint);
      bones.push(joint);

      const segLen = spec.lengths[j];
      const rBot = spec.radii[j];
      const rTop = rBot * 0.86;
      const segGeo = new THREE.CylinderGeometry(rTop, rBot, segLen, 14);
      const segMesh = new THREE.Mesh(segGeo, skinMat);
      segMesh.position.set(0, segLen * 0.5, 0);
      segMesh.castShadow = true;
      segMesh.receiveShadow = true;
      joint.add(segMesh);

      const knuckleGeo = new THREE.SphereGeometry(rBot * 1.03, 12, 10);
      const knuckleMesh = new THREE.Mesh(knuckleGeo, j > 0 ? creaseMat : skinMat);
      knuckleMesh.castShadow = true;
      joint.add(knuckleMesh);

      if (j === 2) {
        const tipGeo = new THREE.SphereGeometry(rTop, 12, 10);
        const tipMesh = new THREE.Mesh(tipGeo, skinMat);
        tipMesh.position.set(0, segLen, 0);
        tipMesh.castShadow = true;
        joint.add(tipMesh);
      }

      parent = joint;
    }
  }

  return { root, bones, isFallback: true };
}

export class HandRetargeter {
  constructor({ modelUrl = DEFAULT_MODEL_URL, onModelStatus = () => {} } = {}) {
    this.modelUrl = modelUrl;
    this.onModelStatus = onModelStatus;

    this.container = new THREE.Group();
    this.container.name = 'HandRigContainer';

    this.handRoot = null;
    this.isFallbackModel = false;
    this.boneMap = null;
    this.boneCalib = new Map();
    this.morphBindings = [];
    this._handMaterials = [];
    this._targetEmissiveColor = new THREE.Color(0x000000);
    this._targetEmissiveIntensity = 0;
    this._baseScale = 1;
    this._baseCenter = new THREE.Vector3();
    this.morphValues = {
      palmFold: 0,
      thenarFold: 0,
      knuckleTension: 0,
      fingerCrease: 0,
      thumbCrease: 0,
      indexCrease: 0,
      middleCrease: 0,
      ringCrease: 0,
      pinkyCrease: 0,
      pinch: 0,
      fist: 0,
      spread: 0,
    };

    this._gltfLoader = new GLTFLoader();
    this._dracoLoader = new DRACOLoader();
    this._dracoLoader.setDecoderPath('./draco/');
    this._gltfLoader.setDRACOLoader(this._dracoLoader);

    this._scratchQuat = new THREE.Quaternion();
    this._scratchEuler = new THREE.Euler();
    this._scratchVec = new THREE.Vector3();
    this._palmCentroid = new THREE.Vector3();
    this._targetContainerPos = new THREE.Vector3();
    this._idleTime = 0;
  }

  getContainer() {
    return this.container;
  }

  async load() {
    this._clearCurrentRig();

    try {
      const gltf = await new Promise((resolve, reject) => {
        this._gltfLoader.load(this.modelUrl, resolve, undefined, reject);
      });
      this._setupLoadedScene(gltf.scene, false);
      this.onModelStatus({ loaded: true, isFallback: false, url: this.modelUrl });
      return true;
    } catch (err) {
      console.info(
        `[HandRetargeter] No se pudo cargar ${this.modelUrl} (${err?.message || 'pendiente de export'}). Activando mano articulada procedural temporal.`
      );
      const fallback = createProceduralArticulatedHand();
      this._setupLoadedScene(fallback.root, true, fallback.bones);
      this.onModelStatus({ loaded: true, isFallback: true, url: this.modelUrl });
      return false;
    }
  }

  _clearCurrentRig() {
    while (this.container.children.length > 0) {
      this.container.remove(this.container.children[0]);
    }
    this.handRoot = null;
    this.boneMap = null;
    this.boneCalib.clear();
    this.morphBindings = [];
    this._handMaterials = [];
  }

  _setupLoadedScene(sceneRoot, isFallback, explicitBones = null) {
    this.handRoot = sceneRoot;
    this.isFallbackModel = isFallback;

    const discoveredBones = explicitBones ? [...explicitBones] : [];
    const discoveredMeshes = [];
    const materialSet = new Set();

    sceneRoot.traverse((obj) => {
      if (obj.isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        obj.frustumCulled = false;
        discoveredMeshes.push(obj.name || 'Mesh');
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (m && 'emissive' in m) {
            materialSet.add(m);
          }
        }
      }
      if (!explicitBones && obj.isBone) {
        discoveredBones.push(obj);
      }
    });
    this._handMaterials = Array.from(materialSet);

    // Normalize scale & center cleanly with comfortable margin around the hand
    const box = new THREE.Box3().setFromObject(sceneRoot);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const maxDim = Math.max(size.x, size.y, size.z, 0.001);
    const targetSpan = 0.21;
    const scale = targetSpan / maxDim;
    this._baseScale = scale;
    this._baseCenter.copy(center);
    sceneRoot.scale.setScalar(scale);
    sceneRoot.position.set(
      -center.x * scale,
      -center.y * scale - 0.006,
      -center.z * scale
    );
    this.container.position.set(0, 0, 0);

    this.container.add(sceneRoot);
    sceneRoot.updateMatrixWorld(true);

    this.boneMap = autoMapHandBones(discoveredBones);
    const { bindings, allNames } = autoMapMorphTargets(sceneRoot);
    this.morphBindings = bindings;

    if (!isFallback) {
      console.info('[HandRetargeter] Rig descubierto en rigged_hand.glb:', {
        bones: discoveredBones.map((b) => b.name),
        mappedBones: {
          wrist: this.boneMap.wrist?.name || null,
          thumb: this.boneMap.thumb.map((b) => b?.name || null),
          index: this.boneMap.index.map((b) => b?.name || null),
          middle: this.boneMap.middle.map((b) => b?.name || null),
          ring: this.boneMap.ring.map((b) => b?.name || null),
          pinky: this.boneMap.pinky.map((b) => b?.name || null),
        },
        meshes: discoveredMeshes,
        morphTargets: allNames,
      });
    }

    this._calibrateRestAxes();
    this._centerOnPalm(1.0);
  }

  /**
   * Calibrates each bone's local longitudinal, curl, and splay axes from rest matrices.
   */
  _calibrateRestAxes() {
    this.boneCalib.clear();
    if (!this.handRoot || !this.boneMap) return;

    this.handRoot.updateMatrixWorld(true);

    const wrist = this.boneMap.wrist;
    const wristWorldQuat = new THREE.Quaternion();
    if (wrist) {
      wrist.getWorldQuaternion(wristWorldQuat);
    }

    // Approximate palm forward normal in world space (+Z faces camera in studio framing)
    const worldPalmForward = new THREE.Vector3(0, 0, 1);
    const worldSideAxis = new THREE.Vector3(1, 0, 0);

    const registerBone = (bone, childBone = null) => {
      if (!bone) return;
      const boneWorldQuat = new THREE.Quaternion();
      bone.getWorldQuaternion(boneWorldQuat);
      const invBoneWorldQuat = boneWorldQuat.clone().invert();

      // Determine bone longitudinal axis in bone-local space
      const alongWorld = new THREE.Vector3(0, 1, 0);
      if (childBone) {
        const p0 = new THREE.Vector3();
        const p1 = new THREE.Vector3();
        bone.getWorldPosition(p0);
        childBone.getWorldPosition(p1);
        const diff = p1.sub(p0);
        if (diff.lengthSq() > 1e-8) {
          alongWorld.copy(diff).normalize();
        }
      } else if (bone.parent) {
        const p0 = new THREE.Vector3();
        const p1 = new THREE.Vector3();
        bone.parent.getWorldPosition(p0);
        bone.getWorldPosition(p1);
        const diff = p1.sub(p0);
        if (diff.lengthSq() > 1e-8) {
          alongWorld.copy(diff).normalize();
        }
      }

      // Curl axis in world space is perpendicular to finger axis & palm normal (roughly +X)
      const curlAxisWorld = new THREE.Vector3().crossVectors(alongWorld, worldPalmForward);
      if (curlAxisWorld.lengthSq() < 1e-5) {
        curlAxisWorld.copy(worldSideAxis);
      } else {
        curlAxisWorld.normalize();
      }
      // Ensure consistent right-hand curl direction toward +Z palm face
      if (curlAxisWorld.x < 0 && Math.abs(curlAxisWorld.x) > 0.35) {
        curlAxisWorld.negate();
      }

      const splayAxisWorld = new THREE.Vector3()
        .crossVectors(curlAxisWorld, alongWorld)
        .normalize();

      this.boneCalib.set(bone, {
        restQuat: bone.quaternion.clone(),
        alongLocal: alongWorld.clone().applyQuaternion(invBoneWorldQuat).normalize(),
        curlAxisLocal: curlAxisWorld.clone().applyQuaternion(invBoneWorldQuat).normalize(),
        splayAxisLocal: splayAxisWorld.clone().applyQuaternion(invBoneWorldQuat).normalize(),
      });
    };

    if (wrist) {
      this.boneCalib.set(wrist, {
        restQuat: wrist.quaternion.clone(),
        alongLocal: new THREE.Vector3(0, 1, 0),
        curlAxisLocal: new THREE.Vector3(1, 0, 0),
        splayAxisLocal: new THREE.Vector3(0, 0, 1),
      });
    }

    for (const finger of ['thumb', 'index', 'middle', 'ring', 'pinky']) {
      const chain = this.boneMap[finger];
      for (let i = 0; i < chain.length; i++) {
        registerBone(chain[i], chain[i + 1] || null);
      }
    }
  }

  /**
   * Computes palm orthonormal basis in canonical hand.L local space
   * (thumb = -X, pinky = +X, palmUp = +Y, palmNormal = +Z).
   *
   * Note on MediaPipe selfie webcam convention:
   * - Physical RIGHT hand on raw webcam reports handedness='Left'.
   *   In mirrored screen view, its thumb sits on +X (right side), so we mirror
   *   handRoot.scale.x = -baseScale and read landmarks with mirrorX=false so local
   *   rig coordinates stay in hand.L space (thumb=-X).
   * - Physical LEFT hand on raw webcam reports handedness='Right'.
   *   In mirrored screen view, its thumb sits on -X (left side), so we keep
   *   handRoot.scale.x = +baseScale and read landmarks with mirrorX=true.
   */
  _computePalmBasis(landmarks, handedness) {
    // Physical right hand (MediaPipe 'Left') -> mirror 3D mesh X and keep lm.x unflipped
    const isMirroredRightHand = handedness === 'Left';
    const mirrorX = !isMirroredRightHand;

    const wrist = toVec3(landmarks[0], mirrorX);
    const indexMcp = toVec3(landmarks[5], mirrorX);
    const middleMcp = toVec3(landmarks[9], mirrorX);
    const pinkyMcp = toVec3(landmarks[17], mirrorX);

    const palmUp = middleMcp.clone().sub(wrist).normalize();
    // In canonical hand.L space: index (-X) - pinky (+X) = across (-X)
    const across = indexMcp.clone().sub(pinkyMcp).normalize();

    // palmUp (+Y) x across (-X) = +Z (out of palm toward viewer) for BOTH Left and Right hands!
    const palmNormal = new THREE.Vector3().crossVectors(palmUp, across).normalize();
    const palmSide = new THREE.Vector3().crossVectors(palmUp, palmNormal).normalize();

    const basisMatrix = new THREE.Matrix4().makeBasis(palmSide, palmUp, palmNormal);
    return { basisMatrix, palmUp, palmSide, palmNormal, mirrorX, isMirroredRightHand };
  }

  setGestureFeedback({ gesture = 'idle', colorHex = null } = {}) {
    if (!colorHex || gesture === 'idle') {
      this._targetEmissiveIntensity = 0;
      this._targetEmissiveColor.set(0x000000);
      return;
    }
    this._targetEmissiveColor.set(colorHex);
    this._targetEmissiveIntensity = gesture === 'wave' ? 0.22 : 0.13;
  }

  /**
   * Applies filtered landmarks from HandNoiseFilter.process() to the 3D rig.
   */
  update(filteredResult, dtSec) {
    // Smooth subtle emissive accent on existing hand material
    const emAlpha = HandNoiseFilter.slerpAlpha(dtSec || 0.016, 10);
    for (const mat of this._handMaterials) {
      if (!mat.emissive) continue;
      mat.emissive.lerp(this._targetEmissiveColor, emAlpha);
      mat.emissiveIntensity =
        (mat.emissiveIntensity ?? 0) * (1 - emAlpha) + this._targetEmissiveIntensity * emAlpha;
    }

    if (!this.handRoot || !this.boneMap) return;

    this._idleTime += dtSec;

    if (!filteredResult || !filteredResult.active || !filteredResult.landmarks) {
      this._applyIdleBreathing(dtSec);
      this._centerOnPalm(dtSec);
      return;
    }

    const { landmarks, handedness, decayFactor = 0, gesture } = filteredResult;
    const {
      basisMatrix,
      palmUp,
      palmSide,
      palmNormal,
      mirrorX,
      isMirroredRightHand,
    } = this._computePalmBasis(landmarks, handedness);

    // Match 3D hand chirality to mirrored webcam hand so thumb/pinky never invert
    const desiredScaleX = isMirroredRightHand ? -this._baseScale : this._baseScale;
    if (Math.abs(this.handRoot.scale.x - desiredScaleX) > 1e-6) {
      this.handRoot.scale.x = desiredScaleX;
      this.handRoot.position.x = -this._baseCenter.x * desiredScaleX;
    }

    const wristBone = this.boneMap.wrist;
    if (wristBone && this.boneCalib.has(wristBone)) {
      const calib = this.boneCalib.get(wristBone);
      const targetWristQuat = new THREE.Quaternion().setFromRotationMatrix(basisMatrix);
      const blendedTarget = calib.restQuat.clone().multiply(targetWristQuat);
      if (decayFactor > 0) {
        blendedTarget.slerp(calib.restQuat, decayFactor);
      }
      HandNoiseFilter.slerpQuaternion(wristBone.quaternion, blendedTarget, dtSec, 22);
    }

    // Solve 4 main fingers (index, middle, ring, pinky) in canonical hand.L space
    let totalMcpFlex = 0;
    const fingerCreases = {};

    for (const finger of ['index', 'middle', 'ring', 'pinky']) {
      const [iMcp, iPip, iDip, iTip] = FINGER_LANDMARK_INDICES[finger];
      const pMcp = toVec3(landmarks[iMcp], mirrorX);
      const pPip = toVec3(landmarks[iPip], mirrorX);
      const pDip = toVec3(landmarks[iDip], mirrorX);
      const pTip = toVec3(landmarks[iTip], mirrorX);

      const vProx = pPip.clone().sub(pMcp).normalize();
      const vMid = pDip.clone().sub(pPip).normalize();
      const vDist = pTip.clone().sub(pDip).normalize();

      // Local curl plane normal perpendicular to palmUp & palmNormal
      const curlPlaneNormal = palmSide;

      const rawMcpFlex = signedAngleBetween(palmUp, vProx, curlPlaneNormal);
      const rawPipFlex = signedAngleBetween(vProx, vMid, curlPlaneNormal);
      const rawDipFlex = signedAngleBetween(vMid, vDist, curlPlaneNormal);

      // Splay/abduction relative to finger's natural rest angle (prevents finger crossing)
      const vProxPalmProj = vProx
        .clone()
        .addScaledVector(palmNormal, -vProx.dot(palmNormal))
        .normalize();
      const rawSplay = signedAngleBetween(palmUp, vProxPalmProj, palmNormal);
      const deltaSplay = (rawSplay - (FINGER_REST_SPLAY[finger] || 0)) * 0.5;

      const clamped = HandNoiseFilter.clampFingerAngles(finger, {
        mcpFlex: rawMcpFlex,
        mcpSplay: deltaSplay,
        pipFlex: Math.max(0, rawPipFlex),
        dipFlex: Math.max(0, rawDipFlex),
      });

      totalMcpFlex += clamp(clamped.mcpFlex / 1.5, 0, 1);
      fingerCreases[finger] = clamp((clamped.pipFlex + clamped.dipFlex) / 2.9, 0, 1);

      const chain = this.boneMap[finger];
      this._driveBoneAngles(chain[0], clamped.mcpFlex, clamped.mcpSplay, decayFactor, dtSec, 24);
      this._driveBoneAngles(chain[1], clamped.pipFlex, 0, decayFactor, dtSec, 26);
      this._driveBoneAngles(chain[2], clamped.dipFlex, 0, decayFactor, dtSec, 26);
    }

    // Solve thumb in canonical hand.L space (thumb is ALWAYS on -palmSide)
    {
      const [iCmc, iMcp, iIp, iTip] = FINGER_LANDMARK_INDICES.thumb;
      const pCmc = toVec3(landmarks[iCmc], mirrorX);
      const pMcp = toVec3(landmarks[iMcp], mirrorX);
      const pIp = toVec3(landmarks[iIp], mirrorX);
      const pTip = toVec3(landmarks[iTip], mirrorX);

      const vMeta = pMcp.clone().sub(pCmc).normalize();
      const vProx = pIp.clone().sub(pMcp).normalize();
      const vDist = pTip.clone().sub(pIp).normalize();

      // Rest thumb metacarpal direction in hand.L points outward (-palmSide) & up (+palmUp)
      const restThumbDir = palmUp
        .clone()
        .multiplyScalar(0.76)
        .addScaledVector(palmSide, -0.65)
        .normalize();
      const thumbCurlNormal = new THREE.Vector3().crossVectors(vMeta, palmNormal).normalize();
      if (thumbCurlNormal.lengthSq() < 1e-4) {
        thumbCurlNormal.copy(palmSide);
      }

      const thumbOpposition = Math.max(0, signedAngleBetween(restThumbDir, vMeta, palmUp));
      const thumbAbduct = signedAngleBetween(restThumbDir, vMeta, palmNormal);
      const thumbMcpFlex = Math.max(0, signedAngleBetween(vMeta, vProx, thumbCurlNormal));
      const thumbIpFlex = Math.max(0, signedAngleBetween(vProx, vDist, thumbCurlNormal));

      const clampedThumb = HandNoiseFilter.clampFingerAngles('thumb', {
        cmcFlex: thumbOpposition,
        cmcAbduct: thumbAbduct * 0.55,
        mcpFlex: thumbMcpFlex,
        ipFlex: thumbIpFlex,
      });

      fingerCreases.thumb = clamp((clampedThumb.mcpFlex + clampedThumb.ipFlex) / 2.2, 0, 1);

      const chain = this.boneMap.thumb;
      this._driveBoneAngles(chain[0], clampedThumb.cmcFlex, clampedThumb.cmcAbduct, decayFactor, dtSec, 22);
      this._driveBoneAngles(chain[1], clampedThumb.mcpFlex, 0, decayFactor, dtSec, 24);
      this._driveBoneAngles(chain[2], clampedThumb.ipFlex, 0, decayFactor, dtSec, 26);
    }

    // Update biomechanical morph target drivers (palm folds, creases, pinch, fist)
    const avgCurl =
      ((fingerCreases.index || 0) +
        (fingerCreases.middle || 0) +
        (fingerCreases.ring || 0) +
        (fingerCreases.pinky || 0)) /
      4;

    const targetMorphs = {
      palmFold: clamp(avgCurl * 0.65 + (totalMcpFlex / 4) * 0.35, 0, 1) * (1 - decayFactor),
      thenarFold: clamp(fingerCreases.thumb || 0, 0, 1) * (1 - decayFactor),
      knuckleTension: clamp(totalMcpFlex / 4, 0, 1) * (1 - decayFactor),
      fingerCrease: clamp(avgCurl, 0, 1) * (1 - decayFactor),
      thumbCrease: (fingerCreases.thumb || 0) * (1 - decayFactor),
      indexCrease: (fingerCreases.index || 0) * (1 - decayFactor),
      middleCrease: (fingerCreases.middle || 0) * (1 - decayFactor),
      ringCrease: (fingerCreases.ring || 0) * (1 - decayFactor),
      pinkyCrease: (fingerCreases.pinky || 0) * (1 - decayFactor),
      pinch: (gesture?.pinchStrength || 0) * (1 - decayFactor),
      fist: clamp((avgCurl - 0.35) / 0.55, 0, 1) * (1 - decayFactor),
      spread: clamp(1 - avgCurl, 0, 1) * 0.6 * (1 - decayFactor),
    };

    this._applyMorphTargets(targetMorphs, dtSec);
    this._centerOnPalm(dtSec);
  }

  /**
   * Keeps the live palm/knuckle centroid pinned to world (0,0,0) so rotating
   * the wrist in 360° never swings the hand out of the frame.
   */
  _centerOnPalm(dtSec) {
    if (!this.handRoot || !this.boneMap) return;
    this.container.updateMatrixWorld(true);

    const anchors = [
      this.boneMap.wrist,
      this.boneMap.index?.[0],
      this.boneMap.middle?.[0],
      this.boneMap.middle?.[1],
      this.boneMap.ring?.[0],
      this.boneMap.pinky?.[0],
      this.boneMap.thumb?.[1],
    ].filter(Boolean);

    if (anchors.length === 0) return;

    this._palmCentroid.set(0, 0, 0);
    for (const bone of anchors) {
      bone.getWorldPosition(this._scratchVec);
      this._palmCentroid.add(this._scratchVec);
    }
    this._palmCentroid.divideScalar(anchors.length);

    // Offset needed relative to current container.position to bring centroid to (0, 0, 0)
    this._targetContainerPos.set(
      this.container.position.x - this._palmCentroid.x,
      this.container.position.y - this._palmCentroid.y,
      this.container.position.z - this._palmCentroid.z
    );

    const alpha = dtSec >= 1.0 ? 1.0 : HandNoiseFilter.slerpAlpha(dtSec, 14);
    this.container.position.lerp(this._targetContainerPos, alpha);
  }

  _driveBoneAngles(bone, flexRad, splayRad, decayFactor, dtSec, lambda) {
    if (!bone || !this.boneCalib.has(bone)) return;
    const calib = this.boneCalib.get(bone);

    const qFlex = new THREE.Quaternion().setFromAxisAngle(
      calib.curlAxisLocal,
      flexRad * (1 - decayFactor)
    );
    const qSplay = new THREE.Quaternion().setFromAxisAngle(
      calib.splayAxisLocal,
      splayRad * (1 - decayFactor)
    );

    const targetQuat = calib.restQuat.clone().multiply(qSplay).multiply(qFlex);
    HandNoiseFilter.slerpQuaternion(bone.quaternion, targetQuat, dtSec, lambda);
  }

  _applyMorphTargets(targets, dtSec) {
    const alpha = HandNoiseFilter.slerpAlpha(dtSec, 14);
    for (const key of Object.keys(this.morphValues)) {
      const next = targets[key] ?? 0;
      this.morphValues[key] = this.morphValues[key] * (1 - alpha) + next * alpha;
    }

    for (const binding of this.morphBindings) {
      binding.mesh.morphTargetInfluences[binding.index] = clamp(
        this.morphValues[binding.driver] ?? 0,
        0,
        1
      );
    }
  }

  _applyIdleBreathing(dtSec) {
    const breath = Math.sin(this._idleTime * 1.4) * 0.045;
    const sway = Math.cos(this._idleTime * 0.9) * 0.06;

    const wrist = this.boneMap.wrist;
    if (wrist && this.boneCalib.has(wrist)) {
      const calib = this.boneCalib.get(wrist);
      this._scratchEuler.set(breath, sway, 0);
      const qIdle = calib.restQuat
        .clone()
        .multiply(this._scratchQuat.setFromEuler(this._scratchEuler));
      HandNoiseFilter.slerpQuaternion(wrist.quaternion, qIdle, dtSec, 6);
    }

    for (const finger of ['thumb', 'index', 'middle', 'ring', 'pinky']) {
      const chain = this.boneMap[finger];
      const baseCurl = 0.14 + Math.sin(this._idleTime * 1.4 - (finger === 'pinky' ? 0.5 : 0)) * 0.04;
      this._driveBoneAngles(chain[0], baseCurl * 0.5, 0, 0, dtSec, 6);
      this._driveBoneAngles(chain[1], baseCurl, 0, 0, dtSec, 6);
      this._driveBoneAngles(chain[2], baseCurl * 0.7, 0, 0, dtSec, 6);
    }

    this._applyMorphTargets(
      {
        palmFold: 0.08,
        thenarFold: 0.05,
        knuckleTension: 0.04,
        fingerCrease: 0.08,
        thumbCrease: 0.06,
        indexCrease: 0.08,
        middleCrease: 0.08,
        ringCrease: 0.08,
        pinkyCrease: 0.08,
        pinch: 0,
        fist: 0,
        spread: 0.25,
      },
      dtSec
    );
  }

  dispose() {
    this._clearCurrentRig();
    this._dracoLoader.dispose();
  }
}
