#!/usr/bin/env node
// Puts a film on the page: packs both formats into public/film, rewrites lib/film/site.json and the social card.
//
//   node scripts/film/film.mjs                                   the stand-in, plan/animatic_wide.mp4 and _tall.mp4
//   node scripts/film/film.mjs --wide <frames or video> --tall <frames or video>          the real film
//   ... --generated                                              when the walks were generated from keyframes
//
// <frames> is a folder of numbered PNGs, frame 1 first, or a lossless video. FILM_DIR names the film folder
// (plan/camera.json, web/pack.mjs, look/). Needs ffmpeg with libsvtav1 and libx265.
// Extra options go straight to pack.mjs, for example --crf 36.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { filmDir } from './camera.mjs';

const FILM = filmDir();
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'public/film');
const argv = process.argv.slice(2);
const take = (name) => {
  const i = argv.indexOf(`--${name}`);
  if (i < 0) return undefined;
  return argv.splice(i, 2)[1];
};
const wide = take('wide'), tall = take('tall');
// --generated: the walks were generated from keyframes (see site-data.mjs). It is not an option of pack.mjs.
const generated = argv.includes('--generated') ? argv.splice(argv.indexOf('--generated'), 1) : [];
const standIn = !wide && !tall;
if (!standIn && !(wide && tall)) throw new Error('give both --wide and --tall, or neither for the animatic');

const sources = standIn
  ? { wide: path.join(FILM, 'plan/animatic_wide.mp4'), tall: path.join(FILM, 'plan/animatic_tall.mp4') }
  : { wide: path.resolve(wide), tall: path.resolve(tall) };
// The animatic is small and has nothing to gain from a second rendition.
const extra = standIn ? { wide: ['--size', '640x360', '--renditions', 'full'], tall: ['--size', '270x540', '--renditions', 'full'] } : { wide: [], tall: [] };

const run = (file, args) => execFileSync(process.execPath, [file, ...args], { stdio: 'inherit', cwd: ROOT });

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
for (const format of ['wide', 'tall']) {
  run(path.join(FILM, 'web/pack.mjs'), ['--input', sources[format], '--timeline', path.join(FILM, 'plan/camera.json'),
    '--format', format, '--out', OUT, ...extra[format], ...argv]);
}
// The header is measured over every frame of the source, not only the stills.
run(path.join(ROOT, 'scripts/film/site-data.mjs'), ['--wide', sources.wide, '--tall', sources.tall, ...generated]);

if (standIn) {
  run(path.join(ROOT, 'scripts/film/card.mjs'), []);
} else {
  // The card takes the film's own first frame.
  const png = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'card-')), 'first.png');
  const src = sources.wide;
  if (fs.statSync(src).isDirectory()) fs.copyFileSync(path.join(src, fs.readdirSync(src).filter((f) => /\.png$/i.test(f)).sort()[0]), png);
  else execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', src, '-frames:v', '1', png]);
  run(path.join(ROOT, 'scripts/film/card.mjs'), ['--frame', png]);
}
console.log('\nDone: public/film, lib/film/site.json and public/og.jpg are new. Look at the page before you commit them.');
