// Read and sign: the list is up to date, the right shift is signed, and no turn is lost (#262).
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { H, S, agent, at, board, calls, fresh, getPreviousShift, hooks, index, issue, issues, keys, readAndSign, searches, site, store } from './helpers/plant.js';
const { saveSettings } = await import('../src/services/settings.js');
const { rememberNew } = await import('../src/services/fresh.js');

const B = '2026-12-18-B'; // 07:00–15:00Z
const take = (id, mustKnowRead) => index.actionTakeTurn(mustKnowRead ? { mustKnowRead } : {}, agent(id));
const tasks = () => [1, 2, 3, 4].map((n) => issue(n, `Task ${n}`, [], `2026-12-18T${String(n + 7).padStart(2, '0')}:00:00Z`));
const confirmed = async () => (await S.getSignoffs())[0]?.confirmed.map((i) => i.key);
beforeEach(() => fresh());

for (const [how, before, minutes] of [
  ['a safety issue reopened three hours later', { labels: ['safety'], done: '2026-12-18T10:00:00Z' }, 180],
  ['an issue labelled safety two minutes later', { labels: [] }, 2],
]) {
  test(`signing on the board asks for ${how} first (#262)`, async () => {
    issues.push(...tasks(), issue(9, 'Guard missing', before.labels, '2026-12-18T14:50:00Z', { done: before.done }));
    const seen = keys((await board.getBoard('ana')).brief);
    for (const issueKey of seen) await board.markRead('ana', { shiftKey: B, issueKey, read: true });
    const now = at(new Date(Date.parse('2026-12-18T15:02:00Z') + minutes * 60000).toISOString());
    issues[4] = issue(9, 'Guard missing', ['safety'], '2026-12-18T14:50:00Z', { updated: now.toISOString() });
    await assert.rejects(board.acknowledge('ana', { shiftKey: B }), /^Error: Tick each Must know item as read first: PLANT-9\.$/);
    assert.equal((await S.getBrief(B)).acknowledgement, null);
    await board.markRead('ana', { shiftKey: B, issueKey: 'PLANT-9', read: true });
    assert.equal((await board.acknowledge('ana', { shiftKey: B })).alreadyTaken, false);
    assert.ok((await confirmed()).includes('PLANT-9'));
  });

  test(`signing through an agent asks for ${how} first (#262)`, async () => {
    issues.push(...tasks(), issue(9, 'Guard missing', before.labels, '2026-12-18T14:50:00Z', { done: before.done }));
    const first = (await take('ana')).mustKnowToConfirm.map((i) => i.key);
    const now = at(new Date(Date.parse('2026-12-18T15:02:00Z') + minutes * 60000).toISOString());
    issues[4] = issue(9, 'Guard missing', ['safety'], '2026-12-18T14:50:00Z', { updated: now.toISOString() });
    const second = await take('ana', first.join());
    assert.equal(second.done, false);
    assert.deepEqual(second.mustKnowToConfirm.map((i) => i.key), ['PLANT-9']);
    assert.equal((await take('ana', 'PLANT-9')).done, true);
    assert.ok((await confirmed()).includes('PLANT-9'));
  });
}

test('an open safety issue the stored list misses is found even if nobody touched it since (#262)', async () => {
  issues.push(issue(9, 'Guard missing', ['safety'], '2026-12-18T09:00:00Z'));
  site.lag = ['PLANT-9'];
  await board.getBoard('ana');
  delete site.lag;
  at('2026-12-18T15:14:00Z');
  await assert.rejects(board.acknowledge('ana', { shiftKey: B }), /PLANT-9/);
});

test('signing a list that is up to date costs one Jira search, and does not build it again (#262)', async () => {
  issues.push(...tasks());
  await board.getBoard('ana');
  const built = (await S.getBrief(B)).generatedAt;
  at('2026-12-18T15:10:00Z');
  for (const issueKey of keys(await S.getBrief(B))) await board.markRead('ana', { shiftKey: B, issueKey, read: true });
  calls.length = 0;
  await board.acknowledge('ana', { shiftKey: B });
  assert.deepEqual(calls.map((c) => c.path.split('?')[0].split('/').pop()), ['check', 'jql', 'user']);
  assert.equal((await S.getBrief(B)).generatedAt, built);
});

test('when Jira cannot answer, the turn is not taken and the message is short (#262)', async () => {
  await board.getBoard('ana');
  for (const [minute, broken] of [['10', 'search'], ['40', 'search'], ['10', 'bulk']]) {
    await fresh();
    await board.getBoard('ana');
    if (broken === 'bulk') await rememberNew(['1009']);
    at(`2026-12-18T15:${minute}:00Z`);
    site[broken] = 503;
    await assert.rejects(board.acknowledge('ana', { shiftKey: B }), /^Error: Jira can't be checked for new safety issues right now, so the turn was not taken\. Try again in a minute\.$/);
    assert.match((await take('ana')).error, /the turn was not taken/);
    assert.equal((await S.getBrief(B)).acknowledgement, null);
  }
});

test('only the latest finished shift can be signed; one already signed still says by whom (#262)', async () => {
  await board.getBoard('ana');
  at('2026-12-18T23:05:00Z');
  await assert.rejects(board.acknowledge('ana', { shiftKey: B }), /^Error: A newer handover is ready\. Reload the board to read and sign it\.$/);
  assert.equal((await S.getBrief(B)).acknowledgement, null);

  at('2026-12-18T15:10:00Z');
  await readAndSign('ana', B);
  at('2026-12-18T23:05:00Z');
  const late = await board.acknowledge('bob', { shiftKey: B });
  assert.deepEqual([late.alreadyTaken, late.accountId], [true, 'ana']);
});

for (const pattern of ['3x8', '2x12']) {
  test(`the latest handover is the one that ended last, whatever hour the first shift starts (${pattern}, #262)`, async () => {
    const wrong = [];
    for (let firstShiftStart = 0; firstShiftStart < 24; firstShiftStart += 4) {
      await fresh();
      await saveSettings({ shiftPattern: pattern, firstShiftStart });
      for (let t = Date.parse('2026-12-14T00:01:00Z'); t < Date.parse('2026-12-16T01:00:00Z'); t += 4 * 3600e3) {
        const { key } = getPreviousShift(at(new Date(t).toISOString()));
        await H.runScheduledHandover(new Date());
        const latest = (await S.getLatestBrief())?.shift.key;
        if (store.has(`brief:PLANT:${key}`) && latest !== key) wrong.push(`${firstShiftStart}: ${latest} for ${key}`);
      }
    }
    assert.deepEqual(wrong, []);
  });
}

test('"handover signed" looks at the shift that ended last, not the last letter (#262)', async () => {
  await saveSettings({ firstShiftStart: 8 }); // A 08–16, B 16–00, C 00–08: C has the date of the day it starts
  issues.push(issue(9, 'Oil leak', ['safety'], '2026-12-17T20:00:00Z'));
  at('2026-12-18T00:02:00Z');
  const night = (await H.runScheduledHandover(new Date())).generated;
  await readAndSign('ana', night);
  at('2026-12-18T08:02:00Z');
  await H.runScheduledHandover(new Date());
  const check = await index.validateSignedBeforeClose({ issue: { key: 'PLANT-9' } });
  assert.equal(check.result, false);
  assert.match(check.errorMessage, /Morning shift/);
});

test('the latest pointer production stored is still read, then replaced (#262)', async () => {
  issues.push(issue(9, 'Oil leak', ['safety'], '2026-12-18T09:00:00Z'));
  await board.getBoard('ana');
  for (const k of [...store.keys()]) if (/^(latest|newest)/.test(k)) store.delete(k);
  store.set('latest:PLANT', B); // all production keeps
  assert.equal((await index.validateSignedBeforeClose({ issue: { key: 'PLANT-9' } })).result, false);
  at('2026-12-18T23:02:00Z');
  await H.runScheduledHandover(new Date());
  assert.equal((await S.getLatestBrief()).shift.key, '2026-12-18-C');
});

test('a brand new issue that cannot be read fails the build: no handover without it (#262)', async () => {
  issues.push(issue(1, 'Task', [], '2026-12-18T10:00:00Z'), issue(9, 'Oil', ['safety'], '2026-12-18T14:58:00Z'));
  await rememberNew(['1009']);
  site.lag = ['PLANT-9'];
  site.bulk = 503;
  await assert.rejects(board.getBoard('ana'), /Reading new issues failed/);
  assert.equal(store.has(`brief:PLANT:${B}`), false);
  // Looking back still works without it: a search of history is not a handover.
  assert.equal((await index.actionLineHistory({ line: 'Line 1' }, agent('ana'))).error, undefined);
  delete site.bulk;
  assert.deepEqual(keys((await board.getBoard('ana')).brief)[0], 'PLANT-9');
});
