import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { computeBoundsTree, disposeBoundsTree, acceleratedRaycast } from 'three-mesh-bvh';
import { getSharedKtx2Loader, getSharedMeshoptDecoder } from './sharedKtx2.js';

let bvhPatched = false;
export function ensureGlobalBvhRaycast() {
  if (bvhPatched) return;
  bvhPatched = true;
  THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
  THREE.BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree;
  THREE.Mesh.prototype.raycast = acceleratedRaycast;
}

let sharedDracoLoader = null;

/**
 * Returns a process-wide singleton DRACOLoader so all GLB loaders share one
 * Draco worker pool and THREE.Cache instead of spawning/destroying multiple pools.
 */
export function getSharedDracoLoader() {
  THREE.Cache.enabled = true;
  ensureGlobalBvhRaycast();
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
 * Creates a GLTFLoader pre-attached to shared Draco, KTX2 (BasisU), and Meshopt decoders.
 */
export function createSharedGLTFLoader(renderer = null) {
  ensureGlobalBvhRaycast();
  const loader = new GLTFLoader();
  loader.setDRACOLoader(getSharedDracoLoader());
  loader.setKTX2Loader(getSharedKtx2Loader(renderer));
  loader.setMeshoptDecoder(getSharedMeshoptDecoder());
  return loader;
}
