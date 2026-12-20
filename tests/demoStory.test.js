import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEMO_PAGES, SEED_LABEL, demoStory, eventProperty, issueFields } from '../src/lib/demoStory.js';
import { buildBrief, normaliseIssue } from '../src/lib/brief.js';
import { CONFIG } from '../src/lib/config.js';
import { getShiftByKey } from '../src/lib/shifts.js';

const shift = getShiftByKey('2026-12-07-C');
const story = demoStory(shift);

test('the demo story has 12 issues on the configured lines', () => {
  assert.equal(story.length, 12);
  for (const item of story) assert.ok(CONFIG.lines.includes(item.line), item.line);
});

test('deadlines in comments follow the shift: the TC-3 check is due 2h after it ends', () => {
  assert.match(story[0].comments[1], /check by 9:00 AM/);
});

test('issue fields carry the seed label, the line as a component, and optional priority', () => {
  const f = issueFields(story[0], { projectKey: 'PLANT' });
  assert.deepEqual(f.project, { key: 'PLANT' });
  assert.ok(f.labels.includes(SEED_LABEL));
  assert.deepEqual(f.components, [{ name: 'Line 3' }]);
  assert.equal(f.priority.name, 'Highest');
  assert.ok(!('priority' in issueFields(story[0], { projectKey: 'PLANT', withPriority: false })));
});

test('event property keeps resolvedAt only for resolved items', () => {
  assert.ok(!('resolvedAt' in eventProperty(story[0])));
  assert.ok('resolvedAt' in eventProperty(story.find((i) => i.done)));
});

test('plant-memory pages carry the machine and line labels Vicis searches for', () => {
  for (const p of DEMO_PAGES) {
    assert.ok(p.labels.includes('machine-moulder-07'));
    assert.ok(p.labels.includes('line-3'));
  }
});

test('the story produces the demo board: safety, quality hold, Moulder-07; Line 3 on watch', () => {
  let n = 0;
  const issues = story.map((item) => {
    n += 1;
    const done = !!item.done;
    return normaliseIssue({
      key: `PLANT-${n}`,
      fields: {
        summary: item.summary,
        issuetype: { name: 'Task' },
        status: { name: done ? 'Done' : 'To Do', statusCategory: { key: done ? 'done' : 'new' } },
        priority: { name: item.priority },
        components: [{ name: item.line }],
        labels: item.labels,
        comment: { comments: [] },
      },
      properties: { vicis: eventProperty(item) },
    });
  });
  const brief = buildBrief({ issues, shift });
  assert.deepEqual(
    brief.mustKnow.map((i) => i.summary),
    [
      'Hydraulic oil leak on walkway beside Conveyor-2',
      'Quality hold: short shots on batch 4471 (cap housing)',
      'Moulder-07 overheating, barrel zone 3 alarm',
    ],
  );
  assert.equal(brief.lines.find((l) => l.line === 'Line 3').status, 'amber');
  assert.equal(brief.counts.open, 6);
});
