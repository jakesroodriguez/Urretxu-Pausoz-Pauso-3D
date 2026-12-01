import * as THREE from 'three';

const FIREFLY_ANCHORS = [
  { id: 'Arbol_Grande_Der_Copa', x: 2.8, y: 7.5, z: -5.5, radiusMin: 1.7, radiusMax: 3.9, vertSpan: 1.35, minY: 4.8 },
  { id: 'Arbol_Grande_Izq_Copa', x: -7.0, y: 7.0, z: -5.6, radiusMin: 1.7, radiusMax: 3.9, vertSpan: 1.35, minY: 4.5 },
  { id: 'Estatua_Loreak', x: -1.2, y: 1.5, z: -4.75, radiusMin: 0.65, radiusMax: 2.0, vertSpan: 0.65, minY: 0.45 },
];

const FIREFLIES_PER_ANCHOR = 15;
const FIREFLY_COUNT = FIREFLY_ANCHORS.length * FIREFLIES_PER_ANCHOR; // 45 ipurtargi

const SHOOTING_STAR_COUNT = 2;
const SKY_DOME_RADIUS = 180.0;
const DEG_TO_RAD = Math.PI / 180;

const FIREFLY_PALETTE = [
  new THREE.Color('#D8FF5E'), // Urre-berde argia
  new THREE.Color('#B5F542'), // Lima bio-lumineszentea
  new THREE.Color('#FFE36E'), // Urre epela
  new THREE.Color('#9AF263'), // Berde suabea
];

const FIREFLY_VERTEX_SHADER = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  attribute vec3 aColor;

  uniform float uPixelRatio;
  uniform float uScaleFactor;

  varying float vAlpha;
  varying vec3 vColor;

  void main() {
    vAlpha = aAlpha;
    vColor = aColor;

    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    float dist = max(-mvPosition.z, 0.5);
    gl_PointSize = clamp((aSize * uPixelRatio * uScaleFactor) / dist, 2.5, 48.0);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const FIREFLY_FRAGMENT_SHADER = /* glsl */ `
  uniform float uOpacity;

  varying float vAlpha;
  varying vec3 vColor;

  void main() {
    vec2 centered = gl_PointCoord - vec2(0.5);
    float r2 = dot(centered, centered) * 4.0;
    if (r2 > 1.0) discard;

    float core = exp(-r2 * 11.5);
    float halo = exp(-r2 * 3.1) * 0.52;
    float glow = (core + halo) * vAlpha * uOpacity;

    vec3 finalColor = mix(vColor, vec3(1.0, 0.99, 0.84), core * 0.68);
    gl_FragColor = vec4(finalColor * glow, glow);
  }
`;

const SHOOTING_STAR_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SHOOTING_STAR_FRAGMENT_SHADER = /* glsl */ `
  uniform float uOpacity;
  uniform vec3 uHeadColor;
  uniform vec3 uTailColor;

  varying vec2 vUv;

  void main() {
    float along = clamp(vUv.x, 0.0, 1.0);
    float across = abs(vUv.y - 0.5) * 2.0;

    // Isatsaren zabalera pixkanaka estutzen da atzealderantz
    float widthProfile = mix(0.20, 1.0, pow(along, 0.72));
    float radial = exp(-pow(across / widthProfile, 2.0) * 5.8);

    float tailFade = pow(along, 2.5) * 0.85;
    float headSpark = exp(-pow((1.0 - along) * 8.5, 2.0)) * 1.45;
    float headCap = smoothstep(1.0, 0.94, along);

    float intensity = radial * (tailFade + headSpark) * headCap * uOpacity;
    vec3 color = mix(uTailColor, uHeadColor, smoothstep(0.35, 0.96, along));

    gl_FragColor = vec4(color * intensity, intensity);
  }
`;

function createStreakGeometry() {
  // Unitate laukizuzena: X [-1, 0] (0 da burua, -1 da isatsa), Y [-0.5, 0.5]
  const positions = new Float32Array([
    -1.0, -0.5, 0.0,
     0.0, -0.5, 0.0,
     0.0,  0.5, 0.0,
    -1.0,  0.5, 0.0,
  ]);
  const uvs = new Float32Array([
    0.0, 0.0,
    1.0, 0.0,
    1.0, 1.0,
    0.0, 1.0,
  ]);
  const indices = new Uint16Array([0, 1, 2, 0, 2, 3]);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(-0.5, 0.0, 0.0), 0.75);
  return geometry;
}

function randomRange(min, max) {
  return min + Math.random() * (max - min);
}

/**
 * Gaueko efektu magikoak sortzen ditu:
 * - Ipurtargiak: ~45 partikula distiratsu zuhaitz handien kopa eta estatua-loreen inguruan.
 * - Izar iheskorrak: 2 izar-arrasto zeru-kupulan (r ~ 180m) 4-9 segundoro gauez.
 *
 * @param {{ scene: THREE.Scene }} params
 */
export function createNightMagicVfx({ scene }) {
  if (!scene || typeof scene.add !== 'function') {
    throw new Error('createNightMagicVfx: "scene" objektua beharrezkoa da.');
  }

  let disposed = false;
  let elapsedTime = 0;
  let currentOpacity = 0;
  let lastMode = 'day';

  const vfxGroup = new THREE.Group();
  vfxGroup.name = 'Gaua_Magia_VFX';
  vfxGroup.visible = false;
  scene.add(vfxGroup);

  // ==========================================================================
  // 1. Ipurtargiak (Fireflies) - zero esleipen fotogramako
  // ==========================================================================
  const positions = new Float32Array(FIREFLY_COUNT * 3);
  const sizes = new Float32Array(FIREFLY_COUNT);
  const alphas = new Float32Array(FIREFLY_COUNT);
  const colors = new Float32Array(FIREFLY_COUNT * 3);

  const anchorIndices = new Uint8Array(FIREFLY_COUNT);
  const baseRadii = new Float32Array(FIREFLY_COUNT);
  const orbitAngles = new Float32Array(FIREFLY_COUNT);
  const orbitSpeeds = new Float32Array(FIREFLY_COUNT);
  const radialPhases = new Float32Array(FIREFLY_COUNT);
  const radialFreqs = new Float32Array(FIREFLY_COUNT);
  const radialAmps = new Float32Array(FIREFLY_COUNT);
  const vertPhases = new Float32Array(FIREFLY_COUNT);
  const vertFreqs = new Float32Array(FIREFLY_COUNT);
  const vertAmps = new Float32Array(FIREFLY_COUNT);
  const pulsePhases = new Float32Array(FIREFLY_COUNT);
  const pulseFreqs = new Float32Array(FIREFLY_COUNT);
  const baseSizes = new Float32Array(FIREFLY_COUNT);

  for (let i = 0; i < FIREFLY_COUNT; i++) {
    const aIdx = Math.floor(i / FIREFLIES_PER_ANCHOR);
    const anchor = FIREFLY_ANCHORS[aIdx];
    const localIdx = i % FIREFLIES_PER_ANCHOR;

    anchorIndices[i] = aIdx;
    baseRadii[i] = randomRange(anchor.radiusMin, anchor.radiusMax);
    orbitAngles[i] = (localIdx / FIREFLIES_PER_ANCHOR) * Math.PI * 2 + randomRange(-0.25, 0.25);

    const dir = localIdx % 2 === 0 ? 1 : -1;
    orbitSpeeds[i] = dir * randomRange(0.22, 0.56);

    radialPhases[i] = randomRange(0, Math.PI * 2);
    radialFreqs[i] = randomRange(0.45, 1.15);
    radialAmps[i] = randomRange(0.18, 0.55);

    vertPhases[i] = randomRange(0, Math.PI * 2);
    vertFreqs[i] = randomRange(0.55, 1.35);
    vertAmps[i] = randomRange(anchor.vertSpan * 0.45, anchor.vertSpan);

    pulsePhases[i] = randomRange(0, Math.PI * 2);
    pulseFreqs[i] = randomRange(1.1, 2.4);

    const sizeVal = aIdx === 2 ? randomRange(0.16, 0.27) : randomRange(0.21, 0.34);
    baseSizes[i] = sizeVal;
    sizes[i] = sizeVal;
    alphas[i] = 0.8;

    const paletteColor = FIREFLY_PALETTE[i % FIREFLY_PALETTE.length];
    const cOffset = i * 3;
    colors[cOffset] = paletteColor.r;
    colors[cOffset + 1] = paletteColor.g;
    colors[cOffset + 2] = paletteColor.b;
  }

  const positionAttr = new THREE.BufferAttribute(positions, 3);
  positionAttr.setUsage(THREE.DynamicDrawUsage);
  const sizeAttr = new THREE.BufferAttribute(sizes, 1);
  sizeAttr.setUsage(THREE.DynamicDrawUsage);
  const alphaAttr = new THREE.BufferAttribute(alphas, 1);
  alphaAttr.setUsage(THREE.DynamicDrawUsage);
  const colorAttr = new THREE.BufferAttribute(colors, 3);

  const fireflyGeometry = new THREE.BufferGeometry();
  fireflyGeometry.setAttribute('position', positionAttr);
  fireflyGeometry.setAttribute('aSize', sizeAttr);
  fireflyGeometry.setAttribute('aAlpha', alphaAttr);
  fireflyGeometry.setAttribute('aColor', colorAttr);
  fireflyGeometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(-1.8, 5.0, -5.2), 13.5);

  const pixelRatio = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;

  const fireflyMaterial = new THREE.ShaderMaterial({
    vertexShader: FIREFLY_VERTEX_SHADER,
    fragmentShader: FIREFLY_FRAGMENT_SHADER,
    uniforms: {
      uPixelRatio: { value: pixelRatio },
      uScaleFactor: { value: 265.0 },
      uOpacity: { value: 0.0 },
    },
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    fog: false,
  });

  const firefliesPoints = new THREE.Points(fireflyGeometry, fireflyMaterial);
  firefliesPoints.name = 'Ipurtargiak_Points';
  firefliesPoints.renderOrder = 20;
  vfxGroup.add(firefliesPoints);

  function updateFireflies(dt) {
    for (let i = 0; i < FIREFLY_COUNT; i++) {
      const anchor = FIREFLY_ANCHORS[anchorIndices[i]];
      const angle = orbitAngles[i] + elapsedTime * orbitSpeeds[i];
      const radius = Math.max(
        0.35,
        baseRadii[i] + Math.sin(elapsedTime * radialFreqs[i] + radialPhases[i]) * radialAmps[i]
      );

      // Mugimendu organiko txikia ardatzetan zehar
      const wobble = Math.cos(elapsedTime * 0.7 + radialPhases[i]) * 0.22;
      const x = anchor.x + Math.cos(angle) * radius + wobble;
      const z = anchor.z + Math.sin(angle) * radius - wobble * 0.7;
      const rawY =
        anchor.y +
        Math.sin(elapsedTime * vertFreqs[i] + vertPhases[i]) * vertAmps[i] +
        Math.cos(angle * 2.0 + vertPhases[i]) * 0.16;
      const y = rawY < anchor.minY ? anchor.minY : rawY;

      const pOffset = i * 3;
      positions[pOffset] = x;
      positions[pOffset + 1] = y;
      positions[pOffset + 2] = z;

      // Biolumineszentzia pultsu leuna (0.18 .. 1.0)
      const wave = 0.5 + 0.5 * Math.sin(elapsedTime * pulseFreqs[i] + pulsePhases[i]);
      const pulse = 0.18 + 0.82 * (wave * wave);
      alphas[i] = pulse;
      sizes[i] = baseSizes[i] * (0.78 + 0.34 * pulse);
    }

    positionAttr.needsUpdate = true;
    sizeAttr.needsUpdate = true;
    alphaAttr.needsUpdate = true;
  }

  // ==========================================================================
  // 2. Izar Iheskorrak (Shooting Stars) - 2 arrasto arin zeru-kupulan
  // ==========================================================================
  const shootingStarsGroup = new THREE.Group();
  shootingStarsGroup.name = 'Izar_Iheskorrak_Group';
  vfxGroup.add(shootingStarsGroup);

  const streakGeometry = createStreakGeometry();
  const shootingStars = [];

  // Bektore eta matrize aurreesleituak (zero esleipen fotogramako)
  const tmpPos = new THREE.Vector3();
  const tmpNormal = new THREE.Vector3();
  const tmpTangent = new THREE.Vector3();
  const tmpBinormal = new THREE.Vector3();
  const tmpBasis = new THREE.Matrix4();

  for (let i = 0; i < SHOOTING_STAR_COUNT; i++) {
    const material = new THREE.ShaderMaterial({
      vertexShader: SHOOTING_STAR_VERTEX_SHADER,
      fragmentShader: SHOOTING_STAR_FRAGMENT_SHADER,
      uniforms: {
        uOpacity: { value: 0.0 },
        uHeadColor: { value: new THREE.Color('#FFFFFF') },
        uTailColor: { value: new THREE.Color('#8EC5FF') },
      },
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      fog: false,
    });

    const mesh = new THREE.Mesh(streakGeometry, material);
    mesh.name = `Izar_Iheskorra_${i + 1}`;
    mesh.visible = false;
    mesh.frustumCulled = false;
    mesh.renderOrder = -500;
    shootingStarsGroup.add(mesh);

    shootingStars.push({
      mesh,
      material,
      active: false,
      cooldown: i === 0 ? randomRange(2.0, 4.5) : randomRange(5.5, 9.0),
      age: 0,
      duration: 0.85,
      arcAngle: 0.32,
      maxLength: 24.0,
      width: 1.05,
      startDir: new THREE.Vector3(),
      travelDir: new THREE.Vector3(),
    });
  }

  function spawnShootingStar(star) {
    const az = randomRange(0, Math.PI * 2);
    const el = randomRange(32, 72) * DEG_TO_RAD;
    const cosEl = Math.cos(el);
    const sinEl = Math.sin(el);
    const cosAz = Math.cos(az);
    const sinAz = Math.sin(az);

    // Hasierako puntu unitarioa zeru-kupulan
    star.startDir.set(cosAz * cosEl, sinEl, sinAz * cosEl).normalize();

    // Ukitzaile lokala: ekialdera (E) eta gora meridianoan zehar (U)
    const ex = -sinAz;
    const ez = cosAz;
    const ux = -cosAz * sinEl;
    const uy = cosEl;
    const uz = -sinAz * sinEl;

    const horizSign = Math.random() < 0.5 ? 1 : -1;
    const tilt = randomRange(18, 62) * DEG_TO_RAD;
    const hw = horizSign * Math.cos(tilt);
    const vw = -Math.sin(tilt);

    star.travelDir
      .set(ex * hw + ux * vw, uy * vw, ez * hw + uz * vw)
      .normalize();

    star.active = true;
    star.age = 0;
    star.duration = randomRange(0.65, 1.05);
    star.arcAngle = randomRange(0.24, 0.42);
    star.maxLength = randomRange(18.0, 30.0);
    star.width = randomRange(0.85, 1.25);
    star.mesh.visible = true;
    star.material.uniforms.uOpacity.value = 0.0;
  }

  function resetShootingStars() {
    for (let i = 0; i < SHOOTING_STAR_COUNT; i++) {
      const star = shootingStars[i];
      star.active = false;
      star.age = 0;
      star.mesh.visible = false;
      star.material.uniforms.uOpacity.value = 0.0;
    }
  }

  function updateShootingStars(dt, isNight) {
    for (let i = 0; i < SHOOTING_STAR_COUNT; i++) {
      const star = shootingStars[i];

      if (!isNight) {
        if (star.active) {
          star.active = false;
          star.mesh.visible = false;
          star.material.uniforms.uOpacity.value = 0.0;
        }
        continue;
      }

      if (!star.active) {
        star.cooldown -= dt;
        if (star.cooldown <= 0) {
          spawnShootingStar(star);
        }
        continue;
      }

      star.age += dt;
      if (star.age >= star.duration) {
        star.active = false;
        star.mesh.visible = false;
        star.material.uniforms.uOpacity.value = 0.0;
        star.cooldown = randomRange(4.0, 9.0);
        continue;
      }

      const t = star.age / star.duration;
      const easedT = t * (1.15 - 0.15 * t);
      const theta = easedT * star.arcAngle;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);

      // Posizioa zirkulu nagusian: P = S*cos(theta) + D*sin(theta)
      tmpNormal
        .copy(star.startDir)
        .multiplyScalar(cosT)
        .addScaledVector(star.travelDir, sinT)
        .normalize();

      tmpPos.copy(tmpNormal).multiplyScalar(SKY_DOME_RADIUS);

      // Norabide ukitzailea: T = -S*sin(theta) + D*cos(theta)
      tmpTangent
        .copy(star.startDir)
        .multiplyScalar(-sinT)
        .addScaledVector(star.travelDir, cosT)
        .normalize();

      tmpBinormal.crossVectors(tmpNormal, tmpTangent).normalize();
      tmpTangent.crossVectors(tmpBinormal, tmpNormal).normalize();

      tmpBasis.makeBasis(tmpTangent, tmpBinormal, tmpNormal);
      star.mesh.position.copy(tmpPos);
      star.mesh.quaternion.setFromRotationMatrix(tmpBasis);

      // Arrastoaren luzera eta distira-kurba
      const lengthFactor = t < 0.35 ? 0.25 + (t / 0.35) * 0.75 : 1.0 - Math.max(0, (t - 0.65) / 0.35) * 0.35;
      star.mesh.scale.set(star.maxLength * lengthFactor, star.width, 1.0);

      let alpha = 1.0;
      if (t < 0.12) {
        alpha = t / 0.12;
      } else if (t > 0.60) {
        alpha = 1.0 - (t - 0.60) / 0.40;
      }
      star.material.uniforms.uOpacity.value = Math.max(0, Math.min(1, alpha)) * currentOpacity;
    }
  }

  // Hasierako posizioak prest utzi
  updateFireflies(0);

  /**
   * Efektuak eguneratzen ditu fotogramako.
   * @param {number} dt Segundotan igarotako denbora.
   * @param {{ timeOfDay?: 'day' | 'sunset' | 'night' }} [state]
   */
  function update(dt, state = {}) {
    if (disposed) return;

    const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;
    const mode = String(state?.timeOfDay || 'day').toLowerCase();

    // Eguna denean: guztiz ezkutatu (GPU kostua = 0)
    if (mode !== 'sunset' && mode !== 'night') {
      if (vfxGroup.visible || currentOpacity !== 0) {
        vfxGroup.visible = false;
        currentOpacity = 0;
        fireflyMaterial.uniforms.uOpacity.value = 0;
        resetShootingStars();
      }
      lastMode = 'day';
      return;
    }

    const targetOpacity = mode === 'sunset' ? 0.35 : 1.0;
    const wasHidden = !vfxGroup.visible;
    vfxGroup.visible = true;

    if (wasHidden && safeDt === 0) {
      currentOpacity = targetOpacity;
    } else if (safeDt > 0) {
      const blend = 1.0 - Math.exp(-6.0 * safeDt);
      currentOpacity += (targetOpacity - currentOpacity) * blend;
      if (Math.abs(targetOpacity - currentOpacity) < 0.002) {
        currentOpacity = targetOpacity;
      }
    }

    fireflyMaterial.uniforms.uOpacity.value = currentOpacity;

    elapsedTime += safeDt;
    updateFireflies(safeDt);

    // Gaura sartzean lehen izar iheskorra ez dadin gehiegi atzeratu
    if (mode === 'night' && lastMode !== 'night') {
      shootingStars[0].cooldown = randomRange(1.5, 4.0);
      shootingStars[1].cooldown = randomRange(5.0, 9.0);
    }
    updateShootingStars(safeDt, mode === 'night');
    lastMode = mode;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;

    resetShootingStars();
    scene.remove(vfxGroup);

    fireflyGeometry.dispose();
    fireflyMaterial.dispose();

    streakGeometry.dispose();
    for (let i = 0; i < SHOOTING_STAR_COUNT; i++) {
      shootingStars[i].material.dispose();
    }
  }

  return {
    group: vfxGroup,
    update,
    dispose,
  };
}
