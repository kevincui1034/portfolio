#!/usr/bin/env node
// Puts a film on the page: packs both formats into public/film, rewrites lib/film/site.json and the social card.
//
//   node scripts/film/film.mjs                                   the stand-in, plan/animatic_wide.mp4 and _tall.mp4
//   node scripts/film/film.mjs --wide <frames or video> --tall <frames or video>          the real film
//   node scripts/film/film.mjs --wide <frames or video>          one format real, the other still the stand-in
//
// <frames> is a folder of numbered PNGs, frame 1 first, or a lossless video. FILM_DIR names the film folder
// (plan/plan.json, plan/camera.json, web/pack.mjs). Needs ffmpeg with libsvtav1 and libx265.
// Extra options go straight to pack.mjs for the real formats, for example --crf 36, or --pixel 4 --fade 3 for
// pixel art whose cells are four film pixels across and whose holds already end where they begin.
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
const given = { wide: take('wide'), tall: take('tall') };
// The manifest has one list of holds for both formats, so how a hold's loop closes goes to both.
const fade = take('fade');
const both = fade ? ['--fade', fade] : [];
// A format without its own film plays the animatic. That is flat grey boxes: half size and one rendition are plenty.
const STAND_IN = { wide: ['--size', '960x540', '--renditions', 'full'], tall: ['--size', '432x864', '--renditions', 'full'] };
const sources = {}, extra = {};
for (const format of ['wide', 'tall']) {
  sources[format] = given[format] ? path.resolve(given[format]) : path.join(FILM, `plan/animatic_${format}.mp4`);
  extra[format] = given[format] ? argv : STAND_IN[format];
}

const run = (file, args) => execFileSync(process.execPath, [file, ...args], { stdio: 'inherit', cwd: ROOT });

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
for (const format of ['wide', 'tall']) {
  run(path.join(FILM, 'web/pack.mjs'), ['--input', sources[format], '--timeline', path.join(FILM, 'plan/camera.json'),
    '--format', format, '--out', OUT, ...both, ...extra[format]]);
}
run(path.join(ROOT, 'scripts/film/site-data.mjs'), []);

// The card takes the film's own first frame.
const png = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'card-')), 'first.png');
const src = sources.wide;
if (fs.statSync(src).isDirectory()) fs.copyFileSync(path.join(src, fs.readdirSync(src).filter((f) => /\.png$/i.test(f)).sort()[0]), png);
else execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', src, '-frames:v', '1', png]);
run(path.join(ROOT, 'scripts/film/card.mjs'), ['--frame', png]);
console.log('\nDone: public/film, lib/film/site.json and public/og.jpg are new. Look at the page before you commit them.');
