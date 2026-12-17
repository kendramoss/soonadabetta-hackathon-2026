import assert from 'node:assert/strict';
import { test } from 'node:test';
import { needOf, planOf } from '../src/lib/voice.js';

const items = [
  { key: 'PLANT-280', summary: 'Hydraulic oil leak on walkway beside Conveyor-2', machine: 'Conveyor-2', line: 'Line 1' },
  { key: 'PLANT-292', summary: 'Hot glue splashing past the cover on Case-sealer-1', machine: 'Case-sealer-1', line: 'Line 6' },
  { key: 'PLANT-279', summary: 'Moulder-07 overheating, barrel zone 3 alarm', machine: 'Moulder-07', line: 'Line 3' },
  { key: 'PLANT-300', summary: 'Slow ejector', machine: 'Moulder-05', line: 'Line 3' },
  { key: 'PLANT-301', summary: 'Sensor fault', machine: 'Moulder-05', line: 'Line 3' },
];
const ctx = {
  projectKey: 'PLANT', items, machines: ['Conveyor-2', 'Case-sealer-1', 'Moulder-07', 'Moulder-05', 'Conveyor-12'], lines: ['Line 1', 'Line 3', 'Line 6'],
  mustKnow: ['PLANT-280', 'PLANT-292', 'PLANT-279'], reads: [], taken: false, mine: false, canAsk: true,
};
const one = (text, more) => {
  const list = planOf(text, { ...ctx, ...more });
  assert.equal(list.length, 1, `${text} → ${JSON.stringify(list)}`);
  return list[0];
};

test('voice: a comment goes to the item on the machine named, however the number is said', () => {
  for (const said of ['Comment on conveyor 2 the hose fitting is replaced', 'please add a comment on Conveyor two that the hose fitting is replaced', 'comment on plant 280 the hose fitting is replaced.', 'comment on the first one the hose fitting is replaced', 'comment on the oil leak that the hose fitting is replaced']) {
    const a = one(said);
    assert.deepEqual([a.kind, a.issueKey, a.text], ['comment', 'PLANT-280', 'The hose fitting is replaced.'], said);
  }
  assert.equal(one('comment on molder seven that the filter is clean').issueKey, 'PLANT-279');
});

test('voice: one sentence can hold several things, and "and" inside a comment does not split it', () => {
  assert.deepEqual(planOf('Comment on conveyor 2 the hose is replaced and mark it as read and then tell the next shift to keep the tape up', ctx).map((a) => [a.kind, a.issueKey ?? a.text]), [['comment', 'PLANT-280'], ['read', 'PLANT-280'], ['note', 'Keep the tape up.']]);
  assert.equal(one('comment on moulder 7 that the filter is clean and the alarm stopped and is now quiet').text, 'The filter is clean and the alarm stopped and is now quiet.');
});

test('voice: two problems on one machine, or none, means the person picks', () => {
  const two = one('comment on moulder 5 it is slow again');
  assert.deepEqual([two.issueKey, two.options.map((o) => o.key)], [null, ['PLANT-300', 'PLANT-301']]);
  assert.equal(needOf(two), 'Pick which problem it is.');
  assert.equal(one('comment the belt is loose').options.length, items.length);
  // The Must know one is picked to start with, the list stays, and "it" follows.
  const more = [...items, { key: 'PLANT-310', summary: 'Belt edge fraying', machine: 'Conveyor-2', line: 'Line 1' }];
  const [a, b] = planOf('comment on conveyor 2 that the hose is replaced and mark it as read', { ...ctx, items: more });
  assert.deepEqual([a.issueKey, a.options.length, b.issueKey], ['PLANT-280', 2, 'PLANT-280']);
});

test('voice: marking as read is one Must know item at a time, never all at once', () => {
  assert.match(one('mark everything as read').stop, /Say which one/);
  assert.equal(one('mark the second one as read').issueKey, 'PLANT-292');
  assert.deepEqual(one('mark moulder 5 as read').options.map((o) => o.key), ctx.mustKnow); // open, but not Must know
});

test('voice: the turn waits for every Must know item, also ones marked in the same sentence', () => {
  assert.match(one('take the turn').stop, /PLANT-280, PLANT-292, PLANT-279/);
  const list = planOf('mark moulder 7 as read and take the turn', { ...ctx, reads: ['PLANT-280', 'PLANT-292'] });
  assert.deepEqual(list.map((a) => [a.kind, a.stop]), [['read', undefined], ['turn', undefined]]);
  assert.match(one('take over', { taken: true }).stop, /Someone has taken/);
  assert.match(one('give back the turn').stop, /don't have the turn/);
});

test('voice: a report fills in only what was said, and lists the rest', () => {
  const a = one('Report oil dripping from the motor on conveyor 2');
  assert.deepEqual([a.report.template, a.report.machine, a.report.line, a.report.title], ['safety', 'Conveyor-2', 'Line 1', 'Oil dripping from the motor on conveyor 2']);
  assert.deepEqual(a.report.answers, { hazard: 'Oil dripping from the motor on conveyor 2.' });
  assert.match(needOf(a), /Where exactly\?, What has been done to make it safe\?, What still needs doing/);
  const b = one('report that moulder 7 is jammed and running at reduced speed');
  assert.deepEqual([b.report.template, b.report.answers.running], ['breakdown', 'Running at reduced speed']);
});

test('voice: finding things sets the same filters as the Problems tab', () => {
  assert.deepEqual(one('show me the safety problems on line 3').find, { text: '', line: 'Line 3', kind: 'safety' });
  assert.deepEqual(one('find moulder 7').find, { text: 'Moulder-07', line: '', kind: '' });
  assert.deepEqual(one('find glue').find, { text: 'glue', line: '', kind: '' });
  assert.equal(one('show open problems').tab, 'lines');
  assert.equal(one('go to end of shift').tab, 'end');
});

test('voice: anything else is a question for Vicis, when Rovo is on', () => {
  assert.deepEqual([one('has moulder 7 overheated before').kind, one('has moulder 7 overheated before').text], ['ask', 'Has moulder 7 overheated before?']);
  assert.match(one('who fixed it last time', { canAsk: false }).stop, /Rovo/);
  assert.deepEqual(planOf('  ', ctx), []);
  assert.equal(one('comment on conveyor 12 it is loud').options.length, items.length); // not Conveyor-2
});
