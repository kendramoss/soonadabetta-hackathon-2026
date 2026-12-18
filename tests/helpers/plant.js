// A made-up plant for the trust tests: Forge storage, Jira and Confluence in memory, and a clock the
// test sets. Jira answers searches from `issues`, so a test changes an issue the way a person would.
import { mock } from 'node:test';

export const store = new Map();
/** beforeSet/afterSet/beforeDelete(key, value): let a test act, or fail, at one storage call. */
export const hooks = {};
export const reads = []; // keys read one by one
mock.module('@forge/kvs', {
  namedExports: {
    kvs: {
      get: async (k) => (reads.push(k), store.has(k) ? structuredClone(store.get(k)) : undefined),
      set: async (k, v, opts) => {
        // What Forge storage accepts as a key.
        if (!/^(?!\s+$)[a-zA-Z0-9:._\s\-#]+$/.test(k) || k.length > 500) throw new Error(`Bad storage key ${k}`);
        await hooks.beforeSet?.(k, v);
        if (opts?.keyPolicy === 'FAIL_IF_EXISTS' && store.has(k)) throw new Error('Key already exists');
        const previous = store.has(k) ? { key: k, value: structuredClone(store.get(k)) } : undefined;
        store.set(k, structuredClone(v));
        await hooks.afterSet?.(k, v);
        return opts?.returnValue === 'PREVIOUS' ? previous : undefined;
      },
      delete: async (k) => {
        await hooks.beforeDelete?.(k);
        store.delete(k);
      },
      query: () => {
        const q = { prefix: '', size: 10, from: 0 };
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
mock.module('@forge/llm', { namedExports: { list: async () => ({ models: [] }), chat: async () => ({}) } });

/** Turn these on to make Jira or Confluence misbehave. */
export const site = {};
export const issues = [];
export const pages = []; // Confluence pages
export const calls = [];
export const APP = { accountId: 'app-vicis', accountType: 'app', displayName: 'Vicis Works' };

export const issue = (n, summary, labels = [], created, { updated, done = null, comments = [], creator, ...fields } = {}) => ({
  id: String(1000 + n),
  key: `PLANT-${n}`,
  fields: {
    summary,
    labels,
    created,
    updated: updated ?? created,
    status: { name: done ? 'Done' : 'To Do', statusCategory: { key: done ? 'done' : 'new' } },
    resolutiondate: done,
    issuetype: { name: 'Task' },
    components: [{ name: 'Line 1' }],
    creator,
    comment: { comments },
    ...fields,
  },
});

function search(jql) {
  if (site.search) return { status: site.search };
  const open = (i) => i.fields.status.statusCategory.key !== 'done';
  let list = issues.filter((i) => !site.lag?.includes(i.key));
  const minutes = /updated >= -(\d+)m/.exec(jql)?.[1];
  if (/statusCategory = Done/.test(jql)) list = list.filter((i) => !open(i));
  if (minutes) {
    const labels = [...(/labels in \(([^)]*)\)/.exec(jql)?.[1] ?? '').matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    list = list.filter((i) => open(i) && (new Date(i.fields.updated).getTime() >= Date.now() - minutes * 60000 || i.fields.labels.some((l) => labels.includes(l))));
  }
  return { body: { issues: list } };
}

function jira(call) {
  const { path, method, body } = call;
  const special = site.jira?.(call);
  if (special) return special;
  if (path.startsWith('/rest/api/3/user?')) return { body: { displayName: site.names?.[path.split('=')[1]] ?? `User ${path.split('=')[1]}` } };
  if (path === '/rest/api/3/myself') return { body: APP };
  if (path === '/rest/api/3/project/PLANT') return site.project ? { status: site.project } : { body: { id: '10001', key: 'PLANT', issueTypes: [{ name: 'Task' }] } };
  if (path.endsWith('/permissions/check')) {
    const { accountId, projectPermissions } = body;
    const may = !site.outsiders?.includes(accountId);
    return {
      body: {
        globalPermissions: site.notAdmins?.includes(accountId) ? [] : ['ADMINISTER'],
        projectPermissions: (projectPermissions?.[0]?.permissions ?? []).map((permission) => ({ permission, projects: may ? projectPermissions[0].projects : [] })),
      },
    };
  }
  if (path.endsWith('/serverInfo')) return { body: { baseUrl: 'https://plant.example' } };
  if (path.endsWith('/issue/bulkfetch')) return site.bulk ? { status: site.bulk } : { body: { issues: issues.filter((i) => body.issueIdsOrKeys.includes(i.id)) } };
  if (path.endsWith('/search/jql')) return search(body.jql);
  if (path.endsWith('/approximate-count')) return { body: { count: issues.length } };
  if (method === 'POST' && path.endsWith('/comment')) return { status: 201, body: { id: '1' } };
  if (method === 'PUT') return { status: 204 };
  const key = /\/issue\/([A-Z]+-\d+)\?/.exec(path)?.[1];
  const found = issues.find((i) => i.key === (site.moved?.[key] ?? key));
  return found ? { body: found } : { status: 404 };
}

function wiki({ path, method, body }) {
  const special = site.confluence?.({ path, method });
  if (special) return special;
  if (site.wiki) return { status: site.wiki };
  if (site.lookup && path.startsWith('/wiki/api/v2/pages?')) return { status: site.lookup };
  if (path.startsWith('/wiki/api/v2/spaces?')) return { body: { results: [{ id: '5' }] } };
  const url = (p) => ({ ...p, _links: { base: 'https://x/wiki', webui: `/pages/${p.id}` } });
  if (method === 'GET') {
    const title = decodeURIComponent(/title=([^&]*)/.exec(path)[1]);
    return { body: { results: pages.filter((p) => p.title === title).map(url) } };
  }
  if (method === 'POST') {
    if (pages.some((p) => p.title === body.title)) return { status: 400, body: { message: 'A page with this title already exists' } };
    const page = { id: String(pages.length + 1), title: body.title, body: { storage: { value: body.body.value } }, createdAt: new Date().toISOString(), version: { number: 1 } };
    pages.push(page);
    return { body: url(page) };
  }
  const page = pages.find((p) => p.id === path.split('/').pop());
  Object.assign(page, { title: body.title, body: { storage: { value: body.body.value } }, version: body.version });
  return { body: url(page) };
}

const respond = ({ status = 200, body = {} }) => ({ ok: status < 300, status, json: async () => structuredClone(body), text: async () => JSON.stringify(body) });
const requester = () =>
  Object.fromEntries(
    Object.entries({ requestJira: jira, requestConfluence: wiki }).map(([name, answer]) => [
      name,
      async (path, opts = {}) => {
        const call = { path: String(path), method: opts.method ?? 'GET', body: typeof opts.body === 'string' ? JSON.parse(opts.body) : null };
        calls.push(call);
        return respond(await answer(call));
      },
    ]),
  );
export const privacy = { report: async () => [] };
mock.module('@forge/api', {
  defaultExport: { asApp: requester, asUser: requester },
  namedExports: {
    privacy: { reportPersonalData: (people) => privacy.report(people) },
    route: (strings, ...vals) => strings.reduce((s, str, i) => s + str + (i < vals.length ? encodeURIComponent(vals[i]) : ''), ''),
  },
});
export const board = {}; // the board's calls, by name
mock.module('@forge/resolver', {
  defaultExport: class {
    define(name, fn) {
      board[name] = (accountId, payload) => fn({ payload, context: { accountId } });
    }
    getDefinitions() {
      return {};
    }
  },
});

mock.timers.enable({ apis: ['Date'], now: 0 });
export const at = (iso) => (mock.timers.setTime(new Date(iso).getTime()), new Date(iso));
for (const level of ['log', 'warn', 'error']) console[level] = () => {};

export const index = await import('../../src/index.js');
export const S = await import('../../src/services/store.js');
export const H = await import('../../src/services/handover.js');
export const { getPreviousShift, getShiftByKey } = await import('../../src/lib/shifts.js');
export const { CONFIG } = await import('../../src/lib/config.js');
const { loadSettings } = await import('../../src/services/settings.js');

export const agent = (id) => ({ principal: { accountId: id } });
export const keys = (brief) => brief.mustKnow.map((i) => i.key);
export const comments = () => calls.filter((c) => c.method === 'POST' && c.path.endsWith('/comment'));
export const searches = () => calls.filter((c) => c.path.endsWith('/search/jql'));

/** A clean site at `iso`. The default shifts in Kuala Lumpur: B is 07:00–15:00Z, C 15:00–23:00Z. */
export async function fresh(iso = '2026-12-18T15:02:00Z') {
  for (const o of [site, hooks]) for (const k of Object.keys(o)) delete o[k];
  for (const list of [issues, pages, calls, reads]) list.length = 0;
  store.clear();
  privacy.report = async () => [];
  await loadSettings();
  return at(iso);
}
/** Tick every Must know item on the stored handover, then take the turn on the board. */
export async function readAndSign(id, shiftKey) {
  for (const issueKey of keys(await S.getBrief(shiftKey))) await board.markRead(id, { shiftKey, issueKey, read: true });
  return board.acknowledge(id, { shiftKey });
}
