import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { imageSize, fitIn } from '../src/lib/imageSize.js';

const url = (type, buf) => `data:${type};base64,${Buffer.from(buf).toString('base64')}`;

test('reads the size of the demo jpg photos (#199)', () => {
  const jpg = readFileSync(new URL('../docs/demo/oil-leak-pads-demo.jpg', import.meta.url));
  assert.deepEqual(imageSize(url('image/jpeg', jpg)), { w: 1000, h: 750 });
});

test('reads a PNG header, and gives null for junk', () => {
  const png = Buffer.alloc(24);
  png.set([0x89, 0x50, 0x4e, 0x47]);
  png.writeUInt32BE(640, 16);
  png.writeUInt32BE(480, 20);
  assert.deepEqual(imageSize(url('image/png', png)), { w: 640, h: 480 });
  assert.equal(imageSize('data:image/png;base64,AAAA'), null);
  assert.equal(imageSize(null), null);
});

test('fits a photo in a box without cutting any of it off', () => {
  assert.deepEqual(fitIn({ w: 1000, h: 750 }, 480, 360), { w: 480, h: 360 });
  assert.deepEqual(fitIn({ w: 1600, h: 900 }, 480, 360), { w: 480, h: 270 });
  assert.deepEqual(fitIn({ w: 750, h: 1000 }, 480, 360), { w: 270, h: 360 });
  assert.deepEqual(fitIn(null, 480, 360), { w: 480, h: 360 });
});
