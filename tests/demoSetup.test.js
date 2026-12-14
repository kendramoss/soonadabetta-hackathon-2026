// Set up demo data on a site that already has a project with the demo's name (#179).
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';

const names = [];
const respond = (status, body) => ({ ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });
const requestJira = async (path, { method = 'GET', body } = {}) => {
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
const { setupProject } = await import('../src/services/demo.js');

test('demo setup: a taken project name gets the project key added', async () => {
  const result = await setupProject('acc-1');
  assert.deepEqual(names, ['Plant Floor', 'Plant Floor (PLANT)']);
  assert.equal(result.projectCreated, true);
  assert.equal(result.total, 12);
});
