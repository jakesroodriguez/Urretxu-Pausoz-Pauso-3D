import * as THREE from 'three';

// Urretxu (Gipuzkoa) geographical coordinates & early-March solar declination
const URRETXU_LAT_RAD = THREE.MathUtils.degToRad(43.092);
const MARCH_DECLINATION_RAD = THREE.MathUtils.degToRad(-2.8); // Early March ~21 Mar approach -> ~12h daylight

const C_ZENITH_DAY = new THREE.Color('#2455A6');
const C_ZENITH_GOLD = new THREE.Color('#1F3F73');
const C_ZENITH_NIGHT = new THREE.Color('#020612');

const C_MID_DAY = new THREE.Color('#5C8FC9');
const C_MID_GOLD = new THREE.Color('#6E88B0');
const C_MID_NIGHT = new THREE.Color('#071226');

const C_HORIZ_DAY = new THREE.Color('#EDD4B8');
const C_HORIZ_GOLD = new THREE.Color('#EAAC76');
const C_HORIZ_NIGHT = new THREE.Color('#12203A');

const C_HSUN_DAY = new THREE.Color('#FFDDA8');
const C_HSUN_GOLD = new THREE.Color('#FFA952');
const C_HSUN_NIGHT = new THREE.Color('#1A2E50');

const C_GROUND_DAY = new THREE.Color('#9A8470');
const C_GROUND_GOLD = new THREE.Color('#866D5D');
const C_GROUND_NIGHT = new THREE.Color('#070B14');

const C_SUN_CORE_DAY = new THREE.Color('#FFF8DF');
const C_SUN_CORE_GOLD = new THREE.Color('#FFF0C2');
const C_MOON_CORE = new THREE.Color('#F2F7FF');

const C_SUN_MID_DAY = new THREE.Color('#FFE0A3');
const C_SUN_MID_GOLD = new THREE.Color('#FFBA66');
const C_MOON_MID = new THREE.Color('#CFE2FF');

const C_SUN_CORONA_DAY = new THREE.Color('#F2B778');
const C_SUN_CORONA_GOLD = new THREE.Color('#EB7E38');
const C_MOON_CORONA = new THREE.Color('#6D9AD2');

const C_CLOUD_SUN_DAY = new THREE.Color('#FFE6BE');
const C_CLOUD_SUN_GOLD = new THREE.Color('#FFBE78');
const C_CLOUD_SUN_NIGHT = new THREE.Color('#779FD1');

const C_CLOUD_TOP_DAY = new THREE.Color('#7E9EC4');
const C_CLOUD_TOP_GOLD = new THREE.Color('#6A7FA3');
const C_CLOUD_TOP_NIGHT = new THREE.Color('#0B162C');

const C_CLOUD_BOT_DAY = new THREE.Color('#8F7D72');
const C_CLOUD_BOT_GOLD = new THREE.Color('#7D6660');
const C_CLOUD_BOT_NIGHT = new THREE.Color('#121F38');

const C_CIRRUS_DAY = new THREE.Color('#F7DAC2');
const C_CIRRUS_GOLD = new THREE.Color('#F5B88E');
const C_CIRRUS_NIGHT = new THREE.Color('#44628E');

const C_KEY_DAY = new THREE.Color('#FFE2B4');     // ~4150K warm sunlit warmth even at noon
const C_KEY_GOLD = new THREE.Color('#FFC078');    // ~2650K deep Basque golden hour
const C_KEY_NIGHT = new THREE.Color('#8BB4EE');   // Silver moonlight

const C_HEMI_SKY_DAY = new THREE.Color('#CBD9EC');
const C_HEMI_SKY_GOLD = new THREE.Color('#C4C7DC');
const C_HEMI_SKY_NIGHT = new THREE.Color('#22396A');

const C_HEMI_GND_DAY = new THREE.Color('#9C8066');
const C_HEMI_GND_GOLD = new THREE.Color('#8B6E59');
const C_HEMI_GND_NIGHT = new THREE.Color('#121825');

const C_FILL_DAY = new THREE.Color('#CEE0F2');
const C_FILL_GOLD = new THREE.Color('#C8D4EA');
const C_FILL_NIGHT = new THREE.Color('#2D4674');

const C_FOG_DAY = new THREE.Color('#E3CBB2');
const C_FOG_GOLD = new THREE.Color('#DCA77E');
const C_FOG_NIGHT = new THREE.Color('#0D162B');

const C_TINT_DAY = new THREE.Color('#FFF5E8');
const C_TINT_GOLD = new THREE.Color('#FFDDB8');
const C_TINT_NIGHT = new THREE.Color('#364B73');

function smoothstep(edge0, edge1, x) {
  const u = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return u * u * (3 - 2 * u);
}

/**
 * Returns decimal hour [0, 24) in Urretxu (`Europe/Madrid`).
 */
export function getUrretxuLocalHour(date = new Date()) {
  try {
    const fmt = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Madrid',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
    const parts = fmt.formatToParts(date);
    let hh = 18;
    let mm = 15;
    let ss = 0;
    for (let i = 0; i < parts.length; i += 1) {
      const p = parts[i];
      if (p.type === 'hour') hh = Number(p.value) || 0;
      else if (p.type === 'minute') mm = Number(p.value) || 0;
      else if (p.type === 'second') ss = Number(p.value) || 0;
    }
    if (hh === 24) hh = 0;
    return (((hh + mm / 60 + ss / 3600) % 24) + 24) % 24;
  } catch {
    const h = date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600;
    return ((h % 24) + 24) % 24;
  }
}

export function formatHourHHMM(hourFloat) {
  const wrapped = (((Number.isFinite(hourFloat) ? hourFloat : 18) % 24) + 24) % 24;
  const totalMins = Math.round(wrapped * 60) % 1440;
  const hh = Math.floor(totalMins / 60);
  const mm = totalMins % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

/**
 * Computes physically oriented Sun and Moon 3D direction vectors in Three.js Y-up space
 * tuned so late-afternoon Urretxu azimuth (~17:45-18:45) aligns cleanly with the plaza key light
 * (`(-0.55, 0.28, 0.78)` lighting Ayuntamiento, San Martin, Eroski & Pagoeta).
 */
export function computeCelestialDirections(hourFloat, outSunDir, outMoonDir) {
  const h = (((hourFloat % 24) + 24) % 24);
  // Hour angle H = 0 at 13:15 CET solar noon in Gipuzkoa (longitude + CET offset)
  const solarNoonH = 13.25;
  const H = THREE.MathUtils.degToRad((h - solarNoonH) * 15.0);

  const sinLat = Math.sin(URRETXU_LAT_RAD);
  const cosLat = Math.cos(URRETXU_LAT_RAD);
  const sinDec = Math.sin(MARCH_DECLINATION_RAD);
  const cosDec = Math.cos(MARCH_DECLINATION_RAD);

  const sinAlt = sinLat * sinDec + cosLat * cosDec * Math.cos(H);
  const elevRad = Math.asin(THREE.MathUtils.clamp(sinAlt, -1, 1));
  const cosAlt = Math.max(1e-4, Math.cos(elevRad));

  // Standard solar azimuth: East = -X sunrise -> South = +Z noon -> West/WNW sunset rotated to match plaza orientation
  const east = -cosDec * Math.sin(H);
  const south = cosLat * sinDec - sinLat * cosDec * Math.cos(H);
  // Rotate world azimuth slightly (+32 deg) so afternoon sun rakes across Iparragirre & Gernika landmarks
  const rotAz = THREE.MathUtils.degToRad(32.0);
  const cR = Math.cos(rotAz);
  const sR = Math.sin(rotAz);
  const horizLen = Math.max(1e-4, Math.hypot(east, south));
  const nx = (east / horizLen) * cosAlt;
  const nz = (south / horizLen) * cosAlt;

  const rx = nx * cR - nz * sR;
  const rz = nx * sR + nz * cR;

  outSunDir.set(rx, Math.sin(elevRad), rz).normalize();

  // Moon follows an offset nocturnal ecliptic track (+11.2h phase, +14 deg inclination)
  const Hmoon = THREE.MathUtils.degToRad((h - 1.15) * 15.0);
  const moonDec = THREE.MathUtils.degToRad(11.0);
  const sinAltM = sinLat * Math.sin(moonDec) + cosLat * Math.cos(moonDec) * Math.cos(Hmoon);
  const elevM = Math.asin(THREE.MathUtils.clamp(sinAltM, -1, 1));
  const cosAltM = Math.max(1e-4, Math.cos(elevM));
  const mEast = -Math.cos(moonDec) * Math.sin(Hmoon);
  const mSouth = cosLat * Math.sin(moonDec) - sinLat * Math.cos(moonDec) * Math.cos(Hmoon);
  const mLen = Math.max(1e-4, Math.hypot(mEast, mSouth));
  const mnx = (mEast / mLen) * cosAltM;
  const mnz = (mSouth / mLen) * cosAltM;
  outMoonDir.set(mnx * cR - mnz * sR, Math.sin(elevM), mnx * sR + mnz * cR).normalize();

  return {
    sunElevDeg: THREE.MathUtils.radToDeg(elevRad),
    moonElevDeg: THREE.MathUtils.radToDeg(elevM),
  };
}

/**
 * Evaluates full continuous 24h Urretxu visual & atmospheric state into `targetState`,
 * always keeping a warm golden-hour editorial bias during daytime ("siempre calidez estilo atardecer").
 */
export function evaluateUrretxuSolarState(hourFloat, sceneLightPreset, targetState, scratch = null) {
  const s = scratch || {
    sunDir: new THREE.Vector3(),
    moonDir: new THREE.Vector3(),
    sunCore: new THREE.Color(),
    sunMid: new THREE.Color(),
    sunCorona: new THREE.Color(),
  };

  const { sunElevDeg, moonElevDeg } = computeCelestialDirections(hourFloat, s.sunDir, s.moonDir);

  // Continuous blending factors
  const dayPresence = smoothstep(-5.5, 11.5, sunElevDeg);
  const nightFactor = 1.0 - smoothstep(-6.5, 2.5, sunElevDeg);
  // Golden-hour bell + permanent 0.44 warmth bias so daytime NEVER turns cold/clinical!
  const horizonGoldenBell = Math.exp(-Math.pow((sunElevDeg - 6.0) / 11.5, 2.0));
  const goldenBias = Math.min(1.0, Math.max(0.44, 0.44 + 0.56 * horizonGoldenBell) * (1.0 - nightFactor * 0.85));
  const duskRamp = smoothstep(9.0, -4.5, sunElevDeg);

  // Blend sky dome palette: Warm Basque Day <-> Deep Golden Hour <-> Starlight Midnight
  targetState.zenithColor.copy(C_ZENITH_DAY).lerp(C_ZENITH_GOLD, goldenBias).lerp(C_ZENITH_NIGHT, nightFactor);
  targetState.midSkyColor.copy(C_MID_DAY).lerp(C_MID_GOLD, goldenBias).lerp(C_MID_NIGHT, nightFactor);
  targetState.horizonColor.copy(C_HORIZ_DAY).lerp(C_HORIZ_GOLD, goldenBias).lerp(C_HORIZ_NIGHT, nightFactor);
  targetState.horizonSunColor.copy(C_HSUN_DAY).lerp(C_HSUN_GOLD, goldenBias).lerp(C_HSUN_NIGHT, nightFactor);
  targetState.groundColor.copy(C_GROUND_DAY).lerp(C_GROUND_GOLD, goldenBias).lerp(C_GROUND_NIGHT, nightFactor);

  // Smooth celestial disc & shadow handoff between Sun (above -1.5 deg) and Moon (below -1.5 deg)
  const useMoonAsLight = sunElevDeg < -1.5;
  const activeDir = useMoonAsLight ? s.moonDir : s.sunDir;
  // Prevent grazing horizon shadow artifacts: smoothly clamp minimum shadow Y component cleanly
  targetState.sunDir.copy(useMoonAsLight ? s.moonDir : s.sunDir);
  if (useMoonAsLight && targetState.sunDir.y < 0.08) {
    targetState.sunDir.y = 0.08;
    targetState.sunDir.normalize();
  }
  const shadowDir = activeDir.clone();
  if (shadowDir.y < 0.14) {
    shadowDir.y = 0.14;
    shadowDir.normalize();
  }
  targetState.keyPos.copy(shadowDir).multiplyScalar(72);

  s.sunCore.copy(C_SUN_CORE_DAY).lerp(C_SUN_CORE_GOLD, goldenBias);
  s.sunMid.copy(C_SUN_MID_DAY).lerp(C_SUN_MID_GOLD, goldenBias);
  s.sunCorona.copy(C_SUN_CORONA_DAY).lerp(C_SUN_CORONA_GOLD, goldenBias);
  targetState.sunCore.copy(s.sunCore).lerp(C_MOON_CORE, nightFactor);
  targetState.sunMid.copy(s.sunMid).lerp(C_MOON_MID, nightFactor);
  targetState.sunCorona.copy(s.sunCorona).lerp(C_MOON_CORONA, nightFactor);

  targetState.sunGlowStrength = THREE.MathUtils.lerp(
    0.48 + 0.24 * horizonGoldenBell,
    0.32,
    nightFactor
  );

  targetState.cloudSunColor.copy(C_CLOUD_SUN_DAY).lerp(C_CLOUD_SUN_GOLD, goldenBias).lerp(C_CLOUD_SUN_NIGHT, nightFactor);
  targetState.cloudAmbientTop.copy(C_CLOUD_TOP_DAY).lerp(C_CLOUD_TOP_GOLD, goldenBias).lerp(C_CLOUD_TOP_NIGHT, nightFactor);
  targetState.cloudAmbientBot.copy(C_CLOUD_BOT_DAY).lerp(C_CLOUD_BOT_GOLD, goldenBias).lerp(C_CLOUD_BOT_NIGHT, nightFactor);
  targetState.cirrusColor.copy(C_CIRRUS_DAY).lerp(C_CIRRUS_GOLD, goldenBias).lerp(C_CIRRUS_NIGHT, nightFactor);

  targetState.sunsetFactor = Math.max(0.45 * (1.0 - nightFactor), horizonGoldenBell * (1.0 - nightFactor * 0.5));
  targetState.nightFactor = nightFactor;
  targetState.envIntensity = THREE.MathUtils.lerp(0.64, 0.34, nightFactor);

  // Key directional light: zero-flicker smooth handoff between sun & moon near -1.5 deg!
  const sunFadeOut = smoothstep(-2.0, 2.5, sunElevDeg);
  const moonFadeIn = smoothstep(-0.5, -5.0, sunElevDeg) * smoothstep(-4.0, 12.0, moonElevDeg);
  const baseKeyInt = sceneLightPreset?.keyIntensity ?? 3.25;
  const sunIntensity = baseKeyInt * (0.72 + 0.28 * dayPresence) * sunFadeOut;
  const moonIntensity = 0.46 * moonFadeIn;

  if (useMoonAsLight) {
    targetState.keyColor.copy(C_KEY_NIGHT);
    targetState.keyIntensity = Math.max(0.26, moonIntensity);
  } else {
    targetState.keyColor.copy(C_KEY_DAY).lerp(C_KEY_GOLD, goldenBias);
    targetState.keyIntensity = Math.max(0.18, sunIntensity);
  }

  targetState.hemiSky.copy(C_HEMI_SKY_DAY).lerp(C_HEMI_SKY_GOLD, goldenBias).lerp(C_HEMI_SKY_NIGHT, nightFactor);
  targetState.hemiGround.copy(C_HEMI_GND_DAY).lerp(C_HEMI_GND_GOLD, goldenBias).lerp(C_HEMI_GND_NIGHT, nightFactor);
  targetState.hemiIntensity = THREE.MathUtils.lerp(sceneLightPreset?.hemiIntensity ?? 0.58, 0.36, nightFactor);

  targetState.fillColor.copy(C_FILL_DAY).lerp(C_FILL_GOLD, goldenBias).lerp(C_FILL_NIGHT, nightFactor);
  targetState.fillIntensity = THREE.MathUtils.lerp(sceneLightPreset?.fillIntensity ?? 0.22, 0.16, nightFactor);
  if (sceneLightPreset?.fillPos) {
    targetState.fillPos.copy(sceneLightPreset.fillPos);
  }

  targetState.fogColor.copy(C_FOG_DAY).lerp(C_FOG_GOLD, goldenBias).lerp(C_FOG_NIGHT, nightFactor);
  targetState.fogDensity = THREE.MathUtils.lerp(0.0024 + 0.0012 * horizonGoldenBell, 0.0062, nightFactor);
  targetState.exposure = THREE.MathUtils.lerp(1.02, 0.98, nightFactor);

  targetState.lanternLightIntensity = 3.8 * duskRamp;
  targetState.lanternEmissiveIntensity = 0.22 + 1.45 * duskRamp;
  targetState.cloudTint.copy(C_TINT_DAY).lerp(C_TINT_GOLD, goldenBias).lerp(C_TINT_NIGHT, nightFactor);

  // Categorical compatibility string + continuous weights for GI/Post/Audio/Windows
  let categoricalMode = 'day';
  if (nightFactor > 0.65) {
    categoricalMode = 'night';
  } else if (horizonGoldenBell > 0.55 || sunElevDeg < 12.5) {
    categoricalMode = 'sunset';
  }

  return {
    hour: (((hourFloat % 24) + 24) % 24),
    formatted: formatHourHHMM(hourFloat),
    sunElevDeg,
    moonElevDeg,
    dayPresence,
    goldenBias,
    duskRamp,
    nightFactor,
    categoricalMode,
    // Volumetric god rays peak cleanly during sunlit & golden hours
    godRayStrength: (1.0 - nightFactor) * (0.35 + 0.65 * horizonGoldenBell) * smoothstep(0.5, 5.5, sunElevDeg),
    sunBounceStrength: (1.0 - smoothstep(0.0, 0.85, nightFactor)) * (0.65 + 0.45 * goldenBias),
    nightGiStrength: duskRamp,
    skyWorldDir: s.sunDir.clone(),
  };
}
