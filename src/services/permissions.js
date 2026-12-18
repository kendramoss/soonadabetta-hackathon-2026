// Vicis Works reads and writes as the app, so it checks the person's own Jira permissions itself:
// only people who can browse the plant project see it (board and Vicis), and only Jira admins
// can create demo data or change Plant settings.
import apiModule, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { CONFIG } from '../lib/config.js';

// CommonJS interop: see src/resolvers/index.js.
const api = apiModule.default ?? apiModule;
const JSON_HEADERS = { Accept: 'application/json', 'Content-Type': 'application/json' };

/** The project's id, or null when Jira says there is none (404). Any other answer is an error (#252). */
async function lookUpProjectId() {
  const res = await api.asApp().requestJira(route`/rest/api/3/project/${CONFIG.projectKey}`, { headers: JSON_HEADERS });
  if (res.status === 404) return null;
  const id = res.ok ? (await res.json()).id : null;
  if (!id) throw new Error(`Reading the project's id failed (${res.status})`);
  return id;
}

// The project id never changes for a key, so it is kept in storage instead of asked for on every
// call (#86). A missing project is not stored: the demo setup may create it a minute later.
const projectIdKey = () => `projectId:${CONFIG.projectKey}`;
async function projectId({ fresh = false } = {}) {
  if (!fresh) {
    const kept = await kvs.get(projectIdKey());
    if (kept) return kept;
  }
  const id = await lookUpProjectId();
  if (id) await kvs.set(projectIdKey(), id);
  else await kvs.delete(projectIdKey());
  return id;
}

const NOT_CHECKED = { admin: false, browse: false, comment: false, checked: false };

/**
 * { admin, browse, comment, checked } for an account. browse/comment are null when the project
 * doesn't exist yet: only `browse === true` lets anyone read or write the plant's data (#252). If Jira can't answer (checked: false), everything is refused, reading too: a
 * Jira outage or rate limit must never open the handover to people outside the project (#195).
 */
export async function checkAccess(accountId) {
  if (!accountId) return { admin: false, browse: false, comment: false, checked: true };
  try {
    return await checkAccessNow(accountId);
  } catch (err) {
    console.warn('Project lookup failed; refusing', err);
    return { ...NOT_CHECKED };
  }
}

async function checkAccessNow(accountId) {
  const access = await checkAccessFor(accountId, await projectId());
  // A kept id can be stale if the project was deleted and made again under the same key: before
  // telling someone they have no access (or giving up on the check), ask Jira for the id once more.
  if (access.browse === false || !access.checked) {
    const id = await projectId({ fresh: true });
    return checkAccessFor(accountId, id);
  }
  return access;
}

async function checkAccessFor(accountId, id) {
  const has = (data, permission) =>
    (data.projectPermissions ?? []).some((p) => p.permission === permission && (p.projects ?? []).map(String).includes(String(id)));
  try {
    const res = await api.asApp().requestJira(route`/rest/api/3/permissions/check`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({
        accountId,
        globalPermissions: ['ADMINISTER'],
        ...(id ? { projectPermissions: [{ permissions: ['BROWSE_PROJECTS', 'ADD_COMMENTS'], projects: [Number(id)] }] } : {}),
      }),
    });
    if (!res.ok) throw new Error(`permissions/check ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const data = await res.json();
    return {
      admin: (data.globalPermissions ?? []).includes('ADMINISTER'),
      browse: id ? has(data, 'BROWSE_PROJECTS') : null,
      comment: id ? has(data, 'ADD_COMMENTS') : null,
      checked: true,
    };
  } catch (err) {
    console.warn('Permission check failed; refusing', err);
    return { ...NOT_CHECKED };
  }
}

/** Throws unless this person may comment. Pass access already checked to skip a second check (#88). */
export async function requireComment(accountId, access) {
  access ??= await checkAccess(accountId);
  if (access.browse !== true || access.comment !== true) {
    throw new AccessError(`You can't add comments in the ${CONFIG.projectKey} project, so Vicis Works can't post this note on the issue.`);
  }
  return access;
}

export class AccessError extends Error {}

/**
 * Throws unless this person may create issues in the plant project. Asked only when someone adds
 * an item, so board loads don't pay for it. Fails closed: if Jira can't answer, nothing is created.
 */
export async function requireCreate(accountId) {
  let allowed = false;
  try {
    const id = await projectId();
    const res = await api.asApp().requestJira(route`/rest/api/3/permissions/check`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ accountId, projectPermissions: [{ permissions: ['CREATE_ISSUES'], projects: [Number(id)] }] }),
    });
    if (res.ok) {
      const data = await res.json();
      allowed = (data.projectPermissions ?? []).some(
        (p) => p.permission === 'CREATE_ISSUES' && (p.projects ?? []).map(String).includes(String(id)),
      );
    }
  } catch (err) {
    console.warn('Create permission check failed; refusing', err);
  }
  if (!allowed) throw new AccessError(`You can't create issues in the ${CONFIG.projectKey} project. Ask a Jira admin for access.`);
}

export async function requireAdmin(accountId) {
  const access = await checkAccess(accountId);
  if (!access.checked) throw new AccessError(UNCHECKED);
  if (!access.admin) throw new AccessError('Only a Jira admin can do this. Ask a Jira admin to set up the demo or change Plant settings.');
  return access;
}

export const UNCHECKED = "Jira couldn't confirm your access just now, so Vicis Works shows and changes nothing. Try again in a minute.";

/** Why someone can't read or change the plant's data, or null when Jira clearly said they can. */
export function refusal(access) {
  if (!access.checked) return UNCHECKED;
  if (access.browse === true) return null;
  if (access.browse === null) return `There is no ${CONFIG.projectKey} project in Jira yet. A Jira admin can set it up on the Shift Board.`;
  return `You don't have access to the ${CONFIG.projectKey} project in Jira.`;
}

// `write` is kept for callers' readability: reads and writes now both fail closed (#195).
export async function requireBrowse(accountId, _opts = {}) {
  const access = await checkAccess(accountId);
  const refused = refusal(access);
  if (refused) throw new AccessError(refused);
  return access;
}
