// Procedural Web Audio API synthesizer for "Urretxu — Pausoz Pauso 3D".
// Orchestrates:
// - Tailored per-scene stereo Convolution Reverb IRs (crossfaded click-free on scene switch)
// - Physically modeled acoustic music via acousticMusicEngine.js
// - Hyperrealistic pre-baked foley, bioacoustics, Minnaert water & bronze bells via hyperFoleyEngine.js
// - Scene-aware continuous atmosphere beds (breeze, foliage rustle, sirimiri rain, fountain, flag wind, FPV wind)

import { createAcousticMusicEngine } from './acousticMusicEngine.js';
import { createHyperFoleyEngine } from './hyperFoleyEngine.js';

const MASTER_VOLUME = 0.96;
const MUSIC_VOLUME = 0.54;
const AMBIENT_VOLUME = 0.44;
const SFX_VOLUME = 0.82;

const VALID_SCENES = new Set([
  'iparragirre-plaza',
  'pagoeta-plaza',
  'gernikako-arbola-plaza',
  'santa-barbara',
]);

const VALID_TIME_MODES = new Set(['day', 'sunset', 'night']);

// Tailored architectural / natural acoustic reverb signatures per Urretxu location
const REVERB_PRESETS = {
  'iparragirre-plaza': {
    durationSec: 1.55,
    decayRate: 3.45,
    airDecay: 1.9,
    wetReturn: 0.34,
    diffusionGain: 0.28,
    // San Martin church & Town Hall enclosed limestone courtyard slaps
    earlyTaps: [
      [0.014, 0.42, 0.24],
      [0.023, 0.36, 0.78],
      [0.032, 0.30, 0.34],
      [0.045, 0.24, 0.72],
      [0.060, 0.19, 0.28],
      [0.078, 0.15, 0.68],
      [0.098, 0.11, 0.42],
    ],
  },
  'pagoeta-plaza': {
    durationSec: 1.45,
    decayRate: 3.70,
    airDecay: 1.65,
    wetReturn: 0.30,
    diffusionGain: 0.25,
    // Wider open esplanade with Ikastola & Pagoeta church reflections
    earlyTaps: [
      [0.021, 0.34, 0.22],
      [0.029, 0.32, 0.76],
      [0.043, 0.26, 0.48],
      [0.058, 0.21, 0.80],
      [0.076, 0.16, 0.26],
      [0.096, 0.12, 0.64],
      [0.118, 0.08, 0.44],
    ],
  },
  'gernikako-arbola-plaza': {
    durationSec: 1.65,
    decayRate: 3.20,
    airDecay: 1.85,
    wetReturn: 0.36,
    diffusionGain: 0.28,
    // Semi-sheltered soportales arcade taps + delayed upper Labeaga retaining-wall slap
    earlyTaps: [
      [0.009, 0.44, 0.28],
      [0.016, 0.38, 0.66],
      [0.025, 0.30, 0.38],
      [0.042, 0.20, 0.70],
      [0.074, 0.22, 0.55],
      [0.108, 0.16, 0.45],
      [0.138, 0.10, 0.60],
    ],
  },
  'santa-barbara': {
    durationSec: 1.85,
    decayRate: 2.75,
    airDecay: 2.45,
    wetReturn: 0.38,
    diffusionGain: 0.22,
    // Open mountain pine valley: soft ermita porch bounce + sparse hillside echoes
    earlyTaps: [
      [0.018, 0.18, 0.46],
      [0.048, 0.12, 0.62],
      [0.142, 0.14, 0.28],
      [0.238, 0.10, 0.74],
      [0.345, 0.065, 0.42],
    ],
  },
};

const SCENE_AMBIENCE_CONFIG = {
  'iparragirre-plaza': {
    fountainGain: 0.34,
    fountainBodyFreq: 640,
    fountainSparkleFreq: 2450,
    breezeScale: 1.0,
    breezeQ: 0.70,
    foliageScale: 1.0,
    foliageFreq: 1650,
    flagGain: 0.045,
    rainCutoff: 1580,
  },
  'pagoeta-plaza': {
    fountainGain: 0.0,
    fountainBodyFreq: 640,
    fountainSparkleFreq: 2450,
    breezeScale: 1.15,
    breezeQ: 0.72,
    foliageScale: 1.05,
    foliageFreq: 1680,
    flagGain: 0.0,
    rainCutoff: 1620,
  },
  'gernikako-arbola-plaza': {
    fountainGain: 0.0,
    fountainBodyFreq: 640,
    fountainSparkleFreq: 2450,
    breezeScale: 0.94,
    breezeQ: 0.75,
    foliageScale: 0.85,
    foliageFreq: 1600,
    flagGain: 0.095,
    rainCutoff: 1540,
  },
  'santa-barbara': {
    fountainGain: 0.16,
    fountainBodyFreq: 780,
    fountainSparkleFreq: 2650,
    breezeScale: 1.48,
    breezeQ: 0.95,
    foliageScale: 1.65,
    foliageFreq: 1440,
    flagGain: 0.0,
    rainCutoff: 1340,
  },
};

function createRng(seed) {
  let state = (seed >>> 0) || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createPinkNoiseBuffer(ctx, durationSec) {
  const sampleRate = ctx.sampleRate || 48000;
  const length = Math.floor(sampleRate * durationSec);
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);

  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let b4 = 0;
  let b5 = 0;
  let b6 = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.96900 * b2 + white * 0.1538520;
    b3 = 0.86650 * b3 + white * 0.3104856;
    b4 = 0.55000 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.0168980;
    const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
    b6 = white * 0.115926;
    data[i] = Math.max(-1, Math.min(1, pink));
  }

  const seam = Math.min(512, Math.floor(length * 0.05));
  for (let i = 0; i < seam; i++) {
    const t = i / seam;
    const tailIdx = length - seam + i;
    const blended = data[i] * t + data[tailIdx] * (1 - t);
    data[i] = blended;
    data[tailIdx] = blended;
  }

  return buffer;
}

function createWhiteNoiseBuffer(ctx, durationSec) {
  const sampleRate = ctx.sampleRate || 48000;
  const length = Math.floor(sampleRate * durationSec);
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

/**
 * Generates a tailored stereo outdoor Convolution Reverb impulse response
 * matched to each Urretxu plaza's real stone/valley geometry.
 */
function createPlazaReverbBuffer(ctx, sceneId = 'iparragirre-plaza') {
  const preset = REVERB_PRESETS[sceneId] || REVERB_PRESETS['iparragirre-plaza'];
  const sr = ctx.sampleRate || 48000;
  const length = Math.floor(sr * preset.durationSec);
  const buffer = ctx.createBuffer(2, length, sr);
  const rng = createRng(sceneId.length * 9187 + Math.round(preset.durationSec * 1000));

  for (let ch = 0; ch < 2; ch++) {
    const out = buffer.getChannelData(ch);
    let lpState = 0;

    for (let i = 0; i < length; i++) {
      const t = i / sr;
      const env = Math.exp(-t * preset.decayRate) * (1.0 - Math.exp(-t * 65.0));
      const white = (rng() * 2 - 1) * env * preset.diffusionGain;
      const coeff = Math.max(0.05, 0.42 * Math.exp(-t * preset.airDecay));
      lpState += (white - lpState) * coeff;
      out[i] = lpState;
    }

    const taps = preset.earlyTaps;
    for (let k = 0; k < taps.length; k++) {
      const [tapSec, amp, pan] = taps[k];
      const idx = Math.floor(tapSec * sr);
      if (idx >= 0 && idx < length - 8) {
        const chGain = ch === 0 ? 1.0 - pan * 0.55 : 0.45 + pan * 0.55;
        const sign = (k + ch) % 2 === 0 ? 1 : -1;
        out[idx] += amp * chGain * sign;
        out[idx + 2] += amp * 0.42 * chGain * sign;
      }
    }
  }

  return buffer;
}

export function createSoundSynth() {
  let ctx = null;
  let masterGain = null;
  let musicGain = null;
  let ambientGain = null;
  let sfxGain = null;
  let reverbSend = null;
  let reverbConvolverA = null;
  let reverbConvolverB = null;
  let reverbReturnA = null;
  let reverbReturnB = null;
  let activeReverbSlot = 0;
  let convolverAConnected = false;
  let convolverBConnected = false;
  let reverbDisconnectTimer = null;
  let compressor = null;

  // Continuous weather & atmosphere beds
  let rainSource = null;
  let rainFilter = null;
  let rainLowFilter = null;
  let rainBodyTrim = null;
  let rainGain = null;
  let rainDropTimer = 0.15;

  let breezeSource = null;
  let breezeFilter = null;
  let breezeLfo = null;
  let breezeLfoGain = null;
  let breezeGain = null;

  let foliageSource = null;
  let foliageFilter = null;
  let foliageGain = null;

  // Continuous FPV drone air-rush nodes (modulated by drone velocity, 0 during gameplay)
  let droneWindSource = null;
  let droneWindFilter = null;
  let droneSubFilter = null;
  let droneSubTrim = null;
  let droneWindGain = null;

  // Continuous 3D spatial fountain water stream nodes
  let fountainSource = null;
  let fountainBodyFilter = null;
  let fountainSparkleFilter = null;
  let fountainSparkleTrim = null;
  let fountainLfo = null;
  let fountainLfoGain = null;
  let fountainGain = null;
  let fountainDropTimer = 0.45;
  let fountainOutputNode = null;

  // Optional 3D spatial flag wind-flutter bed (Ikurrina mast / Town Hall flags)
  let flagSource = null;
  let flagFilter = null;
  let flagFlutterLfo = null;
  let flagFlutterGain = null;
  let flagGustLfo = null;
  let flagGustDepth = null;
  let flagGustStage = null;
  let flagGain = null;
  let flagOutputNode = null;

  // Optional 3D tree panner outputs (attached by spatialAudio.js)
  let treeOutputs = [];

  // Pre-allocated noise & IR buffers
  let pinkNoiseBuffer = null;
  let whiteNoiseBuffer = null;
  const reverbBufferCache = new Map();

  // Delegated hyperrealistic engines
  let musicEngine = null;
  let foleyEngine = null;

  let unlocked = false;
  let musicStarted = false;
  let pendingUnlock = null;
  let disposed = false;
  let muted = false;
  let musicEnabled = true;
  let ambientEnabled = true;

  let activeSceneId = 'iparragirre-plaza';
  let currentTimeOfDay = 'sunset'; // 'day' | 'sunset' | 'night'
  let currentWeather = 'clear'; // 'clear' | 'sirimiri' | 'snow' | 'fog'

  // Scalar timers for zero-allocation update(dt)
  let birdTimer = 1.4;
  let cricketTimer = 0.7;
  let owlTimer = 11.0;

  function isRainWeather(weather) {
    return weather === 'sirimiri' || weather === 'rain';
  }

  function isSnowWeather(weather) {
    return weather === 'snow';
  }

  function getDefaultSurface() {
    return activeSceneId === 'santa-barbara' ? 'grass' : 'stone';
  }

  function getRandomTreeDest() {
    if (treeOutputs.length > 0) {
      return treeOutputs[Math.floor(Math.random() * treeOutputs.length)];
    }
    return ambientGain;
  }

  function getOrCreateReverbBuffer(sceneId) {
    const key = VALID_SCENES.has(sceneId) ? sceneId : 'iparragirre-plaza';
    if (reverbBufferCache.has(key)) {
      return reverbBufferCache.get(key);
    }
    const buf = createPlazaReverbBuffer(ctx, key);
    reverbBufferCache.set(key, buf);
    return buf;
  }

  function rampGain(gainNode, target, timeConstant = 0.15) {
    if (!ctx || !gainNode || ctx.state === 'closed') return;
    const now = ctx.currentTime;
    const safeTarget = Number.isFinite(target) ? target : 0;
    gainNode.gain.cancelScheduledValues(now);
    if (ctx.state === 'running') {
      gainNode.gain.setTargetAtTime(safeTarget, now, timeConstant);
    } else {
      gainNode.gain.value = safeTarget;
    }
  }

  function setFilterParam(param, target, timeConstant = 0.4) {
    if (!ctx || !param || ctx.state === 'closed') return;
    const sr = ctx.sampleRate || 48000;
    const safeTarget = Math.max(20, Math.min(sr * 0.44, Number.isFinite(target) ? target : 400));
    if (ctx.state === 'running') {
      param.setTargetAtTime(safeTarget, ctx.currentTime, timeConstant);
    } else {
      param.value = safeTarget;
    }
  }

  function applyAtmosphereAndLocationBeds() {
    if (disposed || !ctx) return;

    const sceneCfg = SCENE_AMBIENCE_CONFIG[activeSceneId] || SCENE_AMBIENCE_CONFIG['iparragirre-plaza'];
    const reverbPreset = REVERB_PRESETS[activeSceneId] || REVERB_PRESETS['iparragirre-plaza'];
    const raining = isRainWeather(currentWeather);
    const snowing = isSnowWeather(currentWeather);
    const foggy = currentWeather === 'fog';

    // 1. Sirimiri rain bed
    if (rainGain && rainFilter) {
      rampGain(rainGain, raining ? 0.38 : 0, 0.55);
      const targetCutoff = currentTimeOfDay === 'night'
        ? Math.min(1150, sceneCfg.rainCutoff)
        : sceneCfg.rainCutoff;
      setFilterParam(rainFilter.frequency, targetCutoff, 0.5);
    }

    // 2. Breeze bed (mountain wind noticeably fuller in Santa Barbara)
    if (breezeGain && breezeFilter) {
      const baseBreeze = snowing
        ? 0.22
        : raining
          ? 0.18
          : foggy
            ? 0.08
            : currentTimeOfDay === 'night'
              ? 0.10
              : 0.14;
      rampGain(breezeGain, baseBreeze * sceneCfg.breezeScale, 0.65);
      const targetFreq = (snowing ? 260 : currentTimeOfDay === 'night' ? 280 : 360) *
        (activeSceneId === 'santa-barbara' ? 1.08 : 1.0);
      setFilterParam(breezeFilter.frequency, targetFreq, 0.6);
      breezeFilter.Q.value = sceneCfg.breezeQ;
    }

    // 3. Tree canopy foliage rustle
    if (foliageGain && foliageFilter) {
      const baseFoliage = raining
        ? 0.075
        : snowing
          ? 0.028
          : foggy
            ? 0.020
            : currentTimeOfDay === 'night'
              ? 0.026
              : 0.045;
      rampGain(foliageGain, baseFoliage * sceneCfg.foliageScale, 0.65);
      setFilterParam(foliageFilter.frequency, sceneCfg.foliageFreq, 0.6);
    }

    // 4. Fountain water stream (ON in Iparragirre, gentle in Santa Barbara, OFF in Pagoeta & Gernikako)
    if (fountainGain && fountainBodyFilter && fountainSparkleFilter) {
      rampGain(fountainGain, sceneCfg.fountainGain, 0.28);
      setFilterParam(fountainBodyFilter.frequency, sceneCfg.fountainBodyFreq, 0.45);
      setFilterParam(fountainSparkleFilter.frequency, sceneCfg.fountainSparkleFreq, 0.45);
    }

    // 5. Optional Ikurrina / Town Hall flag wind flutter
    if (flagGain) {
      const weatherWindBoost = raining || snowing ? 1.55 : foggy ? 0.55 : 1.0;
      const targetFlag = flagOutputNode ? sceneCfg.flagGain * weatherWindBoost : 0;
      rampGain(flagGain, targetFlag, 0.35);
    }

    // 6. Active reverb wet return balance
    const activeReturn = activeReverbSlot === 0 ? reverbReturnA : reverbReturnB;
    if (activeReturn) {
      rampGain(activeReturn, reverbPreset.wetReturn, 0.25);
    }
  }

  function initGraph() {
    if (ctx || disposed) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    ctx = new AudioCtx();

    compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -13;
    compressor.knee.value = 18;
    compressor.ratio.value = 3.5;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.22;
    compressor.connect(ctx.destination);

    masterGain = ctx.createGain();
    masterGain.gain.value = muted ? 0 : MASTER_VOLUME;
    masterGain.connect(compressor);

    // Dual crossfading Convolution Reverb bus (only active slot stays connected in steady state)
    const initialPreset = REVERB_PRESETS[activeSceneId] || REVERB_PRESETS['iparragirre-plaza'];
    const initialIR = getOrCreateReverbBuffer(activeSceneId);

    reverbSend = ctx.createGain();
    reverbSend.gain.value = 1.0;

    reverbConvolverA = ctx.createConvolver();
    reverbConvolverA.buffer = initialIR;
    reverbReturnA = ctx.createGain();
    reverbReturnA.gain.value = initialPreset.wetReturn;
    reverbSend.connect(reverbConvolverA);
    convolverAConnected = true;
    reverbConvolverA.connect(reverbReturnA);
    reverbReturnA.connect(masterGain);

    reverbConvolverB = ctx.createConvolver();
    reverbReturnB = ctx.createGain();
    reverbReturnB.gain.value = 0;
    convolverBConnected = false;
    reverbConvolverB.connect(reverbReturnB);
    reverbReturnB.connect(masterGain);
    activeReverbSlot = 0;

    // Music bus (acousticMusicEngine already sends tailored guitar/txistu/pad reverb taps to reverbSend)
    musicGain = ctx.createGain();
    musicGain.gain.value = musicEnabled ? MUSIC_VOLUME : 0;
    musicGain.connect(masterGain);

    ambientGain = ctx.createGain();
    ambientGain.gain.value = ambientEnabled ? AMBIENT_VOLUME : 0;
    ambientGain.connect(masterGain);

    sfxGain = ctx.createGain();
    sfxGain.gain.value = SFX_VOLUME;
    sfxGain.connect(masterGain);
    const sfxVerbTap = ctx.createGain();
    sfxVerbTap.gain.value = 0.20;
    sfxGain.connect(sfxVerbTap);
    sfxVerbTap.connect(reverbSend);

    pinkNoiseBuffer = createPinkNoiseBuffer(ctx, 4.5);
    whiteNoiseBuffer = createWhiteNoiseBuffer(ctx, 1.6);

    // 1. Continuous plaza/mountain breeze bed
    breezeSource = ctx.createBufferSource();
    breezeSource.buffer = pinkNoiseBuffer;
    breezeSource.loop = true;

    breezeFilter = ctx.createBiquadFilter();
    breezeFilter.type = 'lowpass';
    breezeFilter.frequency.value = 340;
    breezeFilter.Q.value = 0.7;

    breezeLfo = ctx.createOscillator();
    breezeLfo.type = 'sine';
    breezeLfo.frequency.value = 0.11;
    breezeLfoGain = ctx.createGain();
    breezeLfoGain.gain.value = 115;
    breezeLfo.connect(breezeLfoGain);
    breezeLfoGain.connect(breezeFilter.frequency);

    breezeGain = ctx.createGain();
    breezeGain.gain.value = 0.14;

    breezeSource.connect(breezeFilter);
    breezeFilter.connect(breezeGain);
    breezeGain.connect(ambientGain);
    breezeSource.start();
    breezeLfo.start();

    // 2. Subtle high-canopy tree foliage rustle (routed into tree panners when attached)
    foliageSource = ctx.createBufferSource();
    foliageSource.buffer = pinkNoiseBuffer;
    foliageSource.loop = true;
    foliageFilter = ctx.createBiquadFilter();
    foliageFilter.type = 'bandpass';
    foliageFilter.frequency.value = 1650;
    foliageFilter.Q.value = 1.25;
    foliageGain = ctx.createGain();
    foliageGain.gain.value = 0.042;
    foliageSource.connect(foliageFilter);
    foliageFilter.connect(foliageGain);
    if (treeOutputs.length > 0) {
      for (let i = 0; i < treeOutputs.length; i++) {
        foliageGain.connect(treeOutputs[i]);
      }
    } else {
      foliageGain.connect(ambientGain);
    }
    foliageSource.start(0, 1.4);

    // 3. Multi-band sirimiri rain bed
    rainSource = ctx.createBufferSource();
    rainSource.buffer = pinkNoiseBuffer;
    rainSource.loop = true;

    rainFilter = ctx.createBiquadFilter();
    rainFilter.type = 'bandpass';
    rainFilter.frequency.value = 1550;
    rainFilter.Q.value = 0.55;

    rainLowFilter = ctx.createBiquadFilter();
    rainLowFilter.type = 'lowpass';
    rainLowFilter.frequency.value = 520;

    rainGain = ctx.createGain();
    rainGain.gain.value = isRainWeather(currentWeather) ? 0.36 : 0;

    rainSource.connect(rainFilter);
    rainFilter.connect(rainGain);
    rainBodyTrim = ctx.createGain();
    rainBodyTrim.gain.value = 0.42;
    rainSource.connect(rainLowFilter);
    rainLowFilter.connect(rainBodyTrim);
    rainBodyTrim.connect(rainGain);
    rainGain.connect(ambientGain);
    rainSource.start(0, 0.7);

    // 4. Layered FPV drone air-rush
    droneWindSource = ctx.createBufferSource();
    droneWindSource.buffer = pinkNoiseBuffer;
    droneWindSource.loop = true;

    droneWindFilter = ctx.createBiquadFilter();
    droneWindFilter.type = 'bandpass';
    droneWindFilter.frequency.value = 340;
    droneWindFilter.Q.value = 0.75;

    droneSubFilter = ctx.createBiquadFilter();
    droneSubFilter.type = 'lowpass';
    droneSubFilter.frequency.value = 155;

    droneWindGain = ctx.createGain();
    droneWindGain.gain.value = 0;

    droneWindSource.connect(droneWindFilter);
    droneWindFilter.connect(droneWindGain);
    droneSubTrim = ctx.createGain();
    droneSubTrim.gain.value = 0.78;
    droneWindSource.connect(droneSubFilter);
    droneSubFilter.connect(droneSubTrim);
    droneSubTrim.connect(droneWindGain);
    droneWindGain.connect(sfxGain);
    droneWindSource.start();

    // 5. Continuous 3D spatial Fountain water stream (on in Iparragirre & Santa Barbara, 0 in Pagoeta & Gernikako)
    fountainSource = ctx.createBufferSource();
    fountainSource.buffer = pinkNoiseBuffer;
    fountainSource.loop = true;

    fountainBodyFilter = ctx.createBiquadFilter();
    fountainBodyFilter.type = 'bandpass';
    fountainBodyFilter.frequency.value = 640;
    fountainBodyFilter.Q.value = 1.05;

    fountainLfo = ctx.createOscillator();
    fountainLfo.type = 'sine';
    fountainLfo.frequency.value = 0.38;
    fountainLfoGain = ctx.createGain();
    fountainLfoGain.gain.value = 110;
    fountainLfo.connect(fountainLfoGain);
    fountainLfoGain.connect(fountainBodyFilter.frequency);

    fountainSparkleFilter = ctx.createBiquadFilter();
    fountainSparkleFilter.type = 'bandpass';
    fountainSparkleFilter.frequency.value = 2450;
    fountainSparkleFilter.Q.value = 0.9;

    fountainGain = ctx.createGain();
    fountainGain.gain.value = 0;

    fountainSource.connect(fountainBodyFilter);
    fountainBodyFilter.connect(fountainGain);
    fountainSource.connect(fountainSparkleFilter);
    fountainSparkleTrim = ctx.createGain();
    fountainSparkleTrim.gain.value = 0.34;
    fountainSparkleFilter.connect(fountainSparkleTrim);
    fountainSparkleTrim.connect(fountainGain);
    fountainGain.connect(fountainOutputNode || ambientGain);
    fountainSource.start(0, 2.1);
    fountainLfo.start();

    // 6. Optional 3D Ikurrina / Flag cloth wind-flutter bed
    flagSource = ctx.createBufferSource();
    flagSource.buffer = pinkNoiseBuffer;
    flagSource.loop = true;

    flagFilter = ctx.createBiquadFilter();
    flagFilter.type = 'bandpass';
    flagFilter.frequency.value = 460;
    flagFilter.Q.value = 1.45;

    flagFlutterLfo = ctx.createOscillator();
    flagFlutterLfo.type = 'sine';
    flagFlutterLfo.frequency.value = 2.1;
    flagFlutterGain = ctx.createGain();
    flagFlutterGain.gain.value = 135;
    flagFlutterLfo.connect(flagFlutterGain);
    flagFlutterGain.connect(flagFilter.frequency);

    flagGustStage = ctx.createGain();
    flagGustStage.gain.value = 0.72;
    flagGustLfo = ctx.createOscillator();
    flagGustLfo.type = 'sine';
    flagGustLfo.frequency.value = 0.32;
    flagGustDepth = ctx.createGain();
    flagGustDepth.gain.value = 0.28;
    flagGustLfo.connect(flagGustDepth);
    flagGustDepth.connect(flagGustStage.gain);

    flagGain = ctx.createGain();
    flagGain.gain.value = 0;

    flagSource.connect(flagFilter);
    flagFilter.connect(flagGustStage);
    flagGustStage.connect(flagGain);
    if (flagOutputNode) {
      flagGain.connect(flagOutputNode);
    }
    flagSource.start(0, 0.9);
    flagFlutterLfo.start();
    flagGustLfo.start();

    // 7. Initialize Hyperrealistic Foley & Acoustic Music Engines
    foleyEngine = createHyperFoleyEngine({
      ctx,
      sfxGain,
      ambientGain,
      reverbSend,
      pinkNoiseBuffer,
      whiteNoiseBuffer,
    });

    musicEngine = createAcousticMusicEngine({
      ctx,
      musicGain,
      reverbSend,
      pinkNoiseBuffer,
      whiteNoiseBuffer,
    });
    musicEngine?.setTimeOfDay?.(currentTimeOfDay);
    musicEngine?.setLocationPreset?.(activeSceneId);
    musicEngine?.setEnabled?.(musicEnabled);

    applyAtmosphereAndLocationBeds();

    ctx.onstatechange = () => {
      if (ctx && ctx.state === 'running') {
        unlocked = true;
      }
    };

    if (ctx.state === 'running') {
      unlocked = true;
    }
  }

  function unlock() {
    if (disposed) return Promise.resolve(false);
    if (pendingUnlock) return pendingUnlock;

    pendingUnlock = (async () => {
      try {
        initGraph();
        if (!ctx || ctx.state === 'closed') return false;

        if (ctx.state !== 'running' && typeof ctx.resume === 'function') {
          await ctx.resume();
        }

        unlocked = ctx.state === 'running';
        if (unlocked && !musicStarted && musicEnabled && !muted) {
          musicStarted = true;
          musicEngine?.start?.();
        }
        return unlocked;
      } catch {
        unlocked = false;
        return false;
      } finally {
        pendingUnlock = null;
      }
    })();

    return pendingUnlock;
  }

  function getContext() {
    return ctx;
  }

  function getMasterGain() {
    return masterGain;
  }

  function getReverbSend() {
    return reverbSend;
  }

  function isUnlocked() {
    return Boolean(unlocked && ctx && ctx.state === 'running' && !disposed);
  }

  function attachFountainOutput(destinationNode) {
    fountainOutputNode = destinationNode || null;
    if (fountainGain && ctx) {
      try {
        fountainGain.disconnect();
        fountainGain.connect(fountainOutputNode || ambientGain);
      } catch {
        // Ignore reconnect error
      }
    }
  }

  function attachTreeOutputs(nodes) {
    treeOutputs = Array.isArray(nodes) ? nodes.filter(Boolean) : [];
    if (foliageGain && ctx) {
      try {
        foliageGain.disconnect();
        if (treeOutputs.length > 0) {
          for (let i = 0; i < treeOutputs.length; i++) {
            foliageGain.connect(treeOutputs[i]);
          }
        } else if (ambientGain) {
          foliageGain.connect(ambientGain);
        }
      } catch {
        // Ignore reconnect error
      }
    }
  }

  function attachFlagOutput(destinationNode) {
    flagOutputNode = destinationNode || null;
    if (flagGain && ctx) {
      try {
        flagGain.disconnect();
        if (flagOutputNode) {
          flagGain.connect(flagOutputNode);
        }
      } catch {
        // Ignore reconnect error
      }
      applyAtmosphereAndLocationBeds();
    }
  }

  function setLocationPreset(sceneId) {
    if (disposed) return;
    const normalized = VALID_SCENES.has(sceneId) ? sceneId : 'iparragirre-plaza';
    const changed = normalized !== activeSceneId;
    activeSceneId = normalized;

    if (ctx && ctx.state !== 'closed' && changed) {
      // Smoothly crossfade Convolution Reverb IR, then disconnect the idle convolver to halve CPU load
      const nextIR = getOrCreateReverbBuffer(activeSceneId);
      const nextPreset = REVERB_PRESETS[activeSceneId] || REVERB_PRESETS['iparragirre-plaza'];
      const outgoingSlot = activeReverbSlot;
      const incomingSlot = 1 - outgoingSlot;
      const outgoingConvolver = outgoingSlot === 0 ? reverbConvolverA : reverbConvolverB;
      const outgoingReturn = outgoingSlot === 0 ? reverbReturnA : reverbReturnB;
      const incomingConvolver = incomingSlot === 0 ? reverbConvolverA : reverbConvolverB;
      const incomingReturn = incomingSlot === 0 ? reverbReturnA : reverbReturnB;

      if (reverbDisconnectTimer) {
        clearTimeout(reverbDisconnectTimer);
        reverbDisconnectTimer = null;
      }

      if (incomingConvolver && incomingReturn && outgoingReturn && reverbSend) {
        try {
          if (incomingSlot === 0 && !convolverAConnected) {
            reverbSend.connect(incomingConvolver);
            convolverAConnected = true;
          } else if (incomingSlot === 1 && !convolverBConnected) {
            reverbSend.connect(incomingConvolver);
            convolverBConnected = true;
          }
          incomingConvolver.buffer = nextIR;
          activeReverbSlot = incomingSlot;
          rampGain(outgoingReturn, 0, 0.14);
          rampGain(incomingReturn, nextPreset.wetReturn, 0.18);

          reverbDisconnectTimer = setTimeout(() => {
            reverbDisconnectTimer = null;
            if (disposed || !ctx || ctx.state === 'closed' || !reverbSend || !outgoingConvolver) {
              return;
            }
            if (activeReverbSlot === outgoingSlot) return;
            try {
              reverbSend.disconnect(outgoingConvolver);
            } catch {
              // Ignore if already disconnected or selective disconnect unsupported
            }
            if (outgoingSlot === 0) {
              convolverAConnected = false;
            } else {
              convolverBConnected = false;
            }
          }, 650);
        } catch {
          // Ignore convolver buffer swap error if context closing
        }
      }
    }

    musicEngine?.setLocationPreset?.(activeSceneId);
    applyAtmosphereAndLocationBeds();
  }

  // ==========================================================================
  // Delegated Foley, Bioacoustics, Bells, Chimes & Fireworks
  // ==========================================================================
  function playBell(pannerNode, sceneId = activeSceneId) {
    if (!isUnlocked() || muted || !foleyEngine) return;
    foleyEngine.playBell(pannerNode || sfxGain, sceneId || activeSceneId);
  }

  function playPigeonTakeoff(pannerNode, intensity = 1.0) {
    if (!isUnlocked() || muted || !foleyEngine) return;
    foleyEngine.playPigeonTakeoff(pannerNode || sfxGain, intensity);
  }

  function playPigeonCoo(pannerNode) {
    if (!isUnlocked() || muted || !foleyEngine) return;
    foleyEngine.playPigeonCoo(pannerNode || ambientGain);
  }

  function playNoteChime(index = 0) {
    if (!isUnlocked() || muted || !foleyEngine) return;
    foleyEngine.playNoteChime(index, sfxGain);
  }

  function playFireworkPop() {
    if (!isUnlocked() || muted || !foleyEngine) return;
    foleyEngine.playFireworkPop(sfxGain);
  }

  function playFootstep(opts = {}) {
    if (!isUnlocked() || muted || !foleyEngine) return;
    const resolvedSurface = opts?.surface || getDefaultSurface();
    foleyEngine.playFootstep({
      mode: opts?.mode || 'walk',
      foot: opts?.foot || 'L',
      surface: resolvedSurface,
      weather: currentWeather,
    });
  }

  function playJump(opts = {}) {
    if (!isUnlocked() || muted || !foleyEngine) return;
    const resolvedSurface = opts?.surface || getDefaultSurface();
    foleyEngine.playJump({
      surface: resolvedSurface,
      weather: currentWeather,
    });
  }

  function playLandThud(impact = 1.0, opts = {}) {
    if (!isUnlocked() || muted || !foleyEngine) return;
    const resolvedSurface = opts?.surface || getDefaultSurface();
    foleyEngine.playLandThud(impact, {
      surface: resolvedSurface,
      weather: currentWeather,
    });
  }

  function playSitSound(sittingDown = true) {
    if (!isUnlocked() || muted || !foleyEngine) return;
    foleyEngine.playSitSound(Boolean(sittingDown));
  }

  function setDroneWind(intensity = 0) {
    if (disposed || !ctx || ctx.state !== 'running' || !droneWindGain || !droneWindFilter) return;
    const v = Math.max(0, Math.min(1, Number.isFinite(intensity) ? intensity : 0));
    const now = ctx.currentTime;
    const targetGain = muted ? 0 : v * 0.28;
    const targetFreq = 260 + v * 1050;
    droneWindGain.gain.setTargetAtTime(targetGain, now, 0.055);
    droneWindFilter.frequency.setTargetAtTime(targetFreq, now, 0.07);
    if (droneSubFilter) {
      droneSubFilter.frequency.setTargetAtTime(110 + v * 140, now, 0.08);
    }
  }

  // ==========================================================================
  // Environment Controls & Per-Frame Scheduler
  // ==========================================================================
  function setMusicEnabled(enabled) {
    musicEnabled = Boolean(enabled);
    rampGain(musicGain, musicEnabled ? MUSIC_VOLUME : 0, 0.25);
    musicEngine?.setEnabled?.(musicEnabled);
    if (musicEnabled && !musicStarted && isUnlocked() && !muted) {
      musicStarted = true;
      musicEngine?.start?.();
    }
  }

  function setAmbientEnabled(enabled) {
    ambientEnabled = Boolean(enabled);
    rampGain(ambientGain, ambientEnabled ? AMBIENT_VOLUME : 0, 0.25);
  }

  function setMuted(nextMuted) {
    muted = Boolean(nextMuted);
    rampGain(masterGain, muted ? 0 : MASTER_VOLUME, 0.08);
    if (!muted && musicEnabled && !musicStarted && isUnlocked()) {
      musicStarted = true;
      musicEngine?.start?.();
    }
  }

  function setEnvironmentState(state) {
    if (!state || disposed) return;
    if (state.timeOfDay) {
      currentTimeOfDay = VALID_TIME_MODES.has(state.timeOfDay) ? state.timeOfDay : 'day';
      musicEngine?.setTimeOfDay?.(currentTimeOfDay);
    }
    if (state.weather) {
      currentWeather = typeof state.weather === 'string' && state.weather.length > 0 ? state.weather : 'clear';
    }
    if (state.sceneId) {
      setLocationPreset(state.sceneId);
      return;
    }

    applyAtmosphereAndLocationBeds();
  }

  function update(dt) {
    if (disposed || !ctx || ctx.state !== 'running' || muted) return;
    const clampedDt = Number.isFinite(dt) && dt > 0 ? (dt > 0.1 ? 0.1 : dt) : 0;
    if (clampedDt === 0) return;

    if (musicEnabled) {
      if (!musicStarted) {
        musicStarted = true;
        musicEngine?.start?.();
      }
      musicEngine?.update?.(clampedDt);
    }

    if (ambientEnabled && foleyEngine) {
      const sceneCfg = SCENE_AMBIENCE_CONFIG[activeSceneId] || SCENE_AMBIENCE_CONFIG['iparragirre-plaza'];
      const surface = getDefaultSurface();

      // Fountain Minnaert bubble droplets ONLY in scenes with an active fountain
      if (sceneCfg.fountainGain > 0) {
        fountainDropTimer -= clampedDt;
        if (fountainDropTimer <= 0) {
          foleyEngine.scheduleFountainDroplet(fountainOutputNode || ambientGain);
          const baseInt = activeSceneId === 'santa-barbara' ? 0.45 : 0.22;
          fountainDropTimer = baseInt + Math.random() * 0.56;
        }
      }

      if (isRainWeather(currentWeather)) {
        rainDropTimer -= clampedDt;
        if (rainDropTimer <= 0) {
          foleyEngine.scheduleRaindropPatter(ambientGain, surface);
          rainDropTimer = 0.055 + Math.random() * 0.11;
        }
      }

      if (currentTimeOfDay === 'day' || currentTimeOfDay === 'sunset') {
        birdTimer -= clampedDt;
        if (birdTimer <= 0) {
          foleyEngine.scheduleSongbird({
            dest: getRandomTreeDest(),
            reverbSend,
            timeOfDay: currentTimeOfDay,
            sceneId: activeSceneId,
          });
          const baseWait = currentTimeOfDay === 'sunset' ? 3.4 : 2.3;
          const sceneFactor = activeSceneId === 'santa-barbara' ? 0.78 : 1.0;
          const weatherSlowdown = isRainWeather(currentWeather) || isSnowWeather(currentWeather) ? 2.4 : 1.0;
          birdTimer = (baseWait + Math.random() * 3.4) * sceneFactor * weatherSlowdown;
        }
      } else if (currentTimeOfDay === 'night') {
        cricketTimer -= clampedDt;
        if (cricketTimer <= 0) {
          foleyEngine.scheduleCricketChirp({ dest: getRandomTreeDest() });
          cricketTimer = 0.65 + Math.random() * 1.25;
        }
        owlTimer -= clampedDt;
        if (owlTimer <= 0) {
          foleyEngine.scheduleNightOwl({ dest: getRandomTreeDest(), reverbSend });
          owlTimer = (activeSceneId === 'santa-barbara' ? 11.0 : 15.0) + Math.random() * 15.0;
        }
      }
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    unlocked = false;
    musicStarted = false;
    convolverAConnected = false;
    convolverBConnected = false;
    if (reverbDisconnectTimer) {
      clearTimeout(reverbDisconnectTimer);
      reverbDisconnectTimer = null;
    }

    try {
      musicEngine?.dispose?.();
    } catch {
      // Ignore
    }
    musicEngine = null;

    try {
      foleyEngine?.dispose?.();
    } catch {
      // Ignore
    }
    foleyEngine = null;

    const stoppable = [
      rainSource,
      breezeSource,
      breezeLfo,
      foliageSource,
      droneWindSource,
      fountainSource,
      fountainLfo,
      flagSource,
      flagFlutterLfo,
      flagGustLfo,
    ];
    for (let i = 0; i < stoppable.length; i++) {
      const node = stoppable[i];
      if (!node) continue;
      try {
        node.stop();
        node.disconnect();
      } catch {
        // Ignore already stopped
      }
    }

    const disconnectable = [
      rainFilter,
      rainLowFilter,
      rainBodyTrim,
      rainGain,
      breezeFilter,
      breezeLfoGain,
      breezeGain,
      foliageFilter,
      foliageGain,
      droneWindFilter,
      droneSubFilter,
      droneSubTrim,
      droneWindGain,
      fountainBodyFilter,
      fountainSparkleFilter,
      fountainSparkleTrim,
      fountainLfoGain,
      fountainGain,
      flagFilter,
      flagFlutterGain,
      flagGustDepth,
      flagGustStage,
      flagGain,
      reverbSend,
      reverbConvolverA,
      reverbConvolverB,
      reverbReturnA,
      reverbReturnB,
      musicGain,
      ambientGain,
      sfxGain,
      masterGain,
      compressor,
    ];
    for (let i = 0; i < disconnectable.length; i++) {
      const node = disconnectable[i];
      if (!node) continue;
      try {
        node.disconnect();
      } catch {
        // Ignore
      }
    }

    rainSource =
      breezeSource =
      breezeLfo =
      foliageSource =
      droneWindSource =
      fountainSource =
      fountainLfo =
      flagSource =
      flagFlutterLfo =
      flagGustLfo =
        null;
    fountainOutputNode = null;
    flagOutputNode = null;
    pinkNoiseBuffer = null;
    whiteNoiseBuffer = null;
    reverbBufferCache.clear();
    treeOutputs = [];

    if (ctx) {
      const toClose = ctx;
      ctx = null;
      toClose.close().catch(() => {});
    }
  }

  return {
    unlock,
    getContext,
    getMasterGain,
    getReverbSend,
    isUnlocked,
    playBell,
    playPigeonTakeoff,
    playPigeonCoo,
    playNoteChime,
    playFireworkPop,
    playFootstep,
    playJump,
    playLandThud,
    playSitSound,
    setDroneWind,
    attachFountainOutput,
    attachTreeOutputs,
    attachFlagOutput,
    setLocationPreset,
    setMusicEnabled,
    setAmbientEnabled,
    setMuted,
    setEnvironmentState,
    update,
    dispose,
  };
}
