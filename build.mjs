import { build } from 'esbuild';
import fs from 'node:fs';

fs.rmSync('www', { recursive: true, force: true });
fs.mkdirSync('www/lib', { recursive: true });
fs.copyFileSync('node_modules/maplibre-gl/dist/maplibre-gl.js', 'www/lib/maplibre-gl.js');
fs.copyFileSync('node_modules/maplibre-gl/dist/maplibre-gl.css', 'www/lib/maplibre-gl.css');
fs.copyFileSync('index.html', 'www/index.html');
fs.copyFileSync('style.css', 'www/style.css');
await build({
  entryPoints: ['app.js'],
  bundle: true,
  minify: true,
  format: 'iife',
  target: 'chrome90',
  outfile: 'www/app.js',
  logLevel: 'warning',
});
console.log('www/ gebaut');
