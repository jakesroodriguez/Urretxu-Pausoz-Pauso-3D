import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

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
export function createPostProcessing({ renderer, scene, camera, isMobile = false } = {}) {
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
  const samples = isWebGL2 && !isMobile ? Math.min(2, maxSamples || 2) : 0;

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
    gtaoPass = new GTAOPass(scene, camera, halfW, halfH);
    gtaoPass.output = GTAOPass.OUTPUT.Default;
    gtaoPass.blendIntensity = 0.46;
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

    // Exclude pre-tagged skyDome, points/lines, transparent glass & alpha-cutout foliage
    gtaoPass.overrideVisibility = function overrideVisibilityFiltered() {
      const cache = this._visibilityCache;
      scene.traverse((object) => {
        cache.set(object, object.visible);
        if (object.isPoints || object.isLine || object.userData?.__skipGtao) {
          object.visible = false;
        }
      });
    };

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

  function dispose() {
    gtaoPass?.dispose?.();
    bloomPass?.dispose?.();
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
