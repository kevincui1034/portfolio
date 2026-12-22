#!/usr/bin/env node
// Turns app/icon.svg (a door standing open, exit green on white) into app/apple-icon.png and app/favicon.ico.
//   node scripts/icons.mjs
// Uses sharp, which Next.js already installs.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../app');
const svg = fs.readFileSync(path.join(app, 'icon.svg'));
const png = (size, density) => sharp(svg, { density }).resize(size, size).png().toBuffer();

// The touch icon gets some white around the door, the way iOS expects it.
const inner = await png(132, 600);
await sharp({ create: { width: 180, height: 180, channels: 4, background: '#ffffff' } })
  .composite([{ input: inner, top: 24, left: 24 }]).png().toFile(path.join(app, 'apple-icon.png'));

// An .ico is a small directory of PNGs.
const sizes = [16, 32, 48];
const images = await Promise.all(sizes.map((s) => png(s, 72 * (s / 32) * 4)));
const head = Buffer.alloc(6 + 16 * sizes.length);
head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4);
let offset = head.length;
sizes.forEach((s, i) => {
  const e = 6 + 16 * i;
  head.writeUInt8(s, e); head.writeUInt8(s, e + 1); head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6);
  head.writeUInt32LE(images[i].length, e + 8); head.writeUInt32LE(offset, e + 12);
  offset += images[i].length;
});
fs.writeFileSync(path.join(app, 'favicon.ico'), Buffer.concat([head, ...images]));
console.log('wrote app/apple-icon.png and app/favicon.ico');
