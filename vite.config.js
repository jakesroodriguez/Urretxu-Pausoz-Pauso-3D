import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalized = id.replace(/\\/g, '/');

          if (
            normalized.includes('/node_modules/three/') ||
            normalized.includes('/node_modules/three-mesh-bvh/')
          ) {
            return 'three-vendor';
          }

          if (
            normalized.includes('/src/scene/') ||
            normalized.includes('/src/player/') ||
            normalized.includes('/src/gameplay/introFlyIn') ||
            normalized.includes('/src/gameplay/fpvMotionBlur') ||
            normalized.includes('/src/utils/sharedDraco')
          ) {
            return 'plaza-core';
          }

          if (
            normalized.includes('/src/life/') ||
            normalized.includes('/src/weather/') ||
            normalized.includes('/src/night/')
          ) {
            return 'plaza-life';
          }

          if (
            normalized.includes('/src/photo/') ||
            normalized.includes('/src/audio/') ||
            normalized.includes('/src/poi/') ||
            normalized.includes('/src/controls/touchControls')
          ) {
            return 'plaza-tools';
          }

          return undefined;
        },
      },
    },
  },
  server: {
    host: true,
    port: 5173,
  },
});
