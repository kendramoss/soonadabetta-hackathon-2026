import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pageOf, soFarItems } from '../src/lib/soFar.js';

const keys = (list) => list.map((i) => i.key).join(' ');
const CURRENT = {
  mustKnow: [{ key: 'P-3', quiet: true }],
  open: [{ key: 'P-1', quiet: false }, { key: 'P-3', quiet: true }, { key: 'P-2', quiet: true }],
  newThisShift: [{ key: 'P-1' }, { key: 'P-9', done: true }],
  resolvedThisShift: [{ key: 'P-9', done: true }],
};

test('So far shows every open problem once, Must know first; a count shows only its own (#251)', () => {
  assert.equal(keys(soFarItems(CURRENT)), 'P-3 P-1 P-2');
  assert.equal(keys(soFarItems(CURRENT, 'quiet')), 'P-3 P-2');
  assert.equal(keys(soFarItems(CURRENT, 'raised')), 'P-1 P-9');
  assert.equal(keys(soFarItems(CURRENT, 'closed')), 'P-9');
  assert.deepEqual(soFarItems({}, 'raised'), []);
  assert.deepEqual(soFarItems({}), []);
});

test('five at a time: every problem is on one page, and a page past the end is the last one', () => {
  const list = Array.from({ length: 45 }, (_, i) => i);
  assert.equal(pageOf(list, 0).total, 9);
  assert.deepEqual(Array.from({ length: 9 }, (_, p) => pageOf(list, p).shown).flat(), list);
  assert.deepEqual(pageOf(list.slice(0, 7), 8), { at: 1, total: 2, shown: [5, 6] });
  assert.deepEqual(pageOf([], 3), { at: 0, total: 1, shown: [] });
});
