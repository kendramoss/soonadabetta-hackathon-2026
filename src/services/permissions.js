// Vicis Works reads and writes as the app, so it checks the person's own Jira permissions itself:
// only people who can browse the plant project see it (board and Vicis), and only Jira admins
// can create demo data or change Plant settings.
import apiModule, { route } from '@forge/api';
import { CONFIG } from '../lib/config.js';

// CommonJS interop: see src/resolvers/index.js.
const api = apiModule.default ?? apiModule;
const JSON_HEADERS = { Accept: 'application/json', 'Content-Type': 'application/json' };

async function projectId() {
  const res = await api.asApp().requestJira(route`/rest/api/3/project/${CONFIG.projectKey}`, { headers: JSON_HEADERS });
  if (!res.ok) return null;
  return (await res.json()).id ?? null;
}

/**
 * { admin, browse, checked } for an account. browse is null when the project doesn't exist yet.
 * If Jira can't answer (checked: false), access is allowed and the reason logged, so a hiccup in
 * the permission API never locks a plant out of its handover.
 */
export async function checkAccess(accountId) {
  if (!accountId) return { admin: false, browse: false, checked: true };
  const id = await projectId();
  try {
    const res = await api.asApp().requestJira(route`/rest/api/3/permissions/check`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({
        accountId,
        globalPermissions: ['ADMINISTER'],
        ...(id ? { projectPermissions: [{ permissions: ['BROWSE_PROJECTS'], projects: [Number(id)] }] } : {}),
      }),
    });
    if (!res.ok) throw new Error(`permissions/check ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const data = await res.json();
    const admin = (data.globalPermissions ?? []).includes('ADMINISTER');
    const browse = id
      ? (data.projectPermissions ?? []).some((p) => p.permission === 'BROWSE_PROJECTS' && (p.projects ?? []).map(String).includes(String(id)))
      : null;
    return { admin, browse, checked: true };
  } catch (err) {
    console.warn('Permission check failed; allowing access', err);
    return { admin: true, browse: id ? true : null, checked: false };
  }
}

export class AccessError extends Error {}

export async function requireAdmin(accountId) {
  const access = await checkAccess(accountId);
  if (!access.admin) throw new AccessError('Only a Jira admin can do this. Ask a Jira admin to set up the demo or change Plant settings.');
  return access;
}

export async function requireBrowse(accountId) {
  const access = await checkAccess(accountId);
  if (access.browse === false) throw new AccessError(`You don't have access to the ${CONFIG.projectKey} project in Jira.`);
  return access;
}
