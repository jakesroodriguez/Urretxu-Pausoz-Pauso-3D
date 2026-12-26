import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import './speechBubbles.css';

const GREET_RADIUS = 4.2;
const GREET_RADIUS_SQ = GREET_RADIUS * GREET_RADIUS;
const GREET_EXIT_RADIUS_SQ = (GREET_RADIUS + 0.7) * (GREET_RADIUS + 0.7);
const WAVE_DURATION_SEC = 2.4;
const TAU = Math.PI * 2;

const ANIM_FULL_DIST_SQ = 22 * 22;
const ANIM_CULL_DIST_SQ = 65 * 65;
const ANIM_FAR_STEP_SEC = 0.05;

function enableSafeFrustumCulling(node, scaleFactor = 2.2, minRadius = 1.8) {
  if (!node.isMesh || !node.geometry) return;
  if (!node.geometry.boundingSphere) {
    node.geometry.computeBoundingSphere();
  }
  const baseSphere = node.geometry.boundingSphere;
  if (baseSphere && Number.isFinite(baseSphere.radius)) {
    if (!node.geometry.userData._expandedBoundingSphere) {
      baseSphere.radius = Math.max(baseSphere.radius * scaleFactor, minRadius);
      node.geometry.userData._expandedBoundingSphere = true;
    }
    if (node.isSkinnedMesh) {
      node.boundingSphere = baseSphere.clone();
    }
    node.frustumCulled = true;
  }
}

function stepNpcMixer(npc, dt, refPos) {
  if (!npc.mixer) return;
  if (!refPos) {
    npc.mixer.update(dt);
    return;
  }
  const pos = npc.group.position;
  const dx = pos.x - refPos.x;
  const dy = pos.y - refPos.y;
  const dz = pos.z - refPos.z;
  const distSq = dx * dx + dy * dy + dz * dz;

  if (distSq > ANIM_CULL_DIST_SQ) {
    npc.animAccum = 0;
    return;
  }
  if (distSq <= ANIM_FULL_DIST_SQ) {
    const step = dt + npc.animAccum;
    npc.animAccum = 0;
    npc.mixer.update(step);
    return;
  }
  npc.animAccum += dt;
  if (npc.animAccum >= ANIM_FAR_STEP_SEC) {
    const step = npc.animAccum;
    npc.animAccum = 0;
    npc.mixer.update(step);
  }
}

// Pre-allocated scratch vectors (zero per-frame allocations)
const _headWorldPos = new THREE.Vector3();
const _projected = new THREE.Vector3();

function shortestAngleDiff(current, target) {
  let diff = (target - current) % TAU;
  if (diff > Math.PI) diff -= TAU;
  if (diff < -Math.PI) diff += TAU;
  return diff;
}

function normalizeTimeOfDay(timeOfDay) {
  if (timeOfDay === 'morning' || timeOfDay === 'sunset' || timeOfDay === 'night') {
    return timeOfDay;
  }
  return 'day';
}

function normalizeWeather(weather) {
  if (!weather || typeof weather !== 'string') return 'clear';
  const w = weather.toLowerCase();
  if (w.indexOf('sirimiri') !== -1 || w.indexOf('rain') !== -1) return 'sirimiri';
  if (w.indexOf('snow') !== -1 || w.indexOf('elur') !== -1) return 'snow';
  if (w.indexOf('fog') !== -1 || w.indexOf('laino') !== -1) return 'fog';
  return 'clear';
}

const DIALOGUE_BANK = {
  miren: {
    clear: {
      morning: 'Egun on! Paseo ederra egiten ari zara goiz-goizetik.',
      day: 'Kaixo! Gaur plaza jendez eta bizitzaz beteta dago, ezta?',
      sunset: 'Arratsalde on! Ilunabarreko argiak izugarri edertzen du plaza.',
      night: 'Gabon! Zein lasai eta polit dagoen Urretxu gauez.',
    },
    sirimiri: {
      morning: 'Egun on! Aterkia hartu al duzu? Sirimiri fina ari du.',
      day: 'Kaixo! Ohituta gaude sirimirira hemen, baina ez busti gehiegi!',
      sunset: 'Arratsalde on! Euri finak harriak distiratzen ditu ilunabarrean.',
      night: 'Gabon! Sirimiriarekin etxera bidean noa, zaindu zaitez!',
    },
    snow: {
      morning: 'Egun on! Kontuz ibili lurrean, elurra bota du goizean!',
      day: 'Kaixo! Plaza osoa elurrez jantzita ikustea zoragarria da.',
      sunset: 'Arratsalde on! Hotz egiten du, baina elurrak magia berezia dakar.',
      night: 'Gabon! Elur artean argiek distira ederra egiten dute.',
    },
    fog: {
      morning: 'Egun on! Laino itxia dago goizean, baina laster altxatuko du.',
      day: 'Kaixo! Laino artean ere gustura paseatzen da Iparragirre plazan.',
      sunset: 'Arratsalde on! Ia ez da eliza ikusten lainoarekin!',
      night: 'Gabon! Kontuz pausoekin laino honekin, lagun.',
    },
  },
  aitor: {
    clear: {
      morning: 'Aupa! Goizeko kafetxoa hartzera zoaz ala paseoan?',
      day: 'Kaixo, lagun! Zein giro ederra dagoen gaur Iparragirre plazan!',
      sunset: 'Arratsalde on! Plazan buelta bat emateko unerik onena da.',
      night: 'Gabon! Zer giro lasaia dagoen gaur plazako argipean.',
    },
    sirimiri: {
      morning: 'Aupa! Gipuzkoako sirimiri klasikoa dugu gaur goizean.',
      day: 'Kaixo! Txapela edo txanoa jantzi, bustitzen ari da eta!',
      sunset: 'Arratsalde on! Sirimiriarekin ere ez dugu paseoa galtzen.',
      night: 'Gabon! Euri finak distira polita ematen die farolei.',
    },
    snow: {
      morning: 'Aupa! Gaur bai negu giroa Urretxun, elurra teilatuetan!',
      day: 'Kaixo! Hotza izan arren, merezi du elurretan paseatzea.',
      sunset: 'Arratsalde on! Elurrak isiltasun berezia ekartzen du plazara.',
      night: 'Gabon! Hotz handia dago, baina paseo motz bat gustura egiten da.',
    },
    fog: {
      morning: 'Aupa! Laino artean agertu zara bat-batean!',
      day: 'Kaixo! Behe-laino ederra sartu da bailaratik gaur.',
      sunset: 'Arratsalde on! Lainoak misteriotsu uzten du plaza osoa.',
      night: 'Gabon! Lainoa eta gaua elkartuta, pelikula batean bezala gaude.',
    },
  },
  jon: {
    clear: {
      morning: 'Egun on! Lehen aldiz nago hemen, zoragarria da plaza hau.',
      day: 'Kaixo! Iparragirreren estatua eta plaza ikustera etorri naiz.',
      sunset: 'Arratsalde on! Argazkiak ateratzeko argi paregabea dago!',
      night: 'Gabon! Gaueko argiztapenak itxura magikoa ematen dio plazari.',
    },
    sirimiri: {
      morning: 'Egun on! Euri txiki honek xarma berezia ematen dio herriari.',
      day: 'Kaixo! Sirimiri artean ere, benetan polita da Urretxuko plaza.',
      sunset: 'Arratsalde on! Busti pixka bat egin naiz, baina merezi du!',
      night: 'Gabon! Farolak lurreko uretan islatzen ikustea ederra da.',
    },
    snow: {
      morning: 'Egun on! Elurra ikustea ez nuen espero, zeinen polita!',
      day: 'Kaixo! Postal batekoa dirudi plazak elurrarekin.',
      sunset: 'Arratsalde on! Elurretan oinez ibiltzea izugarri atsegina da.',
      night: 'Gabon! Hotza bai, baina elurpeko gau hau ahaztezina da.',
    },
    fog: {
      morning: 'Egun on! Laino artean agertzen diren etxeak oso politak dira.',
      day: 'Kaixo! Lainoarekin giro berezia sortzen da plazan.',
      sunset: 'Arratsalde on! Laino arteko ilunabarrak badu bere xarma.',
      night: 'Gabon! Lainoak argiak leuntzen ditu, oso lasaia da.',
    },
  },
};

// Plaza bench seating slots for NPCs (Three.js Y-up; NPCs face +Z at yaw=0)
const NPC_BENCH_SLOTS = {
  banco_central_izq: {
    benchId: 'banco_central_izq',
    seatX: -5.50,
    seatZ: -1.08,
    standX: -5.50,
    standZ: -0.34,
    faceYaw: 0, // facing +Z (south)
  },
  banco_central_der: {
    benchId: 'banco_central_der',
    seatX: 2.20,
    seatZ: -1.08,
    standX: 2.20,
    standZ: -0.34,
    faceYaw: 0, // facing +Z (south)
  },
  banco_oeste_1: {
    benchId: 'banco_oeste_1',
    seatX: -15.13,
    seatZ: 6.50,
    standX: -14.32,
    standZ: 6.50,
    faceYaw: Math.PI / 2, // facing +X (east)
  },
  banco_oeste_2: {
    benchId: 'banco_oeste_2',
    seatX: -15.13,
    seatZ: 1.50,
    standX: -14.32,
    standZ: 1.50,
    faceYaw: Math.PI / 2, // facing +X (east)
  },
  banco_oeste_3: {
    benchId: 'banco_oeste_3',
    seatX: -15.13,
    seatZ: -3.50,
    standX: -14.32,
    standZ: -3.50,
    faceYaw: Math.PI / 2, // facing +X (east)
  },
  // Pagoeta Plaza perimeter benches (Three.js Y-up; faceYaw = Math.PI faces -Z / north toward church)
  pagoeta_banco_1: {
    benchId: 'pagoeta_banco_1',
    seatX: -10.50,
    seatZ: 14.48,
    standX: -10.50,
    standZ: 13.55,
    faceYaw: Math.PI,
  },
  pagoeta_banco_2: {
    benchId: 'pagoeta_banco_2',
    seatX: 10.50,
    seatZ: 14.48,
    standX: 10.50,
    standZ: 13.55,
    faceYaw: Math.PI,
  },
  pagoeta_banco_3: {
    benchId: 'pagoeta_banco_3',
    seatX: 21.70,
    seatZ: 8.20,
    standX: 20.80,
    standZ: 8.00,
    faceYaw: -Math.PI * 0.58,
  },
};

const PAGOETA_NPC_ROUTES = {
  elaine: {
    startPos: { x: 6.5, z: 6.2 },
    waypoints: [
      { x: 11.2, z: 3.4 },
      { x: 17.5, z: 4.0 },
      { x: 19.2, z: 9.2, benchIds: ['pagoeta_banco_3'] },
      { x: 10.5, z: 12.2, benchIds: ['pagoeta_banco_2'] },
      { x: 3.2, z: 8.2 },
    ],
  },
  ed: {
    startPos: { x: -11.5, z: 5.8 },
    waypoints: [
      { x: -18.5, z: 3.2 },
      { x: -12.5, z: 2.6 },
      { x: -7.5, z: 8.4 },
      { x: -10.5, z: 12.2, benchIds: ['pagoeta_banco_1'] },
      { x: -20.5, z: 9.5 },
    ],
  },
  porl: {
    startPos: { x: 0.4, z: 4.5 },
    waypoints: [
      { x: -6.2, z: 4.2 },
      { x: 5.8, z: 4.2 },
      { x: 9.8, z: 10.5, benchIds: ['pagoeta_banco_2'] },
      { x: -8.8, z: 10.5, benchIds: ['pagoeta_banco_1'] },
    ],
  },
};

// Cartoon Character Pack NPC definitions with verified open-pavement patrol loops
// (strictly avoiding Parterre Central X[-10.76,6.76] Z[-8.04,-1.74], benches, and lanterns)
const CARTOON_NPC_SPECS = [
  {
    id: 'elaine',
    name: 'Miren',
    role: 'Bizilaguna',
    dialogueKey: 'miren',
    modelUrl: './models/npc_elaine.glb?v=4',
    strideSpeed: 0.99,
    headAnchorY: 1.92,
    startPos: { x: 2.2, z: 5.4 },
    waypoints: [
      { x: 1.8, z: 3.2, benchIds: ['banco_central_der'] },
      { x: 8.2, z: 3.2 },
      { x: 8.2, z: 10.2 },
      { x: 1.8, z: 10.2 },
    ],
    initialWaypointIdx: 1,
    initialSitCooldown: 16.0,
    speed: 1.24,
  },
  {
    id: 'ed',
    name: 'Aitor',
    role: 'Urretxuarra',
    dialogueKey: 'aitor',
    modelUrl: './models/npc_ed.glb?v=4',
    strideSpeed: 1.07,
    headAnchorY: 2.02,
    startPos: { x: -6.8, z: 4.5 },
    waypoints: [
      { x: -12.6, z: -7.5, benchIds: ['banco_oeste_3'] },
      { x: -12.6, z: 8.2, benchIds: ['banco_oeste_1'] },
      { x: -4.8, z: 8.2 },
      { x: -4.8, z: 1.6, benchIds: ['banco_central_izq'] },
      { x: -12.6, z: 1.6, benchIds: ['banco_oeste_2'] },
    ],
    initialWaypointIdx: 3,
    initialSitCooldown: 4.0,
    speed: 1.28,
  },
  {
    id: 'porl',
    name: 'Jon',
    role: 'Bisitaria',
    dialogueKey: 'jon',
    modelUrl: './models/npc_porl.glb?v=4',
    strideSpeed: 0.99,
    headAnchorY: 1.98,
    startPos: { x: -0.4, z: 0.9 },
    waypoints: [
      { x: -10.0, z: -9.8 },
      { x: 8.6, z: -9.8 },
      { x: 8.6, z: 0.9 },
      { x: -2.2, z: 0.9, benchIds: ['banco_central_izq', 'banco_central_der'] },
      { x: 8.6, z: 0.9 },
    ],
    initialWaypointIdx: 2,
    initialSitCooldown: 11.0,
    speed: 1.18,
  },
];

function selectGreeting(dialogueKey, timeOfDay, weather) {
  const bank = DIALOGUE_BANK[dialogueKey] || DIALOGUE_BANK.miren;
  const wKey = normalizeWeather(weather);
  const tKey = normalizeTimeOfDay(timeOfDay);
  const weatherGroup = bank[wKey] || bank.clear;
  return weatherGroup[tKey] || weatherGroup.day;
}

/**
 * Creates a speech bubble DOM subtree matching speechBubbles.css classes.
 */
function createBubbleElement(layerEl, { name, role }) {
  const root = document.createElement('div');
  root.className = 'npc-bubble';

  const card = document.createElement('div');
  card.className = 'npc-bubble-card';

  const header = document.createElement('div');
  header.className = 'npc-bubble-header';

  const dot = document.createElement('span');
  dot.className = 'npc-bubble-dot';

  const nameEl = document.createElement('span');
  nameEl.className = 'npc-bubble-name';
  nameEl.textContent = name;

  const roleEl = document.createElement('span');
  roleEl.className = 'npc-bubble-role';
  roleEl.textContent = role;

  header.appendChild(dot);
  header.appendChild(nameEl);
  header.appendChild(roleEl);

  const textEl = document.createElement('p');
  textEl.className = 'npc-bubble-text';

  const tail = document.createElement('div');
  tail.className = 'npc-bubble-tail';

  card.appendChild(header);
  card.appendChild(textEl);
  card.appendChild(tail);
  root.appendChild(card);
  layerEl.appendChild(root);

  return { root, textEl };
}

function createContactShadowTexture() {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
    grad.addColorStop(0.0, 'rgba(14, 18, 26, 0.42)');
    grad.addColorStop(0.55, 'rgba(14, 18, 26, 0.18)');
    grad.addColorStop(1.0, 'rgba(14, 18, 26, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function disposeObjectSubtree(obj) {
  if (!obj) return;
  const seenGeos = new Set();
  const seenMats = new Set();
  obj.traverse((child) => {
    if (child.geometry && !seenGeos.has(child.geometry)) {
      seenGeos.add(child.geometry);
      child.geometry.dispose();
    }
    if (child.material) {
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      for (let i = 0; i < mats.length; i++) {
        const m = mats[i];
        if (!m || seenMats.has(m)) continue;
        seenMats.add(m);
        for (const key of Object.keys(m)) {
          const val = m[key];
          if (val && val.isTexture) {
            val.dispose();
          }
        }
        m.dispose();
      }
    }
  });
}

export function createVoxelNpcs({ scene, camera, hudRoot }) {
  if (!scene) {
    throw new Error('createVoxelNpcs: scene beharrezkoa da.');
  }

  const rootGroup = new THREE.Group();
  rootGroup.name = 'PlazaCartoonNPCs';
  scene.add(rootGroup);

  const shadowGeo = new THREE.CircleGeometry(0.46, 20);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowTex = createContactShadowTexture();
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
  });

  const dracoLoader = new DRACOLoader();
  dracoLoader.setDecoderPath('./draco/');
  let dracoDisposed = false;
  let pendingLoads = CARTOON_NPC_SPECS.length;
  const disposeDracoLoader = () => {
    if (!dracoDisposed) {
      dracoDisposed = true;
      dracoLoader.dispose();
    }
  };
  const onAssetSettled = () => {
    pendingLoads--;
    if (pendingLoads <= 0) {
      disposeDracoLoader();
    }
  };

  const loader = new GLTFLoader();
  loader.setDRACOLoader(dracoLoader);
  const npcs = [];
  let isHidden = false;
  let disposed = false;

  // Build NPC containers & start async GLB loads for all 3 cartoon characters
  for (let i = 0; i < CARTOON_NPC_SPECS.length; i++) {
    const spec = CARTOON_NPC_SPECS[i];
    const group = new THREE.Group();
    group.name = `NPC_${spec.id}`;
    group.position.set(spec.startPos.x, 0, spec.startPos.z);

    // Orient initially toward first waypoint
    const firstWp = spec.waypoints[spec.initialWaypointIdx];
    group.rotation.y = Math.atan2(firstWp.x - spec.startPos.x, firstWp.z - spec.startPos.z);

    const shadowDisc = new THREE.Mesh(shadowGeo, shadowMat);
    shadowDisc.position.y = 0.015;
    shadowDisc.renderOrder = 1;
    group.add(shadowDisc);

    const headAnchor = new THREE.Object3D();
    headAnchor.position.set(0, spec.headAnchorY, 0);
    group.add(headAnchor);

    rootGroup.add(group);

    const npc = {
      id: spec.id,
      name: spec.name,
      role: spec.role,
      dialogueKey: spec.dialogueKey,
      group,
      headAnchor,
      headAnchorY: spec.headAnchorY,
      waypoints: spec.waypoints,
      waypointIdx: spec.initialWaypointIdx,
      speed: spec.speed,
      model: null,
      mixer: null,
      actions: null,
      weights: { walk: 1, idle: 0, wave: 0, sit: 0 },
      isGreeting: false,
      greetTimer: 0,
      sitState: 'patrol', // 'patrol' | 'approachStand' | 'approachSeat' | 'sitting' | 'standUp'
      sitSlot: null,
      sitTimer: 0,
      sitDuration: 14.0,
      sitCooldown: spec.initialSitCooldown ?? 12.0,
      loaded: false,
      animAccum: 0,
    };
    npcs.push(npc);

    loader.load(
      spec.modelUrl,
      (gltf) => {
        onAssetSettled();
        if (disposed) {
          disposeObjectSubtree(gltf?.scene);
          return;
        }
        const model = gltf?.scene;
        if (!model) return;

        model.traverse((child) => {
          if (!child.isMesh) return;
          if (child.isSkinnedMesh) {
            enableSafeFrustumCulling(child, 2.2, 1.8);
          }
          child.castShadow = true;
          child.receiveShadow = true;
        });

        group.add(model);
        npc.model = model;

        if (Array.isArray(gltf.animations) && gltf.animations.length > 0) {
          const mixer = new THREE.AnimationMixer(model);
          const findClip = (name) =>
            gltf.animations.find((c) => c.name.toLowerCase() === name.toLowerCase()) ||
            gltf.animations.find((c) => c.name.toLowerCase().includes(name.toLowerCase())) ||
            null;

          const makeAction = (clip, initialWeight) => {
            if (!clip) return null;
            const act = mixer.clipAction(clip);
            act.setLoop(THREE.LoopRepeat, Infinity);
            act.enabled = true;
            act.setEffectiveTimeScale(1);
            act.setEffectiveWeight(initialWeight);
            act.play();
            return act;
          };

          const walkAct = makeAction(findClip('Walk') || gltf.animations[0], 1.0);
          const idleAct = makeAction(findClip('Idle'), 0.0);
          const waveAct = makeAction(findClip('Wave'), 0.0);
          const sitAct = makeAction(findClip('Sit'), 0.0);

          if (walkAct) {
            // Stagger stride phase across characters so they don't step in unison
            walkAct.time = (i * 0.33) * walkAct.getClip().duration;
            walkAct.setEffectiveTimeScale(npc.speed / spec.strideSpeed);
          }
          if (sitAct) {
            sitAct.time = (i * 0.27) * sitAct.getClip().duration;
          }

          mixer.update(0);
          npc.mixer = mixer;
          npc.actions = { walk: walkAct, idle: idleAct, wave: waveAct, sit: sitAct };
        }

        npc.loaded = true;
      },
      undefined,
      (err) => {
        onAssetSettled();
        console.warn(`[CartoonNPCs] Failed to load ${spec.modelUrl}:`, err);
      }
    );
  }

  // --- Liquid Glass Speech Bubbles Overlay ---
  let layerEl = null;
  const npcEntries = [];

  if (hudRoot) {
    layerEl = document.createElement('div');
    layerEl.className = 'npc-bubbles-layer';
    layerEl.setAttribute('aria-hidden', 'true');
    hudRoot.appendChild(layerEl);

    for (let i = 0; i < npcs.length; i++) {
      const npc = npcs[i];
      const bubble = createBubbleElement(layerEl, {
        name: npc.name,
        role: npc.role,
      });
      npcEntries.push({
        npc,
        bubbleRoot: bubble.root,
        bubbleText: bubble.textEl,
        isVisible: false,
        lastText: '',
        lastX: -9999,
        lastY: -9999,
      });
    }
  }

  function setBubbleVisible(entry, visible) {
    if (entry.isVisible === visible) return;
    entry.isVisible = visible;
    entry.bubbleRoot.classList.toggle('is-visible', visible);
  }

  function isSeatBusy(slot, selfNpc, playerPos) {
    if (!slot) return true;
    for (let i = 0; i < npcs.length; i++) {
      const other = npcs[i];
      if (other === selfNpc || !other.sitSlot) continue;
      if (other.sitSlot.benchId === slot.benchId) return true;
    }
    if (playerPos) {
      const pdx = playerPos.x - slot.seatX;
      const pdz = playerPos.z - slot.seatZ;
      if (pdx * pdx + pdz * pdz < 1.35 * 1.35) return true;
    }
    return false;
  }

  function tryClaimBenchSlot(npc, wp, playerPos) {
    if (!wp || !Array.isArray(wp.benchIds) || wp.benchIds.length === 0) return null;
    if (!npc.actions?.sit || npc.sitCooldown > 0) return null;
    const candidates = [];
    for (let i = 0; i < wp.benchIds.length; i++) {
      const slot = NPC_BENCH_SLOTS[wp.benchIds[i]];
      if (slot && !isSeatBusy(slot, npc, playerPos)) {
        candidates.push(slot);
      }
    }
    if (candidates.length === 0) return null;
    return candidates[Math.floor(Math.random() * candidates.length)];
  }

  function moveNpcToward(npc, tx, tz, dt, speedScale = 1.0) {
    const dx = tx - npc.group.position.x;
    const dz = tz - npc.group.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.12) {
      return true;
    }
    const step = Math.min(dist, npc.speed * speedScale * dt);
    const invDist = 1 / dist;
    npc.group.position.x += dx * invDist * step;
    npc.group.position.z += dz * invDist * step;

    const targetYaw = Math.atan2(dx, dz);
    const yawDiff = shortestAngleDiff(npc.group.rotation.y, targetYaw);
    npc.group.rotation.y += yawDiff * Math.min(1, dt * 7.0);
    return false;
  }

  function updateNpc(npc, dt, playerPos, refPos) {
    if (npc.sitCooldown > 0 && npc.sitState === 'patrol') {
      npc.sitCooldown = Math.max(0, npc.sitCooldown - dt);
    }

    // Check player proximity with hysteresis for smooth greeting transitions
    let nearPlayer = false;
    if (playerPos && !isHidden) {
      const pdx = playerPos.x - npc.group.position.x;
      const pdy = playerPos.y - npc.group.position.y;
      const pdz = playerPos.z - npc.group.position.z;
      const distSq = pdx * pdx + pdy * pdy + pdz * pdz;
      nearPlayer = npc.isGreeting ? distSq <= GREET_EXIT_RADIUS_SQ : distSq <= GREET_RADIUS_SQ;
    }

    const isSeated = npc.sitState === 'sitting';

    if (nearPlayer && (npc.sitState === 'patrol' || isSeated)) {
      if (!npc.isGreeting) {
        npc.isGreeting = true;
        npc.greetTimer = 0;
        if (!isSeated && npc.actions?.wave) {
          npc.actions.wave.time = 0;
        }
      } else {
        npc.greetTimer += dt;
      }

      if (!isSeated) {
        // Smoothly turn to face the player while standing & greeting
        const pdx = playerPos.x - npc.group.position.x;
        const pdz = playerPos.z - npc.group.position.z;
        if (pdx * pdx + pdz * pdz > 0.04) {
          const targetYaw = Math.atan2(pdx, pdz);
          const yawDiff = shortestAngleDiff(npc.group.rotation.y, targetYaw);
          npc.group.rotation.y += yawDiff * Math.min(1, dt * 6.5);
        }
      }
    } else {
      npc.isGreeting = false;
      npc.greetTimer = 0;

      if (npc.sitState === 'patrol') {
        const target = npc.waypoints[npc.waypointIdx];
        if (moveNpcToward(npc, target.x, target.z, dt, 1.0)) {
          const claimed = tryClaimBenchSlot(npc, target, playerPos);
          if (claimed) {
            npc.sitSlot = claimed;
            npc.sitState = 'approachStand';
          } else {
            npc.waypointIdx = (npc.waypointIdx + 1) % npc.waypoints.length;
          }
        }
      } else if (npc.sitState === 'approachStand' && npc.sitSlot) {
        // Abort cleanly if player took the seat before NPC arrived
        if (playerPos && Math.hypot(playerPos.x - npc.sitSlot.seatX, playerPos.z - npc.sitSlot.seatZ) < 1.25) {
          npc.sitSlot = null;
          npc.sitState = 'patrol';
          npc.sitCooldown = 8.0;
          npc.waypointIdx = (npc.waypointIdx + 1) % npc.waypoints.length;
        } else if (moveNpcToward(npc, npc.sitSlot.standX, npc.sitSlot.standZ, dt, 0.92)) {
          npc.sitState = 'approachSeat';
        }
      } else if (npc.sitState === 'approachSeat' && npc.sitSlot) {
        // Ease onto the bench seat and turn to face outward
        const seatAlpha = 1 - Math.exp(-7.5 * dt);
        npc.group.position.x += (npc.sitSlot.seatX - npc.group.position.x) * seatAlpha;
        npc.group.position.z += (npc.sitSlot.seatZ - npc.group.position.z) * seatAlpha;
        const yawDiff = shortestAngleDiff(npc.group.rotation.y, npc.sitSlot.faceYaw);
        npc.group.rotation.y += yawDiff * Math.min(1, dt * 8.0);
        const distSeat = Math.hypot(
          npc.sitSlot.seatX - npc.group.position.x,
          npc.sitSlot.seatZ - npc.group.position.z
        );
        if (distSeat < 0.08 && Math.abs(yawDiff) < 0.14) {
          npc.sitState = 'sitting';
          npc.sitTimer = 0;
          npc.sitDuration = 12.0 + Math.random() * 7.0;
        }
      } else if (npc.sitState === 'sitting' && npc.sitSlot) {
        const seatAlpha = 1 - Math.exp(-9.0 * dt);
        npc.group.position.x += (npc.sitSlot.seatX - npc.group.position.x) * seatAlpha;
        npc.group.position.z += (npc.sitSlot.seatZ - npc.group.position.z) * seatAlpha;
        const yawDiff = shortestAngleDiff(npc.group.rotation.y, npc.sitSlot.faceYaw);
        npc.group.rotation.y += yawDiff * Math.min(1, dt * 7.0);
        npc.sitTimer += dt;
        if (npc.sitTimer >= npc.sitDuration && !nearPlayer) {
          npc.sitState = 'standUp';
        }
      } else if (npc.sitState === 'standUp' && npc.sitSlot) {
        if (moveNpcToward(npc, npc.sitSlot.standX, npc.sitSlot.standZ, dt, 0.85)) {
          npc.sitSlot = null;
          npc.sitState = 'patrol';
          npc.sitCooldown = 18.0 + Math.random() * 14.0;
          npc.waypointIdx = (npc.waypointIdx + 1) % npc.waypoints.length;
        }
      }
    }

    // Blend skeletal animation clips (Walk / Wave / Idle / Sit) smoothly
    if (npc.mixer && npc.actions) {
      let targetWalk = 0;
      let targetWave = 0;
      let targetIdle = 0;
      let targetSit = 0;

      if (npc.sitState === 'sitting' && npc.actions.sit) {
        targetSit = 1;
      } else if (npc.sitState === 'approachSeat' && npc.actions.sit) {
        targetSit = 0.85;
        targetIdle = 0.15;
      } else if (!npc.isGreeting) {
        targetWalk = 1;
      } else if (npc.greetTimer < WAVE_DURATION_SEC && npc.actions.wave) {
        targetWave = 1;
      } else {
        targetIdle = 1;
      }

      const blend = Math.min(1, dt * 7.0);
      npc.weights.walk += (targetWalk - npc.weights.walk) * blend;
      npc.weights.wave += (targetWave - npc.weights.wave) * blend;
      npc.weights.idle += (targetIdle - npc.weights.idle) * blend;
      npc.weights.sit += (targetSit - npc.weights.sit) * blend;

      if (npc.actions.walk) npc.actions.walk.setEffectiveWeight(npc.weights.walk);
      if (npc.actions.wave) npc.actions.wave.setEffectiveWeight(npc.weights.wave);
      if (npc.actions.idle) npc.actions.idle.setEffectiveWeight(npc.weights.idle);
      if (npc.actions.sit) npc.actions.sit.setEffectiveWeight(npc.weights.sit);

      npc.headAnchor.position.y = npc.headAnchorY - 0.42 * npc.weights.sit;
      stepNpcMixer(npc, dt, refPos);
    }
  }

  function updateBubbles(playerPos, activeCamera, timeOfDay, weather) {
    if (!layerEl) return;

    const cam = activeCamera || camera;
    if (isHidden || !playerPos || !cam) {
      for (let i = 0; i < npcEntries.length; i++) {
        setBubbleVisible(npcEntries[i], false);
      }
      return;
    }

    const viewW = window.innerWidth;
    const viewH = window.innerHeight;

    for (let i = 0; i < npcEntries.length; i++) {
      const entry = npcEntries[i];
      if (!entry.npc.loaded) {
        setBubbleVisible(entry, false);
        continue;
      }

      const pos = entry.npc.group.position;
      const dx = playerPos.x - pos.x;
      const dy = playerPos.y - pos.y;
      const dz = playerPos.z - pos.z;
      const distSq = dx * dx + dy * dy + dz * dz;

      if (distSq > GREET_RADIUS_SQ) {
        setBubbleVisible(entry, false);
        continue;
      }

      entry.npc.headAnchor.getWorldPosition(_headWorldPos);
      _projected.copy(_headWorldPos).project(cam);

      if (_projected.z > 1 || _projected.z < -1) {
        setBubbleVisible(entry, false);
        continue;
      }

      const sx = (_projected.x * 0.5 + 0.5) * viewW;
      const sy = (-_projected.y * 0.5 + 0.5) * viewH;

      if (sx < -120 || sx > viewW + 120 || sy < -80 || sy > viewH + 120) {
        setBubbleVisible(entry, false);
        continue;
      }

      const greeting = selectGreeting(entry.npc.dialogueKey, timeOfDay, weather);
      if (entry.lastText !== greeting) {
        entry.lastText = greeting;
        entry.bubbleText.textContent = greeting;
      }

      const roundedX = Math.round(sx * 2) * 0.5;
      const roundedY = Math.round(sy * 2) * 0.5;
      if (entry.lastX !== roundedX || entry.lastY !== roundedY) {
        entry.lastX = roundedX;
        entry.lastY = roundedY;
        entry.bubbleRoot.style.transform = `translate3d(${roundedX}px, ${roundedY}px, 0)`;
      }

      setBubbleVisible(entry, true);
    }
  }

  function update(dt, state = {}) {
    if (disposed) return;
    const clampedDt = dt > 0.1 ? 0.1 : dt > 0 ? dt : 0;
    const activeCam = state.camera || camera;
    const refPos = activeCam?.position || state.playerPos || null;
    if (clampedDt > 0) {
      for (let i = 0; i < npcs.length; i++) {
        updateNpc(npcs[i], clampedDt, state.playerPos, refPos);
      }
    }
    updateBubbles(state.playerPos, activeCam, state.timeOfDay, state.weather);
  }

  function setHidden(hidden) {
    isHidden = Boolean(hidden);
    if (layerEl) {
      layerEl.classList.toggle('is-hidden', isHidden);
    }
    if (isHidden) {
      for (let i = 0; i < npcEntries.length; i++) {
        setBubbleVisible(npcEntries[i], false);
      }
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    disposeDracoLoader();

    for (let i = 0; i < npcs.length; i++) {
      const npc = npcs[i];
      if (npc.mixer) {
        npc.mixer.stopAllAction();
        if (npc.model) {
          npc.mixer.uncacheRoot(npc.model);
        }
        npc.mixer = null;
      }
      if (npc.model) {
        disposeObjectSubtree(npc.model);
        npc.model = null;
      }
    }
    npcs.length = 0;

    if (rootGroup.parent) {
      rootGroup.parent.remove(rootGroup);
    }

    shadowGeo.dispose();
    shadowMat.dispose();
    shadowTex.dispose();

    if (layerEl && layerEl.parentNode) {
      layerEl.parentNode.removeChild(layerEl);
    }
    layerEl = null;
    npcEntries.length = 0;
  }

  function setLocationPreset(sceneId) {
    const isPagoeta = sceneId === 'pagoeta-plaza';
    for (let i = 0; i < npcs.length; i++) {
      const npc = npcs[i];
      const origSpec = CARTOON_NPC_SPECS.find((s) => s.id === npc.id) || CARTOON_NPC_SPECS[i];
      const route = isPagoeta ? PAGOETA_NPC_ROUTES[npc.id] : origSpec;
      if (!route) continue;
      npc.waypoints = route.waypoints;
      npc.waypointIdx = 0;
      npc.sitState = 'patrol';
      npc.sitSlot = null;
      npc.sitTimer = 0;
      npc.sitCooldown = 8.0 + i * 4.5;
      npc.isGreeting = false;
      npc.greetTimer = 0;
      npc.group.position.set(route.startPos.x, 0, route.startPos.z);
      npc.group.visible = true;
    }
    setHidden(false);
  }

  return {
    update,
    setHidden,
    setLocationPreset,
    dispose,
  };
}
