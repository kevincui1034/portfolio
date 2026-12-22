#!/usr/bin/env node
// Reads the film's plan.json and camera.json and writes lib/film/site.json, everything the page needs to know about the
// film: the holds and walks, the floor plan, where the name sits on the wall in every frame it is seen, how each
// label drifts in and out, and which way the header turns in each room.
//
//   FILM_DIR=<the film folder> node scripts/film/site-data.mjs [--wide <frames or video> --tall <frames or video>] [--generated]
//
// --generated: the pictures between the holds were generated from keyframes, so the camera there is not the plan's.
// The holds still match it. The name then lets go of the wall as the first walk starts, and the cards fade without drifting.
//
// Run it after packing (scripts/film/film.mjs does both): the header's tone is measured on the packed stills.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lens, readFilm } from './camera.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'lib/film/site.json');
const MANIFEST = path.join(ROOT, 'public/film/manifest.json');

const { plan, camera } = readFilm();

const SIZE = { wide: camera.formats.wide.resolution, tall: camera.formats.tall.resolution };
const FORMATS = Object.keys(SIZE);
const first = camera.frame_start;                    // camera.json counts from 1, the player from 0
const frames = camera.frame_end - first + 1;
const order = plan.order;
const rooms = plan.rooms;
const at = (f, format) => lens(camera.frames[Math.max(0, Math.min(frames - 1, f))][format], SIZE[format]);
const q = (n) => Math.round(n * 1e4);               // picture coordinates are stored in ten-thousandths
const r2 = (n) => Math.round(n * 100) / 100;

// Scroll lengths in screens, from PAGE.md.
const SCREENS = { hold: 0.9, walk: 1.2, lastWalk: 2 };
// Frames over which a label drifts and fades in before its hold, and out after it.
const DRIFT = 30;
const GENERATED = process.argv.includes('--generated');

// ---------- holds and walks ----------

const holds = order.map((id) => {
  const [a, b] = camera.holds[id];
  return { room: id, from: a - first, to: b - first + 1 };
});
const timeline = [];
holds.forEach((h, i) => {
  if (i) timeline.push({ from: holds[i - 1].to, to: h.from, screens: i === holds.length - 1 ? SCREENS.lastWalk : SCREENS.walk });
  timeline.push({ hold: i, from: h.from, to: h.to, screens: SCREENS.hold });
});

// ---------- which room the camera is in ----------

const doorBetween = (a, b) => Object.values(plan.doors).find((d) => d.from === a && d.to === b);
const AXIS = { north: [1, 1], south: [1, -1], east: [0, 1], west: [0, -1] };
/** First frame after `from` where the camera has passed through the door's wall. */
function crossing(door, from, format) {
  const [axis, sign] = AXIS[door.heading];
  for (let f = from; f < frames; f++) {
    if ((camera.frames[f][format].location[axis] - door.center[axis]) * sign > 0) return f;
  }
  throw new Error(`the ${format} camera never passes ${door.from} to ${door.to}`);
}
const enter = Object.fromEntries(FORMATS.map((format) => [format, order.map((id, i) =>
  i === 0 ? 0 : crossing(doorBetween(order[i - 1], id), holds[i - 1].to, format))]));

// ---------- the name on the wall ----------

// The bare wall the first room's camera faces, and the area of it the film keeps clear for the name.
// The lettering is laid out once on the first frame; after that it is moved with the wall, so what is stored is
// where four points of the wall land in each frame. Two homographies on the page do the rest.
function nameTrack(format) {
  const room = rooms[order[0]];
  const [[x0, z0], [x1, z1]] = room.marks.keep_clear_wall;
  const y = room.y[1];
  const quad = [[x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0]];
  // Where the lettering can be on the wall. Wide: the name in the upper left and the lines under it, down to the
  // skirting, left of the table. Tall: the name alone, above his head, as far as the door.
  const door = Object.values(plan.doors).find((d) => d.from === order[0]);
  const jamb = door.center[0] - door.width / 2;
  const height = { toddler: 0.82, kid: 1.28, teen: 1.66 }[room.him.who] ?? 1.76;
  const s0 = at(0, format);
  const headTop = s0.project([room.him.at[0], room.him.at[1], height + 0.03]);
  // His head seen against the wall: where the ray over it meets the wall.
  const over = (() => { const c = s0.at, t = (y - c[1]) / (room.him.at[1] - c[1]); return c[2] + (height + 0.03 - c[2]) * t; })();
  const samples = [];
  const grid = ([ax, bx], [az, bz], n, m) => {
    for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) samples.push([ax + ((bx - ax) * i) / n, y, az + ((bz - az) * j) / m]);
  };
  if (format === 'wide') grid([room.x[0] + 0.3, room.boxes[0].at[0][0] - 0.25], [0.3, room.ceiling - 0.05], 14, 8);
  else grid([room.x[0] + 0.3, jamb - 0.1], [over + 0.05, room.ceiling - 0.05], 14, 6);
  const blockers = occluders();
  const track = [];
  let end = null, reason = 'leaves the picture';
  for (let f = 0; f < frames; f++) {
    const cam = at(f, format);
    const seen = samples.map((p) => ({ p, s: cam.project(p) })).filter(({ s }) => s.depth > 0 && s.u > -0.02 && s.u < 1.02 && s.v > -0.02 && s.v < 1.02);
    if (!seen.length) { end = f; break; }
    if (seen.some(({ s }) => s.depth < 0.4)) { end = f; reason = 'the camera is too close'; break; }
    const hit = blockers.find((b) => seen.some(({ p }) => b.blocks(cam.at, p, f)));
    if (hit) { end = f; reason = `${hit.name} passes in front`; break; }
    track.push(...quad.flatMap((p) => { const s = cam.project(p); return [q(s.u), q(s.v)]; }));
  }
  end ??= frames;
  if (GENERATED) {
    // Only the hold is the plan's camera: the name stays where it is and fades over the walk's first half second.
    const still = holds[0].to, last = track.slice((still - 1) * 8, still * 8);
    track.length = still * 8;
    for (let f = still; f < still + 12; f++) track.push(...last);
    end = still + 12;
    reason = 'the generated walk starts';
  }
  // Let go over the half second before anything happens to the wall, or as it leaves the picture.
  const fade = reason === 'leaves the picture' ? [end - 2, end - 1] : [Math.max(holds[0].to, end - 12), end - 1];
  const box = [quad[0], quad[2]].map((p) => s0.project(p)).flatMap((s) => [s.u, s.v]).map((n) => +n.toFixed(4));
  // How far down the bare wall goes under the name before the skirting, along its left edge.
  const floor = +s0.project([x0, y, 0.12]).v.toFixed(4);
  // The top of his head and the door's near jamb on the first frame: the name stays above the one and left of the other.
  const head = +headTop.v.toFixed(4);
  const edge = +s0.project([jamb, y, 1]).u.toFixed(4);
  console.log(`  name, ${format}: on the wall for frames 0 to ${end - 1}, ${reason} at ${end}; his head at v ${head}, the door at u ${edge}`);
  return { box, floor, head, door: edge, fade, frames: track };
}

/** Things in the first room that could pass between the camera and the wall: him, the table, the door's leaf. */
function occluders() {
  const room = rooms[order[0]];
  const list = room.boxes.map((b) => ({
    name: b.name,
    blocks: (c, p) => segmentHitsBox(c, p, [b.at[0][0], b.at[0][1], b.z[0]], [b.at[1][0], b.at[1][1], b.z[1]]),
  }));
  const height = { toddler: 0.82, kid: 1.28, teen: 1.66 }[room.him.who] ?? 1.76;
  list.push({
    name: 'he',
    blocks: (c, p, f) => {
      const [x, y] = pathAt(room.path, f + first);
      return segmentHitsBox(c, p, [x - 0.22, y - 0.22, 0], [x + 0.22, y + 0.22, height]);
    },
  });
  const door = doorBetween(order[0], order[1]);
  const leaf = door.leaf && leafLines(door)[0];
  if (leaf) {
    list.push({
      name: 'the door',
      blocks: (c, p) => {
        const [[hx, hy], [tx, ty]] = leaf;
        const lo = [Math.min(hx, tx) - 0.03, Math.min(hy, ty) - 0.03, 0], hi = [Math.max(hx, tx) + 0.03, Math.max(hy, ty) + 0.03, door.height];
        return segmentHitsBox(c, p, lo, hi);
      },
    });
  }
  return list;
}

function segmentHitsBox(a, b, lo, hi) {
  let t0 = 0, t1 = 1;
  for (let i = 0; i < 3; i++) {
    const d = b[i] - a[i];
    if (Math.abs(d) < 1e-9) { if (a[i] < lo[i] || a[i] > hi[i]) return false; continue; }
    let u = (lo[i] - a[i]) / d, v = (hi[i] - a[i]) / d;
    if (u > v) [u, v] = [v, u];
    t0 = Math.max(t0, u); t1 = Math.min(t1, v);
    if (t0 > t1) return false;
  }
  return t1 < 0.995;     // touching the wall itself doesn't count
}

function pathAt(path, f) {
  if (f <= path[0].f) return path[0].at;
  for (let i = 1; i < path.length; i++) {
    if (f <= path[i].f) {
      const a = path[i - 1], b = path[i], t = (f - a.f) / (b.f - a.f);
      return [a.at[0] + (b.at[0] - a.at[0]) * t, a.at[1] + (b.at[1] - a.at[1]) * t];
    }
  }
  return path.at(-1).at;
}

// ---------- labels ----------

// Where the card sits, roughly, as a fraction of the picture: a lower corner in wide, the lower part in tall.
const CARD = { wide: { right: [0.82, 0.76], left: [0.18, 0.76] }, tall: { right: [0.5, 0.78], left: [0.5, 0.78] } };

/** The point of the room's walls behind the card, and how it moves on the picture as the camera arrives and leaves. */
function labelTrack(i, format) {
  const id = order[i], room = rooms[id], hold = holds[i];
  const side = cardSide(room.card);
  if (!side) return null;
  const cam = at(hold.from, format);
  const [u, v] = CARD[format][side];
  const dir = cam.ray(u, v), c = cam.at;
  let best = Infinity;
  [[0, room.x[0]], [0, room.x[1]], [1, room.y[0]], [1, room.y[1]]].forEach(([axis, value]) => {
    const t = (value - c[axis]) / dir[axis];
    if (t > 0.05 && t < best) best = t;
  });
  const point = c.map((x, k) => x + dir[k] * best);
  const rest = cam.project(point);
  const drift = (fs_) => fs_.flatMap((f) => {
    if (GENERATED) return [0, 0];
    const s = at(f, format).project(point);
    return s.depth > 0.05 ? [q(s.u - rest.u), q(s.v - rest.v)] : [q(0.5), q(0.5)];
  });
  const range = (a, b) => Array.from({ length: Math.max(0, b - a) }, (_, k) => a + k);
  return {
    in: drift(range(Math.max(hold.from - DRIFT, holds[i - 1]?.to ?? 0), hold.from)),
    out: drift(range(hold.to, Math.min(hold.to + DRIFT, holds[i + 1]?.from ?? frames))),
  };
}

const cardSide = (card) => (/^right/.test(card) ? 'right' : /^left/.test(card) ? 'left' : null);

// ---------- the floor plan ----------

function floorPlan() {
  const half = plan.wall / 2;
  const doors = Object.values(plan.doors);
  const gaps = [];      // [axis of the wall line, its value, from, to] in plan meters
  doors.forEach((d) => {
    const [axis] = AXIS[d.heading];           // a door heading north sits in a wall of constant y
    const along = 1 - axis;
    gaps.push([axis, d.center[axis], d.center[along] - d.width / 2, d.center[along] + d.width / 2, 'door']);
  });
  const windows = [];
  order.forEach((id) => {
    const r = rooms[id];
    [...(r.windows ?? []), ...(r.openings ?? [])].forEach((w) => {
      const axis = w.wall === 'north' || w.wall === 'south' ? 1 : 0;
      const value = { north: r.y[1] + half, south: r.y[0] - half, east: r.x[1] + half, west: r.x[0] - half }[w.wall];
      gaps.push([axis, value, w.along[0], w.along[1], 'window']);
      windows.push([axis, value, w.along[0], w.along[1]]);
    });
  });

  const segs = [];
  order.forEach((id) => {
    const r = rooms[id];
    const x0 = r.x[0] - half, x1 = r.x[1] + half, y0 = r.y[0] - half, y1 = r.y[1] + half;
    // Each edge: [axis held constant, value, from, to]
    for (const [axis, value, a, b] of [[1, y0, x0, x1], [1, y1, x0, x1], [0, x0, y0, y1], [0, x1, y0, y1]]) {
      let pieces = [[a, b]];
      gaps.filter((g) => g[0] === axis && Math.abs(g[1] - value) < 0.2).forEach(([, , ga, gb]) => {
        pieces = pieces.flatMap(([p, s]) => (gb <= p || ga >= s ? [[p, s]] : [[p, ga], [gb, s]].filter(([m, n]) => n - m > 0.01)));
      });
      pieces.forEach(([p, s]) => segs.push(axis === 1 ? [p, value, s, value] : [value, p, value, s]));
    }
  });
  // Shared walls come twice, once from each room. Keep one of each.
  const key = (s) => s.map(r2).join(',');
  const unique = [...new Map(segs.map((s) => [key(s), s])).values()];
  const line = ([ax, ay, bx, by]) => `M${r2(ax)} ${r2(-ay)}H${r2(bx)}V${r2(-by)}`.replace(/H([-\d.]+)V([-\d.]+)/, (_, h, v) => (ax === bx ? `V${v}` : `H${h}`));
  const walls = unique.map(line).join('');
  const glass = windows.map(([axis, value, a, b]) => line(axis === 1 ? [a, value, b, value] : [value, a, value, b])).join('');

  const swings = doors.filter((d) => d.leaf).flatMap((d) => leafLines(d).map(([[hx, hy], [tx, ty], [jx, jy]]) => {
    // In the drawing y points down, so the turn from jamb to tip decides the arc's sweep.
    const cross = (jx - hx) * (-(ty - hy)) - (-(jy - hy)) * (tx - hx);
    const radius = r2(Math.hypot(tx - hx, ty - hy));
    return `M${r2(hx)} ${r2(-hy)}L${r2(tx)} ${r2(-ty)}M${r2(jx)} ${r2(-jy)}A${radius} ${radius} 0 0 ${cross > 0 ? 1 : 0} ${r2(tx)} ${r2(-ty)}`;
  })).join('');

  const xs = order.flatMap((id) => rooms[id].x), ys = order.flatMap((id) => rooms[id].y);
  const pad = 0.35;
  const box = [Math.min(...xs) - pad, -(Math.max(...ys) + pad), Math.max(...xs) - Math.min(...xs) + 2 * pad, Math.max(...ys) - Math.min(...ys) + 2 * pad].map(r2);

  // His walk, one point every few frames: [frame, x, y, facing] where facing is a compass bearing.
  const starts = order.map((id) => rooms[id].path[0].f);
  const walk = order.flatMap((id, i) => rooms[id].path
    .filter((p) => p.f >= starts[i] && (i === order.length - 1 || p.f < starts[i + 1]))
    .map((p) => [p.f - first, r2(p.at[0]), r2(-p.at[1]), Math.round(p.facing_deg)]));

  return {
    box, walls, glass, swings, walk,
    rooms: order.map((id) => { const r = rooms[id]; return [r2(r.x[0]), r2(-r.y[1]), r2(r.x[1] - r.x[0]), r2(r.y[1] - r.y[0])]; }),
  };
}

/** A door's leaves as [hinge, tip, closed tip], each [x, y] in plan meters. */
function leafLines(d) {
  const [axis] = AXIS[d.heading];
  const along = 1 - axis;
  const into = rooms[d.leaf.into];
  const intoSign = (into[axis === 0 ? 'x' : 'y'][0] + into[axis === 0 ? 'x' : 'y'][1]) / 2 > d.center[axis] ? 1 : -1;
  const open = (Number(String(d.leaf.open).match(/\d+/)?.[0] ?? 90) * Math.PI) / 180;
  const vec = (a, b) => { const v = [0, 0]; v[along] = a; v[axis] = b; return v; };
  const ends = { east: 1, north: 1, west: -1, south: -1 };
  const hinges = d.leaf.hinge === 'both' ? [1, -1] : [ends[d.leaf.hinge]];
  const width = d.width / hinges.length;
  return hinges.map((side) => {
    const h = vec(d.center[along] + (side * d.width) / 2, d.center[axis]);
    const closed = -side;      // the leaf closes toward the other jamb
    const dir = vec(closed * Math.cos(open), intoSign * Math.sin(open));
    const jamb = vec(d.center[along] + (side * d.width) / 2 + closed * width, d.center[axis]);
    return [h, [h[0] + dir[0] * width, h[1] + dir[1] * width], jamb];
  });
}

// ---------- the header over each room ----------

// The sizes the page is checked at, with the header's height there. The picture is cropped to cover the screen, so
// the header lies over a different part of it at each: the words have to hold 4.5:1 at all of them. Every room's
// focus is the centre of the picture.
const VIEWS = {
  wide: [[1440, 900, 60], [1366, 650, 60], [1024, 768, 60], [2560, 1080, 60], [844, 390, 52]],
  tall: [[390, 844, 52], [390, 664, 52]],
};
const BAND_W = 192;
/** Where the links (top right) and the name (top left) fall on the picture at each size: [x0, x1, y0, y1] as fractions. */
const headerRects = (format) => VIEWS[format].map(([w, h, head]) => {
  const [W, H] = SIZE[format];
  const s = Math.max(w / W, h / H), ox = (w - W * s) / 2, oy = (h - H * s) / 2;
  const edge = Math.min(40, Math.max(16, w * 0.032)), links = w < 700 ? 250 : w < 900 ? 270 : 300;
  const fx = (x) => (x - ox) / (W * s), fy = (y) => (y - oy) / (H * s);
  return { links: [fx(w - edge - links), fx(w - edge), fy(0), fy(head)], name: [fx(edge), fx(edge + 90), fy(0), fy(head)] };
});
const bandSize = (format) => {
  const H = Math.round((BAND_W * SIZE[format][1]) / SIZE[format][0]);
  return { H, band: Math.min(H, Math.ceil(Math.max(...headerRects(format).map((r) => r.links[3])) * H) + 1) };
};

/** How white and ink words stand out over the header's places on a picture (rgb24, BAND_W wide, from row 0), at the worst size. */
function score(px, format, offset = 0) {
  const W = BAND_W, { H, band } = bandSize(format);
  // Each place is scored by its worst few percent.
  const side = ([x0, x1, y0, y1]) => {
    const lum = [];
    for (let y = Math.max(0, Math.floor(y0 * H)); y < Math.min(band, Math.ceil(y1 * H)); y++) {
      for (let x = Math.max(0, Math.floor(x0 * W)); x < Math.min(W, Math.ceil(x1 * W)); x++) {
        const k = offset + (y * W + x) * 3;
        lum.push(luminance(px[k], px[k + 1], px[k + 2]));
      }
    }
    lum.sort((m, n) => m - n);
    const dark = lum[Math.floor(lum.length * 0.05)], light = lum[Math.floor(lum.length * 0.95)];
    return { white: 1.05 / (light + 0.05), ink: (dark + 0.05) / (INK + 0.05) };
  };
  const worst = (list) => ({ white: Math.min(...list.map((c) => c.white)), ink: Math.min(...list.map((c) => c.ink)) });
  const rects = headerRects(format);
  return { links: worst(rects.map((r) => side(r.links))), name: worst(rects.map((r) => side(r.name))) };
}

/** White or ink, whichever stands out more over the top of the room's first frame. */
function tones(manifest) {
  const out = {};
  for (const format of FORMATS) {
    const stills = manifest?.formats?.[format]?.stills;
    out[format] = order.map((id, i) => {
      if (!stills?.[i]) return { tone: 'ink' };
      const file = path.join(ROOT, 'public/film', stills[i].url);
      const { H } = bandSize(format);
      const px = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', `scale=${BAND_W}:${H}:flags=area,format=rgb24`, '-f', 'rawvideo', '-'], { maxBuffer: 1 << 24 });
      // The links decide. The name on the left is reported, so a dark corner there doesn't go unnoticed.
      const { links, name } = score(px, format);
      const tone = links.white > links.ink ? 'white' : 'ink';
      return { tone, contrast: +links[tone].toFixed(2), left: +name[tone].toFixed(2) };
    });
  }
  return out;
}

/** The top band of every frame of the film, from its source frames (a folder of numbered PNGs or a video). */
function frameScores(format, src) {
  const { H, band } = bandSize(format);
  let input = ['-i', src];
  if (fs.statSync(src).isDirectory()) {
    const files = fs.readdirSync(src).filter((f) => /^\D*\d+\.png$/i.test(f)).sort();
    const m = files[0].match(/^(\D*)(\d+)(\.png)$/i);
    input = ['-framerate', String(camera.fps), '-start_number', m[2], '-i', path.join(src, `${m[1]}%0${m[2].length}d${m[3]}`)];
  }
  const px = execFileSync('ffmpeg', ['-v', 'error', ...input, '-frames:v', String(frames),
    '-vf', `scale=${BAND_W}:${H}:flags=area,crop=${BAND_W}:${band}:0:0,format=rgb24`, '-f', 'rawvideo', '-'], { maxBuffer: 1 << 28 });
  const size = BAND_W * band * 3;
  if (px.length !== size * frames) throw new Error(`${format}: ${px.length / size} frames in ${src}, wanted ${frames}`);
  return Array.from({ length: frames }, (_, f) => score(px, format, f * size));
}

/**
 * With every frame measured, the header has to hold 4.5:1 everywhere, not only on the room's first frame. A room's
 * tone has to hold over its whole hold (the loop's light moves), or the room gets plates. In the walks, the few frames
 * where the room's tone fails (a white door, a glare) take the other tone, or plates where neither holds.
 */
function frameTones(format, scores, roomTones) {
  const ok = (s, tone, f) => s.links[tone] >= 4.5 && (f < holds[0].to || s.name[tone] >= 4.5);
  const other = { white: 'ink', ink: 'white' };
  const rooms_ = roomTones.map((t, i) => {
    const span = scores.slice(holds[i].from, holds[i].to);
    const worst = (tone) => Math.min(...span.map((s, k) => Math.min(s.links[tone], holds[i].from + k < holds[0].to ? 9 : s.name[tone])));
    const tone = worst(t.tone) >= 4.5 || worst(t.tone) >= worst(other[t.tone]) ? t.tone : other[t.tone];
    return { tone, contrast: +worst(tone).toFixed(2), plate: worst(tone) < 4.5 };
  });
  const want = new Array(frames).fill(null);
  order.forEach((id, i) => {
    if (rooms_[i].plate) return;
    const tone = rooms_[i].tone, end = i + 1 < order.length ? enter[format][i + 1] : frames;
    for (let f = enter[format][i]; f < end; f++) {
      if (f >= holds[i].from && f < holds[i].to) continue;
      if (!ok(scores[f], tone, f)) want[f] = ok(scores[f], other[tone], f) ? other[tone] : 'plate';
    }
  });
  // Runs of frames, with gaps of a few frames bridged so the header doesn't blink.
  const runs = [];
  want.forEach((w, f) => {
    if (!w) return;
    const last = runs.at(-1);
    if (last && last[2] === w && f - last[1] <= 3 && want.slice(last[1], f).every((x) => !x || x === w)) last[1] = f + 1;
    else runs.push([f, f + 1, w]);
  });
  // A short stretch between plates stays on plates too, rather than flicking to a tone and back.
  const merged = [];
  for (const r of runs) {
    const last = merged.at(-1);
    if (last && r[0] - last[1] <= 8 && (last[2] === 'plate' || r[2] === 'plate') && (r[2] === 'plate' || r[1] - r[0] <= 8)) { last[1] = r[1]; last[2] = 'plate'; }
    else merged.push([...r]);
  }
  return { rooms: rooms_, runs: merged };
}

const INK = luminance(0x19, 0x1a, 0x18);

function luminance(r, g, b) {
  const c = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b);
}

// ---------- out ----------

const manifest = fs.existsSync(MANIFEST) ? JSON.parse(fs.readFileSync(MANIFEST, 'utf8')) : null;
if (manifest && (manifest.frames !== frames || manifest.holds.some((h, i) => h.frames[0] !== holds[i].from || h.frames[1] !== holds[i].to))) {
  console.warn('warning: public/film was packed against another camera.json. Pack again (scripts/film/film.mjs).');
}
const tone = tones(manifest);
// The source frames, if given, to measure the header over every frame (scripts/film/film.mjs passes them).
const argv = process.argv.slice(2);
const sources = Object.fromEntries(FORMATS.map((f) => [f, argv.includes(`--${f}`) ? argv[argv.indexOf(`--${f}`) + 1] : null]));
const header = {};
for (const f of FORMATS) {
  if (!sources[f]) { console.warn(`  header ${f}: measured on the stills only. Pass --${f} <frames> to measure every frame.`); continue; }
  const t = frameTones(f, frameScores(f, path.resolve(sources[f])), tone[f]);
  tone[f] = t.rooms;
  header[f] = t.runs;
  console.log(`  header ${f}, walks: ${t.runs.map(([a, b, w]) => `${a}-${b - 1} ${w}`).join(', ') || 'the rooms\' tones hold throughout'}`);
}
const data = {
  frames, fps: camera.fps, size: SIZE, drift: DRIFT,
  rooms: order.map((id, i) => ({
    id, card: cardSide(rooms[id].card), hold: [holds[i].from, holds[i].to],
    enter: Object.fromEntries(FORMATS.map((f) => [f, enter[f][i]])),
    tone: Object.fromEntries(FORMATS.map((f) => [f, tone[f][i].tone])),
    // Where neither white nor ink reaches 4.5:1 over the picture, the header's words go on small cards in that room.
    plate: Object.fromEntries(FORMATS.map((f) => [f, tone[f][i].plate ?? ((tone[f][i].contrast ?? 9) < 4.5 || (i > 0 && (tone[f][i].left ?? 9) < 4.5))])),
    still: Object.fromEntries(FORMATS.map((f) => [f, manifest?.formats?.[f]?.stills?.[i]?.url ? `/film/${manifest.formats[f].stills[i].url}` : null])),
    focus: Object.fromEntries(FORMATS.map((f) => [f, manifest?.holds?.[i]?.focus?.[f] ?? [0.5, 0.5]])),
    label: i ? Object.fromEntries(FORMATS.map((f) => [f, labelTrack(i, f)])) : null,
  })),
  timeline,
  // Frames of the walks where the header takes the other tone, or plates: [from, to, 'white' | 'ink' | 'plate'].
  header,
  name: Object.fromEntries(FORMATS.map((f) => [f, nameTrack(f)])),
  plan: floorPlan(),
};
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(data));
const kb = (fs.statSync(OUT).size / 1024).toFixed(1);
console.log(`wrote ${path.relative(ROOT, OUT)}, ${kb} KB`);
for (const f of FORMATS) console.log(`  header ${f}: ${order.map((id, i) => `${id} ${tone[f][i].tone}${tone[f][i].plate ? ' plates' : ''}${tone[f][i].contrast ? ` ${tone[f][i].contrast}:1${tone[f][i].left ? ` (left ${tone[f][i].left}:1)` : ''}` : ''}`).join(', ')}`);
