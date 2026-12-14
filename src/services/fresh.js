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

/** Remember issues just created. `story`: they are a whole demo story, replacing any earlier one. */
export async function rememberNew(ids, { story = false, now = new Date() } = {}) {
  const clean = (Array.isArray(ids) ? ids : []).map(Number).filter((id) => Number.isSafeInteger(id) && id > 0).slice(0, MAX_IDS);
  if (!clean.length) return;
  await kvs.set(`${prefix()}${newestFirst(now)}:${clean[0]}`, { at: now.toISOString(), ids: clean, story }, { ttl: { value: 1, unit: 'DAYS' } });
}

/**
 * { issues, skip }: the remembered issues as Jira has them now, and which search results to leave
 * out: their possibly outdated copies, and issues of an earlier demo story that were deleted.
 */
export async function newIssues(fields, now = new Date()) {
  const none = { issues: [], skip: () => false };
  try {
    const { results } = await kvs.query().where('key', WhereConditions.beginsWith(prefix())).limit(50).getMany();
    const recent = results
      .map((r) => r.value)
      .filter((v) => now.getTime() - new Date(v.at).getTime() < KEEP_MS)
      .sort((a, b) => b.at.localeCompare(a.at));
    if (!recent.length) return none;
    const ids = [...new Set(recent.flatMap((v) => v.ids))].slice(0, MAX_IDS);
    const res = await api.asApp().requestJira(route`/rest/api/3/issue/bulkfetch`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ issueIdsOrKeys: ids.map(String), fields, properties: ['vicis'] }),
    });
    if (!res.ok) throw new Error(`Reading new issues failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
    // Only this plant's: an issue can be moved to another project after it was created.
    const issues = ((await res.json()).issues ?? []).filter((i) => i.key.startsWith(`${CONFIG.projectKey}-`));
    const read = new Set(issues.map((i) => String(i.id)));
    const story = recent.find((v) => v.story);
    const skip = (raw) =>
      read.has(String(raw.id)) || (!!story && !!raw.fields?.labels?.includes(SEED_LABEL) && !story.ids.includes(Number(raw.id)));
    return { issues, skip };
  } catch (err) {
    console.warn('New issues could not be read by ID, using the search only', err);
    return none;
  }
}
