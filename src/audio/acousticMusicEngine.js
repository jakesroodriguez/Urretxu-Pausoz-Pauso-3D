// Physically modeled Basque acoustic music ensemble for "Urretxu — Pausoz Pauso 3D".
// Zero bare sine synths, zero robotic MIDI quantization:
// 1. Extended Karplus-Strong physical nylon classical guitar (Thiran fractional delay,
//    pluck-position comb excitation, flesh/nail burst filter, stiffness dispersion,
//    register-calibrated two-point lossy damping, hard-attack pitch droop,
//    12th-fret natural harmonics, left-hand finger-slide noise, and pre-baked
//    Classical Spruce Guitar Body Convolver IR).
// 2. Expressive wooden Basque Txistu / pastoral fipple flute (jet-edge chiff,
//    pitch-tracked breath air-stream, delayed 4.8-5.5 Hz vibrato, phrase pitch scoop,
//    cylindrical-bore resonant formants, generous outdoor reverb bloom).
// 3. Warm bowed cello / delicate Trikitixa bellows pad on day & sunset cadences.
// 4. 4 distinct per-scene Basque palettes + Day / Sunset / Night adaptation.
// 5. Analog tape warmth bus (2nd-harmonic soft saturator + ~11 kHz air filter).

const VALID_TIME_MODES = new Set(['day', 'sunset', 'night']);
const VALID_SCENES = new Set([
  'iparragirre-plaza',
  'pagoeta-plaza',
  'gernikako-arbola-plaza',
  'santa-barbara',
]);

const MAX_CACHE_ENTRIES = 128;

// Pre-baked Classical Spruce Guitar Body resonant modes:
// [freqHz, amplitude, decaySec, initialPhaseRad]
const GUITAR_BODY_MODES = [
  [98, 0.46, 0.095, 0.0],   // Helmholtz air-hole cavity mode
  [195, 0.54, 0.082, 0.35], // Spruce top plate main dipole
  [390, 0.34, 0.064, 0.7],  // Backplate resonance mode
  [860, 0.22, 0.042, 1.15], // Upper wood clarity
  [1800, 0.14, 0.024, 1.6], // Bridge saddle presence
];

// ============================================================================
// 4 Per-Scene Basque Musical Palettes
// ============================================================================
// Each bar is an array of steps; each step is null (rest), a MIDI number,
// an array of MIDI numbers (rolled chord/dyad), or { midi, harm: true }.
const SCENE_PALETTES = {
  // 1. Iparragirre Plaza: Poetic 3/4 inspired by "Gernikako Arbola" / "Agur Euskal Herria"
  // Key: G major / E minor (6 eighth-note steps per 3/4 bar, 16 bars = A + B)
  'iparragirre-plaza': {
    stepsPerBar: 6,
    baseStepDuration: 0.44,
    padCharacter: 'cello',
    reverbSendBias: 1.0,
    stepWeights: [1.0, 0.62, 0.72, 0.84, 0.68, 0.64],
    bars: [
      // A-section (Bars 0-7): G - D/F# - Em7 - Cadd9 - Am7 - D7 - Gmaj7 - G
      [[43, 59], 50, 55, 62, 59, 55],
      [[42, 62], 50, 57, 66, 62, 57],
      [[40, 64], 47, 55, 59, 64, 59],
      [[48, 64], 55, 60, 62, 60, 55],
      [[45, 60], 52, 55, 64, 60, 55],
      [[50, 67], 57, 62, 66, 62, 57],
      [[43, 66], 50, 59, 62, 59, 55],
      [[43, 59, 62, 67], null, 50, 55, 57, 62],
      // B-section (Bars 8-15): Em - Bm7 - C - G/B - Am - D7/F# - G/D->D7 - G
      [[40, 59], 47, 55, 64, 59, 55],
      [[47, 62], 54, 59, 66, 62, 59],
      [[48, 64], 55, 60, 67, 64, 60],
      [[47, 62], 55, 59, 67, 62, 59],
      [[45, 60], 52, 57, 64, 60, 57],
      [[42, 60], 50, 57, 62, 66, 62],
      [[50, 59], 55, 62, 60, 57, 54],
      [[43, 50, 55, 59, 67], null, null, null, null, null],
    ],
    // Sparse poetic txistu melody: [bar, step, midi, durSec, phraseStart, hasTurn]
    txistuEvents: [
      [0, 2, 74, 0.9, true, false],
      [1, 0, 79, 1.1, false, true],
      [1, 3, 78, 0.72, false, false],
      [2, 0, 76, 1.25, false, false],
      [3, 0, 74, 0.95, false, false],
      [4, 2, 72, 0.85, true, false],
      [5, 0, 74, 0.95, false, false],
      [5, 3, 78, 0.75, false, true],
      [6, 0, 79, 1.75, false, false],
      [8, 2, 76, 0.9, true, false],
      [9, 0, 78, 0.92, false, false],
      [9, 3, 81, 0.78, false, true],
      [10, 0, 79, 1.3, false, false],
      [11, 2, 74, 0.9, false, false],
      [12, 0, 72, 0.92, true, false],
      [12, 4, 74, 0.62, false, false],
      [13, 0, 78, 0.9, false, false],
      [13, 3, 81, 0.85, false, false],
      [14, 0, 79, 2.05, false, false],
    ],
    // Lyrical cadence pad entries: [bar, step, midiOrChord, durSec, gain]
    padEvents: [
      [3, 0, [48], 2.2, 0.14],
      [5, 0, [50], 2.2, 0.13],
      [6, 0, [43, 55], 2.4, 0.14],
      [10, 0, [48], 2.2, 0.14],
      [13, 0, [50], 2.1, 0.13],
      [15, 0, [43, 55], 2.6, 0.15],
    ],
    breathMidBar: 7,
    breathEndBar: 15,
  },

  // 2. Pagoeta Plaza: Pastoral 6/8 Basque acoustic arpeggio & lyrical flute (D major / B minor)
  'pagoeta-plaza': {
    stepsPerBar: 6,
    baseStepDuration: 0.36,
    padCharacter: 'cello',
    reverbSendBias: 1.05,
    stepWeights: [1.0, 0.6, 0.7, 0.92, 0.62, 0.74],
    bars: [
      // A-section: D - A/C# - Bm7 - Gmaj7 - D/F# - Em7 - A7 - D
      [[50, 62], 57, 66, [57, 69], 66, 57],
      [[49, 64], 57, 64, 69, 64, 57],
      [[47, 62], 54, 59, [57, 66], 62, 54],
      [[43, 62], 50, 59, [54, 66], 59, 50],
      [[42, 62], 50, 57, 66, 62, 57],
      [[40, 59], 47, 55, [62, 64], 59, 55],
      [[45, 62], 52, 57, [61, 64], 57, 52],
      [[50, 57, 62, 66], null, 57, 62, 66, 69],
      // B-section: Bm - F#m7 - G - D/F# - Em7 - G/A - A7 - D
      [[47, 66], 54, 59, 62, 59, 54],
      [[42, 64], 49, 57, 61, 57, 49],
      [[43, 62], 50, 59, 67, 62, 59],
      [[42, 62], 50, 57, 66, 62, 57],
      [[40, 64], 47, 55, 62, 59, 55],
      [[45, 62], 55, 59, 64, 59, 55],
      [[45, 61], 52, 57, 64, 67, 64],
      [[50, 57, 62, 66, 74], null, null, null, null, null],
    ],
    txistuEvents: [
      [0, 3, 74, 0.95, true, false],
      [1, 0, 76, 0.78, false, false],
      [1, 3, 78, 1.0, false, true],
      [2, 0, 81, 0.88, false, false],
      [2, 3, 78, 0.88, false, false],
      [3, 0, 74, 1.4, false, false],
      [4, 3, 78, 0.82, true, false],
      [5, 0, 79, 0.9, false, true],
      [5, 3, 76, 0.85, false, false],
      [6, 0, 74, 0.82, false, false],
      [6, 3, 73, 0.9, false, false],
      [7, 0, 74, 1.5, false, false],
      [8, 3, 78, 0.86, true, false],
      [9, 0, 76, 0.82, false, false],
      [9, 3, 73, 0.88, false, false],
      [10, 0, 74, 0.95, false, false],
      [10, 3, 79, 0.95, false, true],
      [11, 0, 78, 1.35, false, false],
      [12, 3, 76, 0.85, true, false],
      [13, 0, 74, 0.95, false, false],
      [13, 3, 76, 0.85, false, false],
      [14, 0, 73, 0.85, false, false],
      [14, 3, 76, 0.85, false, false],
      [15, 0, 74, 1.85, false, false],
    ],
    padEvents: [
      [3, 0, [43], 2.0, 0.14],
      [6, 0, [45], 1.9, 0.13],
      [7, 0, [50], 2.0, 0.14],
      [11, 0, [42, 50], 2.0, 0.13],
      [14, 0, [45], 1.9, 0.14],
      [15, 0, [50, 57], 2.4, 0.15],
    ],
    breathMidBar: 7,
    breathEndBar: 15,
  },

  // 3. Gernikako Arbola Plaza: Warm bustling plaza waltz/arpeggio + delicate Trikitixa bellows warmth
  // Key: C major / A minor
  'gernikako-arbola-plaza': {
    stepsPerBar: 6,
    baseStepDuration: 0.35,
    padCharacter: 'bellows',
    reverbSendBias: 0.92,
    stepWeights: [1.0, 0.62, 0.86, 0.62, 0.82, 0.6],
    bars: [
      // A-section: C - G/B - Am7 - Fmaj7 - Dm7 - G7 - C/Em - C
      [48, 55, [60, 64], 55, [60, 64, 67], 55],
      [47, 55, [59, 62], 55, [59, 62, 67], 55],
      [45, 52, [55, 60, 64], 52, [55, 60, 64], 52],
      [41, 53, [57, 60, 64], 53, [57, 60, 64], 53],
      [50, 57, [60, 65], 57, [60, 65, 69], 57],
      [43, 55, [59, 65], 55, [59, 62, 65], 55],
      [48, 55, [60, 64], 40, 55, [59, 64]],
      [[48, 60, 64, 67], null, 55, 60, 64, 60],
      // B-section: Am - Em/G - F - C/E - Dm7 - G7 - C/G->G7 - C
      [45, 52, [57, 60, 64], 52, [57, 60, 64], 52],
      [43, 52, [55, 59, 64], 52, [55, 59, 64], 52],
      [41, 48, [53, 57, 60], 48, [53, 57, 65], 48],
      [40, 48, [55, 60, 64], 48, [55, 60, 64], 48],
      [50, 57, [60, 65], 57, [60, 65], 57],
      [43, 53, [57, 60], 55, [59, 62, 65], 55],
      [43, 55, [60, 64], 50, [59, 65], 55],
      [[48, 55, 60, 64, 72], null, null, null, null, null],
    ],
    txistuEvents: [
      [0, 2, 79, 0.72, true, false],
      [1, 0, 76, 0.72, false, false],
      [1, 3, 74, 0.68, false, true],
      [2, 0, 72, 1.05, false, false],
      [3, 2, 76, 0.82, true, false],
      [4, 0, 77, 0.78, false, false],
      [4, 3, 76, 0.68, false, false],
      [5, 0, 74, 1.05, false, true],
      [6, 0, 72, 1.4, false, false],
      [8, 2, 81, 0.74, true, false],
      [9, 0, 79, 0.84, false, false],
      [9, 3, 76, 0.72, false, false],
      [10, 0, 77, 0.92, false, true],
      [11, 2, 76, 0.82, false, false],
      [12, 0, 74, 0.78, true, false],
      [12, 3, 72, 0.72, false, false],
      [13, 0, 74, 1.02, false, false],
      [14, 0, 79, 0.88, false, false],
      [15, 0, 72, 1.65, false, false],
    ],
    // Subtle Basque Trikitixa diatonic bellows thirds/sixths
    padEvents: [
      [2, 0, [60, 64], 1.4, 0.12],
      [3, 0, [57, 60], 1.5, 0.12],
      [5, 0, [59, 65], 1.3, 0.12],
      [6, 0, [60, 64], 1.65, 0.13],
      [10, 0, [57, 60], 1.4, 0.12],
      [13, 0, [59, 62], 1.4, 0.12],
      [15, 0, [60, 64], 1.95, 0.14],
    ],
    breathMidBar: 7,
    breathEndBar: 15,
  },

  // 4. Santa Barbara: Serene mountain ermita (4/4 rubato, A minor / Fmaj7 / C,
  // 12th-fret natural harmonics, distant echoing mountain flute)
  'santa-barbara': {
    stepsPerBar: 8,
    baseStepDuration: 0.54,
    padCharacter: 'cello',
    reverbSendBias: 1.55,
    stepWeights: [1.0, 0.58, 0.68, 0.76, 0.88, 0.64, 0.72, 0.6],
    bars: [
      // Amadd9 - Fmaj7 - C - G6+harmonics
      [[45, 64], 52, 57, 60, 59, 60, 57, 52],
      [[41, 64], 48, 57, 60, 64, 60, 57, 48],
      [[48, 64], 55, 60, 64, 67, 64, 60, 55],
      [[43, 64], 50, 59, 62, { midi: 59, harm: true }, null, { midi: 64, harm: true }, null],
      // Dm9 - Am/C - Fmaj7 - Esus4->E7+harmonic
      [[50, 64], 57, 60, 65, 64, 60, 57, 52],
      [[48, 60], 52, 57, 64, 60, 57, 52, 48],
      [[41, 57], 48, 53, 60, 64, 60, 53, 48],
      [[40, 59], 47, 52, 57, [40, 56], 52, { midi: 64, harm: true }, null],
      // Am - G - Fmaj7->Dm7 - Am+harmonics resolution
      [[45, 60], 52, 57, 64, 69, 64, 60, 57],
      [[43, 59], 50, 55, 62, 67, 62, 59, 55],
      [[41, 57], 48, 53, 60, [50, 65], 57, 60, 64],
      [[45, 52, 57, 60, 64], null, { midi: 57, harm: true }, null, { midi: 64, harm: true }, null, null, null],
    ],
    txistuEvents: [
      [1, 2, 76, 1.55, true, false],
      [2, 4, 72, 1.45, false, false],
      [4, 0, 74, 1.35, true, false],
      [4, 6, 76, 1.1, false, true],
      [5, 2, 72, 1.65, false, false],
      [8, 4, 81, 1.45, true, false],
      [9, 2, 79, 1.55, false, false],
      [10, 2, 76, 1.85, false, false],
    ],
    padEvents: [
      [1, 0, [41], 2.8, 0.12],
      [6, 0, [41], 2.6, 0.11],
      [7, 0, [40], 2.4, 0.12],
      [11, 0, [45], 3.1, 0.13],
    ],
    breathMidBar: 7,
    breathEndBar: 11,
  },
};

// Day / Sunset / Night musical parameter adaptation
const TIME_PROFILES = {
  day: {
    tempoMult: 1.0,
    brightness: 1.0,
    airCutoffHz: 11200,
    txistuActiveProb: 0.9,
    txistuGain: 0.135,
    padGainMult: 0.92,
    guitarGainMult: 1.0,
    reverbMult: 0.95,
    velBias: 0,
  },
  sunset: {
    tempoMult: 1.11, // slower golden-hour step duration
    brightness: 0.86,
    airCutoffHz: 9500,
    txistuActiveProb: 0.72,
    txistuGain: 0.118,
    padGainMult: 1.15,
    guitarGainMult: 0.96,
    reverbMult: 1.08,
    velBias: -0.08,
  },
  night: {
    tempoMult: 1.3, // slow intimate nocturnal rubato
    brightness: 0.66,
    airCutoffHz: 7600,
    txistuActiveProb: 0.0, // txistu resting quietly at night
    txistuGain: 0.0,
    padGainMult: 0.0, // pure solo classical nylon guitar nocturne
    guitarGainMult: 0.86,
    reverbMult: 0.84,
    velBias: -0.22,
  },
};

function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * Generates fallback mono noise buffers only if host didn't supply them.
 */
function createFallbackNoiseBuffer(ctx, isPink, durationSec = 2.0) {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * durationSec);
  const buf = ctx.createBuffer(1, len, sr);
  const data = buf.getChannelData(0);

  if (!isPink) {
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.96900 * b2 + w * 0.1538520;
    b3 = 0.86650 * b3 + w * 0.3104856;
    b4 = 0.55000 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.0168980;
    data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11));
    b6 = w * 0.115926;
  }
  return buf;
}

/**
 * Pre-bakes a realistic stereo Classical Spruce Guitar Body Impulse Response:
 * 98 Hz Helmholtz cavity, 195 Hz spruce top dipole, 390 Hz backplate,
 * 860 Hz wood clarity, 1.8 kHz bridge presence + early wood diffusion.
 */
function createGuitarBodyIRBuffer(ctx) {
  const sr = ctx.sampleRate;
  const durationSec = 0.26;
  const length = Math.floor(sr * durationSec);
  const buffer = ctx.createBuffer(2, length, sr);

  for (let ch = 0; ch < 2; ch++) {
    const out = buffer.getChannelData(ch);
    const chPhaseShift = ch === 0 ? 0 : 0.28;
    let lpState = 0;

    // 1) Initial bridge-to-soundboard impulse & micro early reflections
    out[0] += 0.38;
    const earlyIdx = Math.min(length - 1, Math.floor((0.0014 + ch * 0.0003) * sr));
    out[earlyIdx] += 0.22;

    // 2) Modal spruce & air-cavity resonances + warm wood chamber noise tail
    for (let i = 1; i < length; i++) {
      const t = i / sr;

      let modalSum = 0;
      for (let m = 0; m < GUITAR_BODY_MODES.length; m++) {
        const [freq, amp, decay, phase] = GUITAR_BODY_MODES[m];
        const env = Math.exp(-t / decay) * (1 - Math.exp(-t * 950));
        modalSum += amp * env * Math.sin(2 * Math.PI * freq * t + phase + chPhaseShift);
      }

      // Subtle internal spruce wood scatter noise
      const noiseEnv = Math.exp(-t * 42) * (1 - Math.exp(-t * 420));
      const white = (Math.random() * 2 - 1) * noiseEnv * 0.16;
      lpState += (white - lpState) * 0.28;

      out[i] += modalSum + lpState;
    }

    // Energy-normalize each channel so ConvolverNode (normalize=false) stays calibrated
    let energy = 0;
    for (let i = 0; i < length; i++) {
      energy += out[i] * out[i];
    }
    const norm = energy > 1e-8 ? 0.62 / Math.sqrt(energy) : 1.0;
    for (let i = 0; i < length; i++) {
      out[i] *= norm;
    }
  }

  return buffer;
}

/**
 * Generates an asymmetric subtle 2nd-harmonic tape soft-saturation transfer curve.
 */
function createTapeWarmthCurve() {
  const samples = 2048;
  const curve = new Float32Array(samples);
  const drive = 1.28;
  const asym = 0.14;
  for (let i = 0; i < samples; i++) {
    const x = (2 * i) / (samples - 1) - 1;
    curve[i] = Math.tanh(drive * (x + asym * x * x)) / drive;
  }
  return curve;
}

/**
 * Synthesizes an Extended Karplus-Strong physical nylon guitar string buffer:
 * - Fractional delay via 1st-order Thiran allpass (exact tuning across fretboard)
 * - Pluck-position comb excitation (sin(pi * pluckPos * n))
 * - Soft flesh/fingernail burst filtering
 * - Stiffness dispersion allpass (subtle positive inharmonicity)
 * - Register-tailored two-point lossy string damping
 * - Support for natural 12th-fret harmonic chime (velTier === 'harm')
 */
function synthesizeGuitarStringBuffer(ctx, midi, velTier) {
  const sr = ctx.sampleRate;
  const isHarmonic = velTier === 'harm';
  const tierNum = isHarmonic ? 1 : velTier; // 0 | 1 | 2

  const targetFreq = isHarmonic ? midiToFreq(midi + 12) : midiToFreq(midi);
  const normReg = Math.max(0, Math.min(1, (midi - 40) / 36));

  const durationSec = isHarmonic
    ? 2.4
    : Math.max(1.75, 3.55 - normReg * 1.52);
  const length = Math.floor(sr * durationSec);
  const buffer = ctx.createBuffer(1, length, sr);
  const out = buffer.getChannelData(0);

  // Register-dependent two-point lossy string damping factor `s`
  let baseS = isHarmonic
    ? 0.085
    : 0.34 - normReg * 0.14 - tierNum * 0.032;
  const s = Math.max(0.045, Math.min(0.47, baseS * (sr / 48000)));

  // Bending stiffness dispersion (negative allpass -> slight realistic sharp overtones)
  const aDisp = isHarmonic ? -0.015 : -(0.105 - normReg * 0.062);
  const dispDelayDC = (1 - aDisp) / (1 + aDisp);

  // Fundamental RT60 decay target
  const rt60 = isHarmonic ? 2.65 : 4.25 - normReg * 1.95;
  const omega = (2 * Math.PI * targetFreq) / sr;
  const sinHalf = Math.sin(omega * 0.5);
  const lpMagAtF0 = Math.sqrt(Math.max(0.2, 1 - 4 * s * (1 - s) * sinHalf * sinHalf));
  const gTarget = Math.pow(0.001, 1 / Math.max(10, targetFreq * rt60));
  const g = Math.min(0.9996, gTarget / lpMagAtF0);

  // Thiran fractional delay decomposition (delta in [0.5, 1.5) for stability)
  const totalDelay = Math.max(6, sr / targetFreq - s - dispDelayDC);
  const N = Math.max(4, Math.floor(totalDelay - 0.5));
  const delta = totalDelay - N;
  const alpha = (1 - delta) / (1 + delta);

  // Pluck-position comb geometry
  const L = Math.max(4, Math.round(sr / targetFreq));
  const pluckPos = isHarmonic
    ? 0.27
    : tierNum === 0
      ? 0.34 - normReg * 0.04
      : tierNum === 1
        ? 0.24 - normReg * 0.04
        : 0.17 - normReg * 0.03;

  // 1) Flesh/fingernail filtered pink+white noise burst excitation
  const rawExc = new Float32Array(L);
  const warmup = 180;
  const cutoffHz = isHarmonic
    ? 3100
    : 920 + normReg * 1450 + tierNum * 560;
  const lpAlpha = Math.min(0.92, (2 * Math.PI * cutoffHz) / (sr + 2 * Math.PI * cutoffHz));
  const whiteMix = isHarmonic ? 0.1 : tierNum === 2 ? 0.36 : tierNum === 1 ? 0.22 : 0.11;

  let pink = 0;
  let filt1 = 0;
  let filt2 = 0;
  for (let i = 0; i < warmup + L; i++) {
    const w = Math.random() * 2 - 1;
    pink = 0.965 * pink + w * 0.24;
    const blended = pink * (1 - whiteMix) + w * whiteMix;
    filt1 += (blended - filt1) * lpAlpha;
    filt2 += (filt1 - filt2) * lpAlpha;
    if (i >= warmup) {
      const idx = i - warmup;
      // Blend subtle raised-cosine string displacement pulse for warm body lock
      const phase = idx / L;
      const bodyPulse = Math.sin(Math.PI * phase) * (isHarmonic ? 0.28 : 0.18);
      rawExc[idx] = filt2 + bodyPulse;
    }
  }

  // Zero-mean excitation
  let sum = 0;
  for (let i = 0; i < L; i++) sum += rawExc[i];
  const mean = sum / L;
  for (let i = 0; i < L; i++) rawExc[i] -= mean;

  // 2) Apply spatial pluck-position comb (sin(Math.PI * pluckPos * n) spectrum)
  const combShift = Math.max(1, Math.min(L - 1, Math.round(pluckPos * L)));
  const comb = new Float32Array(L);
  let rmsSum = 0;
  for (let i = 0; i < L; i++) {
    const val = rawExc[i] - rawExc[(i - combShift + L) % L];
    comb[i] = val;
    rmsSum += val * val;
  }

  const rms = Math.sqrt(rmsSum / L) || 1;
  const targetRms = isHarmonic ? 0.26 : tierNum === 0 ? 0.23 : tierNum === 1 ? 0.32 : 0.41;
  const excScale = targetRms / rms;
  const attackFade = Math.max(2, Math.min(L >> 2, Math.floor(sr * 0.0014)));
  for (let i = 0; i < L; i++) {
    let env = 1.0;
    if (i < attackFade) {
      env = 0.5 - 0.5 * Math.cos((Math.PI * i) / attackFade);
    }
    comb[i] *= excScale * env;
  }

  // 3) Run waveguide feedback loop
  const ring = new Float32Array(N);
  let ringIdx = 0;
  let lpPrev = 0;
  let dispXPrev = 0;
  let dispYPrev = 0;
  let apXPrev = 0;
  let apYPrev = 0;

  for (let i = 0; i < length; i++) {
    const delayed = ring[ringIdx];

    // Two-point lossy string damping
    const lp = g * ((1 - s) * delayed + s * lpPrev);
    lpPrev = delayed;

    // Bending stiffness dispersion allpass
    const disp = aDisp * lp + dispXPrev - aDisp * dispYPrev;
    dispXPrev = lp;
    dispYPrev = disp;

    // Thiran fractional-delay allpass
    const ap = alpha * disp + apXPrev - alpha * apYPrev;
    apXPrev = disp;
    apYPrev = ap;

    let sample = (i < L ? comb[i] : 0) + ap;

    // Tiny subtle finger-touch overtone on 12th-fret harmonic attack (first 14ms)
    if (isHarmonic && i < sr * 0.014) {
      const t = i / sr;
      sample += 0.055 * Math.exp(-t * 240) * Math.sin(2 * Math.PI * (targetFreq * 0.5) * t);
    }

    if (sample > 0.96 || sample < -0.96) {
      sample = Math.tanh(sample);
    }

    ring[ringIdx] = sample;
    ringIdx++;
    if (ringIdx >= N) ringIdx = 0;
    out[i] = sample;
  }

  // Smooth end-of-buffer tail fade (last 45ms) so zero click on buffer end
  const tailSamples = Math.min(length >> 2, Math.floor(sr * 0.045));
  for (let i = 0; i < tailSamples; i++) {
    const idx = length - tailSamples + i;
    out[idx] *= 1 - i / tailSamples;
  }

  return buffer;
}

export function createAcousticMusicEngine({
  ctx,
  musicGain,
  reverbSend,
  pinkNoiseBuffer,
  whiteNoiseBuffer,
} = {}) {
  let disposed = false;
  let initialized = false;
  let started = false;
  let enabled = true;

  let currentTimeOfDay = 'sunset';
  let currentSceneId = 'iparragirre-plaza';

  // Audio buffers & cache
  let localPinkBuffer = pinkNoiseBuffer || null;
  let localWhiteBuffer = whiteNoiseBuffer || null;
  let guitarBodyIRBuffer = null;
  const stringBufferCache = new Map();

  // Active scheduled source nodes tracked for complete cleanup in dispose()
  const activeSources = new Set();

  // Static bus topology
  const slots = [null, null];
  let activeSlotIdx = 0;

  let guitarPreBus = null;
  let guitarDryFilter = null;
  let guitarDryGain = null;
  let guitarConvolver = null;
  let guitarWetGain = null;
  let guitarBusGain = null;

  let txistuBusGain = null;
  let padBusGain = null;

  let tapeSumGain = null;
  let tapeShaper = null;
  let tapeDcBlocker = null;
  let tapeAirFilter = null;
  let engineMasterGain = null;

  let guitarVerbTap = null;
  let txistuVerbTap = null;
  let padVerbTap = null;
  let engineVerbSum = null;
  let engineVerbMasterGain = null;

  // Scalar musical state (zero per-frame allocations)
  let stepTimer = 0.22;
  let barIndex = 0;
  let stepInBar = 0;
  let verseCount = 0;
  let lastBassMidi = 43;
  let pendingBreathSec = 0;

  function isContextUsable() {
    return Boolean(!disposed && ctx && ctx.state !== 'closed' && musicGain);
  }

  function registerSource(src, extraNodes) {
    activeSources.add(src);
    src.onended = () => {
      activeSources.delete(src);
      try {
        src.disconnect();
      } catch {
        // Ignore already disconnected
      }
      if (extraNodes) {
        for (let i = 0; i < extraNodes.length; i++) {
          try {
            extraNodes[i].disconnect();
          } catch {
            // Ignore
          }
        }
      }
    };
  }

  function getOrCreateStringBuffer(midi, velTier) {
    if (!ctx || disposed) return null;
    const key = `${midi}_${velTier}`;
    const existing = stringBufferCache.get(key);
    if (existing) {
      // Refresh insertion order for LRU
      stringBufferCache.delete(key);
      stringBufferCache.set(key, existing);
      return existing;
    }

    const buf = synthesizeGuitarStringBuffer(ctx, midi, velTier);
    stringBufferCache.set(key, buf);
    if (stringBufferCache.size > MAX_CACHE_ENTRIES) {
      const oldestKey = stringBufferCache.keys().next().value;
      if (oldestKey !== undefined) {
        stringBufferCache.delete(oldestKey);
      }
    }
    return buf;
  }

  function prewarmSceneBuffers(sceneId) {
    if (!ctx || disposed) return;
    const palette = SCENE_PALETTES[sceneId];
    if (!palette) return;
    // Warm up the first 2 bars so initial downbeat has zero synthesis stall
    const limitBars = Math.min(2, palette.bars.length);
    for (let b = 0; b < limitBars; b++) {
      const bar = palette.bars[b];
      for (let s = 0; s < bar.length; s++) {
        const entry = bar[s];
        if (entry == null) continue;
        if (typeof entry === 'number') {
          getOrCreateStringBuffer(entry, 0);
          getOrCreateStringBuffer(entry, 1);
        } else if (Array.isArray(entry)) {
          for (let k = 0; k < entry.length; k++) {
            getOrCreateStringBuffer(entry[k], 1);
          }
        } else if (typeof entry === 'object' && entry.midi !== undefined) {
          getOrCreateStringBuffer(entry.midi, entry.harm ? 'harm' : 1);
        }
      }
    }
  }

  function initGraph() {
    if (initialized || !isContextUsable()) return;
    initialized = true;

    if (!localPinkBuffer) {
      localPinkBuffer = createFallbackNoiseBuffer(ctx, true, 2.5);
    }
    if (!localWhiteBuffer) {
      localWhiteBuffer = createFallbackNoiseBuffer(ctx, false, 1.5);
    }
    guitarBodyIRBuffer = createGuitarBodyIRBuffer(ctx);

    // 1) Shared Classical Spruce Guitar Body Bus (Dry transient + Spruce Convolver)
    guitarPreBus = ctx.createGain();
    guitarPreBus.gain.value = 1.0;

    guitarDryFilter = ctx.createBiquadFilter();
    guitarDryFilter.type = 'highpass';
    guitarDryFilter.frequency.value = 230;
    guitarDryFilter.Q.value = 0.65;

    guitarDryGain = ctx.createGain();
    guitarDryGain.gain.value = 0.36;

    guitarConvolver = ctx.createConvolver();
    guitarConvolver.normalize = false;
    guitarConvolver.buffer = guitarBodyIRBuffer;

    guitarWetGain = ctx.createGain();
    guitarWetGain.gain.value = 0.68;

    guitarBusGain = ctx.createGain();
    guitarBusGain.gain.value = 1.0;

    guitarPreBus.connect(guitarDryFilter);
    guitarDryFilter.connect(guitarDryGain);
    guitarDryGain.connect(guitarBusGain);

    guitarPreBus.connect(guitarConvolver);
    guitarConvolver.connect(guitarWetGain);
    guitarWetGain.connect(guitarBusGain);

    // 2) Shared Txistu & Cello/Trikitixa Bellows Busses
    txistuBusGain = ctx.createGain();
    txistuBusGain.gain.value = 1.0;

    padBusGain = ctx.createGain();
    padBusGain.gain.value = 1.0;

    // 3) Dual A/B crossfade slots feeding the instrument busses
    for (let i = 0; i < 2; i++) {
      const slotGain = i === activeSlotIdx ? 1.0 : 0.0;
      const gNode = ctx.createGain();
      gNode.gain.value = slotGain;
      gNode.connect(guitarPreBus);

      const tNode = ctx.createGain();
      tNode.gain.value = slotGain;
      tNode.connect(txistuBusGain);

      const pNode = ctx.createGain();
      pNode.gain.value = slotGain;
      pNode.connect(padBusGain);

      slots[i] = { guitar: gNode, txistu: tNode, pad: pNode };
    }

    // 4) Analog Tape Warmth Bus -> musicGain
    tapeSumGain = ctx.createGain();
    tapeSumGain.gain.value = 1.0;

    tapeShaper = ctx.createWaveShaper();
    tapeShaper.oversample = '2x';
    tapeShaper.curve = createTapeWarmthCurve();

    tapeDcBlocker = ctx.createBiquadFilter();
    tapeDcBlocker.type = 'highpass';
    tapeDcBlocker.frequency.value = 28;
    tapeDcBlocker.Q.value = 0.707;

    tapeAirFilter = ctx.createBiquadFilter();
    tapeAirFilter.type = 'lowpass';
    tapeAirFilter.frequency.value = (TIME_PROFILES[currentTimeOfDay] || TIME_PROFILES.sunset).airCutoffHz;
    tapeAirFilter.Q.value = 0.62;

    engineMasterGain = ctx.createGain();
    engineMasterGain.gain.value = enabled ? 1.0 : 0.0;

    guitarBusGain.connect(tapeSumGain);
    txistuBusGain.connect(tapeSumGain);
    padBusGain.connect(tapeSumGain);

    tapeSumGain.connect(tapeShaper);
    tapeShaper.connect(tapeDcBlocker);
    tapeDcBlocker.connect(tapeAirFilter);
    tapeAirFilter.connect(engineMasterGain);
    engineMasterGain.connect(musicGain);

    // 5) Dedicated Outdoor Plaza / Mountain Reverb Sends (guarded if reverbSend missing)
    if (reverbSend) {
      const palette = SCENE_PALETTES[currentSceneId] || SCENE_PALETTES['iparragirre-plaza'];
      const timeProf = TIME_PROFILES[currentTimeOfDay] || TIME_PROFILES.sunset;

      guitarVerbTap = ctx.createGain();
      guitarVerbTap.gain.value = 0.14 * palette.reverbSendBias;

      txistuVerbTap = ctx.createGain();
      txistuVerbTap.gain.value = 0.56 * palette.reverbSendBias;

      padVerbTap = ctx.createGain();
      padVerbTap.gain.value = 0.34 * palette.reverbSendBias;

      engineVerbSum = ctx.createGain();
      engineVerbSum.gain.value = 1.0;

      engineVerbMasterGain = ctx.createGain();
      engineVerbMasterGain.gain.value = enabled ? timeProf.reverbMult : 0.0;

      guitarBusGain.connect(guitarVerbTap);
      guitarVerbTap.connect(engineVerbSum);

      txistuBusGain.connect(txistuVerbTap);
      txistuVerbTap.connect(engineVerbSum);

      padBusGain.connect(padVerbTap);
      padVerbTap.connect(engineVerbSum);

      engineVerbSum.connect(engineVerbMasterGain);
      engineVerbMasterGain.connect(reverbSend);
    }

    prewarmSceneBuffers(currentSceneId);
  }

  function applyAtmosphereTargets(rampSec = 0.55) {
    if (!initialized || !isContextUsable()) return;
    const now = ctx.currentTime;
    const timeProf = TIME_PROFILES[currentTimeOfDay] || TIME_PROFILES.sunset;
    const palette = SCENE_PALETTES[currentSceneId] || SCENE_PALETTES['iparragirre-plaza'];
    const tau = Math.max(0.05, rampSec * 0.35);

    if (tapeAirFilter) {
      tapeAirFilter.frequency.cancelScheduledValues(now);
      tapeAirFilter.frequency.setTargetAtTime(timeProf.airCutoffHz, now, tau);
    }

    if (reverbSend && engineVerbMasterGain) {
      const targetVerb = enabled ? timeProf.reverbMult : 0.0;
      engineVerbMasterGain.gain.cancelScheduledValues(now);
      engineVerbMasterGain.gain.setTargetAtTime(targetVerb, now, tau);

      if (guitarVerbTap) {
        guitarVerbTap.gain.setTargetAtTime(0.14 * palette.reverbSendBias, now, tau);
      }
      if (txistuVerbTap) {
        txistuVerbTap.gain.setTargetAtTime(0.56 * palette.reverbSendBias, now, tau);
      }
      if (padVerbTap) {
        padVerbTap.gain.setTargetAtTime(0.34 * palette.reverbSendBias, now, tau);
      }
    }
  }

  // ==========================================================================
  // Instrument 1: Physical Karplus-Strong Guitar Voice + Finger Slide
  // ==========================================================================
  function scheduleFingerSlide(atTime, bassMidi, prevBassMidi, slotIdx) {
    if (!localPinkBuffer || !slots[slotIdx] || disposed) return;
    const jump = Math.abs(bassMidi - prevBassMidi);
    const upward = bassMidi > prevBassMidi;

    const dur = 0.068 + Math.min(0.045, jump * 0.004);
    const startFreq = upward ? 2150 : 3250;
    const endFreq = upward ? 3150 : 2100;

    const src = ctx.createBufferSource();
    src.buffer = localPinkBuffer;
    src.loop = true;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(startFreq, atTime);
    bp.frequency.exponentialRampToValueAtTime(endFreq, atTime + dur);
    bp.Q.value = 7.8;

    // Soft -26 dB realistic wound-string nylon friction gain
    const gain = ctx.createGain();
    const peak = 0.044;
    gain.gain.setValueAtTime(0.0001, atTime);
    gain.gain.linearRampToValueAtTime(peak, atTime + 0.014);
    gain.gain.exponentialRampToValueAtTime(0.0001, atTime + dur);

    src.connect(bp);
    bp.connect(gain);
    gain.connect(slots[slotIdx].guitar);

    const offset = Math.random() * Math.max(0.05, localPinkBuffer.duration - 0.2);
    registerSource(src, [bp, gain]);
    src.start(atTime, offset);
    src.stop(atTime + dur + 0.02);
  }

  function scheduleGuitarNote(atTime, midi, velTier, gainScale, isHarmonic, slotIdx) {
    const slot = slots[slotIdx];
    if (!slot || disposed || !ctx) return;

    const tierKey = isHarmonic ? 'harm' : velTier;
    const buf = getOrCreateStringBuffer(midi, tierKey);
    if (!buf) return;

    const src = ctx.createBufferSource();
    src.buffer = buf;

    // Subtle organic fingertip pressure variance (±1.8 cents) + hard-attack pitch droop
    const microDetuneRatio = Math.pow(2, ((Math.random() - 0.5) * 3.4) / 1200);
    if (!isHarmonic && velTier === 2) {
      const droopCents = 8 + Math.random() * 6;
      src.playbackRate.setValueAtTime(microDetuneRatio * Math.pow(2, droopCents / 1200), atTime);
      src.playbackRate.exponentialRampToValueAtTime(microDetuneRatio, atTime + 0.075);
    } else if (!isHarmonic && velTier === 1) {
      const droopCents = 2 + Math.random() * 2.5;
      src.playbackRate.setValueAtTime(microDetuneRatio * Math.pow(2, droopCents / 1200), atTime);
      src.playbackRate.exponentialRampToValueAtTime(microDetuneRatio, atTime + 0.052);
    } else {
      src.playbackRate.setValueAtTime(microDetuneRatio, atTime);
    }

    // Brightness shaping based on time-of-day & register
    const timeProf = TIME_PROFILES[currentTimeOfDay] || TIME_PROFILES.sunset;
    const toneFilter = ctx.createBiquadFilter();
    toneFilter.type = 'lowpass';
    const baseCut = isHarmonic ? 5600 : midi <= 55 ? 2150 : 3850;
    toneFilter.frequency.setValueAtTime(baseCut * timeProf.brightness, atTime);
    toneFilter.Q.value = 0.65;

    const noteGain = ctx.createGain();
    const isBass = midi <= 55;
    const baseAmp = isHarmonic ? 0.34 : isBass ? 0.42 : 0.32;
    noteGain.gain.setValueAtTime(Math.max(0.01, baseAmp * gainScale * timeProf.guitarGainMult), atTime);

    src.connect(toneFilter);
    toneFilter.connect(noteGain);
    noteGain.connect(slot.guitar);

    registerSource(src, [toneFilter, noteGain]);
    src.start(atTime);
  }

  // ==========================================================================
  // Instrument 2: Expressive Wooden Basque Txistu / Pastoral Flute
  // ==========================================================================
  function scheduleTxistuNote(atTime, midi, durationSec, gainLevel, isPhraseStart, hasTurn, slotIdx) {
    const slot = slots[slotIdx];
    if (!slot || disposed || !ctx || gainLevel <= 0.001) return;

    const freq = midiToFreq(midi);
    const dur = Math.max(0.32, durationSec);

    // Master note envelope + cylindrical-bore resonant sculpture
    const envGain = ctx.createGain();
    const attEnd = atTime + 0.082;
    const susEnd = atTime + Math.max(0.11, dur * 0.62);
    envGain.gain.setValueAtTime(0.0001, atTime);
    envGain.gain.linearRampToValueAtTime(gainLevel, attEnd);
    envGain.gain.linearRampToValueAtTime(gainLevel * 0.86, susEnd);
    envGain.gain.exponentialRampToValueAtTime(0.0001, atTime + dur);

    const boreLP = ctx.createBiquadFilter();
    boreLP.type = 'lowpass';
    boreLP.frequency.setValueAtTime(Math.min(4100, freq * 3.5), atTime);
    boreLP.Q.value = 0.7;

    const formant1 = ctx.createBiquadFilter();
    formant1.type = 'peaking';
    formant1.frequency.setValueAtTime(780, atTime);
    formant1.Q.value = 1.8;
    formant1.gain.value = 3.2;

    const formant2 = ctx.createBiquadFilter();
    formant2.type = 'peaking';
    formant2.frequency.setValueAtTime(1680, atTime);
    formant2.Q.value = 2.1;
    formant2.gain.value = 2.4;

    boreLP.connect(formant1);
    formant1.connect(formant2);
    formant2.connect(envGain);
    envGain.connect(slot.txistu);

    // Harmonic partials: fundamental + 2nd + 3rd cylindrical-bore woodwind harmonics
    const osc1 = ctx.createOscillator();
    osc1.type = 'sine';
    const osc1Gain = ctx.createGain();
    osc1Gain.gain.value = 0.78;

    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    const osc2Gain = ctx.createGain();
    osc2Gain.gain.value = 0.25;

    const osc3 = ctx.createOscillator();
    osc3.type = 'sine';
    const osc3Gain = ctx.createGain();
    osc3Gain.gain.value = 0.11;

    // Pitch trajectory: phrase scoop or Basque grace-note turn
    const pitchDrift = 1 + (Math.random() - 0.5) * 0.0018;
    const centerFreq = freq * pitchDrift;

    if (hasTurn && dur >= 0.55) {
      const upper = centerFreq * 1.12246; // major 2nd grace flick
      osc1.frequency.setValueAtTime(centerFreq, atTime);
      osc1.frequency.linearRampToValueAtTime(upper, atTime + 0.025);
      osc1.frequency.exponentialRampToValueAtTime(centerFreq, atTime + 0.072);

      osc2.frequency.setValueAtTime(centerFreq * 2, atTime);
      osc2.frequency.linearRampToValueAtTime(upper * 2, atTime + 0.025);
      osc2.frequency.exponentialRampToValueAtTime(centerFreq * 2, atTime + 0.072);

      osc3.frequency.setValueAtTime(centerFreq * 3, atTime);
      osc3.frequency.linearRampToValueAtTime(upper * 3, atTime + 0.025);
      osc3.frequency.exponentialRampToValueAtTime(centerFreq * 3, atTime + 0.072);
    } else if (isPhraseStart || dur >= 0.85) {
      const scoopStart = centerFreq * 0.986; // ~24 cents flat scoop into phrase
      osc1.frequency.setValueAtTime(scoopStart, atTime);
      osc1.frequency.exponentialRampToValueAtTime(centerFreq, atTime + 0.088);

      osc2.frequency.setValueAtTime(scoopStart * 2, atTime);
      osc2.frequency.exponentialRampToValueAtTime(centerFreq * 2, atTime + 0.088);

      osc3.frequency.setValueAtTime(scoopStart * 3, atTime);
      osc3.frequency.exponentialRampToValueAtTime(centerFreq * 3, atTime + 0.088);
    } else {
      osc1.frequency.setValueAtTime(centerFreq, atTime);
      osc2.frequency.setValueAtTime(centerFreq * 2, atTime);
      osc3.frequency.setValueAtTime(centerFreq * 3, atTime);
    }

    osc1.connect(osc1Gain);
    osc1Gain.connect(boreLP);
    osc2.connect(osc2Gain);
    osc2Gain.connect(boreLP);
    osc3.connect(osc3Gain);
    osc3Gain.connect(boreLP);

    // Expressive organic human vibrato (4.8 - 5.5 Hz) with ~210ms delayed onset
    const vibOsc = ctx.createOscillator();
    vibOsc.type = 'sine';
    vibOsc.frequency.value = 4.8 + Math.random() * 0.7;

    const vibDepth = ctx.createGain();
    vibDepth.gain.setValueAtTime(0.0001, atTime);
    const vibOnset = atTime + 0.21;
    const vibPeakAt = Math.min(atTime + dur * 0.78, vibOnset + 0.25);
    if (dur > 0.31 && vibPeakAt > vibOnset + 0.02) {
      vibDepth.gain.setValueAtTime(0.0001, vibOnset);
      vibDepth.gain.linearRampToValueAtTime(14.5, vibPeakAt);
    }
    vibOsc.connect(vibDepth);
    vibDepth.connect(osc1.detune);
    vibDepth.connect(osc2.detune);
    vibDepth.connect(osc3.detune);

    const extraToneNodes = [osc1Gain, osc2Gain, osc3Gain, vibDepth, boreLP, formant1, formant2, envGain];

    // Breathy wooden jet-edge chiff transient at note onset
    if (localWhiteBuffer) {
      const chiffSrc = ctx.createBufferSource();
      chiffSrc.buffer = localWhiteBuffer;
      chiffSrc.loop = true;

      const chiffBp = ctx.createBiquadFilter();
      chiffBp.type = 'bandpass';
      chiffBp.frequency.setValueAtTime(Math.min(4800, freq * 2.15), atTime);
      chiffBp.Q.value = 4.2;

      const chiffGain = ctx.createGain();
      chiffGain.gain.setValueAtTime(0.0001, atTime);
      chiffGain.gain.linearRampToValueAtTime(gainLevel * 0.32, atTime + 0.011);
      chiffGain.gain.exponentialRampToValueAtTime(0.0001, atTime + 0.068);

      chiffSrc.connect(chiffBp);
      chiffBp.connect(chiffGain);
      chiffGain.connect(slot.txistu);

      const offset = Math.random() * Math.max(0.05, localWhiteBuffer.duration - 0.15);
      registerSource(chiffSrc, [chiffBp, chiffGain]);
      chiffSrc.start(atTime, offset);
      chiffSrc.stop(atTime + 0.08);
    }

    // Warm pitch-tracked air-stream breath bed mixed subtly underneath
    if (localPinkBuffer) {
      const breathSrc = ctx.createBufferSource();
      breathSrc.buffer = localPinkBuffer;
      breathSrc.loop = true;

      const breathBp = ctx.createBiquadFilter();
      breathBp.type = 'bandpass';
      breathBp.frequency.setValueAtTime(Math.min(3500, freq * 1.45), atTime);
      breathBp.Q.value = 3.6;

      const breathGain = ctx.createGain();
      const bAttEnd = atTime + 0.09;
      const bSusEnd = atTime + Math.max(0.11, dur * 0.58);
      breathGain.gain.setValueAtTime(0.0001, atTime);
      breathGain.gain.linearRampToValueAtTime(gainLevel * 0.145, bAttEnd);
      breathGain.gain.linearRampToValueAtTime(gainLevel * 0.11, bSusEnd);
      breathGain.gain.exponentialRampToValueAtTime(0.0001, atTime + Math.max(0.14, dur * 0.96));

      breathSrc.connect(breathBp);
      breathBp.connect(breathGain);
      breathGain.connect(slot.txistu);

      const offset = Math.random() * Math.max(0.05, localPinkBuffer.duration - 0.25);
      registerSource(breathSrc, [breathBp, breathGain]);
      breathSrc.start(atTime, offset);
      breathSrc.stop(atTime + dur + 0.02);
    }

    registerSource(osc1, extraToneNodes);
    registerSource(osc2);
    registerSource(osc3);
    registerSource(vibOsc);

    const stopAt = atTime + dur + 0.04;
    osc1.start(atTime);
    osc2.start(atTime);
    osc3.start(atTime);
    vibOsc.start(atTime);

    osc1.stop(stopAt);
    osc2.stop(stopAt);
    osc3.stop(stopAt);
    vibOsc.stop(stopAt);
  }

  // ==========================================================================
  // Instrument 3: Warm Bowed Cello / Subtle Trikitixa Bellows Pad
  // ==========================================================================
  function schedulePadVoice(atTime, midi, durationSec, peakGain, character, slotIdx) {
    const slot = slots[slotIdx];
    if (!slot || disposed || !ctx || peakGain <= 0.001) return;

    const freq = midiToFreq(midi);
    const dur = Math.max(0.85, durationSec);

    const oscA = ctx.createOscillator();
    oscA.type = 'sawtooth';
    oscA.frequency.setValueAtTime(freq, atTime);
    const oscAGain = ctx.createGain();
    oscAGain.gain.value = character === 'bellows' ? 0.34 : 0.42;

    const oscB = ctx.createOscillator();
    oscB.type = 'triangle';
    oscB.frequency.setValueAtTime(freq * 1.0018, atTime); // +3.1 cents organic warmth
    const oscBGain = ctx.createGain();
    oscBGain.gain.value = 0.58;

    const preLP = ctx.createBiquadFilter();
    preLP.type = 'lowpass';
    preLP.frequency.setValueAtTime(character === 'bellows' ? 1950 : 1650, atTime);
    preLP.Q.value = 0.65;

    // 3 warm wooden chest / bellows formants (230 Hz, 520 Hz, 1.2 kHz)
    const f230 = ctx.createBiquadFilter();
    f230.type = 'bandpass';
    f230.frequency.value = 230;
    f230.Q.value = 2.0;
    const f230Gain = ctx.createGain();
    f230Gain.gain.value = 0.56;

    const f520 = ctx.createBiquadFilter();
    f520.type = 'bandpass';
    f520.frequency.value = 520;
    f520.Q.value = 2.2;
    const f520Gain = ctx.createGain();
    f520Gain.gain.value = character === 'bellows' ? 0.48 : 0.4;

    const f1200 = ctx.createBiquadFilter();
    f1200.type = 'bandpass';
    f1200.frequency.value = 1200;
    f1200.Q.value = 2.6;
    const f1200Gain = ctx.createGain();
    f1200Gain.gain.value = character === 'bellows' ? 0.25 : 0.14;

    // Subtle sub-chest continuity so low cello notes keep full weight
    const subLP = ctx.createBiquadFilter();
    subLP.type = 'lowpass';
    subLP.frequency.value = 340;
    const subGain = ctx.createGain();
    subGain.gain.value = character === 'bellows' ? 0.16 : 0.34;

    const swellGain = ctx.createGain();
    const att = Math.min(dur * 0.38, 0.55);
    const relStart = atTime + Math.max(att + 0.05, dur * 0.56);
    swellGain.gain.setValueAtTime(0.0001, atTime);
    swellGain.gain.linearRampToValueAtTime(peakGain, atTime + att);
    swellGain.gain.linearRampToValueAtTime(peakGain * 0.88, relStart);
    swellGain.gain.exponentialRampToValueAtTime(0.0001, atTime + dur);

    // Slow LFO vibrato
    const vibOsc = ctx.createOscillator();
    vibOsc.type = 'sine';
    vibOsc.frequency.value = 4.2 + Math.random() * 0.5;
    const vibDepth = ctx.createGain();
    vibDepth.gain.value = character === 'bellows' ? 4.5 : 7.5;
    vibOsc.connect(vibDepth);
    vibDepth.connect(oscA.detune);
    vibDepth.connect(oscB.detune);

    oscA.connect(oscAGain);
    oscAGain.connect(preLP);
    oscB.connect(oscBGain);
    oscBGain.connect(preLP);

    preLP.connect(f230);
    f230.connect(f230Gain);
    f230Gain.connect(swellGain);

    preLP.connect(f520);
    f520.connect(f520Gain);
    f520Gain.connect(swellGain);

    preLP.connect(f1200);
    f1200.connect(f1200Gain);
    f1200Gain.connect(swellGain);

    preLP.connect(subLP);
    subLP.connect(subGain);
    subGain.connect(swellGain);

    swellGain.connect(slot.pad);

    const extraPadNodes = [
      oscAGain, oscBGain, preLP,
      f230, f230Gain, f520, f520Gain, f1200, f1200Gain, subLP, subGain,
      swellGain, vibDepth,
    ];

    registerSource(oscA, extraPadNodes);
    registerSource(oscB);
    registerSource(vibOsc);

    const stopAt = atTime + dur + 0.04;
    oscA.start(atTime);
    oscB.start(atTime);
    vibOsc.start(atTime);

    oscA.stop(stopAt);
    oscB.stop(stopAt);
    vibOsc.stop(stopAt);
  }

  // ==========================================================================
  // Expressive Basque Performance Sequencer (Rubato, Rolls, Swells, Breaths)
  // ==========================================================================
  function advanceMusicalStep() {
    if (!isContextUsable() || !started || !enabled) return;

    const palette = SCENE_PALETTES[currentSceneId] || SCENE_PALETTES['iparragirre-plaza'];
    const timeProf = TIME_PROFILES[currentTimeOfDay] || TIME_PROFILES.sunset;
    const stepsPerBar = palette.stepsPerBar;
    const barCount = palette.bars.length;
    const bar = palette.bars[barIndex];
    const stepEntry = bar[stepInBar];
    const slotIdx = activeSlotIdx;

    // 1) Expressive 4- & 8-bar phrase rubato + dynamic swell
    const phrase8Pos = ((barIndex % 8) + stepInBar / stepsPerBar) / 8;
    const phrase4Pos = ((barIndex % 4) + stepInBar / stepsPerBar) / 4;

    const swell4 = 0.78 + 0.24 * Math.sin(phrase4Pos * Math.PI);
    const swell8 = 0.88 + 0.14 * Math.sin(phrase8Pos * Math.PI);
    const stepWeight = palette.stepWeights[stepInBar] || 0.75;
    const dynamicLevel = swell4 * swell8 * stepWeight;

    // Rubato ebb & flow: ±14–32 ms offset around a safe 38 ms scheduling lookahead
    const rubatoOffset =
      0.038 +
      Math.sin(phrase8Pos * Math.PI * 2) * 0.022 +
      (Math.random() - 0.5) * 0.011;
    const eventTime = ctx.currentTime + Math.max(0.012, rubatoOffset);

    // 2) Schedule guitar voice(s) + chord-roll stagger + occasional finger slide
    if (stepEntry !== null && stepEntry !== undefined) {
      const tierFloat = Math.max(0, Math.min(2, dynamicLevel * 2.1 + timeProf.velBias));

      if (typeof stepEntry === 'number') {
        const velTier = tierFloat >= 1.45 ? 2 : tierFloat >= 0.7 ? 1 : 0;
        if (stepEntry <= 55 && stepInBar === 0) {
          if (
            Math.abs(stepEntry - lastBassMidi) >= 2 &&
            Math.random() < (Math.abs(stepEntry - lastBassMidi) >= 4 ? 0.52 : 0.28)
          ) {
            scheduleFingerSlide(Math.max(ctx.currentTime + 0.004, eventTime - 0.018), stepEntry, lastBassMidi, slotIdx);
          }
          lastBassMidi = stepEntry;
        }
        scheduleGuitarNote(eventTime, stepEntry, velTier, dynamicLevel, false, slotIdx);
      } else if (Array.isArray(stepEntry)) {
        const chordBass = stepEntry[0];
        if (typeof chordBass === 'number' && chordBass <= 55) {
          if (
            Math.abs(chordBass - lastBassMidi) >= 2 &&
            Math.random() < (Math.abs(chordBass - lastBassMidi) >= 4 ? 0.55 : 0.32)
          ) {
            scheduleFingerSlide(Math.max(ctx.currentTime + 0.004, eventTime - 0.018), chordBass, lastBassMidi, slotIdx);
          }
          lastBassMidi = chordBass;
        }

        // Natural 16–28 ms chord-roll stagger between simultaneous chord voices
        let rollTime = eventTime;
        for (let i = 0; i < stepEntry.length; i++) {
          const midi = stepEntry[i];
          const isLead = i === 0 || i === stepEntry.length - 1;
          const voiceTier = isLead
            ? (tierFloat >= 1.4 ? 2 : 1)
            : (tierFloat >= 1.1 ? 1 : 0);
          const voiceScale = dynamicLevel * (i === 0 ? 1.0 : i === stepEntry.length - 1 ? 0.96 : 0.78);
          scheduleGuitarNote(rollTime, midi, voiceTier, voiceScale, false, slotIdx);
          rollTime += 0.016 + Math.random() * 0.012;
        }
      } else if (typeof stepEntry === 'object' && stepEntry.midi !== undefined) {
        const velTier = stepEntry.harm ? 'harm' : (tierFloat >= 1.4 ? 2 : 1);
        scheduleGuitarNote(eventTime, stepEntry.midi, velTier, dynamicLevel, Boolean(stepEntry.harm), slotIdx);
      }
    }

    // 3) Schedule Txistu pastoral flute events (skipped during night nocturne)
    if (timeProf.txistuActiveProb > 0 && timeProf.txistuGain > 0) {
      const txList = palette.txistuEvents;
      for (let i = 0; i < txList.length; i++) {
        const ev = txList[i];
        if (ev[0] === barIndex && ev[1] === stepInBar) {
          // Slight verse-to-verse poetic variation
          const verseProb = verseCount % 2 === 1 ? timeProf.txistuActiveProb * 0.85 : timeProf.txistuActiveProb;
          if (Math.random() <= verseProb) {
            const txDur = ev[3] * timeProf.tempoMult;
            const txGain = timeProf.txistuGain * (0.86 + swell8 * 0.18);
            scheduleTxistuNote(eventTime + 0.012, ev[2], txDur, txGain, ev[4], ev[5], slotIdx);
          }
        }
      }
    }

    // 4) Schedule Warm Bowed Cello / Trikitixa Bellows Pad on day & sunset cadences
    if (timeProf.padGainMult > 0) {
      const padList = palette.padEvents;
      for (let i = 0; i < padList.length; i++) {
        const ev = padList[i];
        if (ev[0] === barIndex && ev[1] === stepInBar) {
          const padNotes = ev[2];
          const padDur = ev[3] * timeProf.tempoMult;
          const padGain = ev[4] * timeProf.padGainMult;
          for (let n = 0; n < padNotes.length; n++) {
            schedulePadVoice(
              eventTime + n * 0.035,
              padNotes[n],
              padDur,
              padGain / Math.sqrt(padNotes.length),
              palette.padCharacter,
              slotIdx
            );
          }
        }
      }
    }

    // 5) Advance step / bar & compute rubato duration + natural verse breath rests
    const isCadenceStep =
      (barIndex === palette.breathMidBar || barIndex === palette.breathEndBar) &&
      stepInBar >= stepsPerBar - 2;
    const tempoRubatoMult =
      1.0 -
      0.04 * Math.sin(phrase8Pos * Math.PI * 2) +
      (isCadenceStep ? 0.09 : 0);

    const stepDur = palette.baseStepDuration * timeProf.tempoMult * tempoRubatoMult;

    stepInBar++;
    if (stepInBar >= stepsPerBar) {
      stepInBar = 0;

      // Insert 0.5-1.5 bar breathing rests at midpoint & verse conclusion
      if (barIndex === palette.breathMidBar) {
        const breathBars = 0.5 + Math.random() * 0.3;
        pendingBreathSec = breathBars * stepsPerBar * palette.baseStepDuration * timeProf.tempoMult;
      } else if (barIndex === palette.breathEndBar) {
        const breathBars = 0.95 + Math.random() * 0.55;
        pendingBreathSec = breathBars * stepsPerBar * palette.baseStepDuration * timeProf.tempoMult;
      }

      barIndex++;
      if (barIndex >= barCount) {
        barIndex = 0;
        verseCount++;
      }
    }

    stepTimer = stepDur + pendingBreathSec;
    pendingBreathSec = 0;
  }

  // ==========================================================================
  // Public Lifecycle & Control API
  // ==========================================================================
  function start() {
    if (disposed) return;
    started = true;
    if (!isContextUsable()) return;
    initGraph();
    applyAtmosphereTargets(0.35);

    if (enabled && ctx.state === 'running') {
      stepTimer = 0.06;
    }
  }

  function setTimeOfDay(mode) {
    if (disposed || !VALID_TIME_MODES.has(mode) || mode === currentTimeOfDay) return;
    currentTimeOfDay = mode;
    applyAtmosphereTargets(0.85);
  }

  function setLocationPreset(sceneId) {
    if (disposed || !VALID_SCENES.has(sceneId) || sceneId === currentSceneId) return;
    currentSceneId = sceneId;
    barIndex = 0;
    stepInBar = 0;
    pendingBreathSec = 0;

    if (!initialized || !isContextUsable()) return;
    prewarmSceneBuffers(sceneId);

    const now = ctx.currentTime;
    const outgoingSlot = slots[activeSlotIdx];
    activeSlotIdx = 1 - activeSlotIdx;
    const incomingSlot = slots[activeSlotIdx];

    // Smooth A/B crossfade between scenes (prevents key clashes or abrupt cuts)
    if (outgoingSlot) {
      outgoingSlot.guitar.gain.cancelScheduledValues(now);
      outgoingSlot.txistu.gain.cancelScheduledValues(now);
      outgoingSlot.pad.gain.cancelScheduledValues(now);
      outgoingSlot.guitar.gain.setTargetAtTime(0.0001, now, 0.34);
      outgoingSlot.txistu.gain.setTargetAtTime(0.0001, now, 0.34);
      outgoingSlot.pad.gain.setTargetAtTime(0.0001, now, 0.34);
    }

    if (incomingSlot) {
      incomingSlot.guitar.gain.cancelScheduledValues(now);
      incomingSlot.txistu.gain.cancelScheduledValues(now);
      incomingSlot.pad.gain.cancelScheduledValues(now);

      incomingSlot.guitar.gain.setTargetAtTime(1.0, now + 0.04, 0.32);
      incomingSlot.txistu.gain.setTargetAtTime(1.0, now + 0.04, 0.32);
      incomingSlot.pad.gain.setTargetAtTime(1.0, now + 0.04, 0.32);
    }

    applyAtmosphereTargets(0.75);
    stepTimer = 0.24;
  }

  function setEnabled(nextEnabled) {
    if (disposed) return;
    const target = Boolean(nextEnabled);
    if (target === enabled) return;
    enabled = target;

    if (!initialized || !isContextUsable()) return;
    const now = ctx.currentTime;
    const timeProf = TIME_PROFILES[currentTimeOfDay] || TIME_PROFILES.sunset;

    if (engineMasterGain) {
      engineMasterGain.gain.cancelScheduledValues(now);
      engineMasterGain.gain.setTargetAtTime(enabled ? 1.0 : 0.0, now, 0.16);
    }

    if (engineVerbMasterGain) {
      engineVerbMasterGain.gain.cancelScheduledValues(now);
      engineVerbMasterGain.gain.setTargetAtTime(enabled ? timeProf.reverbMult : 0.0, now, 0.16);
    }

    if (enabled && started && stepTimer > 0.22) {
      stepTimer = 0.18;
    }
  }

  function update(dt) {
    if (disposed || !started || !enabled || !ctx || ctx.state !== 'running') return;
    if (!initialized) {
      initGraph();
      applyAtmosphereTargets(0.35);
    }

    const clampedDt = Number.isFinite(dt) && dt > 0 ? (dt > 0.1 ? 0.1 : dt) : 0;
    if (clampedDt === 0) return;

    stepTimer -= clampedDt;
    if (stepTimer <= 0) {
      advanceMusicalStep();
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    started = false;
    enabled = false;

    for (const src of activeSources) {
      try {
        src.onended = null;
        src.stop();
        src.disconnect();
      } catch {
        // Ignore already stopped/disconnected sources
      }
    }
    activeSources.clear();

    const staticNodes = [
      guitarPreBus, guitarDryFilter, guitarDryGain, guitarConvolver, guitarWetGain, guitarBusGain,
      txistuBusGain, padBusGain,
      tapeSumGain, tapeShaper, tapeDcBlocker, tapeAirFilter, engineMasterGain,
      guitarVerbTap, txistuVerbTap, padVerbTap, engineVerbSum, engineVerbMasterGain,
    ];
    for (let i = 0; i < slots.length; i++) {
      if (slots[i]) {
        staticNodes.push(slots[i].guitar, slots[i].txistu, slots[i].pad);
        slots[i] = null;
      }
    }
    for (let i = 0; i < staticNodes.length; i++) {
      const node = staticNodes[i];
      if (!node) continue;
      try {
        node.disconnect();
      } catch {
        // Ignore
      }
    }

    guitarPreBus = guitarDryFilter = guitarDryGain = guitarConvolver = guitarWetGain = guitarBusGain = null;
    txistuBusGain = padBusGain = null;
    tapeSumGain = tapeShaper = tapeDcBlocker = tapeAirFilter = engineMasterGain = null;
    guitarVerbTap = txistuVerbTap = padVerbTap = engineVerbSum = engineVerbMasterGain = null;

    stringBufferCache.clear();
    guitarBodyIRBuffer = null;
    localPinkBuffer = null;
    localWhiteBuffer = null;
  }

  return {
    start,
    setTimeOfDay,
    setLocationPreset,
    setEnabled,
    update,
    dispose,
  };
}
