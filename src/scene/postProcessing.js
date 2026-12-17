import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

const PHOTOGRAPHIC_FINISH_SHADER = {
  uniforms: {
    tDiffuse: { value: null },
    uContrast: { value: 1.038 },
    uSaturation: { value: 1.045 },
    uVignette: { value: 0.12 },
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
    uniform float uContrast;
    uniform float uSaturation;
    uniform float uVignette;
    varying vec2 vUv;

    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      vec3 col = texel.rgb;

      // Subtle camera lens luminance saturation & filmlike S-curve contrast in linear HDR space
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(luma), col, uSaturation);
      col = max(vec3(0.0), (col - 0.18) * uContrast + 0.18);

      // Gentle photographic peripheral falloff
      vec2 d = vUv - 0.5;
      float vig = 1.0 - dot(d, d) * uVignette * 2.0;
      col *= clamp(vig, 0.72, 1.0);

      gl_FragColor = vec4(col, texel.a);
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
 * - MSAA 4x HDR EffectComposer render target (desktop WebGL2)
 * - Real-time GTAO corner/step/facade ambient occlusion (skipping skyDome & transparent glass)
 * - Selective HDR UnrealBloom (only above luminance threshold 1.08)
 * - Subtle optical photographic finish + ACES Filmic OutputPass
 */
export function createPostProcessing({ renderer, scene, camera, isMobile = false } = {}) {
  const size = renderer.getSize(new THREE.Vector2());
  const dpr = renderer.getPixelRatio();
  const cssW = Math.max(1, size.x);
  const cssH = Math.max(1, size.y);
  const bufW = Math.max(1, Math.round(cssW * dpr));
  const bufH = Math.max(1, Math.round(cssH * dpr));

  const isWebGL2 = Boolean(renderer.capabilities?.isWebGL2);
  const canHalfFloat = Boolean(
    renderer.extensions?.has?.('EXT_color_buffer_float') ||
    renderer.extensions?.has?.('EXT_color_buffer_half_float')
  );
  const targetType = canHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType;
  const maxSamples = renderer.capabilities?.maxSamples || 0;
  const samples = isWebGL2 && !isMobile ? Math.min(4, maxSamples || 4) : 0;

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
  let gtaoDesired = !isMobile;
  if (!isMobile) {
    gtaoPass = new GTAOPass(scene, camera, bufW, bufH);
    gtaoPass.output = GTAOPass.OUTPUT.Default;
    gtaoPass.blendIntensity = 0.46;
    gtaoPass.updateGtaoMaterial({
      radius: 0.62,
      distanceExponent: 1.75,
      thickness: 1.15,
      scale: 1.15,
      samples: 12,
      distanceFallOff: 1.0,
    });
    gtaoPass.updatePdMaterial({
      lumaPhi: 10,
      depthPhi: 2,
      normalPhi: 3,
      radius: 7,
      rings: 2,
      samples: 12,
    });

    // Exclude skyDome & transparent glass railings from the opaque GBuffer depth/normal pass
    // so glass railings and sky spheres never cause false dark occlusion halos!
    gtaoPass.overrideVisibility = function overrideVisibilityFiltered() {
      const cache = this._visibilityCache;
      scene.traverse((object) => {
        cache.set(object, object.visible);
        if (object.isPoints || object.isLine || object.userData?.__skipGtao) {
          object.visible = false;
          return;
        }
        if (object.isMesh && object.material) {
          const mats = Array.isArray(object.material) ? object.material : [object.material];
          if (mats.every((m) => m && (m.transparent || m.alphaTest > 0))) {
            object.visible = false;
          }
        }
      });
    };

    composer.addPass(gtaoPass);
  }

  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(bufW, bufH),
    BLOOM_STRENGTH_BY_MODE.sunset,
    0.50,
    1.08
  );
  if (!canHalfFloat) {
    bloomPass.enabled = false;
  }
  composer.addPass(bloomPass);

  const finishPass = new ShaderPass(PHOTOGRAPHIC_FINISH_SHADER);
  composer.addPass(finishPass);

  const outputPass = new OutputPass();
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

  function dispose() {
    gtaoPass?.dispose?.();
    bloomPass?.dispose?.();
    finishPass?.dispose?.();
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
    dispose,
  };
}
