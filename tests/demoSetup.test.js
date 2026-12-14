// Set up demo data on a site that already has a project with the demo's name (#179), and on one whose
// search lags behind (#181).
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';

const names = [];
const respond = (status, body) => ({ ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });
let search = () => respond(200, { issues: [] });
const requestJira = async (path, { method = 'GET', body } = {}) => {
  if (path === '/rest/api/3/search/jql') return search(JSON.parse(body));
  if (method === 'GET') return path.endsWith('/components') ? respond(200, []) : respond(404, {});
  if (path !== '/rest/api/3/project') return respond(201, {});
  const { name } = JSON.parse(body);
  names.push(name);
  return name === 'Plant Floor'
    ? respond(400, { errorMessages: [], errors: { projectName: 'A project with that name already exists.' } })
    : respond(201, { id: '1' });
};
mock.module('@forge/api', {
  defaultExport: { asApp: () => ({ requestJira }) },
  namedExports: { route: (s, ...v) => s.reduce((a, str, i) => a + str + (v[i] ?? ''), '') },
});
const { setupProject, storyReady } = await import('../src/services/demo.js');
const { demoStory } = await import('../src/lib/demoStory.js');
const { getPreviousShift } = await import('../src/lib/shifts.js');

test('demo setup: a taken project name gets the project key added', async () => {
  const result = await setupProject('acc-1');
  assert.deepEqual(names, ['Plant Floor', 'Plant Floor (PLANT)']);
  assert.equal(result.projectCreated, true);
  assert.equal(result.total, 12);
});

test('demo setup: the handover waits until the search shows the whole new story', async () => {
  const shift = getPreviousShift(new Date());
  const ids = demoStory(shift).map((_, i) => 10001 + i);
  const issue = (id, done) => ({ id: String(id), fields: { status: { statusCategory: { key: done ? 'done' : 'new' } } } });
  const story = demoStory(shift).map((item, i) => issue(ids[i], item.done));
  const ready = async (status, issues) => {
    search = (asked) => (assert.deepEqual(asked.reconcileIssues, ids), respond(status, { issues }));
    return (await storyReady(shift.key, ids)).ready;
  };
  assert.equal(await ready(200, []), false, 'a new project: nothing found yet');
  assert.equal(await ready(400, undefined), false, 'the search does not know the project yet');
  assert.equal(await ready(200, story.slice(1)), false, 'one is missing');
  assert.equal(await ready(200, ids.map((id) => issue(id, false))), false, 'fixed ones still show as open');
  assert.equal(await ready(200, [...story, issue(9001, false)]), false, 'one from the earlier story is still there');
  assert.equal(await ready(200, story), true);
});
