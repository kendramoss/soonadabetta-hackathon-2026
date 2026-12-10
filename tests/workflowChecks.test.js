// Workflow checks (#123): the pure rules.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixRequired, signedBeforeClose } from '../src/services/workflowChecks.js';

test('fix required: breakdown and line-down need a fix comment; other kinds pass', () => {
  assert.equal(fixRequired({ category: 'breakdown', lastComment: null }).result, false);
  assert.match(fixRequired({ category: 'line-down', lastComment: '' }).errorMessage, /how it was fixed/);
  assert.equal(fixRequired({ category: 'breakdown', lastComment: 'Replaced the belt.' }).result, true);
  assert.equal(fixRequired({ category: 'task', lastComment: null }).result, true);
  assert.equal(fixRequired(null).result, true);
});

test('signed before close: a safety item in an unsigned handover is stopped', () => {
  const brief = { shift: { label: 'Morning shift' }, mustKnow: [{ key: 'PLANT-1' }] };
  const r = signedBeforeClose({ key: 'PLANT-1', category: 'safety' }, brief);
  assert.equal(r.result, false);
  assert.match(r.errorMessage, /handover for the Morning shift/);
  assert.equal(signedBeforeClose({ key: 'PLANT-1', category: 'safety' }, { ...brief, acknowledgement: { at: 'x' } }).result, true);
  assert.equal(signedBeforeClose({ key: 'PLANT-9', category: 'safety' }, brief).result, true, 'not in the handover');
  assert.equal(signedBeforeClose({ key: 'PLANT-1', category: 'breakdown' }, brief).result, true);
});
