import apiModule, { route } from '@forge/api';
import { CONFIG } from '../lib/config.js';
import { photoFiles } from '../lib/brief.js';
import { withPhotos } from '../lib/reportPhotos.js';
import { rememberNew } from './fresh.js';

// CommonJS interop: see src/resolvers/index.js.
const api = apiModule.default ?? apiModule;

export const ISSUE_FIELDS = [
  'summary',
  'description',
  'issuetype',
  'status',
  'priority',
  'components',
  'labels',
  'assignee',
  'created',
  'updated',
  'resolutiondate',
  'comment',
  // Photos on the issue (#169): listed on the board, loaded by the person's browser.
  'attachment',
];

/** Run a JQL search with the enhanced search API, following pagination. */
export async function searchIssues(jql, opts) {
  return (await searchPages(jql, opts)).issues;
}

/**
 * The same search, also saying whether Jira had more than `max`. `map` runs on each page as it
 * arrives, so a long search keeps the small mapped items in memory, not Jira's full answers.
 */
export async function searchPages(jql, { max = 300, map = (issue) => issue } = {}) {
  const issues = [];
  let nextPageToken;
  do {
    const res = await api.asApp().requestJira(route`/rest/api/3/search/jql`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jql,
        fields: ISSUE_FIELDS,
        properties: ['vicis'],
        maxResults: 100,
        ...(nextPageToken ? { nextPageToken } : {}),
      }),
    });
    if (!res.ok) {
      throw new Error(`Jira search failed (${res.status}): ${await res.text()}`);
    }
    const data = await res.json();
    issues.push(...(data.issues ?? []).map(map));
    nextPageToken = data.nextPageToken;
  } while (nextPageToken && issues.length < max);
  if (nextPageToken) console.warn(`Jira search stopped at ${issues.length} issues (limit ${max}): ${jql}`);
  return { issues, more: !!nextPageToken };
}

/** One issue by key, always up to date (a search can be minutes behind). Null when there is none. */
export async function readIssue(key) {
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/${key}?fields=${ISSUE_FIELDS.join(',')}&properties=vicis`, {
    headers: { Accept: 'application/json' },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Reading ${key} failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

/** About how many issues match (Jira's fast count), or null when Jira can't say. */
export async function countIssues(jql) {
  try {
    const res = await api.asApp().requestJira(route`/rest/api/3/search/approximate-count`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ jql }),
    });
    return res.ok ? (await res.json()).count ?? null : null;
  } catch (err) {
    console.warn('Counting issues failed', err);
    return null;
  }
}

/**
 * Base URL of the Jira site, for building issue links in briefs. Read on each call, never cached
 * in the module: one warm function container can serve more than one installation.
 */
export async function getSiteUrl() {
  try {
    const res = await api.asApp().requestJira(route`/rest/api/3/serverInfo`, {
      headers: { Accept: 'application/json' },
    });
    if (res.ok) return (await res.json()).baseUrl ?? '';
  } catch (err) {
    console.warn('Could not read site URL', err);
  }
  return '';
}

/**
 * Display name for an account, read as the app. (A user call would make Atlassian show an
 * "Allow access" screen before Take the turn works.)
 */
export async function getDisplayName(accountId) {
  if (!accountId) return null;
  try {
    const res = await api.asApp().requestJira(route`/rest/api/3/user?accountId=${accountId}`, {
      headers: { Accept: 'application/json' },
    });
    if (res.ok) return (await res.json()).displayName ?? null;
  } catch (err) {
    console.warn('Could not read current user', err);
  }
  return null;
}

/**
 * Show a report's photos in its description, as the app. Only for issues the app raised: nobody
 * else's text is changed. Never fails the report: the photos are attached either way.
 */
export async function showPhotos(issueKey) {
  if (!new RegExp(`^${CONFIG.projectKey}-\\d+$`).test(String(issueKey))) return false;
  const headers = { Accept: 'application/json', 'Content-Type': 'application/json' };
  try {
    const res = await api.asApp().requestJira(route`/rest/api/2/issue/${issueKey}?fields=description,attachment,creator`, { headers });
    if (!res.ok) throw new Error(`reading it answered ${res.status}`);
    const { fields } = await res.json();
    if (fields?.creator?.accountType !== 'app') return false;
    // Another app's issue is somebody else's text too (#256).
    const me = await api.asApp().requestJira(route`/rest/api/3/myself`, { headers });
    if (!me.ok) throw new Error(`asking which app this is answered ${me.status}`);
    if ((await me.json()).accountId !== fields.creator.accountId) return false;
    const description = withPhotos(fields.description, photoFiles(fields.attachment).map((a) => a.filename));
    if (!description) return false;
    const saved = await api.asApp().requestJira(route`/rest/api/2/issue/${issueKey}`, { method: 'PUT', headers, body: JSON.stringify({ fields: { description } }) });
    if (!saved.ok) throw new Error(`saving it answered ${saved.status}: ${(await saved.text()).slice(0, 200)}`);
    return true;
  } catch (err) {
    console.warn(`Photos not shown in the text of ${issueKey}`, err);
    return false;
  }
}

/** Add a plain-text comment to an issue, as the app. */
export async function addComment(issueKey, text) {
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ body: { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] } }),
  });
  if (!res.ok) throw new Error(`Comment on ${issueKey} failed (${res.status})`);
}

/**
 * The lines an item can be raised on: the ones in Plant settings, and any other line the project
 * already has in Jira, so a line nobody added to the settings can still be reported on (#225).
 */
export async function plantLines(asked) {
  if (CONFIG.lines.includes(String(asked ?? '').trim())) return CONFIG.lines;
  try {
    const res = await api.asApp().requestJira(route`/rest/api/3/project/${CONFIG.projectKey}/components`, { headers: { Accept: 'application/json' } });
    if (res.ok) return [...new Set([...CONFIG.lines, ...(await res.json()).map((c) => c.name)])];
  } catch (err) {
    console.warn('Reading the lines in Jira failed', err);
  }
  return CONFIG.lines;
}

/** Whether the plant's Jira project exists (the scheduler skips sites that haven't set it up). */
/** The names of the plant project's issue types. */
export async function issueTypeNames() {
  const res = await api.asApp().requestJira(route`/rest/api/3/project/${CONFIG.projectKey}`, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`Reading the issue types failed (${res.status})`);
  return ((await res.json()).issueTypes ?? []).map((t) => t.name).filter(Boolean);
}

export async function projectExists(projectKey) {
  const res = await api.asApp().requestJira(route`/rest/api/3/project/${projectKey}`, { headers: { Accept: 'application/json' } });
  return res.ok;
}

/**
 * Create a plant issue from a template, as the app. Tries the Task issue type and the template's
 * priority; a project without either gets its first standard issue type, or no priority.
 */
export async function createPlantIssue(fieldsFor) {
  const headers = { Accept: 'application/json', 'Content-Type': 'application/json' };
  const send = (opts) =>
    api.asApp().requestJira(route`/rest/api/3/issue`, { method: 'POST', headers, body: JSON.stringify({ fields: fieldsFor(opts) }) });
  let opts = { issueType: 'Task', withPriority: true };
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const res = await send(opts);
    if (res.ok) {
      const created = await res.json();
      await rememberNew([created.id]).catch((err) => console.warn('New issue not remembered', err));
      return created;
    }
    const text = await res.text();
    if (res.status !== 400) throw new Error(`Creating the issue failed (${res.status}): ${text.slice(0, 300)}`);
    if (/priority/i.test(text) && opts.withPriority) opts = { ...opts, withPriority: false };
    else if (/issuetype|issue type/i.test(text) && opts.issueType === 'Task') opts = { ...opts, issueType: await firstIssueType() };
    else throw new Error(`Creating the issue failed (400): ${text.slice(0, 300)}`);
  }
  throw new Error('Creating the issue failed: Jira refused the fields.');
}

async function firstIssueType() {
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/createmeta/${CONFIG.projectKey}/issuetypes`, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) return 'Task';
  const data = await res.json();
  const types = data.issueTypes ?? data.values ?? [];
  return types.find((t) => !t.subtask)?.name ?? 'Task';
}
