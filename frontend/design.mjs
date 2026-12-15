import './design.check.mjs';
import { mkdir, writeFile } from 'node:fs/promises';
import { build } from 'vite';
import react from '@vitejs/plugin-react';

// A single offline file for reviewing motion on a phone or desktop.
const [{ output }] = await build({
  configFile: false,
  plugins: [react()],
  define: { 'process.env.NODE_ENV': '"production"' },
  build: {
    write: false,
    lib: {
      entry: 'src/design-preview/app/main.tsx',
      formats: ['iife'],
      name: 'SignalikiPreview',
    },
  },
});
const css = output.find((file) => file.fileName.endsWith('.css')).source;
const js = output.find((file) => file.type === 'chunk').code;
const folder = '../tmp/design';
await mkdir(folder, { recursive: true });
await writeFile(
  folder + '/index.html',
  `<!doctype html>
<html lang="ru"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Сигналики · Signaliki</title>
<style>${css}</style>
</head><body style="margin:0"><div id="root"></div>
<script>${js.replace(/<\/script/gi, '<\\/script')}</script></body></html>`
);
console.log('Open tmp/design/index.html from the repository root.');
