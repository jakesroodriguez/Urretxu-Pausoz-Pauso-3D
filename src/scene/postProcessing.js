import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import {
  createIphoneSapphireLensTexture,
  MAX_RAIN_DROPS,
} from './iphone15ProOptics.js';

const FPV_BLUR_SHADER = {
  uniforms: {
    tDiffuse: { value: null },
    uFocus: { value: new THREE.Vector2(0.5, 0.48) },
    uForward: { value: 0 },
    uLateral: { value: new THREE.Vector2(0, 0) },
    uRoll: { value: 0 },
    uStrength: { value: 0 },
    uTime: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uFocus;
    uniform float uForward;
    uniform vec2 uLateral;
    uniform float uRoll;
    uniform float uStrength;
    uniform float uTime;
    varying vec2 vUv;

    float ign(vec2 p) {
      vec3 m = vec3(0.06711056, 0.00583715, 52.9829189);
      return fract(m.z * fract(dot(p, m.xy)));
    }

    void main() {
      vec2 d = vUv - uFocus;
      float r = length(d);
      float radialMask = smoothstep(0.14, 0.72, r);
      float sideWeight = mix(0.68, 1.38, abs(d.x) / max(r, 0.0001));
      float mask = radialMask * sideWeight * uStrength;

      vec2 radialFlow = d * uForward * (0.45 + 0.85 * r);
      vec2 rollFlow = vec2(-d.y, d.x) * uRoll;
      vec2 vel = (radialFlow + uLateral * (0.40 + 0.60 * radialMask) + rollFlow) * mask;

      float vLen = length(vel);
      const float MAX_BLUR = 0.052;
      if (vLen > MAX_BLUR) {
        vel *= (MAX_BLUR / vLen);
        vLen = MAX_BLUR;
      }

      if (vLen < 0.00045 || uStrength <= 0.001) {
        gl_FragColor = texture2D(tDiffuse, vUv);
        return;
      }

      float jitter = ign(gl_FragCoord.xy + vec2(uTime * 53.0, uTime * 31.0)) - 0.5;
      const int SAMPLES = 8;
      const float INV_SAMPLES = 1.0 / 8.0;
      vec3 accum = vec3(0.0);
      float totalWeight = 0.0;

      for (int i = 0; i < SAMPLES; i++) {
        float t = (float(i) + 0.5 + jitter) * INV_SAMPLES - 0.5;
        vec2 sampleUv = clamp(vUv + vel * t, vec2(0.001), vec2(0.999));
        float w = 1.0 - abs(t) * 1.1;
        accum += texture2D(tDiffuse, sampleUv).rgb * w;
        totalWeight += w;
      }

      vec3 color = accum / max(totalWeight, 0.0001);
      float caAmt = min(vLen * 0.04, 0.0016) * radialMask;
      if (caAmt > 0.00025) {
        vec2 caDir = d * caAmt;
        float rCh = texture2D(tDiffuse, clamp(vUv + caDir, vec2(0.001), vec2(0.999))).r;
        float bCh = texture2D(tDiffuse, clamp(vUv - caDir, vec2(0.001), vec2(0.999))).b;
        color.r = mix(color.r, rCh, 0.24);
        color.b = mix(color.b, bCh, 0.24);
      }

      gl_FragColor = vec4(color, 1.0);
    }
  `,
};

const VOLUMETRIC_SUN_SHADER = {
  uniforms: {
    tDiffuse: { value: null },
    uSunScreenPos: { value: new THREE.Vector2(0.5, 0.5) },
    uSunColor: { value: new THREE.Color('#FFD296') },
    uStrength: { value: 0.0 },
    uSunFacing: { value: 0.0 },
    uSteps: { value: 14 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uSunScreenPos;
    uniform vec3 uSunColor;
    uniform float uStrength;
    uniform float uSunFacing;
    uniform int uSteps;
    varying vec2 vUv;

    float ignRay(vec2 p) {
      return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
    }

    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      if (uStrength <= 0.005 || uSunFacing <= 0.01) {
        gl_FragColor = base;
        return;
      }

      vec2 delta = (vUv - uSunScreenPos);
      float distSun = length(delta);
      vec2 stepUv = delta * (0.68 / float(max(uSteps, 1)));
      // Clamp max step reach so shafts remain taut & atmospheric
      float maxLen = 0.042;
      float sLen = length(stepUv);
      if (sLen > maxLen) {
        stepUv *= maxLen / sLen;
      }

      float jitter = ignRay(gl_FragCoord.xy);
      vec2 curUv = vUv - stepUv * jitter;
      float illumDecay = 1.0;
      float rays = 0.0;
      float weightSum = 0.0;

      for (int i = 0; i < 16; i++) {
        if (i >= uSteps) break;
        curUv -= stepUv;
        vec2 cUv = clamp(curUv, vec2(0.002), vec2(0.998));
        vec3 s = texture2D(tDiffuse, cUv).rgb;
        float luma = dot(s, vec3(0.2126, 0.7152, 0.0722));
        // Only bright sky / specular openings behind arches, roofs & leaves emit rays
        float skyMask = smoothstep(0.68, 1.35, luma);
        rays += skyMask * illumDecay;
        weightSum += illumDecay;
        illumDecay *= 0.91;
      }

      float rayNorm = rays / max(weightSum, 0.0001);
      float coneFalloff = exp(-distSun * 1.45) * 0.85 + 0.15;
      float boost = rayNorm * coneFalloff * uStrength * uSunFacing * 0.30;
      gl_FragColor = vec4(base.rgb + uSunColor * boost, base.a);
    }
  `,
};

const GROUND_SSR_SHADER = {
  uniforms: {
    tDiffuse: { value: null },
    uInvViewProj: { value: new THREE.Matrix4() },
    uViewProj: { value: new THREE.Matrix4() },
    uCameraPos: { value: new THREE.Vector3() },
    uGroundY: { value: 0.0 },
    uWetness: { value: 0.0 },
    uSkyReflTint: { value: new THREE.Color('#B8CEE8') },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform mat4 uInvViewProj;
    uniform mat4 uViewProj;
    uniform vec3 uCameraPos;
    uniform float uGroundY;
    uniform float uWetness;
    uniform vec3 uSkyReflTint;
    varying vec2 vUv;

    float ssrHash31(vec3 p) {
      p = fract(p * 0.1031);
      p += dot(p, p.yzx + 33.33);
      return fract((p.x + p.y) * p.z);
    }

    float ssrNoise(vec3 x) {
      vec3 i = floor(x);
      vec3 f = fract(x);
      f = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(mix(ssrHash31(i + vec3(0,0,0)), ssrHash31(i + vec3(1,0,0)), f.x),
            mix(ssrHash31(i + vec3(0,1,0)), ssrHash31(i + vec3(1,1,0)), f.x), f.y),
        mix(mix(ssrHash31(i + vec3(0,0,1)), ssrHash31(i + vec3(1,0,1)), f.x),
            mix(ssrHash31(i + vec3(0,1,1)), ssrHash31(i + vec3(1,1,1)), f.x), f.y),
        f.z
      );
    }

    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      if (uWetness <= 0.05) {
        gl_FragColor = base;
        return;
      }

      // Intersect primary camera ray with horizontal plaza ground plane (uGroundY)
      vec4 ndc = vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
      vec4 farW = uInvViewProj * ndc;
      farW.xyz /= max(abs(farW.w), 1e-5);
      vec3 rayDir = normalize(farW.xyz - uCameraPos);

      // Only lower-hemisphere rays hitting horizontal paving within 36m reflect
      if (rayDir.y >= -0.025 || uCameraPos.y <= uGroundY + 0.15) {
        gl_FragColor = base;
        return;
      }
      float tGround = (uGroundY - uCameraPos.y) / rayDir.y;
      if (tGround <= 0.4 || tGround > 36.0) {
        gl_FragColor = base;
        return;
      }

      vec3 worldHit = uCameraPos + rayDir * tGround;
      // Match the deterministic puddle field from photorealMaterials.js
      float pNoise = ssrNoise(worldHit * 0.42 + vec3(9.1, 0.0, 3.7));
      float puddle = smoothstep(0.55, 0.72, pNoise);
      float damp = 0.04 + 0.96 * (puddle * puddle);

      float baseLuma = dot(base.rgb, vec3(0.2126, 0.7152, 0.0722));
      float horizFade = smoothstep(-0.025, -0.14, rayDir.y) * (1.0 - smoothstep(18.0, 34.0, tGround));
      float fresnel = pow(1.0 - clamp(-rayDir.y, 0.0, 1.0), 3.0);
      float reflStrength = clamp(damp * uWetness * horizFade * (0.12 + 0.36 * fresnel), 0.0, 0.30);

      // Avoid wet open-sky puddle reflections inside shaded covered colonnades / benches
      if (reflStrength <= 0.015 || baseLuma > 1.45 || baseLuma < 0.045) {
        gl_FragColor = base;
        return;
      }

      // Micro water ripple perturbation
      float ripX = ssrNoise(worldHit * 3.8 + vec3(0.0, 0.0, 1.3)) - 0.5;
      float ripZ = ssrNoise(worldHit * 3.8 + vec3(4.1, 0.0, 0.0)) - 0.5;
      vec3 wetN = normalize(vec3(ripX * (1.0 - puddle) * 0.08, 1.0, ripZ * (1.0 - puddle) * 0.08));
      vec3 reflRay = reflect(rayDir, wetN);

      // Sample 4 stepped facade heights along reflected ray to reproject lit facades & streetlights cleanly
      vec3 reflCol = uSkyReflTint * 0.48;
      float found = 0.0;
      for (int s = 1; s <= 4; s++) {
        float marchD = float(s) * 4.2;
        vec3 probe = worldHit + reflRay * marchD;
        vec4 clip = uViewProj * vec4(probe, 1.0);
        if (clip.w > 0.1) {
          vec2 pUv = (clip.xy / clip.w) * 0.5 + 0.5;
          if (pUv.x > 0.03 && pUv.x < 0.97 && pUv.y > 0.05 && pUv.y < 0.97) {
            vec3 smp = texture2D(tDiffuse, pUv).rgb;
            float sEdge = smoothstep(0.03, 0.12, pUv.x) * smoothstep(0.97, 0.88, pUv.x)
                        * smoothstep(0.05, 0.16, pUv.y) * smoothstep(0.97, 0.85, pUv.y);
            reflCol = mix(reflCol, smp, sEdge);
            found = max(found, sEdge);
          }
        }
      }

      vec3 blurredRefl = mix(uSkyReflTint * 0.42, reflCol, 0.45 + 0.55 * puddle);
      gl_FragColor = vec4(mix(base.rgb, max(base.rgb * 0.72, blurredRefl), reflStrength * (0.65 + 0.35 * found)), base.a);
    }
  `,
};

const AE_METERING_SHADER = {
  uniforms: {
    tScene: { value: null },
    tPrevAe: { value: null },
    uLerpAlpha: { value: 0.08 },
    uBaseScale: { value: 1.0 },
    uNightFactor: { value: 0.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tScene;
    uniform sampler2D tPrevAe;
    uniform float uLerpAlpha;
    uniform float uBaseScale;
    uniform float uNightFactor;
    varying vec2 vUv;

    void main() {
      // 16 center-weighted GPU metering samples mirroring iPhone Matrix AE
      float logSum = 0.0;
      float wSum = 0.0;
      for (int iy = 0; iy < 4; iy++) {
        for (int ix = 0; ix < 4; ix++) {
          vec2 uv = vec2(0.18 + float(ix) * 0.213, 0.18 + float(iy) * 0.213);
          vec3 col = texture2D(tScene, uv).rgb;
          float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
          if (!all(lessThanEqual(abs(vec3(l)), vec3(65504.0)))) l = 0.35;
          float dC = length(uv - 0.5);
          float w = 1.0 + exp(-dC * dC * 10.0) * 1.6;
          logSum += log2(clamp(l, 0.035, 3.8)) * w;
          wSum += w;
        }
      }
      float avgLuma = exp2(logSum / max(wSum, 0.001));
      float targetKey = mix(0.36, 0.16, uNightFactor);
      float rawGain = pow(targetKey / max(avgLuma, 0.045), 0.38) * uBaseScale;
      float maxGain = mix(1.36, 1.14, uNightFactor);
      float minGain = mix(0.80, 0.78, uNightFactor);
      float targetGain = clamp(rawGain, minGain, maxGain);
      float prevGain = texture2D(tPrevAe, vec2(0.5)).r;
      if (!(prevGain >= 0.4 && prevGain <= 2.5)) prevGain = 1.0;
      float nextGain = mix(prevGain, targetGain, clamp(uLerpAlpha, 0.01, 1.0));
      gl_FragColor = vec4(nextGain, avgLuma, 0.0, 1.0);
    }
  `,
};

class AeMeteringPass extends Pass {
  constructor(canHalfFloat) {
    super();
    this.needsSwap = false;
    const rtOpts = {
      type: canHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: false,
      stencilBuffer: false,
    };
    this.rtA = new THREE.WebGLRenderTarget(1, 1, rtOpts);
    this.rtB = new THREE.WebGLRenderTarget(1, 1, rtOpts);
    this.useA = true;
    this.material = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(AE_METERING_SHADER.uniforms),
      vertexShader: AE_METERING_SHADER.vertexShader,
      fragmentShader: AE_METERING_SHADER.fragmentShader,
      depthTest: false,
      depthWrite: false,
    });
    this.fsQuad = new FullScreenQuad(this.material);
    this.lastMs = typeof performance !== 'undefined' ? performance.now() : 0;
    this.initialized = false;
  }

  getCurrentTexture() {
    return (this.useA ? this.rtA : this.rtB).texture;
  }

  render(renderer, _writeBuffer, readBuffer) {
    const now = typeof performance !== 'undefined' ? performance.now() : 0;
    const dt = Math.min(0.1, Math.max(0.001, (now - this.lastMs) * 0.001));
    this.lastMs = now;

    const srcAe = this.useA ? this.rtA : this.rtB;
    const dstAe = this.useA ? this.rtB : this.rtA;

    const prevRt = renderer.getRenderTarget();
    this.material.uniforms.tScene.value = readBuffer.texture;
    this.material.uniforms.tPrevAe.value = srcAe.texture;
    this.material.uniforms.uLerpAlpha.value = this.initialized ? (1.0 - Math.exp(-dt * 2.4)) : 1.0;
    this.initialized = true;

    renderer.setRenderTarget(dstAe);
    this.fsQuad.render(renderer);
    renderer.setRenderTarget(prevRt);

    this.useA = !this.useA;
  }

  dispose() {
    this.rtA.dispose();
    this.rtB.dispose();
    this.material.dispose();
    this.fsQuad.dispose();
  }
}

const BLOOM_STRENGTH_BY_MODE = {
  day: 0.16,
  sunset: 0.22,
  night: 0.24,
};

/**
 * Photographic Urretxu 3D & iPhone 15 Pro Optical Pipeline:
 * - MSAA HDR EffectComposer (desktop WebGL2)
 * - Half-resolution GTAO ambient occlusion (excluding sprites/glass/arrows/sky)
 * - HalfResGroundSSR wet puddle reflections during Sirimiri weather (desktop)
 * - VolumetricSunPass golden crepuscular rays past spires & Arkupeak (desktop)
 * - Selective HDR UnrealBloom
 * - GPU Matrix Auto-Exposure (1x1 HalfFloat ping-pong, zero CPU stall)
 * - Merged iPhone 15 Pro Uber-Output Pass: 0.5x barrel distortion, subtle HDR-reactive dirty
 *   sapphire lens + sapphire ghost orb, Sirimiri lens droplets, Smart HDR 5 warm tone curve, CMOS grain.
 */
export function createPostProcessing({ renderer, scene, camera, isMobile = false, qualityProfile = null } = {}) {
  const size = renderer.getSize(new THREE.Vector2());
  const dpr = renderer.getPixelRatio();
  const cssW = Math.max(1, size.x);
  const cssH = Math.max(1, size.y);
  const bufW = Math.max(1, Math.round(cssW * dpr));
  const bufH = Math.max(1, Math.round(cssH * dpr));
  const halfW = Math.max(1, Math.round(bufW * 0.5));
  const halfH = Math.max(1, Math.round(bufH * 0.5));

  const isWebGL2 = Boolean(renderer.capabilities?.isWebGL2);
  const canHalfFloat = Boolean(
    renderer.extensions?.has?.('EXT_color_buffer_float') ||
    renderer.extensions?.has?.('EXT_color_buffer_half_float')
  );
  const targetType = canHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType;
  const maxSamples = renderer.capabilities?.maxSamples || 0;
  const desiredSamples = qualityProfile?.msaaSamples ?? (isMobile ? 0 : 2);
  const samples = isWebGL2 && desiredSamples > 0 ? Math.min(desiredSamples, maxSamples || desiredSamples) : 0;

  const renderTarget = new THREE.WebGLRenderTarget(bufW, bufH, {
    type: targetType,
    samples,
  });
  renderTarget.texture.name = 'PlazaPostHDRTarget';

  const composer = new EffectComposer(renderer, renderTarget);
  composer._width = cssW;
  composer._height = cssH;
  composer._pixelRatio = dpr;

  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  let gtaoPass = null;
  let gtaoDesired = qualityProfile ? Boolean(qualityProfile.gtao) : !isMobile;
  const gtaoExcludedObjects = [];
  const gtaoSavedVisible = [];

  function rebuildGtaoExclusions() {
    gtaoExcludedObjects.length = 0;
    gtaoSavedVisible.length = 0;
    scene.traverse((object) => {
      const mat = object.material;
      const hasTransparent = Array.isArray(mat)
        ? mat.some((m) => m && (m.transparent || m.alphaTest > 0))
        : Boolean(mat && (mat.transparent || mat.alphaTest > 0));
      let hasDynamicAncestor = false;
      let cur = object;
      while (cur) {
        const nm = cur.name || '';
        if (/^(PlayerAvatar|NPC_|Paloma|Perro|Gato)/i.test(nm) || /Verja|Barandilla|Bolardo/i.test(nm)) {
          hasDynamicAncestor = true;
          break;
        }
        cur = cur.parent;
      }
      if (
        object.isPoints ||
        object.isLine ||
        object.isSprite ||
        object.isSkinnedMesh ||
        object.userData?.__skipGtao ||
        hasTransparent ||
        hasDynamicAncestor
      ) {
        gtaoExcludedObjects.push(object);
        gtaoSavedVisible.push(true);
      }
    });
  }

  if (!isMobile) {
    gtaoPass = new GTAOPass(scene, camera, halfW, halfH);
    gtaoPass.output = GTAOPass.OUTPUT.Default;
    gtaoPass.blendIntensity = 0.16;
    gtaoPass.enabled = gtaoDesired;
    gtaoPass.updateGtaoMaterial({
      radius: 0.72,
      distanceExponent: 1.85,
      thickness: 0.95,
      scale: 1.0,
      samples: 10,
      distanceFallOff: 1.0,
    });
    gtaoPass.updatePdMaterial({
      lumaPhi: 14,
      depthPhi: 3.5,
      normalPhi: 4.5,
      radius: 7,
      rings: 2,
      samples: 8,
    });

    gtaoPass.overrideVisibility = function overrideVisibilityFiltered() {
      for (let i = 0; i < gtaoExcludedObjects.length; i++) {
        const obj = gtaoExcludedObjects[i];
        gtaoSavedVisible[i] = obj.visible;
        obj.visible = false;
      }
    };
    gtaoPass.restoreVisibility = function restoreVisibilityFiltered() {
      for (let i = 0; i < gtaoExcludedObjects.length; i++) {
        gtaoExcludedObjects[i].visible = gtaoSavedVisible[i];
      }
    };

    rebuildGtaoExclusions();
    composer.addPass(gtaoPass);
  }

  // Wet Paving SSR pass (active ONLY on desktop during Sirimiri weather)
  const groundSsrPass = new ShaderPass(GROUND_SSR_SHADER);
  groundSsrPass.enabled = false;
  composer.addPass(groundSsrPass);

  // Crepuscular Volumetric Sun Rays pass (Desktop & Mobile)
  const volumetricSunPass = new ShaderPass(VOLUMETRIC_SUN_SHADER);
  volumetricSunPass.uniforms.uSteps.value = qualityProfile?.volumetricSteps ?? (isMobile ? 10 : 16);
  volumetricSunPass.enabled = Boolean(qualityProfile ? qualityProfile.volumetricRays : true);
  composer.addPass(volumetricSunPass);

  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(halfW, halfH),
    BLOOM_STRENGTH_BY_MODE.sunset,
    0.46,
    1.18
  );
  if (!canHalfFloat) {
    bloomPass.enabled = false;
  }
  composer.addPass(bloomPass);
  const softBloomTex =
    bloomPass.renderTargetsVertical?.[Math.min(3, (bloomPass.renderTargetsVertical?.length || 1) - 1)]?.texture || null;

  const fpvBlurPass = new ShaderPass(FPV_BLUR_SHADER);
  fpvBlurPass.enabled = false;
  composer.addPass(fpvBlurPass);

  const aeMeteringPass = new AeMeteringPass(canHalfFloat);
  composer.addPass(aeMeteringPass);

  const sapphireLensTex = createIphoneSapphireLensTexture();
  const emptyDrops = Array.from({ length: MAX_RAIN_DROPS }, () => new THREE.Vector4(0.5, 0.5, 0.01, 0.0));

  // Single Merged iPhone 15 Pro Uber-Output Pass (GLSL ES 1.00 safe!)
  const outputPass = new OutputPass();
  outputPass.uniforms.uContrast = { value: 1.032 };
  outputPass.uniforms.uSaturation = { value: 1.055 };
  outputPass.uniforms.uVignette = { value: 0.14 };
  outputPass.uniforms.uWarmthTint = { value: new THREE.Color('#FFF5E8') };
  outputPass.uniforms.uSmartShadowLift = { value: 0.10 };
  outputPass.uniforms.uBarrelAmt = { value: -0.042 }; // Default 0.5x Ultra-Wide curvature
  outputPass.uniforms.uCaAmt = { value: 0.0012 };
  outputPass.uniforms.uIsoGrain = { value: 0.0 };
  outputPass.uniforms.uTime = { value: 0.0 };
  outputPass.uniforms.uDirtIntensity = { value: 1.24 };
  outputPass.uniforms.uAspect = { value: cssW / cssH };
  outputPass.uniforms.uSapphireTex = { value: sapphireLensTex };
  outputPass.uniforms.uBloomTex = { value: softBloomTex };
  outputPass.uniforms.uHasBloomTex = { value: softBloomTex ? 1.0 : 0.0 };
  outputPass.uniforms.uAeTex = { value: aeMeteringPass.getCurrentTexture() };
  outputPass.uniforms.uSunScreenPos = { value: new THREE.Vector2(0.5, 0.5) };
  outputPass.uniforms.uSunFacing = { value: 0.0 };
  outputPass.uniforms.uNightFactor = { value: 0.0 };
  outputPass.uniforms.uDropData = { value: emptyDrops };
  outputPass.uniforms.uDropCount = { value: 0 };

  outputPass.material.fragmentShader = outputPass.material.fragmentShader
    .replace(
      'uniform sampler2D tDiffuse;',
      `uniform sampler2D tDiffuse;
uniform sampler2D uSapphireTex;
uniform sampler2D uBloomTex;
uniform float uHasBloomTex;
uniform sampler2D uAeTex;
uniform float uContrast;
uniform float uSaturation;
uniform float uVignette;
uniform vec3 uWarmthTint;
uniform float uSmartShadowLift;
uniform float uBarrelAmt;
uniform float uCaAmt;
uniform float uIsoGrain;
uniform float uTime;
uniform float uDirtIntensity;
uniform float uAspect;
uniform vec2 uSunScreenPos;
uniform float uSunFacing;
uniform float uNightFactor;
uniform vec4 uDropData[${MAX_RAIN_DROPS}];
uniform int uDropCount;

float phHash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}`
    )
    .replace(
      'gl_FragColor = texture2D( tDiffuse, vUv );',
      `// 1. iPhone 0.5x gentle optical barrel warp + sirimiri droplet refraction
vec2 centeredUv = vUv - 0.5;
float r2 = dot(centeredUv, centeredUv);
vec2 lensUv = 0.5 + centeredUv * (1.0 + uBarrelAmt * r2);

for (int di = 0; di < ${MAX_RAIN_DROPS}; di++) {
  if (di >= uDropCount) break;
  vec4 d = uDropData[di];
  vec2 dOff = lensUv - d.xy;
  dOff.x *= uAspect;
  float dropScale = uAspect < 0.85 ? 1.35 : 1.0;
  float distD = length(dOff) / max(d.z * dropScale, 0.004);
  if (distD < 1.0 && d.w > 0.01) {
    float dome = 1.0 - distD * distD;
    lensUv -= dOff * (dome * 0.56 * d.w);
  }
}
lensUv = clamp(lensUv, vec2(0.001), vec2(0.999));

// Minimal edge-only lateral chromatic aberration (0 in center)
float cornerMask = smoothstep(0.10, 0.45, r2);
vec3 hdrCol = texture2D(tDiffuse, lensUv).rgb;
if (uCaAmt > 0.0001 && cornerMask > 0.01) {
  vec2 caStep = centeredUv * (uCaAmt * cornerMask);
  hdrCol.r = mix(hdrCol.r, texture2D(tDiffuse, clamp(lensUv + caStep, vec2(0.001), vec2(0.999))).r, 0.72);
  hdrCol.b = mix(hdrCol.b, texture2D(tDiffuse, clamp(lensUv - caStep, vec2(0.001), vec2(0.999))).b, 0.72);
}

for (int di = 0; di < ${MAX_RAIN_DROPS}; di++) {
  if (di >= uDropCount) break;
  vec4 d = uDropData[di];
  vec2 dOff = (vUv - d.xy);
  dOff.x *= uAspect;
  float dropScale = uAspect < 0.85 ? 1.35 : 1.0;
  float distD = length(dOff) / max(d.z * dropScale, 0.004);
  if (distD < 1.0 && d.w > 0.01) {
    float rimGlow = exp(-pow((distD - 0.82) / 0.16, 2.0)) * smoothstep(-0.2, 0.7, -dOff.y / max(d.z * dropScale, 0.004));
    hdrCol += vec3(0.75, 0.82, 0.92) * (rimGlow * 0.20 * d.w);
  }
}

if (!all(lessThanEqual(abs(hdrCol), vec3(65504.0)))) {
  hdrCol = vec3(0.0);
}

// 2. Smooth Gaussian-bloom-reactive dirty sapphire lens (2D Vertical+Horizontal target, clamped)
vec3 softFlare = uHasBloomTex > 0.5 ? texture2D(uBloomTex, lensUv).rgb : vec3(0.0);
if (!all(lessThanEqual(abs(softFlare), vec3(65504.0)))) {
  softFlare = vec3(0.0);
} else {
  softFlare = min(softFlare, vec3(1.8));
}
float glowEnergy = dot(max(vec3(0.0), softFlare - vec3(0.05)), vec3(0.28, 0.56, 0.16));
float sunGlaze = uSunFacing * exp(-length(lensUv - uSunScreenPos) * 2.2) * (1.0 - uNightFactor * 0.72);
float dirtTrigger = clamp((glowEnergy * 0.65 + sunGlaze * 0.72) * uDirtIntensity, 0.0, 0.52);

if (dirtTrigger > 0.004) {
  vec3 sap = texture2D(uSapphireTex, lensUv).rgb;
  vec3 warmDustCol = mix(softFlare * 0.88 + vec3(0.35, 0.30, 0.24), vec3(1.0, 0.88, 0.70), sunGlaze);
  hdrCol += warmDustCol * (sap.r * 0.062 + sap.g * 0.038 + sap.b * 0.020) * dirtTrigger;
}

// Micro sapphire green-amber ghost orb mirrored across frame center ONLY when facing bright sun
if (uSunFacing > 0.15 && uNightFactor < 0.35) {
  vec2 ghostUv = vec2(1.0) - uSunScreenPos;
  float dg = length((lensUv - ghostUv) * vec2(uAspect, 1.0));
  if (dg < 0.075) {
    float orb = exp(-pow(dg / 0.025, 2.2)) * 0.75 + exp(-pow((dg - 0.030) / 0.006, 2.0)) * 0.50;
    float inView = smoothstep(0.0, 0.15, uSunScreenPos.x) * smoothstep(1.0, 0.85, uSunScreenPos.x)
                 * smoothstep(0.0, 0.15, uSunScreenPos.y) * smoothstep(1.0, 0.85, uSunScreenPos.y);
    hdrCol += vec3(0.24, 0.90, 0.48) * orb * 0.048 * uSunFacing * inView * (1.0 - uNightFactor);
  }
}

// 3. GPU Auto-Exposure & iPhone 15 Pro Standard Smart HDR 5 + Warm Sunset Science
float aeGain = texture2D(uAeTex, vec2(0.5)).r;
if (!(aeGain >= 0.5 && aeGain <= 2.2)) aeGain = 1.0;
hdrCol *= aeGain;

// Smart HDR 5 gentle deep shadow recovery (only daytime/sunset; preserves rich night shadows!)
float hdrLuma = dot(hdrCol, vec3(0.2126, 0.7152, 0.0722));
float shadowLift = uSmartShadowLift * (1.0 - uNightFactor * 0.88) * exp(-hdrLuma * 4.4);
hdrCol *= (1.0 + shadowLift * 2.0);

// Warm afternoon editorial white balance bias (never cold/clinical)
hdrCol *= uWarmthTint;

gl_FragColor = vec4(hdrCol, 1.0);`
    )
    .replace(
      '#include <dithering_fragment>',
      `// 4. iPhone Photonic Finish + Natural Optical Vignette + Low-Light CMOS Micro-Grain
float finLuma = dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722));
gl_FragColor.rgb = mix(vec3(finLuma), gl_FragColor.rgb, uSaturation);
float nightContrast = mix(uContrast, 1.0, uNightFactor * 0.85);
gl_FragColor.rgb = max(vec3(0.0), (gl_FragColor.rgb - 0.18) * nightContrast + 0.18);
vec2 vigD = vUv - 0.5;
gl_FragColor.rgb *= clamp(1.0 - dot(vigD, vigD) * uVignette * 2.0, 0.68, 1.0);

if (uIsoGrain > 0.001) {
  float shadowMask = 1.0 - smoothstep(0.06, 0.48, finLuma);
  float gr = (phHash12(gl_FragCoord.xy + vec2(uTime * 113.0, uTime * 71.0)) - 0.5) * uIsoGrain * shadowMask;
  gl_FragColor.rgb = clamp(gl_FragColor.rgb + vec3(gr), vec3(0.0), vec3(1.0));
}
#include <dithering_fragment>`
    );
  outputPass.material.needsUpdate = true;
  composer.addPass(outputPass);

  let enabled = true;
  let elapsed = 0;
  let targetWetness = 0;
  let currentQualityProfile = qualityProfile;
  const _sunScreenVec = new THREE.Vector3();
  const _invViewProj = new THREE.Matrix4();
  const _viewProj = new THREE.Matrix4();
  const _camForward = new THREE.Vector3();

  function updateOpticalFrame({
    dt = 0.016,
    sunDir = null,
    godRayStrength = 0,
    sunColor = null,
    nightFactor = 0,
    wetness = 0,
    groundY = 0,
    skyReflTint = null,
    lensId = '0.5x',
    dropVecs = null,
    dropCount = 0,
  } = {}) {
    elapsed += dt;
    targetWetness = wetness;
    outputPass.uniforms.uTime.value = elapsed;
    outputPass.uniforms.uNightFactor.value = nightFactor;
    if (camera && Number.isFinite(camera.aspect)) {
      outputPass.uniforms.uAspect.value = Math.max(0.35, camera.aspect);
    }
    aeMeteringPass.material.uniforms.uNightFactor.value = nightFactor;
    outputPass.uniforms.uIsoGrain.value = nightFactor > 0.15 ? 0.008 * nightFactor : 0.002;
    outputPass.uniforms.uAeTex.value = aeMeteringPass.getCurrentTexture();

    // Update lens optical signature per focal length
    if (lensId === '0.5x') {
      outputPass.uniforms.uBarrelAmt.value = -0.042;
      outputPass.uniforms.uCaAmt.value = 0.0012;
      outputPass.uniforms.uVignette.value = 0.16;
    } else if (lensId === '1x') {
      outputPass.uniforms.uBarrelAmt.value = -0.010;
      outputPass.uniforms.uCaAmt.value = 0.0004;
      outputPass.uniforms.uVignette.value = 0.11;
    } else {
      outputPass.uniforms.uBarrelAmt.value = 0.0;
      outputPass.uniforms.uCaAmt.value = 0.0;
      outputPass.uniforms.uVignette.value = 0.09;
    }

    // Sirimiri camera droplets
    if (dropVecs) {
      for (let i = 0; i < MAX_RAIN_DROPS; i += 1) {
        outputPass.uniforms.uDropData.value[i].copy(dropVecs[i]);
      }
      outputPass.uniforms.uDropCount.value = dropCount;
    }

    // Wet ground SSR uniforms (skipped automatically when dry or disabled)
    const allowSsr = currentQualityProfile ? Boolean(currentQualityProfile.groundSsr) : !isMobile;
    groundSsrPass.enabled = allowSsr && targetWetness > 0.06;
    if (groundSsrPass.enabled && camera) {
      camera.updateMatrixWorld();
      _viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      _invViewProj.copy(_viewProj).invert();
      groundSsrPass.uniforms.uViewProj.value.copy(_viewProj);
      groundSsrPass.uniforms.uInvViewProj.value.copy(_invViewProj);
      groundSsrPass.uniforms.uCameraPos.value.copy(camera.position);
      groundSsrPass.uniforms.uGroundY.value = groundY;
      groundSsrPass.uniforms.uWetness.value = targetWetness;
      if (skyReflTint) {
        groundSsrPass.uniforms.uSkyReflTint.value.copy(skyReflTint);
      }
    }

    // Project Sun / Moon world direction onto screen for God Rays + Sapphire Lens Glare
    if (sunDir && camera) {
      camera.getWorldDirection(_camForward);
      const facing = THREE.MathUtils.clamp((_camForward.dot(sunDir) + 0.15) / 1.15, 0, 1);
      _sunScreenVec.copy(sunDir).multiplyScalar(100.0).add(camera.position);
      _sunScreenVec.project(camera);
      const sx = _sunScreenVec.x * 0.5 + 0.5;
      const sy = _sunScreenVec.y * 0.5 + 0.5;

      outputPass.uniforms.uSunScreenPos.value.set(sx, sy);
      outputPass.uniforms.uSunFacing.value = facing;

      const allowRays = currentQualityProfile ? Boolean(currentQualityProfile.volumetricRays) : !isMobile;
      volumetricSunPass.enabled = allowRays && godRayStrength > 0.01 && facing > 0.02;
      if (volumetricSunPass.enabled) {
        volumetricSunPass.uniforms.uSunScreenPos.value.set(sx, sy);
        volumetricSunPass.uniforms.uStrength.value = godRayStrength;
        volumetricSunPass.uniforms.uSunFacing.value = facing;
        if (sunColor) {
          volumetricSunPass.uniforms.uSunColor.value.copy(sunColor);
        }
      }
    }
  }

  function render() {
    if (!enabled) {
      renderer.render(scene, camera);
      return;
    }
    composer.render();
  }

  function setSize(width, height, nextDpr = renderer.getPixelRatio()) {
    const w = Math.max(1, width);
    const h = Math.max(1, height);
    composer._pixelRatio = nextDpr;
    composer.setSize(w, h);
    const nextHalfW = Math.max(1, Math.round(w * nextDpr * 0.5));
    const nextHalfH = Math.max(1, Math.round(h * nextDpr * 0.5));
    gtaoPass?.setSize(nextHalfW, nextHalfH);
    bloomPass.setSize(nextHalfW, nextHalfH);
  }

  function setGtaoEnabled(flag) {
    gtaoDesired = Boolean(flag);
    if (gtaoPass) {
      gtaoPass.enabled = gtaoDesired;
    }
  }

  function isGtaoEnabled() {
    return Boolean(gtaoPass && gtaoPass.enabled);
  }

  function setEnabled(flag) {
    enabled = Boolean(flag);
  }

  function setTimeOfDay(mode, sunsetFactor = 0.5, nightFactor = 0) {
    const dayStr = BLOOM_STRENGTH_BY_MODE.day;
    const sunStr = BLOOM_STRENGTH_BY_MODE.sunset;
    const nightStr = BLOOM_STRENGTH_BY_MODE.night;
    if (nightFactor > 0.5) {
      bloomPass.strength = THREE.MathUtils.lerp(sunStr, nightStr, (nightFactor - 0.5) * 2);
    } else {
      bloomPass.strength = THREE.MathUtils.lerp(dayStr, sunStr, Math.min(1, sunsetFactor));
    }
    if (mode === 'night') {
      bloomPass.threshold = 1.22;
    } else {
      bloomPass.threshold = 1.18;
    }
  }

  function setFpvMotionBlur({
    forward = 0,
    lateralX = 0,
    lateralY = 0,
    roll = 0,
    strength = 0,
    focusX = 0.5,
    focusY = 0.48,
    time = 0,
  } = {}) {
    const u = fpvBlurPass.uniforms;
    u.uForward.value = forward;
    u.uLateral.value.set(lateralX, lateralY);
    u.uRoll.value = roll;
    u.uStrength.value = strength;
    u.uFocus.value.set(focusX, focusY);
    u.uTime.value = time;
    fpvBlurPass.enabled = strength > 0.001;
  }

  function setQualityProfile(profile) {
    if (!profile) return;
    currentQualityProfile = profile;
    if (gtaoPass) {
      gtaoDesired = Boolean(profile.gtao);
      gtaoPass.enabled = gtaoDesired;
    }
    bloomPass.enabled = Boolean(profile.bloom) && canHalfFloat;
    outputPass.uniforms.uHasBloomTex.value = bloomPass.enabled && softBloomTex ? 1.0 : 0.0;
    volumetricSunPass.uniforms.uSteps.value = profile.volumetricSteps ?? (isMobile ? 10 : 16);
    volumetricSunPass.enabled = Boolean(profile.volumetricRays);
    groundSsrPass.enabled = Boolean(profile.groundSsr) && targetWetness > 0.06;

    const nextSamples = isWebGL2 && profile.msaaSamples > 0
      ? Math.min(profile.msaaSamples, maxSamples || profile.msaaSamples)
      : 0;
    if (renderTarget.samples !== nextSamples) {
      renderTarget.samples = nextSamples;
      const curSize = renderer.getSize(new THREE.Vector2());
      setSize(curSize.x, curSize.y, renderer.getPixelRatio());
    }
  }

  function dispose() {
    gtaoExcludedObjects.length = 0;
    gtaoSavedVisible.length = 0;
    gtaoPass?.dispose?.();
    groundSsrPass?.dispose?.();
    volumetricSunPass?.dispose?.();
    bloomPass?.dispose?.();
    fpvBlurPass?.dispose?.();
    aeMeteringPass?.dispose?.();
    outputPass?.dispose?.();
    sapphireLensTex.dispose();
    composer.dispose();
    renderTarget.dispose();
  }

  return {
    composer,
    getRenderTarget: () => (enabled ? (composer.writeBuffer || renderTarget) : null),
    render,
    updateOpticalFrame,
    setSize,
    setGtaoEnabled,
    isGtaoEnabled,
    setEnabled,
    setTimeOfDay,
    setFpvMotionBlur,
    rebuildGtaoExclusions,
    setQualityProfile,
    dispose,
  };
}
