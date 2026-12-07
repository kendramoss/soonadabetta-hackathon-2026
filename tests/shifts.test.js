import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getShiftAt, getPreviousShift, getNextShift, getShiftByKey, resolveShift, shiftLabel } from '../src/lib/shifts.js';

// Times are UTC; the plant runs on UTC+8 (MYT).
const myt = (y, m, d, h, min = 0) => new Date(Date.UTC(y, m - 1, d, h - 8, min));

test('morning shift at 09:00 MYT', () => {
  const s = getShiftAt(myt(2026, 12, 7, 9));
  assert.equal(s.id, 'A');
  assert.equal(s.key, '2026-12-07-A');
  assert.equal(s.start.toISOString(), myt(2026, 12, 7, 7).toISOString());
  assert.equal(s.end.toISOString(), myt(2026, 12, 7, 15).toISOString());
});

test('night shift after midnight belongs to the previous day', () => {
  const s = getShiftAt(myt(2026, 12, 8, 3));
  assert.equal(s.id, 'C');
  assert.equal(s.key, '2026-12-07-C');
  assert.equal(s.end.toISOString(), myt(2026, 12, 8, 7).toISOString());
});

test('night shift before midnight', () => {
  assert.equal(getShiftAt(myt(2026, 12, 7, 23, 30)).key, '2026-12-07-C');
});

test('boundaries: shift starts are inclusive, ends exclusive', () => {
  assert.equal(getShiftAt(myt(2026, 12, 8, 7)).key, '2026-12-08-A');
  assert.equal(getShiftAt(myt(2026, 12, 7, 15)).key, '2026-12-07-B');
  assert.equal(getShiftAt(myt(2026, 12, 7, 23)).key, '2026-12-07-C');
});

test('previous and next shift', () => {
  const at = myt(2026, 12, 8, 7, 5);
  assert.equal(getPreviousShift(at).key, '2026-12-07-C');
  assert.equal(getNextShift(at).key, '2026-12-08-B');
});

test('shift keys round-trip', () => {
  for (const key of ['2026-12-07-A', '2026-12-07-B', '2026-12-07-C', '2026-01-01-C']) {
    const s = getShiftByKey(key);
    assert.equal(s.key, key);
    assert.equal(getShiftAt(s.start).key, key);
  }
  assert.equal(getShiftByKey('nonsense'), null);
  assert.equal(getShiftByKey('2026-12-07-Z'), null);
});

test('resolveShift selectors', () => {
  const now = myt(2026, 12, 8, 10);
  assert.equal(resolveShift('latest', now).key, '2026-12-07-C');
  assert.equal(resolveShift('', now).key, '2026-12-07-C');
  assert.equal(resolveShift('current', now).key, '2026-12-08-A');
  assert.equal(resolveShift('2026-12-06-B', now).key, '2026-12-06-B');
});

test('label is readable', () => {
  assert.equal(shiftLabel(getShiftByKey('2026-12-07-C')), 'Night shift · Mon 7 Dec, 23:00–07:00');
});
