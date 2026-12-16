import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TEMPLATES, describeItem, machineLabel, nextStepOf, validateItem } from '../src/lib/templates.js';
import { demoStory, issueFields } from '../src/lib/demoStory.js';
import { getShiftByKey } from '../src/lib/shifts.js';

test('every template asks what the next shift must do, and it is required', () => {
  for (const t of TEMPLATES) {
    const next = t.fields.find((f) => f.id === 'next');
    assert.ok(next?.required, t.id);
    assert.equal(t.fields.at(-1).id, 'next', `${t.id}: the next step comes last`);
  }
});

test('machine labels match the labels plant memory searches for', () => {
  assert.equal(machineLabel('Moulder-07'), 'machine-moulder-07');
  assert.equal(machineLabel(' label printer 2 '), 'machine-label-printer-2');
  assert.equal(machineLabel('machine-Dryer-2'), 'machine-dryer-2');
});

test('optional answers left empty are left out of the description', () => {
  const item = validateItem(
    { template: 'task', title: 'Top up dryer 2', line: 'Line 3', answers: { what: 'Top up dryer 2', next: 'Stores, by 10:00' } },
    { lines: ['Line 3'] },
  );
  const headings = describeItem(item).content.filter((n) => n.type === 'heading').map((n) => n.content[0].text);
  assert.deepEqual(headings, ['What needs doing?', 'Who does it, and by when?']);
});

test('every demo issue is written with its template, every required answer filled', () => {
  const story = demoStory(getShiftByKey('2026-12-07-C'));
  for (const item of story) {
    const t = TEMPLATES.find((x) => x.id === item.template);
    assert.ok(t, item.summary);
    for (const f of t.fields) if (f.required) assert.ok(item.answers[f.id], `${item.summary}: ${f.id}`);
    const { description } = issueFields(item, { projectKey: 'PLANT' });
    assert.ok(description.content.some((n) => n.type === 'heading'), item.summary);
  }
});

test('the next step is read back word for word from every template description', () => {
  for (const template of TEMPLATES) {
    const answers = Object.fromEntries(template.fields.map((f) => [f.id, `Answer for ${f.id}`]));
    answers.next = 'Keep Moulder-07 at 80%. Check TC-3 by 09:00.';
    const doc = describeItem({ template, line: 'Line 3', machine: 'Moulder-07', answers }, { by: 'Raj', roughNote: 'keep slow' });
    assert.equal(nextStepOf(doc), answers.next, template.id);
  }
});

test('an issue without a template has no next step, and the board falls back to its latest note', () => {
  for (const d of [null, undefined, 'plain text', { type: 'doc', content: [] }, { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Broken' }] }] }]) {
    assert.equal(nextStepOf(d), null);
  }
});
