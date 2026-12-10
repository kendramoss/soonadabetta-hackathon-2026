// Stored briefs fit one Forge storage value (#115), and come back as the rest of the app expects.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildBrief, normaliseIssue } from '../src/lib/brief.js';
import { getPreviousShift } from '../src/lib/shifts.js';
import { STORE_LIMIT, packBrief, unpackBrief } from '../src/lib/storedBrief.js';

const KVS_MAX = 240 * 1024;
const bytes = (v) => Buffer.byteLength(JSON.stringify(v), 'utf8');
const now = new Date('2026-12-10T02:00:00Z');
const shift = getPreviousShift(now);
const cats = ['safety', 'line-down', 'quality-hold', 'breakdown', 'task', 'task', 'task'];

const raw = (i) => ({
  key: `PLANT-${i}`,
  fields: {
    summary: `Guard worn on conveyor infeed ${i}, check bolts and replace the guard panel before full speed`.padEnd(180, '.'),
    status: { name: 'In Progress', statusCategory: { key: 'indeterminate' } },
    priority: { name: 'High' },
    labels: [cats[i % cats.length], `machine-conveyor-${i % 9}`],
    components: [{ name: `Line ${1 + (i % 3)}` }],
    issuetype: { name: 'Task' },
    assignee: { displayName: 'Ahmad Faizal bin Rahman' },
    created: new Date(now - 86400e3 * (1 + (i % 20))).toISOString(),
    updated: new Date(now - 3600e3 * (i % 30)).toISOString(),
    comment: { comments: [{ body: `${'Checked the guard bolts, two missing. '.repeat(13)}Run at 80%.`, author: { displayName: 'Tech' }, created: now.toISOString() }] },
  },
});

const briefOf = (n) => {
  const b = buildBrief({ issues: Array.from({ length: n }, (_, i) => normaliseIssue(raw(i), 'https://x.atlassian.net')), shift, now, siteUrl: 'https://x.atlassian.net' });
  // Plant memory, as attachMachineHistory adds it.
  const memo = (i) => ({ ...i, seenBefore: { count: 2, days: 120, last: { key: 'PLANT-1', fix: 'x'.repeat(500) } } });
  return { ...b, open: b.open.map(memo), mustKnow: b.mustKnow.map(memo), carryOvers: b.carryOvers.map(memo) };
};

test('a small brief is stored by keys and comes back the same', () => {
  const b = briefOf(20);
  const stored = packBrief(b);
  assert.ok(Array.isArray(stored.mustKnowKeys));
  assert.equal(stored.mustKnow, undefined);
  assert.equal(stored.storedTrim, undefined);
  assert.deepEqual(unpackBrief(structuredClone(stored)), b);
});

test('a busy plant\'s brief always fits one storage value; Must know is never cut', () => {
  for (const n of [100, 200, 300]) {
    const b = briefOf(n);
    assert.ok(bytes(b) > KVS_MAX, `${n} issues used to be too big`);
    const stored = packBrief(b);
    assert.ok(bytes(stored) <= STORE_LIMIT, `${n} issues: ${bytes(stored)} bytes`);
    const back = unpackBrief(structuredClone(stored));
    assert.deepEqual(back.mustKnow.map((i) => i.key), b.mustKnow.map((i) => i.key));
    assert.deepEqual(back.mustKnow.map((i) => i.lastComment), b.mustKnow.map((i) => i.lastComment), 'Must know text as it was');
    assert.equal(back.counts.open, b.counts.open, 'counts stay true');
    // What was left out is said, and the lists don't point at items that aren't there.
    const kept = new Set(back.open.map((i) => i.key));
    assert.equal(back.open.length + (stored.storedTrim?.dropped ?? 0), b.open.length);
    assert.ok(back.carryOvers.every((i) => kept.has(i.key)));
    assert.ok(back.gaps.every((g) => kept.has(g.key)));
  }
});

test('keys alone are enough at 100 issues; at 300, comments are shortened and the lowest-ranked dropped', () => {
  assert.equal(packBrief(briefOf(100)).storedTrim, undefined);
  const b = briefOf(300);
  const stored = packBrief(b);
  assert.equal(stored.storedTrim.shortened, true);
  assert.ok(stored.storedTrim.dropped > 0);
  const keptKeys = stored.open.map((i) => i.key);
  const firstDropped = b.open.findIndex((i) => !keptKeys.includes(i.key));
  const mk = new Set(b.mustKnow.map((i) => i.key));
  assert.ok(b.open.slice(0, firstDropped).every((i) => keptKeys.includes(i.key)));
  assert.ok(b.open.slice(firstDropped).filter((i) => !mk.has(i.key)).every((i) => !keptKeys.includes(i.key)));
});

test('old stored briefs (full lists) and odd briefs are left as they are', () => {
  const old = { shift: { key: 'k' }, open: [{ key: 'A' }], mustKnow: [{ key: 'A' }], carryOvers: [] };
  assert.equal(unpackBrief(old), old);
  assert.equal(unpackBrief(null), null);
  const odd = { shift: { key: 'k' }, open: [], mustKnow: [{ key: 'B' }], carryOvers: [] };
  assert.equal(packBrief(odd), odd, 'a Must know item not in open is never reduced to a key');
  const noOpen = { shift: { key: 'k' }, mustKnow: [] };
  assert.equal(packBrief(noOpen), noOpen);
});
