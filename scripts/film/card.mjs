#!/usr/bin/env node
// The social card, public/og.jpg: the film's first frame with the name over its sky, 1200x630.
//
//   node scripts/film/card.mjs --frame path/to/first-frame.png
//
// scripts/film/film.mjs gives it the first frame of the film it has just packed. The lettering is set the way the
// page sets its title: white, top left, over the sky the film keeps dark. Needs playwright-core and a local Chrome,
// like the screenshots.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const at = process.argv.indexOf('--frame');
if (at < 0 || !process.argv[at + 1]) {
  console.error('Give the first frame of the film: node scripts/film/card.mjs --frame first.png');
  process.exit(1);
}
const frame = path.resolve(process.argv[at + 1]);
// Inlined: a page set from a string can't load files.
const inline = (file, type) => `data:${type};base64,${fs.readFileSync(file).toString('base64')}`;
const font = inline(path.join(ROOT, 'app/fonts/inter.woff2'), 'font/woff2');
const picture = inline(frame, frame.endsWith('.png') ? 'image/png' : frame.endsWith('.webp') ? 'image/webp' : 'image/jpeg');

const { chromium } = createRequire(path.join(ROOT, 'package.json'))('playwright-core');
const W = 1200, H = 630;
const html = `<!doctype html><meta charset="utf-8"><style>
@font-face { font-family: F; src: url(${font}); font-weight: 100 900; }
* { margin: 0; box-sizing: border-box; }
body { width: ${W}px; height: ${H}px; overflow: hidden; font-family: F; color: #f5f5f7; }
img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: 50% 0; }   /* the lettering stands on the sky: keep all of it */
.title { position: absolute; left: 56px; top: 52px; }
h1 { margin-left: -0.055em; font-size: 168px; font-weight: 700; line-height: .86; letter-spacing: -.045em; }
h1 span { display: block; }
p { margin-top: .9em; font-size: 24px; font-weight: 500; line-height: 1.4; max-width: 13em; }
</style><img src="${picture}"><div class="title"><h1><span>Kevin</span> <span>Cui</span></h1>
<p>Full-stack AI engineer in San Jose, California.</p></div>`;

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: W, height: H } });
await page.setContent(html, { waitUntil: 'load' });
await page.evaluate(() => document.fonts.ready);
const out = path.join(ROOT, 'public/og.jpg');
await page.screenshot({ path: out, type: 'jpeg', quality: 86 });
await browser.close();
console.log(`wrote public/og.jpg from ${frame}, ${(fs.statSync(out).size / 1024).toFixed(0)} KB`);
