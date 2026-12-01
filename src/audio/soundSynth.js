// Procedural Web Audio API synthesizer for Plaza Iparragirre 3D.
// Upgraded Acoustic Engine:
// - Synthetic outdoor stone-plaza Convolution Reverb (early wall reflections + open-air tail)
// - Spatial 3D pigeon takeoff wing-clap bursts & throat-warbled Rock Pigeon cooing
// - 3 authentic Basque songbirds (Zozoa blackbird, Txolarrea sparrow, Enara swallow) spatialized in plaza trees
// - Living breeze + tree foliage rustle, LFO-modulated stone fountain + crystalline droplets
// - Weather-reactive footsteps (dry limestone / wet sirimiri splash / snow crunch), jump, bench creak
// - Monumental San Martin cathedral bronze bell (true hum/prime/tierce/quint/nominal partials)
// - Night spatial cricket chorus + distant Basque valley tawny owl (hontza)
// - Warm acoustic Gernikako Arbola guitar & txistu bathed in subtle plaza reverb

const MASTER_VOLUME = 0.96;
const MUSIC_VOLUME = 0.54;
const AMBIENT_VOLUME = 0.44;
const SFX_VOLUME = 0.82;

// True European cathedral bronze bell partial ratios (Hum 0.5, Prime 1.0, Minor-3rd Tierce 1.189, Quint 1.498, Nominal 2.0, Superquint 2.996, Octave 4.0)
// Fundamental nominal ~440 Hz -> prime ~220 Hz, deep hum ~110 Hz
const BELL_PARTIAL_FREQS = new Float32Array([110.0, 220.0, 261.63, 329.63, 440.0, 659.25, 880.0, 1174.66]);
const BELL_PARTIAL_GAINS = new Float32Array([0.32, 0.34, 0.25, 0.16, 0.24, 0.11, 0.08, 0.045]);
const BELL_PARTIAL_DECAYS = new Float32Array([7.4, 5.8, 4.6, 3.6, 3.1, 2.2, 1.55, 0.95]);

// 5-note gymkhana ascending warm chime (D major pentatonic: D5, E5, F#5, A5, D6)
const CHIME_FREQS = new Float32Array([587.33, 659.25, 739.99, 880.0, 1174.66]);

// Peaceful 3/4 arpeggio inspired by Iparragirre's "Gernikako Arbola" cadence (G major, slow & warm).
const ARPEGGIO_FREQS = new Float32Array([
  98.0, 196.0, 246.94, 293.66, 246.94, 196.0,
  123.47, 196.0, 246.94, 392.0, 293.66, 246.94,
  130.81, 164.81, 261.63, 329.63, 261.63, 196.0,
  146.83, 220.0, 293.66, 369.99, 293.66, 220.0,
  164.81, 196.0, 246.94, 329.63, 246.94, 196.0,
  130.81, 196.0, 261.63, 329.63, 261.63, 196.0,
  146.83, 220.0, 293.66, 369.99, 329.63, 293.66,
  98.0, 196.0, 246.94, 293.66, 246.94, 196.0,
]);

// Sparse gentle txistu flute notes triggered on select steps (0 = rest)
const TXISTU_MELODY_FREQS = new Float32Array([
  783.99, 0, 0, 0, 880.0, 0,
  987.77, 0, 0, 783.99, 0, 0,
  1046.5, 0, 0, 987.77, 0, 0,
  880.0, 0, 0, 0, 0, 0,
  783.99, 0, 0, 659.25, 0, 0,
  587.33, 0, 0, 659.25, 0, 0,
  739.99, 0, 0, 880.0, 0, 0,
  783.99, 0, 0, 0, 0, 0,
]);

const ARPEGGIO_STEP_DURATION = 0.56;
const TXISTU_STEP_DURATION = 1.45;

// Blackbird (Zozoa) mellow European flute-like melodic phrases (Hz sequences)
const BLACKBIRD_PHRASES = [
  [1850, 2280, 2560, 2120, 1780],
  [2080, 2480, 2200, 2720, 2340],
  [1720, 2050, 2390, 1960],
  [2300, 2650, 2180, 1900, 2100],
];

function createPinkNoiseBuffer(ctx, durationSec) {
  const sampleRate = ctx.sampleRate;
  const length = Math.floor(sampleRate * durationSec);
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);

  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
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
  const sampleRate = ctx.sampleRate;
  const length = Math.floor(sampleRate * durationSec);
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

/**
 * Generates a realistic 1.55s stereo outdoor stone-plaza impulse response
 * (distinct early reflections off San Martin church & Ayuntamiento stone walls
 * followed by a warm air-damped open-sky decay tail).
 */
function createPlazaReverbBuffer(ctx, durationSec = 1.55) {
  const sr = ctx.sampleRate;
  const length = Math.floor(sr * durationSec);
  const buffer = ctx.createBuffer(2, length, sr);

  // Early reflections (time in seconds, amplitude, L/R pan balance)
  const earlyTaps = [
    [0.015, 0.42, 0.25],
    [0.024, 0.36, 0.78],
    [0.033, 0.30, 0.35],
    [0.046, 0.25, 0.72],
    [0.061, 0.19, 0.28],
    [0.079, 0.15, 0.68],
    [0.098, 0.11, 0.42],
  ];

  for (let ch = 0; ch < 2; ch++) {
    const out = buffer.getChannelData(ch);
    let lpState = 0;

    for (let i = 0; i < length; i++) {
      const t = i / sr;
      // Exponential open-sky decay + progressive high-frequency air absorption
      const env = Math.exp(-t * 3.45) * (1.0 - Math.exp(-t * 65.0));
      const white = (Math.random() * 2 - 1) * env * 0.28;
      // Air absorption low-pass coefficient tightens over time
      const coeff = Math.max(0.06, 0.42 * Math.exp(-t * 1.9));
      lpState += (white - lpState) * coeff;
      out[i] = lpState;
    }

    // Inject crisp stone-facade early reflections
    for (let k = 0; k < earlyTaps.length; k++) {
      const [tapSec, amp, pan] = earlyTaps[k];
      const idx = Math.floor(tapSec * sr);
      if (idx >= 0 && idx < length - 8) {
        const chGain = ch === 0 ? 1.0 - pan * 0.55 : 0.45 + pan * 0.55;
        const sign = (k + ch) % 2 === 0 ? 1 : -1;
        out[idx] += amp * chGain * sign;
        out[idx + 2] += amp * 0.45 * chGain * sign;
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
  let reverbConvolver = null;
  let reverbReturnGain = null;
  let compressor = null;

  // Continuous weather & atmosphere beds
  let rainSource = null;
  let rainFilter = null;
  let rainLowFilter = null;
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
  let droneWindGain = null;

  // Continuous 3D spatial fountain water stream nodes
  let fountainSource = null;
  let fountainBodyFilter = null;
  let fountainSparkleFilter = null;
  let fountainLfo = null;
  let fountainLfoGain = null;
  let fountainGain = null;
  let fountainDropTimer = 0.45;
  let fountainOutputNode = null;

  // Optional 3D tree panner outputs (attached by spatialAudio.js)
  let treeOutputs = [];

  // Pre-allocated noise buffers
  let pinkNoiseBuffer = null;
  let whiteNoiseBuffer = null;

  let unlocked = false;
  let musicStarted = false;
  let pendingUnlock = null;
  let disposed = false;
  let muted = false;
  let musicEnabled = true;
  let ambientEnabled = true;

  let currentTimeOfDay = 'sunset'; // 'day' | 'sunset' | 'night'
  let currentWeather = 'clear'; // 'clear' | 'sirimiri' | 'snow' | 'fog'

  // Scalar timers for zero-allocation update(dt)
  let musicTimer = 0.35;
  let musicStep = 0;
  let birdTimer = 1.4;
  let cricketTimer = 0.7;
  let owlTimer = 11.0;

  function isRainWeather(weather) {
    return weather === 'sirimiri' || weather === 'rain';
  }

  function isSnowWeather(weather) {
    return weather === 'snow';
  }

  function getRandomTreeDest() {
    if (treeOutputs.length > 0) {
      return treeOutputs[Math.floor(Math.random() * treeOutputs.length)];
    }
    return ambientGain;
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

    // Shared outdoor stone-plaza Convolution Reverb bus
    reverbSend = ctx.createGain();
    reverbSend.gain.value = 1.0;
    reverbConvolver = ctx.createConvolver();
    reverbConvolver.buffer = createPlazaReverbBuffer(ctx, 1.55);
    reverbReturnGain = ctx.createGain();
    reverbReturnGain.gain.value = 0.34;
    reverbSend.connect(reverbConvolver);
    reverbConvolver.connect(reverbReturnGain);
    reverbReturnGain.connect(masterGain);

    musicGain = ctx.createGain();
    musicGain.gain.value = musicEnabled ? MUSIC_VOLUME : 0;
    musicGain.connect(masterGain);
    const musicVerbTap = ctx.createGain();
    musicVerbTap.gain.value = 0.24;
    musicGain.connect(musicVerbTap);
    musicVerbTap.connect(reverbSend);

    ambientGain = ctx.createGain();
    ambientGain.gain.value = ambientEnabled ? AMBIENT_VOLUME : 0;
    ambientGain.connect(masterGain);

    sfxGain = ctx.createGain();
    sfxGain.gain.value = SFX_VOLUME;
    sfxGain.connect(masterGain);
    const sfxVerbTap = ctx.createGain();
    sfxVerbTap.gain.value = 0.22;
    sfxGain.connect(sfxVerbTap);
    sfxVerbTap.connect(reverbSend);

    pinkNoiseBuffer = createPinkNoiseBuffer(ctx, 4.5);
    whiteNoiseBuffer = createWhiteNoiseBuffer(ctx, 1.6);

    // 1. Continuous gentle plaza breeze bed (slow organic LFO breathing)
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

    // 2. Subtle high-canopy tree foliage rustle (routed into tree panner when attached)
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
    foliageGain.connect(ambientGain);
    foliageSource.start(0, 1.4);

    // 3. Multi-band sirimiri rain layer (fine mist + warm low stone patter bed)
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
    const rainBodyTrim = ctx.createGain();
    rainBodyTrim.gain.value = 0.42;
    rainSource.connect(rainLowFilter);
    rainLowFilter.connect(rainBodyTrim);
    rainBodyTrim.connect(rainGain);
    rainGain.connect(ambientGain);
    rainSource.start(0, 0.7);

    // 4. Layered FPV drone air-rush (aerodynamic bandpass + deep air-pressure rumble)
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
    const droneSubTrim = ctx.createGain();
    droneSubTrim.gain.value = 0.78;
    droneWindSource.connect(droneSubFilter);
    droneSubFilter.connect(droneSubTrim);
    droneSubTrim.connect(droneWindGain);
    droneWindGain.connect(sfxGain);
    droneWindSource.start();

    // 5. Continuous 3D spatial West Fountain stream (organic LFO water turbulence + stone-basin sparkle)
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
    fountainGain.gain.value = 0.34;

    fountainSource.connect(fountainBodyFilter);
    fountainBodyFilter.connect(fountainGain);
    fountainSource.connect(fountainSparkleFilter);
    const sparkleTrim = ctx.createGain();
    sparkleTrim.gain.value = 0.34;
    fountainSparkleFilter.connect(sparkleTrim);
    sparkleTrim.connect(fountainGain);
    fountainGain.connect(fountainOutputNode || ambientGain);
    fountainSource.start(0, 2.1);
    fountainLfo.start();

    ctx.onstatechange = () => {
      if (ctx && ctx.state === 'running') {
        unlocked = true;
      }
    };

    if (ctx.state === 'running') {
      unlocked = true;
    }
  }

  function rampGain(gainNode, target, timeConstant = 0.15) {
    if (!ctx || !gainNode) return;
    const now = ctx.currentTime;
    gainNode.gain.cancelScheduledValues(now);
    gainNode.gain.setTargetAtTime(target, now, timeConstant);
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
          stepMusicArpeggio();
          musicTimer = ARPEGGIO_STEP_DURATION;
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
    if (foliageGain && ctx && treeOutputs.length > 0) {
      try {
        foliageGain.disconnect();
        for (let i = 0; i < treeOutputs.length; i++) {
          foliageGain.connect(treeOutputs[i]);
        }
      } catch {
        // Ignore
      }
    }
  }

  // ==========================================================================
  // 1. Monumental San Martin Bronze Church Bell (Cathedral Partials + Reverb)
  // ==========================================================================
  function playBell(pannerNode) {
    if (!isUnlocked() || muted) return;
    const now = ctx.currentTime;
    const destination = pannerNode || sfxGain;
    if (!destination) return;

    const bellBus = ctx.createGain();
    bellBus.gain.setValueAtTime(0.92, now);
    bellBus.connect(destination);
    if (reverbSend) {
      const verbTap = ctx.createGain();
      verbTap.gain.value = 0.58;
      bellBus.connect(verbTap);
      verbTap.connect(reverbSend);
    }

    // Iron clapper impact transient (metallic ring + heavy bronze thud)
    if (whiteNoiseBuffer) {
      const strikeSrc = ctx.createBufferSource();
      strikeSrc.buffer = whiteNoiseBuffer;
      const strikeFilter = ctx.createBiquadFilter();
      strikeFilter.type = 'bandpass';
      strikeFilter.frequency.setValueAtTime(1950, now);
      strikeFilter.Q.setValueAtTime(3.2, now);

      const strikeGain = ctx.createGain();
      strikeGain.gain.setValueAtTime(0.001, now);
      strikeGain.gain.linearRampToValueAtTime(0.28, now + 0.003);
      strikeGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.085);

      strikeSrc.connect(strikeFilter);
      strikeFilter.connect(strikeGain);
      strikeGain.connect(bellBus);
      strikeSrc.start(now, Math.random() * 0.4, 0.11);
    }

    // True cathedral bronze partials with natural warble beating
    for (let i = 0; i < BELL_PARTIAL_FREQS.length; i++) {
      const freq = BELL_PARTIAL_FREQS[i];
      const amp = BELL_PARTIAL_GAINS[i];
      const decay = BELL_PARTIAL_DECAYS[i];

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

      // Bronze bell asymmetry beat on lower 3 partials
      if (i < 3) {
        const beatOsc = ctx.createOscillator();
        beatOsc.type = 'sine';
        beatOsc.frequency.setValueAtTime(freq + (0.55 + i * 0.48), now);

        const beatGain = ctx.createGain();
        beatGain.gain.setValueAtTime(0.0001, now);
        beatGain.gain.linearRampToValueAtTime(amp * 0.38, now + 0.007);
        beatGain.gain.exponentialRampToValueAtTime(0.0001, now + decay * 0.88);

        beatOsc.connect(beatGain);
        beatGain.connect(bellBus);
        beatOsc.start(now);
        beatOsc.stop(now + decay + 0.06);
      }
    }
  }

  // ==========================================================================
  // 2. Spatial Rock Pigeon Wing-Clap Burst & Authentic Throat-Rolled Cooing
  // ==========================================================================
  function playPigeonTakeoff(pannerNode, intensity = 1.0) {
    if (!isUnlocked() || muted || !pinkNoiseBuffer || !whiteNoiseBuffer) return;
    const now = ctx.currentTime;
    const dest = pannerNode || sfxGain;
    if (!dest) return;

    const k = Math.max(0.4, Math.min(1.25, intensity));
    const bus = ctx.createGain();
    bus.gain.value = 0.88 * k;
    bus.connect(dest);
    if (reverbSend) {
      const vTap = ctx.createGain();
      vTap.gain.value = 0.30;
      bus.connect(vTap);
      vTap.connect(reverbSend);
    }

    // 6-7 rapid accelerating feathered wing-claps (real startled pigeon burst!)
    const beats = 5 + Math.floor(Math.random() * 3);
    let tCursor = 0;
    for (let i = 0; i < beats; i++) {
      const beatStart = now + tCursor;
      const envScale = Math.pow(0.84, i) * (0.85 + Math.random() * 0.3);
      const spacing = 0.064 + i * 0.011 + Math.random() * 0.012;
      tCursor += spacing;

      // A) Low-mid feathered air displacement thump (170 - 320 Hz)
      const airSrc = ctx.createBufferSource();
      airSrc.buffer = pinkNoiseBuffer;
      const airBp = ctx.createBiquadFilter();
      airBp.type = 'bandpass';
      airBp.frequency.setValueAtTime(215 + Math.random() * 95, beatStart);
      airBp.frequency.exponentialRampToValueAtTime(135, beatStart + 0.065);
      airBp.Q.value = 1.65;

      const airGain = ctx.createGain();
      airGain.gain.setValueAtTime(0.0001, beatStart);
      airGain.gain.linearRampToValueAtTime(0.42 * envScale, beatStart + 0.014);
      airGain.gain.exponentialRampToValueAtTime(0.0001, beatStart + 0.072);

      airSrc.connect(airBp);
      airBp.connect(airGain);
      airGain.connect(bus);
      airSrc.start(beatStart, Math.random() * 2.5, 0.085);

      // B) Crisp primary-feather wingtip clap (only strongest on first 3 startled beats!)
      if (i < 4) {
        const clapSrc = ctx.createBufferSource();
        clapSrc.buffer = whiteNoiseBuffer;
        const clapBp = ctx.createBiquadFilter();
        clapBp.type = 'bandpass';
        clapBp.frequency.setValueAtTime(1950 + Math.random() * 1100, beatStart);
        clapBp.Q.value = 1.2;

        const clapGain = ctx.createGain();
        clapGain.gain.setValueAtTime(0.0001, beatStart);
        clapGain.gain.linearRampToValueAtTime(0.20 * envScale, beatStart + 0.004);
        clapGain.gain.exponentialRampToValueAtTime(0.0001, beatStart + 0.036);

        clapSrc.connect(clapBp);
        clapBp.connect(clapGain);
        clapGain.connect(bus);
        clapSrc.start(beatStart, Math.random() * 0.8, 0.05);
      }
    }
  }

  /**
   * Authentic Rock Pigeon (Columba livia) soft warbled "coo-ROO-c'too-coo"
   * using a 28Hz throat-roll LFO modulating a warm formant-filtered fundamental.
   */
  function playPigeonCoo(pannerNode) {
    if (!isUnlocked() || muted) return;
    const now = ctx.currentTime;
    const dest = pannerNode || ambientGain;
    if (!dest) return;

    const basePitch = 305 + Math.random() * 58;
    // Syllable rhythm: [delaySec, durSec, startMult, peakMult, endMult, gain]
    const syllables = [
      [0.00, 0.22, 0.94, 1.04, 0.96, 0.14],
      [0.26, 0.34, 1.00, 1.18, 0.92, 0.18],
      [0.64, 0.16, 0.98, 1.06, 0.95, 0.12],
      [0.83, 0.28, 1.02, 0.94, 0.82, 0.13],
    ];

    const vocalFilter = ctx.createBiquadFilter();
    vocalFilter.type = 'bandpass';
    vocalFilter.frequency.value = basePitch * 1.35;
    vocalFilter.Q.value = 2.6;

    const cooBus = ctx.createGain();
    cooBus.gain.value = 0.85;
    vocalFilter.connect(cooBus);
    cooBus.connect(dest);
    if (reverbSend) {
      const vTap = ctx.createGain();
      vTap.gain.value = 0.32;
      cooBus.connect(vTap);
      vTap.connect(reverbSend);
    }

    // Shared 27-31 Hz throat roll warble LFO
    const rollLfo = ctx.createOscillator();
    rollLfo.type = 'sine';
    rollLfo.frequency.value = 27 + Math.random() * 5;
    const rollDepth = ctx.createGain();
    rollDepth.gain.value = 14.0;
    rollLfo.connect(rollDepth);
    rollLfo.start(now);
    rollLfo.stop(now + 1.25);

    for (let i = 0; i < syllables.length; i++) {
      const [delay, dur, m0, m1, m2, amp] = syllables[i];
      const t0 = now + delay;

      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(basePitch * m0, t0);
      osc.frequency.exponentialRampToValueAtTime(basePitch * m1, t0 + dur * 0.42);
      osc.frequency.exponentialRampToValueAtTime(basePitch * m2, t0 + dur);
      rollDepth.connect(osc.frequency);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(amp, t0 + dur * 0.22);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

      osc.connect(g);
      g.connect(vocalFilter);
      osc.start(t0);
      osc.stop(t0 + dur + 0.03);
    }
  }

  // ==========================================================================
  // 3. Natural Basque Songbirds (Blackbird / Sparrow / Evening Swallow)
  //    Spatialized inside the two plaza tree canopies + stone plaza reverb!
  // ==========================================================================
  function scheduleSongbird() {
    if (!ctx || !ambientGain) return;
    const now = ctx.currentTime;
    const dest = getRandomTreeDest();
    if (!dest) return;

    const bus = ctx.createGain();
    bus.gain.value = currentTimeOfDay === 'sunset' ? 0.62 : 0.78;
    bus.connect(dest);
    if (reverbSend) {
      const vTap = ctx.createGain();
      vTap.gain.value = 0.40;
      bus.connect(vTap);
      vTap.connect(reverbSend);
    }

    const r = Math.random();
    if (r < 0.45) {
      // A) Basque Blackbird (Zozoa): warm flute-like melodic evening phrase
      const phrase = BLACKBIRD_PHRASES[Math.floor(Math.random() * BLACKBIRD_PHRASES.length)];
      const transpose = 0.90 + Math.random() * 0.22;
      let cursor = 0;
      for (let i = 0; i < phrase.length; i++) {
        const dur = 0.14 + Math.random() * 0.12;
        const t0 = now + cursor;
        cursor += dur + 0.04 + Math.random() * 0.07;

        const fStart = phrase[i] * transpose;
        const fEnd = fStart * (i === phrase.length - 1 ? 0.88 : 1.03 + (Math.random() - 0.5) * 0.08);

        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(fStart * 0.96, t0);
        osc.frequency.exponentialRampToValueAtTime(fStart, t0 + 0.035);
        osc.frequency.exponentialRampToValueAtTime(fEnd, t0 + dur);

        const h2 = ctx.createOscillator();
        h2.type = 'sine';
        h2.frequency.setValueAtTime(fStart * 2.0, t0);
        const h2g = ctx.createGain();
        h2g.gain.value = 0.10;

        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.linearRampToValueAtTime(0.068, t0 + 0.025);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

        osc.connect(g);
        h2.connect(h2g);
        h2g.connect(g);
        g.connect(bus);

        osc.start(t0);
        h2.start(t0);
        osc.stop(t0 + dur + 0.02);
        h2.stop(t0 + dur + 0.02);
      }
    } else if (r < 0.80) {
      // B) House Sparrow (Txolarrea): crisp rapid 2-3 chirp cluster
      const chirps = 2 + Math.floor(Math.random() * 2);
      const baseHz = 3350 + Math.random() * 950;
      for (let i = 0; i < chirps; i++) {
        const t0 = now + i * (0.12 + Math.random() * 0.06);
        const dur = 0.055 + Math.random() * 0.025;

        const osc = ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(baseHz * 1.15, t0);
        osc.frequency.exponentialRampToValueAtTime(baseHz * 0.78, t0 + dur);

        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = baseHz;
        bp.Q.value = 2.2;

        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.linearRampToValueAtTime(0.055, t0 + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

        osc.connect(bp);
        bp.connect(g);
        g.connect(bus);
        osc.start(t0);
        osc.stop(t0 + dur + 0.02);
      }
    } else {
      // C) Evening Swallow / Swift (Enara): sparkling liquid high twitter
      const notes = 4 + Math.floor(Math.random() * 3);
      const rootHz = 3900 + Math.random() * 800;
      for (let i = 0; i < notes; i++) {
        const t0 = now + i * 0.058;
        const dur = 0.048;
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        const fA = rootHz * (0.88 + Math.random() * 0.28);
        osc.frequency.setValueAtTime(fA, t0);
        osc.frequency.exponentialRampToValueAtTime(fA * (i % 2 === 0 ? 1.24 : 0.82), t0 + dur);

        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.linearRampToValueAtTime(0.044, t0 + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

        osc.connect(g);
        g.connect(bus);
        osc.start(t0);
        osc.stop(t0 + dur + 0.015);
      }
    }
  }

  // ==========================================================================
  // 4. Night Crickets & Distant Basque Valley Tawny Owl (Hontza)
  // ==========================================================================
  function scheduleCricketChirp() {
    if (!ctx || !ambientGain) return;
    const now = ctx.currentTime;
    const dest = getRandomTreeDest();
    const pulseCount = 3 + Math.floor(Math.random() * 3);
    const carrierFreq = 4080 + Math.random() * 320;

    for (let p = 0; p < pulseCount; p++) {
      const startAt = now + p * 0.046;
      const dur = 0.026;

      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(carrierFreq, startAt);

      const cGain = ctx.createGain();
      cGain.gain.setValueAtTime(0.0001, startAt);
      cGain.gain.linearRampToValueAtTime(0.046, startAt + 0.005);
      cGain.gain.exponentialRampToValueAtTime(0.0001, startAt + dur);

      osc.connect(cGain);
      cGain.connect(dest);
      osc.start(startAt);
      osc.stop(startAt + dur + 0.01);
    }
  }

  function scheduleNightOwl() {
    if (!ctx || !ambientGain || currentTimeOfDay !== 'night') return;
    const now = ctx.currentTime;
    const dest = getRandomTreeDest();

    const bus = ctx.createGain();
    bus.gain.value = 0.55;
    bus.connect(dest);
    if (reverbSend) {
      const vTap = ctx.createGain();
      vTap.gain.value = 0.65;
      bus.connect(vTap);
      vTap.connect(reverbSend);
    }

    // Soft distant tawny owl: long "hoooo" ... pause ... "hu-hu-hoooo"
    const notes = [
      [0.0, 0.52, 415, 382, 0.055],
      [1.05, 0.16, 395, 370, 0.036],
      [1.28, 0.62, 405, 342, 0.050],
    ];
    for (let i = 0; i < notes.length; i++) {
      const [delay, dur, f0, f1, amp] = notes[i];
      const t0 = now + delay;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f0, t0);
      osc.frequency.exponentialRampToValueAtTime(f1, t0 + dur);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(amp, t0 + 0.06);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

      osc.connect(g);
      g.connect(bus);
      osc.start(t0);
      osc.stop(t0 + dur + 0.04);
    }
  }

  // ==========================================================================
  // 5. Crystalline Fountain Droplets & Sirimiri Raindrop Patters
  // ==========================================================================
  function scheduleFountainDroplet() {
    if (!ctx || !unlocked || muted) return;
    const now = ctx.currentTime;
    const dest = fountainOutputNode || ambientGain;
    if (!dest) return;

    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    const f0 = 760 + Math.random() * 980;
    const dur = 0.036 + Math.random() * 0.028;
    osc.type = 'sine';
    osc.frequency.setValueAtTime(f0, now);
    osc.frequency.exponentialRampToValueAtTime(f0 * (1.45 + Math.random() * 0.45), now + dur);

    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.038, now + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur + 0.012);

    osc.connect(g);
    g.connect(dest);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  function scheduleRaindropPatter() {
    if (!ctx || !unlocked || muted || !whiteNoiseBuffer) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = whiteNoiseBuffer;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2600 + Math.random() * 2600;
    bp.Q.value = 3.2;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.026 + Math.random() * 0.024, now + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.018);

    src.connect(bp);
    bp.connect(g);
    g.connect(ambientGain);
    src.start(now, Math.random() * 0.9, 0.025);
  }

  // ==========================================================================
  // 6. Tactile Weather-Reactive Footsteps, Jump, Landing & Bench Creak
  // ==========================================================================
  function playFootstep({ mode = 'walk', foot = 'L' } = {}) {
    if (disposed || !ctx || !unlocked || muted || !whiteNoiseBuffer || !pinkNoiseBuffer) return;
    const now = ctx.currentTime;
    const isRun = mode === 'run';
    const isSneak = mode === 'sneak';
    const lrPitch = foot === 'L' ? 0.95 : 1.05;
    const jitter = 0.93 + Math.random() * 0.14;

    if (isSnowWeather(currentWeather)) {
      // Crisp granular snow-crunch (two-stage micro-crush + muffled low cushion)
      const cSrc = ctx.createBufferSource();
      cSrc.buffer = whiteNoiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime((isRun ? 2400 : 1900) * lrPitch * jitter, now);
      bp.frequency.exponentialRampToValueAtTime(1150, now + 0.09);
      bp.Q.value = 1.4;

      const cg = ctx.createGain();
      const peak = isRun ? 0.22 : isSneak ? 0.065 : 0.14;
      cg.gain.setValueAtTime(0.0001, now);
      cg.gain.linearRampToValueAtTime(peak, now + 0.016);
      cg.gain.linearRampToValueAtTime(peak * 0.55, now + 0.045);
      cg.gain.exponentialRampToValueAtTime(0.0001, now + 0.105);

      cSrc.connect(bp);
      bp.connect(cg);
      cg.connect(sfxGain);
      cSrc.start(now, Math.random() * 0.8, 0.12);
      return;
    }

    // 1. Crisp limestone sole-edge contact click
    const clickSrc = ctx.createBufferSource();
    clickSrc.buffer = whiteNoiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.value = (isRun ? 2450 : isSneak ? 1400 : 1950) * lrPitch * jitter;
    hp.Q.value = 1.8;

    const cg = ctx.createGain();
    const clickPeak = isRun ? 0.17 : isSneak ? 0.035 : 0.095;
    cg.gain.setValueAtTime(0.0001, now);
    cg.gain.linearRampToValueAtTime(clickPeak, now + 0.003);
    cg.gain.exponentialRampToValueAtTime(0.0001, now + 0.026);

    clickSrc.connect(hp);
    hp.connect(cg);
    cg.connect(sfxGain);
    clickSrc.start(now, Math.random() * 0.7, 0.035);

    // 2. Limestone grit micro-scuff
    const scuffSrc = ctx.createBufferSource();
    scuffSrc.buffer = pinkNoiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = (isRun ? 1280 : isSneak ? 680 : 960) * lrPitch * jitter;
    bp.Q.value = 1.25;

    const ng = ctx.createGain();
    const scuffPeak = isRun ? 0.24 : isSneak ? 0.06 : 0.145;
    const dur = isRun ? 0.058 : isSneak ? 0.048 : 0.054;
    ng.gain.setValueAtTime(0.0001, now);
    ng.gain.linearRampToValueAtTime(scuffPeak, now + 0.007);
    ng.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    scuffSrc.connect(bp);
    bp.connect(ng);
    ng.connect(sfxGain);
    scuffSrc.start(now, Math.random() * 2.0, dur + 0.02);

    // 3. Hollow sandstone flagstone heel resonance
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    const fBase = (isRun ? 132 : isSneak ? 82 : 108) * lrPitch;
    osc.frequency.setValueAtTime(fBase, now);
    osc.frequency.exponentialRampToValueAtTime(46, now + 0.055);

    const og = ctx.createGain();
    const oPeak = isRun ? 0.17 : isSneak ? 0.038 : 0.092;
    og.gain.setValueAtTime(0.0001, now);
    og.gain.linearRampToValueAtTime(oPeak, now + 0.004);
    og.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);

    osc.connect(og);
    og.connect(sfxGain);
    osc.start(now);
    osc.stop(now + 0.075);

    // 4. Wet stone puddle splash shimmer during sirimiri rain!
    if (isRainWeather(currentWeather)) {
      const wetSrc = ctx.createBufferSource();
      wetSrc.buffer = whiteNoiseBuffer;
      const wetBp = ctx.createBiquadFilter();
      wetBp.type = 'bandpass';
      wetBp.frequency.setValueAtTime(3400 * jitter, now + 0.005);
      wetBp.frequency.exponentialRampToValueAtTime(1450, now + 0.085);
      wetBp.Q.value = 0.95;

      const wg = ctx.createGain();
      const wPeak = isRun ? 0.16 : isSneak ? 0.035 : 0.095;
      wg.gain.setValueAtTime(0.0001, now + 0.004);
      wg.gain.linearRampToValueAtTime(wPeak, now + 0.014);
      wg.gain.exponentialRampToValueAtTime(0.0001, now + 0.092);

      wetSrc.connect(wetBp);
      wetBp.connect(wg);
      wg.connect(sfxGain);
      wetSrc.start(now + 0.004, Math.random() * 0.7, 0.10);
    }
  }

  function playJump() {
    if (disposed || !ctx || !unlocked || muted || !pinkNoiseBuffer) return;
    const now = ctx.currentTime;

    // Subtle shoe push-off + light upward jacket air-whoosh
    const src = ctx.createBufferSource();
    src.buffer = pinkNoiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(420, now);
    bp.frequency.exponentialRampToValueAtTime(1150, now + 0.11);
    bp.Q.value = 1.1;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.11, now + 0.018);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);

    src.connect(bp);
    bp.connect(g);
    g.connect(sfxGain);
    src.start(now, Math.random() * 2.0, 0.15);
  }

  function playLandThud(impact = 1.0) {
    if (disposed || !ctx || !unlocked || muted || !pinkNoiseBuffer || !whiteNoiseBuffer) return;
    const now = ctx.currentTime;
    const k = Math.max(0.35, Math.min(1.25, impact));

    // Weighty stone body thud
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(126, now);
    osc.frequency.exponentialRampToValueAtTime(36, now + 0.115);

    const og = ctx.createGain();
    og.gain.setValueAtTime(0.0001, now);
    og.gain.linearRampToValueAtTime(0.28 * k, now + 0.006);
    og.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);

    osc.connect(og);
    og.connect(sfxGain);
    osc.start(now);
    osc.stop(now + 0.15);

    // Grit scuff (or wet splash / snow crunch)
    const src = ctx.createBufferSource();
    src.buffer = isRainWeather(currentWeather) || isSnowWeather(currentWeather) ? whiteNoiseBuffer : pinkNoiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = isRainWeather(currentWeather) ? 2400 : isSnowWeather(currentWeather) ? 2100 : 960;
    bp.Q.value = 0.95;

    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, now);
    ng.gain.linearRampToValueAtTime(0.20 * k, now + 0.01);
    ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);

    src.connect(bp);
    bp.connect(ng);
    ng.connect(sfxGain);
    src.start(now, Math.random() * 0.9, 0.13);
  }

  function playSitSound(sittingDown = true) {
    if (disposed || !ctx || !unlocked || muted || !pinkNoiseBuffer) return;
    const now = ctx.currentTime;

    // 1. Jacket cloth settle rustle
    const src = ctx.createBufferSource();
    src.buffer = pinkNoiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(sittingDown ? 520 : 720, now);
    bp.frequency.exponentialRampToValueAtTime(sittingDown ? 380 : 920, now + 0.18);
    bp.Q.value = 1.15;

    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, now);
    ng.gain.linearRampToValueAtTime(0.12, now + 0.032);
    ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.21);

    src.connect(bp);
    bp.connect(ng);
    ng.connect(sfxGain);
    src.start(now, Math.random() * 1.5, 0.23);

    // 2. Authentic wooden bench plank settle + subtle oak creak
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(sittingDown ? 168 : 195, now);
    osc.frequency.exponentialRampToValueAtTime(sittingDown ? 86 : 118, now + 0.11);

    const og = ctx.createGain();
    og.gain.setValueAtTime(0.0001, now);
    og.gain.linearRampToValueAtTime(0.11, now + 0.014);
    og.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);

    osc.connect(og);
    og.connect(sfxGain);
    osc.start(now);
    osc.stop(now + 0.14);

    // 3. Soft wood flex creak harmonics
    const creak = ctx.createOscillator();
    creak.type = 'sawtooth';
    const cFilter = ctx.createBiquadFilter();
    cFilter.type = 'bandpass';
    cFilter.frequency.value = 460;
    cFilter.Q.value = 4.2;
    creak.frequency.setValueAtTime(sittingDown ? 260 : 215, now + 0.025);
    creak.frequency.linearRampToValueAtTime(sittingDown ? 205 : 275, now + 0.15);

    const cg = ctx.createGain();
    cg.gain.setValueAtTime(0.0001, now + 0.025);
    cg.gain.linearRampToValueAtTime(0.026, now + 0.06);
    cg.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);

    creak.connect(cFilter);
    cFilter.connect(cg);
    cg.connect(sfxGain);
    creak.start(now + 0.025);
    creak.stop(now + 0.18);
  }

  // ==========================================================================
  // 7. Chimes, Layered Valley Fireworks & FPV Drone Air-Rush
  // ==========================================================================
  function playNoteChime(index) {
    if (!isUnlocked() || muted) return;
    const now = ctx.currentTime;
    const clampedIdx = Math.max(0, Math.min(CHIME_FREQS.length - 1, Math.floor(index) || 0));
    const baseFreq = CHIME_FREQS[clampedIdx];

    const chimeGain = ctx.createGain();
    chimeGain.gain.setValueAtTime(0.0001, now);
    chimeGain.gain.linearRampToValueAtTime(0.32, now + 0.012);
    chimeGain.gain.exponentialRampToValueAtTime(0.0001, now + 1.9);

    const warmthFilter = ctx.createBiquadFilter();
    warmthFilter.type = 'lowpass';
    warmthFilter.frequency.setValueAtTime(3600, now);
    warmthFilter.frequency.exponentialRampToValueAtTime(1150, now + 1.45);

    const osc1 = ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(baseFreq, now);

    const osc2 = ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(baseFreq * 2.0, now);
    const osc2Gain = ctx.createGain();
    osc2Gain.gain.value = 0.24;

    const osc3 = ctx.createOscillator();
    osc3.type = 'sine';
    osc3.frequency.setValueAtTime(baseFreq * 3.005, now);
    const osc3Gain = ctx.createGain();
    osc3Gain.gain.setValueAtTime(0.09, now);
    osc3Gain.gain.exponentialRampToValueAtTime(0.001, now + 0.6);

    osc1.connect(warmthFilter);
    osc2.connect(osc2Gain);
    osc2Gain.connect(warmthFilter);
    osc3.connect(osc3Gain);
    osc3Gain.connect(warmthFilter);

    warmthFilter.connect(chimeGain);
    chimeGain.connect(sfxGain);

    osc1.start(now);
    osc2.start(now);
    osc3.start(now);
    osc1.stop(now + 1.95);
    osc2.stop(now + 1.95);
    osc3.stop(now + 0.7);
  }

  function playFireworkPop() {
    if (!isUnlocked() || muted || !whiteNoiseBuffer || !pinkNoiseBuffer) return;
    const now = ctx.currentTime;

    // 1. Concussive sky-burst sub-boom
    const thumpOsc = ctx.createOscillator();
    thumpOsc.type = 'sine';
    thumpOsc.frequency.setValueAtTime(145 + Math.random() * 25, now);
    thumpOsc.frequency.exponentialRampToValueAtTime(32, now + 0.34);

    const thumpGain = ctx.createGain();
    thumpGain.gain.setValueAtTime(0.001, now);
    thumpGain.gain.linearRampToValueAtTime(0.38, now + 0.008);
    thumpGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.40);

    thumpOsc.connect(thumpGain);
    thumpGain.connect(sfxGain);
    thumpOsc.start(now);
    thumpOsc.stop(now + 0.42);

    // 2. Sharp air-crack + rolling Basque valley thunder echo
    const burstSrc = ctx.createBufferSource();
    burstSrc.buffer = pinkNoiseBuffer;
    const burstFilter = ctx.createBiquadFilter();
    burstFilter.type = 'lowpass';
    burstFilter.frequency.setValueAtTime(2200 + Math.random() * 600, now);
    burstFilter.frequency.exponentialRampToValueAtTime(190, now + 0.85);

    const burstGain = ctx.createGain();
    burstGain.gain.setValueAtTime(0.001, now);
    burstGain.gain.linearRampToValueAtTime(0.34, now + 0.009);
    burstGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.92);

    burstSrc.connect(burstFilter);
    burstFilter.connect(burstGain);
    burstGain.connect(sfxGain);
    if (reverbSend) {
      const vTap = ctx.createGain();
      vTap.gain.value = 0.65;
      burstGain.connect(vTap);
      vTap.connect(reverbSend);
    }
    burstSrc.start(now, Math.random() * 1.5, 0.98);

    // 3. Shimmering cascading crackle stars
    const crackleCount = 8;
    for (let i = 0; i < crackleCount; i++) {
      const delay = 0.09 + i * 0.055 + Math.random() * 0.09;
      const startAt = now + delay;

      const sparkSrc = ctx.createBufferSource();
      sparkSrc.buffer = whiteNoiseBuffer;

      const sparkFilter = ctx.createBiquadFilter();
      sparkFilter.type = 'highpass';
      sparkFilter.frequency.setValueAtTime(3000 + Math.random() * 2400, startAt);

      const sparkGain = ctx.createGain();
      sparkGain.gain.setValueAtTime(0.0001, startAt);
      sparkGain.gain.linearRampToValueAtTime(0.08 + Math.random() * 0.07, startAt + 0.003);
      sparkGain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.042);

      sparkSrc.connect(sparkFilter);
      sparkFilter.connect(sparkGain);
      sparkGain.connect(sfxGain);
      sparkSrc.start(startAt, Math.random() * 0.6, 0.055);
    }
  }

  function setDroneWind(intensity = 0) {
    if (disposed || !ctx || !droneWindGain || !droneWindFilter) return;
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
  // 8. Acoustic Gernikako Arbola Guitar & Txistu (Nylon Pluck + Plaza Reverb)
  // ==========================================================================
  function scheduleGuitarPluck(freq, isBass) {
    if (!ctx || !musicGain) return;
    const now = ctx.currentTime;
    const duration = isBass ? 2.25 : 1.55;
    const peakGain = isBass ? 0.36 : 0.25;

    const pluckFilter = ctx.createBiquadFilter();
    pluckFilter.type = 'lowpass';
    pluckFilter.frequency.setValueAtTime(isBass ? 1250 : 2250, now);
    pluckFilter.frequency.exponentialRampToValueAtTime(isBass ? 220 : 390, now + 0.48);
    pluckFilter.Q.value = 0.8;

    const pluckGain = ctx.createGain();
    pluckGain.gain.setValueAtTime(0.0001, now);
    pluckGain.gain.linearRampToValueAtTime(peakGain, now + 0.009);
    pluckGain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    const oscBody = ctx.createOscillator();
    oscBody.type = 'triangle';
    oscBody.frequency.setValueAtTime(freq, now);

    const oscWarm = ctx.createOscillator();
    oscWarm.type = 'sine';
    oscWarm.frequency.setValueAtTime(freq, now);
    const warmMix = ctx.createGain();
    warmMix.gain.value = 0.52;

    // Subtle nylon finger-pluck transient
    if (whiteNoiseBuffer) {
      const nSrc = ctx.createBufferSource();
      nSrc.buffer = whiteNoiseBuffer;
      const nBp = ctx.createBiquadFilter();
      nBp.type = 'bandpass';
      nBp.frequency.value = isBass ? 950 : 1850;
      nBp.Q.value = 2.0;
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.0001, now);
      nGain.gain.linearRampToValueAtTime(0.045, now + 0.003);
      nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.018);
      nSrc.connect(nBp);
      nBp.connect(nGain);
      nGain.connect(pluckFilter);
      nSrc.start(now, Math.random() * 0.5, 0.025);
    }

    oscBody.connect(pluckFilter);
    oscWarm.connect(warmMix);
    warmMix.connect(pluckFilter);
    pluckFilter.connect(pluckGain);
    pluckGain.connect(musicGain);

    oscBody.start(now);
    oscWarm.start(now);
    oscBody.stop(now + duration + 0.05);
    oscWarm.stop(now + duration + 0.05);
  }

  function scheduleTxistuNote(freq) {
    if (!ctx || !musicGain) return;
    const now = ctx.currentTime;
    const duration = TXISTU_STEP_DURATION;

    const fluteGain = ctx.createGain();
    fluteGain.gain.setValueAtTime(0.0001, now);
    fluteGain.gain.linearRampToValueAtTime(0.145, now + 0.13);
    fluteGain.gain.setValueAtTime(0.125, now + duration * 0.55);
    fluteGain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq * 0.992, now);
    osc.frequency.linearRampToValueAtTime(freq, now + 0.085);

    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(freq * 2, now);
    const osc2Gain = ctx.createGain();
    osc2Gain.gain.value = 0.14;

    if (pinkNoiseBuffer) {
      const breathSrc = ctx.createBufferSource();
      breathSrc.buffer = pinkNoiseBuffer;
      const breathFilter = ctx.createBiquadFilter();
      breathFilter.type = 'bandpass';
      breathFilter.frequency.setValueAtTime(freq * 1.5, now);
      breathFilter.Q.value = 3.2;
      const breathGain = ctx.createGain();
      breathGain.gain.setValueAtTime(0.0001, now);
      breathGain.gain.linearRampToValueAtTime(0.032, now + 0.09);
      breathGain.gain.exponentialRampToValueAtTime(0.0001, now + duration * 0.85);

      breathSrc.connect(breathFilter);
      breathFilter.connect(breathGain);
      breathGain.connect(musicGain);
      breathSrc.start(now, Math.random() * 2.0, duration);
    }

    osc.connect(fluteGain);
    osc2.connect(osc2Gain);
    osc2Gain.connect(fluteGain);
    fluteGain.connect(musicGain);

    osc.start(now);
    osc2.start(now);
    osc.stop(now + duration + 0.05);
    osc2.stop(now + duration + 0.05);
  }

  function stepMusicArpeggio() {
    const idx = musicStep % ARPEGGIO_FREQS.length;
    const freq = ARPEGGIO_FREQS[idx];
    const isBass = idx % 6 === 0;
    scheduleGuitarPluck(freq, isBass);

    const txistuFreq = TXISTU_MELODY_FREQS[idx];
    if (txistuFreq > 0) {
      scheduleTxistuNote(txistuFreq);
    }

    musicStep = (musicStep + 1) % ARPEGGIO_FREQS.length;
  }

  // ==========================================================================
  // 9. Environment Controls & Per-Frame Scheduler
  // ==========================================================================
  function setMusicEnabled(enabled) {
    musicEnabled = Boolean(enabled);
    rampGain(musicGain, musicEnabled ? MUSIC_VOLUME : 0, 0.25);
  }

  function setAmbientEnabled(enabled) {
    ambientEnabled = Boolean(enabled);
    rampGain(ambientGain, ambientEnabled ? AMBIENT_VOLUME : 0, 0.25);
  }

  function setMuted(nextMuted) {
    muted = Boolean(nextMuted);
    rampGain(masterGain, muted ? 0 : MASTER_VOLUME, 0.08);
  }

  function setEnvironmentState(state) {
    if (!state) return;
    if (state.timeOfDay) {
      currentTimeOfDay = state.timeOfDay;
    }
    if (state.weather) {
      currentWeather = state.weather;
    }

    const raining = isRainWeather(currentWeather);
    const snowing = isSnowWeather(currentWeather);
    const foggy = currentWeather === 'fog';

    if (rainGain && rainFilter) {
      rampGain(rainGain, raining ? 0.38 : 0, 0.55);
      if (ctx) {
        const targetCutoff = currentTimeOfDay === 'night' ? 1150 : 1580;
        rainFilter.frequency.setTargetAtTime(targetCutoff, ctx.currentTime, 0.5);
      }
    }

    if (breezeGain && breezeFilter) {
      const targetBreeze = snowing ? 0.22 : raining ? 0.18 : foggy ? 0.08 : currentTimeOfDay === 'night' ? 0.10 : 0.14;
      rampGain(breezeGain, targetBreeze, 0.65);
      if (ctx) {
        const targetFreq = snowing ? 260 : currentTimeOfDay === 'night' ? 280 : 360;
        breezeFilter.frequency.setTargetAtTime(targetFreq, ctx.currentTime, 0.6);
      }
    }

    if (foliageGain) {
      const targetFoliage = raining ? 0.075 : snowing ? 0.028 : foggy ? 0.02 : currentTimeOfDay === 'night' ? 0.026 : 0.045;
      rampGain(foliageGain, targetFoliage, 0.65);
    }
  }

  function update(dt) {
    if (disposed || !ctx || ctx.state !== 'running' || muted) return;
    const clampedDt = dt > 0 ? (dt > 0.1 ? 0.1 : dt) : 0;
    if (clampedDt === 0) return;

    if (musicEnabled) {
      musicTimer -= clampedDt;
      if (musicTimer <= 0) {
        stepMusicArpeggio();
        musicTimer = ARPEGGIO_STEP_DURATION;
      }
    }

    if (ambientEnabled) {
      fountainDropTimer -= clampedDt;
      if (fountainDropTimer <= 0) {
        scheduleFountainDroplet();
        fountainDropTimer = 0.22 + Math.random() * 0.52;
      }

      if (isRainWeather(currentWeather)) {
        rainDropTimer -= clampedDt;
        if (rainDropTimer <= 0) {
          scheduleRaindropPatter();
          rainDropTimer = 0.055 + Math.random() * 0.11;
        }
      }

      if (currentTimeOfDay === 'day' || currentTimeOfDay === 'sunset') {
        birdTimer -= clampedDt;
        if (birdTimer <= 0) {
          scheduleSongbird();
          const baseWait = currentTimeOfDay === 'sunset' ? 3.4 : 2.3;
          const weatherSlowdown = isRainWeather(currentWeather) || isSnowWeather(currentWeather) ? 2.4 : 1.0;
          birdTimer = (baseWait + Math.random() * 3.4) * weatherSlowdown;
        }
      } else if (currentTimeOfDay === 'night') {
        cricketTimer -= clampedDt;
        if (cricketTimer <= 0) {
          scheduleCricketChirp();
          cricketTimer = 0.65 + Math.random() * 1.25;
        }
        owlTimer -= clampedDt;
        if (owlTimer <= 0) {
          scheduleNightOwl();
          owlTimer = 14.0 + Math.random() * 16.0;
        }
      }
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    unlocked = false;
    musicStarted = false;

    const stoppable = [rainSource, breezeSource, breezeLfo, foliageSource, droneWindSource, fountainSource, fountainLfo];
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
      rainFilter, rainLowFilter, rainGain,
      breezeFilter, breezeLfoGain, breezeGain,
      foliageFilter, foliageGain,
      droneWindFilter, droneSubFilter, droneWindGain,
      fountainBodyFilter, fountainSparkleFilter, fountainLfoGain, fountainGain,
      reverbSend, reverbConvolver, reverbReturnGain,
      musicGain, ambientGain, sfxGain, masterGain, compressor,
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

    rainSource = breezeSource = breezeLfo = foliageSource = droneWindSource = fountainSource = fountainLfo = null;
    pinkNoiseBuffer = null;
    whiteNoiseBuffer = null;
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
    setMusicEnabled,
    setAmbientEnabled,
    setMuted,
    setEnvironmentState,
    update,
    dispose,
  };
}
