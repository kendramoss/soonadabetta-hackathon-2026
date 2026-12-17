import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keepPlace, newlyRead, nextUnread, openingKey, upNext } from '../src/lib/mustKnowCards.js';

const KEYS = ['P-1', 'P-2', 'P-3', 'P-4', 'P-5'];
const read = (...k) => new Set(k);

test('the board opens on the first card not read yet, so a reload carries on', () => {
  assert.equal(openingKey(KEYS, read()), 'P-1');
  assert.equal(openingKey(KEYS, read('P-1', 'P-2')), 'P-3');
  assert.equal(openingKey(KEYS, read('P-1', 'P-3')), 'P-2');
  assert.equal(openingKey(KEYS, read(...KEYS)), 'P-1');
  assert.equal(openingKey([], read()), null);
});

test('after a tick, the next unread card; then any card that was skipped', () => {
  assert.equal(nextUnread(KEYS, read('P-1'), 'P-1'), 'P-2');
  // Looked ahead to P-4 and ticked it: P-5 next, then back to the skipped ones.
  assert.equal(nextUnread(KEYS, read('P-4'), 'P-4'), 'P-5');
  assert.equal(nextUnread(KEYS, read('P-4', 'P-5'), 'P-5'), 'P-1');
  assert.equal(nextUnread(KEYS, read('P-1', 'P-2', 'P-4', 'P-5'), 'P-5'), 'P-3');
  // All read: it stays put.
  assert.equal(nextUnread(KEYS, read(...KEYS), 'P-3'), 'P-3');
});

test('a card keeps its place by key when a problem is closed or added while reading', () => {
  assert.equal(keepPlace('P-3', ['P-1', 'P-3', 'P-4'], KEYS), 'P-3');
  assert.equal(keepPlace('P-3', ['P-0', ...KEYS], KEYS), 'P-3');
  // The card on show was closed: the one now in its place.
  assert.equal(keepPlace('P-3', ['P-1', 'P-2', 'P-4', 'P-5'], KEYS), 'P-4');
  assert.equal(keepPlace('P-5', ['P-1', 'P-2'], KEYS), 'P-2');
  assert.equal(keepPlace('P-1', [], KEYS), null);
});

test('"Next:" in Your part names the card the board moves to', () => {
  assert.equal(upNext(KEYS, read(), 'P-1'), 'P-1');
  assert.equal(upNext(KEYS, read('P-1'), 'P-1'), 'P-2');
  assert.equal(upNext(KEYS, read('P-4'), 'P-4'), 'P-5');
  assert.equal(upNext(KEYS, read(...KEYS), 'P-2'), null);
  assert.equal(upNext(KEYS, read('P-1'), null), 'P-2');
});

test('ticks from anywhere are noticed once, and not on first load', () => {
  assert.deepEqual(newlyRead(null, read('P-1')), []);
  assert.deepEqual(newlyRead(read('P-1'), read('P-1', 'P-3')), ['P-3']);
  assert.deepEqual(newlyRead(read('P-1', 'P-3'), read('P-1')), []);
});
