import { writeFile } from 'node:fs/promises';
import { build } from 'vite';
import './design.check.mjs';

// A local ESM package. Consumers provide React and include the stylesheet once.
const parts = [
  'surface',
  'icons',
  'controls',
  'indicators',
  'graphics',
  'instruments',
  'station',
];
const outDir = '../tmp/signaliki';
await build({
  configFile: false,
  build: {
    outDir,
    emptyOutDir: false,
    lib: {
      entry: Object.fromEntries(
        parts.map((id) => [id, 'src/signaliki/' + id + '/index.ts'])
      ),
      formats: ['es'],
      fileName: (_format, id) => id + '.js',
      cssFileName: 'signaliki',
    },
    rollupOptions: { external: ['react', 'react/jsx-runtime'] },
  },
});
const entries = Object.fromEntries(
  parts.map((id) => [
    './' + id,
    { types: './types/' + id + '/index.d.ts', import: './' + id + '.js' },
  ])
);
await writeFile(
  outDir + '/package.json',
  JSON.stringify(
    {
      name: '@signaliki/ui',
      version: '0.0.0',
      private: true,
      type: 'module',
      peerDependencies: { react: '^19.0.0' },
      sideEffects: ['*.css'],
      exports: { ...entries, './style.css': './signaliki.css' },
    },
    null,
    2
  ) + '\n'
);
