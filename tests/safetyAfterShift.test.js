// A safety issue raised after the shift ended, before anyone takes the turn (#258).
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { H, S, agent, at, board, comments, fresh, index, issue, issues, keys, pages } from './helpers/plant.js';

const B = '2026-12-18-B'; // 07:00–15:00Z
const leak = (extra) => issue(9, 'Gas leak by the dryer', ['safety'], '2026-12-18T15:05:00Z', extra);
beforeEach(async () => {
  await fresh();
  issues.push(...[1, 2, 3].map((n) => issue(n, `Task ${n}`, [], `2026-12-18T${String(n + 7).padStart(2, '0')}:00:00Z`)));
});

test('it is on Must know, must be ticked, and pushes nothing else off the list (#258)', async () => {
  await board.getBoard('ana');
  at('2026-12-18T15:10:00Z');
  issues.push(leak());
  for (const issueKey of ['PLANT-1', 'PLANT-2', 'PLANT-3']) await board.markRead('ana', { shiftKey: B, issueKey, read: true });
  await assert.rejects(board.acknowledge('ana', { shiftKey: B }), /Tick each Must know item as read first: PLANT-9\./);
  const { brief } = await board.getBoard('ana');
  assert.deepEqual(keys(brief), ['PLANT-9', 'PLANT-1', 'PLANT-2', 'PLANT-3'], 'safety first, the top three as before');
  await board.markRead('ana', { shiftKey: B, issueKey: 'PLANT-9', read: true });
  assert.equal((await board.acknowledge('ana', { shiftKey: B })).alreadyTaken, false);
  assert.deepEqual((await S.getSignoffs())[0].confirmed.map((i) => i.key), keys(brief));
});

test('it is never called part of the shift that ended (#258)', async () => {
  at('2026-12-18T15:10:00Z');
  issues.push(leak());
  const { brief } = await board.getBoard('ana');
  const item = brief.mustKnow[0];
  assert.deepEqual([item.afterShift, item.shiftsOpen, item.isNew, item.reason], [true, null, null, 'Safety · raised after the shift']);
  assert.equal(brief.newThisShift.some((i) => i.key === 'PLANT-9'), false);
  assert.equal(brief.carryOvers.some((i) => i.key === 'PLANT-9'), false);
  assert.deepEqual([brief.counts.open, brief.counts.safety, brief.counts.new, brief.counts.afterShift], [4, 1, 3, 1]);
  // Nor in the draft of the shift that ended, which says what that shift left.
  const draft = (await index.actionDraftHandover({}, agent('raj'))).draft;
  assert.equal(draft.includes('PLANT-9'), false);
  assert.match(draft, /3 problems are still open/);
});

test('agents get it in mustKnow, openSafetyIssues and the list to confirm (#258)', async () => {
  at('2026-12-18T15:10:00Z');
  issues.push(leak());
  const brief = await index.actionShiftBrief({}, agent('ana'));
  assert.deepEqual([brief.mustKnow[0].key, brief.mustKnow[0].raisedAfterShift], ['PLANT-9', true]);
  assert.deepEqual(brief.openSafetyIssues.map((i) => [i.key, i.raisedAfterShift]), [['PLANT-9', true]]);
  assert.equal((await index.actionTakeTurn({ mustKnowRead: 'PLANT-1,PLANT-2,PLANT-3' }, agent('ana'))).mustKnowToConfirm[0].key, 'PLANT-9');
  const open = (await index.actionCarryOvers({}, agent('ana'))).openItems.find((i) => i.key === 'PLANT-9');
  assert.deepEqual([open.carriedOver, open.raisedAfterShift], [false, true]);
});

test('only open safety issues: not a fixed one, and not other work of the new shift (#258)', async () => {
  at('2026-12-18T15:10:00Z');
  issues.push(leak({ done: '2026-12-18T15:08:00Z' }), issue(10, 'Press down', ['line-down'], '2026-12-18T15:06:00Z'));
  assert.deepEqual(keys((await board.getBoard('ana')).brief), ['PLANT-1', 'PLANT-2', 'PLANT-3']);
});

test('the saved Confluence page says it was raised later, and no repeat-failure comment is posted for it (#258)', async () => {
  at('2026-12-18T15:10:00Z');
  issues.push(
    issue(9, 'Moulder-07 hydraulic oil leak', ['safety', 'machine-moulder-07'], '2026-12-18T15:05:00Z'),
    issue(8, 'Moulder-07 hydraulic oil leak', ['safety', 'machine-moulder-07'], '2026-12-01T15:05:00Z', { done: '2026-12-01T16:05:00Z' }),
  );
  await H.runScheduledHandover(new Date());
  assert.match(pages[0].body.storage.value, /Moulder-07 hydraulic oil leak<\/p><p[^>]*><span[^>]*>Raised after the shift ended/);
  assert.equal(comments().length, 0);
});
