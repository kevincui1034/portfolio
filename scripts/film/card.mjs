#!/usr/bin/env node
// The social card, public/og.jpg: the first room with the name on its wall, 1200x630.
//
//   node scripts/film/card.mjs [--frame path/to/first-frame.png]
//
// Until the film is rendered the frame is the look reference (look/first_1.png). Give it the film's first frame
// (scripts/film/film.mjs does) and the lettering lands where it sits on the page: the place on the wall comes from
// lib/film/site.json. Needs playwright-core and a local Chrome, like the screenshots.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { filmDir } from './camera.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const arg = (name) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined; };
const frame = path.resolve(arg('frame') ?? path.join(filmDir(), 'look/first_1.png'));
const site = JSON.parse(fs.readFileSync(path.join(ROOT, 'lib/film/site.json'), 'utf8'));
// The look reference wasn't shot with the film's camera: its bare wall starts right of the curtain.
const [u0, , u1] = site.name.wide.box;
const left = Number(arg('left') ?? (arg('frame') ? u0 : 0.165));
// Inlined: a page set from a string can't load files.
const inline = (file, type) => `data:${type};base64,${fs.readFileSync(file).toString('base64')}`;
const font = inline(path.join(ROOT, 'app/fonts/inter.woff2'), 'font/woff2');
const picture = inline(frame, frame.endsWith('.png') ? 'image/png' : frame.endsWith('.webp') ? 'image/webp' : 'image/jpeg');

const { chromium } = createRequire(path.join(ROOT, 'package.json'))('playwright-core');
const W = 1200, H = 630;
const html = `<!doctype html><meta charset="utf-8"><style>
@font-face { font-family: F; src: url(${font}); font-weight: 100 900; }
* { margin: 0; box-sizing: border-box; }
body { width: ${W}px; height: ${H}px; overflow: hidden; container-type: size; font-family: F; }
img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.wall {
  --px: max(calc(100cqw / 1920), calc(100cqh / 1080));
  --film-x: calc((100cqw - 1920 * var(--px)) / 2); --film-y: calc((100cqh - 1080 * var(--px)) / 2);
  --left: max(48px, calc(var(--film-x) + ${left} * 1920 * var(--px)));
  --right: calc(var(--film-x) + ${u1} * 1920 * var(--px));
  --top: 60px; --bottom: calc(var(--film-y) + 0.44 * 1080 * var(--px));
  --size: min(calc((var(--right) - var(--left)) / 2.75), calc((var(--bottom) - var(--top)) / 1.72));
  position: absolute; left: var(--left); top: var(--top); mix-blend-mode: multiply;
}
h1 { margin-left: -0.055em; color: #4a3b2c; font-size: var(--size); font-weight: 700; line-height: .86; letter-spacing: -.045em; }
h1 span { display: block; }
p { margin-top: .9em; color: #3a2d20; font-size: 24px; font-weight: 500; line-height: 1.4; max-width: 11em; }
</style><img src="${picture}"><div class="wall"><h1><span>Kevin</span> <span>Cui</span></h1>
<p>Full-stack AI engineer in San Jose, California.</p></div>`;

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: W, height: H } });
await page.setContent(html, { waitUntil: 'load' });
await page.evaluate(() => document.fonts.ready);
const out = path.join(ROOT, 'public/og.jpg');
await page.screenshot({ path: out, type: 'jpeg', quality: 86 });
await browser.close();
console.log(`wrote public/og.jpg from ${frame}, ${(fs.statSync(out).size / 1024).toFixed(0)} KB`);
