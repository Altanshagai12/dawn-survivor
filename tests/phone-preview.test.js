import test from 'node:test';
import assert from 'node:assert/strict';
import { join, sep } from 'node:path';
import { resolveRequestPath } from '../scripts/serve-path.mjs';
import { randomId } from '../src/platform/randomId.js?build=20261208a';

const root = join(sep, 'games', 'dawn-survivor');
const inside = (...parts) => join(root, ...parts);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

test('the home-network server serves the game and its files', () => {
  assert.equal(resolveRequestPath(root, '/'), inside('index.html'));
  assert.equal(resolveRequestPath(root, '/?lang=mn&lab=1'), inside('index.html'));
  assert.equal(resolveRequestPath(root, '/src/main.js?build=20261208a'), inside('src', 'main.js'));
  assert.equal(resolveRequestPath(root, '/assets/audio/%20x.wav'), inside('assets', 'audio', ' x.wav'));
});

test('the home-network server never leaves the repo or serves dot paths', () => {
  // The URL parser folds ../ and %2e%2e/ back to the repo root.
  assert.equal(resolveRequestPath(root, '/%2e%2e/dawn-survivor-art/x.png'), inside('dawn-survivor-art', 'x.png'));
  assert.equal(resolveRequestPath(root, '/../../etc/passwd'), inside('etc', 'passwd'));
  for (const url of [
    '/..%5cdawn-survivor-art%5cguns%5cqa.jpg',
    '/src%5c..%5c..%5cdawn-survivor-art%5cx.png',
    '/.git/config',
    '/src/.hidden.js',
    '/.gitignore',
    '/%E0%A4%A',
    '/a%00b',
  ]) {
    assert.equal(resolveRequestPath(root, url), null, url);
  }
});

test('a run gets an id even where crypto.randomUUID is missing (http preview, iOS < 15.4)', () => {
  assert.equal(randomId({ randomUUID: () => 'native-id' }), 'native-id');
  const fallback = { getRandomValues: (bytes) => globalThis.crypto.getRandomValues(bytes) };
  const ids = new Set(Array.from({ length: 50 }, () => randomId(fallback)));
  assert.equal(ids.size, 50);
  for (const id of ids) assert.match(id, UUID);
});
