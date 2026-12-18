// Issues Vicis Works created a moment ago (#181). Jira's search can miss a new issue for minutes,
// and in a new project it can find it once and miss it the next time. So for a day the app reads
// the issues it created by ID, which is always up to date, and adds them to what the search found.
import apiModule, { route } from '@forge/api';
import { kvs, WhereConditions } from '@forge/kvs';
import { CONFIG } from '../lib/config.js';
import { SEED_LABEL } from '../lib/demoStory.js';

// CommonJS interop: see src/resolvers/index.js.
const api = apiModule.default ?? apiModule;

const KEEP_MS = 24 * 60 * 60 * 1000;
const MAX_IDS = 100; // what one bulk read takes
const prefix = () => `new:${CONFIG.projectKey}:`;
// Keys are read in A to Z order, so counting down puts the newest first.
const newestFirst = (now) => String(1e13 - now.getTime()).padStart(13, '0');

// The demo story's issues, kept until the next reset, so a reset always finds them (#185).
const storyKey = () => `demoStory:${CONFIG.projectKey}`;

/** Issues by ID, only this plant's: an issue can be moved to another project after it was created. */
async function readByIds(ids, fields) {
  const issues = [];
  for (let i = 0; i < ids.length; i += MAX_IDS) {
    const res = await api.asApp().requestJira(route`/rest/api/3/issue/bulkfetch`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ issueIdsOrKeys: ids.slice(i, i + MAX_IDS).map(String), fields, properties: ['vicis'] }),
    });
    if (!res.ok) throw new Error(`Reading new issues failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
    issues.push(...((await res.json()).issues ?? []));
  }
  return issues.filter((i) => i.key.startsWith(`${CONFIG.projectKey}-`));
}

/** Remember issues just created. `story`: they are a whole demo story, replacing any earlier one. */
export async function rememberNew(ids, { story = false, now = new Date() } = {}) {
  const clean = (Array.isArray(ids) ? ids : []).map(Number).filter((id) => Number.isSafeInteger(id) && id > 0).slice(0, MAX_IDS);
  if (!clean.length) return;
  if (story) await kvs.set(storyKey(), { ids: clean });
  await kvs.set(`${prefix()}${newestFirst(now)}:${clean[0]}`, { at: now.toISOString(), ids: clean, story }, { ttl: { value: 1, unit: 'DAYS' } });
}

/**
 * { issues, skip }: the remembered issues as Jira has them now, and which search results to leave
 * out: their possibly outdated copies, and issues of an earlier demo story that were deleted.
 * Throws when Jira can't read them: the search alone may be missing a hazard (#262).
 */
export async function newIssues(fields, now = new Date()) {
  const none = { issues: [], skip: () => false };
  const { results } = await kvs.query().where('key', WhereConditions.beginsWith(prefix())).limit(50).getMany();
  const recent = results
    .map((r) => r.value)
    .filter((v) => now.getTime() - new Date(v.at).getTime() < KEEP_MS)
    .sort((a, b) => b.at.localeCompare(a.at));
  if (!recent.length) return none;
  const ids = [...new Set(recent.flatMap((v) => v.ids))].slice(0, MAX_IDS);
  const issues = await readByIds(ids, fields);
  const read = new Set(issues.map((i) => String(i.id)));
  const story = recent.find((v) => v.story);
  // Jira numbers issues upwards, so an earlier story's are below this one's. A copy someone makes of a
  // demo issue has its label too, but a higher number: that one shows (#262).
  const firstOfStory = story ? Math.min(...story.ids) : 0;
  const skip = (raw) => read.has(String(raw.id)) || (!!raw.fields?.labels?.includes(SEED_LABEL) && Number(raw.id) < firstOfStory);
  return { issues, skip };
}

/** Keys of the demo issues still in Jira, from what the app remembers rather than a search. */
export async function demoIssueKeys() {
  const [kept, { results }] = await Promise.all([
    kvs.get(storyKey()),
    kvs.query().where('key', WhereConditions.beginsWith(prefix())).limit(50).getMany(),
  ]);
  const ids = [...new Set([...(kept?.ids ?? []), ...results.flatMap((r) => r.value.ids)])];
  if (!ids.length) return [];
  return (await readByIds(ids, ['labels'])).filter((i) => i.fields?.labels?.includes(SEED_LABEL)).map((i) => i.key);
}
