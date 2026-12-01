import * as THREE from 'three';
import { isMobileDevice } from '../utils/device.js';

// Matches plazaScene.js SUNSET_SUN_DIR (-44.0, 12.2, -16.0) normalized
const SUNSET_DIR = new THREE.Vector3(-44.0, 12.2, -16.0).normalize();

const SHAFT_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;

  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SHAFT_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  uniform vec3 uColorTop;
  uniform vec3 uColorBot;

  varying vec2 vUv;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;

  void main() {
    // Soft bell across shaft width (x=0..1) so edges melt invisibly into the sky
    float edgeX = 1.0 - abs(vUv.x * 2.0 - 1.0);
    float widthFade = pow(clamp(edgeX, 0.0, 1.0), 2.35);

    // Smooth fade along shaft length (vUv.y=1 at sun origin -> 0 near plaza ground)
    float topFade = smoothstep(1.0, 0.68, vUv.y);
    float botFade = smoothstep(0.0, 0.42, vUv.y);
    float lenFade = topFade * botFade;

    // Grazing-angle view fade so crossed planes NEVER show sharp edges when walked through
    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    float ndv = abs(dot(normalize(vWorldNormal), viewDir));
    float angleFade = smoothstep(0.08, 0.62, ndv);

    // Gentle animated atmospheric shimmer across rays
    float shimmer =
      0.86 +
      0.10 * sin(vUv.x * 11.0 + uTime * 0.42 + vWorldPos.x * 0.12) +
      0.04 * sin(vUv.y * 7.0 - uTime * 0.28);

    float alpha = widthFade * lenFade * angleFade * shimmer * uOpacity;
    if (alpha < 0.002) discard;

    vec3 col = mix(uColorBot, uColorTop, vUv.y);
    gl_FragColor = vec4(col * alpha, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const MOTE_VERT = /* glsl */ `
  attribute float aPhase;
  attribute float aSize;

  uniform float uTime;
  uniform float uPixelRatio;

  varying float vAlpha;

  void main() {
    vec3 pos = position;
    float t = uTime * 0.32 + aPhase;
    pos.x += sin(t * 1.15) * 0.45;
    pos.y += sin(t * 0.85 + 1.3) * 0.35;
    pos.z += cos(t * 0.95 + 0.7) * 0.45;

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPos;

    float dist = max(1.5, -mvPos.z);
    gl_PointSize = clamp(aSize * uPixelRatio * (26.0 / dist), 1.5, 9.0);

    // Gentle sunlit sparkle pulse + distance fade
    float twinkle = 0.55 + 0.45 * sin(uTime * 1.6 + aPhase * 3.7);
    float distFade = smoothstep(36.0, 6.0, dist) * smoothstep(0.8, 2.5, dist);
    vAlpha = twinkle * distFade;
  }
`;

const MOTE_FRAG = /* glsl */ `
  uniform float uOpacity;
  varying float vAlpha;

  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float r = length(c) * 2.0;
    if (r > 1.0) discard;
    float soft = pow(1.0 - r, 2.2);
    float a = soft * vAlpha * uOpacity;
    vec3 col = vec3(1.18, 0.80, 0.40);
    gl_FragColor = vec4(col * a, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/**
 * Builds a single merged BufferGeometry of crossed volumetric sunset light shafts
 * oriented strictly along SUNSET_DIR (1 draw call total for all shafts!).
 */
function buildShaftsGeometry(shaftConfigs) {
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];

  // Beam axis points from sun toward plaza (-SUNSET_DIR)
  const rayDir = SUNSET_DIR.clone().negate().normalize();
  const upRef = new THREE.Vector3(0, 1, 0);
  const sideA = new THREE.Vector3().crossVectors(rayDir, upRef).normalize();
  const sideB = new THREE.Vector3().crossVectors(rayDir, sideA).normalize();

  // Two crossed planes per shaft (0 deg & 62 deg around ray axis) for 3D volumetric fullness
  const planeAngles = [0, 1.08];
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  const tangent = new THREE.Vector3();

  let vertOffset = 0;

  for (let i = 0; i < shaftConfigs.length; i++) {
    const cfg = shaftConfigs[i];
    const origin = new THREE.Vector3(cfg.x, cfg.y, cfg.z);
    const halfWTop = cfg.widthTop * 0.5;
    const halfWBot = cfg.widthBot * 0.5;
    const len = cfg.length;

    for (let aIdx = 0; aIdx < planeAngles.length; aIdx++) {
      const ang = planeAngles[aIdx] + (cfg.twist || 0);
      const cs = Math.cos(ang);
      const sn = Math.sin(ang);

      tangent.set(
        sideA.x * cs + sideB.x * sn,
        sideA.y * cs + sideB.y * sn,
        sideA.z * cs + sideB.z * sn
      ).normalize();

      n.crossVectors(tangent, rayDir).normalize();

      // 4 corners: 0=bot-left, 1=bot-right, 2=top-right, 3=top-left
      const botCenter = origin.clone().addScaledVector(rayDir, len);
      const corners = [
        p.copy(botCenter).addScaledVector(tangent, -halfWBot).clone(),
        p.copy(botCenter).addScaledVector(tangent, halfWBot).clone(),
        p.copy(origin).addScaledVector(tangent, halfWTop).clone(),
        p.copy(origin).addScaledVector(tangent, -halfWTop).clone(),
      ];
      const cornerUvs = [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ];

      for (let c = 0; c < 4; c++) {
        positions.push(corners[c].x, corners[c].y, corners[c].z);
        normals.push(n.x, n.y, n.z);
        uvs.push(cornerUvs[c][0], cornerUvs[c][1]);
      }

      indices.push(
        vertOffset, vertOffset + 1, vertOffset + 2,
        vertOffset, vertOffset + 2, vertOffset + 3
      );
      vertOffset += 4;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/**
 * Lightweight golden-hour God Rays + sunlit dust motes for Ilunabarra (Sunset) mode.
 * Total cost: 2 draw calls in sunset mode, 0 draw calls in day/night modes.
 */
export function createSunsetGodRays({ scene, isMobile = isMobileDevice() }) {
  const group = new THREE.Group();
  group.name = 'SunsetGodRays';
  group.visible = false;

  // 6 strategic golden shafts pouring past the church tower, through the West Wall square opening,
  // over the monumental fountain, between the monument trees, and grazing the Town Hall balconies
  const shaftGeo = buildShaftsGeometry([
    { x: -16.5, y: 13.5, z: -13.0, widthTop: 3.4, widthBot: 7.4, length: 30, twist: 0.15 },
    { x: -16.9, y:  2.2, z: -10.2, widthTop: 1.5, widthBot: 3.8, length: 14, twist: 0.35 },
    { x: -12.0, y: 11.2, z:  -7.5, widthTop: 3.0, widthBot: 6.8, length: 28, twist: 0.48 },
    { x: -15.8, y:  9.0, z:  -1.5, widthTop: 2.8, widthBot: 6.8, length: 28, twist: 0.82 },
    { x: -16.2, y:  7.8, z:   5.8, widthTop: 3.0, widthBot: 7.2, length: 26, twist: 0.28 },
    { x:  -6.5, y: 12.6, z:  -8.5, widthTop: 3.6, widthBot: 8.2, length: 26, twist: 0.60 },
  ]);

  const shaftMat = new THREE.ShaderMaterial({
    vertexShader: SHAFT_VERT,
    fragmentShader: SHAFT_FRAG,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uColorTop: { value: new THREE.Color('#FFD68A') },
      uColorBot: { value: new THREE.Color('#F0843B') },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: true,
  });

  const shaftMesh = new THREE.Mesh(shaftGeo, shaftMat);
  shaftMesh.frustumCulled = false;
  shaftMesh.renderOrder = 3;
  group.add(shaftMesh);

  // Sparse golden dust motes drifting lazily in the low sunset shafts (100% vertex-shader animated)
  const moteCount = isMobile ? 55 : 115;
  const motePos = new Float32Array(moteCount * 3);
  const motePhase = new Float32Array(moteCount);
  const moteSize = new Float32Array(moteCount);

  for (let i = 0; i < moteCount; i++) {
    motePos[i * 3 + 0] = -15.0 + Math.random() * 25.0;
    motePos[i * 3 + 1] = 0.8 + Math.random() * 4.6;
    motePos[i * 3 + 2] = -11.5 + Math.random() * 22.5;
    motePhase[i] = Math.random() * Math.PI * 2;
    moteSize[i] = 1.4 + Math.random() * 2.0;
  }

  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
  moteGeo.setAttribute('aPhase', new THREE.BufferAttribute(motePhase, 1));
  moteGeo.setAttribute('aSize', new THREE.BufferAttribute(moteSize, 1));

  const moteMat = new THREE.ShaderMaterial({
    vertexShader: MOTE_VERT,
    fragmentShader: MOTE_FRAG,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 1.5) },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: true,
  });

  const motePoints = new THREE.Points(moteGeo, moteMat);
  motePoints.frustumCulled = false;
  motePoints.renderOrder = 4;
  group.add(motePoints);

  scene.add(group);

  let currentBlend = 0;
  let elapsed = 0;

  function update(dt, context) {
    const safeDt = Math.min(Math.max(dt || 0, 0), 0.05);
    const isSunset = context?.timeOfDay === 'sunset';
    const weather = context?.weather || 'clear';
    // Soften shafts slightly during heavy rain/fog while keeping warm golden glow in clear sunset
    const weatherScale = weather === 'clear' ? 1.0 : weather === 'fog' ? 0.55 : 0.40;
    const targetBlend = isSunset ? weatherScale : 0.0;

    if (currentBlend < 0.002 && targetBlend <= 0) {
      group.visible = false;
      return;
    }

    const alpha = 1 - Math.exp(-3.2 * safeDt);
    currentBlend += (targetBlend - currentBlend) * alpha;
    if (currentBlend < 0.002 && targetBlend <= 0) {
      currentBlend = 0;
      group.visible = false;
      return;
    }

    group.visible = true;
    elapsed += safeDt;
    shaftMat.uniforms.uTime.value = elapsed;
    shaftMat.uniforms.uOpacity.value = 0.12 * currentBlend;
    moteMat.uniforms.uTime.value = elapsed;
    moteMat.uniforms.uOpacity.value = 0.54 * currentBlend;
  }

  function setImmediate(isSunset) {
    currentBlend = isSunset ? 1.0 : 0.0;
    group.visible = isSunset;
    shaftMat.uniforms.uOpacity.value = 0.12 * currentBlend;
    moteMat.uniforms.uOpacity.value = 0.54 * currentBlend;
  }

  function dispose() {
    scene.remove(group);
    shaftGeo.dispose();
    shaftMat.dispose();
    moteGeo.dispose();
    moteMat.dispose();
  }

  return {
    group,
    update,
    setImmediate,
    dispose,
  };
}
