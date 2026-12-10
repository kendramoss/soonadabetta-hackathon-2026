// Vicis Works reads and writes as the app, so it checks the person's own Jira permissions itself:
// only people who can browse the plant project see it (board and Vicis), and only Jira admins
// can create demo data or change Plant settings.
import apiModule, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { CONFIG } from '../lib/config.js';

// CommonJS interop: see src/resolvers/index.js.
const api = apiModule.default ?? apiModule;
const JSON_HEADERS = { Accept: 'application/json', 'Content-Type': 'application/json' };

async function lookUpProjectId() {
  const res = await api.asApp().requestJira(route`/rest/api/3/project/${CONFIG.projectKey}`, { headers: JSON_HEADERS });
  if (!res.ok) return null;
  return (await res.json()).id ?? null;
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

/**
 * { admin, browse, comment, checked } for an account. browse/comment are null when the project
 * doesn't exist yet. If Jira can't answer (checked: false), reading the handover stays allowed so
 * a hiccup never locks a plant out of it, but everything that changes data (admin, comment) is
 * refused: fail open for reading, closed for writing.
 */
export async function checkAccess(accountId) {
  if (!accountId) return { admin: false, browse: false, comment: false, checked: true };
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
    console.warn('Permission check failed; reading allowed, changes refused', err);
    return { admin: false, browse: id ? true : null, comment: false, checked: false };
  }
}

/** Throws unless this person may comment. Pass access already checked to skip a second check (#88). */
export async function requireComment(accountId, access) {
  access ??= await checkAccess(accountId);
  if (access.browse === false || access.comment === false) {
    throw new AccessError(`You can't add comments in the ${CONFIG.projectKey} project, so Vicis can't post this note on the issue.`);
  }
  return access;
}

export class AccessError extends Error {}

/**
 * Throws unless this person may create issues in the plant project. Asked only when someone adds
 * an item, so board loads don't pay for it. Fails closed: if Jira can't answer, nothing is created.
 */
export async function requireCreate(accountId) {
  const id = await projectId();
  let allowed = false;
  try {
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
  if (!access.admin) throw new AccessError('Only a Jira admin can do this. Ask a Jira admin to set up the demo or change Plant settings.');
  return access;
}

export async function requireBrowse(accountId, { write = false } = {}) {
  const access = await checkAccess(accountId);
  if (access.browse === false) throw new AccessError(`You don't have access to the ${CONFIG.projectKey} project in Jira.`);
  // Fail closed for changes: if Jira couldn't confirm access, nothing is written.
  if (write && !access.checked) {
    throw new AccessError("Jira couldn't confirm your access just now, so nothing was changed. Try again in a minute.");
  }
  return access;
}
