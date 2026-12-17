import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clampZoom, placeAt, scrollFor, swipeOf } from '../src/lib/zoom.js';

const photo = { w: 1000, h: 750 };
const view = { w: 358, h: 480 };

test('viewer: the whole photo is shown first, centred and uncut', () => {
  const p = placeAt(photo, view, 1);
  assert.deepEqual([p.w, p.h, p.left], [358, 268.5, 0]);
  assert.equal(p.top, (480 - 268.5) / 2);
  assert.deepEqual([clampZoom(0.2), clampZoom(3), clampZoom(99)], [1, 3, 8]);
});

test('viewer: zooming keeps what is under the fingers or the pointer where it is', () => {
  const spot = (scroll, zoom, point) => {
    const p = placeAt(photo, view, zoom);
    return [(scroll.x + point.x - p.left) / p.w, (scroll.y + point.y - p.top) / p.h];
  };
  const point = { x: 200, y: 250 };
  let scroll = { x: 0, y: 0 };
  for (const [from, to] of [[1, 3], [3, 5], [5, 4]]) {
    const before = spot(scroll, from, point);
    scroll = scrollFor(photo, view, from, to, scroll, point);
    const after = spot(scroll, to, point);
    assert.ok(Math.abs(before[0] - after[0]) < 0.001 && Math.abs(before[1] - after[1]) < 0.001, `${from} to ${to}`);
  }
  assert.deepEqual(scrollFor(photo, view, 4, 1, scroll, point), { x: 0, y: 0 });
});

test('viewer: the view never scrolls past the photo', () => {
  for (const point of [{ x: 0, y: 0 }, { x: 358, y: 480 }]) {
    const s = scrollFor(photo, view, 1, 4, { x: 0, y: 0 }, point);
    const p = placeAt(photo, view, 4);
    assert.ok(s.x >= 0 && s.y >= 0 && s.x + view.w <= p.w + 0.001 && s.y + view.h <= p.h + 0.001);
  }
});

test('viewer: only a clear sideways swipe changes the photo', () => {
  assert.deepEqual([swipeOf(-80, 10), swipeOf(80, -10), swipeOf(-30, 0), swipeOf(-80, 70)], [1, -1, 0, 0]);
});
