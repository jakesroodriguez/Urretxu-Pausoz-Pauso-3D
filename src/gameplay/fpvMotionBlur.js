import * as THREE from 'three';

const VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

/**
 * Ultra-fast 8-tap directional camera-velocity & optical-flow motion blur shader.
 * - Zero CSS backdrop-filter overhead (runs natively on WebGL GPU in a single pass)
 * - Zero comic speed lines: pure photographic 180-degree shutter integration
 * - Temporal Interleaved Gradient Noise (IGN) eliminates tap stepping completely
 * - Razor-sharp center focus with smooth progressive directional streaks on the sides
 * - Matches Three.js ACESFilmicToneMapping + sRGB colorspace seamlessly (zero pop)
 */
const FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform vec2 uFocus;
  uniform float uForward;
  uniform vec2 uLateral;
  uniform float uRoll;
  uniform float uStrength;
  uniform float uTime;

  varying vec2 vUv;

  float interleavedGradientNoise(vec2 p) {
    vec3 m = vec3(0.06711056, 0.00583715, 52.9829189);
    return fract(m.z * fract(dot(p, m.xy)));
  }

  void main() {
    if (uStrength <= 0.001) {
      gl_FragColor = texture2D(tDiffuse, vUv);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      return;
    }

    vec2 d = vUv - uFocus;
    float r = length(d);

    // Center stays crystal sharp; smooth progressive photographic blur ramps toward the sides
    float radialMask = smoothstep(0.14, 0.72, r);
    // Lateral side emphasis so left & right edges carry stronger optical flow streaks
    float sideWeight = mix(0.68, 1.38, abs(d.x) / max(r, 0.0001));
    float mask = radialMask * sideWeight * uStrength;

    // Physical optical-flow vector from forward dive + camera pan + FPV roll
    vec2 radialFlow = d * uForward * (0.45 + 0.85 * r);
    vec2 rollFlow = vec2(-d.y, d.x) * uRoll;
    vec2 vel = (radialFlow + uLateral * (0.40 + 0.60 * radialMask) + rollFlow) * mask;

    // Keep streaks crisp and photographic (never muddy)
    float vLen = length(vel);
    const float MAX_BLUR = 0.052;
    if (vLen > MAX_BLUR) {
      vel *= (MAX_BLUR / vLen);
      vLen = MAX_BLUR;
    }

    if (vLen < 0.00045) {
      gl_FragColor = texture2D(tDiffuse, vUv);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      return;
    }

    // Temporal IGN jitter makes 8 taps read like a continuous film shutter
    float jitter = interleavedGradientNoise(gl_FragCoord.xy + vec2(uTime * 53.0, uTime * 31.0)) - 0.5;

    const int SAMPLES = 8;
    const float INV_SAMPLES = 1.0 / 8.0;
    vec3 accum = vec3(0.0);
    float totalWeight = 0.0;

    for (int i = 0; i < SAMPLES; i++) {
      float t = (float(i) + 0.5 + jitter) * INV_SAMPLES - 0.5;
      vec2 sampleUv = clamp(vUv + vel * t, vec2(0.001), vec2(0.999));
      // Soft photographic tent kernel
      float w = 1.0 - abs(t) * 1.1;
      accum += texture2D(tDiffuse, sampleUv).rgb * w;
      totalWeight += w;
    }

    vec3 color = accum / max(totalWeight, 0.0001);

    // Subtle real wide-angle edge lens dispersion (barely-there photographic polish)
    float caAmt = min(vLen * 0.04, 0.0016) * radialMask;
    if (caAmt > 0.00025) {
      vec2 caDir = d * caAmt;
      float rCh = texture2D(tDiffuse, clamp(vUv + caDir, vec2(0.001), vec2(0.999))).r;
      float bCh = texture2D(tDiffuse, clamp(vUv - caDir, vec2(0.001), vec2(0.999))).b;
      color.r = mix(color.r, rCh, 0.24);
      color.b = mix(color.b, bCh, 0.24);
    }

    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/**
 * Lightweight 1-pass GPU directional motion blur post-processor.
 * Active only during the 3.65s FPV intro dive; completely bypassed during gameplay.
 */
export function createFpvMotionBlur() {
  let renderTarget = null;
  let rtWidth = 0;
  let rtHeight = 0;

  const postScene = new THREE.Scene();
  const postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const uniforms = {
    tDiffuse: { value: null },
    uFocus: { value: new THREE.Vector2(0.5, 0.48) },
    uForward: { value: 0 },
    uLateral: { value: new THREE.Vector2(0, 0) },
    uRoll: { value: 0 },
    uStrength: { value: 0 },
    uTime: { value: 0 },
  };

  const material = new THREE.ShaderMaterial({
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    uniforms,
    depthTest: false,
    depthWrite: false,
    toneMapped: true,
  });

  const quadGeo = new THREE.PlaneGeometry(2, 2);
  const quad = new THREE.Mesh(quadGeo, material);
  quad.frustumCulled = false;
  postScene.add(quad);

  const drawingSize = new THREE.Vector2();

  function ensureTarget(renderer) {
    renderer.getDrawingBufferSize(drawingSize);
    // Cap internal blur target width at 1280px & 2x MSAA so Retina/4K GPUs stay locked at 60 FPS
    const maxWidth = 1280;
    const scale = drawingSize.x > maxWidth ? maxWidth / drawingSize.x : 1.0;
    const w = Math.max(1, Math.floor(drawingSize.x * scale));
    const h = Math.max(1, Math.floor(drawingSize.y * scale));

    if (renderTarget && rtWidth === w && rtHeight === h) {
      return renderTarget;
    }

    if (renderTarget) {
      renderTarget.dispose();
    }

    const isWebGL2 = Boolean(renderer.capabilities?.isWebGL2);
    const supportsHalfFloat =
      isWebGL2 || Boolean(renderer.extensions?.get?.('OES_texture_half_float'));

    renderTarget = new THREE.WebGLRenderTarget(w, h, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: supportsHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
      depthBuffer: true,
      stencilBuffer: false,
      samples: isWebGL2 ? 2 : 0,
    });
    renderTarget.texture.generateMipmaps = false;
    rtWidth = w;
    rtHeight = h;
    uniforms.tDiffuse.value = renderTarget.texture;
    return renderTarget;
  }

  function setKinematics({
    forward = 0,
    lateralX = 0,
    lateralY = 0,
    roll = 0,
    strength = 0,
    focusX = 0.5,
    focusY = 0.48,
    time = 0,
  }) {
    uniforms.uForward.value = forward;
    uniforms.uLateral.value.set(lateralX, lateralY);
    uniforms.uRoll.value = roll;
    uniforms.uStrength.value = strength;
    uniforms.uFocus.value.set(focusX, focusY);
    uniforms.uTime.value = time;
  }

  function render(renderer, scene, camera) {
    if (uniforms.uStrength.value <= 0.001) {
      renderer.render(scene, camera);
      return;
    }

    const rt = ensureTarget(renderer);
    const prevTarget = renderer.getRenderTarget();

    renderer.setRenderTarget(rt);
    renderer.render(scene, camera);

    renderer.setRenderTarget(prevTarget);
    renderer.render(postScene, postCamera);
  }

  function warmUp(renderer, scene, camera) {
    const prevStrength = uniforms.uStrength.value;
    const prevFwd = uniforms.uForward.value;
    // Exercise full 8-tap + optical dispersion shader path before dive starts
    uniforms.uStrength.value = 0.28;
    uniforms.uForward.value = 0.032;
    render(renderer, scene, camera);
    uniforms.uStrength.value = prevStrength;
    uniforms.uForward.value = prevFwd;
  }

  function dispose() {
    if (renderTarget) {
      renderTarget.dispose();
      renderTarget = null;
    }
    quadGeo.dispose();
    material.dispose();
  }

  return {
    setKinematics,
    render,
    warmUp,
    dispose,
  };
}
