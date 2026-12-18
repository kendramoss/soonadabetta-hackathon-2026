// Once the turn is taken, the handover stays as it was signed (#254, #262 items 3, 4, 5 and 8).
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { H, S, agent, at, board, calls, fresh, getPreviousShift, hooks, index, issue, issues, keys, pages, privacy, readAndSign, searches, site, store } from './helpers/plant.js';

const B = '2026-12-18-B'; // 07:00–15:00Z
const stored = () => structuredClone(store.get(`brief:PLANT:${B}`));
const closing = (key) => index.validateSignedBeforeClose({ issue: { key } });
/** As production (origin/main) stores a turn: no keys, no shift times. */
const oldTurn = (shiftKey, accountId, iso) => store.set(`ack:PLANT:${shiftKey}`, { accountId, displayName: `User ${accountId}`, at: new Date(iso).toISOString() });
beforeEach(async () => {
  await fresh();
  issues.push(issue(1, 'Guard missing', ['safety'], '2026-12-18T08:00:00Z'));
});

test('reading a signed handover, today or days later, never changes it or asks Jira (#254)', async () => {
  await board.getBoard('ana');
  await readAndSign('ana', B);
  const before = stored();
  issues.length = 0;
  issues.push(issue(9, 'Gas smell', ['safety'], '2026-12-18T14:58:00Z'));
  for (const iso of ['2026-12-18T15:40:00Z', '2026-12-28T15:40:00Z']) {
    at(iso);
    calls.length = 0;
    const { brief } = await board.refreshBoard('bob', { shiftKey: B });
    assert.deepEqual([keys(brief), brief.acknowledgement.accountId], [['PLANT-1'], 'ana']);
    const answer = await index.actionShiftBrief({ shift: B }, agent('bob'));
    assert.deepEqual(answer.mustKnow.map((i) => i.key), ['PLANT-1']);
    assert.equal(searches().length, 0);
    assert.deepEqual(stored(), before);
  }
});

test('Check Jira again, a settings change and the board leave a signed handover alone, and the board is not stale (#254)', async () => {
  await board.getBoard('ana');
  await readAndSign('ana', B);
  const before = stored();
  issues.push(issue(9, 'Gas smell', ['safety'], '2026-12-18T14:58:00Z'));
  at('2026-12-18T15:40:00Z');
  const loaded = await board.getBoard('bob');
  assert.deepEqual([keys(loaded.brief), loaded.stale], [['PLANT-1'], false]);
  site.notAdmins = ['bob'];
  assert.deepEqual(keys((await board.regenerate('bob')).brief), ['PLANT-1']);
  await board.saveSettings('ana', { mustKnowTop: 5 });
  assert.deepEqual(stored(), before);
});

test('an unsigned handover from an earlier shift is not built again on read either (#254)', async () => {
  await board.getBoard('ana');
  const before = stored();
  issues.length = 0;
  at('2026-12-19T15:40:00Z');
  assert.deepEqual(keys((await board.refreshBoard('bob', { shiftKey: B })).brief), ['PLANT-1']);
  assert.deepEqual((await index.actionShiftBrief({ shift: B }, agent('bob'))).mustKnow.map((i) => i.key), ['PLANT-1']);
  assert.deepEqual(stored(), before);
});

test('signed before the job ran: the page is published from what was signed (#254)', async () => {
  await board.getBoard('ana');
  await readAndSign('ana', B);
  issues[0].fields.summary = 'Changed since';
  issues.push(issue(9, 'Gas smell', ['safety'], '2026-12-18T14:58:00Z'));
  at('2026-12-18T15:05:00Z');
  assert.equal((await H.runScheduledHandover(new Date())).generated, B);
  assert.match(pages[0].body.storage.value, /Guard missing/);
  assert.doesNotMatch(pages[0].body.storage.value, /Gas smell|Changed since/);
  const brief = await S.getBrief(B);
  assert.ok(brief.confluenceUrl && brief.publishedAt);
  assert.deepEqual(keys(brief), ['PLANT-1']);
  assert.equal((await H.runScheduledHandover(new Date())).skipped, 'already generated');
});

test('after the turn is given back, refreshing starts again (#254)', async () => {
  await board.getBoard('ana');
  await readAndSign('ana', B);
  issues.push(issue(9, 'Gas smell', ['safety'], '2026-12-18T14:58:00Z'));
  at('2026-12-18T15:40:00Z');
  assert.equal((await board.giveBackTurn('ana', { shiftKey: B })).undone, true);
  assert.deepEqual(keys((await board.refreshBoard('bob', { shiftKey: B })).brief), ['PLANT-1', 'PLANT-9']);
});

test('a refresh that was under way while someone signed changes nothing on their list (#254)', async () => {
  const turn = { id: 't1', accountId: 'ana', displayName: 'User ana', at: '2026-12-18T15:20:00.000Z', start: '2026-12-18T07:00:00.000Z', end: '2026-12-18T15:00:00.000Z', keys: ['PLANT-1'] };
  const sign = () => void store.set(`ack:PLANT:${B}`, turn);
  for (const when of ['while Jira is read', 'just before it is saved']) {
    await fresh();
    issues.push(issue(1, 'Guard missing', ['safety'], '2026-12-18T08:00:00Z'));
    await board.getBoard('ana');
    issues.push(issue(9, 'Gas smell', ['safety'], '2026-12-18T14:58:00Z'));
    at('2026-12-18T15:20:00Z');
    if (when === 'while Jira is read') site.jira = (c) => (c.path.endsWith('/serverInfo') ? sign() : null);
    else hooks.beforeSet = (k) => (k.startsWith('brief:') ? sign() : null);
    const { brief } = await board.refreshBoard('bob', { shiftKey: B });
    assert.deepEqual(keys(brief), ['PLANT-1'], when);
    assert.deepEqual(keys(await S.getBrief(B)), ['PLANT-1'], when);
  }
});

test('an item that joins the list in the moment of signing is not signed for (#262)', async () => {
  await board.getBoard('ana');
  for (const route of ['board', 'agent']) {
    if (route === 'board') await board.markRead('ana', { shiftKey: B, issueKey: 'PLANT-1', read: true });
    hooks.beforeSet = (k) => {
      if (!k.startsWith('ack:')) return;
      const brief = stored();
      if (brief.mustKnowKeys.includes('PLANT-9')) return;
      brief.open.push({ ...brief.open[0], key: 'PLANT-9', summary: 'Gas smell' });
      brief.mustKnowKeys.push('PLANT-9');
      store.set(`brief:PLANT:${B}`, brief);
    };
    if (route === 'board') await assert.rejects(board.acknowledge('ana', { shiftKey: B }), /Tick each Must know item as read first: PLANT-9/);
    else assert.deepEqual((await index.actionTakeTurn({ mustKnowRead: 'PLANT-1' }, agent('ana'))).mustKnowToConfirm.map((i) => i.key), ['PLANT-9']);
    assert.equal((await S.getBrief(B)).acknowledgement, null);
    assert.equal((await S.getSignoffs()).length, 0);
  }
});

test('"handover signed" needs the issue to be one the person confirmed; older turns still count (#262)', async () => {
  await board.getBoard('ana');
  await readAndSign('ana', B);
  assert.equal((await closing('PLANT-1')).result, true);
  // Two lists that somehow differ: what was signed decides.
  issues.push(issue(9, 'Gas smell', ['safety'], '2026-12-18T14:58:00Z'));
  const brief = stored();
  brief.open.push({ ...brief.open[0], key: 'PLANT-9' });
  brief.mustKnowKeys.push('PLANT-9');
  store.set(`brief:PLANT:${B}`, brief);
  const refused = await closing('PLANT-9');
  assert.equal(refused.result, false);
  assert.match(refused.errorMessage, /not on the list that was signed/);
  oldTurn(B, 'ana', '2026-12-18T15:03:00Z');
  assert.equal((await closing('PLANT-9')).result, true);
});

test('a turn production stored keeps working: shown, frozen, and can be given back (#254)', async () => {
  await board.getBoard('ana');
  oldTurn(B, 'ana', '2026-12-18T15:03:00Z');
  at('2026-12-18T15:40:00Z');
  issues.length = 0;
  const { brief } = await board.refreshBoard('bob', { shiftKey: B });
  assert.deepEqual([keys(brief), brief.acknowledgement.accountId], [['PLANT-1'], 'ana']);
  assert.equal((await board.acknowledge('bob', { shiftKey: B })).alreadyTaken, true);
  await assert.rejects(board.giveBackTurn('bob', { shiftKey: B }), /Only User ana/);
  assert.equal((await board.giveBackTurn('ana', { shiftKey: B })).undone, true);
});

test('signed while the job was saving the page: the page and the handover are what was signed (#254)', async () => {
  await board.getBoard('ana');
  await board.markRead('ana', { shiftKey: B, issueKey: 'PLANT-1', read: true });
  at('2026-12-18T15:05:00Z');
  issues.push(issue(2, 'Later task', [], '2026-12-18T09:00:00Z'));
  site.confluence = ({ method }) => {
    if (method !== 'POST') return null;
    delete site.confluence;
    issues.pop();
    // Ana's answer arrives while Confluence is still saving.
    return board.acknowledge('ana', { shiftKey: B }).then(() => ({ status: 503 }));
  };
  await H.runScheduledHandover(new Date());
  const brief = await S.getBrief(B);
  assert.deepEqual([brief.open.map((i) => i.key), brief.acknowledgement.accountId], [['PLANT-1'], 'ana']);
  assert.ok(brief.publishedAt);
  assert.doesNotMatch(pages[0].body.storage.value, /Later task/);
});
