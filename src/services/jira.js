import apiModule, { route } from '@forge/api';

// CommonJS interop: see src/resolvers/index.js.
const api = apiModule.default ?? apiModule;

export const ISSUE_FIELDS = [
  'summary',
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
];

/** Run a JQL search with the enhanced search API, following pagination. */
export async function searchIssues(jql, { max = 300 } = {}) {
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
    issues.push(...(data.issues ?? []));
    nextPageToken = data.nextPageToken;
  } while (nextPageToken && issues.length < max);
  return issues;
}

let cachedSiteUrl;

/** Base URL of the Jira site, for building issue links in briefs. */
export async function getSiteUrl() {
  if (cachedSiteUrl) return cachedSiteUrl;
  try {
    const res = await api.asApp().requestJira(route`/rest/api/3/serverInfo`, {
      headers: { Accept: 'application/json' },
    });
    if (res.ok) cachedSiteUrl = (await res.json()).baseUrl ?? '';
  } catch (err) {
    console.warn('Could not read site URL', err);
  }
  return cachedSiteUrl ?? '';
}

/** Display name of the user who triggered the call. */
export async function getMyDisplayName() {
  try {
    const res = await api.asUser().requestJira(route`/rest/api/3/myself`, {
      headers: { Accept: 'application/json' },
    });
    if (res.ok) return (await res.json()).displayName ?? null;
  } catch (err) {
    console.warn('Could not read current user', err);
  }
  return null;
}
