import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

let sharedKtx2Loader = null;
let supportDetected = false;

/**
 * Returns a process-wide singleton KTX2Loader (Basis Universal GPU textures).
 * Calling detectSupport(renderer) once guarantees ASTC/BC7/ETC2 capability probing.
 */
export function getSharedKtx2Loader(renderer = null) {
  if (!sharedKtx2Loader) {
    sharedKtx2Loader = new KTX2Loader();
    sharedKtx2Loader.setTranscoderPath('./basis/');
    const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
    sharedKtx2Loader.setWorkerLimit(Math.min(4, Math.max(2, cores)));
  }
  if (renderer && !supportDetected) {
    sharedKtx2Loader.detectSupport(renderer);
    supportDetected = true;
  }
  return sharedKtx2Loader;
}

export function getSharedMeshoptDecoder() {
  return MeshoptDecoder;
}

export function disposeSharedKtx2Loader() {
  if (sharedKtx2Loader) {
    sharedKtx2Loader.dispose();
    sharedKtx2Loader = null;
    supportDetected = false;
  }
}
