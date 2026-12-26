import * as THREE from 'three';
import { MeshBVH, CENTER } from 'three-mesh-bvh';

self.onmessage = (event) => {
  const { id, positionsBuffer } = event.data || {};
  if (!positionsBuffer) {
    self.postMessage({ id, error: 'Missing positionsBuffer' });
    return;
  }
  try {
    const positions = new Float32Array(positionsBuffer);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const bvh = new MeshBVH(geometry, { strategy: CENTER, maxLeafTris: 16 });
    const serialized = MeshBVH.serialize(bvh);

    const transferSet = new Set([positions.buffer]);
    for (let i = 0; i < serialized.roots.length; i++) {
      if (serialized.roots[i] instanceof ArrayBuffer) {
        transferSet.add(serialized.roots[i]);
      }
    }
    if (serialized.index?.buffer instanceof ArrayBuffer) {
      transferSet.add(serialized.index.buffer);
    }
    const transferList = Array.from(transferSet);

    self.postMessage(
      {
        id,
        positionsBuffer: positions.buffer,
        serialized,
      },
      transferList
    );
  } catch (err) {
    self.postMessage({
      id,
      error: err?.message || String(err),
    });
  }
};
