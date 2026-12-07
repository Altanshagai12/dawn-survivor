import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import {
  CHARACTER_ART,
  CREATURE_ART,
  HERO_ATLASES,
  WEAPONLESS_HERO_ATLASES,
  STATIC_ASSETS,
  WEAPON_ART,
} from '../src/config/assets.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

async function imageSize(file) {
  const data = await readFile(file);
  if (data.toString('ascii', 1, 4) === 'PNG') {
    return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
  }
  if (data.toString('ascii', 0, 4) !== 'RIFF' || data.toString('ascii', 8, 12) !== 'WEBP') {
    throw new Error(`${file} is not a supported image`);
  }
  const chunk = data.toString('ascii', 12, 16);
  if (chunk === 'VP8X') {
    return { width: data.readUIntLE(24, 3) + 1, height: data.readUIntLE(27, 3) + 1 };
  }
  if (chunk === 'VP8L') {
    const bits = data.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (chunk === 'VP8 ') {
    return { width: data.readUInt16LE(26) & 0x3fff, height: data.readUInt16LE(28) & 0x3fff };
  }
  throw new Error(`${file} has an unsupported WebP chunk`);
}

async function assertFile(relativePath) {
  const localPath = relativePath.split(/[?#]/, 1)[0];
  const absolutePath = resolve(root, localPath.replace(/^\.\//, ''));
  const info = await stat(absolutePath);
  if (!info.isFile() || info.size === 0) throw new Error(`Missing asset: ${relativePath}`);
  return absolutePath;
}

const atlases = [
  ...Object.values(HERO_ATLASES),
  ...Object.values(WEAPONLESS_HERO_ATLASES),
];

for (const atlas of atlases) {
  const file = await assertFile(atlas.file);
  const { width, height } = await imageSize(file);
  if (width !== atlas.frameWidth * 6 || height !== atlas.frameHeight * 8) {
    throw new Error(`${atlas.key}: expected 6x8 frames, received ${width}x${height}`);
  }
}

// Pose-guided art: the texture, its frame data and manifest must agree (the frames
// themselves are checked one by one by scripts/art/check-character-art.mjs).
const drawn = [...Object.values(CHARACTER_ART), ...Object.values(CREATURE_ART)];
for (const art of drawn) {
  const { width, height } = await imageSize(await assertFile(art.atlas));
  const frames = JSON.parse(await readFile(await assertFile(art.json), 'utf8'));
  JSON.parse(await readFile(await assertFile(art.manifest), 'utf8'));
  if (frames.meta?.size?.w !== width || frames.meta?.size?.h !== height) {
    throw new Error(`${art.key}: frame data is for ${frames.meta?.size?.w}x${frames.meta?.size?.h}, texture is ${width}x${height}`);
  }
}

for (const file of Object.values(STATIC_ASSETS)) await assertFile(file);
for (const file of Object.values(WEAPON_ART)) await assertFile(file);

const generatedSizes = {
  [STATIC_ASSETS.upgradeIcons]: [960, 960],
  [STATIC_ASSETS.map]: [4096, 4096],
  [STATIC_ASSETS.mysteriousTree]: [1084, 362],
};
for (const [file, expected] of Object.entries(generatedSizes)) {
  const absolute = await assertFile(file);
  const size = await imageSize(absolute);
  if (size.width !== expected[0] || size.height !== expected[1]) {
    throw new Error(`${file}: expected ${expected.join('x')}, received ${size.width}x${size.height}`);
  }
}

for (const file of Object.values(WEAPON_ART)) {
  const absolute = await assertFile(file);
  const size = await imageSize(absolute);
  if (size.width !== 768 || size.height !== 384) {
    throw new Error(`${file}: expected normalized 768x384 weapon art, received ${size.width}x${size.height}`);
  }
}

console.log(`Verified ${atlases.length} directional atlases, ${drawn.length} pose-guided atlases, ${Object.keys(STATIC_ASSETS).length} static assets, and ${Object.keys(WEAPON_ART).length} weapon images.`);
