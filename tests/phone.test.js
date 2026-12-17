import test from 'node:test';
import assert from 'node:assert/strict';
import { isPhone, phonePhotoWidth, rowsOf } from '../src/lib/phone.js';

test('phones get the phone layout held either way; tablets, computers and unknown screens do not (#231)', () => {
  for (const [width, height] of [[360, 780], [390, 844], [430, 932], [844, 390]]) assert.equal(isPhone({ width, height }), true, `${width}x${height}`);
  for (const [width, height] of [[768, 1024], [1280, 720], [1920, 1080]]) assert.equal(isPhone({ width, height }), false, `${width}x${height}`);
  assert.equal(isPhone(undefined), false);
  assert.equal(isPhone({}), false);
});

test('the photo fits inside the phone, whichever way it is held (#231)', () => {
  assert.equal(phonePhotoWidth({ width: 390, height: 844 }), 318);
  assert.equal(phonePhotoWidth({ width: 844, height: 390 }), 318);
  assert.ok(phonePhotoWidth({ width: 320, height: 568 }) < 320);
});

test('rows keep the order and the leftover items', () => {
  assert.deepEqual(rowsOf([1, 2, 3, 4], 3), [[1, 2, 3], [4]]);
  assert.deepEqual(rowsOf([1, 2], 1), [[1], [2]]);
  assert.deepEqual(rowsOf([], 3), []);
});
