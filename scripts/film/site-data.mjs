#!/usr/bin/env node
// Reads the film's plan.json and the packed manifest and writes lib/film/site.json, everything the page needs to
// know about the film: the holds and the moves between them, the frame each level begins on, the corner its card
// takes, and its still.
//
//   FILM_DIR=<the film folder> node scripts/film/site-data.mjs
//
// Run it after packing (scripts/film/film.mjs does both): the stills' names come from the packed manifest.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPlan } from './camera.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'lib/film/site.json');
const MANIFEST = path.join(ROOT, 'public/film/manifest.json');

// Scroll lengths in screens: a rest, a climb to the next level, and the pull-back to the boss.
const SCREENS = { hold: 0.9, move: 1.2, finale: 2 };
// Frames over which a card fades in before its hold, and out after it.
const FADE = 30;

const plan = readPlan();
const formats = Object.keys(plan.formats);
const manifest = fs.existsSync(MANIFEST) ? JSON.parse(fs.readFileSync(MANIFEST, 'utf8')) : null;
if (!manifest) console.warn('  no packed film in public/film yet: the stills are left empty');

const fail = (message) => { console.error(`plan.json: ${message}`); process.exit(1); };

// plan.json counts frames from 1 and names a hold by its first and last frame. The page counts from 0 and names
// it by its first frame and the one after its last.
const levels = plan.levels.map((level, i) => ({
  id: level.id,
  gear: level.gear ?? null,
  card: level.card?.wide ?? 'right',
  hold: [level.hold[0] - 1, level.hold[1]],
  enter: level.enter - 1,
  still: Object.fromEntries(formats.map((f) => {
    const url = manifest?.formats?.[f]?.stills?.[i]?.url;
    return [f, url ? `/film/${url}` : null];
  })),
  focus: Object.fromEntries(formats.map((f) => [f, level.focus?.[f] ?? [0.5, 0.5]])),
}));

if (new Set(levels.map((l) => l.id)).size !== levels.length) fail('two levels share an id');
if (levels[0].hold[0] !== 0 || levels[0].enter !== 0) fail('the first level must start on frame 1');
if (levels.at(-1).hold[1] !== plan.frames) fail(`the last hold must end on frame ${plan.frames}`);
levels.forEach((level, i) => {
  if (!i) return;
  const before = levels[i - 1];
  if (level.hold[0] <= before.hold[1]) fail(`${level.id} has no move before it`);
  if (level.enter < before.hold[1] || level.enter > level.hold[0]) fail(`${level.id} must begin during the move before its hold`);
});
if (manifest) {
  const packed = manifest.holds.map((h) => h.room).join(' ');
  if (packed !== levels.map((l) => l.id).join(' ')) fail(`the packed film has the holds "${packed}"`);
}

const timeline = [];
levels.forEach((level, i) => {
  if (i) timeline.push({ from: levels[i - 1].hold[1], to: level.hold[0], screens: i === levels.length - 1 ? SCREENS.finale : SCREENS.move });
  timeline.push({ hold: i, from: level.hold[0], to: level.hold[1], screens: SCREENS.hold });
});

fs.writeFileSync(OUT, `${JSON.stringify({ frames: plan.frames, fps: plan.fps, size: plan.formats, fade: FADE, levels, timeline })}\n`);
const screens = timeline.reduce((sum, part) => sum + part.screens, 0);
console.log(`wrote lib/film/site.json: ${levels.length} levels, ${plan.frames} frames, ${screens.toFixed(1)} screens of scroll`);
