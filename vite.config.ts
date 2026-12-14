import { defineConfig } from 'vitest/config';

export default defineConfig({
  // GitHub Pages serves the game from a subpath.
  base: '/atc-game-v3/',
  // Discover the lazy 3D module and all of its shared Three.js entry points
  // up front. A second dependency pass would reload a shift on first launch.
  optimizeDeps: {
    include: [
      'three',
      'three/addons/loaders/HDRLoader.js',
      'three/addons/geometries/RoundedBoxGeometry.js',
      'three/addons/utils/BufferGeometryUtils.js',
    ],
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
    sourcemap: true,
  },
  server: {
    port: 5173,
  },
  test: {
    globals: true,
    environment: 'node',
    include: ['test/**/*.test.ts'],
    exclude: ['test/e2e/**', 'node_modules/**', 'dist/**'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      include: ['src/**/*.ts'],
      exclude: ['src/**/index.ts', 'src/ui/**', 'src/rendering/**'],
    },
  },
});
