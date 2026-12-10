// Similar past failures in different words (#107).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findSimilar, ideas, machinesIn } from '../src/lib/similar.js';

const machines = ['conveyor-2', 'moulder-07', 'moulder-05', 'dryer-2'];
const past = [
  { key: 'PLANT-23', summary: 'Conveyor-2 hydraulic leak', machine: 'conveyor-2', line: 'Line 1', openedAt: '2026-10-01T00:00:00Z', resolvedAt: '2026-10-02T00:00:00Z', lastComment: 'Replaced the tensioner hose.' },
  { key: 'PLANT-24', summary: 'Conveyor-2 belt edge frayed', machine: 'conveyor-2', line: 'Line 1', openedAt: '2026-10-05T00:00:00Z', resolvedAt: '2026-10-06T00:00:00Z' },
  { key: 'PLANT-25', summary: 'Moulder-07 overheating, zone 3', machine: 'moulder-07', line: 'Line 3', openedAt: '2026-10-07T00:00:00Z', resolvedAt: '2026-10-08T00:00:00Z', lastComment: 'Cleaned the cooling line.' },
  { key: 'PLANT-26', summary: 'Oil drip under press 4', machine: null, line: 'Line 2', openedAt: '2026-10-09T00:00:00Z', resolvedAt: '2026-10-10T00:00:00Z' },
];

test('machinesIn: label, words and short form', () => {
  assert.deepEqual(machinesIn('oil on the floor by C2', machines), ['conveyor-2']);
  assert.deepEqual(machinesIn('Moulder 7 too hot', machines), ['moulder-07']);
  assert.deepEqual(machinesIn('M7 alarm', machines), ['moulder-07']);
  assert.deepEqual(machinesIn('nothing here', machines), []);
});

test('ideas: different words, same idea', () => {
  assert.deepEqual([...ideas('oil on the floor').keys()], ['fluid']);
  assert.deepEqual([...ideas('Hydraulic leak').keys()].sort(), ['fluid', 'leak']);
  assert.deepEqual([...ideas('running low').keys()], ['level']);
  assert.deepEqual([...ideas('down').keys()], [], 'a weak word alone does not count');
});

test('findSimilar: "oil on the floor by C2" looks like the Conveyor-2 hydraulic leak', () => {
  const found = findSimilar({ key: 'PLANT-90', summary: 'oil on the floor by C2', openedAt: '2026-12-01T00:00:00Z' }, past, { machines });
  assert.equal(found[0].key, 'PLANT-23');
  assert.match(found[0].why, /same machine \(conveyor-2\)/);
  assert.match(found[0].why, /oil \/ hydraulic/);
  assert.equal(found[0].fix, 'Replaced the tensioner hose.');
  assert.ok(!found.some((f) => f.key === 'PLANT-24'), 'same machine but a different problem');
});

test('findSimilar: two shared ideas match across machines; one does not', () => {
  const found = findSimilar({ key: 'X-1', summary: 'Hydraulic oil leaking near the press', openedAt: '2026-12-01T00:00:00Z' }, past, { machines });
  assert.deepEqual(found.map((f) => f.key).sort(), ['PLANT-23', 'PLANT-26']);
  assert.deepEqual(findSimilar({ key: 'X-2', summary: 'Too hot in the canteen', openedAt: '2026-12-01T00:00:00Z' }, past, { machines }), []);
});

test('findSimilar: skips itself, excluded keys and later issues; at most three', () => {
  const issue = { key: 'PLANT-25', summary: 'Moulder-07 temperature alarm', machine: 'moulder-07', openedAt: '2026-10-07T12:00:00Z' };
  assert.deepEqual(findSimilar(issue, past, { machines }).map((f) => f.key), []);
  const later = { ...issue, key: 'PLANT-99', openedAt: '2026-12-01T00:00:00Z' };
  assert.deepEqual(findSimilar(later, past, { machines }).map((f) => f.key), ['PLANT-25']);
  assert.deepEqual(findSimilar(later, past, { machines, exclude: ['PLANT-25'] }), []);
});
