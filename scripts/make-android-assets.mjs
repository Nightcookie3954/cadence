// Generates Android launcher icons + splash from the Cadence mark. Run: node scripts/make-android-assets.mjs
import sharp from 'sharp';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const res = path.join(root, 'android', 'app', 'src', 'main', 'res');

const mark = (bars = '#f6f2ea', accent = '#e2663c') => `
  <rect x="118" y="196" width="56" height="150" rx="28" fill="${bars}"/>
  <rect x="228" y="118" width="56" height="228" rx="28" fill="${bars}"/>
  <rect x="338" y="238" width="56" height="108" rx="28" fill="${bars}"/>
  <circle cx="366" cy="140" r="34" fill="${accent}"/>
  <path d="M118 420 H394" stroke="${accent}" stroke-width="22" stroke-linecap="round"/>`;

const svg = (size, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">${body}</svg>`;

const squareIcon = (size) =>
  svg(size, `<rect width="512" height="512" rx="112" fill="#1e3a34"/>${mark()}`);
const roundIcon = (size) =>
  svg(size, `<circle cx="256" cy="256" r="256" fill="#1e3a34"/>${mark()}`);
const foreground = (size) => svg(size, mark());

const densities = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
for (const [name, scale] of Object.entries(densities)) {
  const dir = path.join(res, `mipmap-${name}`);
  await mkdir(dir, { recursive: true });
  await sharp(Buffer.from(squareIcon(48 * scale))).resize(Math.round(48 * scale)).png().toFile(path.join(dir, 'ic_launcher.png'));
  await sharp(Buffer.from(roundIcon(48 * scale))).resize(Math.round(48 * scale)).png().toFile(path.join(dir, 'ic_launcher_round.png'));
  await sharp(Buffer.from(foreground(108 * scale))).resize(Math.round(108 * scale)).png().toFile(path.join(dir, 'ic_launcher_foreground.png'));
  console.log('mipmap-' + name + ' done');
}

await writeFile(
  path.join(res, 'values', 'ic_launcher_background.xml'),
  `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#1E3A34</color>\n</resources>\n`,
);

// Splash: warm paper background with the Cadence mark centred.
const splashSize = 2732;
const iconSize = 420;
const splash = `
<svg xmlns="http://www.w3.org/2000/svg" width="${splashSize}" height="${splashSize}" viewBox="0 0 ${splashSize} ${splashSize}">
  <defs>
    <radialGradient id="g1" cx="90%" cy="5%" r="70%">
      <stop offset="0%" stop-color="#e2663c" stop-opacity="0.16"/>
      <stop offset="100%" stop-color="#e2663c" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="g2" cx="5%" cy="98%" r="70%">
      <stop offset="0%" stop-color="#2f6b5e" stop-opacity="0.20"/>
      <stop offset="100%" stop-color="#2f6b5e" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="${splashSize}" height="${splashSize}" fill="#f6f2ea"/>
  <rect width="${splashSize}" height="${splashSize}" fill="url(#g1)"/>
  <rect width="${splashSize}" height="${splashSize}" fill="url(#g2)"/>
  <g transform="translate(${(splashSize - iconSize) / 2}, ${(splashSize - iconSize) / 2}) scale(${iconSize / 512})">
    <rect width="512" height="512" rx="112" fill="#1e3a34"/>
    ${mark()}
  </g>
</svg>`;
await mkdir(path.join(res, 'drawable'), { recursive: true });
await sharp(Buffer.from(splash)).png().toFile(path.join(res, 'drawable', 'splash.png'));
console.log('splash done');
