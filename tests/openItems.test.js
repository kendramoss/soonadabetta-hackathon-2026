import { test } from 'node:test';
import assert from 'node:assert/strict';
import { columnItems, filterItems, machineNames, sortItems } from '../src/lib/openItems.js';

const item = (key, over = {}) => ({ key, summary: `Item ${key}`, line: 'Line 1', category: 'task', score: 0, ...over });
const keys = (list) => list.map((i) => i.key).join(' ');
const ITEMS = [
  item('P-1', { score: 200, machine: 'dryer-2', openedAt: '2026-12-16T02:00:00Z' }),
  item('P-2', { score: 1000, category: 'safety', machine: 'conveyor-2', openedAt: '2026-12-15T02:00:00Z', lastComment: 'Raj: oil under the belt' }),
  item('P-3', { score: 600, category: 'breakdown', line: 'Line 3', machine: 'moulder-07', openedAt: '2026-12-10T02:00:00Z' }),
  item('P-4', { score: 100, machine: null, openedAt: null }),
];

test('sorts by urgency, age and machine; items without the value go last', () => {
  assert.equal(keys(sortItems(ITEMS)), 'P-2 P-3 P-1 P-4');
  assert.equal(keys(sortItems(ITEMS, 'newest')), 'P-1 P-2 P-3 P-4');
  assert.equal(keys(sortItems(ITEMS, 'oldest')), 'P-3 P-2 P-1 P-4');
  assert.equal(keys(sortItems(ITEMS, 'machine')), 'P-2 P-1 P-3 P-4');
  assert.equal(keys(ITEMS), 'P-1 P-2 P-3 P-4', 'the list given is not changed');
});

test('search finds a machine, a key or words in the latest comment, in any order and capitals', () => {
  assert.equal(keys(filterItems(ITEMS, { text: 'Moulder 07' })), 'P-3');
  assert.equal(keys(filterItems(ITEMS, { text: 'moulder-07' })), 'P-3');
  assert.equal(keys(filterItems(ITEMS, { text: 'p-4' })), 'P-4');
  assert.equal(keys(filterItems(ITEMS, { text: 'belt OIL' })), 'P-2');
  assert.equal(keys(filterItems(ITEMS, { text: 'nothing like this' })), '');
  assert.equal(filterItems(ITEMS, { text: '   ' }).length, 4);
});

test('line and kind filters work together with the search', () => {
  assert.equal(keys(filterItems(ITEMS, { line: 'Line 3' })), 'P-3');
  assert.equal(keys(filterItems(ITEMS, { kind: 'safety' })), 'P-2');
  assert.equal(keys(filterItems(ITEMS, { line: 'Line 3', kind: 'safety' })), '');
});

test('a line column shows three items but never hides a safety or line-down item', () => {
  const many = [1, 2, 3, 4, 5].map((n) => item(`P-${n}`));
  assert.equal(keys(columnItems(many)), 'P-1 P-2 P-3');
  many[4] = item('P-5', { category: 'line-down' });
  assert.equal(keys(columnItems(many)), 'P-1 P-2 P-3 P-5');
});

test("a line's heading names its machines, three at most", () => {
  assert.equal(machineNames(['Conveyor-2']), 'Conveyor-2');
  assert.equal(machineNames(['A', 'B', 'C', 'D', 'E']), 'A, B, C +2 more');
  assert.equal(machineNames(undefined), '');
  // Inside a line, every machine is named.
  assert.equal(machineNames(['A', 'B', 'C', 'D', 'E'], Infinity), 'A, B, C, D, E');
});
