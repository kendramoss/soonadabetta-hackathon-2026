// What may write to Confluence, and to which page (#253, #259).
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { H, S, agent, at, board, calls, comments, fresh, getPreviousShift, getShiftByKey, index, issue, issues, pages, searches, site, store } from './helpers/plant.js';

const B = '2026-12-18-B'; // 07:00–15:00Z
const repeat = () => [
  issue(1, 'Moulder-07 barrel overheating', ['breakdown', 'machine-moulder-07'], '2026-12-18T08:00:00Z'),
  issue(2, 'Moulder-07 barrel overheating', ['breakdown', 'machine-moulder-07'], '2026-12-10T08:00:00Z', { done: '2026-12-10T10:00:00Z', comments: [{ body: 'Replaced TC-3', created: '2026-12-10T09:00:00Z' }] }),
];
const wikiWrites = () => calls.filter((c) => c.path.startsWith('/wiki/') && c.method !== 'GET');
beforeEach(() => fresh());

test('asking about an old shift writes nothing anywhere, and says none is stored (#253)', async () => {
  issues.push(...repeat());
  const answer = await index.actionShiftBrief({ shift: '2020-12-07-C' }, agent('viewer'));
  assert.match(answer.error, /No handover is stored for the Night shift · Mon 7 Dec/);
  assert.deepEqual([wikiWrites().length, comments().length, searches().length], [0, 0, 0]);
  assert.deepEqual([...store.keys()].filter((k) => k.startsWith('brief:')), []);
});

test('the latest handover is built when someone asks first, and publishing waits for the scheduler (#253)', async () => {
  issues.push(...repeat());
  for (const name of ['actionShiftBrief', 'actionCarryOvers', 'actionTakeTurn', 'actionDraftHandover']) {
    store.clear();
    assert.equal((await index[name]({}, agent('viewer'))).error, undefined, name);
  }
  assert.deepEqual([wikiWrites().length, comments().length], [0, 0]);
  assert.equal((await S.getBrief(B)).publishedAt, null);
  assert.equal((await H.runScheduledHandover(new Date())).generated, B);
  assert.deepEqual([pages.length, comments().length], [1, 1], 'then one page and one repeat-failure comment');
  assert.ok((await S.getBrief(B)).confluenceUrl);
});

test('a new page never overwrites the same date in another year (#253)', async () => {
  pages.push({ id: '1', title: 'Handover: Afternoon shift · Fri 18 Dec, 15:00–23:00', body: { storage: { value: 'from 2020' } }, createdAt: '2020-12-18T15:02:00Z', version: { number: 1 } });
  await H.runScheduledHandover(new Date());
  assert.equal(pages[0].body.storage.value, 'from 2020');
  assert.equal(pages[1].title, 'Handover: Afternoon shift · Fri 18 Dec 2026, 15:00–23:00');
});

test('a page the version in production made for this shift is updated, not doubled (#253)', async () => {
  pages.push({ id: '1', title: 'Handover: Afternoon shift · Fri 18 Dec, 15:00–23:00', body: { storage: { value: 'old' } }, createdAt: '2026-12-18T15:01:00Z', version: { number: 1 } });
  await board.regenerate('boss');
  await board.regenerate('boss');
  assert.equal(pages.length, 1);
  assert.equal(pages[0].version.number, 3);
  assert.match(pages[0].body.storage.value, /Must know/);
});

test('the same date and times in another time zone is another shift: it gets its own page (#253)', async () => {
  await board.regenerate('boss');
  at('2026-12-18T15:10:00Z');
  await board.saveSettings('boss', { timeZone: 'Asia/Singapore' }); // same clock: the same shift
  await board.regenerate('boss');
  assert.equal(pages.length, 1);
  at('2026-12-18T16:10:00Z');
  await board.saveSettings('boss', { timeZone: 'Asia/Bangkok' }); // an hour later, with the same label
  await board.regenerate('boss');
  await board.regenerate('boss');
  assert.equal(pages.length, 2);
  assert.notEqual(pages[0].title, pages[1].title);
  assert.equal(pages[0].version.number, 2);
});

test('when Confluence cannot say whether the page exists, nothing is written (#253)', async () => {
  const shift = getShiftByKey(B);
  assert.equal(getPreviousShift(new Date()).key, B);
  const { publishHandoverPage } = await import('../src/services/confluence.js');
  const brief = await H.previewHandover(shift, { now: new Date() });
  site.lookup = 500;
  assert.deepEqual(await publishHandoverPage(brief), { saved: false, url: null });
  assert.equal(wikiWrites().length, 0);
});
