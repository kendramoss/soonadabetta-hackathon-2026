// Draft handover (#106): the facts a draft may use, the rule-based draft, and the AI draft check.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_DRAFT, checkAiDraft, draftFacts, fitDraft, ruleDraft } from '../src/lib/draft.js';

const brief = {
  shift: { label: 'Night shift (Wed 9 Dec, 23:00–07:00)' },
  mustKnow: [
    { key: 'PLANT-50', summary: 'Hydraulic oil leak on Line 1 walkway', category: 'safety', line: 'Line 1', machine: 'Conveyor-2', lastComment: 'Taped off, absorbent down.' },
    { key: 'PLANT-51', summary: 'Quality hold on lot 4471', category: 'quality-hold', line: 'Line 3' },
  ],
  open: [
    { key: 'PLANT-50', summary: 'Hydraulic oil leak on Line 1 walkway', category: 'safety' },
    { key: 'PLANT-51', summary: 'Quality hold on lot 4471', category: 'quality-hold' },
    { key: 'PLANT-55', summary: 'Replace worn belt guard', category: 'task', line: 'Line 2' },
  ],
  newThisShift: [{ key: 'PLANT-50', summary: 'Hydraulic oil leak on Line 1 walkway', done: false }, { key: 'PLANT-58', summary: 'Dryer 2 alarm', done: true }],
  resolvedThisShift: [{ key: 'PLANT-58', summary: 'Dryer 2 alarm', line: 'Line 3', lastComment: 'Reset the thermostat.' }],
  gaps: [{ key: 'PLANT-55', summary: 'Replace worn belt guard' }],
};

test('draftFacts: Must know first, each item once, only this shift\'s updates', () => {
  const f = draftFacts(brief);
  assert.deepEqual(f.mustKnow.map((i) => i.key), ['PLANT-50', 'PLANT-51']);
  assert.deepEqual(f.raised.map((i) => i.key), ['PLANT-58'], 'PLANT-50 is already in Must know');
  assert.equal(f.raised[0].done, true);
  assert.deepEqual(f.fixed, [], 'PLANT-58 was raised and fixed this shift: said once, under raised');
  assert.deepEqual(f.stillOpen.map((i) => i.key), ['PLANT-55']);
  assert.equal(f.stillOpen[0].noUpdateThisShift, true);
  assert.equal(f.stillOpen[0].latestNote, undefined, 'no older note repeated');
});

test('ruleDraft: every item cited by key, in plain lines, under the limit', () => {
  const text = ruleDraft(draftFacts(brief));
  for (const k of ['PLANT-50', 'PLANT-51', 'PLANT-58', 'PLANT-55']) assert.match(text, new RegExp(k));
  assert.match(text, /^Night shift \(Wed 9 Dec, 23:00–07:00\): 2 raised, 1 fixed, 3 still open\.\n/);
  assert.match(text, /\n- Fixed: PLANT-58 Dryer 2 alarm\. Raised and fixed this shift\.$/);
  assert.match(text, /\n- Open: PLANT-55 Replace worn belt guard \(Line 2\)\. No update this shift\./);
  assert.match(text, /\n- Safety: PLANT-50 [^\n]*\n- Quality hold: PLANT-51/, 'Must know first, safety on top');
  assert.doesNotMatch(text, /Still open/, 'no "still open" on each line');
  assert.match(text, /PLANT-50 .*Latest: Taped off, absorbent down\./);
  assert.ok(text.length <= MAX_DRAFT);
});

test('ruleDraft: a quiet shift says so', () => {
  const text = ruleDraft(draftFacts({ shift: { label: 'Day shift' }, mustKnow: [], open: [], newThisShift: [], resolvedThisShift: [], gaps: [] }));
  assert.match(text, /Nothing new was logged/);
});

test('checkAiDraft: refuses invented keys and dropped Must know items, strips markdown', () => {
  const f = draftFacts(brief);
  assert.equal(checkAiDraft('Night shift.\n- PLANT-50 leak\n- PLANT-51 hold\n- PLANT-99 made up', f, 'PLANT'), null);
  assert.equal(checkAiDraft('Night shift.\n- PLANT-50 leak only', f, 'PLANT'), null);
  assert.equal(checkAiDraft('', f, 'PLANT'), null);
  assert.equal(checkAiDraft('## Night\n- **PLANT-50** leak\n- PLANT-51 hold', f, 'PLANT'), 'Night\n- PLANT-50 leak\n- PLANT-51 hold');
});

test('fitDraft: cuts long drafts at a line break', () => {
  const long = Array.from({ length: 100 }, (_, i) => `- PLANT-${i} something happened on the line`).join('\n');
  const cut = fitDraft(long);
  assert.ok(cut.length <= MAX_DRAFT);
  assert.ok(cut.endsWith('\n…'));
});

test('ruleDraft: the person\'s own notes go last, word for word, and their keys may be cited (#131)', async () => {
  const { factKeys } = await import('../src/lib/draft.js');
  const f = draftFacts(brief, { notes: [{ text: 'Call stores about PLANT-90.', accountId: 'a' }] });
  assert.match(ruleDraft(f), /\n- Note: Call stores about PLANT-90\.$/);
  assert.ok(factKeys(f).has('PLANT-90'));
});
