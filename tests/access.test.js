// Who may see the plant: only a clear yes from Jira opens a handover (#252).
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { S, agent, at, board, calls, fresh, getPreviousShift, index, issue, issues, site, store } from './helpers/plant.js';

const ACTIONS = {
  actionShiftBrief: {}, actionCarryOvers: {}, actionLineHistory: { line: 'Line 1' }, actionDraftHandover: {}, actionFormatNote: { note: 'x' },
  actionLeaveNote: { note: 'x' }, actionTakeTurn: {}, actionWriteUpReport: { roughNote: 'x' },
};
let shift;
beforeEach(async () => {
  shift = getPreviousShift(await fresh());
  issues.push(issue(1, 'SECRET leak', ['safety'], '2026-12-18T08:00:00Z'));
  await board.getBoard('boss');
  calls.length = 0;
});

for (const status of [429, 500, 503]) {
  test(`project lookup ${status}: nobody is let in, and the kept project id stays (#252)`, async () => {
    Object.assign(site, { project: status, outsiders: ['out'] });
    await assert.rejects(board.getBoard('out'), /couldn't confirm your access/);
    for (const call of ['refreshBoard', 'markRead', 'acknowledge', 'giveBackTurn', 'regenerate', 'currentShift', 'translateNotes']) {
      await assert.rejects(board[call]('out', { shiftKey: shift.key, issueKey: 'PLANT-1', read: true }), /couldn't confirm your access/, call);
    }
    for (const [name, input] of Object.entries(ACTIONS)) {
      const answer = await index[name](input, agent('out'));
      assert.match(answer.error, /couldn't confirm your access/, name);
    }
    assert.equal(store.get('projectId:PLANT'), '10001');
    assert.equal((await S.getBrief(shift.key)).acknowledgement, null);
    // People Jira says yes to are not affected: the kept id is enough.
    assert.ok((await board.getBoard('boss')).brief);
  });
}

test('no project (404): only the setup answer, never the stored handover (#252)', async () => {
  Object.assign(site, { project: 404, outsiders: ['out'] });
  const answer = await board.getBoard('out');
  assert.equal(answer.needsSetup, true);
  assert.equal(answer.brief, undefined);
  assert.equal(JSON.stringify(answer).includes('SECRET'), false);
  await assert.rejects(board.refreshBoard('out', { shiftKey: shift.key }), /no PLANT project/);
  for (const [name, input] of Object.entries(ACTIONS)) assert.match((await index[name](input, agent('out'))).error, /no PLANT project/, name);
});

test('someone Jira says no to is refused, and an admin without access gets no handover either', async () => {
  site.outsiders = ['out'];
  assert.equal((await board.getBoard('out')).noAccess, true);
  await assert.rejects(board.signoffs('out'), /don't have access/);
  const saved = await board.saveSettings('out', { mustKnowTop: 4 });
  assert.equal(JSON.stringify(saved).includes('SECRET'), false);
});

test('a first demo setup by an admin still works: no project, then a project (#252)', async () => {
  await fresh();
  site.project = 404;
  assert.equal((await board.getBoard('boss')).needsSetup, true);
  site.jira = (c) => {
    if (c.method === 'POST' && c.path === '/rest/api/3/project') return (delete site.project, { status: 201, body: { id: '10001' } });
    if (c.path.includes('component')) return { body: [] };
    return null;
  };
  const step = await board.demoSetup('boss', { step: 'project', timeZone: 'Asia/Kuala_Lumpur' });
  assert.equal(step.projectCreated, true);
  issues.push(issue(1, 'Oil leak', ['safety', 'vicis-seed'], '2026-12-18T08:00:00Z'));
  const { brief } = await board.demoSetup('boss', { step: 'finish', shiftKey: step.shiftKey, issueIds: ['1001'] });
  assert.deepEqual(brief.mustKnow.map((i) => i.key), ['PLANT-1']);
  assert.ok((await board.getBoard('boss')).brief);
});

test('setup is for admins: while Jira cannot answer, the message says so', async () => {
  await fresh();
  site.project = 500;
  await assert.rejects(board.demoSetup('boss', { step: 'project' }), /couldn't confirm your access/);
  at('2026-12-18T15:05:00Z');
});
