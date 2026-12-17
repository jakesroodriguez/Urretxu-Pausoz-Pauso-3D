import { Vector3 } from 'three';
import iparragirreLight from './iparragirre-light.json';
import iparragirreSky from './iparragirre-sky.json';
import pagoetaLight from './pagoeta-light.json';
import pagoetaSky from './pagoeta-sky.json';
import santaBarbaraLight from './santa-barbara-light.json';
import santaBarbaraSky from './santa-barbara-sky.json';

export { DEFAULT_SCENE_ID, DEFAULT_TIME_OF_DAY } from './defaults.js';

function createGoldenHourPreset(light, sky) {
  const { sunDirection, fillPosition, ...lighting } = light.web;
  const sunDir = new Vector3(...sunDirection).normalize();
  return {
    ...sky.web,
    ...lighting,
    sunDir,
    keyPos: sunDir.clone().multiplyScalar(72),
    fillPos: new Vector3(...fillPosition),
    sunsetFactor: 1,
    nightFactor: 0,
    lanternLightIntensity: 0,
    lanternEmissiveIntensity: 0.35,
    cloudTint: sky.web.cloudSunColor,
  };
}

export const GOLDEN_HOUR_PRESETS = {
  'iparragirre-plaza': createGoldenHourPreset(iparragirreLight, iparragirreSky),
  'pagoeta-plaza': createGoldenHourPreset(pagoetaLight, pagoetaSky),
  'santa-barbara': createGoldenHourPreset(santaBarbaraLight, santaBarbaraSky),
  'gernikako-arbola-plaza': createGoldenHourPreset(iparragirreLight, iparragirreSky),
};
