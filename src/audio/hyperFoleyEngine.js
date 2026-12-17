// Hyperrealistic procedural Foley & Bioacoustic Engine for "Urretxu — Pausoz Pauso 3D"
// Zero external audio assets; deterministic multi-layer physics pre-baked into AudioBuffers at init,
// plus real-time syringeal FM/AM bioacoustics, Minnaert water droplets, bronze bells, and fireworks.

const TAU = Math.PI * 2;
const CHIME_FREQS = new Float32Array([587.33, 659.25, 739.99, 880.0, 1174.66]);

// Cathedral / Ermita / Distant Town bronze bell profiles per plaza
const BELL_PROFILES = {
  'iparragirre-plaza': {
    // San Martin de Tours monumental bronze bell (Nominal 440 Hz, Prime 220 Hz, Hum 110 Hz)
    partials: [110.0, 220.0, 261.63, 329.63, 440.0, 659.25, 880.0, 1174.66],
    gains: [0.32, 0.34, 0.25, 0.16, 0.24, 0.11, 0.08, 0.045],
    decays: [7.6, 5.8, 4.6, 3.6, 3.1, 2.2, 1.55, 0.95],
    busGain: 0.92,
    reverbSendGain: 0.58,
    clapperFreq: 1950,
    clapperGain: 0.26,
    bodyThumpFreq: 138,
    lowpassHz: 0,
  },
  'pagoeta-plaza': {
    // Pagoeta parish bell (brighter bronze casting, ~B3 nominal)
    partials: [123.47, 246.94, 293.66, 369.99, 493.88, 739.99, 987.77, 1318.51],
    gains: [0.30, 0.33, 0.24, 0.16, 0.25, 0.115, 0.078, 0.04],
    decays: [6.6, 5.0, 4.0, 3.1, 2.7, 1.9, 1.35, 0.85],
    busGain: 0.88,
    reverbSendGain: 0.54,
    clapperFreq: 2150,
    clapperGain: 0.24,
    bodyThumpFreq: 156,
    lowpassHz: 0,
  },
  'gernikako-arbola-plaza': {
    // Distant town clock bell heard across Urretxu rooftops & Labeaga slope
    partials: [110.0, 220.0, 261.63, 329.63, 440.0, 659.25, 880.0, 1174.66],
    gains: [0.34, 0.32, 0.22, 0.14, 0.19, 0.08, 0.045, 0.02],
    decays: [7.2, 5.4, 4.3, 3.4, 2.8, 1.85, 1.2, 0.7],
    busGain: 0.54,
    reverbSendGain: 0.82,
    clapperFreq: 1350,
    clapperGain: 0.12,
    bodyThumpFreq: 118,
    lowpassHz: 1450,
  },
  'santa-barbara': {
    // Monte Santa Barbara Ermita mountain chapel bronze bell (nimble & crystalline)
    partials: [196.0, 392.0, 466.16, 587.33, 783.99, 1174.66, 1567.98, 2093.0],
    gains: [0.24, 0.34, 0.24, 0.16, 0.26, 0.12, 0.07, 0.035],
    decays: [4.6, 3.6, 2.85, 2.25, 1.9, 1.3, 0.85, 0.55],
    busGain: 0.84,
    reverbSendGain: 0.72,
    clapperFreq: 2750,
    clapperGain: 0.25,
    bodyThumpFreq: 210,
    lowpassHz: 0,
  },
};

// Basque songbird phrases (Hz sequences)
const BLACKBIRD_PHRASES = [
  [1820, 2240, 2540, 2090, 1740],
  [2060, 2460, 2180, 2690, 2310],
  [1710, 2030, 2360, 1930],
  [2260, 2610, 2150, 1880, 2070],
];

const ROBIN_MOTIFS = [
  [3450, 4120, 3780, 4620, 3280, 3950],
  [3180, 3890, 4480, 3620, 4290],
  [3640, 4350, 3490, 4780, 4050, 3380],
];

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function createRng(seed) {
  let state = (seed >>> 0) || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Computes RBJ Audio EQ Cookbook biquad coefficients and filters a buffer into `out`.
 * Supports 'lowpass', 'highpass', 'bandpass' (0 dB peak).
 */
function filterBiquadCopy(src, sr, type, freqHz, Q = 1.0, scale = 1.0, out = null) {
  const len = src.length;
  const dst = out || new Float32Array(len);
  const f = clamp(freqHz, 24, sr * 0.44);
  const q = clamp(Q, 0.15, 24);
  const w0 = (TAU * f) / sr;
  const cosW0 = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);

  let b0 = 1;
  let b1 = 0;
  let b2 = 0;
  const a0 = 1 + alpha;
  const a1 = -2 * cosW0;
  const a2 = 1 - alpha;

  if (type === 'lowpass') {
    b0 = (1 - cosW0) * 0.5;
    b1 = 1 - cosW0;
    b2 = b0;
  } else if (type === 'highpass') {
    b0 = (1 + cosW0) * 0.5;
    b1 = -(1 + cosW0);
    b2 = b0;
  } else {
    // bandpass (constant 0 dB peak gain)
    b0 = alpha;
    b1 = 0;
    b2 = -alpha;
  }

  const invA0 = 1 / a0;
  const nb0 = b0 * invA0;
  const nb1 = b1 * invA0;
  const nb2 = b2 * invA0;
  const na1 = a1 * invA0;
  const na2 = a2 * invA0;

  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;

  for (let i = 0; i < len; i++) {
    const x0 = src[i];
    const y0 = nb0 * x0 + nb1 * x1 + nb2 * x2 - na1 * y1 - na2 * y2;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = Number.isFinite(y0) ? y0 : 0;
    dst[i] = y1 * scale;
  }
  return dst;
}

function addFilteredNoise(target, tmpNoise, sr, type, freqHz, Q, scale, envFn) {
  const filtered = filterBiquadCopy(tmpNoise, sr, type, freqHz, Q, scale);
  const len = target.length;
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    target[i] += filtered[i] * envFn(t);
  }
}

function addDampedModalBurst(target, sr, startSec, freqStart, freqEnd, tauSec, amp, phaseOffset = 0) {
  const startIdx = Math.max(0, Math.floor(startSec * sr));
  const maxSamples = Math.min(target.length, startIdx + Math.ceil(tauSec * 7.5 * sr));
  let phase = phaseOffset;
  const invSr = 1 / sr;
  const dur = Math.max(0.005, tauSec * 4.5);

  for (let i = startIdx; i < maxSamples; i++) {
    const t = (i - startIdx) * invSr;
    const u = Math.min(1, t / dur);
    const freq = freqStart + (freqEnd - freqStart) * u;
    phase += TAU * freq * invSr;
    const env = Math.exp(-t / tauSec) * (1 - Math.exp(-t / 0.0014));
    target[i] += Math.sin(phase) * env * amp;
  }
}

function addMinnaertBubble(target, sr, startSec, f0, chirpK, durSec, amp) {
  const startIdx = Math.max(0, Math.floor(startSec * sr));
  const endIdx = Math.min(target.length, startIdx + Math.floor(durSec * sr));
  const invSr = 1 / sr;
  let phase = 0;
  const tau = durSec * 0.34;

  for (let i = startIdx; i < endIdx; i++) {
    const t = (i - startIdx) * invSr;
    const f = clamp(f0 * (1 + chirpK * t), 80, sr * 0.42);
    phase += TAU * f * invSr;
    const env = (1 - Math.exp(-t / 0.0012)) * Math.exp(-t / tau);
    target[i] += Math.sin(phase) * env * amp;
  }
}

function fillWhiteNoise(buf, rng) {
  for (let i = 0; i < buf.length; i++) {
    buf[i] = rng() * 2 - 1;
  }
}

function fillPinkNoise(buf, rng) {
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let b4 = 0;
  let b5 = 0;
  let b6 = 0;
  for (let i = 0; i < buf.length; i++) {
    const w = rng() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.96900 * b2 + w * 0.1538520;
    b3 = 0.86650 * b3 + w * 0.3104856;
    b4 = 0.55000 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.0168980;
    const p = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.12;
    b6 = w * 0.115926;
    buf[i] = clamp(p, -1, 1);
  }
}

function finalizeToAudioBuffer(ctx, data, targetPeak = 0.86) {
  const sr = ctx.sampleRate;
  const len = data.length;
  const fadeLen = Math.min(96, Math.floor(len * 0.08));

  let peak = 0;
  for (let i = 0; i < len; i++) {
    let v = data[i];
    if (!Number.isFinite(v)) v = 0;
    if (i > len - fadeLen) {
      v *= (len - i) / fadeLen;
    }
    data[i] = v;
    const av = Math.abs(v);
    if (av > peak) peak = av;
  }

  if (peak > 1e-6) {
    const norm = Math.min(targetPeak / peak, 3.2);
    for (let i = 0; i < len; i++) {
      data[i] *= norm;
    }
  }

  const audioBuf = ctx.createBuffer(1, len, sr);
  audioBuf.getChannelData(0).set(data);
  return audioBuf;
}

// ============================================================================
// Pre-Baked Foley Buffer Synthesizers
// ============================================================================

function bakeStoneFootstep(ctx, variantIndex, wet = false) {
  const sr = ctx.sampleRate;
  const durSec = wet ? 0.185 : 0.165;
  const len = Math.floor(sr * durSec);
  const data = new Float32Array(len);
  const white = new Float32Array(len);
  const pink = new Float32Array(len);
  const rng = createRng((wet ? 9101 : 4101) + variantIndex * 7919);

  fillWhiteNoise(white, rng);
  fillPinkNoise(pink, rng);

  const toeOffset = 0.056 + (variantIndex % 3) * 0.006 + rng() * 0.006; // 56-74 ms heel -> toe roll
  const heelFreq = 94 + rng() * 20;

  // 1. Heel-strike limestone slab acoustic modes (multi-mode damped body, zero synth beep)
  addDampedModalBurst(data, sr, 0.0, heelFreq, heelFreq * 0.68, 0.017, 0.34, rng() * TAU);
  addDampedModalBurst(data, sr, 0.0, heelFreq * 1.98, heelFreq * 1.62, 0.012, 0.21, rng() * TAU);
  addDampedModalBurst(data, sr, 0.0, 420 + rng() * 110, 340, 0.007, 0.13, rng() * TAU);

  // 2. Forefoot / toe-roll limestone plant (~56-74ms later)
  const toeFreq = 132 + rng() * 24;
  addDampedModalBurst(data, sr, toeOffset, toeFreq, toeFreq * 0.78, 0.012, 0.19, rng() * TAU);
  addDampedModalBurst(data, sr, toeOffset, 310 + rng() * 75, 250, 0.007, 0.09, rng() * TAU);

  // 3. Viscoelastic sole-edge contact click + fine silica mineral grit scuff
  const gritWhite = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const grain = rng();
    gritWhite[i] = white[i] * (0.28 + 1.45 * grain * grain);
  }
  const gritScale = wet ? 0.62 : 1.0;

  addFilteredNoise(data, gritWhite, sr, 'bandpass', 2150 + rng() * 450, 1.8, 0.34 * gritScale, (t) => {
    const heelEnv = Math.exp(-t / 0.011) * (1 - Math.exp(-t / 0.0012));
    const dt = t - toeOffset;
    const toeEnv = dt >= 0 ? Math.exp(-dt / 0.014) * (1 - Math.exp(-dt / 0.0015)) * 0.68 : 0;
    return heelEnv + toeEnv;
  });

  addFilteredNoise(data, gritWhite, sr, 'bandpass', 3600 + rng() * 900, 1.25, 0.22 * gritScale, (t) => {
    const heelScuff = t < 0.042 ? Math.sin(Math.min(1, t / 0.036) * Math.PI) * 0.75 : 0;
    const dt = t - toeOffset;
    const toeScuff = dt >= 0 && dt < 0.044 ? Math.sin((dt / 0.044) * Math.PI) * 0.85 : 0;
    return heelScuff + toeScuff;
  });

  // 4. Subtle leather shoe flex & trouser/denim stride rustle
  addFilteredNoise(data, pink, sr, 'bandpass', 620 + rng() * 140, 1.05, 0.14, (t) => {
    return t < 0.13 ? Math.sin((t / 0.13) * Math.PI) * 0.72 : 0;
  });

  // 5. Sirimiri wet limestone splash spray, Minnaert micro-bubbles & wet sole suction
  if (wet) {
    addFilteredNoise(data, white, sr, 'bandpass', 3300 + rng() * 700, 0.9, 0.26, (t) => {
      const h = t > 0.002 ? Math.exp(-(t - 0.002) / 0.022) : 0;
      const dt = t - (toeOffset + 0.004);
      const toeW = dt > 0 ? Math.exp(-dt / 0.024) * 0.75 : 0;
      return h + toeW;
    });

    const bubbleCount = 6 + (variantIndex % 3);
    for (let b = 0; b < bubbleCount; b++) {
      const bStart = 0.008 + (b < 3 ? b * 0.011 : toeOffset + (b - 3) * 0.012) + rng() * 0.008;
      const f0 = 980 + rng() * 2350;
      addMinnaertBubble(data, sr, bStart, f0, 12 + rng() * 14, 0.008 + rng() * 0.007, 0.045 + rng() * 0.035);
    }

    // Subtle wet sole peel suction release after forefoot weight shift
    const peelStart = toeOffset + 0.018;
    addFilteredNoise(data, pink, sr, 'bandpass', 1080 + rng() * 280, 2.2, 0.15, (t) => {
      const dt = t - peelStart;
      if (dt < 0 || dt > 0.048) return 0;
      return Math.sin((dt / 0.048) * Math.PI);
    });
  }

  return finalizeToAudioBuffer(ctx, data, 0.85);
}

function bakeGrassFootstep(ctx, variantIndex, wet = false) {
  const sr = ctx.sampleRate;
  const durSec = wet ? 0.19 : 0.175;
  const len = Math.floor(sr * durSec);
  const data = new Float32Array(len);
  const white = new Float32Array(len);
  const pink = new Float32Array(len);
  const rng = createRng((wet ? 14201 : 12201) + variantIndex * 6553);

  fillWhiteNoise(white, rng);
  fillPinkNoise(pink, rng);

  const toeOffset = 0.058 + (variantIndex % 3) * 0.006 + rng() * 0.006;

  // 1. Warm organic soil cushion impact (heel + forefoot)
  const soilBase = (wet ? 60 : 70) + rng() * 14;
  addDampedModalBurst(data, sr, 0.0, soilBase, soilBase * 0.65, 0.024, 0.34, rng() * TAU);
  addDampedModalBurst(data, sr, 0.0, soilBase * 2.05, soilBase * 1.4, 0.015, 0.16, rng() * TAU);
  addDampedModalBurst(data, sr, toeOffset, soilBase * 1.18, soilBase * 0.8, 0.019, 0.21, rng() * TAU);

  // 2. Herbaceous grass-blade swish + organic earth compress
  addFilteredNoise(data, pink, sr, 'bandpass', wet ? 1450 : 1850, 0.95, 0.29, (t) => {
    const heelSwish = t < 0.075 ? Math.sin((t / 0.075) * Math.PI) : 0;
    const dt = t - toeOffset;
    const toeSwish = dt >= 0 && dt < 0.075 ? Math.sin((dt / 0.075) * Math.PI) * 0.72 : 0;
    return heelSwish + toeSwish;
  });

  // 3. Crisp bent grass-blade micro-snaps & earthy texture
  const stemPulses = new Float32Array(len);
  const stemCount = wet ? 14 : 22;
  for (let s = 0; s < stemCount; s++) {
    const clusterT = s < stemCount * 0.55 ? rng() * 0.052 : toeOffset + rng() * 0.058;
    const idx = clamp(Math.floor(clusterT * sr), 0, len - 4);
    const sign = rng() > 0.5 ? 1 : -1;
    stemPulses[idx] += sign * (0.45 + rng() * 0.55);
  }
  const crispStems = filterBiquadCopy(stemPulses, sr, 'bandpass', wet ? 2650 : 3550, 1.9, wet ? 0.55 : 0.92);
  for (let i = 0; i < len; i++) {
    data[i] += crispStems[i];
  }

  // 4. Denim/boot stride rustle
  addFilteredNoise(data, pink, sr, 'bandpass', 540 + rng() * 120, 0.95, 0.13, (t) => {
    return t < 0.14 ? Math.sin((t / 0.14) * Math.PI) * 0.65 : 0;
  });

  // 5. Sirimiri wet turf splash + micro-droplets
  if (wet) {
    addFilteredNoise(data, white, sr, 'bandpass', 2700 + rng() * 550, 1.0, 0.21, (t) => {
      const h = Math.exp(-t / 0.025);
      const dt = t - toeOffset;
      const tw = dt >= 0 ? Math.exp(-dt / 0.025) * 0.72 : 0;
      return h + tw;
    });
    for (let b = 0; b < 5; b++) {
      const bStart = 0.012 + b * 0.019 + rng() * 0.008;
      addMinnaertBubble(data, sr, bStart, 880 + rng() * 1850, 11 + rng() * 10, 0.01, 0.042);
    }
  }

  return finalizeToAudioBuffer(ctx, data, 0.84);
}

function bakeSnowFootstep(ctx, variantIndex) {
  const sr = ctx.sampleRate;
  const durSec = 0.18;
  const len = Math.floor(sr * durSec);
  const data = new Float32Array(len);
  const pink = new Float32Array(len);
  const rng = createRng(18401 + variantIndex * 8191);

  fillPinkNoise(pink, rng);
  const toeOffset = 0.060 + (variantIndex % 3) * 0.006 + rng() * 0.006;

  // 1. Damped powder snow cushion (zero hard ringing)
  addDampedModalBurst(data, sr, 0.0, 74 + rng() * 12, 48, 0.026, 0.26, 0);
  addDampedModalBurst(data, sr, toeOffset, 86 + rng() * 14, 54, 0.022, 0.18, 0);

  // 2. Granular ice-crystal compression fracture (nonlinear crisp micro-crunch pulses)
  const crystalSrc = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const heelEnv = t < 0.068 ? Math.sin((t / 0.068) * Math.PI) : 0;
    const dt = t - toeOffset;
    const toeEnv = dt >= 0 && dt < 0.078 ? Math.sin((dt / 0.078) * Math.PI) * 0.85 : 0;
    const u = rng();
    // Sparse brittle fracture spikes
    const spike = u > 0.72 ? Math.pow((u - 0.72) / 0.28, 1.4) * (rng() > 0.5 ? 1 : -1) : (rng() * 2 - 1) * 0.16;
    crystalSrc[i] = spike * (heelEnv + toeEnv);
  }

  const crunchMid = filterBiquadCopy(crystalSrc, sr, 'bandpass', 1520 + rng() * 280, 1.35, 0.62);
  const crunchHigh = filterBiquadCopy(crystalSrc, sr, 'bandpass', 3050 + rng() * 520, 1.15, 0.44);
  for (let i = 0; i < len; i++) {
    data[i] += crunchMid[i] + crunchHigh[i];
  }

  // 3. Soft compacted powder body & stride wool/jacket rustle
  addFilteredNoise(data, pink, sr, 'lowpass', 420, 0.8, 0.22, (t) => {
    return t < 0.15 ? Math.sin((t / 0.15) * Math.PI) : 0;
  });

  return finalizeToAudioBuffer(ctx, data, 0.85);
}

function bakeJumpBuffer(ctx, surfaceKey, variantIndex) {
  const sr = ctx.sampleRate;
  const durSec = 0.175;
  const len = Math.floor(sr * durSec);
  const data = new Float32Array(len);
  const white = new Float32Array(len);
  const pink = new Float32Array(len);
  const rng = createRng(22301 + variantIndex * 4999 + surfaceKey.length * 131);

  fillWhiteNoise(white, rng);
  fillPinkNoise(pink, rng);

  // Surface-aware quick sole push-off (0..50ms)
  if (surfaceKey === 'snow') {
    addDampedModalBurst(data, sr, 0, 82, 55, 0.02, 0.22, 0);
    addFilteredNoise(data, white, sr, 'bandpass', 2100, 1.3, 0.28, (t) => (t < 0.06 ? Math.sin((t / 0.06) * Math.PI) : 0));
  } else if (surfaceKey === 'grass' || surfaceKey === 'grassWet') {
    addDampedModalBurst(data, sr, 0, 78, 52, 0.02, 0.24, 0);
    addFilteredNoise(data, white, sr, 'bandpass', 2600, 1.1, 0.24, (t) => (t < 0.055 ? Math.sin((t / 0.055) * Math.PI) : 0));
  } else {
    addDampedModalBurst(data, sr, 0, 118, 72, 0.014, 0.20, 0);
    addFilteredNoise(data, white, sr, 'bandpass', 2200, 1.5, 0.25, (t) => Math.exp(-t / 0.018));
  }

  if (surfaceKey === 'stoneWet' || surfaceKey === 'grassWet') {
    addMinnaertBubble(data, sr, 0.012, 1350 + rng() * 900, 15, 0.011, 0.05);
    addMinnaertBubble(data, sr, 0.025, 1950 + rng() * 900, 14, 0.009, 0.04);
  }

  // Upward jacket / coat fabric lift rustle (10..155ms)
  addFilteredNoise(data, pink, sr, 'bandpass', 560, 0.95, 0.24, (t) => {
    return t > 0.008 && t < 0.16 ? Math.sin(((t - 0.008) / 0.152) * Math.PI) : 0;
  });
  addFilteredNoise(data, pink, sr, 'bandpass', 1850, 1.1, 0.13, (t) => {
    return t > 0.016 && t < 0.155 ? Math.sin(((t - 0.016) / 0.139) * Math.PI) : 0;
  });

  return finalizeToAudioBuffer(ctx, data, 0.80);
}

function bakeLandBuffer(ctx, surfaceKey, variantIndex) {
  const sr = ctx.sampleRate;
  const durSec = 0.23;
  const len = Math.floor(sr * durSec);
  const data = new Float32Array(len);
  const white = new Float32Array(len);
  const pink = new Float32Array(len);
  const rng = createRng(27401 + variantIndex * 5711 + surfaceKey.length * 211);

  fillWhiteNoise(white, rng);
  fillPinkNoise(pink, rng);

  // Double-foot staggered contact (human landings have ~18-32ms L/R offset)
  const secondFootDelay = 0.019 + rng() * 0.013;

  // Weighty ankle/body impact thud
  const bodyFreq = surfaceKey === 'grass' || surfaceKey === 'grassWet' ? 78 : surfaceKey === 'snow' ? 72 : 98;
  addDampedModalBurst(data, sr, 0.0, bodyFreq, 38, 0.032, 0.42, 0);
  addDampedModalBurst(data, sr, secondFootDelay, bodyFreq * 1.1, 42, 0.026, 0.30, 0);

  if (surfaceKey === 'stone' || surfaceKey === 'stoneWet') {
    addDampedModalBurst(data, sr, 0.0, 210 + rng() * 35, 130, 0.014, 0.22, rng() * TAU);
    addDampedModalBurst(data, sr, secondFootDelay, 235 + rng() * 35, 145, 0.012, 0.16, rng() * TAU);
    addFilteredNoise(data, white, sr, 'bandpass', 2100 + rng() * 400, 1.3, 0.30, (t) => {
      const e1 = Math.exp(-t / 0.022);
      const dt = t - secondFootDelay;
      const e2 = dt >= 0 ? Math.exp(-dt / 0.022) * 0.72 : 0;
      return e1 + e2;
    });
  } else if (surfaceKey === 'grass' || surfaceKey === 'grassWet') {
    addFilteredNoise(data, pink, sr, 'bandpass', 1550, 0.9, 0.34, (t) => Math.exp(-t / 0.045));
    addFilteredNoise(data, white, sr, 'bandpass', 3200, 1.5, 0.18, (t) => Math.exp(-t / 0.038));
  } else if (surfaceKey === 'snow') {
    const crys = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      const u = rng();
      crys[i] = u > 0.70 ? (rng() * 2 - 1) : (rng() * 2 - 1) * 0.2;
    }
    addFilteredNoise(data, crys, sr, 'bandpass', 1950, 1.2, 0.52, (t) => Math.exp(-t / 0.055));
  }

  if (surfaceKey === 'stoneWet' || surfaceKey === 'grassWet') {
    addFilteredNoise(data, white, sr, 'bandpass', 3100, 0.85, 0.28, (t) => Math.exp(-t / 0.036));
    for (let b = 0; b < 7; b++) {
      addMinnaertBubble(data, sr, 0.01 + b * 0.014 + rng() * 0.008, 950 + rng() * 2200, 14, 0.011, 0.055);
    }
  }

  // Jacket/knee cloth settle
  addFilteredNoise(data, pink, sr, 'bandpass', 640, 1.0, 0.16, (t) => {
    return t > 0.025 && t < 0.19 ? Math.sin(((t - 0.025) / 0.165) * Math.PI) : 0;
  });

  return finalizeToAudioBuffer(ctx, data, 0.88);
}

function bakeBenchSitBuffer(ctx, sittingDown, variantIndex) {
  const sr = ctx.sampleRate;
  const durSec = 0.28;
  const len = Math.floor(sr * durSec);
  const data = new Float32Array(len);
  const pink = new Float32Array(len);
  const rng = createRng((sittingDown ? 31101 : 33101) + variantIndex * 4217);

  fillPinkNoise(pink, rng);

  // 1. Oak plank weight settle thump
  const thumpF0 = sittingDown ? 132 + rng() * 16 : 162 + rng() * 18;
  const thumpF1 = sittingDown ? 68 : 94;
  addDampedModalBurst(data, sr, 0.01, thumpF0, thumpF1, 0.038, 0.26, 0);
  addDampedModalBurst(data, sr, 0.01, 210 + rng() * 20, 195, 0.025, 0.12, 0);

  // 2. Physical stick-slip oak bench creak:
  //    Sawtooth-impulse burst whose slip rate glides under shifting body weight,
  //    filtered through resonant oak wood body formants (210 Hz, 460 Hz, 980 Hz)!
  const creakRaw = new Float32Array(len);
  const creakStart = sittingDown ? 0.028 : 0.014;
  const creakEnd = sittingDown ? 0.195 : 0.165;
  let phase = rng();
  const invSr = 1 / sr;

  for (let i = 0; i < len; i++) {
    const t = i * invSr;
    if (t < creakStart || t > creakEnd) continue;
    const u = (t - creakStart) / (creakEnd - creakStart);
    const slipFreq = sittingDown
      ? (116 - 40 * u + Math.sin(u * 14) * 5)
      : (78 + 52 * u + Math.sin(u * 12) * 5);
    phase += slipFreq * invSr;
    if (phase >= 1) {
      phase -= 1;
      // Sharp stick-slip impulse + micro-jitter
      creakRaw[i] += 0.65 + rng() * 0.35;
    }
    // Sawtooth micro-scrape component between slips
    const env = Math.sin(u * Math.PI);
    creakRaw[i] = (creakRaw[i] + (phase * 2 - 1) * 0.18) * env;
  }

  const woodF1 = filterBiquadCopy(creakRaw, sr, 'bandpass', 210 + rng() * 18, 5.2, 0.42);
  const woodF2 = filterBiquadCopy(creakRaw, sr, 'bandpass', 460 + rng() * 30, 4.4, 0.34);
  const woodF3 = filterBiquadCopy(creakRaw, sr, 'bandpass', 960 + rng() * 80, 3.2, 0.14);
  for (let i = 0; i < len; i++) {
    data[i] += woodF1[i] + woodF2[i] + woodF3[i];
  }

  // 3. Jacket / denim cloth settle against wooden bench slats
  addFilteredNoise(data, pink, sr, 'bandpass', sittingDown ? 560 : 760, 1.05, 0.25, (t) => {
    return t < 0.24 ? Math.sin((t / 0.24) * Math.PI) : 0;
  });
  addFilteredNoise(data, pink, sr, 'bandpass', 1750, 1.15, 0.10, (t) => {
    return t > 0.02 && t < 0.22 ? Math.sin(((t - 0.02) / 0.20) * Math.PI) : 0;
  });

  return finalizeToAudioBuffer(ctx, data, 0.80);
}

function bakePigeonCooBuffer(ctx, variantIndex) {
  const sr = ctx.sampleRate;
  const durSec = 1.18;
  const len = Math.floor(sr * durSec);
  const rawGlottal = new Float32Array(len);
  const pink = new Float32Array(len);
  const rng = createRng(38101 + variantIndex * 3989);

  fillPinkNoise(pink, rng);

  const basePitch = 296 + rng() * 58;
  const rollFreq = 26.5 + rng() * 5.2;
  // Classic Rock Pigeon phrase: "coo-ROO-c'too-coo"
  const syllables = [
    [0.00, 0.21, 0.93, 1.04, 0.96, 0.72],
    [0.25, 0.34, 1.00, 1.19, 0.91, 1.00],
    [0.63, 0.16, 0.98, 1.07, 0.95, 0.66],
    [0.82, 0.30, 1.02, 0.94, 0.80, 0.76],
  ];

  const invSr = 1 / sr;
  for (let s = 0; s < syllables.length; s++) {
    const [delay, dur, m0, m1, m2, amp] = syllables[s];
    const startIdx = Math.floor(delay * sr);
    const endIdx = Math.min(len, Math.floor((delay + dur) * sr));
    let phase = rng() * TAU;

    for (let i = startIdx; i < endIdx; i++) {
      const localT = (i - startIdx) * invSr;
      const u = clamp(localT / dur, 0, 1);
      const pitchMult = u < 0.42
        ? m0 + (m1 - m0) * (u / 0.42)
        : m1 + (m2 - m1) * ((u - 0.42) / 0.58);

      const roll = Math.sin(TAU * rollFreq * (i * invSr));
      const instFreq = basePitch * pitchMult + roll * 13.5;
      phase += TAU * instFreq * invSr;

      // Soft warm glottal pulse-train harmonics (LF-inspired rounded spectrum)
      const glottal =
        Math.sin(phase) +
        0.44 * Math.sin(phase * 2) +
        0.18 * Math.sin(phase * 3) +
        0.05 * Math.sin(phase * 4);

      const env = Math.sin(Math.pow(u, 0.72) * Math.PI) * (0.82 + 0.18 * roll);
      rawGlottal[i] += glottal * env * amp;
    }
  }

  // Twin avian vocal-tract bandpass formants + soft throat breath hiss
  const f1 = filterBiquadCopy(rawGlottal, sr, 'bandpass', basePitch * 1.32, 2.5, 0.72);
  const f2 = filterBiquadCopy(rawGlottal, sr, 'bandpass', basePitch * 2.75, 3.1, 0.24);
  const breath = filterBiquadCopy(pink, sr, 'bandpass', basePitch * 4.2, 1.8, 0.06);

  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const breathGate = Math.min(1, Math.abs(f1[i]) * 2.2);
    out[i] = f1[i] + f2[i] + breath[i] * breathGate;
  }

  return finalizeToAudioBuffer(ctx, out, 0.78);
}

function bakePigeonWingBeat(ctx, variantIndex, withSnap) {
  const sr = ctx.sampleRate;
  const durSec = 0.105;
  const len = Math.floor(sr * durSec);
  const data = new Float32Array(len);
  const white = new Float32Array(len);
  const pink = new Float32Array(len);
  const rng = createRng((withSnap ? 42101 : 44101) + variantIndex * 3137);

  fillWhiteNoise(white, rng);
  fillPinkNoise(pink, rng);

  // Feathered air displacement thump (low-mid swoosh + sub pulse)
  addDampedModalBurst(data, sr, 0.004, 185 + rng() * 55, 88, 0.022, 0.30, 0);
  addFilteredNoise(data, pink, sr, 'bandpass', 240 + rng() * 80, 1.45, 0.56, (t) => {
    return (1 - Math.exp(-t / 0.008)) * Math.exp(-t / 0.028);
  });

  // Stiff primary feather rustle
  addFilteredNoise(data, white, sr, 'bandpass', 1450 + rng() * 450, 1.1, 0.18, (t) => {
    return Math.exp(-t / 0.019);
  });

  // Crisp wingtip feather clap on startled first beats
  if (withSnap) {
    addFilteredNoise(data, white, sr, 'bandpass', 2450 + rng() * 950, 1.35, 0.34, (t) => {
      return (1 - Math.exp(-t / 0.0015)) * Math.exp(-t / 0.011);
    });
  }

  return finalizeToAudioBuffer(ctx, data, 0.84);
}

function bakeWoodpeckerBuffer(ctx, variantIndex) {
  const sr = ctx.sampleRate;
  const durSec = 0.78;
  const len = Math.floor(sr * durSec);
  const data = new Float32Array(len);
  const rawKnocks = new Float32Array(len);
  const rng = createRng(49101 + variantIndex * 5381);

  const strikeCount = 10 + (variantIndex % 4);
  let tCursor = 0.015;
  for (let s = 0; s < strikeCount; s++) {
    const idx = Math.floor(tCursor * sr);
    if (idx < len - 16) {
      const amp = (0.72 + rng() * 0.28) * (1 - (s / strikeCount) * 0.24);
      rawKnocks[idx] += amp;
      rawKnocks[idx + 2] -= amp * 0.55;
      addDampedModalBurst(data, sr, tCursor, 415 + rng() * 30, 390, 0.014, 0.16 * amp, 0);
    }
    // Natural ~20 Hz drumming slightly decelerating at end
    tCursor += 0.044 + (s / strikeCount) * 0.014 + rng() * 0.004;
  }

  const wood1 = filterBiquadCopy(rawKnocks, sr, 'bandpass', 430 + rng() * 35, 4.4, 0.82);
  const wood2 = filterBiquadCopy(rawKnocks, sr, 'bandpass', 880 + rng() * 65, 3.8, 0.65);
  const beak = filterBiquadCopy(rawKnocks, sr, 'bandpass', 1850, 2.2, 0.34);

  for (let i = 0; i < len; i++) {
    data[i] += wood1[i] + wood2[i] + beak[i];
  }

  return finalizeToAudioBuffer(ctx, data, 0.82);
}

function bakeCricketBuffer(ctx, variantIndex) {
  const sr = ctx.sampleRate;
  const pulses = 3 + (variantIndex % 3); // 3, 4, or 5 pulses
  const pulsePeriod = 1 / 38.0; // ~38 Hz natural stridulation pulse rate
  const pulseDur = 0.017;
  const durSec = pulses * pulsePeriod + 0.03;
  const len = Math.floor(sr * durSec);
  const data = new Float32Array(len);
  const white = new Float32Array(len);
  const rng = createRng(55101 + variantIndex * 7103);

  fillWhiteNoise(white, rng);

  // 3-harmonic stridulating wing harp partials (~4.2 kHz, 8.4 kHz, 12.6 kHz)
  const f1 = 4120 + variantIndex * 65 + rng() * 55;
  const f2 = f1 * 2.0;
  const f3 = f1 * 3.0;
  const invSr = 1 / sr;
  let ph1 = 0;
  let ph2 = 0;
  let ph3 = 0;

  for (let p = 0; p < pulses; p++) {
    const startSec = 0.008 + p * pulsePeriod;
    const startIdx = Math.floor(startSec * sr);
    const endIdx = Math.min(len, Math.floor((startSec + pulseDur) * sr));

    for (let i = startIdx; i < endIdx; i++) {
      const localT = (i - startIdx) * invSr;
      const u = clamp(localT / pulseDur, 0, 1);
      const env = Math.sin(u * Math.PI);
      ph1 += TAU * f1 * invSr;
      ph2 += TAU * f2 * invSr;
      ph3 += TAU * f3 * invSr;

      let sig = Math.sin(ph1) * 0.72;
      if (f2 < sr * 0.45) sig += Math.sin(ph2) * 0.24;
      if (f3 < sr * 0.45) sig += Math.sin(ph3) * 0.08;
      data[i] += sig * env;
    }
  }

  // Faint wing-file mechanical scrape
  addFilteredNoise(data, white, sr, 'bandpass', 2200, 1.8, 0.045, (t) => {
    const local = (t - 0.008) % pulsePeriod;
    return local >= 0 && local < pulseDur ? Math.sin((local / pulseDur) * Math.PI) : 0;
  });

  return finalizeToAudioBuffer(ctx, data, 0.72);
}

function bakeFountainDropletBuffer(ctx, variantIndex) {
  const sr = ctx.sampleRate;
  const isCluster = variantIndex >= 8;
  const durSec = isCluster ? 0.115 : 0.058;
  const len = Math.floor(sr * durSec);
  const data = new Float32Array(len);
  const white = new Float32Array(len);
  const rng = createRng(61101 + variantIndex * 3571);

  fillWhiteNoise(white, rng);

  const count = isCluster ? 2 + (variantIndex % 2) : 1;
  for (let c = 0; c < count; c++) {
    const delay = c === 0 ? 0.002 : 0.014 + c * 0.022 + rng() * 0.014;
    const f0 = 660 + rng() * 1750;
    const chirpK = 14 + rng() * 18;
    const dur = 0.022 + rng() * 0.024;
    addMinnaertBubble(data, sr, delay, f0, chirpK, dur, 0.48 / (1 + c * 0.35));

    // Tiny water surface film splash at droplet impact
    addFilteredNoise(data, white, sr, 'bandpass', 3200 + rng() * 1400, 1.6, 0.085, (t) => {
      const dt = t - delay;
      return dt >= 0 && dt < 0.014 ? Math.exp(-dt / 0.004) : 0;
    });
  }

  return finalizeToAudioBuffer(ctx, data, 0.76);
}

function bakeRaindropPatterBuffer(ctx, surface, variantIndex) {
  const sr = ctx.sampleRate;
  const isGrass = surface === 'grass';
  const durSec = 0.048;
  const len = Math.floor(sr * durSec);
  const data = new Float32Array(len);
  const white = new Float32Array(len);
  const rng = createRng((isGrass ? 72101 : 69101) + variantIndex * 2999);

  fillWhiteNoise(white, rng);

  if (isGrass) {
    // Leaf / meadow droplet patter: papery soft foliage thwap + subtle splash
    addFilteredNoise(data, white, sr, 'bandpass', 1550 + rng() * 1150, 1.5, 0.48, (t) => {
      return (1 - Math.exp(-t / 0.0012)) * Math.exp(-t / 0.0085);
    });
    addMinnaertBubble(data, sr, 0.003, 950 + rng() * 750, 10, 0.012, 0.14);
  } else {
    // Stone puddle / limestone droplet patter: bright close liquid splash + micro-bubble
    addFilteredNoise(data, white, sr, 'bandpass', 2400 + rng() * 2100, 1.8, 0.45, (t) => {
      return (1 - Math.exp(-t / 0.0008)) * Math.exp(-t / 0.0065);
    });
    addMinnaertBubble(data, sr, 0.002, 1650 + rng() * 1750, 16, 0.011, 0.24);
  }

  return finalizeToAudioBuffer(ctx, data, 0.74);
}

// ============================================================================
// Factory: createHyperFoleyEngine
// ============================================================================

export function createHyperFoleyEngine({
  ctx,
  sfxGain,
  ambientGain,
  reverbSend,
  pinkNoiseBuffer,
  whiteNoiseBuffer,
} = {}) {
  if (!ctx) {
    throw new Error('createHyperFoleyEngine requires a valid AudioContext.');
  }

  let disposed = false;

  // Lazy per-pool AudioBuffer caches (baked on first use so mobile unlock is instant)
  const footPools = new Map();
  const jumpPools = new Map();
  const landPools = new Map();
  const rainPools = new Map();
  let sitDownBufs = null;
  let standUpBufs = null;
  let pigeonCooBufs = null;
  let pigeonAirBeats = null;
  let pigeonSnapBeats = null;
  let woodpeckerBufs = null;
  let cricketBufs = null;
  let fountainBubbleBufs = null;

  function getFootPool(sKey) {
    let pool = footPools.get(sKey);
    if (!pool) {
      pool = [];
      for (let i = 0; i < 6; i++) {
        if (sKey === 'snow') {
          pool.push(bakeSnowFootstep(ctx, i));
        } else if (sKey === 'grassWet') {
          pool.push(bakeGrassFootstep(ctx, i, true));
        } else if (sKey === 'grass') {
          pool.push(bakeGrassFootstep(ctx, i, false));
        } else if (sKey === 'stoneWet') {
          pool.push(bakeStoneFootstep(ctx, i, true));
        } else {
          pool.push(bakeStoneFootstep(ctx, i, false));
        }
      }
      footPools.set(sKey, pool);
    }
    return pool;
  }

  function getJumpPool(sKey) {
    let pool = jumpPools.get(sKey);
    if (!pool) {
      pool = [
        bakeJumpBuffer(ctx, sKey, 0),
        bakeJumpBuffer(ctx, sKey, 1),
        bakeJumpBuffer(ctx, sKey, 2),
      ];
      jumpPools.set(sKey, pool);
    }
    return pool;
  }

  function getLandPool(sKey) {
    let pool = landPools.get(sKey);
    if (!pool) {
      pool = [
        bakeLandBuffer(ctx, sKey, 0),
        bakeLandBuffer(ctx, sKey, 1),
        bakeLandBuffer(ctx, sKey, 2),
        bakeLandBuffer(ctx, sKey, 3),
      ];
      landPools.set(sKey, pool);
    }
    return pool;
  }

  function getSitPool(sittingDown) {
    if (sittingDown) {
      if (!sitDownBufs) {
        sitDownBufs = [];
        for (let i = 0; i < 4; i++) sitDownBufs.push(bakeBenchSitBuffer(ctx, true, i));
      }
      return sitDownBufs;
    }
    if (!standUpBufs) {
      standUpBufs = [];
      for (let i = 0; i < 4; i++) standUpBufs.push(bakeBenchSitBuffer(ctx, false, i));
    }
    return standUpBufs;
  }

  function getPigeonCooPool() {
    if (!pigeonCooBufs) {
      pigeonCooBufs = [];
      for (let i = 0; i < 5; i++) pigeonCooBufs.push(bakePigeonCooBuffer(ctx, i));
    }
    return pigeonCooBufs;
  }

  function getPigeonAirBeats() {
    if (!pigeonAirBeats) {
      pigeonAirBeats = [];
      for (let i = 0; i < 4; i++) pigeonAirBeats.push(bakePigeonWingBeat(ctx, i, false));
    }
    return pigeonAirBeats;
  }

  function getPigeonSnapBeats() {
    if (!pigeonSnapBeats) {
      pigeonSnapBeats = [];
      for (let i = 0; i < 4; i++) pigeonSnapBeats.push(bakePigeonWingBeat(ctx, i, true));
    }
    return pigeonSnapBeats;
  }

  function getWoodpeckerPool() {
    if (!woodpeckerBufs) {
      woodpeckerBufs = [];
      for (let i = 0; i < 4; i++) woodpeckerBufs.push(bakeWoodpeckerBuffer(ctx, i));
    }
    return woodpeckerBufs;
  }

  function getCricketPool() {
    if (!cricketBufs) {
      cricketBufs = [];
      for (let i = 0; i < 5; i++) cricketBufs.push(bakeCricketBuffer(ctx, i));
    }
    return cricketBufs;
  }

  function getFountainBubblePool() {
    if (!fountainBubbleBufs) {
      fountainBubbleBufs = [];
      for (let i = 0; i < 12; i++) fountainBubbleBufs.push(bakeFountainDropletBuffer(ctx, i));
    }
    return fountainBubbleBufs;
  }

  function getRainPool(surface) {
    const key = surface === 'grass' ? 'grass' : 'stone';
    let pool = rainPools.get(key);
    if (!pool) {
      pool = [];
      for (let i = 0; i < 8; i++) pool.push(bakeRaindropPatterBuffer(ctx, key, i));
      rainPools.set(key, pool);
    }
    return pool;
  }

  // Round-robin cursors so consecutive steps/impacts never repeat identically
  const rrCursors = {
    foot: 0,
    jump: 0,
    land: 0,
    sit: 0,
    stand: 0,
    coo: 0,
    woodpecker: 0,
    cricket: 0,
    fountain: 0,
    rain: 0,
  };

  function nextFromPool(pool, cursorKey) {
    if (!pool || pool.length === 0) return null;
    const idx = rrCursors[cursorKey] % pool.length;
    rrCursors[cursorKey] = (rrCursors[cursorKey] + 1) % pool.length;
    return pool[idx];
  }

  function isReady() {
    return !disposed && ctx && ctx.state === 'running';
  }

  function resolveSurfaceKey(surface = 'stone', weather = 'clear') {
    if (weather === 'snow') return 'snow';
    const base = surface === 'grass' ? 'grass' : 'stone';
    const wet = weather === 'sirimiri' || weather === 'rain';
    return wet ? (base === 'grass' ? 'grassWet' : 'stoneWet') : base;
  }

  // ==========================================================================
  // 1. Multi-Variation Footsteps, Jump, Land & Bench Creak
  // ==========================================================================

  function playFootstep({ mode = 'walk', foot = 'L', surface = 'stone', weather = 'clear' } = {}) {
    if (!isReady() || !sfxGain) return;
    const now = ctx.currentTime;
    const sKey = resolveSurfaceKey(surface, weather);
    const pool = getFootPool(sKey);

    const buffer = nextFromPool(pool, 'foot');
    if (!buffer) return;

    const isRun = mode === 'run';
    const isSneak = mode === 'sneak';

    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const lrRate = foot === 'L' ? 0.98 : 1.025;
    const modeRate = isRun ? 1.08 : isSneak ? 0.91 : 1.0;
    const jitterRate = 0.97 + Math.random() * 0.06;
    src.playbackRate.value = clamp(lrRate * modeRate * jitterRate, 0.78, 1.24);

    const toneFilter = ctx.createBiquadFilter();
    toneFilter.type = 'lowpass';
    toneFilter.frequency.value = isSneak ? 2500 : isRun ? 9500 : 7200;
    toneFilter.Q.value = 0.6;

    const g = ctx.createGain();
    const baseGain = sKey === 'grass' || sKey === 'grassWet' ? 0.42 : 0.36;
    const modeGain = isRun ? 1.28 : isSneak ? 0.36 : 0.88;
    g.gain.value = baseGain * modeGain * (0.94 + Math.random() * 0.12);

    // Subtle stereo micro-offset per foot if StereoPannerNode is available
    if (typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.value = foot === 'L' ? -0.14 : 0.14;
      src.connect(toneFilter);
      toneFilter.connect(g);
      g.connect(panner);
      panner.connect(sfxGain);
    } else {
      src.connect(toneFilter);
      toneFilter.connect(g);
      g.connect(sfxGain);
    }

    src.start(now);
  }

  function playJump({ surface = 'stone', weather = 'clear' } = {}) {
    if (!isReady() || !sfxGain) return;
    const now = ctx.currentTime;
    const sKey = resolveSurfaceKey(surface, weather);
    const buf = nextFromPool(getJumpPool(sKey), 'jump');
    if (!buf) return;

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = 0.96 + Math.random() * 0.08;

    const g = ctx.createGain();
    g.gain.value = 0.24;

    src.connect(g);
    g.connect(sfxGain);
    src.start(now);
  }

  function playLandThud(impact = 1.0, { surface = 'stone', weather = 'clear' } = {}) {
    if (!isReady() || !sfxGain) return;
    const now = ctx.currentTime;
    const k = clamp(Number.isFinite(impact) ? impact : 1.0, 0.35, 1.25);
    const sKey = resolveSurfaceKey(surface, weather);
    const buf = nextFromPool(getLandPool(sKey), 'land');
    if (!buf) return;

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = clamp(1.04 - k * 0.06 + (Math.random() - 0.5) * 0.04, 0.85, 1.15);

    const g = ctx.createGain();
    g.gain.value = 0.44 * k;

    src.connect(g);
    g.connect(sfxGain);
    src.start(now);
  }

  function playSitSound(sittingDown = true) {
    if (!isReady() || !sfxGain) return;
    const now = ctx.currentTime;
    const pool = getSitPool(Boolean(sittingDown));
    const buf = nextFromPool(pool, sittingDown ? 'sit' : 'stand');
    if (!buf) return;

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = 0.95 + Math.random() * 0.1;

    const g = ctx.createGain();
    g.gain.value = 0.30;

    src.connect(g);
    g.connect(sfxGain);
    src.start(now);
  }

  // ==========================================================================
  // 2. Bioacoustic Basque Wildlife (Syringeal FM/AM + Formant Filtering)
  // ==========================================================================

  /**
   * Schedules a single organic avian syrinx syllable:
   * carrier + harmonic -> AM dual-membrane stage -> vocal-tract formant bandpass -> envelope -> bus,
   * paired with parallel breath airiness turbulence.
   */
  function scheduleSyringealNote(
    bus,
    t0,
    dur,
    {
      fStart,
      fMid = fStart,
      fEnd,
      formantHz,
      formantQ = 2.4,
      syrinxHz = 44,
      fmDepthHz = 28,
      amDepth = 0.16,
      h2Mix = 0.12,
      breathGain = 0.018,
      peakGain = 0.065,
      oscType = 'sine',
    }
  ) {
    const sr = ctx.sampleRate || 48000;
    const safeFStart = clamp(fStart, 120, sr * 0.4);
    const safeFMid = clamp(fMid, 120, sr * 0.4);
    const safeFEnd = clamp(fEnd, 120, sr * 0.4);
    const safeFormant = clamp(formantHz || safeFMid, 180, sr * 0.42);

    const osc = ctx.createOscillator();
    osc.type = oscType;
    osc.frequency.setValueAtTime(safeFStart, t0);
    osc.frequency.exponentialRampToValueAtTime(safeFMid, t0 + dur * 0.38);
    osc.frequency.exponentialRampToValueAtTime(safeFEnd, t0 + dur);

    // Syringeal dual-membrane FM/AM flutter (35-65 Hz)
    const syrinxOsc = ctx.createOscillator();
    syrinxOsc.type = 'sine';
    syrinxOsc.frequency.value = clamp(syrinxHz, 28, 70);

    const fmGain = ctx.createGain();
    fmGain.gain.value = fmDepthHz;
    syrinxOsc.connect(fmGain);
    fmGain.connect(osc.frequency);

    // Dedicated AM stage upstream of envelope so gating never goes negative
    const amStage = ctx.createGain();
    amStage.gain.value = 1.0 - amDepth * 0.5;
    const amModGain = ctx.createGain();
    amModGain.gain.value = amDepth * 0.5;
    syrinxOsc.connect(amModGain);
    amModGain.connect(amStage.gain);

    const formant = ctx.createBiquadFilter();
    formant.type = 'bandpass';
    formant.frequency.value = safeFormant;
    formant.Q.value = clamp(formantQ, 0.7, 6.0);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.linearRampToValueAtTime(peakGain, t0 + Math.min(0.024, dur * 0.28));
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

    osc.connect(amStage);

    let h2 = null;
    if (h2Mix > 0 && safeFMid * 2 < sr * 0.43) {
      h2 = ctx.createOscillator();
      h2.type = 'sine';
      h2.frequency.setValueAtTime(safeFStart * 2, t0);
      h2.frequency.exponentialRampToValueAtTime(safeFMid * 2, t0 + dur * 0.38);
      h2.frequency.exponentialRampToValueAtTime(safeFEnd * 2, t0 + dur);
      const h2g = ctx.createGain();
      h2g.gain.value = h2Mix;
      fmGain.connect(h2.frequency);
      h2.connect(h2g);
      h2g.connect(amStage);
      h2.start(t0);
      h2.stop(t0 + dur + 0.025);
    }

    amStage.connect(formant);
    formant.connect(env);
    env.connect(bus);

    // Vocal-tract breath airiness
    if (breathGain > 0 && (pinkNoiseBuffer || whiteNoiseBuffer)) {
      const bSrc = ctx.createBufferSource();
      bSrc.buffer = pinkNoiseBuffer || whiteNoiseBuffer;
      const bBp = ctx.createBiquadFilter();
      bBp.type = 'bandpass';
      bBp.frequency.value = clamp(safeFormant * 1.12, 300, sr * 0.42);
      bBp.Q.value = 2.6;
      const bg = ctx.createGain();
      bg.gain.setValueAtTime(0.0001, t0);
      bg.gain.linearRampToValueAtTime(breathGain, t0 + Math.min(0.02, dur * 0.25));
      bg.gain.exponentialRampToValueAtTime(0.0001, t0 + dur * 0.92);
      bSrc.connect(bBp);
      bBp.connect(bg);
      bg.connect(bus);
      bSrc.start(t0, Math.random() * 1.2, dur + 0.02);
    }

    syrinxOsc.start(t0);
    osc.start(t0);
    syrinxOsc.stop(t0 + dur + 0.025);
    osc.stop(t0 + dur + 0.025);
  }

  function scheduleSongbird({ dest, reverbSend: verbTarget, timeOfDay = 'day', sceneId = 'iparragirre-plaza' } = {}) {
    if (!isReady()) return;
    const outDest = dest || ambientGain;
    if (!outDest) return;
    const now = ctx.currentTime;
    const vBus = verbTarget || reverbSend;

    const bus = ctx.createGain();
    bus.gain.value = timeOfDay === 'sunset' ? 0.64 : 0.80;
    bus.connect(outDest);
    if (vBus) {
      const vTap = ctx.createGain();
      vTap.gain.value = sceneId === 'santa-barbara' ? 0.46 : 0.38;
      bus.connect(vTap);
      vTap.connect(vBus);
    }

    // Location & time-weighted Basque bird species selector
    const isSantaBarbara = sceneId === 'santa-barbara';
    const isSunset = timeOfDay === 'sunset';
    const wWoodpecker = isSantaBarbara ? (isSunset ? 0.16 : 0.28) : sceneId === 'pagoeta-plaza' ? 0.02 : 0.05;
    const wBlackbird = isSunset ? 0.36 : 0.28;
    const wRobin = isSantaBarbara ? 0.28 : 0.16;
    const wSwallow = isSunset ? 0.24 : 0.14;
    const wSparrow = isSantaBarbara ? 0.08 : 0.32;
    const totalW = wWoodpecker + wBlackbird + wRobin + wSwallow + wSparrow;

    let r = Math.random() * totalW;

    // 1. Okila (Great Spotted Woodpecker woodland trunk drum)
    if (r < wWoodpecker) {
      const buf = nextFromPool(getWoodpeckerPool(), 'woodpecker');
      if (buf) {
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.playbackRate.value = 0.92 + Math.random() * 0.16;
        const g = ctx.createGain();
        g.gain.value = isSantaBarbara ? 0.22 : 0.14;
        src.connect(g);
        g.connect(bus);
        src.start(now);
      }
      return;
    }
    r -= wWoodpecker;

    // 2. Zozoa (Eurasian Blackbird — warm fluty phrases with soft syringeal warmth)
    if (r < wBlackbird) {
      const phrase = BLACKBIRD_PHRASES[Math.floor(Math.random() * BLACKBIRD_PHRASES.length)];
      const transpose = 0.90 + Math.random() * 0.22;
      let cursor = 0;
      for (let i = 0; i < phrase.length; i++) {
        const dur = 0.14 + Math.random() * 0.12;
        const t0 = now + cursor;
        cursor += dur + 0.045 + Math.random() * 0.075;
        const fBase = phrase[i] * transpose;
        const fEnd = fBase * (i === phrase.length - 1 ? 0.87 : 1.03 + (Math.random() - 0.5) * 0.07);
        scheduleSyringealNote(bus, t0, dur, {
          fStart: fBase * 0.95,
          fMid: fBase,
          fEnd,
          formantHz: fBase * 1.04,
          formantQ: 1.9,
          syrinxHz: 36 + Math.random() * 8,
          fmDepthHz: 18 + Math.random() * 14,
          amDepth: 0.14,
          h2Mix: 0.09,
          breathGain: 0.022,
          peakGain: 0.078,
        });
      }
      return;
    }
    r -= wBlackbird;

    // 3. Txantxangorria (European Robin — silvery liquid warble cascades)
    if (r < wRobin) {
      const motif = ROBIN_MOTIFS[Math.floor(Math.random() * ROBIN_MOTIFS.length)];
      const transpose = 0.92 + Math.random() * 0.16;
      let cursor = 0;
      for (let i = 0; i < motif.length; i++) {
        const dur = 0.075 + Math.random() * 0.065;
        const t0 = now + cursor;
        cursor += dur + 0.025 + Math.random() * 0.045;
        const fBase = motif[i] * transpose;
        scheduleSyringealNote(bus, t0, dur, {
          fStart: fBase * 0.92,
          fMid: fBase * 1.05,
          fEnd: fBase * (i % 2 === 0 ? 1.12 : 0.88),
          formantHz: fBase,
          formantQ: 2.6,
          syrinxHz: 46 + Math.random() * 12,
          fmDepthHz: 65 + Math.random() * 45,
          amDepth: 0.22,
          h2Mix: 0.11,
          breathGain: 0.015,
          peakGain: 0.056,
        });
      }
      return;
    }
    r -= wRobin;

    // 4. Enara (Evening Swallow — fast liquid twittering cascade)
    if (r < wSwallow) {
      const notes = 4 + Math.floor(Math.random() * 3);
      const rootHz = 3650 + Math.random() * 820;
      let cursor = 0;
      for (let i = 0; i < notes; i++) {
        const dur = 0.046 + Math.random() * 0.022;
        const t0 = now + cursor;
        cursor += 0.055 + Math.random() * 0.022;
        const fA = rootHz * (0.88 + Math.random() * 0.26);
        scheduleSyringealNote(bus, t0, dur, {
          fStart: fA,
          fMid: fA * (i % 2 === 0 ? 1.15 : 0.92),
          fEnd: fA * (i % 2 === 0 ? 1.24 : 0.81),
          formantHz: fA * 1.06,
          formantQ: 2.3,
          syrinxHz: 54 + Math.random() * 11,
          fmDepthHz: 95 + Math.random() * 65,
          amDepth: 0.26,
          h2Mix: 0.08,
          breathGain: 0.020,
          peakGain: 0.052,
        });
      }
      return;
    }

    // 5. Txolarrea (House Sparrow — crisp rapid 2-3 chirp cluster with rough syrinx buzz)
    const chirps = 2 + Math.floor(Math.random() * 2);
    const baseHz = 3250 + Math.random() * 850;
    for (let i = 0; i < chirps; i++) {
      const t0 = now + i * (0.12 + Math.random() * 0.065);
      const dur = 0.056 + Math.random() * 0.024;
      scheduleSyringealNote(bus, t0, dur, {
        fStart: baseHz * 1.16,
        fMid: baseHz * 0.96,
        fEnd: baseHz * 0.78,
        formantHz: baseHz,
        formantQ: 2.2,
        syrinxHz: 56 + Math.random() * 9,
        fmDepthHz: 110 + Math.random() * 55,
        amDepth: 0.28,
        h2Mix: 0.16,
        breathGain: 0.026,
        peakGain: 0.064,
        oscType: 'triangle',
      });
    }
  }

  function scheduleCricketChirp({ dest } = {}) {
    if (!isReady()) return;
    const outDest = dest || ambientGain;
    if (!outDest) return;
    const buf = nextFromPool(getCricketPool(), 'cricket');
    if (!buf) return;

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = 0.97 + Math.random() * 0.06;

    const g = ctx.createGain();
    g.gain.value = 0.052 + Math.random() * 0.022;

    src.connect(g);
    g.connect(outDest);
    src.start(ctx.currentTime);
  }

  function scheduleNightOwl({ dest, reverbSend: verbTarget } = {}) {
    if (!isReady()) return;
    const outDest = dest || ambientGain;
    if (!outDest) return;
    const now = ctx.currentTime;
    const vBus = verbTarget || reverbSend;

    const bus = ctx.createGain();
    bus.gain.value = 0.58;
    bus.connect(outDest);
    if (vBus) {
      const vTap = ctx.createGain();
      vTap.gain.value = 0.68;
      bus.connect(vTap);
      vTap.connect(vBus);
    }

    // Hontza (Basque Tawny Owl): hollow breathy vocal resonance + onset air chiff
    const notes = [
      [0.0, 0.54, 412, 380, 0.070],
      [1.06, 0.17, 394, 372, 0.044],
      [1.30, 0.66, 404, 338, 0.064],
    ];

    for (let i = 0; i < notes.length; i++) {
      const [delay, dur, f0, f1, amp] = notes[i];
      const t0 = now + delay;

      scheduleSyringealNote(bus, t0, dur, {
        fStart: f0,
        fMid: (f0 + f1) * 0.51,
        fEnd: f1,
        formantHz: 430,
        formantQ: 2.4,
        syrinxHz: 37,
        fmDepthHz: 4.5,
        amDepth: 0.10,
        h2Mix: 0.08,
        breathGain: 0.028,
        peakGain: amp,
      });

      // Distinct hollow onset air chiff
      if (pinkNoiseBuffer) {
        const chiffSrc = ctx.createBufferSource();
        chiffSrc.buffer = pinkNoiseBuffer;
        const chiffBp = ctx.createBiquadFilter();
        chiffBp.type = 'bandpass';
        chiffBp.frequency.value = 640;
        chiffBp.Q.value = 2.6;
        const chiffGain = ctx.createGain();
        chiffGain.gain.setValueAtTime(0.0001, t0);
        chiffGain.gain.linearRampToValueAtTime(amp * 0.55, t0 + 0.045);
        chiffGain.gain.exponentialRampToValueAtTime(0.0001, t0 + Math.min(0.14, dur * 0.6));
        chiffSrc.connect(chiffBp);
        chiffBp.connect(chiffGain);
        chiffGain.connect(bus);
        chiffSrc.start(t0, Math.random() * 1.6, 0.16);
      }
    }
  }

  // ==========================================================================
  // 3. Authentic Rock Pigeon Foley (Takeoff Burst + Glottal-Formant Coo)
  // ==========================================================================

  function playPigeonTakeoff(dest, intensity = 1.0) {
    if (!isReady()) return;
    const outDest = dest || sfxGain;
    if (!outDest) return;
    const now = ctx.currentTime;
    const k = clamp(Number.isFinite(intensity) ? intensity : 1.0, 0.4, 1.25);

    const bus = ctx.createGain();
    bus.gain.value = 0.85 * k;
    bus.connect(outDest);
    if (reverbSend) {
      const vTap = ctx.createGain();
      vTap.gain.value = 0.34;
      bus.connect(vTap);
      vTap.connect(reverbSend);
    }

    const beats = 6 + Math.floor(Math.random() * 3); // 6-8 wing beats
    let tCursor = 0;

    for (let i = 0; i < beats; i++) {
      const beatStart = now + tCursor;
      const envScale = Math.pow(0.84, i) * (0.86 + Math.random() * 0.28);
      // Rapid initial burst (~52ms), accelerating slightly on beats 1-2 then retreating
      const spacing = i < 2 ? 0.052 + Math.random() * 0.01 : 0.060 + i * 0.009 + Math.random() * 0.01;
      tCursor += spacing;

      const pool = i < 4 ? getPigeonSnapBeats() : getPigeonAirBeats();
      const buf = pool[(i + Math.floor(Math.random() * pool.length)) % pool.length];
      if (!buf) continue;

      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = clamp(1.06 - i * 0.025 + (Math.random() - 0.5) * 0.08, 0.82, 1.22);

      const bg = ctx.createGain();
      bg.gain.value = 0.48 * envScale;
      src.connect(bg);
      bg.connect(bus);
      src.start(beatStart);
    }

    // Retreating feathered flutter tail fading into plaza air
    if (pinkNoiseBuffer) {
      const tailStart = now + Math.max(0.08, tCursor * 0.45);
      const tailSrc = ctx.createBufferSource();
      tailSrc.buffer = pinkNoiseBuffer;
      const tailBp = ctx.createBiquadFilter();
      tailBp.type = 'bandpass';
      tailBp.frequency.setValueAtTime(920, tailStart);
      tailBp.frequency.exponentialRampToValueAtTime(340, tailStart + 0.36);
      tailBp.Q.value = 0.9;
      const tailGain = ctx.createGain();
      tailGain.gain.setValueAtTime(0.0001, tailStart);
      tailGain.gain.linearRampToValueAtTime(0.095 * k, tailStart + 0.06);
      tailGain.gain.exponentialRampToValueAtTime(0.0001, tailStart + 0.38);

      tailSrc.connect(tailBp);
      tailBp.connect(tailGain);
      tailGain.connect(bus);
      tailSrc.start(tailStart, Math.random() * 2.0, 0.42);
    }
  }

  function playPigeonCoo(dest) {
    if (!isReady()) return;
    const outDest = dest || ambientGain || sfxGain;
    if (!outDest) return;
    const now = ctx.currentTime;

    const buf = nextFromPool(getPigeonCooPool(), 'coo');
    if (!buf) return;

    const bus = ctx.createGain();
    bus.gain.value = 0.28 + Math.random() * 0.06;
    bus.connect(outDest);
    if (reverbSend) {
      const vTap = ctx.createGain();
      vTap.gain.value = 0.34;
      bus.connect(vTap);
      vTap.connect(reverbSend);
    }

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = 0.94 + Math.random() * 0.12;
    src.connect(bus);
    src.start(now);
  }

  // ==========================================================================
  // 4. Minnaert Water Bubbles & Basque Sirimiri Raindrop Patter
  // ==========================================================================

  function scheduleFountainDroplet(dest) {
    if (!isReady()) return;
    const outDest = dest || ambientGain;
    if (!outDest) return;
    const buf = nextFromPool(getFountainBubblePool(), 'fountain');
    if (!buf) return;

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = 0.88 + Math.random() * 0.28;

    const g = ctx.createGain();
    g.gain.value = 0.048 + Math.random() * 0.032;

    src.connect(g);
    g.connect(outDest);
    src.start(ctx.currentTime);
  }

  function scheduleRaindropPatter(dest, surface = 'stone') {
    if (!isReady()) return;
    const outDest = dest || ambientGain;
    if (!outDest) return;
    const pool = getRainPool(surface);
    const buf = nextFromPool(pool, 'rain');
    if (!buf) return;

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = 0.86 + Math.random() * 0.32;

    const g = ctx.createGain();
    g.gain.value = 0.032 + Math.random() * 0.028;

    if (typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.value = (Math.random() - 0.5) * 1.4;
      src.connect(g);
      g.connect(panner);
      panner.connect(outDest);
    } else {
      src.connect(g);
      g.connect(outDest);
    }
    src.start(ctx.currentTime);
  }

  // ==========================================================================
  // 5. Location-Calibrated Bronze Bells, Valley Fireworks & Note Chime
  // ==========================================================================

  function playBell(dest, sceneId = 'iparragirre-plaza') {
    if (!isReady()) return;
    const outDest = dest || sfxGain;
    if (!outDest) return;

    const profile = BELL_PROFILES[sceneId] || BELL_PROFILES['iparragirre-plaza'];
    const now = ctx.currentTime;
    const sr = ctx.sampleRate || 48000;

    const bellBus = ctx.createGain();
    bellBus.gain.setValueAtTime(profile.busGain, now);

    if (profile.lowpassHz > 0) {
      const airLp = ctx.createBiquadFilter();
      airLp.type = 'lowpass';
      airLp.frequency.value = clamp(profile.lowpassHz, 400, sr * 0.44);
      airLp.Q.value = 0.65;
      bellBus.connect(airLp);
      airLp.connect(outDest);
      if (reverbSend) {
        const verbTap = ctx.createGain();
        verbTap.gain.value = profile.reverbSendGain;
        airLp.connect(verbTap);
        verbTap.connect(reverbSend);
      }
    } else {
      bellBus.connect(outDest);
      if (reverbSend) {
        const verbTap = ctx.createGain();
        verbTap.gain.value = profile.reverbSendGain;
        bellBus.connect(verbTap);
        verbTap.connect(reverbSend);
      }
    }

    // Iron clapper impact transient (metallic ring + heavy bronze mass thump)
    if (whiteNoiseBuffer) {
      const strikeSrc = ctx.createBufferSource();
      strikeSrc.buffer = whiteNoiseBuffer;
      const strikeFilter = ctx.createBiquadFilter();
      strikeFilter.type = 'bandpass';
      strikeFilter.frequency.setValueAtTime(clamp(profile.clapperFreq, 500, sr * 0.4), now);
      strikeFilter.Q.setValueAtTime(3.1, now);

      const strikeGain = ctx.createGain();
      strikeGain.gain.setValueAtTime(0.0001, now);
      strikeGain.gain.linearRampToValueAtTime(profile.clapperGain, now + 0.003);
      strikeGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);

      strikeSrc.connect(strikeFilter);
      strikeFilter.connect(strikeGain);
      strikeGain.connect(bellBus);
      strikeSrc.start(now, Math.random() * 0.4, 0.11);
    }

    if (pinkNoiseBuffer) {
      const thudSrc = ctx.createBufferSource();
      thudSrc.buffer = pinkNoiseBuffer;
      const thudLp = ctx.createBiquadFilter();
      thudLp.type = 'lowpass';
      thudLp.frequency.value = profile.bodyThumpFreq * 2.2;
      const thudGain = ctx.createGain();
      thudGain.gain.setValueAtTime(0.0001, now);
      thudGain.gain.linearRampToValueAtTime(0.22, now + 0.004);
      thudGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);

      thudSrc.connect(thudLp);
      thudLp.connect(thudGain);
      thudGain.connect(bellBus);
      thudSrc.start(now, Math.random() * 1.2, 0.09);
    }

    // Calibrated bronze partials + casting asymmetry beating on lower 4 modes
    const { partials, gains, decays } = profile;
    for (let i = 0; i < partials.length; i++) {
      const freq = clamp(partials[i], 30, sr * 0.44);
      const amp = gains[i];
      const decay = decays[i];

      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);

      const partialGain = ctx.createGain();
      partialGain.gain.setValueAtTime(0.0001, now);
      partialGain.gain.linearRampToValueAtTime(amp, now + 0.005);
      partialGain.gain.exponentialRampToValueAtTime(0.0001, now + decay);

      osc.connect(partialGain);
      partialGain.connect(bellBus);
      osc.start(now);
      osc.stop(now + decay + 0.06);

      if (i < 4) {
        const beatOsc = ctx.createOscillator();
        beatOsc.type = 'sine';
        beatOsc.frequency.setValueAtTime(clamp(freq + (0.52 + i * 0.44), 30, sr * 0.44), now);

        const beatGain = ctx.createGain();
        beatGain.gain.setValueAtTime(0.0001, now);
        beatGain.gain.linearRampToValueAtTime(amp * 0.36, now + 0.007);
        beatGain.gain.exponentialRampToValueAtTime(0.0001, now + decay * 0.88);

        beatOsc.connect(beatGain);
        beatGain.connect(bellBus);
        beatOsc.start(now);
        beatOsc.stop(now + decay + 0.06);
      }
    }
  }

  function playFireworkPop(dest) {
    if (!isReady()) return;
    const outDest = dest || sfxGain;
    if (!outDest) return;
    const now = ctx.currentTime;

    // 1. Sub-bass air chest-thump shockwave
    const thumpOsc = ctx.createOscillator();
    thumpOsc.type = 'sine';
    thumpOsc.frequency.setValueAtTime(138 + Math.random() * 24, now);
    thumpOsc.frequency.exponentialRampToValueAtTime(28, now + 0.38);

    const thumpGain = ctx.createGain();
    thumpGain.gain.setValueAtTime(0.0001, now);
    thumpGain.gain.linearRampToValueAtTime(0.42, now + 0.008);
    thumpGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.44);

    thumpOsc.connect(thumpGain);
    thumpGain.connect(outDest);
    thumpOsc.start(now);
    thumpOsc.stop(now + 0.46);

    // 2. Sharp shell detonation crack + rolling Basque valley thunder tail
    if (whiteNoiseBuffer) {
      const crackSrc = ctx.createBufferSource();
      crackSrc.buffer = whiteNoiseBuffer;
      const crackBp = ctx.createBiquadFilter();
      crackBp.type = 'bandpass';
      crackBp.frequency.setValueAtTime(1950 + Math.random() * 700, now);
      crackBp.Q.value = 0.85;
      const crackGain = ctx.createGain();
      crackGain.gain.setValueAtTime(0.0001, now);
      crackGain.gain.linearRampToValueAtTime(0.32, now + 0.003);
      crackGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);
      crackSrc.connect(crackBp);
      crackBp.connect(crackGain);
      crackGain.connect(outDest);
      crackSrc.start(now, Math.random() * 0.6, 0.085);
    }

    if (pinkNoiseBuffer) {
      const burstSrc = ctx.createBufferSource();
      burstSrc.buffer = pinkNoiseBuffer;
      const burstFilter = ctx.createBiquadFilter();
      burstFilter.type = 'lowpass';
      burstFilter.frequency.setValueAtTime(2400 + Math.random() * 650, now);
      burstFilter.frequency.exponentialRampToValueAtTime(145, now + 1.05);

      const burstGain = ctx.createGain();
      burstGain.gain.setValueAtTime(0.0001, now);
      burstGain.gain.linearRampToValueAtTime(0.36, now + 0.01);
      burstGain.gain.exponentialRampToValueAtTime(0.0001, now + 1.12);

      burstSrc.connect(burstFilter);
      burstFilter.connect(burstGain);
      burstGain.connect(outDest);
      if (reverbSend) {
        const vTap = ctx.createGain();
        vTap.gain.value = 0.78;
        burstGain.connect(vTap);
        vTap.connect(reverbSend);
      }
      burstSrc.start(now, Math.random() * 1.4, 1.18);
    }

    // 3. Cascading stereo spark crackles
    if (whiteNoiseBuffer) {
      const hasStereo = typeof ctx.createStereoPanner === 'function';
      const crackleCount = 11;
      for (let i = 0; i < crackleCount; i++) {
        const delay = 0.08 + i * 0.048 + Math.random() * 0.085;
        const startAt = now + delay;

        const sparkSrc = ctx.createBufferSource();
        sparkSrc.buffer = whiteNoiseBuffer;

        const sparkFilter = ctx.createBiquadFilter();
        sparkFilter.type = 'highpass';
        sparkFilter.frequency.setValueAtTime(2900 + Math.random() * 2800, startAt);

        const sparkGain = ctx.createGain();
        sparkGain.gain.setValueAtTime(0.0001, startAt);
        sparkGain.gain.linearRampToValueAtTime(0.075 + Math.random() * 0.075, startAt + 0.003);
        sparkGain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.045);

        sparkSrc.connect(sparkFilter);
        sparkFilter.connect(sparkGain);

        if (hasStereo) {
          const pan = ctx.createStereoPanner();
          pan.pan.value = (Math.random() - 0.5) * 1.65;
          sparkGain.connect(pan);
          pan.connect(outDest);
          if (reverbSend) {
            const sv = ctx.createGain();
            sv.gain.value = 0.35;
            pan.connect(sv);
            sv.connect(reverbSend);
          }
        } else {
          sparkGain.connect(outDest);
        }

        sparkSrc.start(startAt, Math.random() * 0.6, 0.06);
      }
    }
  }

  function playNoteChime(index = 0, dest) {
    if (!isReady()) return;
    const outDest = dest || sfxGain;
    if (!outDest) return;
    const now = ctx.currentTime;
    const sr = ctx.sampleRate || 48000;
    const clampedIdx = clamp(Math.floor(index) || 0, 0, CHIME_FREQS.length - 1);
    const baseFreq = CHIME_FREQS[clampedIdx];

    const chimeGain = ctx.createGain();
    chimeGain.gain.setValueAtTime(0.0001, now);
    chimeGain.gain.linearRampToValueAtTime(0.32, now + 0.01);
    chimeGain.gain.exponentialRampToValueAtTime(0.0001, now + 2.0);

    const warmthFilter = ctx.createBiquadFilter();
    warmthFilter.type = 'lowpass';
    warmthFilter.frequency.setValueAtTime(clamp(3800, 400, sr * 0.44), now);
    warmthFilter.frequency.exponentialRampToValueAtTime(1120, now + 1.5);

    // Warm felt/wood mallet impact
    if (pinkNoiseBuffer) {
      const malletSrc = ctx.createBufferSource();
      malletSrc.buffer = pinkNoiseBuffer;
      const malletBp = ctx.createBiquadFilter();
      malletBp.type = 'bandpass';
      malletBp.frequency.value = clamp(baseFreq * 1.35, 300, sr * 0.42);
      malletBp.Q.value = 2.6;
      const malletGain = ctx.createGain();
      malletGain.gain.setValueAtTime(0.0001, now);
      malletGain.gain.linearRampToValueAtTime(0.14, now + 0.003);
      malletGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.025);
      malletSrc.connect(malletBp);
      malletBp.connect(malletGain);
      malletGain.connect(warmthFilter);
      malletSrc.start(now, Math.random() * 0.8, 0.035);
    }

    const osc1 = ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(baseFreq, now);

    const osc2 = ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(clamp(baseFreq * 2.0, 40, sr * 0.44), now);
    const osc2Gain = ctx.createGain();
    osc2Gain.gain.value = 0.22;

    const osc3 = ctx.createOscillator();
    osc3.type = 'sine';
    osc3.frequency.setValueAtTime(clamp(baseFreq * 2.998, 40, sr * 0.44), now);
    const osc3Gain = ctx.createGain();
    osc3Gain.gain.setValueAtTime(0.085, now);
    osc3Gain.gain.exponentialRampToValueAtTime(0.001, now + 0.68);

    const osc4 = ctx.createOscillator();
    osc4.type = 'sine';
    osc4.frequency.setValueAtTime(clamp(baseFreq * 3.98, 40, sr * 0.44), now);
    const osc4Gain = ctx.createGain();
    osc4Gain.gain.setValueAtTime(0.035, now);
    osc4Gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);

    osc1.connect(warmthFilter);
    osc2.connect(osc2Gain);
    osc2Gain.connect(warmthFilter);
    osc3.connect(osc3Gain);
    osc3Gain.connect(warmthFilter);
    osc4.connect(osc4Gain);
    osc4Gain.connect(warmthFilter);

    warmthFilter.connect(chimeGain);
    chimeGain.connect(outDest);
    if (reverbSend) {
      const vTap = ctx.createGain();
      vTap.gain.value = 0.42;
      chimeGain.connect(vTap);
      vTap.connect(reverbSend);
    }

    osc1.start(now);
    osc2.start(now);
    osc3.start(now);
    osc4.start(now);
    osc1.stop(now + 2.05);
    osc2.stop(now + 2.05);
    osc3.stop(now + 0.72);
    osc4.stop(now + 0.40);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    footPools.clear();
    jumpPools.clear();
    landPools.clear();
    rainPools.clear();
    sitDownBufs = null;
    standUpBufs = null;
    pigeonCooBufs = null;
    pigeonAirBeats = null;
    pigeonSnapBeats = null;
    woodpeckerBufs = null;
    cricketBufs = null;
    fountainBubbleBufs = null;
  }

  return {
    playFootstep,
    playJump,
    playLandThud,
    playSitSound,
    scheduleSongbird,
    scheduleCricketChirp,
    scheduleNightOwl,
    playPigeonTakeoff,
    playPigeonCoo,
    scheduleFountainDroplet,
    scheduleRaindropPatter,
    playBell,
    playFireworkPop,
    playNoteChime,
    dispose,
  };
}
