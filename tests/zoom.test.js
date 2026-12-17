import assert from 'node:assert/strict';
import { test } from 'node:test';
import { placeZoom, spotAt, zoomLevels } from '../src/lib/zoom.js';

const frame = { w: 334, h: 420 };
const whole = { w: 334, h: 250 };

test('zoom: the photo always covers the frame once zoomed, wherever someone looks', () => {
  for (const photo of [whole, { w: 236, h: 420 }, { w: 334, h: 334 }]) {
    for (const scale of zoomLevels(photo, frame).slice(1)) {
      for (const at of [{ x: 0, y: 0 }, { x: 0.5, y: 0.5 }, { x: 1, y: 1 }, { x: 0.9, y: 0.1 }]) {
        const p = placeZoom(photo, frame, scale, at);
        assert.ok(p.x >= 0 && p.y >= 0 && p.x + frame.w <= p.w + 2 && p.y + frame.h <= p.h + 2, JSON.stringify(p));
      }
    }
  }
});

test('zoom: the whole photo is centred in the frame, uncut', () => {
  assert.deepEqual(placeZoom(whole, frame, 1, { x: 0.9, y: 0.9 }), { w: 334, h: 250, x: 0, y: 0, padX: 0, padY: 85 });
});

test('zoom: a tapped spot comes to the middle, and stays there when zooming further', () => {
  const at = spotAt(placeZoom(whole, frame, 1, { x: 0.5, y: 0.5 }), frame, { x: 0.6, y: 0.6 });
  for (const scale of zoomLevels(whole, frame).slice(2)) {
    const now = spotAt(placeZoom(whole, frame, scale, at), frame, { x: 0.5, y: 0.5 });
    assert.ok(Math.abs(now.x - at.x) < 0.01 && Math.abs(now.y - at.y) < 0.01);
  }
});
