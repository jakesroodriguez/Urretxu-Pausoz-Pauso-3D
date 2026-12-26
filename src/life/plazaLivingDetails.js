import * as THREE from 'three';

/**
 * Living Plaza Details for Urretxu Plaza Iparragirre:
 * 1) Animated West Fountain (glistening falling water stream, animated concentric basin ripples, splash mist)
 * 2) Gentle Breeze-Falling 3D Leaves drifting down from both leafy tree canopies (using hyper-realistic leaf atlas)
 * 3) Real-Time Wind-Rippling Ayuntamiento Flags (vertex shader anchored to each flagpole mast)
 */

// Blender Z-up -> Three.js Y-up (x, z, -y)
const FOUNTAIN_SPOUT = new THREE.Vector3(-16.512, 1.303, 11.2);
const FOUNTAIN_IMPACT = new THREE.Vector3(-16.435, 0.562, 11.2);
const FOUNTAIN_BASIN_CENTER = new THREE.Vector3(-16.275, 0.564, 11.2);

const TREE_CANOPIES_IPARRAGIRRE = [
  { x: -6.2, y: 5.5, z: -5.5, rx: 2.8, ry: 1.5, rz: 2.8 }, // West tree
  { x: 3.35, y: 6.3, z: -5.6, rx: 3.2, ry: 1.7, rz: 3.2 }, // East tree
];

const TREE_CANOPIES_PAGOETA = [
  { x: -25.05, y: 4.30, z: 12.81, rx: 2.45, ry: 1.3, rz: 2.45 }, // Arbol_Plaza_SO
  { x:  19.18, y: 4.26, z: 12.82, rx: 2.43, ry: 1.3, rz: 2.43 }, // Arbol_Plaza_SE
  { x: -27.60, y: 3.29, z: -10.46, rx: 2.04, ry: 1.1, rz: 2.04 }, // Arbol_Oeste_Ikastola
  { x:  28.42, y: 11.91, z:  5.21, rx: 2.68, ry: 1.6, rz: 2.68 }, // Arbol_Ladera_1 (bosquete ASPACE)
  { x:  27.33, y:  9.51, z:  9.61, rx: 2.53, ry: 1.5, rz: 2.53 }, // Arbol_Ladera_2 (bosquete mural)
  { x:  29.37, y: 10.88, z:  1.68, rx: 2.47, ry: 1.5, rz: 2.47 }, // Arbol_Aspace_Terraza_1
  { x:  25.91, y:  7.51, z: 12.43, rx: 2.22, ry: 1.3, rz: 2.22 }, // Arbol_Ladera_SE
];

let activeTreeCanopies = TREE_CANOPIES_IPARRAGIRRE;

const TAU = Math.PI * 2;

function createCurledLeafGeometry(quadrantIndex) {
  // 2x2 subdivided curled leaf card mapped to one quadrant of the 2x2 leaf atlas
  const qCol = quadrantIndex % 2;
  const qRow = 1 - Math.floor(quadrantIndex / 2); // top row = v [0.5, 1]
  const uMin = qCol * 0.5 + 0.01;
  const uMax = (qCol + 1) * 0.5 - 0.01;
  const vMin = qRow * 0.5 + 0.01;
  const vMax = (qRow + 1) * 0.5 - 0.01;

  const geo = new THREE.PlaneGeometry(0.16, 0.16, 2, 2);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;

  for (let i = 0; i < pos.count; i++) {
    const lx = pos.getX(i);
    const ly = pos.getY(i);
    // Gentle organic cup + twist so spinning leaves catch sunlight from all angles
    const curl = 0.022 * ((lx / 0.08) ** 2 + 0.6 * (ly / 0.08) ** 2) + 0.008 * (lx / 0.08) * (ly / 0.08);
    pos.setZ(i, curl);

    const tu = uv.getX(i);
    const tv = uv.getY(i);
    uv.setXY(i, uMin + (uMax - uMin) * tu, vMin + (vMax - vMin) * tv);
  }
  geo.computeVertexNormals();
  return geo;
}

function setupAnimatedFountain(parentGroup) {
  const fountainGroup = new THREE.Group();
  fountainGroup.name = 'AnimatedWestFountain';
  parentGroup.add(fountainGroup);

  const disposables = [];

  // 1. Animated glistening water stream tube along the exact parabolic fall
  const curvePts = [];
  const x0 = FOUNTAIN_SPOUT.x;
  const y0 = FOUNTAIN_SPOUT.y;
  const z0 = FOUNTAIN_SPOUT.z;
  const dx = FOUNTAIN_IMPACT.x - x0;
  const dy = y0 - FOUNTAIN_IMPACT.y;
  for (let i = 0; i <= 14; i++) {
    const t = i / 14;
    const px = x0 + dx * Math.pow(t, 0.82);
    const py = y0 - 0.14 * dy * t - 0.86 * dy * t * t;
    curvePts.push(new THREE.Vector3(px, py, z0));
  }
  const streamCurve = new THREE.CatmullRomCurve3(curvePts);
  const streamGeo = new THREE.TubeGeometry(streamCurve, 18, 0.011, 8, false);
  disposables.push(streamGeo);

  const streamUniforms = {
    uTime: { value: 0 },
  };
  const streamMat = new THREE.ShaderMaterial({
    uniforms: streamUniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: `
      varying vec2 vUv;
      uniform float uTime;
      void main() {
        vUv = uv;
        vec3 p = position;
        float flutter = sin(uv.x * 26.0 - uTime * 16.0) * 0.0018 * uv.x;
        p.z += flutter;
        p.x += cos(uv.x * 19.0 - uTime * 14.0) * 0.0014 * uv.x;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform float uTime;
      void main() {
        float flow1 = sin(vUv.x * 34.0 - uTime * 22.0 + vUv.y * 6.2831) * 0.5 + 0.5;
        float flow2 = sin(vUv.x * 62.0 - uTime * 31.0 - vUv.y * 12.566) * 0.5 + 0.5;
        float foam = smoothstep(0.55, 0.98, flow1 * 0.65 + flow2 * 0.35);
        vec3 waterCol = mix(vec3(0.68, 0.87, 0.96), vec3(0.96, 0.99, 1.0), foam * 0.8);
        float alpha = 0.62 + foam * 0.30;
        gl_FragColor = vec4(waterCol, alpha);
      }
    `,
  });
  disposables.push(streamMat);

  const streamMesh = new THREE.Mesh(streamGeo, streamMat);
  streamMesh.name = 'Fountain_Animated_Stream';
  fountainGroup.add(streamMesh);

  // 2. Animated shimmering basin water plane with expanding concentric ripples
  const basinGeo = new THREE.PlaneGeometry(0.56, 0.66, 1, 1);
  basinGeo.rotateX(-Math.PI / 2);
  disposables.push(basinGeo);

  const rippleUniforms = {
    uTime: { value: 0 },
    uImpactUv: { value: new THREE.Vector2(0.22, 0.5) },
  };
  const basinMat = new THREE.ShaderMaterial({
    uniforms: rippleUniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform float uTime;
      uniform vec2 uImpactUv;
      void main() {
        vec2 d = (vUv - uImpactUv) * vec2(0.56, 0.66);
        float dist = length(d);
        float wave1 = sin(dist * 72.0 - uTime * 8.5);
        float wave2 = sin(dist * 115.0 - uTime * 11.2);
        float ring = smoothstep(0.62, 0.96, wave1 * 0.65 + wave2 * 0.35) * exp(-dist * 5.2);
        float coreFoam = exp(-dist * 28.0) * (0.72 + 0.28 * sin(uTime * 18.0));
        // Soft edge fade inside stone basin
        float edgeX = smoothstep(0.0, 0.12, vUv.x) * smoothstep(1.0, 0.88, vUv.x);
        float edgeY = smoothstep(0.0, 0.12, vUv.y) * smoothstep(1.0, 0.88, vUv.y);
        float mask = edgeX * edgeY;
        vec3 col = mix(vec3(0.45, 0.72, 0.84), vec3(0.95, 0.99, 1.0), clamp(ring + coreFoam, 0.0, 1.0));
        float alpha = (0.14 + ring * 0.45 + coreFoam * 0.65) * mask;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
  disposables.push(basinMat);

  const basinOverlay = new THREE.Mesh(basinGeo, basinMat);
  basinOverlay.position.copy(FOUNTAIN_BASIN_CENTER);
  basinOverlay.name = 'Fountain_Animated_Ripples';
  fountainGroup.add(basinOverlay);

  // 3. Tiny animated water splash droplets bouncing around impact point
  const DROP_COUNT = 18;
  const dropGeo = new THREE.SphereGeometry(0.0085, 5, 4);
  const dropMat = new THREE.MeshBasicMaterial({
    color: 0xdcf4ff,
    transparent: true,
    opacity: 0.78,
  });
  disposables.push(dropGeo, dropMat);

  const dropInst = new THREE.InstancedMesh(dropGeo, dropMat, DROP_COUNT);
  dropInst.name = 'Fountain_Splash_Instanced';
  dropInst.frustumCulled = false;
  dropInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  fountainGroup.add(dropInst);
  const dropDummy = new THREE.Object3D();

  const droplets = [];
  for (let i = 0; i < DROP_COUNT; i++) {
    const angle = (i / DROP_COUNT) * TAU + (i % 3) * 0.35;
    const speed = 0.22 + (i % 5) * 0.055;
    const up = 0.42 + (i % 4) * 0.09;
    droplets.push({
      phase: (i / DROP_COUNT) * 0.42,
      life: 0.34 + (i % 4) * 0.05,
      vx: Math.cos(angle) * speed,
      vz: Math.sin(angle) * speed,
      vy: up,
    });
  }

  return {
    update(dt, elapsed) {
      streamUniforms.uTime.value = elapsed;
      rippleUniforms.uTime.value = elapsed;

      for (let i = 0; i < droplets.length; i++) {
        const d = droplets[i];
        d.phase += dt;
        if (d.phase >= d.life) {
          d.phase -= d.life;
        }
        const t = d.phase;
        const px = FOUNTAIN_IMPACT.x + d.vx * t;
        const py = FOUNTAIN_IMPACT.y + d.vy * t - 2.6 * t * t;
        const pz = FOUNTAIN_IMPACT.z + d.vz * t;
        const sc = Math.max(0.15, 1.0 - t / d.life);
        dropDummy.position.set(px, Math.max(FOUNTAIN_IMPACT.y - 0.01, py), pz);
        dropDummy.scale.setScalar(sc);
        dropDummy.updateMatrix();
        dropInst.setMatrixAt(i, dropDummy.matrix);
      }
      dropInst.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      dropInst.dispose?.();
      for (const r of disposables) r.dispose?.();
    },
  };
}

function setupFallingLeaves(parentGroup, isMobile) {
  const leafGroup = new THREE.Group();
  leafGroup.name = 'BreezeFallingLeaves';
  parentGroup.add(leafGroup);

  const disposables = [];
  const texLoader = new THREE.TextureLoader();
  const leafTex = texLoader.load('./textures/hojas_caidas_albedo.png');
  leafTex.colorSpace = THREE.SRGBColorSpace;
  disposables.push(leafTex);

  const leafMat = new THREE.MeshStandardMaterial({
    map: leafTex,
    alphaTest: 0.42,
    transparent: false,
    side: THREE.DoubleSide,
    roughness: 0.65,
    metalness: 0.0,
  });
  disposables.push(leafMat);

  const geos = [0, 1, 2, 3].map((q) => {
    const g = createCurledLeafGeometry(q);
    disposables.push(g);
    return g;
  });

  const LEAF_COUNT = isMobile ? 20 : 34;
  const perQuadCounts = [0, 0, 0, 0];
  for (let i = 0; i < LEAF_COUNT; i++) perQuadCounts[i % 4] += 1;

  const leafInsts = geos.map((g, qIdx) => {
    const inst = new THREE.InstancedMesh(g, leafMat, Math.max(1, perQuadCounts[qIdx]));
    inst.count = perQuadCounts[qIdx];
    inst.castShadow = false;
    inst.receiveShadow = false;
    inst.frustumCulled = false;
    inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    leafGroup.add(inst);
    return inst;
  });

  const leafDummy = new THREE.Object3D();
  const leaves = [];
  const quadWriteIdx = [0, 0, 0, 0];

  function resetLeaf(leaf, randomProgress = false) {
    const canopy = activeTreeCanopies[leaf.treeIndex % activeTreeCanopies.length];
    const ang = Math.random() * TAU;
    const rad = Math.sqrt(Math.random());
    leaf.x = canopy.x + Math.cos(ang) * canopy.rx * rad;
    leaf.z = canopy.z + Math.sin(ang) * canopy.rz * rad;
    leaf.startY = canopy.y - 0.6 + Math.random() * canopy.ry;
    leaf.y = randomProgress
      ? 0.55 + Math.random() * (leaf.startY - 0.55)
      : leaf.startY;
    leaf.fallSpeed = 0.36 + Math.random() * 0.24;
    leaf.swayAmp = 0.28 + Math.random() * 0.32;
    leaf.swayFreq = 1.15 + Math.random() * 0.95;
    leaf.phase = Math.random() * TAU;
    leaf.spinY = (Math.random() - 0.5) * 1.4;
    leaf.windX = 0.14 + Math.random() * 0.12;
    leaf.windZ = 0.08 + Math.random() * 0.14;
    leaf.groundTimer = 0;
    leaf.groundDuration = 2.2 + Math.random() * 2.4;
    leaf.scale = 0.82 + Math.random() * 0.50;
    leaf.rotX = Math.PI * 0.5;
    leaf.rotZ = 0;
  }

  for (let i = 0; i < LEAF_COUNT; i++) {
    const q = i % 4;
    const instIdx = quadWriteIdx[q]++;
    const leaf = {
      quad: q,
      instIdx,
      treeIndex: i,
      x: 0,
      y: 0,
      z: 0,
      startY: 5.5,
      fallSpeed: 0.45,
      swayAmp: 0.35,
      swayFreq: 1.5,
      phase: 0,
      spinY: 0.5,
      windX: 0.18,
      windZ: 0.12,
      groundTimer: 0,
      groundDuration: 2.5,
      scale: 1.0,
      rotX: Math.PI * 0.5,
      rotZ: 0,
    };
    resetLeaf(leaf, true);
    leaves.push(leaf);
  }

  return {
    update(dt, elapsed, weather = 'clear') {
      const windBoost = weather === 'sirimiri' || weather === 'snow' ? 1.55 : 1.0;

      for (let i = 0; i < leaves.length; i++) {
        const l = leaves[i];
        const onParterre =
          activeTreeCanopies === TREE_CANOPIES_IPARRAGIRRE &&
          l.x >= -10.2 &&
          l.x <= 6.2 &&
          l.z >= -7.8 &&
          l.z <= -2.2;
        const floorY = onParterre ? 0.53 : 0.014;

        let drawScale = l.scale;
        let rotY = elapsed * l.spinY + l.phase;
        if (l.y > floorY) {
          l.y -= l.fallSpeed * dt;
          const sway = Math.sin(elapsed * l.swayFreq + l.phase);
          const swayCos = Math.cos(elapsed * l.swayFreq * 0.85 + l.phase);
          l.x += (l.windX * windBoost + sway * l.swayAmp * 0.55) * dt;
          l.z += (l.windZ * windBoost + swayCos * l.swayAmp * 0.45) * dt;

          l.rotX = Math.PI * 0.5 + sway * 0.62;
          l.rotZ = swayCos * 0.58;
          leafDummy.position.set(l.x, Math.max(floorY, l.y), l.z);
        } else {
          l.groundTimer += dt;
          const fadeOut = l.groundTimer > l.groundDuration - 0.5
            ? Math.max(0.01, (l.groundDuration - l.groundTimer) / 0.5)
            : 1.0;
          drawScale = l.scale * fadeOut;
          l.rotX += (-Math.PI * 0.5 - l.rotX) * Math.min(1, dt * 6);
          l.rotZ += (0 - l.rotZ) * Math.min(1, dt * 6);
          leafDummy.position.set(l.x, floorY, l.z);

          if (l.groundTimer >= l.groundDuration) {
            resetLeaf(l, false);
          }
        }

        leafDummy.rotation.set(l.rotX, rotY, l.rotZ);
        leafDummy.scale.setScalar(drawScale);
        leafDummy.updateMatrix();
        leafInsts[l.quad].setMatrixAt(l.instIdx, leafDummy.matrix);
      }

      for (let q = 0; q < leafInsts.length; q++) {
        leafInsts[q].instanceMatrix.needsUpdate = true;
      }
    },
    resetAll() {
      for (let i = 0; i < leaves.length; i++) {
        resetLeaf(leaves[i], true);
      }
    },
    dispose() {
      for (const inst of leafInsts) inst.dispose?.();
      for (const r of disposables) r.dispose?.();
    },
  };
}

function setupWavingFlags(initialRoot) {
  const windUniforms = {
    uFlagTime: { value: 0 },
    uWindStrength: { value: 1.0 },
  };
  const attachedRoots = new WeakSet();
  const clonedFlagMaterials = new Set();
  const CLOTH_MAT_RE = /Bandera_|Flor_Roja|Verde_Pino/i;

  function computeHorizontalFlagBasis(geometry) {
    const posAttr = geometry?.attributes?.position;
    const uvAttr = geometry?.attributes?.uv;
    if (!posAttr || posAttr.count < 4) return null;

    if (uvAttr && uvAttr.count === posAttr.count) {
      const hoistTop = new THREE.Vector3();
      const hoistBot = new THREE.Vector3();
      const hoistMid = new THREE.Vector3();
      const tipMid = new THREE.Vector3();
      let cTop = 0;
      let cBot = 0;
      let cHoist = 0;
      let cTip = 0;
      for (let i = 0; i < posAttr.count; i += 1) {
        const u = uvAttr.getX(i);
        const v = uvAttr.getY(i);
        const x = posAttr.getX(i);
        const y = posAttr.getY(i);
        const z = posAttr.getZ(i);
        if (u <= 0.03) {
          hoistMid.set(hoistMid.x + x, hoistMid.y + y, hoistMid.z + z);
          cHoist += 1;
          if (v >= 0.92) {
            hoistTop.set(hoistTop.x + x, hoistTop.y + y, hoistTop.z + z);
            cTop += 1;
          } else if (v <= 0.08) {
            hoistBot.set(hoistBot.x + x, hoistBot.y + y, hoistBot.z + z);
            cBot += 1;
          }
        } else if (u >= 0.97) {
          tipMid.set(tipMid.x + x, tipMid.y + y, tipMid.z + z);
          cTip += 1;
        }
      }
      if (cHoist > 0 && cTip > 0 && cTop > 0 && cBot > 0) {
        hoistMid.divideScalar(cHoist);
        hoistTop.divideScalar(cTop);
        hoistBot.divideScalar(cBot);
        tipMid.divideScalar(cTip);
        const upDir = hoistTop.sub(hoistBot).normalize();
        const rawFly = tipMid.sub(hoistMid);
        const flyDir = rawFly.clone().addScaledVector(upDir, -rawFly.dot(upDir));
        const flagLen = flyDir.length();
        if (flagLen > 0.25) {
          flyDir.divideScalar(flagLen);
          const perpDir = new THREE.Vector3().crossVectors(flyDir, upDir).normalize();
          return { hoistOrigin: hoistMid, flyDir, upDir, perpDir, flagLen };
        }
      }
    }
    return null;
  }

  function attachRoot(root) {
    if (!root || attachedRoots.has(root)) return;
    attachedRoots.add(root);
    let flagMeshCount = 0;

    root.traverse((node) => {
      if (!node.isMesh) return;
      const isIkurrinaNode = /Ikurrina_Bandera_Viento/i.test(node.name || '');
      let isFlagNode = isIkurrinaNode || /Ayto_Banderas/i.test(node.name || '');
      let curr = node.parent;
      while (!isFlagNode && curr) {
        if (/Ayto_Banderas|Ikurrina_Bandera_Viento/i.test(curr.name || '')) {
          isFlagNode = true;
        }
        curr = curr.parent;
      }
      if (!isFlagNode) return;

      const mats = Array.isArray(node.material) ? node.material : [node.material];
      const hasClothMat = mats.some((m) => m && CLOTH_MAT_RE.test(m.name || ''));
      if (!hasClothMat) return;

      const horizBasis = isIkurrinaNode || mats.some((m) => /Bandera_Ikurrina/i.test(m?.name || ''))
        ? computeHorizontalFlagBasis(node.geometry)
        : null;

      const box = new THREE.Box3().setFromObject(node);
      const topY = Number.isFinite(box.max.y) ? box.max.y : 6.1;
      const heightY = Math.max(0.2, box.max.y - box.min.y);

      const clonedMats = mats.map((origMat) => {
        if (!origMat || !CLOTH_MAT_RE.test(origMat.name || '')) return origMat;
        const mat = origMat.clone();
        clonedFlagMaterials.add(mat);
        mat.side = THREE.DoubleSide;
        if (horizBasis) {
          mat.onBeforeCompile = (shader) => {
            shader.uniforms.uFlagTime = windUniforms.uFlagTime;
            shader.uniforms.uWindStrength = windUniforms.uWindStrength;
            shader.uniforms.uHoistOrigin = { value: horizBasis.hoistOrigin };
            shader.uniforms.uFlyDir = { value: horizBasis.flyDir };
            shader.uniforms.uUpDir = { value: horizBasis.upDir };
            shader.uniforms.uPerpDir = { value: horizBasis.perpDir };
            shader.uniforms.uFlagLen = { value: horizBasis.flagLen };

            shader.vertexShader = shader.vertexShader
              .replace(
                '#include <common>',
                `#include <common>
                 uniform float uFlagTime;
                 uniform float uWindStrength;
                 uniform vec3 uHoistOrigin;
                 uniform vec3 uFlyDir;
                 uniform vec3 uUpDir;
                 uniform vec3 uPerpDir;
                 uniform float uFlagLen;`
              )
              .replace(
                '#include <begin_vertex>',
                `#include <begin_vertex>
                 vec3 flagRel = transformed - uHoistOrigin;
                 float flyU = clamp(dot(flagRel, uFlyDir) / max(uFlagLen, 0.25), 0.0, 1.0);
                 float vPos = dot(flagRel, uUpDir);
                 float w = flyU * flyU;
                 float gust = 0.80 + 0.34 * sin(uFlagTime * 0.95 + flyU * 1.5);
                 float waveA = sin(uFlagTime * 5.0 - flyU * 8.5 + vPos * 0.9) * 0.28;
                 float waveB = cos(uFlagTime * 8.4 - flyU * 14.0 - vPos * 1.3) * 0.10;
                 float flutterUp = sin(uFlagTime * 5.8 - flyU * 9.2) * 0.11;
                 transformed += uPerpDir * ((waveA + waveB) * w * uWindStrength * gust);
                 transformed += uUpDir * (flutterUp * w * uWindStrength);`
              );
          };
          mat.customProgramCacheKey = () => `ikurrina-wind-${horizBasis.flagLen.toFixed(2)}`;
        } else {
          mat.onBeforeCompile = (shader) => {
            shader.uniforms.uFlagTime = windUniforms.uFlagTime;
            shader.uniforms.uWindStrength = windUniforms.uWindStrength;
            shader.uniforms.uFlagTopY = { value: topY };
            shader.uniforms.uFlagHeight = { value: heightY };

            shader.vertexShader = shader.vertexShader
              .replace(
                '#include <common>',
                `#include <common>
                 uniform float uFlagTime;
                 uniform float uWindStrength;
                 uniform float uFlagTopY;
                 uniform float uFlagHeight;`
              )
              .replace(
                '#include <begin_vertex>',
                `#include <begin_vertex>
                 float dropFrac = clamp((uFlagTopY - transformed.y) / max(uFlagHeight, 0.25), 0.0, 1.0);
                 float phase = transformed.z * 2.4 + transformed.y * 5.2;
                 float gust = 0.72 + 0.28 * sin(uFlagTime * 0.85 + transformed.z * 0.6);
                 float waveA = sin(uFlagTime * 4.4 - phase) * 0.055;
                 float waveB = cos(uFlagTime * 7.1 - phase * 1.65) * 0.022;
                 float amp = dropFrac * dropFrac * uWindStrength * gust;
                 transformed.z += (waveA + waveB) * amp;
                 transformed.x += sin(uFlagTime * 3.6 - phase * 1.2) * 0.032 * amp;`
              );
          };
          mat.customProgramCacheKey = () => `ayto-flag-wind-${topY.toFixed(2)}`;
        }
        mat.needsUpdate = true;
        return mat;
      });

      node.material = Array.isArray(node.material) ? clonedMats : clonedMats[0];
      flagMeshCount += 1;
    });

    if (flagMeshCount > 0) {
      console.info(`[PlazaLivingDetails] Enabled real-time wind animation on ${flagMeshCount} flag cloth primitives.`);
    }
  }

  attachRoot(initialRoot);

  return {
    attachRoot,
    update(dt, elapsed, weather = 'clear') {
      windUniforms.uFlagTime.value = elapsed;
      const targetWind = weather === 'sirimiri' || weather === 'snow' ? 1.55 : 1.0;
      windUniforms.uWindStrength.value += (targetWind - windUniforms.uWindStrength.value) * Math.min(1, dt * 2.5);
    },
    dispose() {
      for (const m of clonedFlagMaterials) {
        m.dispose();
      }
      clonedFlagMaterials.clear();
    },
  };
}

export function createPlazaLivingDetails({ scene, root, isMobile = false } = {}) {
  const group = new THREE.Group();
  group.name = 'PlazaLivingDetails';
  if (scene) {
    scene.add(group);
  }

  const fountain = setupAnimatedFountain(group);
  const leaves = setupFallingLeaves(group, isMobile);
  const flags = setupWavingFlags(root);

  let elapsed = 0;
  let isIparragirre = true;
  let hasWavingFlags = true;

  return {
    group,
    attachRoot(nextRoot) {
      flags.attachRoot(nextRoot);
    },
    setLocationPreset(sceneId) {
      isIparragirre = sceneId === 'iparragirre-plaza' || !sceneId;
      hasWavingFlags = sceneId === 'iparragirre-plaza' || sceneId === 'gernikako-arbola-plaza' || !sceneId;
      const fountainNode = group.getObjectByName('AnimatedWestFountain');
      if (fountainNode) fountainNode.visible = isIparragirre;
      activeTreeCanopies = isIparragirre ? TREE_CANOPIES_IPARRAGIRRE : TREE_CANOPIES_PAGOETA;
      leaves.resetAll?.();
    },
    update(dt, context = {}) {
      const safeDt = dt > 0 && dt < 0.2 ? dt : 0.016;
      elapsed += safeDt;
      const weather = context.weather || 'clear';
      if (isIparragirre) {
        fountain.update(safeDt, elapsed);
        leaves.update(safeDt, elapsed, weather);
      } else if (group.visible) {
        leaves.update(safeDt, elapsed, weather);
      }
      if (hasWavingFlags) {
        flags.update(safeDt, elapsed, weather);
      }
    },
    dispose() {
      fountain.dispose();
      leaves.dispose();
      flags.dispose();
      if (group.parent) group.parent.remove(group);
    },
  };
}
