import { test } from 'node:test';
import assert from 'node:assert/strict';
import { machineLabel, lineLabel, plantMemoryCql, renderHandoverPage } from '../src/services/confluence.js';

test('labels match the Jira label convention', () => {
  assert.equal(machineLabel('moulder-07'), 'machine-moulder-07');
  assert.equal(machineLabel('Moulder 07'), 'machine-moulder-07');
  assert.equal(machineLabel('machine-moulder-07'), 'machine-moulder-07');
  assert.equal(lineLabel('Line 3'), 'line-3');
});

test('plant-memory CQL searches by label in the space', () => {
  assert.equal(
    plantMemoryCql({ spaceKey: 'PLANT', machine: 'moulder-07', line: 'Line 3' }),
    'space = "PLANT" AND type = page AND label in ("machine-moulder-07", "line-3") ORDER BY lastmodified DESC',
  );
  assert.equal(
    plantMemoryCql({ spaceKey: 'PLANT', machine: 'conveyor-2' }),
    'space = "PLANT" AND type = page AND label in ("machine-conveyor-2") ORDER BY lastmodified DESC',
  );
});

test('no machine or line gives no query', () => {
  assert.equal(plantMemoryCql({ spaceKey: 'PLANT' }), null);
});

test('quotes in input cannot break out of the CQL string', () => {
  const cql = plantMemoryCql({ spaceKey: 'PLANT', line: 'x" OR space != "PLANT' });
  assert.match(cql, /label in \("x\\"-or-space-!=-\\"plant"\)/);
});

test('handover page escapes issue text', () => {
  const issue = {
    key: 'PLANT-1',
    url: 'https://x.atlassian.net/browse/PLANT-1',
    category: 'breakdown',
    line: 'Line 3',
    summary: 'Zone <3> & "hot"',
    lastComment: null,
  };
  const html = renderHandoverPage({
    generatedAt: '2026-12-07T15:00:00Z',
    lines: [{ line: 'Line 3', status: 'red', headline: 'Down' }],
    mustKnow: [issue],
    carryOvers: [],
    resolvedThisShift: [],
  });
  assert.match(html, /Zone &lt;3&gt; &amp; &quot;hot&quot;/);
  assert.match(html, /<em>None\.<\/em>/);
  assert.match(html, /ac:name="colour">Red</);
});

test('notes and past fixes are small grey text, and the note column shows only when needed', () => {
  const issue = { key: 'PLANT-1', url: 'https://x/1', category: 'breakdown', line: 'Line 3', summary: 'Too hot', lastComment: null };
  const page = (mustKnow) =>
    renderHandoverPage({ generatedAt: '2026-12-07T15:00:00Z', lines: [], mustKnow, carryOvers: [], resolvedThisShift: [] });

  const plain = page([issue]);
  assert.doesNotMatch(plain, /Latest comment/);
  assert.equal(plain.match(/<col /g).length, 4);

  const full = page([
    { ...issue, lastComment: 'Run <slow>', seenBefore: { count: 2, days: 120, last: { key: 'PLANT-9', fix: 'New "TC-3"' } } },
    issue,
  ]);
  assert.match(full, /Latest comment/);
  assert.equal(full.match(/<col /g).length, 5);
  assert.match(full, /data-font-size="small"><span[^>]*>Run &lt;slow&gt;</);
  assert.match(full, /data-font-size="small"><span[^>]*>Happened before: 2 times in 120 days\. Last fix: New &quot;TC-3&quot;</);
});

test('each issue shows its newest photo from Jira, labelled, and none without photos or a Jira link (#265)', () => {
  const issue = { key: 'PLANT-1', url: 'https://plant.atlassian.net/browse/PLANT-1', category: 'safety', line: 'Line 1', summary: 'Oil', lastComment: null };
  const page = (i) => renderHandoverPage({ generatedAt: '2026-12-07T15:00:00Z', lines: [], mustKnow: [i], carryOvers: [], resolvedThisShift: [] });

  assert.doesNotMatch(page(issue), /ac:image/);
  assert.doesNotMatch(page({ ...issue, url: 'not a link', photos: [{ id: '9', name: 'a.jpg' }] }), /ac:image/);

  const one = page({ ...issue, photos: [{ id: '10042', name: 'leak "a".jpg', demo: false }] });
  assert.match(one, /<ri:url ri:value="https:\/\/plant\.atlassian\.net\/rest\/api\/3\/attachment\/thumbnail\/10042" \/>/);
  assert.match(one, /ac:alt="Photo: leak &quot;a&quot;\.jpg"/);
  assert.match(one, /Photo from the issue\.</);

  const demo = page({ ...issue, photos: [{ id: '1', name: 'x.jpg', demo: true }, { id: '2' }, { id: '3' }] });
  assert.match(demo, /Demo photo, AI-generated\. 1 of 3 photos, the rest are on the issue\./);
  assert.equal(demo.match(/ac:image /g).length, 1);
});
