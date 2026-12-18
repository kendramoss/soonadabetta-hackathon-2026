// The same shift key can mean another shift after Plant settings change (#262 item 3), and only the
// person who took a turn, once, can give it back (items 5 and 8).
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { H, S, agent, at, board, fresh, hooks, index, issue, issues, keys, pages, privacy, readAndSign, store } from './helpers/plant.js';

const A = '2026-12-18-A'; // 23:00–07:00Z on 3x8, 23:00–11:00Z on 2x12
const B = '2026-12-18-B'; // 07:00–15:00Z
const oldTurn = (shiftKey, accountId, iso) => store.set(`ack:PLANT:${shiftKey}`, { accountId, displayName: `User ${accountId}`, at: new Date(iso).toISOString() });
beforeEach(() => fresh('2026-12-18T07:02:00Z'));

for (const kind of ['a turn taken now', 'a turn production stored']) {
  test(`a change of shift pattern never reuses ${kind}, its handover or its ticks (#262)`, async () => {
    issues.push(issue(1, 'Guard missing', ['safety'], '2026-12-18T01:00:00Z'));
    await H.runScheduledHandover(new Date());
    await readAndSign('ana', A);
    if (kind === 'a turn production stored') {
      oldTurn(A, 'ana', '2026-12-18T07:03:00Z');
      store.set(`published:PLANT:${A}`, 1);
    }
    at('2026-12-18T07:30:00Z');
    await board.saveSettings('boss', { shiftPattern: '2x12' });
    issues.push(issue(9, 'Oil leak', ['safety'], '2026-12-18T09:00:00Z'));
    at('2026-12-18T11:05:00Z');
    assert.equal((await H.runScheduledHandover(new Date())).generated, A);
    const { brief, myReads } = await board.getBoard('ana');
    assert.match(brief.shift.label, /Day shift/);
    assert.deepEqual([keys(brief), brief.acknowledgement, myReads], [['PLANT-9', 'PLANT-1'].sort(), null, []]);
    assert.equal(pages.length, 2, 'and the first shift keeps its page');
    await assert.rejects(board.acknowledge('ana', { shiftKey: A }), /PLANT-1/);
    await readAndSign('nia', A);
    assert.equal((await S.getBrief(A)).acknowledgement.accountId, 'nia');
    assert.equal((await S.getSignoffs()).filter((s) => s.event === 'signed').length, 2, 'both stay in the history');
  });
}

test('a turn production already reused for a longer shift no longer counts for it (#262)', async () => {
  await board.saveSettings('boss', { shiftPattern: '2x12' });
  at('2026-12-18T11:05:00Z');
  await H.runScheduledHandover(new Date());
  oldTurn(A, 'ana', '2026-12-18T07:03:00Z'); // before this shift ended
  assert.equal((await board.getBoard('nia')).brief.acknowledgement, null);
  assert.equal((await board.acknowledge('nia', { shiftKey: A })).alreadyTaken, false);
  assert.equal((await S.getBrief(A)).acknowledgement.accountId, 'nia');
});

test('asking for a past shift that the new pattern gives other hours says none is stored (#262)', async () => {
  await H.runScheduledHandover(new Date());
  await board.saveSettings('boss', { shiftPattern: '2x12' });
  at('2026-12-19T12:00:00Z');
  assert.match((await index.actionShiftBrief({ shift: A }, agent('ana'))).error, /No handover is stored/);
});

test('giving back twice never removes the next person\'s turn (#262)', async () => {
  at('2026-12-18T15:02:00Z');
  await board.getBoard('ana');
  await board.acknowledge('ana', { shiftKey: B });
  let waiting = 0;
  let go;
  const gate = new Promise((r) => (go = r));
  // Both calls have read Ana's turn; the second is held just before it would remove it.
  hooks.beforeSet = async (k) => (k.startsWith('turngone:') && (waiting += 1) === 2 ? gate : null);
  hooks.beforeDelete = async (k) => (k.startsWith('ack:') && (waiting += 1) === 2 ? gate : null);
  const first = board.giveBackTurn('ana', { shiftKey: B });
  const second = board.giveBackTurn('ana', { shiftKey: B });
  assert.equal((await first).undone, true);
  assert.equal((await board.acknowledge('bob', { shiftKey: B })).alreadyTaken, false);
  go();
  assert.equal((await second).undone, false);
  assert.equal((await S.getBrief(B)).acknowledgement?.accountId, 'bob');
  assert.deepEqual((await S.getSignoffs()).map((s) => `${s.event}:${s.accountId}`).sort(), ['given back:ana', 'signed:ana', 'signed:bob']);
});

test('a give-back that stopped halfway can be done again a minute later (#262)', async () => {
  at('2026-12-18T15:02:00Z');
  await board.getBoard('ana');
  await board.acknowledge('ana', { shiftKey: B });
  hooks.beforeDelete = () => Promise.reject(new Error('timeout'));
  await assert.rejects(board.giveBackTurn('ana', { shiftKey: B }));
  delete hooks.beforeDelete;
  assert.equal((await board.giveBackTurn('ana', { shiftKey: B })).undone, false);
  at('2026-12-18T15:04:00Z');
  assert.equal((await board.giveBackTurn('ana', { shiftKey: B })).undone, true);
});

test('a name change being saved never puts an old turn over a new one (#262)', async () => {
  at('2026-12-18T15:02:00Z');
  await board.getBoard('ana');
  await board.acknowledge('ana', { shiftKey: B });
  for (const next of ['bob', null]) {
    let done = false;
    store.set('privacy:job', { changes: { [next ? 'ana' : 'bob']: { name: 'New name', at: 'x' } }, step: 1, cursor: null });
    hooks.beforeSet = async (k, v) => {
      if (!k.startsWith('ack:') || v.displayName !== 'New name' || done) return;
      done = true;
      await board.giveBackTurn(next ? 'ana' : 'bob', { shiftKey: B });
      if (next) await board.acknowledge(next, { shiftKey: B });
    };
    const { runPrivacyReport } = await import('../src/services/privacy.js');
    await runPrivacyReport(new Date());
    assert.ok(done);
    assert.equal((await S.getBrief(B)).acknowledgement?.accountId, next ?? undefined);
  }
});

test('the turn was saved but the answer got lost: it is in the history, and the person is told it is theirs (#262)', async () => {
  at('2026-12-18T15:02:00Z');
  await board.getBoard('ana');
  hooks.afterSet = (k) => (k.startsWith('ack:') ? Promise.reject(new Error('timeout')) : null);
  const answer = await index.actionTakeTurn({}, agent('ana'));
  assert.equal(answer.done, true);
  assert.deepEqual((await S.getSignoffs()).map((s) => s.accountId), ['ana']);
});
