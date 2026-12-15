import { defineConfig } from 'vitest/config';
import { createReadStream, statSync } from 'node:fs';
import { resolve } from 'node:path';

export default defineConfig({
  // Local-only aircraft assets are outside public/ and never copied into dist.
  plugins: [
    {
      name: 'private-aircraft-cache',
      configureServer(server) {
        server.middlewares.use('/atc-game-v3/__aircraft', (req, res, next) => {
          const name = req.url?.split('?')[0]?.slice(1);
          if (!name || !/^[A-Z0-9]+(?:-[A-Z0-9]+)?\.(glb|png)$/.test(name)) {
            next();
            return;
          }
          const path = resolve('.aircraft-cache', name);
          try {
            const stat = statSync(path);
            if (!stat.isFile()) throw new Error('not a file');
            res.setHeader('Content-Type', name.endsWith('.glb') ? 'model/gltf-binary' : 'image/png');
            res.setHeader('Content-Length', stat.size);
            res.setHeader('Cache-Control', 'private, no-store');
            createReadStream(path).pipe(res);
          } catch {
            res.statusCode = 404;
            res.end('Aircraft asset not imported');
          }
        });
      },
    },
  ],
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
