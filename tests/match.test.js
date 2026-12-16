import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sameSpelling, spellings, tokens, machineMatches, matchMachines, resolveLine } from '../src/lib/match.js';

const MACHINES = ['moulder-07', 'moulder-05', 'conveyor-2', 'dryer-2', 'label-printer-2', 'palletiser-2'];
const LINES = ['Line 1', 'Line 2', 'Line 3'];

test('tokens normalise case, separators and leading zeros', () => {
  assert.deepEqual(tokens('Moulder-07'), ['moulder', '7']);
  assert.deepEqual(tokens('MOULDER07'), ['moulder', '7']);
  assert.deepEqual(tokens('machine-moulder 7'), ['moulder', '7']);
});

test('the same machine written different ways', () => {
  for (const q of ['moulder-07', 'Moulder 7', 'MOULDER07', 'moulder 07']) {
    assert.ok(machineMatches(q, 'moulder-07'), q);
  }
  assert.ok(!machineMatches('moulder 5', 'moulder-07'));
});

test('a family name matches every machine in it', () => {
  assert.deepEqual(matchMachines('conveyor', MACHINES), ['conveyor-2']);
  assert.deepEqual(matchMachines('moulder', MACHINES), ['moulder-05', 'moulder-07']);
  assert.deepEqual(matchMachines('label printer', MACHINES), ['label-printer-2']);
});

test('unknown machines match nothing', () => {
  assert.deepEqual(matchMachines('extruder-9', MACHINES), []);
  assert.deepEqual(matchMachines('', MACHINES), []);
  assert.ok(!machineMatches('conveyor 2 belt', 'conveyor-2'));
});

test('lines resolve from loose input', () => {
  for (const q of ['Line 3', 'line 3', 'line3', 'L3', '3', 'LINE-3']) {
    assert.equal(resolveLine(q, LINES), 'Line 3', q);
  }
  assert.equal(resolveLine('Line 9', LINES), null);
  assert.equal(resolveLine('', LINES), null);
});

test('non-numbered line names resolve exactly', () => {
  assert.equal(resolveLine('packing', ['Packing', 'Line 1']), 'Packing');
});

test('one machine written two ways is one machine (#225)', () => {
  const got = sameSpelling([{ machine: 'moulder-07' }, { machine: 'moulder-7' }, { machine: null }, { machine: 'moulder-5' }]);
  assert.deepEqual(got.map((i) => i.machine), ['moulder-07', 'moulder-07', null, 'moulder-5']);
  assert.deepEqual(spellings('moulder-07'), ['moulder-07', 'moulder-7']);
  assert.deepEqual(spellings('press'), ['press']);
});
