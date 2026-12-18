// The smaller fixes from the 18 December review (#256, #262 items 9 and 10).
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { APP, H, S, agent, at, board, calls, comments, fresh, index, issue, issues, keys, site, store } from './helpers/plant.js';
const { signoffsCsv } = await import('../src/lib/signoffs.js');
const { parseCategoryLabels } = await import('../src/lib/config.js');
const { rememberNew } = await import('../src/services/fresh.js');

const B = '2026-12-18-B';
beforeEach(() => fresh());

test('sign-off CSV: text that a spreadsheet would run as a formula stays text (#256)', () => {
  const row = (displayName) => signoffsCsv([{ shift: 's', event: 'signed', displayName, at: 't', via: 'board', confirmed: [] }]).split('\n')[1].split(',signed,')[1];
  assert.match(row('=HYPERLINK("http://x","y")'), /^"'=HYPERLINK\(""http:/);
  for (const c of ['+', '-', '@', '\t=']) assert.ok(row(`${c}1`).startsWith(`'${c}`), c);
  assert.ok(row('Siti-Ann @ night').startsWith('Siti-Ann @ night'));
});

test('no Rovo or MCP answer holds an account ID (#256)', async () => {
  const who = (accountId) => ({ accountId, displayName: accountId.replace('acc-', 'Name '), accountType: 'atlassian' });
  const leak = (n, extra) => issue(n, 'Moulder-07 oil leak on hose', ['safety', 'machine-moulder-07'], '2026-12-18T08:00:00Z', { assignee: who('acc-owner'), comments: [{ body: 'Taped', created: '2026-12-18T09:00:00Z', author: who('acc-tech') }], ...extra });
  site.names = { 'acc-me': 'Siti' };
  issues.push(leak(1), leak(2, { created: '2026-12-01T08:00:00Z', done: '2026-12-01T09:00:00Z' }));
  const asked = [
    ['actionLeaveNote', { note: 'Watch the hose.', issueKey: 'PLANT-1' }],
    ['actionShiftBrief', {}],
    ['actionTakeTurn', { mustKnowRead: 'PLANT-1' }],
    ['actionTakeTurn', { mustKnowRead: 'PLANT-1' }], // already taken
    ['actionShiftBrief', {}], // now with who took the turn
    ['actionShiftBrief', { shift: 'current' }],
    ['actionCarryOvers', {}],
    ['actionLineHistory', { line: 'Line 1', problem: 'oil leak on hose' }],
    ['actionLineHistory', { problem: 'oil leak on hose' }],
    ['actionDraftHandover', {}],
    ['actionFormatNote', { note: 'hose' }],
  ];
  for (const [name, input] of asked) {
    const answer = await index[name](input, agent('acc-me'));
    assert.equal(answer.error, undefined, name);
    assert.doesNotMatch(JSON.stringify(answer), /acc-|accountId/, name);
  }
  assert.equal((await S.getBrief(B)).acknowledgement.accountId, 'acc-me', 'the board still has it');
});

test('showPhotos changes only issues this app raised, not another app\'s (#256)', async () => {
  const photo = { id: '1', filename: 'a.jpg', mimeType: 'image/jpeg', created: '2026-12-18T08:00:00Z' };
  const raised = (n, creator) => issue(n, 'x', [], '2026-12-18T08:00:00Z', { creator, description: 'text', attachment: [photo] });
  issues.push(raised(1, APP), raised(2, { ...APP, accountId: 'app-other' }), raised(3, { accountId: 'ana', accountType: 'atlassian' }));
  const shown = async (key) => (await board.showPhotos('ana', { issueKey: key })).shown;
  assert.deepEqual([await shown('PLANT-1'), await shown('PLANT-2'), await shown('PLANT-3')], [true, false, false]);
  site.jira = (c) => (c.path.endsWith('/myself') ? { status: 500 } : null);
  assert.equal(await shown('PLANT-1'), false, 'not sure: nothing is changed');
  assert.deepEqual(calls.filter((c) => c.method === 'PUT').map((c) => c.path), ['/rest/api/2/issue/PLANT-1']);
});

test('a comment only some people may see is not in the handover, but still counts as a fix comment (#256)', async () => {
  const secret = (type) => ({ body: 'SECRET cause', created: '2026-12-18T09:00:00Z', visibility: { type, value: 'x' }, author: { displayName: 'Bo' } });
  issues.push(
    issue(1, 'Oil leak', ['safety'], '2026-12-18T08:00:00Z', { comments: [{ body: 'Taped off', created: '2026-12-18T08:30:00Z', author: { displayName: 'Bo' } }, secret('role'), secret('group')] }),
    issue(2, 'Press down', ['line-down'], '2026-12-18T08:00:00Z', { comments: [secret('group')] }),
  );
  const { brief } = await board.getBoard('ana');
  assert.equal(brief.mustKnow[0].lastComment, 'Taped off');
  assert.equal(JSON.stringify([...store.entries()]).includes('SECRET'), false);
  assert.equal((await index.validateFixRequired({ issue: { key: 'PLANT-2' } })).result, true, 'closing it is not blocked');
});

test('leaveNote refuses an issue that was moved out of the plant project (#256)', async () => {
  issues.push({ ...issue(4, 'x', [], '2026-12-18T08:00:00Z'), key: 'HR-4' });
  site.moved = { 'PLANT-4': 'HR-4' };
  await assert.rejects(board.leaveNote('ana', { text: 'hello', issueKey: 'PLANT-4' }), /only adds notes to PLANT issues/);
  await assert.rejects(board.leaveNote('ana', { text: 'hello', issueKey: 'PLANT-5' }), /There is no issue PLANT-5/);
  site.jira = (c) => (/issue\/PLANT-6\?/.test(c.path) ? { status: 503 } : null);
  await assert.rejects(board.leaveNote('ana', { text: 'hello', issueKey: 'PLANT-6' }), /^Error: Adding the note to PLANT-6 failed \(503\)\.$/);
  assert.equal(comments().length, 0);
  assert.equal([...store.keys()].some((k) => k.startsWith('note:')), false);
});

test('an own label listed under two categories keeps the most serious one (#262)', () => {
  assert.deepEqual(parseCategoryLabels('safety: hse; breakdown: hse, belt'), { hse: 'safety', belt: 'breakdown' });
  assert.deepEqual(parseCategoryLabels('breakdown: hse; safety: hse'), { hse: 'safety' });
});

test('a copy of a demo issue shows; a deleted one from the story before does not (#262)', async () => {
  const demo = (n, title) => issue(n, title, ['safety', 'vicis-seed'], '2026-12-18T10:00:00Z');
  issues.push(demo(5, 'Deleted, and the search still lists it'), demo(10, 'Oil leak'), demo(11, 'CLONE - Oil leak'));
  await rememberNew(['1010'], { story: true });
  assert.deepEqual(keys((await board.getBoard('ana')).brief).sort(), ['PLANT-10', 'PLANT-11']);
});
