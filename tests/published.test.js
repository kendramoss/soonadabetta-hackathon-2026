// What may write to Confluence, and to which page (#253, #259).
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG, H, S, agent, at, board, calls, comments, fresh, getPreviousShift, getShiftByKey, index, issue, issues, pages, reads, searches, site, store } from './helpers/plant.js';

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
  assert.equal(pages[1].title, 'Handover: Afternoon shift · Fri 18 Dec 2026, 3:00 PM–11:00 PM');
});

test('a page made before AM/PM times, with a 24-hour title, is updated under that title, not doubled', async () => {
  pages.push({ id: '1', title: 'Handover: Afternoon shift · Fri 18 Dec 2026, 15:00–23:00', body: { storage: { value: 'old' } }, createdAt: '2026-12-18T15:01:00Z', version: { number: 1 } });
  await board.regenerate('boss');
  assert.equal(pages.length, 1);
  assert.equal(pages[0].title, 'Handover: Afternoon shift · Fri 18 Dec 2026, 15:00–23:00');
  assert.match(pages[0].body.storage.value, /Must know/);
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

/** Run the 5-minute job from 15:02 until `until`, and say when it tried Confluence. */
async function everyFiveMinutes(until = '2026-12-18T18:30:00Z') {
  const tried = [];
  for (let t = Date.parse('2026-12-18T15:02:00Z'); t < Date.parse(until); t += 5 * 60000) {
    const now = at(new Date(t).toISOString());
    calls.length = 0;
    await H.runScheduledHandover(now);
    if (calls.some((c) => c.path.startsWith('/wiki/'))) tried.push(now.toISOString().slice(11, 16));
  }
  return tried;
}

test('a page that could not be saved is tried again until it is, with each comment posted once (#259)', async () => {
  issues.push(...repeat());
  site.wiki = 503;
  const first = await H.runScheduledHandover(new Date());
  assert.deepEqual(first, { generated: B, page: 'not saved' });
  assert.equal((await S.getBrief(B)).publishedAt, null);
  assert.equal(comments().length, 1);
  at('2026-12-18T15:07:00Z');
  delete site.wiki;
  assert.deepEqual(await H.runScheduledHandover(new Date()), { generated: B });
  assert.equal(pages.length, 1);
  assert.equal(comments().length, 1, 'not posted again');
  const brief = await S.getBrief(B);
  assert.ok(brief.publishedAt && brief.confluenceUrl);
  at('2026-12-18T15:12:00Z');
  assert.equal((await H.runScheduledHandover(new Date())).skipped, 'already generated');
});

test('a signed handover whose page failed is tried again too, from what was signed (#259)', async () => {
  issues.push(issue(1, 'Guard missing', ['safety'], '2026-12-18T08:00:00Z'));
  site.wiki = 503;
  await H.runScheduledHandover(new Date());
  await board.markRead('ana', { shiftKey: B, issueKey: 'PLANT-1', read: true });
  await board.acknowledge('ana', { shiftKey: B });
  assert.equal((await S.getBrief(B)).publishedAt, null);
  issues.push(issue(9, 'Gas smell', ['safety'], '2026-12-18T14:58:00Z'));
  delete site.wiki;
  at('2026-12-18T15:07:00Z');
  await H.runScheduledHandover(new Date());
  assert.equal(pages.length, 1);
  assert.doesNotMatch(pages[0].body.storage.value, /Gas smell/);
  assert.ok((await S.getBrief(B)).publishedAt);
});

test('with Confluence down all along, it waits longer each time and reads only the small mark in between (#259, #170)', async () => {
  site.wiki = 503;
  const tried = await everyFiveMinutes();
  assert.deepEqual(tried, ['15:02', '15:07', '15:17', '15:37', '16:17', '17:37']);
  at('2026-12-18T17:42:00Z');
  reads.length = 0;
  calls.length = 0;
  assert.equal((await H.runScheduledHandover(new Date())).skipped, 'waiting to try the page again');
  assert.deepEqual([reads, calls.length], [[`published:PLANT:${B}`], 0]);
});

test('a failed rebuild of a page already saved does not undo it or start retries (#259)', async () => {
  await H.runScheduledHandover(new Date());
  const { publishedAt, confluenceUrl } = await S.getBrief(B);
  site.wiki = 503;
  at('2026-12-18T15:10:00Z');
  await board.regenerate('boss');
  const brief = await S.getBrief(B);
  assert.deepEqual([brief.publishedAt, brief.confluenceUrl], [publishedAt, confluenceUrl]);
  assert.equal((await H.runScheduledHandover(new Date())).skipped, 'already generated');
});

test('with Confluence saving off there is nothing to try again (#259)', async () => {
  CONFIG.publishToConfluence = false;
  try {
    assert.deepEqual(await H.runScheduledHandover(new Date()), { generated: B });
    assert.equal((await H.runScheduledHandover(new Date())).skipped, 'already generated');
  } finally {
    CONFIG.publishToConfluence = true;
  }
});

test('the mark production stored still says published, without a second page (#259)', async () => {
  await H.runScheduledHandover(new Date());
  store.set(`published:PLANT:${B}`, 1); // as production writes it
  calls.length = 0;
  assert.equal((await H.runScheduledHandover(new Date())).skipped, 'already generated');
  assert.equal(calls.length, 0);
});

test('a board refresh that was under way while the job published keeps the page link (#259)', async () => {
  await board.getBoard('ana');
  at('2026-12-18T15:20:00Z');
  // The job runs, start to end, while the refresh is reading Jira.
  let ran = false;
  const job = async () => (await H.generateHandover(getShiftByKey(B), { now: new Date() }), { body: { baseUrl: 'https://plant.example' } });
  site.jira = (c) => (c.path.endsWith('/serverInfo') && !ran ? ((ran = true), job()) : null);
  await board.refreshBoard('bob', { shiftKey: B });
  const brief = await S.getBrief(B);
  assert.ok(brief.publishedAt && brief.confluenceUrl);
});
