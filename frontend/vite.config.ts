import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const name = process.env.STATION_SITE || 'default';
if (!/^[a-z][a-z0-9-]*$/.test(name)) throw new Error('Invalid STATION_SITE');
const source = readFileSync(
  new URL('./sites/' + name + '/site.json', import.meta.url),
  'utf8'
);
const site = JSON.parse(source);
if (typeof site.chat !== 'boolean' || !site.title || !site.room)
  throw new Error('Incomplete site');
export default defineConfig({
  plugins: [
    react(),
    {
      name: 'station-site',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'site.json', source });
      },
    },
  ],
  build: {
    rollupOptions: { input: ['index.html', 'radio.html'] },
  },
  define: {
    __SITE__: JSON.stringify(site),
    __CHAT__: JSON.stringify(site.chat),
  },
  server: {
    port: 3004,
    proxy: { '/api': 'http://127.0.0.1:8090' },
  },
});
