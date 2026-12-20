// Service and action tests with Forge mocked: storage in memory, Jira as a small fake.
// Run with --experimental-test-module-mocks (see package.json).
import { test, mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// ── In-memory Forge storage ──
const store = new Map();
mock.module('@forge/kvs', {
  namedExports: {
    kvs: {
      get: async (k) => (store.has(k) ? structuredClone(store.get(k)) : undefined),
      set: async (k, v, opts) => {
        if (opts?.keyPolicy === 'FAIL_IF_EXISTS' && store.has(k)) throw new Error('Key already exists');
        store.set(k, structuredClone(v));
      },
      delete: async (k) => void store.delete(k),
      // Prefix query, keys in order, in pages of `limit` (like Forge KVS).
      query: () => {
        const q = { prefix: '', size: 100, from: 0 };
        const builder = {
          where: (_p, cond) => ((q.prefix = cond.value), builder),
          limit: (n) => ((q.size = n), builder),
          cursor: (c) => ((q.from = Number(c)), builder),
          getMany: async () => {
            const keys = [...store.keys()].filter((k) => k.startsWith(q.prefix)).sort();
            const page = keys.slice(q.from, q.from + q.size);
            const next = q.from + q.size < keys.length ? String(q.from + q.size) : undefined;
            return { results: page.map((key) => ({ key, value: structuredClone(store.get(key)) })), nextCursor: next };
          },
        };
        return builder;
      },
    },
    WhereConditions: { beginsWith: (value) => ({ condition: 'BEGINS_WITH', value }) },
  },
});

// ── Forge LLM: answers at once, counting calls ──
let llmCalls = 0;
mock.module('@forge/llm', {
  namedExports: {
    list: async () => ({ models: [{ model: 'claude-sonnet-test', status: 'active' }] }),
    chat: async () => ((llmCalls += 1), { choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }] }),
  },
});

// ── Fake Jira: each test sets `jira` to answer requests ──
let jira = () => ({ status: 404, body: {} });
let wiki = () => ({ status: 404, body: {} });
const calls = [];
const respond = ({ status = 200, body = {} }) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
  text: async () => JSON.stringify(body),
});
const requester = () => ({
  requestJira: async (path, opts = {}) => {
    const call = { path: String(path), method: opts.method ?? 'GET', body: typeof opts.body === 'string' ? JSON.parse(opts.body) : (opts.body ?? null) };
    calls.push(call);
    return respond(jira(call));
  },
  requestConfluence: async (path, opts = {}) => respond(wiki({ path: String(path), method: opts.method ?? 'GET', body: opts.body ? JSON.parse(opts.body) : null })),
});
const api = { asApp: requester, asUser: requester };
// Atlassian's personal data report: each test sets `report` to answer it.
let report = async () => [];
mock.module('@forge/api', {
  defaultExport: api,
  namedExports: { privacy: { reportPersonalData: (people) => report(people) }, route: (strings, ...vals) => strings.reduce((s, str, i) => s + str + (i < vals.length ? encodeURIComponent(vals[i]) : ''), '') },
});
// Resolver handlers are kept by name, so tests can call them as the board does.
const resolvers = {};
mock.module('@forge/resolver', {
  defaultExport: class {
    define(name, fn) {
      resolvers[name] = fn;
    }
    getDefinitions() {
      return {};
    }
  },
});

const { leaveNote, takeTurn, giveBackTurn, noteShift } = await import('../src/services/turn.js');
const { checkAccess } = await import('../src/services/permissions.js');
const { saveSettings, loadSettings } = await import('../src/services/settings.js');
const { aiChat, aiUsage } = await import('../src/services/ai.js');
const { tidyMyNote } = await import('../src/services/notes.js');
const { actionShiftBrief, actionLeaveNote } = await import('../src/index.js');
const { CONFIG, FEATURES } = await import('../src/lib/config.js');
const { sameKind, flagRepeats, memoryFor, issueMemory } = await import('../src/services/handover.js');
const { rememberNew } = await import('../src/services/fresh.js');
const { demoStatus, setupProject, setupIssue } = await import('../src/services/demo.js');
const { demoStory } = await import('../src/lib/demoStory.js');
const { lineHistory } = await import('../src/actions/index.js');
const { checkFixRequired } = await import('../src/services/workflowChecks.js');
const { getPreviousShift, getShiftAt } = await import('../src/lib/shifts.js');
const { getNotes, addNote, setNotes, getSignoffs } = await import('../src/services/store.js');

const NOW = new Date('2026-12-08T03:00:00Z'); // 11:00 MYT, morning shift

/** A Jira that knows one user, the PLANT project, and who may see it. */
const plantJira = ({ admin = true, browse = true, comment = true, permissionsStatus = 200 } = {}) => (call) => {
  if (call.path.startsWith('/rest/api/3/user?')) return { body: { displayName: 'Siti Rahman' } };
  if (call.path === '/rest/api/3/project/PLANT') return { body: { id: '10001', key: 'PLANT' } };
  if (call.path === '/rest/api/3/permissions/check') {
    if (permissionsStatus !== 200) return { status: permissionsStatus, body: { error: 'nope' } };
    return {
      body: {
        globalPermissions: admin ? ['ADMINISTER'] : [],
        projectPermissions: [
          { permission: 'BROWSE_PROJECTS', projects: browse ? [10001] : [] },
          { permission: 'ADD_COMMENTS', projects: comment ? [10001] : [] },
        ],
      },
    };
  }
  if (/\/rest\/api\/3\/issue\/PLANT-\d+\/comment$/.test(call.path)) return { status: 201, body: { id: '1' } };
  // Whether an issue is still in the plant, and which app this is (#256).
  const asked = /^\/rest\/api\/3\/issue\/(PLANT-\d+)\?fields=project$/.exec(call.path)?.[1];
  if (asked) return { body: { key: asked } };
  if (call.path === '/rest/api/3/myself') return { body: { accountId: 'app-vicis' } };
  if (call.path === '/rest/api/3/search/jql') return { body: { issues: [] } };
  if (call.path === '/rest/api/3/serverInfo') return { body: { baseUrl: 'https://plant.example' } };
  return { status: 404, body: {} };
};

/** A Confluence that saves every page. */
const savingWiki = ({ path, method }) => {
  if (path.startsWith('/wiki/api/v2/spaces?')) return { body: { results: [{ id: '5' }] } };
  return { body: method === 'GET' ? { results: [] } : { _links: { base: 'https://x/wiki', webui: '/p' } } };
};

beforeEach(async () => {
  FEATURES.builtInAi = false; // as shipped (#170)
  store.clear();
  calls.length = 0;
  jira = plantJira();
  wiki = () => ({ status: 404, body: {} });
  await loadSettings();
});

test('leaveNote: signed comment on the issue, and stored for the next shift', async () => {
  const result = await leaveNote('acc-1', { text: '  Chase stores for the PP top-up.  ', issueKey: 'plant-4', now: NOW });
  const comment = calls.find((c) => c.method === 'POST' && c.path.endsWith('/comment'));
  assert.equal(comment.path, '/rest/api/3/issue/PLANT-4/comment');
  assert.equal(comment.body.body.content[0].content[0].text, 'Siti Rahman (handover note): Chase stores for the PP top-up.');
  assert.equal(result.note.issueKey, 'PLANT-4');
  assert.deepEqual(
    (await getNotes(getShiftAt(NOW).key)).map((n) => n.text),
    ['Open: PLANT-4 Chase stores for the PP top-up.'],
    'stored in the Vicis format: tag and key first (#130)',
  );
});

test('leaveNote drafted: keeps line breaks, allows a longer note, never on an issue (#106)', async () => {
  const text = `Night shift handover.\n- PLANT-50   leak\n\n- PLANT-51 hold\n${'x'.repeat(600)}`;
  const result = await leaveNote('acc-1', { text, issueKey: 'PLANT-4', drafted: true, now: NOW });
  assert.equal(result.note.drafted, true);
  assert.equal(result.note.issueKey, null);
  assert.ok(result.note.text.startsWith('Night shift handover.\n- PLANT-50 leak.\n- PLANT-51 hold.\n'));
  assert.equal(calls.filter((c) => c.path.endsWith('/comment')).length, 0, 'not posted on the issue');
  await assert.rejects(leaveNote('acc-1', { text: 'x'.repeat(600), now: NOW }), /under 500/);
  await assert.rejects(leaveNote('acc-1', { text: 'x'.repeat(2100), drafted: true, now: NOW }), /under 2000/);
});

test('notes saved at the same moment are both kept (#91)', async () => {
  const shiftKey = getShiftAt(NOW).key;
  const at = NOW.toISOString();
  await Promise.all([addNote(shiftKey, { text: 'first', at }), addNote(shiftKey, { text: 'second', at })]);
  assert.deepEqual((await getNotes(shiftKey)).map((n) => n.text).sort(), ['first', 'second']);
});

test('notes: older list still read, none hidden, setNotes replaces both', async () => {
  const shiftKey = getShiftAt(NOW).key;
  store.set(`notes:PLANT:${shiftKey}`, [{ text: 'old list', at: '2026-01-01T00:00:00.000Z' }]);
  for (let i = 0; i < 25; i++) await addNote(shiftKey, { text: `n${i}`, at: new Date(NOW.getTime() + i * 1000).toISOString() });
  const notes = await getNotes(shiftKey);
  // leaveNote refuses past 20 (#146); getNotes itself never hides one.
  assert.equal(notes.length, 26);
  assert.equal(notes[0].text, 'old list');
  assert.equal(notes.at(-1).text, 'n24');
  const at = NOW.toISOString();
  await setNotes(shiftKey, [{ text: 'a', at }, { text: 'b', at }]);
  assert.deepEqual((await getNotes(shiftKey)).map((n) => n.text), ['a', 'b']);
  assert.equal(store.has(`notes:PLANT:${shiftKey}`), false);
});

test('leaveNote refuses empty notes, bad keys and other projects', async () => {
  await assert.rejects(leaveNote('acc-1', { text: '   ', now: NOW }), /empty/);
  await assert.rejects(leaveNote('acc-1', { text: 'x', issueKey: '4', now: NOW }), /not an issue key/);
  await assert.rejects(leaveNote('acc-1', { text: 'x', issueKey: 'HR-9', now: NOW }), /only adds notes to PLANT/);
  await assert.rejects(leaveNote('acc-1', { text: 'x'.repeat(501), now: NOW }), /under 500/);
  assert.equal(calls.filter((c) => c.method === 'POST').length, 0);
});

test('takeTurn: the first person keeps the turn', async () => {
  const shift = getPreviousShift(NOW);
  store.set(`brief:PLANT:${shift.key}`, { shift: { key: shift.key, label: 'Night shift' }, open: [], mustKnow: [], carryOvers: [], newThisShift: [], resolvedThisShift: [], counts: {} });
  const first = await takeTurn('acc-1', { shiftKey: shift.key, now: NOW });
  assert.equal(first.displayName, 'Siti Rahman');
  assert.equal(first.alreadyTaken, false);
  const second = await takeTurn('acc-2', { shiftKey: shift.key, now: NOW });
  assert.equal(second.alreadyTaken, true);
  assert.equal(second.accountId, 'acc-1');
});

test('takeTurn: two people at the same moment, the second is told who has it (#80)', async () => {
  const shift = getPreviousShift(NOW);
  store.set(`brief:PLANT:${shift.key}`, { shift: { key: shift.key, label: 'Night shift' }, open: [], mustKnow: [], carryOvers: [], newThisShift: [], resolvedThisShift: [], counts: {} });
  // Both read the brief before either saves: the race the old read-then-write lost.
  const [a, b] = await Promise.all([
    takeTurn('acc-1', { shiftKey: shift.key, now: NOW }),
    takeTurn('acc-2', { shiftKey: shift.key, now: NOW }),
  ]);
  assert.deepEqual([a.alreadyTaken, b.alreadyTaken].sort(), [false, true]);
  assert.equal(a.accountId, b.accountId);
  assert.equal(store.get(`ack:PLANT:${shift.key}`).accountId, a.accountId);
});

test('checkAccess reads admin, browse and comment from Jira', async () => {
  assert.deepEqual(await checkAccess('acc-1'), { admin: true, browse: true, comment: true, checked: true });
  jira = plantJira({ admin: false, browse: false, comment: false });
  assert.deepEqual(await checkAccess('acc-1'), { admin: false, browse: false, comment: false, checked: true });
  assert.deepEqual(await checkAccess(null), { admin: false, browse: false, comment: false, checked: true });
});

test('when Jira cannot confirm access, reading is refused too (#195)', async () => {
  jira = plantJira({ permissionsStatus: 429 });
  assert.deepEqual(await checkAccess('acc-1'), { admin: false, browse: false, comment: false, checked: false });
  const context = { accountId: 'acc-1' };
  await assert.rejects(resolvers.getBoard({ context }), /couldn't confirm your access/);
  await assert.rejects(resolvers.currentShift({ context }), /couldn't confirm your access/);
  assert.match((await actionShiftBrief({ shift: 'latest' }, { principal: { accountId: 'acc-1' } })).error, /couldn't confirm/);
});

test('leaveNote on an issue needs permission to comment there', async () => {
  jira = plantJira({ comment: false });
  await assert.rejects(leaveNote('acc-1', { text: 'x', issueKey: 'PLANT-4', now: NOW }), /can't add comments/);
  assert.equal(calls.filter((c) => c.method === 'POST' && c.path.endsWith('/comment')).length, 0);
  // A note with no issue doesn't touch Jira issues, so it is still allowed.
  assert.equal((await leaveNote('acc-1', { text: 'x', now: NOW })).saved, true);
});

test('notes in the first minutes of a shift go with the handover just given', async () => {
  const morningStart = new Date('2026-12-07T23:00:00Z'); // 07:00 MYT
  const early = new Date(morningStart.getTime() + 10 * 60 * 1000);
  const later = new Date(morningStart.getTime() + 60 * 60 * 1000);
  assert.equal(noteShift(early).key, getPreviousShift(early).key);
  assert.equal(noteShift(later).key, getShiftAt(later).key);
});

test('giveBackTurn: only the person who took the turn can undo it', async () => {
  const shift = getPreviousShift(NOW);
  store.set(`brief:PLANT:${shift.key}`, { shift: { key: shift.key, label: 'Night shift' }, open: [], mustKnow: [], carryOvers: [], newThisShift: [], resolvedThisShift: [], counts: {} });
  await takeTurn('acc-1', { shiftKey: shift.key, now: NOW });
  await assert.rejects(giveBackTurn('acc-2', { shiftKey: shift.key }), /Only Siti Rahman/);
  assert.equal((await giveBackTurn('acc-1', { shiftKey: shift.key })).undone, true);
  assert.equal((await takeTurn('acc-2', { shiftKey: shift.key, now: NOW })).alreadyTaken, false);
});

test('Rovo actions refuse a call with no person behind it', async () => {
  const brief = await actionShiftBrief({}, {});
  assert.match(brief.error, /could not tell who is asking/);
});

test('Rovo actions refuse people who cannot browse the plant project', async () => {
  jira = plantJira({ browse: false });
  const brief = await actionShiftBrief({}, { principal: { accountId: 'acc-9' } });
  assert.match(brief.error, /doesn't have access to the PLANT project/);
  const note = await actionLeaveNote({ note: 'hello' }, { principal: { accountId: 'acc-9' } });
  assert.match(note.error, /doesn't have access/);
  assert.equal(calls.filter((c) => c.method === 'POST' && c.path.endsWith('/comment')).length, 0);
});

test('settings: validated, saved per site, and applied to CONFIG', async () => {
  await assert.rejects(saveSettings({ timeZone: 'Mars/Olympus' }), /not a time zone/);
  await assert.rejects(saveSettings({ projectKey: 'x' }), /not a Jira project key/);
  await assert.rejects(saveSettings({ lines: ' , ' }), /at least one/);
  const saved = await saveSettings({ timeZone: 'Europe/Berlin', projectKey: 'mill', lines: 'Press 1, Press 2, Press 1' });
  assert.equal(saved.projectKey, 'MILL');
  assert.deepEqual(saved.lines, ['Press 1', 'Press 2']);
  assert.equal(CONFIG.timeZone, 'Europe/Berlin');
  store.clear();
  await loadSettings(); // another site with nothing saved gets the defaults back
  assert.equal(CONFIG.projectKey, 'PLANT');
  assert.equal(CONFIG.timeZone, 'Asia/Kuala_Lumpur');
});

test('plant memory: a line-down breakdown and a plain breakdown are the same kind of failure', () => {
  assert.equal(sameKind('line-down', 'breakdown'), true);
  assert.equal(sameKind('breakdown', 'breakdown'), true);
  assert.equal(sameKind('safety', 'breakdown'), false);
  assert.equal(sameKind('quality-hold', 'line-down'), false);
});

test('repeat failures get one automatic comment, with the last fix', async () => {
  const brief = { open: [{ key: 'PLANT-7', machine: 'moulder-07', isNew: true, done: false, seenBefore: { count: 2, days: 120, last: { key: 'PLANT-3', summary: 'Moulder-07 overheating', fix: 'Replaced TC-3.' } } }] };
  assert.deepEqual(await flagRepeats(brief), ['PLANT-7']);
  const posted = calls.filter((c) => c.method === 'POST' && c.path.endsWith('/comment'));
  assert.match(posted[0].body.body.content[0].content[0].text, /^Vicis Works \(automatic\): this is the 3rd time Moulder-07 .* Replaced TC-3\./);
  assert.deepEqual(await flagRepeats(brief), []); // once per issue
});

test('write actions are refused when Jira cannot confirm access', async () => {
  jira = plantJira({ permissionsStatus: 500 });
  const note = await actionLeaveNote({ note: 'hello' }, { principal: { accountId: 'acc-1' } });
  assert.match(note.error, /shows and changes nothing/);
  assert.equal(calls.filter((c) => c.method === 'POST' && c.path.endsWith('/comment')).length, 0);
});

test('the Confluence installation never runs the scheduler (only the Jira one does)', async () => {
  const { schedulerHandler } = await import('../src/index.js');
  const before = calls.length;
  const res = await schedulerHandler({}, { installContext: 'ari:cloud:confluence::site/abc' });
  assert.match(res.body, /confluence installation/);
  assert.equal(calls.length, before);
});

test('own labels are checked when saved', async () => {
  const { saveSettings } = await import('../src/services/settings.js');
  await assert.rejects(saveSettings({ categoryLabels: 'urgent: hot' }), /not a category/);
  const saved = await saveSettings({ categoryLabels: 'safety: hse' });
  assert.equal(saved.categoryLabels, 'safety: hse');
  await saveSettings({ categoryLabels: '' });
});

test('the shift brief tool says whether anyone has taken the turn', async () => {
  jira = plantJira({});
  const brief = await actionShiftBrief({}, { principal: { accountId: 'acc-1' } });
  assert.equal(brief.error, undefined);
  assert.equal(brief.turn.taken, false);
  assert.match(brief.turn.note, /Nobody has taken the turn/);
});

test('read-and-sign: the board takes the turn only after every Must know item is ticked', async () => {
  const shift = getPreviousShift(new Date());
  store.set(`brief:PLANT:${shift.key}`, {
    shift: { key: shift.key, label: 'Night shift' },
    open: [], carryOvers: [], newThisShift: [], resolvedThisShift: [], counts: {},
    mustKnow: [{ key: 'PLANT-26' }, { key: 'PLANT-27' }],
  });
  const context = { accountId: 'acc-1' };
  await assert.rejects(resolvers.acknowledge({ payload: { shiftKey: shift.key }, context }), /PLANT-26, PLANT-27/);
  // No shift named, or one with no handover: refused, never a turn without the reads (#114).
  await assert.rejects(resolvers.acknowledge({ payload: {}, context }), /tick each Must know item/);
  await assert.rejects(resolvers.acknowledge({ payload: undefined, context }), /tick each Must know item/);
  await assert.rejects(resolvers.acknowledge({ payload: { shiftKey: '2020-01-01-A' }, context }), /Unknown shift/);
  assert.equal(store.has(`ack:PLANT:${shift.key}`), false, 'nothing recorded');

  await resolvers.markRead({ payload: { shiftKey: shift.key, issueKey: 'PLANT-26', read: true }, context });
  const { myReads } = await resolvers.markRead({ payload: { shiftKey: shift.key, issueKey: 'PLANT-27', read: true }, context });
  assert.deepEqual(myReads, ['PLANT-26', 'PLANT-27']);
  // Ticks are per person: someone else has read nothing yet.
  await assert.rejects(resolvers.acknowledge({ payload: { shiftKey: shift.key }, context: { accountId: 'acc-2' } }), /Tick each/);

  const ack = await resolvers.acknowledge({ payload: { shiftKey: shift.key }, context });
  assert.equal(ack.alreadyTaken, false);
  assert.equal(ack.displayName, 'Siti Rahman');
});

test('read ticks refuse bad issue keys and unknown shifts', async () => {
  const shift = getPreviousShift(new Date());
  store.set(`brief:PLANT:${shift.key}`, { shift: { key: shift.key, label: 'Night shift' }, mustKnow: [] });
  const context = { accountId: 'acc-1' };
  await assert.rejects(resolvers.markRead({ payload: { shiftKey: shift.key, issueKey: 'oops', read: true }, context }), /not an issue key/);
  await assert.rejects(resolvers.markRead({ payload: { shiftKey: 'nope', issueKey: 'PLANT-1', read: true }, context }), /Unknown shift/);
  // Only Must know items can be ticked, so the stored list can't be filled with other keys (#141).
  await assert.rejects(resolvers.markRead({ payload: { shiftKey: shift.key, issueKey: 'PLANT-999', read: true }, context }), /not a Must know item/);
  assert.equal(store.has(`reads:PLANT:${shift.key}:acc-1`), false, 'nothing stored');
});

test('plant memory for one issue: same machine, same kind, earlier, newest fix first', () => {
  const issue = { key: 'PLANT-25', summary: 'Moulder-07 overheating', machine: 'moulder-07', category: 'breakdown', openedAt: '2026-12-08T00:00:00Z' };
  const past = [
    { key: 'PLANT-34', summary: 'Moulder-07 tripped on zone 3 temperature', machine: 'moulder-07', category: 'line-down', openedAt: '2026-11-20T00:00:00Z', resolvedAt: '2026-11-21T00:00:00Z', lastComment: 'Replaced TC-3.' },
    { key: 'PLANT-35', summary: 'Moulder-07 overheating, zone 3', machine: 'moulder-07', category: 'breakdown', openedAt: '2026-10-01T00:00:00Z', resolvedAt: '2026-10-02T00:00:00Z', lastComment: 'Cleaned filter.' },
    { key: 'PLANT-36', summary: 'Moulder-07 hot surface', machine: 'moulder-07', category: 'safety', openedAt: '2026-11-25T00:00:00Z', resolvedAt: '2026-11-26T00:00:00Z' },
    { key: 'PLANT-37', summary: 'Dryer-2 overheating', machine: 'dryer-2', category: 'breakdown', openedAt: '2026-11-25T00:00:00Z', resolvedAt: '2026-11-26T00:00:00Z' },
  ];
  const memory = memoryFor(issue, past, new Date('2026-12-08T03:00:00Z'));
  assert.equal(memory.count, 2);
  assert.equal(memory.last.key, 'PLANT-34');
  assert.equal(memory.last.fix, 'Replaced TC-3.');
  assert.equal(memoryFor({ ...issue, machine: null }, past, new Date()), null);
  assert.equal(memoryFor({ ...issue, summary: 'Moulder-07 slow ejector, cavity 4' }, past, new Date('2026-12-08T03:00:00Z')), null, 'another fault on the machine is not the same one (#225)');
  assert.equal(memoryFor({ ...issue, machine: 'moulder-7' }, past, new Date('2026-12-08T03:00:00Z')).count, 2, 'moulder-7 is Moulder-07');
});

test('the issue glance says when an issue is not in the plant project', async () => {
  assert.deepEqual(await issueMemory('OTHER-1'), { inPlant: false, projectKey: 'PLANT' });
  assert.equal(calls.length, 0, 'and reads nothing from the other project');
});

test('a machine label ending in a backslash stays inside its JQL string (#141)', async () => {
  const raw = { ...rawIssue(5, ['machine-x\\', 'breakdown']), key: 'PLANT-5' };
  jira = (call) => {
    if (call.path.startsWith('/rest/api/3/issue/PLANT-5')) return { body: raw };
    if (call.path === '/rest/api/3/search/jql') return { body: { issues: [] } };
    return plantJira()(call);
  };
  await issueMemory('PLANT-5');
  const search = calls.find((c) => c.path === '/rest/api/3/search/jql' && c.body.jql.includes('labels in'));
  assert.ok(search, 'the machine history was searched');
  assert.match(search.body.jql, /labels in \("machine-x\\\\"\)/);
});

// ── Efficiency (#86, #87, #88) ──
const emptyBrief = (shift, generatedAt) => ({
  shift: { key: shift.key, label: 'Night shift', name: 'Night' },
  generatedAt,
  open: [{ key: 'PLANT-1', summary: 'Belt jam', line: 'Line 1' }],
  mustKnow: [],
  carryOvers: [],
  newThisShift: [],
  resolvedThisShift: [],
  counts: {},
});

test('checkAccess keeps the project id, and asks Jira again before saying no (#86)', async () => {
  const projectGets = () => calls.filter((c) => c.path === '/rest/api/3/project/PLANT').length;
  await checkAccess('acc-1');
  await checkAccess('acc-1');
  assert.equal(projectGets(), 1);
  // A project made again under the same key has a new id: the kept one must not lock people out.
  store.set('projectId:PLANT', '99999');
  assert.equal((await checkAccess('acc-1')).browse, true);
  assert.equal(store.get('projectId:PLANT'), '10001');
});

test('getBoard shows a stale handover at once; refreshBoard rebuilds it (#87)', async () => {
  const shift = getPreviousShift(new Date());
  const old = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  store.set(`brief:PLANT:${shift.key}`, emptyBrief(shift, old));
  const context = { accountId: 'acc-1' };
  const board = await resolvers.getBoard({ context });
  assert.equal(board.stale, true);
  assert.equal(board.brief.generatedAt, old);
  assert.equal(calls.filter((c) => c.path === '/rest/api/3/search/jql').length, 0, 'no Jira search before the board shows');
  const fresh = await resolvers.refreshBoard({ payload: { shiftKey: shift.key }, context });
  assert.equal(fresh.stale, false);
  assert.notEqual(fresh.brief.generatedAt, old);
  await assert.rejects(resolvers.refreshBoard({ payload: { shiftKey: '2020-01-01-A' }, context }), /Unknown shift/);
});

test('a note on an issue checks permissions once (#88)', async () => {
  const shift = getPreviousShift(new Date());
  store.set(`brief:PLANT:${shift.key}`, emptyBrief(shift, new Date().toISOString()));
  await resolvers.leaveNote({ payload: { text: 'Watch the belt.', issueKey: 'PLANT-1' }, context: { accountId: 'acc-1' } });
  assert.equal(calls.filter((c) => c.path === '/rest/api/3/permissions/check').length, 1);
});

test('takeTurn from Rovo or MCP: each Must know item must be confirmed as read first', async () => {
  const shift = getPreviousShift(NOW);
  const mustKnow = ['PLANT-1', 'PLANT-2', 'PLANT-3'].map((key) => ({ key, summary: `Item ${key}`, category: 'safety' }));
  store.set(`brief:PLANT:${shift.key}`, { ...emptyBrief(shift, NOW.toISOString()), mustKnow });
  const none = await takeTurn('acc-1', { shiftKey: shift.key, confirmedRead: [], now: NOW });
  assert.deepEqual(none.needsRead.map((i) => i.key), ['PLANT-1', 'PLANT-2', 'PLANT-3']);
  assert.equal(store.has(`ack:PLANT:${shift.key}`), false, 'nothing recorded');
  // Keys outside Must know are ignored; confirmed ones are kept as the person's read ticks.
  assert.deepEqual(store.get(`shown:PLANT:${shift.key}:acc-1`), ['PLANT-1', 'PLANT-2', 'PLANT-3']);
  const some = await takeTurn('acc-1', { shiftKey: shift.key, confirmedRead: ['PLANT-1', 'PLANT-9'], now: NOW });
  assert.deepEqual(some.needsRead.map((i) => i.key), ['PLANT-2', 'PLANT-3']);
  assert.deepEqual(store.get(`reads:PLANT:${shift.key}:acc-1`), ['PLANT-1']);
  const all = await takeTurn('acc-1', { shiftKey: shift.key, confirmedRead: ['PLANT-2', 'PLANT-3'], now: NOW });
  assert.equal(all.alreadyTaken, false);
  assert.equal(all.accountId, 'acc-1');
});

test('takeTurn: confirmations sent before the app gave this person the list do not count (#223)', async () => {
  const shift = getPreviousShift(NOW);
  const keys = ['PLANT-1', 'PLANT-2'];
  store.set(`brief:PLANT:${shift.key}`, { ...emptyBrief(shift, NOW.toISOString()), mustKnow: keys.map((key) => ({ key, summary: key, category: 'safety' })) });
  const early = await takeTurn('acc-1', { shiftKey: shift.key, confirmedRead: keys, now: NOW });
  assert.equal(early.tooEarly, true);
  assert.deepEqual(early.needsRead.map((i) => i.key), keys);
  assert.ok(!store.has(`ack:PLANT:${shift.key}`));
  assert.ok(!store.has(`reads:PLANT:${shift.key}:acc-1`), 'no tick is kept');
  // The list went to acc-1, not to acc-2.
  assert.equal((await takeTurn('acc-2', { shiftKey: shift.key, confirmedRead: keys, now: NOW })).tooEarly, true);
  assert.equal((await takeTurn('acc-1', { shiftKey: shift.key, confirmedRead: keys, now: NOW })).accountId, 'acc-1');
});

const breakdown = {
  template: 'breakdown',
  title: 'Moulder-05 hopper alarm',
  line: 'Line 3',
  machine: 'Moulder-05',
  answers: { wrong: 'False low-level alarms', running: 'Running normally', done: 'Cleaned the sensor lens', next: 'Watch for repeats' },
};
/** plantJira, plus who may create issues and an issue-create endpoint. */
const creatingJira = ({ create = true } = {}) => {
  const base = plantJira();
  return (call) => {
    if (call.path === '/rest/api/3/permissions/check' && call.body?.projectPermissions?.[0]?.permissions?.includes('CREATE_ISSUES')) {
      return { body: { projectPermissions: [{ permission: 'CREATE_ISSUES', projects: create ? [10001] : [] }] } };
    }
    if (call.path === '/rest/api/3/issue' && call.method === 'POST') return { status: 201, body: { key: 'PLANT-99' } };
    return base(call);
  };
};

test('createItem: only from a template, with its labels, line and structured description', async () => {
  jira = creatingJira();
  const context = { accountId: 'acc-1' };
  const made = await resolvers.createItem({ payload: breakdown, context });
  assert.equal(made.key, 'PLANT-99');
  assert.equal(made.url, 'https://plant.example/browse/PLANT-99');
  const { fields } = calls.find((c) => c.path === '/rest/api/3/issue').body;
  assert.deepEqual(fields.labels, ['breakdown', 'machine-moulder-05']);
  assert.deepEqual(fields.components, [{ name: 'Line 3' }]);
  assert.equal(fields.priority.name, 'High');
  const headings = fields.description.content.filter((n) => n.type === 'heading').map((n) => n.content[0].text);
  assert.deepEqual(headings, ["What's wrong?", 'Is the machine running?', 'What has been done so far?', 'What must the next shift do?']);
  assert.match(JSON.stringify(fields.description), /Raised by Siti Rahman with the Breakdown template/);
});

test('showPhotos: puts photos in reports the app raised, and leaves other people\'s issues alone', async () => {
  const context = { accountId: 'acc-1' };
  const issue = (accountType) => (call) => {
    if (call.path.startsWith('/rest/api/2/issue/PLANT-7')) {
      if (call.method === 'PUT') return { status: 204 };
      return { body: { fields: { description: '*Safety*', creator: { accountType, accountId: accountType === 'app' ? 'app-vicis' : 'acc-9' }, attachment: [
        { id: '1', filename: 'old.jpg', mimeType: 'image/jpeg', created: '2026-12-17T01:00:00Z' },
        { id: '2', filename: 'new.jpg', mimeType: 'image/jpeg', created: '2026-12-17T02:00:00Z' },
        { id: '3', filename: 'plan.pdf', mimeType: 'application/pdf', created: '2026-12-17T03:00:00Z' },
      ] } } };
    }
    return plantJira()(call);
  };
  calls.length = 0;
  jira = issue('app');
  assert.deepEqual(await resolvers.showPhotos({ payload: { issueKey: 'PLANT-7' }, context }), { shown: true });
  assert.equal(calls.find((c) => c.method === 'PUT').body.fields.description, '!new.jpg|width=400,height=300!\n\n*Safety*\n\n!old.jpg|width=320,height=240!');
  calls.length = 0;
  jira = issue('atlassian');
  assert.deepEqual(await resolvers.showPhotos({ payload: { issueKey: 'PLANT-7' }, context }), { shown: false });
  assert.deepEqual(await resolvers.showPhotos({ payload: { issueKey: 'OTHER-7' }, context }), { shown: false });
  assert.equal(calls.filter((c) => c.method === 'PUT' || c.path.includes('OTHER-7')).length, 0);
  jira = plantJira({ browse: false });
  await assert.rejects(resolvers.showPhotos({ payload: { issueKey: 'PLANT-7' }, context }), /access/);
});

test('createItem refuses no template, missing answers, unknown lines, and people who cannot create', async () => {
  jira = creatingJira();
  const context = { accountId: 'acc-1' };
  await assert.rejects(resolvers.createItem({ payload: { ...breakdown, template: undefined }, context }), /Pick a template first/);
  await assert.rejects(
    resolvers.createItem({ payload: { ...breakdown, machine: '', answers: { ...breakdown.answers, next: ' ' } }, context }),
    /Fill in the machine, "What must the next shift do\?"/,
  );
  await assert.rejects(resolvers.createItem({ payload: { ...breakdown, line: 'Line 9' }, context }), /not a line in Plant settings/);
  await assert.rejects(resolvers.createItem({ payload: { ...breakdown, answers: { ...breakdown.answers, running: 'Maybe' } }, context }), /must be one of/);
  jira = creatingJira({ create: false });
  await assert.rejects(resolvers.createItem({ payload: breakdown, context }), /can't create issues/);
  assert.equal(calls.filter((c) => c.path === '/rest/api/3/issue').length, 0, 'nothing created');
});

const { runScheduledHandover } = await import('../src/services/handover.js');

test('scheduler: a published handover costs no Jira call; one built by the board gets published (#103)', async () => {
  const end = getPreviousShift(NOW).end;
  const soon = new Date(end.getTime() + 10 * 60 * 1000); // 10 minutes after the shift ended
  const shift = getPreviousShift(soon);
  store.set(`brief:PLANT:${shift.key}`, { ...emptyBrief(shift, soon.toISOString()), publishedAt: soon.toISOString() });
  calls.length = 0;
  assert.deepEqual(await runScheduledHandover(soon), { skipped: 'already generated', shift: shift.key });
  assert.equal(calls.length, 0, 'no Jira call when nothing is due');

  // Built by the board without its Confluence page: the next run publishes it.
  store.set(`brief:PLANT:${shift.key}`, { ...emptyBrief(shift, soon.toISOString()), publishedAt: null, confluenceUrl: null });
  store.delete(`published:PLANT:${shift.key}`);
  wiki = savingWiki; // published only when the page is saved (#259)
  const run = await runScheduledHandover(soon);
  assert.equal(run.generated, shift.key);
  assert.ok(store.get(`brief:PLANT:${shift.key}`).publishedAt, 'marked as published');
});

test('scheduler: long after a shift ended it does nothing, without asking Jira', async () => {
  const late = new Date(getPreviousShift(NOW).end.getTime() + 4 * 60 * 60 * 1000);
  calls.length = 0;
  assert.equal((await runScheduledHandover(late)).skipped, 'outside window');
  assert.equal(calls.length, 0);
});

test('getBoard builds a missing handover without publishing it, and skips the demo count (#103)', async () => {
  const context = { accountId: 'acc-1' };
  calls.length = 0;
  const board = await resolvers.getBoard({ context });
  assert.ok(board.brief);
  assert.equal(board.brief.publishedAt, null, 'left for the scheduler');

  // A stored, non-empty handover: an admin's load no longer counts demo issues.
  const shift = getPreviousShift(new Date());
  store.set(`brief:PLANT:${shift.key}`, emptyBrief(shift, new Date().toISOString()));
  calls.length = 0;
  const again = await resolvers.getBoard({ context });
  assert.equal(again.setup, null);
  assert.equal(calls.filter((c) => c.path.includes('approximate-count') || c.path === '/rest/api/3/project/PLANT').length, 0);
});

test('built-in AI: a daily limit per site; past it the rules do the work (#130)', async () => {
  FEATURES.builtInAi = true;
  await saveSettings({ aiDailyLimit: 0 });
  assert.deepEqual(await aiChat({ system: 's', user: 'u', now: NOW }), { capped: true, limit: 0 });
  const tidy = await tidyMyNote({ text: 'chk m7 b4 4pm', now: NOW });
  assert.equal(tidy.by, 'rules');
  assert.equal(tidy.text, 'Check m7 before 4:00 PM.');
  assert.match(tidy.capped, /turned off in Plant settings/);
  assert.equal((await aiUsage(NOW)).used, 0, 'nothing counted when nothing was called');
  await assert.rejects(saveSettings({ aiDailyLimit: 501 }), /0 to 500/);
});

test('built-in AI: many calls at once still stop at the daily limit (#146)', async () => {
  FEATURES.builtInAi = true;
  await saveSettings({ aiDailyLimit: 3 });
  llmCalls = 0;
  const results = await Promise.all(Array.from({ length: 10 }, () => aiChat({ system: 's', user: 'u', now: NOW })));
  assert.equal(results.filter((r) => !r.capped).length, 3);
  assert.equal(llmCalls, 3, 'the model was called only within the limit');
  assert.equal((await aiUsage(NOW)).left, 0);
});

test('built-in AI is off on every site: no setting turns it on, and the model is never called (#170)', async () => {
  const context = { accountId: 'acc-1' };
  await saveSettings({ aiDailyLimit: 500 });
  llmCalls = 0;
  assert.equal((await aiChat({ system: 's', user: 'u', now: NOW })).capped, true);
  const { tidy, ai } = await resolvers.tidyNote({ payload: { text: 'chk m7 b4 4pm' }, context });
  assert.equal(tidy.by, 'rules');
  assert.equal(tidy.capped, undefined, 'no message about a limit nobody can change');
  assert.equal(ai.available, false);
  const { draft } = await resolvers.draftHandover({ context });
  assert.equal(draft.by, 'rules');
  assert.ok(draft.text);
  const shift = getPreviousShift(new Date());
  store.set(`brief:PLANT:${shift.key}`, emptyBrief(shift, new Date().toISOString()));
  await addNote(shift.key, { text: 'Check TC-3.', at: new Date().toISOString() });
  await resolvers.translateNotes({ payload: { language: (await resolvers.getBoard({ context })).languages[0] }, context });
  assert.equal(llmCalls, 0);
});

test('leaveNote: the 21st note in a shift is refused, not hidden (#146)', async () => {
  for (let i = 0; i < 20; i += 1) {
    await leaveNote('acc-1', { text: `Note number ${i}.`, now: new Date(NOW.getTime() + i * 1000) });
  }
  await assert.rejects(
    leaveNote('acc-1', { text: 'One more.', issueKey: 'PLANT-4', now: new Date(NOW.getTime() + 30000) }),
    /already has 20 notes/,
  );
  assert.equal(calls.filter((c) => c.path.endsWith('/comment')).length, 0, 'nothing posted on the issue');
  const notes = await getNotes(getShiftAt(NOW).key);
  assert.equal(notes.length, 20);
  assert.equal(notes[0].text, 'Note number 0.', 'the oldest note still shows');
  // A posted draft is still allowed: it replaces the writer's own notes.
  const done = await leaveNote('acc-1', { text: 'Morning shift handover.\n- Note: Note number 0.', drafted: true, now: new Date(NOW.getTime() + 40000) });
  assert.equal(done.saved, true);
});

test('a posted draft replaces only the own notes it still contains (#131)', async () => {
  await leaveNote('acc-1', { text: 'Stores promised PP by 16:00.', now: NOW });
  await leaveNote('acc-1', { text: 'Call Ahmad about TC-3.', now: new Date(NOW.getTime() + 1000) });
  await setNotes(getShiftAt(NOW).key, [
    ...(await getNotes(getShiftAt(NOW).key)),
    { text: 'Bags last till 22:00.', by: 'S', accountId: 'acc-1', at: new Date(NOW.getTime() + 1500).toISOString() },
  ]); // saved before 'till' became 'until'
  await leaveNote('acc-2', { text: 'Stores promised PP by 16:00.', now: new Date(NOW.getTime() + 2000) });
  const draft = 'Morning shift: 0 raised, 0 fixed, 1 still open.\n- Note: Stores promised PP by 16:00.\n- Note: Bags last till 22:00.';
  const result = await leaveNote('acc-1', { text: draft, drafted: true, now: new Date(NOW.getTime() + 3000) });
  assert.equal(result.replaced, 2);
  const left = (await getNotes(getShiftAt(NOW).key)).map((n) => `${n.accountId}:${n.drafted ? 'draft' : n.text}`);
  assert.deepEqual(left, ['acc-1:Call Ahmad about TC-3.', 'acc-2:Stores promised PP by 16:00.', 'acc-1:draft']);
  // A second draft replaces the first.
  await leaveNote('acc-1', { text: `${draft}\n- Note: Call Ahmad about TC-3.`, drafted: true, now: new Date(NOW.getTime() + 4000) });
  const after = (await getNotes(getShiftAt(NOW).key)).map((n) => `${n.accountId}:${n.drafted ? 'draft' : n.text}`);
  assert.deepEqual(after, ['acc-2:Stores promised PP by 16:00.', 'acc-1:draft']);
});

test('sign-off history: one entry per sign-off and give-back, never changed (#124)', async () => {
  const shift = getPreviousShift(NOW);
  store.set(`brief:PLANT:${shift.key}`, { shift: { key: shift.key, label: 'Night shift' }, open: [], mustKnow: [{ key: 'PLANT-1', summary: 'Oil leak', category: 'safety' }], carryOvers: [], newThisShift: [], resolvedThisShift: [], counts: {} });
  await takeTurn('acc-1', { shiftKey: shift.key, via: 'agent', now: NOW });
  await takeTurn('acc-2', { shiftKey: shift.key, now: NOW }); // already taken: no new entry
  await giveBackTurn('acc-1', { shiftKey: shift.key, now: new Date(NOW.getTime() + 60000) });
  const log = await getSignoffs({ since: new Date(NOW.getTime() - 3600000) });
  assert.deepEqual(log.map((e) => `${e.event}:${e.accountId}:${e.via}`), ['given back:acc-1:board', 'signed:acc-1:agent']);
  assert.deepEqual(log[1].confirmed.map((i) => i.key), ['PLANT-1']);
});

test('admin-only resolvers refuse a person who is not a Jira admin (#143)', async () => {
  jira = plantJira({ admin: false });
  const context = { accountId: 'acc-2' };
  for (const name of ['saveSettings', 'signoffs', 'setupStatus', 'demoSetup']) {
    await assert.rejects(resolvers[name]({ payload: { step: 'finish', aiDailyLimit: 500 }, context }), /Only a Jira admin/, name);
  }
  // And nobody without access to the project can write anything.
  jira = plantJira({ browse: false });
  for (const name of ['leaveNote', 'markRead', 'acknowledge', 'giveBackTurn', 'regenerate', 'createItem']) {
    await assert.rejects(resolvers[name]({ payload: { text: 'x', issueKey: 'PLANT-1', read: true }, context }), /access/, name);
  }
});

// ── New issues that Jira's search doesn't show yet (#181) ──
const rawIssue = (id, labels, { done = false, opened = '2026-12-01T00:00:00Z', summary = `Issue ${id}` } = {}) => ({
  id: String(id),
  key: `PLANT-${id}`,
  fields: { summary, labels, status: { name: 'x', statusCategory: { key: done ? 'done' : 'new' } }, created: opened, updated: new Date().toISOString() },
  ...(done ? { properties: { vicis: { openedAt: opened, resolvedAt: opened } } } : {}),
});
const laggingJira = (created, searched = []) => (call) => {
  if (call.path === '/rest/api/3/search/jql') return { body: { issues: call.body.jql.includes('labels in') ? [] : searched } };
  if (call.path === '/rest/api/3/issue/bulkfetch') return { body: { issues: created.filter((i) => call.body.issueIdsOrKeys.includes(i.id)) } };
  return plantJira()(call);
};

test('demo setup puts the made-up photos on the oil leak and Moulder-07, and only there (#199)', async () => {
  const shift = getPreviousShift(new Date());
  const story = demoStory(shift);
  const withPhoto = story.map((item, i) => (item.photos?.length ? i : -1)).filter((i) => i >= 0);
  assert.equal(withPhoto.length, 2, 'two items with photos');
  assert.match(story[withPhoto[1]].summary, /oil leak/i);
  assert.match(story[withPhoto[0]].summary, /Moulder-07 overheating/);
  assert.equal(withPhoto.reduce((s, i) => s + story[i].photos.length, 0), 6, 'six photos, so the board shows +N more');
  let n = 0;
  jira = (call) => {
    if (call.path === '/rest/api/3/issue' && call.method === 'POST') return { status: 201, body: { key: `PLANT-${++n}`, id: String(n) } };
    if (call.path.endsWith('/transitions')) return { body: { transitions: [{ id: '31', to: { statusCategory: { key: 'done' } } }] } };
    return { status: 200, body: {} };
  };
  calls.length = 0;
  await setupIssue(shift.key, withPhoto[1]);
  const uploads = calls.filter((c) => c.path.endsWith('/attachments'));
  assert.equal(uploads.length, 3, 'three photos');
  const files = uploads.map((u) => u.body.get('file'));
  assert.ok(files.every((f) => f.type === 'image/jpeg' && f.size > 10000), 'the pictures themselves are sent');
  assert.equal(files.at(-1).name, 'oil-leak-conveyor-2-demo.jpg', 'the wide shot last, so it is newest and leads');
  assert.ok(calls.findIndex((c) => c.path.startsWith('/rest/api/2/issue/')) > calls.findLastIndex((c) => c.path.endsWith('/attachments')), 'shown in the report once they are all there');
  calls.length = 0;
  await setupIssue(shift.key, story.findIndex((item) => !item.photos));
  assert.equal(calls.filter((c) => c.path.endsWith('/attachments')).length, 0, 'other items get none');
});

test('demo setup: the board has the whole story even when the search finds nothing yet (#181)', async () => {
  const now = new Date();
  const open = rawIssue(101, ['breakdown', 'machine-moulder-07', 'vicis-seed'], { summary: 'Moulder-07 overheating, barrel zone 3 alarm', opened: new Date(getPreviousShift(now).end - 3600000).toISOString() });
  const fixed = rawIssue(102, ['breakdown', 'machine-moulder-07', 'vicis-seed'], { summary: 'Moulder-07 temperature alarm', done: true, opened: new Date(now - 40 * 86400000).toISOString() });
  const deleted = rawIssue(99, ['safety', 'vicis-seed']); // from an earlier story; the search still shows it
  jira = laggingJira([open, fixed], [deleted]);
  const context = { accountId: 'acc-1' };
  const payload = { step: 'finish', shiftKey: getPreviousShift(now).key, issueIds: ['101', '102', 'x', null] };
  const { brief } = await resolvers.demoSetup({ payload, context });
  assert.deepEqual(brief.open.map((i) => i.key), ['PLANT-101']);
  assert.equal(brief.open[0].seenBefore.last.key, 'PLANT-102', 'and plant memory finds the earlier fix');
  // The live view right after it, too.
  const { current } = await resolvers.currentShift({ payload: undefined, context });
  assert.deepEqual(current.open.map((i) => i.key), ['PLANT-101']);
});

test('the saved Confluence page has the notes left for the next shift, after Must know (#182)', async () => {
  const pages = [];
  wiki = ({ path, method, body }) => {
    if (path.startsWith('/wiki/api/v2/spaces?')) return { body: { results: [{ id: '5' }] } };
    if (method === 'GET') return { body: { results: [] } };
    pages.push(body.body.value);
    return { body: { _links: { base: 'https://x/wiki', webui: '/p' } } };
  };
  const shift = getPreviousShift(NOW);
  await setNotes(shift.key, [{ text: 'Chase stores for the PP top-up.', by: 'Siti Rahman', at: NOW.toISOString(), issueKey: null }]);
  await generateHandover(shift, { now: NOW });
  assert.equal(pages.length, 1);
  assert.match(pages[0], /Must know[^]*From the outgoing supervisor[^]*Chase stores for the PP top-up\.[^]*Siti Rahman/);
});

test('with no Confluence space the handover still builds, just without a saved page (#147)', async () => {
  const writes = [];
  wiki = ({ path, method }) => {
    if (method !== 'GET') writes.push(path);
    if (path.startsWith('/wiki/api/v2/spaces?')) return { body: { results: [] } };
    return { status: 404 };
  };
  const shift = getPreviousShift(NOW);
  const brief = await generateHandover(shift, { now: NOW });
  assert.ok(brief.shift, 'the handover is built');
  assert.equal(brief.confluenceUrl ?? null, null, 'and has no page link');
  assert.deepEqual(writes, [], 'nothing is written to Confluence');
});

test('new issues are read by ID for a day, once each, and only from this plant (#181)', async () => {
  const now = new Date();
  await rememberNew([1, 2], { now });
  const moved = { ...rawIssue(2, []), key: 'OTHER-5' };
  jira = laggingJira([rawIssue(1, ['safety'], { summary: 'New title' }), moved], [rawIssue(1, ['safety'], { summary: 'Old title' }), rawIssue(3, [])]);
  const shift = getShiftAt(now);
  const brief = await previewHandover(shift, { now });
  assert.deepEqual(brief.open.map((i) => [i.key, i.summary]).sort(), [['PLANT-1', 'New title'], ['PLANT-3', 'Issue 3']]);
  calls.length = 0;
  await previewHandover(shift, { now: new Date(now.getTime() + 25 * 3600000) });
  assert.equal(calls.filter((c) => c.path.endsWith('/bulkfetch')).length, 0);
});

test('new issues are found by key and in past fixes while the search is behind (#183)', async () => {
  const now = new Date();
  const ago = (days) => new Date(now - days * 86400000).toISOString();
  const open = rawIssue(1, ['breakdown', 'machine-moulder-07', 'vicis-seed'], { summary: 'Moulder-07 overheating, barrel zone 3 alarm', opened: ago(0.1) });
  const fixed = rawIssue(2, ['breakdown', 'machine-moulder-07', 'vicis-seed'], { summary: 'Moulder-07 temperature alarm', done: true, opened: ago(40) });
  const deleted = [];
  const lagging = laggingJira([open, fixed]);
  jira = (call) => {
    const key = call.path.match(/^\/rest\/api\/3\/issue\/(PLANT-\d+)(\?|$)/)?.[1];
    if (call.method === 'DELETE') return deleted.push(key), { status: key === 'PLANT-2' ? 404 : 204 };
    if (key) return key === 'PLANT-1' ? { body: open } : { status: 404 };
    if (/component/.test(call.path)) return { body: [] };
    return lagging(call);
  };
  await rememberNew([1, 2], { story: true, now });
  // "Happened before?" on the issue.
  const glance = await issueMemory('PLANT-1');
  assert.equal(glance.inPlant, true);
  assert.equal(glance.memory.last.key, 'PLANT-2');
  // What Ask Vicis and other agents get.
  const { history } = await lineHistory({ machine: 'moulder-07' });
  assert.deepEqual(history.map((i) => i.key), ['PLANT-1', 'PLANT-2']);
  // A workflow check reads the issue itself.
  assert.equal((await checkFixRequired({ issue: { key: 'PLANT-1' } })).result, false, 'no fix comment yet');
  // Reset demo story deletes them too, and one that is already gone doesn't stop it.
  const { removed } = await setupProject('acc-1');
  assert.deepEqual(deleted, ['PLANT-1', 'PLANT-2']);
  assert.equal(removed, 2);
});

test('Reset demo story finds its issues days later, even when the search misses them (#185)', async () => {
  await rememberNew([1, 2], { story: true });
  for (const k of [...store.keys()].filter((k) => k.startsWith('new:'))) store.delete(k); // kept for a day only
  const story = [rawIssue(1, ['safety', 'vicis-seed']), rawIssue(2, ['safety'])]; // the second one lost its demo label
  const deleted = [];
  jira = (call) => {
    if (call.method === 'DELETE') return deleted.push(call.path.split('/').pop()), { status: 204 };
    return /component/.test(call.path) ? { body: [] } : laggingJira(story)(call);
  };
  assert.equal((await demoStatus()).seedCount, 1, 'so the Reset button shows');
  await setupProject('acc-1');
  assert.deepEqual(deleted, ['PLANT-1'], 'and never deletes an issue without the demo label');
});

test('on a busy day the newest issues are the ones read by ID (#181)', async () => {
  const now = new Date();
  for (let i = 1; i <= 60; i += 1) await rememberNew([i], { now: new Date(now.getTime() - (60 - i) * 60000) });
  jira = laggingJira([], []);
  await previewHandover(getShiftAt(now), { now });
  const asked = calls.find((c) => c.path.endsWith('/bulkfetch')).body.issueIdsOrKeys;
  assert.equal(asked.length, 50);
  assert.equal(asked[0], '60');
  assert.ok(!asked.includes('10'));
});

// ── Very busy plants (#168) and storage reads (#170) ──
const { SEARCH_MAX } = await import('../src/services/handover.js');

/** A Jira with `total` open issues, served in pages of 100; the last one is a safety issue. */
const busyJira = (total, { count = total } = {}) => (call) => {
  if (call.path === '/rest/api/3/search/approximate-count') return count === null ? { status: 500 } : { body: { count } };
  if (call.path !== '/rest/api/3/search/jql' || call.body.jql.includes('labels in')) return plantJira()(call);
  const from = Number(call.body.nextPageToken ?? 0);
  const issues = Array.from({ length: Math.min(100, total - from) }, (_, i) => {
    const n = from + i + 1;
    return {
      key: `PLANT-${n}`,
      fields: {
        summary: `Item ${n}`,
        status: { name: 'To Do', statusCategory: { key: 'new' } },
        labels: n === total ? ['safety'] : [],
        created: '2026-12-01T00:00:00Z',
        updated: '2026-12-07T00:00:00Z',
      },
    };
  });
  return { body: { issues, ...(from + 100 < total ? { nextPageToken: String(from + 100) } : {}) } };
};
const searchesFor = () => calls.filter((c) => c.path === '/rest/api/3/search/jql' && !c.body.jql.includes('labels in')).length;

test('a small plant: no notice, one search, no count (#168)', async () => {
  jira = busyJira(20);
  const { current } = await resolvers.currentShift({ context: { accountId: 'acc-1' } });
  assert.equal(current.limitNote, undefined);
  assert.equal(current.open.length, 20);
  assert.match(current.open[0].url, /^https:\/\/plant\.example\/browse\/PLANT-\d+$/);
  assert.equal(searchesFor(), 1);
  assert.equal(calls.filter((c) => c.path.includes('approximate-count')).length, 0);
});

test('past 300 items: all are ranked, 300 are carried, and the handover says how many are not (#168)', async () => {
  jira = busyJira(450);
  const { current } = await resolvers.currentShift({ context: { accountId: 'acc-1' } });
  assert.equal(current.mustKnow[0].key, 'PLANT-450', 'a safety item past 300 still comes first');
  assert.equal(current.open.length, 300);
  assert.equal(current.counts.open, 450);
  assert.equal(current.limitNote, '150 more open items are not in this handover. Every Must know item is.');
});

test('past the search limit: it stops there and points to Jira for the rest (#168)', async () => {
  jira = busyJira(1300);
  const { current } = await resolvers.currentShift({ context: { accountId: 'acc-1' } });
  assert.equal(searchesFor(), SEARCH_MAX / 100);
  assert.match(current.limitNote, /^1000 more open items are not in this handover\. Vicis Works reads the 1,000 latest/);
  // Jira can't count: still says something is missing.
  jira = busyJira(1300, { count: null });
  const again = await resolvers.currentShift({ context: { accountId: 'acc-1' } });
  assert.match(again.current.limitNote, /^Some open items are not in this handover/);
});

test('past the search limit, an old open safety item still comes first, by label or by issue type', async () => {
  const old = (key, fields) => ({ key, fields: { summary: key, status: { name: 'To Do', statusCategory: { key: 'new' } }, labels: [], created: '2026-06-01T00:00:00Z', updated: '2026-06-01T00:00:00Z', ...fields } });
  const latest = busyJira(1300);
  jira = (call) => {
    if (call.path === '/rest/api/3/project/PLANT') return { body: { id: '10001', key: 'PLANT', issueTypes: [{ name: 'Task' }, { name: 'Safety' }] } };
    const jql = call.path === '/rest/api/3/search/jql' ? call.body.jql : '';
    if (jql.includes('statusCategory != Done AND labels in ("safety", "line-down")')) return { body: { issues: [old('PLANT-9001', { labels: ['safety'] })] } };
    if (jql.includes('issuetype in ("Safety")')) return { body: { issues: [old('PLANT-9002', { issuetype: { name: 'Safety' } }), old('PLANT-9001', { labels: ['safety'] })] } };
    return latest(call);
  };
  const { current } = await resolvers.currentShift({ context: { accountId: 'acc-1' } });
  assert.deepEqual(current.mustKnow.slice(0, 2).map((i) => i.key).sort(), ['PLANT-9001', 'PLANT-9002']);
  assert.equal(current.open.filter((i) => i.key === 'PLANT-9001').length, 1, 'found twice, shown once');
});

test('scheduler: after publishing, later runs read the small mark, not the handover (#170)', async () => {
  wiki = savingWiki; // published only when the page is saved (#259)
  const soon = new Date(getPreviousShift(NOW).end.getTime() + 10 * 60 * 1000);
  const shift = getPreviousShift(soon);
  assert.equal((await runScheduledHandover(soon)).generated, shift.key);
  assert.ok(store.get(`published:PLANT:${shift.key}`));
  store.delete(`brief:PLANT:${shift.key}`); // if it were read, the handover would be built again
  calls.length = 0;
  assert.deepEqual(await runScheduledHandover(soon), { skipped: 'already generated', shift: shift.key });
  assert.equal(calls.length, 0);
});

// ── Personal data report (#176) ──
const { runPrivacyReport, rememberPeople } = await import('../src/services/privacy.js');
const { getBrief: readBrief, saveBrief, addSignoff, addReads } = await import('../src/services/store.js');
const { previewHandover, generateHandover } = await import('../src/services/handover.js');
const WEEK = 7 * 24 * 60 * 60 * 1000;

const item = (key, extra = {}) => ({ key, summary: key, category: 'breakdown', assignee: null, lastCommentBy: null, photos: [], ...extra });
const smallBrief = (key, open) => ({
  generatedAt: NOW.toISOString(), shift: { key, label: key }, open, mustKnow: open.slice(0, 1), carryOvers: [], newThisShift: [], resolvedThisShift: [], gaps: [], counts: {},
});

test('privacy: nobody stored means no report', async () => {
  report = async () => assert.fail('should not report');
  assert.deepEqual(await runPrivacyReport(NOW), { skipped: 'nobody stored' });
});

test('privacy: every way of storing a person puts them on the list, with the oldest date', async () => {
  jira = plantJira();
  await addReads('s1', 'acc-read', ['PLANT-1']);
  await addNote('s1', { text: 'x', by: 'Siti', accountId: 'acc-note', at: '2026-12-01T00:00:00Z' });
  await addNote('s2', { text: 'y', by: 'Siti', accountId: 'acc-note', at: '2026-12-05T00:00:00Z' });
  await addNote('s2', { text: 'demo', by: 'Raj', accountId: null }); // the demo story's made-up person
  await addSignoff({ event: 'signed', accountId: 'acc-sign', displayName: 'Siti', at: NOW.toISOString() });
  await saveBrief(smallBrief('s1', [item('PLANT-1', { assignee: 'Mei' })]), { 'acc-owner': 'Mei' });
  let sent;
  report = async (people) => ((sent = people), []);
  assert.deepEqual(await runPrivacyReport(NOW), { reported: 4, closed: 0, updated: 0 });
  assert.deepEqual(sent.map((p) => p.accountId).sort(), ['acc-note', 'acc-owner', 'acc-read', 'acc-sign']);
  assert.equal(sent.find((p) => p.accountId === 'acc-note').updatedAt, '2026-12-01T00:00:00Z');
});

test('privacy: one report a week, not one an hour', async () => {
  await rememberPeople(['acc-1']);
  let reports = 0;
  report = async () => ((reports += 1), []);
  await runPrivacyReport(NOW);
  assert.deepEqual(await runPrivacyReport(new Date(NOW.getTime() + 60 * 60 * 1000)), { skipped: 'not due' });
  await runPrivacyReport(new Date(NOW.getTime() + WEEK));
  assert.equal(reports, 2);
});

test('privacy: a closed account is erased everywhere, and the records stay', async () => {
  const at = NOW.toISOString();
  const who = { accountId: 'acc-x', displayName: 'Dan Lim', at };
  await addNote('s1', { text: 'Keep it at 80%', by: 'Dan Lim', accountId: 'acc-x', at });
  await addNote('s1', { text: 'Mine', by: 'Siti', accountId: 'acc-1', at });
  store.set('notes:PLANT:s0', [{ text: 'old', by: 'Dan Lim', accountId: 'acc-x' }]);
  store.set('ack:PLANT:s1', who);
  store.set('ack:MILL:s9', who); // a project the plant used before
  await addSignoff({ event: 'signed', shift: 'Night', ...who, confirmed: [{ key: 'PLANT-1' }] });
  await addReads('s1', 'acc-x', ['PLANT-1']);
  await addReads('s1', 'acc-1', ['PLANT-1']);
  store.set('lang:acc-x', 'Malay');
  const open = [item('PLANT-1', {
    assignee: 'Dan Lim', lastCommentBy: 'Siti', photos: [{ id: '1', name: 'leak.jpg', by: 'Dan Lim' }], seenBefore: { count: 1, last: { key: 'PLANT-0', by: 'Dan Lim', fix: 'TC-3' } },
  })];
  await saveBrief(smallBrief('s1', open), { 'acc-x': 'Dan Lim', 'acc-1': 'Siti' });
  report = async () => [{ accountId: 'acc-x', status: 'closed' }];
  assert.deepEqual(await runPrivacyReport(NOW), { reported: 2, closed: 1, updated: 0, done: true });

  const left = JSON.stringify([...store.entries()]);
  assert.equal(left.includes('acc-x'), false);
  assert.equal(left.includes('Dan Lim'), false);
  const brief = await readBrief('s1');
  assert.equal(brief.acknowledgement.displayName, 'Former user');
  assert.equal(brief.open[0].lastCommentBy, 'Siti');
  assert.equal(brief.open[0].seenBefore.last.fix, 'TC-3');
  assert.deepEqual(brief.notes.map((n) => n.by).sort(), ['Former user', 'Siti']);
  const [signed] = await getSignoffs({ since: new Date(0) });
  assert.deepEqual([signed.displayName, signed.confirmed[0].key], ['Former user', 'PLANT-1']);
  assert.ok(store.has('reads:PLANT:s1:acc-1'));
});

test('privacy: a changed name is updated, and reported with its new date', async () => {
  jira = plantJira(); // Jira now says Siti Rahman
  await addNote('s1', { text: 'x', by: 'Siti Ali', accountId: 'acc-1', at: '2026-12-01T00:00:00Z' });
  await saveBrief(smallBrief('s1', [item('PLANT-1', { assignee: 'Siti Ali' })]), { 'acc-1': 'Siti Ali' });
  report = async () => [{ accountId: 'acc-1', status: 'updated' }];
  assert.equal((await runPrivacyReport(NOW)).updated, 1);
  const brief = await readBrief('s1');
  assert.equal(brief.notes[0].by, 'Siti Rahman');
  assert.equal(brief.open[0].assignee, 'Siti Rahman');
  assert.ok(store.get('person:acc-1').at > '2026-12-01T00:00:00Z');
});

test('privacy: if Jira cannot give the new name, nothing is lost and it is asked again', async () => {
  jira = () => ({ status: 503 });
  await addNote('s1', { text: 'x', by: 'Siti Ali', accountId: 'acc-1', at: '2026-12-01T00:00:00Z' });
  report = async () => [{ accountId: 'acc-1', status: 'updated' }];
  await runPrivacyReport(NOW);
  assert.equal((await getNotes('s1'))[0].by, 'Siti Ali');
  assert.equal(store.get('person:acc-1').at, '2026-12-01T00:00:00Z');
});

test('privacy: when two people share a name, a rename never puts it on the wrong one', async () => {
  jira = plantJira();
  await saveBrief(smallBrief('s1', [item('PLANT-1', { assignee: 'Ali' })]), { 'acc-1': 'Ali', 'acc-2': 'Ali' });
  report = async () => [{ accountId: 'acc-1', status: 'updated' }];
  await runPrivacyReport(NOW);
  assert.equal((await readBrief('s1')).open[0].assignee, null);
});

test('privacy: a failed report waits, then tries again', async () => {
  await rememberPeople(['acc-1']);
  report = async () => Promise.reject({ status: 429, headers: { get: () => '7200' } });
  assert.deepEqual(await runPrivacyReport(NOW), { failed: true });
  assert.equal(store.get('privacy:next'), new Date(NOW.getTime() + 2 * 60 * 60 * 1000).toISOString());
  report = async () => [];
  assert.equal((await runPrivacyReport(new Date(NOW.getTime() + 2 * 60 * 60 * 1000))).reported, 1);
});

test('privacy: a big clean-up stops when its time is up and carries on next hour', async () => {
  for (let n = 0; n < 25; n += 1) await saveBrief(smallBrief(`s${n}`, [item('PLANT-1', { assignee: 'Dan Lim' })]), { 'acc-x': 'Dan Lim' });
  report = async () => [{ accountId: 'acc-x', status: 'closed' }];
  const realNow = Date.now;
  let clock = realNow();
  Date.now = () => (clock += 20_000); // every look at the clock: 20 seconds gone
  try {
    assert.equal((await runPrivacyReport(NOW)).done, false);
    assert.equal(JSON.stringify([...store.values()]).includes('Dan Lim'), true);
    report = async () => assert.fail('no new report while a clean-up is under way');
    let runs = 0;
    while (!(await runPrivacyReport(NOW)).done) assert.ok((runs += 1) < 20);
  } finally {
    Date.now = realNow;
  }
  assert.equal(JSON.stringify([...store.entries()]).match(/Dan Lim|acc-x/), null);
  assert.equal(store.has('privacy:job'), false);
});

test('privacy: a handover keeps account IDs in storage only, never for the board or agents', async () => {
  const user = (accountId, displayName, accountType = 'atlassian') => ({ accountId, displayName, accountType });
  const issue = {
    key: 'PLANT-1',
    fields: {
      summary: 'Leak', labels: ['safety'], created: '2026-12-07T20:00:00Z', updated: '2026-12-07T20:00:00Z', status: { name: 'Open', statusCategory: { key: 'new' } },
      assignee: user('acc-a', 'Mei'),
      comment: { comments: [{ body: 'Taped off', author: user('acc-bot', 'Some app', 'app'), created: '2026-12-07T21:00:00Z' }] },
      attachment: [{ id: '5', mimeType: 'image/png', filename: 'a.png', author: user('acc-p', 'Raj K') }, { id: '6', mimeType: 'image/png', filename: 'b.png', author: user('acc-gone', 'Former user') }],
    },
  };
  const base = plantJira();
  jira = (call) => (call.path.includes('/search') ? { body: { issues: [issue], isLast: true } } : base(call));
  const shift = getPreviousShift(NOW);
  assert.equal(JSON.stringify(await previewHandover(shift, { now: NOW })).includes('acc-'), false);
  const brief = await generateHandover(shift, { now: NOW, publish: false });
  assert.equal(brief.open[0].assignee, 'Mei');
  assert.equal(JSON.stringify(brief).includes('acc-'), false);
  assert.deepEqual(store.get(`brief:PLANT:${shift.key}`).people, { 'acc-a': 'Mei', 'acc-p': 'Raj K' });
  assert.deepEqual([...store.keys()].filter((k) => k.startsWith('person:')).sort(), ['person:acc-a', 'person:acc-p']);
});

test('privacy: the Confluence installation never reports', async () => {
  const { privacyHandler } = await import('../src/index.js');
  await rememberPeople(['acc-1']);
  report = async () => assert.fail('should not report');
  assert.match((await privacyHandler({}, { installContext: 'ari:cloud:confluence::site/abc' })).body, /confluence installation/);
});

test('privacy: people stored before the report existed are found once', async () => {
  store.set('note:PLANT:s1:x', { text: 'x', by: 'A', accountId: 'acc-n', at: '2026-11-01T00:00:00Z' });
  store.set('notes:PLANT:s0', [{ text: 'x', by: 'A', accountId: 'acc-n', at: '2026-10-01T00:00:00Z' }, { text: 'demo', accountId: null }]);
  store.set('reads:PLANT:s1:557058:abc-1', ['PLANT-1']);
  store.set('lang:acc-l', 'Malay');
  let sent;
  report = async (people) => ((sent = people), []);
  await runPrivacyReport(NOW);
  assert.deepEqual(sent.map((p) => p.accountId).sort(), ['557058:abc-1', 'acc-l', 'acc-n']);
  assert.equal(sent.find((p) => p.accountId === 'acc-n').updatedAt, '2026-10-01T00:00:00Z');
});

// ── Removing your own note (#172) and quiet plants (#173) ──
test('removeNote: only your own, and not after the next supervisor has signed (#172)', async () => {
  const context = { accountId: 'acc-1' };
  const shift = noteShift(new Date());
  await addNote(shift.key, { text: 'Mine', accountId: 'acc-1', at: '2026-12-08T01:00:00.000Z' });
  await addNote(shift.key, { text: 'Theirs', accountId: 'acc-2', at: '2026-12-08T02:00:00.000Z' });
  await assert.rejects(resolvers.removeNote({ payload: { at: '2026-12-08T02:00:00.000Z' }, context }), /can't be removed/);
  await assert.rejects(resolvers.removeNote({ payload: {}, context }), /can't be removed/);

  store.set(`ack:PLANT:${shift.key}`, { accountId: 'acc-3' });
  await assert.rejects(resolvers.removeNote({ payload: { at: '2026-12-08T01:00:00.000Z' }, context }), /has signed/);
  assert.equal((await getNotes(shift.key)).length, 2, 'nothing removed yet');

  store.delete(`ack:PLANT:${shift.key}`);
  const { myNotes } = await resolvers.removeNote({ payload: { at: '2026-12-08T01:00:00.000Z' }, context });
  assert.deepEqual(myNotes.map((n) => n.text), ['Theirs']);
});

test('removeNote is refused without access to the plant project (#172)', async () => {
  jira = plantJira({ browse: false });
  await assert.rejects(resolvers.removeNote({ payload: { at: 'x' }, context: { accountId: 'acc-1' } }), /access/);
});

test('an empty handover says whether the project was ever used (#173)', async () => {
  const context = { accountId: 'acc-1' };
  const board = async (count) => {
    const shift = getPreviousShift(new Date());
    store.set(`brief:PLANT:${shift.key}`, { ...emptyBrief(shift, new Date().toISOString()), open: [], resolvedThisShift: [], newThisShift: [] });
    jira = (call) =>
      call.path !== '/rest/api/3/search/approximate-count' ? plantJira()(call)
      : call.body.jql.includes('labels') ? { body: { count: 0 } }
      : count === null ? { status: 500 } : { body: { count } };
    return (await resolvers.getBoard({ context })).setup.used;
  };
  assert.equal(await board(0), false, 'brand new: offer the demo');
  assert.equal(await board(7), true, 'in use: a quiet shift');
  assert.equal(await board(null), null, 'unknown: never hide the board');
});
