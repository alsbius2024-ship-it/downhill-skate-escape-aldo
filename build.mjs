// Bundles src/ into one self-contained page: dist/index.html. Run: npm run build
import { build } from 'esbuild'; import fs from 'node:fs';
const r = await build({ entryPoints: ['src/main.js'], bundle: true, format: 'iife', write: false, minifySyntax: false, legalComments: 'none', target: 'es2022', charset: 'utf8' });
const js = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script'), css = fs.readFileSync('src/style.css', 'utf8');
fs.mkdirSync('dist', { recursive: true }); fs.writeFileSync('dist/index.html', fs.readFileSync('src/index.html', 'utf8').replace('/*CSS*/', () => css).replace('/*JS*/', () => js)); console.log('dist/index.html', (fs.statSync('dist/index.html').size / 1e6).toFixed(2), 'MB');
