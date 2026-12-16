// Rough notes into a clear report (#109): pure checks, plus the action with Forge mocked.
import { test, mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const store = new Map();
mock.module('@forge/kvs', {
  namedExports: {
    kvs: {
      get: async (k) => (store.has(k) ? structuredClone(store.get(k)) : undefined),
      set: async (k, v) => void store.set(k, structuredClone(v)),
      delete: async (k) => void store.delete(k),
      query: () => {
        let prefix = '';
        const builder = {
          where: (_p, cond) => ((prefix = cond.value), builder),
          limit: () => builder,
          cursor: () => builder,
          getMany: async () => ({
            results: [...store.keys()].filter((k) => k.startsWith(prefix)).sort().map((key) => ({ key, value: store.get(key) })),
          }),
        };
        return builder;
      },
    },
    WhereConditions: { beginsWith: (value) => ({ condition: 'BEGINS_WITH', value }) },
  },
});
const calls = [];
let canCreate = true;
let openNow = null; // open issues Jira's search gives; null = search fails
const respond = ({ status = 200, body = {} }) => ({ ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });
const jira = (call) => {
  if (call.path.startsWith('/rest/api/3/user?')) return { body: { displayName: 'Siti Rahman' } };
  if (call.path === '/rest/api/3/project/PLANT') return { body: { id: '10001', key: 'PLANT' } };
  if (call.path === '/rest/api/3/serverInfo') return { body: { baseUrl: 'https://plant.example.net' } };
  if (call.path === '/rest/api/3/issue' && call.method === 'POST') return { status: 201, body: { key: 'PLANT-61' } };
  if (call.path === '/rest/api/3/search/jql' && openNow) return { body: { issues: openNow } };
  if (call.path === '/rest/api/3/permissions/check') {
    const all = ['BROWSE_PROJECTS', 'ADD_COMMENTS', ...(canCreate ? ['CREATE_ISSUES'] : [])];
    return { body: { globalPermissions: [], projectPermissions: all.map((permission) => ({ permission, projects: [10001] })) } };
  }
  return { status: 404 };
};
const requester = () => ({
  requestJira: async (path, opts = {}) => {
    const call = { path: String(path), method: opts.method ?? 'GET', body: opts.body ? JSON.parse(opts.body) : null };
    calls.push(call);
    return respond(jira(call));
  },
  requestConfluence: async () => respond({ status: 404 }),
});
mock.module('@forge/api', {
  defaultExport: { asApp: requester, asUser: requester },
  namedExports: { privacy: { reportPersonalData: async () => [] }, route: (s, ...v) => s.reduce((a, str, i) => a + str + (i < v.length ? encodeURIComponent(v[i]) : ''), '') },
});
mock.module('@forge/resolver', { defaultExport: class { define() {} getDefinitions() { return {}; } } });

const { numbersNotInNote, parseAnswers, FIELD_GUIDE } = await import('../src/lib/report.js');
const { actionWriteUpReport } = await import('../src/index.js');
const { loadSettings } = await import('../src/services/settings.js');

const ROUGH = 'c2 leaking again oil under belt\ntold maint they said tmrw, dont run fast';
const DRAFT = {
  roughNote: ROUGH,
  template: 'breakdown',
  title: 'Conveyor-2 leaking oil under the belt again',
  line: 'Line 1',
  machine: 'Conveyor-2',
  answers: JSON.stringify({
    wrong: 'Oil leaking under the belt, again',
    running: 'Running at reduced speed',
    done: 'Maintenance told; they will come tomorrow',
    next: "Don't run it fast until maintenance has fixed it",
  }),
};
const ctx = { principal: { accountId: 'acc-1' } };
const posts = () => calls.filter((c) => c.method === 'POST' && c.path === '/rest/api/3/issue');

beforeEach(async () => {
  store.clear();
  calls.length = 0;
  canCreate = true;
  openNow = null;
  await loadSettings();
});

test('numbers in the write-up must come from the rough note', () => {
  assert.deepEqual(numbersNotInNote('moulder 7 tripped at 3:10', { title: 'Moulder-07 tripped', answers: { what: 'Tripped at 03:10' } }), []);
  assert.deepEqual(numbersNotInNote('c2 leaking', { title: 'Conveyor-2 leak', answers: { next: 'Check by 09:00' } }), [9, 0]);
});

test('answers must be a JSON object', () => {
  assert.deepEqual(parseAnswers('{"what":"x"}'), { what: 'x' });
  assert.deepEqual(parseAnswers(''), {});
  assert.throws(() => parseAnswers('what: x'), /JSON object/);
  assert.throws(() => parseAnswers('["x"]'), /JSON object/);
});

test('the manifest tells the agent every template question it can answer', () => {
  const manifest = readFileSync(new URL('../manifest.yml', import.meta.url), 'utf8').replace(/\s+/g, ' ');
  for (const part of FIELD_GUIDE.split('; ')) {
    const [id, fields] = part.split(': ');
    for (const f of fields.split(', ')) assert.ok(manifest.includes(f.replace(' (optional)', '')), `${id}: ${f}`);
  }
});

test('a problem that is already open is named before anything is saved (#227)', async () => {
  const open = (key, summary) => ({ key, fields: { summary, labels: ['machine-conveyor-2'], status: { statusCategory: { key: 'new' } } } });
  openNow = [open('PLANT-5', 'Conveyor-2 belt edge fraying'), open('PLANT-7', 'Hydraulic oil leak on walkway beside Conveyor-2')];
  const res = await actionWriteUpReport(DRAFT, ctx);
  assert.deepEqual(res.alreadyOpen.map((i) => i.key), ['PLANT-7']);
  assert.match(res.message, /^PLANT-7 may already cover this/);
  openNow = null;
  assert.ok(!('alreadyOpen' in (await actionWriteUpReport(DRAFT, ctx))), 'search down: the preview still comes');
});

test('first call previews and saves nothing', async () => {
  const res = await actionWriteUpReport(DRAFT, ctx);
  assert.equal(res.saved, false);
  assert.equal(res.preview.template, 'Breakdown');
  assert.equal(res.roughNote, ROUGH);
  assert.equal(posts().length, 0);
});

test('confirmed: saved with the template headings and the note word for word', async () => {
  const res = await actionWriteUpReport({ ...DRAFT, confirmed: true }, ctx);
  assert.equal(res.saved, true);
  assert.equal(res.key, 'PLANT-61');
  const { fields } = posts()[0].body;
  assert.deepEqual(fields.components, [{ name: 'Line 1' }]);
  assert.ok(fields.labels.includes('breakdown') && fields.labels.includes('machine-conveyor-2'));
  const doc = JSON.stringify(fields.description);
  assert.ok(doc.includes('Original note, as written'));
  assert.ok(doc.includes('c2 leaking again oil under belt') && doc.includes('told maint they said tmrw, dont run fast'));
  assert.ok(doc.includes("Written up by Ask Vicis from Siti Rahman's rough note"));
});

test('an invented time is refused, and nothing is saved', async () => {
  const answers = JSON.stringify({ ...JSON.parse(DRAFT.answers), next: 'Maintenance to fix it by 09:00' });
  const res = await actionWriteUpReport({ ...DRAFT, answers, confirmed: true }, ctx);
  assert.match(res.error, /numbers that aren't in the rough note: 9, 0/);
  assert.equal(posts().length, 0);
});

test('missing answers and unknown lines say exactly what to fix', async () => {
  const noDone = JSON.stringify({ wrong: 'Oil leak', running: 'Stopped', next: 'Fix it' });
  assert.match((await actionWriteUpReport({ ...DRAFT, answers: noDone }, ctx)).error, /What has been done so far/);
  assert.match((await actionWriteUpReport({ ...DRAFT, line: 'Line 9' }, ctx)).error, /not a line in Plant settings/);
  assert.match((await actionWriteUpReport({ ...DRAFT, template: 'gossip' }, ctx)).error, /template must be one of/);
  assert.match((await actionWriteUpReport({ ...DRAFT, roughNote: ' ' }, ctx)).error, /rough note/);
});

test('someone who cannot create issues gets a preview but cannot save', async () => {
  canCreate = false;
  assert.equal((await actionWriteUpReport(DRAFT, ctx)).saved, false);
  assert.match((await actionWriteUpReport({ ...DRAFT, confirmed: true }, ctx)).error, /can't create issues/);
  assert.equal(posts().length, 0);
});
