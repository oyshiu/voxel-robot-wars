// Checks what online play needs.
//   npm run online               the same fight in Node and in Chromium, then two copies over a bad connection
//   npm run online -- --as-is    with the Math of the browser instead of tools/samemath.js
//   npm run online -- --secs 90  longer fights (default 30)
// Needs Chromium: set CHROME to its path if it is not found. Ends with an error if anything differs.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import vm from 'node:vm';
import * as esbuild from 'esbuild';

const { values: o } = parseArgs({ options: { 'as-is': { type: 'boolean' }, secs: { type: 'string', default: '30' } } }), secs = +o.secs, LINE = { ms: 60, jitter: 60, loss: 0.05 };
const here = fileURLToPath(new URL('.', import.meta.url)), chrome = process.env.CHROME || ['/opt/pw-browsers/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => existsSync(p));
if (!chrome) { console.error('Set CHROME to the path of Chrome or Chromium.'); process.exit(1); }
// samemath has to come first: a bundle keeps its own copy of Math.pow for the ** sign, which target es2015 turns into Math.pow
const pack = async (contents, options) => (await esbuild.build({ stdin: { contents, resolveDir: here }, bundle: true, format: 'iife', write: false, ...options })).outputFiles[0].text;
const code = (o['as-is'] ? '' : await pack("import { sameMath } from './samemath.js'; sameMath();", {})) + await pack("export * from './onlinefights.js';", { globalName: 'fights', target: 'es2015', supported: { 'async-await': true, bigint: true, destructuring: true, 'for-of': true, generator: true, class: true } });
vm.runInThisContext(code); const { fights } = globalThis; await fights.init(); let bad = 0;
const say = (name, a, b, more = '') => { const n = Math.min(a.length, b.length), k = a.findIndex((v, i) => i < n && v !== b[i]); if (k >= 0 || !n) bad++; console.log(`${k >= 0 || !n ? `DIFFERS after ${(k + 1) / 2} s` : 'same'.padEnd(6)}  ${name}${more}`); };

console.log(`The same fight in Node and in Chromium, ${secs} s each`);
const { default: puppeteer } = await import('puppeteer-core'), browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
try {
  const page = await browser.newPage(); await page.addScriptTag({ content: code }); await page.evaluate(() => fights.init());
  for (let n = 0; n < fights.count; n++) { const a = fights.replay(n, secs), b = await page.evaluate((n, secs, log) => fights.replay(n, secs, log).marks, n, secs, a.log); say(a.name, a.marks, b); }
} finally { await browser.close(); }
console.log(`\nTwo copies that only send their controls: ${LINE.ms} to ${LINE.ms + LINE.jitter} ms away, ${LINE.loss * 100}% of messages lost`);
for (let n = 0; n < 8; n++) { const { name, marks: [a, b], waits } = fights.apart(n, secs, LINE); say(name, a, b, `, waited ${waits.length} times, longest ${Math.round(Math.max(0, ...waits))} ms`); }
console.log(bad ? `\n${bad} fights differ` : '\nEverything stayed the same'); process.exitCode = bad ? 1 : 0;
