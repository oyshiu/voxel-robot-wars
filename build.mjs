import * as esbuild from 'esbuild';
import fs from 'fs';
const r = await esbuild.build({ entryPoints: ['src/main.js'], bundle: true, minify: true, format: 'iife', write: false, target: 'es2020', legalComments: 'none' });
const js = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const html = fs.readFileSync('src/index.html', 'utf8');
const i = html.indexOf('/*BUNDLE*/');
fs.mkdirSync('dist', { recursive: true });
fs.writeFileSync('dist/index.html', html.slice(0, i) + js + html.slice(i + 10));
console.log('built', (fs.statSync('dist/index.html').size / 1024).toFixed(0) + ' KB');
