// The name the app puts in front of a handover note on an issue: shown, but never stored in the text (#255).
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { APP, H, S, agent, at, board, comments, fresh, getPreviousShift, index, issue, issues, privacy, readAndSign, site, store } from './helpers/plant.js';
const { runPrivacyReport } = await import('../src/services/privacy.js');

const B = '2026-12-18-B';
const leakWith = (text, author = APP) => issue(1, 'Oil leak', ['safety'], '2026-12-18T08:00:00Z', { comments: [{ body: text, created: '2026-12-18T14:00:00Z', author }] });
const everything = () => JSON.stringify([...store.entries()]);
const account = async (accountId, status) => {
  privacy.report = async (people) => (people.some((p) => p.accountId === accountId) ? [{ accountId, status }] : []);
  return runPrivacyReport(new Date());
};
beforeEach(async () => {
  await fresh('2026-12-18T14:00:00Z');
  site.names = { 'acc-x': 'Dan Lim', 'acc-1': 'Siti Rahman' };
});

/** Dan leaves a note on the leak, and the shift's handover is built with it. */
async function danLeavesNote() {
  issues.push(issue(1, 'Oil leak', ['safety'], '2026-12-18T08:00:00Z'));
  await board.leaveNote('acc-x', { text: 'Hose replaced.', issueKey: 'PLANT-1' });
  issues[0] = leakWith(comments()[0].body.body.content[0].content[0].text);
  at('2026-12-18T15:02:00Z');
  await board.getBoard('acc-1');
}

test('the board and agents show who wrote the note; storage keeps the name apart from the text (#255)', async () => {
  await danLeavesNote();
  const brief = await S.getBrief(B);
  assert.equal(brief.mustKnow[0].lastComment, 'Dan Lim (handover note): Hose replaced.');
  assert.equal((await index.actionShiftBrief({}, agent('acc-1'))).mustKnow[0].latestNote, 'Dan Lim (handover note): Hose replaced.');
  const stored = store.get(`brief:PLANT:${B}`);
  assert.deepEqual([stored.open[0].lastComment, stored.open[0].noteBy, stored.people], ['Hose replaced.', 'Dan Lim', { 'acc-x': 'Dan Lim' }]);
});

test('a closed account: the name leaves the stored handover, signed or not, and does not come back (#255)', async () => {
  await danLeavesNote();
  await readAndSign('acc-1', B);
  assert.equal((await account('acc-x', 'closed')).closed, 1);
  assert.doesNotMatch(everything(), /Dan Lim|acc-x/);
  assert.equal((await S.getBrief(B)).mustKnow[0].lastComment, 'Handover note: Hose replaced.');
  // Jira still has the comment with the name, and the issue is still open for the next handovers.
  at('2026-12-18T23:02:00Z');
  await H.runScheduledHandover(new Date());
  assert.equal((await S.getBrief('2026-12-18-C')).mustKnow[0].lastComment, 'Handover note: Hose replaced.');
  assert.doesNotMatch(everything(), /Dan Lim|acc-x/);
});

test('a changed name is updated in the stored handover (#255)', async () => {
  await danLeavesNote();
  site.names['acc-x'] = 'Daniel Lim';
  await account('acc-x', 'updated');
  assert.equal((await S.getBrief(B)).mustKnow[0].lastComment, 'Daniel Lim (handover note): Hose replaced.');
  assert.doesNotMatch(everything(), /Dan Lim/);
});

for (const status of ['closed', 'updated']) {
  test(`text production already stored with the name in it is cleaned too: ${status} (#255)`, async () => {
    const shift = getPreviousShift(at('2026-12-18T15:02:00Z'));
    const item = (key, lastComment) => ({ key, summary: key, category: 'safety', line: 'Line 1', lastComment });
    const open = [
      { ...item('PLANT-1', 'Dan Lim (handover note): Hose replaced.'), seenBefore: { count: 1, days: 120, last: { key: 'PLANT-0', fix: 'Dan Lim (handover note): New seal.' } } },
      item('PLANT-2', 'Siti Rahman (handover note): Taped off.'),
      item('PLANT-3', 'Asked Dan Lim (handover note): to look'),
    ];
    store.set(`brief:PLANT:${B}`, {
      version: 1, generatedAt: new Date().toISOString(), shift: { key: B, label: 'x', start: shift.start.toISOString(), end: shift.end.toISOString() },
      lines: [], gaps: [], open, mustKnowKeys: ['PLANT-1'], carryOverKeys: [], newThisShift: [], resolvedThisShift: [], counts: {}, people: { 'acc-1': 'Siti Rahman' },
    });
    store.set(`note:PLANT:${B}:2026-12-18T14:00:00.000Z-a`, { text: 'Hose replaced.', by: 'Dan Lim', accountId: 'acc-x', at: '2026-12-18T14:00:00.000Z', issueKey: 'PLANT-1' });
    store.set('person:acc-x', { at: '2026-12-18T14:00:00.000Z' });
    assert.equal((await S.getBrief(B)).open[0].lastComment, 'Dan Lim (handover note): Hose replaced.', 'shown as before until then');
    site.names['acc-x'] = 'Daniel Lim';
    await account('acc-x', status);
    const now = status === 'closed' ? 'Handover note: ' : 'Daniel Lim (handover note): ';
    const brief = await S.getBrief(B);
    assert.deepEqual([brief.open[0].lastComment, brief.open[0].seenBefore.last.fix], [`${now}Hose replaced.`, `${now}New seal.`]);
    assert.equal(brief.open[1].lastComment, 'Siti Rahman (handover note): Taped off.');
    assert.equal(brief.open[2].lastComment, 'Asked Dan Lim (handover note): to look', 'names people type are theirs');
  });
}

test('a note from before the app kept writers still shows its writer (#255)', async () => {
  store.set('note:PLANT:2026-12-17-B:2026-12-17T14:00:00.000Z-a', { text: 'x', by: 'Dan Lim', accountId: 'acc-x', at: '2026-12-17T14:00:00.000Z', issueKey: 'PLANT-1' });
  issues.push(leakWith('Dan Lim (handover note): Hose replaced.'));
  at('2026-12-18T15:02:00Z');
  assert.equal((await board.getBoard('acc-1')).brief.mustKnow[0].lastComment, 'Dan Lim (handover note): Hose replaced.');
});

test('the same words typed by a person stay as they typed them (#255)', async () => {
  issues.push(leakWith('Dan Lim (handover note): I typed this', { accountId: 'acc-1', displayName: 'Siti Rahman', accountType: 'atlassian' }));
  at('2026-12-18T15:02:00Z');
  assert.equal((await board.getBoard('acc-1')).brief.mustKnow[0].lastComment, 'Dan Lim (handover note): I typed this');
});
