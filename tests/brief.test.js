import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildBrief, normaliseIssue, adfToText, summariseForAgent } from '../src/lib/brief.js';
import { photosOf } from '../src/lib/brief.js';
import { getShiftByKey } from '../src/lib/shifts.js';

const shift = getShiftByKey('2026-12-07-C'); // 23:00 Mon → 07:00 Tue MYT
const H = 60 * 60 * 1000;
const at = (h) => new Date(shift.start.getTime() + h * H).toISOString();

let n = 0;
function raw({ labels = [], line = 'Line 1', done = false, opened, occurred, resolved, priority = 'Medium', comment }) {
  n += 1;
  return {
    key: `PLANT-${n}`,
    fields: {
      summary: `Issue ${n}`,
      issuetype: { name: 'Task' },
      status: { name: done ? 'Done' : 'To Do', statusCategory: { key: done ? 'done' : 'new' } },
      priority: { name: priority },
      components: [{ name: line }],
      labels,
      created: '2026-12-08T00:00:00.000Z',
      updated: '2026-12-08T00:00:00.000Z',
      comment: comment
        ? { comments: [{ author: { displayName: 'Raj' }, body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: comment }] }] } }] }
        : { comments: [] },
    },
    properties: { vicis: { openedAt: opened, occurredAt: occurred ?? opened, ...(resolved ? { resolvedAt: resolved } : {}) } },
  };
}

function scenario() {
  n = 0;
  return [
    raw({ labels: ['breakdown', 'line-down', 'machine-moulder-07'], line: 'Line 3', opened: at(4), priority: 'Highest', comment: 'Running at 80%' }),
    raw({ labels: ['safety'], line: 'Line 1', opened: at(1.5) }),
    raw({ labels: ['quality-hold'], line: 'Line 3', opened: at(5) }),
    raw({ labels: ['breakdown'], line: 'Line 2', opened: at(1), done: true, resolved: at(1.3) }),
    raw({ labels: ['breakdown', 'machine-conveyor-2'], line: 'Line 1', opened: at(-19) }), // carried over 3 shifts
    raw({ labels: [], line: 'Line 2', opened: at(-6) }), // carried over 1 shift
    raw({ labels: ['breakdown'], line: 'Line 3', opened: at(-24 * 40), done: true, resolved: at(-24 * 40 + 5) }), // history
    raw({ labels: ['task'], line: 'Line 1', opened: at(9) }), // opened after the shift ended
  ].map((r) => normaliseIssue(r, 'https://example.atlassian.net'));
}

test('normalises categories, machine, links and comments', () => {
  const [moulder] = scenario();
  assert.equal(moulder.category, 'line-down');
  assert.equal(moulder.machine, 'moulder-07');
  assert.equal(moulder.url, 'https://example.atlassian.net/browse/PLANT-1');
  assert.equal(moulder.lastComment, 'Running at 80%');
  assert.equal(moulder.lastCommentBy, 'Raj');
});

test('within a category, a Highest item new this shift outranks an older Medium one', () => {
  n = 0;
  const issues = [
    raw({ labels: ['breakdown'], line: 'Line 1', opened: at(-19), occurred: at(2) }), // Medium, open 4 shifts, touched this shift
    raw({ labels: ['breakdown'], line: 'Line 3', opened: at(4), priority: 'Highest' }), // new this shift
  ].map((r) => normaliseIssue(r));
  const brief = buildBrief({ issues, shift });
  assert.deepEqual(brief.mustKnow.map((i) => i.key), ['PLANT-2', 'PLANT-1']);
});

test('must-know ranks safety first, then line down, then quality hold', () => {
  const brief = buildBrief({ issues: scenario(), shift });
  assert.deepEqual(
    brief.mustKnow.map((i) => i.category),
    ['safety', 'line-down', 'quality-hold'],
  );
});

test('line statuses: only line-down stops a line; a safety issue puts it on watch and is flagged', () => {
  const brief = buildBrief({ issues: scenario(), shift });
  const byLine = Object.fromEntries(brief.lines.map((l) => [l.line, l.status]));
  assert.deepEqual(byLine, { 'Line 1': 'amber', 'Line 2': 'green', 'Line 3': 'red' });
  assert.equal(brief.lines.find((l) => l.line === 'Line 1').safety, 1);
});

test('carry-overs, new, resolved, and issues outside the shift', () => {
  const brief = buildBrief({ issues: scenario(), shift });
  assert.deepEqual(brief.carryOvers.map((i) => [i.key, i.shiftsOpen]), [
    ['PLANT-5', 4],
    ['PLANT-6', 2],
  ]);
  assert.deepEqual(brief.resolvedThisShift.map((i) => i.key), ['PLANT-4']);
  assert.equal(brief.counts.new, 4);
  // History and the issue opened after the shift are not in the open set.
  assert.equal(brief.counts.open, 5);
  assert.ok(!brief.mustKnow.concat(brief.carryOvers).some((i) => i.key === 'PLANT-7' || i.key === 'PLANT-8'));
});

test('an issue resolved after the shift ended was still open at handover', () => {
  n = 0;
  const issues = [raw({ labels: ['breakdown'], opened: at(2), done: true, resolved: at(10) })].map((r) => normaliseIssue(r));
  const brief = buildBrief({ issues, shift });
  assert.equal(brief.counts.open, 1);
  assert.equal(brief.counts.resolved, 0);
});

test('a quiet shift', () => {
  const brief = buildBrief({ issues: [], shift });
  assert.equal(brief.mustKnow.length, 0);
  assert.ok(brief.lines.every((l) => l.status === 'green'));
});

test('agent summary is compact', () => {
  const s = summariseForAgent(buildBrief({ issues: scenario(), shift }));
  assert.equal(s.mustKnow[0].category, 'Safety');
  assert.ok(!('score' in s.mustKnow[0]));
  // Another language (#108): a fixed English first line, and the names that are never translated.
  assert.equal(s.otherLanguages.firstLine, 'Translated by Ask Vicis. The English in Jira is the record.');
  assert.ok(s.otherLanguages.keepAsWritten.some((n) => /^Line /.test(n)), 'line names kept');
  assert.ok(s.otherLanguages.keepAsWritten.every((n) => typeof n === 'string' && n !== 'Unassigned'));
});

test('agent summary of a busy plant: lists are cut, Must know, safety and the counts are not (#225)', () => {
  n = 0;
  const issues = [
    ...Array.from({ length: 12 }, () => raw({ labels: ['safety'], opened: at(-10) })),
    ...Array.from({ length: 29 }, () => raw({ labels: [], opened: at(-200) })),
    raw({ labels: ['quality-hold'], opened: at(-10), comment: 'Held in the red cage' }),
  ].map((r) => normaliseIssue(r));
  const s = summariseForAgent(buildBrief({ issues, shift }));
  assert.equal(s.mustKnow.length, 12);
  assert.equal(s.openSafetyIssues.length, 12);
  assert.equal(s.carryOvers.length, 10);
  assert.deepEqual([s.carryOvers[0].category, s.carryOvers[0].latestNote], ['Quality hold', 'Held in the red cage'], 'urgent before old, with its note');
  assert.equal(s.gaps.length, 10);
  assert.equal(s.counts.carriedOver, 42);
  assert.ok(!s.carryOvers.some((i) => s.mustKnow.some((m) => m.key === i.key)));
  assert.ok(s.partial.some((p) => p.startsWith('carryOvers: the 10 most urgent of 30.')));
  const quiet = summariseForAgent(buildBrief({ issues: [], shift }));
  assert.ok(!('partial' in quiet));
});

test('adfToText handles plain strings and nested docs', () => {
  assert.equal(adfToText('plain'), 'plain');
  assert.equal(
    adfToText({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }] }] }).trim(),
    'ab',
  );
});

test('gap check: carried-over items nobody touched during the shift are flagged', () => {
  n = 0;
  const issues = [
    raw({ labels: ['breakdown'], opened: at(-10) }), // carried over, last activity before the shift
    raw({ labels: ['breakdown'], opened: at(-10), occurred: at(3) }), // carried over, updated during the shift
    raw({ labels: ['safety'], opened: at(2) }), // new this shift: never a gap
  ].map((r) => normaliseIssue(r));
  const brief = buildBrief({ issues, shift, now: new Date(at(8)) });
  assert.deepEqual(brief.gaps.map((g) => g.key), ['PLANT-1']);
  assert.equal(summariseForAgent(brief).gaps.length, 1);
  assert.equal(summariseForAgent(brief).mustKnow.find((i) => i.key === 'PLANT-1').noUpdateThisShift, true);
});

test('a real comment during the shift clears the gap; the seed story\'s own comments do not count', () => {
  n = 0;
  const seeded = raw({ labels: ['breakdown'], opened: at(-10), comment: 'Story comment' });
  seeded.properties.vicis.seedComments = 1;
  seeded.fields.comment.comments[0].created = at(3); // made by the seed, inside the shift
  const touched = raw({ labels: ['breakdown'], opened: at(-10), comment: 'Story comment' });
  touched.properties.vicis.seedComments = 0; // this comment is real activity
  touched.fields.comment.comments[0].created = at(3);
  const brief = buildBrief({ issues: [seeded, touched].map((r) => normaliseIssue(r)), shift, now: new Date(at(8)) });
  assert.deepEqual(brief.gaps.map((g) => g.key), ['PLANT-1']);
});

test('shifts open follows the shift length (12-hour shifts)', () => {
  n = 0;
  const twelve = { ...shift, end: new Date(shift.start.getTime() + 12 * H) };
  const issues = [raw({ labels: ['breakdown'], opened: at(-12) })].map((r) => normaliseIssue(r));
  const brief = buildBrief({ issues, shift: twelve, now: new Date(at(13)) });
  assert.equal(brief.open[0].shiftsOpen, 2); // opened one 12-hour shift earlier
});

test("Vicis's own automatic comments are not people's notes, fixes or activity", () => {
  n = 0;
  const r = raw({ labels: ['breakdown'], opened: at(-10), comment: 'Ahmad: replaced TC-3' });
  r.fields.comment.comments.push({
    author: { displayName: 'Vicis Works' },
    created: at(3),
    body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Vicis Works (automatic): this is the 3rd time' }] }] },
  });
  const i = normaliseIssue(r);
  assert.equal(i.lastComment, 'Ahmad: replaced TC-3');
  assert.equal(i.activityTimes.includes(at(3)), false);
});

test("a plant's own labels count as the built-in categories", async () => {
  const { CONFIG } = await import('../src/lib/config.js');
  n = 0;
  CONFIG.categoryLabels = 'safety: hse, near-miss; line-down: stoppage';
  try {
    assert.equal(normaliseIssue(raw({ labels: ['HSE'], opened: at(-1) })).category, 'safety');
    assert.equal(normaliseIssue(raw({ labels: ['stoppage'], opened: at(-1) })).category, 'line-down');
  } finally {
    CONFIG.categoryLabels = '';
  }
});

test('the fix shown is the last real comment, not a bare status message', () => {
  n = 0;
  const r = raw({ labels: ['breakdown'], opened: at(-10), comment: 'Ahmad: replaced TC-3' });
  r.fields.comment.comments.push({
    author: { displayName: 'Ahmad' },
    created: at(3),
    body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Done.' }] }] },
  });
  assert.equal(normaliseIssue(r).lastComment, 'Ahmad: replaced TC-3');
});

test('every open safety and line-down item is on the Must know checklist, even past three', () => {
  n = 0;
  const issues = [
    raw({ labels: ['safety'], line: 'Line 1', opened: at(1) }),
    raw({ labels: ['safety'], line: 'Line 2', opened: at(2) }),
    raw({ labels: ['safety'], line: 'Line 3', opened: at(3) }),
    raw({ labels: ['safety'], line: 'Line 1', opened: at(4) }),
    raw({ labels: ['line-down'], line: 'Line 2', opened: at(5) }),
    raw({ labels: ['breakdown'], line: 'Line 3', opened: at(6) }),
  ].map((r) => normaliseIssue(r));
  const brief = buildBrief({ issues, shift });
  assert.equal(brief.mustKnow.length, 5);
  assert.ok(!brief.mustKnow.some((i) => i.category === 'breakdown'));
});

test('Must know follows the plant\'s rules; safety stays in whatever they say (#127)', async () => {
  const { CONFIG } = await import('../src/lib/config.js');
  const cfg = (o) => ({ ...CONFIG, ...o });
  const keys = (o) => buildBrief({ issues: scenario(), shift, cfg: cfg(o) }).mustKnow.map((i) => i.category);
  assert.deepEqual(keys({ mustKnowTop: 1, mustKnowAlways: [] }), ['safety'], 'top 1 is safety; nothing else is always in');
  assert.deepEqual(keys({ mustKnowTop: 1, mustKnowAlways: ['line-down'] }), ['safety', 'line-down']);
  const longOpen = buildBrief({ issues: scenario(), shift, cfg: cfg({ mustKnowTop: 1, mustKnowAlways: [], mustKnowAfterShifts: 3 }) });
  assert.ok(longOpen.mustKnow.some((i) => i.shiftsOpen >= 3), 'an item open 3 shifts joins');
  assert.equal(longOpen.mustKnow.filter((i) => i.category !== 'safety').every((i) => i.shiftsOpen >= 3), true);
});

test('photos: image attachments only, newest first, at most four, ids and names (#169)', () => {
  const at = (n) => `2026-12-0${n}T08:00:00.000Z`;
  const photos = photosOf([
    { id: 1, filename: 'old.jpg', mimeType: 'image/jpeg', created: at(1), author: { displayName: 'Raj' } },
    { id: 2, filename: 'manual.pdf', mimeType: 'application/pdf', created: at(9) },
    { id: 3, filename: 'b.png', mimeType: 'image/png', created: at(3) },
    { id: 4, filename: 'c.png', mimeType: 'image/png', created: at(4) },
    { id: 5, filename: 'd.png', mimeType: 'image/png', created: at(5) },
    { id: 6, filename: 'e.png', mimeType: 'image/png', created: at(6), author: { displayName: 'Siti' } },
  ]);
  assert.deepEqual(photos.map((p) => p.id), ['6', '5', '4', '3']);
  assert.deepEqual(photos[0], { id: '6', name: 'e.png', by: 'Siti', at: at(6), demo: false });
  assert.deepEqual(photosOf(undefined), []);
  const issue = normaliseIssue({ key: 'PLANT-1', fields: { summary: 's', attachment: [{ id: 9, filename: 'leak.jpg', mimeType: 'image/jpeg' }] } });
  assert.equal(issue.photos[0].name, 'leak.jpg');
  // A big one is marked, so cards can show Jira's thumbnail instead (#233).
  assert.deepEqual(photosOf([{ id: 1, filename: 'a.jpg', mimeType: 'image/jpeg', size: 54000 }, { id: 2, filename: 'b.jpg', mimeType: 'image/jpeg', size: 6000000 }]).map((p) => p.big), [undefined, true]);
});

test('photos added by the app (the demo setup) say Demo photo, with no app name or setup time (#199)', () => {
  const [p] = photosOf([{ id: 7, filename: 'x.jpg', mimeType: 'image/jpeg', created: '2026-12-15T06:42:00.000Z', author: { displayName: 'Vicis Works', accountType: 'app' } }]);
  assert.deepEqual(p, { id: '7', name: 'x.jpg', by: null, at: null, demo: true });
  const [q] = photosOf([{ id: 8, filename: 'oil-leak-conveyor-2-demo.jpg', mimeType: 'image/jpeg', author: { displayName: 'Someone' } }]);
  assert.equal(q.demo, true);
});

test('an issue changed after the shift ended is not reported as "no update last shift"', () => {
  n = 0;
  const untouched = raw({ labels: ['task'], opened: at(-30) });
  untouched.fields.updated = at(-20);
  const later = raw({ labels: ['task'], opened: at(-30) });
  later.fields.updated = shift.end.toISOString(); // Jira forgets any earlier change
  for (const r of [untouched, later]) if (r.properties?.vicis) delete r.properties.vicis.occurredAt;
  const brief = buildBrief({ issues: [untouched, later].map((r) => normaliseIssue(r)), shift, now: new Date(shift.end.getTime() + 3600000) });
  assert.deepEqual(brief.open.map((i) => i.quiet).sort(), [false, true]);
});

test('lines keep one order: the plant\'s own, then others by name, "No line" last (#225)', () => {
  const on = (line, labels) => raw({ line, labels, opened: at(1) });
  const noLine = on('x', ['safety']);
  noLine.fields.components = [];
  const brief = buildBrief({ issues: [on('Line 10', ['line-down']), noLine, on('Line 4', []), on('Line 3', [])].map((r) => normaliseIssue(r)), shift });
  assert.deepEqual(brief.lines.map((l) => l.line), ['Line 1', 'Line 2', 'Line 3', 'Line 4', 'Line 10', 'No line']);
});
