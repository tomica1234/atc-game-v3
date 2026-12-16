import { createServer } from 'vite';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdir, writeFile } from 'node:fs/promises';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const server = await createServer({
  configFile: resolve(root, 'vite.config.ts'),
  root,
  appType: 'custom',
  logLevel: 'error',
  optimizeDeps: { noDiscovery: true, include: [], entries: [] },
  server: { middlewareMode: true },
});

try {
  const { buildRadioRecordingCatalog } = await server.ssrLoadModule('/src/tower/radio-catalog.ts');
  const phrases = buildRadioRecordingCatalog();
  const directory = resolve(root, 'scripts/radio');
  await mkdir(directory, { recursive: true });
  await writeFile(resolve(directory, 'phrases.json'), JSON.stringify(phrases));
  process.stdout.write(`Wrote ${phrases.length} radio phrases to ${directory}\n`);
} finally {
  await server.close();
}
