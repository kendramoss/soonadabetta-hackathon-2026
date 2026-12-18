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
  assert.match(text, /^Handover from the night shift \(Wed 9 Dec, 23:00–07:00\)\.\n3 problems are still open\. 2 raised this shift, 1 fixed\.\n/);
  assert.match(text, /\nFixed this shift:\n- Dryer 2 alarm \(PLANT-58\)\.$/);
  assert.match(text, /\nOther open problems:\n- Replace worn belt guard \(Line 2, PLANT-55\)\.\n/);
  assert.match(text, /\nSafety:\n- Hydraulic oil leak on Line 1 walkway \(Conveyor-2, PLANT-50\)[^\n]*\n\nQuality hold:\n- /, 'safety on top; Line 1 is in the title, so not said twice');
  assert.match(text, /\nNo update this shift: PLANT-55\.\n/, 'names the ones nobody touched');
  assert.doesNotMatch(text, /Still open/, 'no "still open" on each line');
  assert.match(text, /PLANT-50\).* Latest: Taped off, absorbent down\./);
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
  assert.match(ruleDraft(f), /\nMy comments:\n- Call stores about PLANT-90\.$/);
  assert.ok(factKeys(f).has('PLANT-90'));
});

test('ruleDraft: a busy plant keeps every Must know item, gives next steps and says how many are left out (#228)', () => {
  const it = (n, category, over = {}) => ({ key: `PLANT-${n}`, summary: `Problem number ${n} on a machine with quite a long name`, category, line: 'Line 4', machine: 'moulder-11', quiet: true, next: 'Maintenance to look at it before the mould change.', ...over });
  const must = [it(1, 'safety'), it(2, 'line-down', { line: 'No line', machine: null })];
  const open = [...must, ...Array.from({ length: 43 }, (_, n) => it(n + 3, 'breakdown'))];
  const text = ruleDraft(draftFacts({ shift: { label: 'Day shift' }, mustKnow: must, open, newThisShift: [], resolvedThisShift: [], counts: { new: 0, resolved: 0, open: 45 } }));
  assert.ok(text.length <= MAX_DRAFT && !text.endsWith('…'), 'whole lines only');
  assert.match(text, /\(PLANT-2\)\. Next: Maintenance to look at it before the mould change\./, 'next step; "No line" is not written');
  const listed = text.match(/PLANT-\d+/g).length;
  assert.match(text, new RegExp(`\\nNobody updated these in Jira this shift\\. ${45 - listed} more problems are open: see the Open problems tab\\.$`));
  const long = `${'Check the tape. '.repeat(11)}Then keep the walkway closed until it is fixed.`;
  assert.match(ruleDraft(draftFacts({ shift: {}, mustKnow: [{ ...must[0], next: `${long.slice(0, 199)}…` }], open: [], counts: {} })), /Next: (Check the tape\. ?)+\n/, 'never half an instruction');
  assert.ok(!ruleDraft(draftFacts({ shift: {}, mustKnow: [{ ...must[0], nextOld: true }], open: [], counts: {} })).includes('Next:'), 'an old next step is not repeated');
});
