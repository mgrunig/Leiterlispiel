// Bündelt das ganze Spiel in eine einzige HTML Datei, die ohne Server läuft.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';

const read = (name) => readFile(new URL(name, import.meta.url), 'utf8');

function replaceOnce(text, search, value) {
  if (text.split(search).length !== 2) throw new Error(`Nicht genau einmal in index.html: ${search}`);
  return text.replace(search, () => value);
}

const bundle = await build({
  entryPoints: ['src/main.js'],
  absWorkingDir: import.meta.dirname,
  alias: { three: './vendor/three.module.js' },
  bundle: true,
  minify: true,
  write: false,
  format: 'iife', // Module sind bei file:// gesperrt, ein klassisches Skript nicht
  target: 'es2022',
  charset: 'utf8',
  legalComments: 'none',
});
const script = bundle.outputFiles[0].text.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
const [css, icon, license] = await Promise.all(['style.css', 'icon.svg', 'vendor/THREE-LICENSE.txt'].map(read));

let html = await read('index.html');
html = replaceOnce(html, '<!DOCTYPE html>', `<!DOCTYPE html>\n<!--\nEnthält three.js (https://threejs.org)\n\n${license.trim()}\n-->`);
html = replaceOnce(html, 'href="icon.svg"', `href="data:image/svg+xml,${encodeURIComponent(icon.trim())}"`);
html = replaceOnce(html, '<link rel="stylesheet" href="style.css">', `<style>\n${css}</style>`);
html = replaceOnce(html, '  <script type="importmap">{ "imports": { "three": "./vendor/three.module.js" } }</script>\n', '');
html = replaceOnce(html, '  <script type="module" src="src/main.js"></script>\n', '');
html = replaceOnce(html, '</body>', `<script>${script}</script>\n</body>`);

await mkdir(new URL('dist/', import.meta.url), { recursive: true });
await writeFile(new URL('dist/Leiterlispiel.html', import.meta.url), html);
console.log(`dist/Leiterlispiel.html, ${Math.round(Buffer.byteLength(html) / 1024)} KB`);
