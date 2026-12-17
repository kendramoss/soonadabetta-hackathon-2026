import assert from 'node:assert/strict';
import { test } from 'node:test';
import { photoNames, withPhotos } from '../src/lib/reportPhotos.js';

test('report photos: the first above the text, the rest below, the text untouched', () => {
  assert.equal(withPhotos('*Safety* · Line 1', ['a b.jpg', 'c.png']), '!a b.jpg|width=400,height=300!\n\n*Safety* · Line 1\n\n!c.png|width=320,height=240!');
  assert.equal(withPhotos(null, ['a.jpg']), '!a.jpg|width=400,height=300!');
});

test('report photos: one already in the report is not added twice', () => {
  assert.equal(withPhotos('!a.jpg|width=560,alt="a.jpg"!\n\nText', ['a.jpg']), null);
  assert.match(withPhotos('!a.jpg|width=560!\n\nText', ['b.jpg', 'a.jpg']), /^!a\.jpg\|width=560!\n\nText\n\n!b\.jpg\|width=320/);
  assert.equal(withPhotos('Text', []), null);
  assert.equal(withPhotos('Text', ['odd|name!.jpg']), null);
});

test('report photos: phone pictures that share a name get their own, and odd characters go', () => {
  assert.deepEqual(photoNames(['image.jpg', 'Image.jpg', 'leak [1]!.png', '']), ['image.jpg', 'Image-2.jpg', 'leak -1--.png', 'photo.jpg']);
  assert.deepEqual(photoNames(['image.jpg', 'image.jpg'], 'k3'), ['image-k3.jpg', 'image-k3-2.jpg']);
});
