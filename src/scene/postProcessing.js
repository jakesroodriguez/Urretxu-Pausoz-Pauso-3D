import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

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
        accum += textureLod(tDiffuse, sampleUv, 0.0).rgb * w;
        totalWeight += w;
      }

      vec3 color = accum / max(totalWeight, 0.0001);
      float caAmt = min(vLen * 0.04, 0.0016) * radialMask;
      if (caAmt > 0.00025) {
        vec2 caDir = d * caAmt;
        float rCh = textureLod(tDiffuse, clamp(vUv + caDir, vec2(0.001), vec2(0.999)), 0.0).r;
        float bCh = textureLod(tDiffuse, clamp(vUv - caDir, vec2(0.001), vec2(0.999)), 0.0).b;
        color.r = mix(color.r, rCh, 0.24);
        color.b = mix(color.b, bCh, 0.24);
      }

      gl_FragColor = vec4(color, 1.0);
    }
  `,
};

const BLOOM_STRENGTH_BY_MODE = {
  day: 0.16,
  sunset: 0.24,
  night: 0.36,
};

/**
 * Photographic post-processing pipeline:
 * - MSAA 2x HDR EffectComposer render target (desktop WebGL2)
 * - Half-resolution GTAO corner/step/facade ambient occlusion (skipping skyDome & transparent glass/cutouts)
 * - Half-resolution selective HDR UnrealBloom (only above luminance threshold 1.08)
 * - Merged optical photographic finish + ACES Filmic OutputPass in a single pass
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
      if (
        object.isPoints ||
        object.isLine ||
        object.isSprite ||
        object.userData?.__skipGtao ||
        hasTransparent
      ) {
        gtaoExcludedObjects.push(object);
        gtaoSavedVisible.push(true);
      }
    });
  }

  if (!isMobile) {
    gtaoPass = new GTAOPass(scene, camera, halfW, halfH);
    gtaoPass.output = GTAOPass.OUTPUT.Default;
    gtaoPass.blendIntensity = 0.46;
    gtaoPass.enabled = gtaoDesired;
    gtaoPass.updateGtaoMaterial({
      radius: 0.62,
      distanceExponent: 1.75,
      thickness: 1.15,
      scale: 1.15,
      samples: 8,
      distanceFallOff: 1.0,
    });
    gtaoPass.updatePdMaterial({
      lumaPhi: 10,
      depthPhi: 2,
      normalPhi: 3,
      radius: 6,
      rings: 2,
      samples: 8,
    });

    // O(1) flat exclusion list (zero per-frame scene.traverse or Map allocations!)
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

  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(halfW, halfH),
    BLOOM_STRENGTH_BY_MODE.sunset,
    0.50,
    1.08
  );
  if (!canHalfFloat) {
    bloomPass.enabled = false;
  }
  composer.addPass(bloomPass);

  const fpvBlurPass = new ShaderPass(FPV_BLUR_SHADER);
  fpvBlurPass.enabled = false;
  composer.addPass(fpvBlurPass);

  // Merge subtle optical contrast/saturation/vignette directly into OutputPass
  const outputPass = new OutputPass();
  outputPass.uniforms.uContrast = { value: 1.038 };
  outputPass.uniforms.uSaturation = { value: 1.045 };
  outputPass.uniforms.uVignette = { value: 0.12 };
  // OutputPass uses GLSL ES 1.00, even on WebGL2. Ordered comparisons also
  // reject NaN and infinity without requiring the GLSL ES 3.00 built-ins.
  outputPass.material.fragmentShader = outputPass.material.fragmentShader
    .replace(
      'uniform sampler2D tDiffuse;',
      `uniform sampler2D tDiffuse;
uniform float uContrast;
uniform float uSaturation;
uniform float uVignette;`
    )
    .replace(
      'gl_FragColor = texture2D( tDiffuse, vUv );',
      `gl_FragColor = texture2D( tDiffuse, vUv );
if ( !all( lessThanEqual( abs( gl_FragColor.rgb ), vec3( 65504.0 ) ) ) ) {
  gl_FragColor = vec4( 0.0, 0.0, 0.0, 1.0 );
}
float finLuma = dot( gl_FragColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
gl_FragColor.rgb = mix( vec3( finLuma ), gl_FragColor.rgb, uSaturation );
gl_FragColor.rgb = max( vec3( 0.0 ), ( gl_FragColor.rgb - 0.18 ) * uContrast + 0.18 );
vec2 finD = vUv - 0.5;
gl_FragColor.rgb *= clamp( 1.0 - dot( finD, finD ) * uVignette * 2.0, 0.72, 1.0 );`
    );
  outputPass.material.needsUpdate = true;
  composer.addPass(outputPass);

  let enabled = true;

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

  function setTimeOfDay(mode) {
    bloomPass.strength = BLOOM_STRENGTH_BY_MODE[mode] ?? BLOOM_STRENGTH_BY_MODE.sunset;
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
    if (gtaoPass) {
      gtaoDesired = Boolean(profile.gtao);
      gtaoPass.enabled = gtaoDesired;
    }
    bloomPass.enabled = Boolean(profile.bloom) && canHalfFloat;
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
    bloomPass?.dispose?.();
    fpvBlurPass?.dispose?.();
    outputPass?.dispose?.();
    composer.dispose();
    renderTarget.dispose();
  }

  return {
    composer,
    render,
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
