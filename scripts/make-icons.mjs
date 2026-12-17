// Generates all app icons from one SVG mark. Run with: npm run icons
import sharp from 'sharp';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'public', 'icons');
await mkdir(out, { recursive: true });

// A metronome-like "C" built from three beats + a dot, on deep forest green.
const mark = (size, { rounded = true, inset = 0 } = {}) => {
  const r = rounded ? 112 : 0;
  const s = size * (1 - inset * 2);
  const o = size * inset;
  const k = s / 512;
  return `
<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <rect x="${o}" y="${o}" width="${s}" height="${s}" rx="${r * k}" fill="#1e3a34"/>
  <g transform="translate(${o}, ${o}) scale(${k})">
    <rect x="118" y="196" width="56" height="150" rx="28" fill="#f6f2ea"/>
    <rect x="228" y="118" width="56" height="228" rx="28" fill="#f6f2ea"/>
    <rect x="338" y="238" width="56" height="108" rx="28" fill="#f6f2ea"/>
    <circle cx="366" cy="140" r="34" fill="#e2663c"/>
    <path d="M118 420 H394" stroke="#e2663c" stroke-width="22" stroke-linecap="round"/>
  </g>
</svg>`;
};

const write = async (name, svg, size) => {
  await sharp(Buffer.from(svg)).resize(size, size).png().toFile(path.join(out, name));
  console.log('wrote', path.join('public/icons', name));
};

await write('icon-192.png', mark(192), 192);
await write('icon-512.png', mark(512), 512);
await write('icon-maskable-512.png', mark(512, { rounded: false, inset: 0.12 }), 512);
await write('apple-touch-icon.png', mark(180, { rounded: false }), 180);
await sharp(Buffer.from(mark(64))).resize(64, 64).png().toFile(path.join(root, 'public', 'favicon-64.png'));
await writeFile(path.join(root, 'public', 'favicon.svg'), mark(64));

// Root-level copies so the manifest / index.html can reference clean paths.
for (const [src, dest] of [
  ['apple-touch-icon.png', 'apple-touch-icon.png'],
  ['icon-192.png', 'icon-192.png'],
]) {
  await sharp(path.join(out, src)).toFile(path.join(root, 'public', dest));
}
console.log('done');
