import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';

let sharedDracoLoader = null;

/**
 * Returns a process-wide singleton DRACOLoader so all GLB loaders share one
 * Draco worker pool and THREE.Cache instead of spawning/destroying multiple pools.
 */
export function getSharedDracoLoader() {
  THREE.Cache.enabled = true;
  if (!sharedDracoLoader) {
    sharedDracoLoader = new DRACOLoader();
    sharedDracoLoader.setDecoderPath('./draco/');
    const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
    sharedDracoLoader.setWorkerLimit(Math.min(4, Math.max(2, cores)));
    sharedDracoLoader.preload();
  }
  return sharedDracoLoader;
}

/**
 * Creates a GLTFLoader pre-attached to the shared singleton DRACOLoader.
 */
export function createSharedGLTFLoader() {
  const loader = new GLTFLoader();
  loader.setDRACOLoader(getSharedDracoLoader());
  return loader;
}
