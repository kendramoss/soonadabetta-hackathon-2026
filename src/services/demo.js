// In-app demo setup (#41): creates the PLANT project, the demo story and the plant-memory pages
// in the customer's own site, as the app, so no API token and no consent screen are needed.
// The work is split into steps the Shift Board calls one after another, so no call runs into
// Forge's time limit for a resolver.
import apiModule, { route } from '@forge/api';
import { CONFIG } from '../lib/config.js';
import {
  DEMO_PAGES,
  DEMO_PROJECT_NAME,
  DEMO_SPACE_NAME,
  SEED_LABEL,
  adf,
  demoStory,
  eventProperty,
  issueFields,
} from '../lib/demoStory.js';
import { demoPhotos } from '../lib/demoPhoto.js';
import { getPreviousShift, getShiftByKey } from '../lib/shifts.js';
import { demoIssueKeys } from './fresh.js';
import { countIssues, showPhotos } from './jira.js';

// CommonJS interop: see src/resolvers/index.js.
const api = apiModule.default ?? apiModule;

const JSON_HEADERS = { Accept: 'application/json', 'Content-Type': 'application/json' };
// Read at call time: Plant settings can change the keys per site.
const P = () => CONFIG.projectKey;
const S = () => CONFIG.confluenceSpaceKey;

/** Read a response; throw a readable error that names the step on failure. */
async function body(res, what) {
  const text = await res.text();
  if (!res.ok) throw new Error(`${what} failed (${res.status}): ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

// As the app, not the user: a user call makes Atlassian ask the admin to "Allow access" first,
// and the consent didn't always stick. The app's own role on the site can create projects and spaces.
const jira = (path, opts = {}) => api.asApp().requestJira(path, { headers: JSON_HEADERS, ...opts });
const wiki = (path, opts = {}) => api.asApp().requestConfluence(path, { headers: JSON_HEADERS, ...opts });

/** Does the demo project exist, and how many seeded issues does it hold? Read as the app. */
export async function demoStatus() {
  const res = await api.asApp().requestJira(route`/rest/api/3/project/${P()}`, { headers: JSON_HEADERS });
  if (res.status === 404) return { projectExists: false, projectKey: P() };
  await body(res, 'Reading the project');
  // How many demo issues exist, so the board can offer "Reset demo story" only where there is one.
  let seedCount = 0;
  try {
    const count = await api.asApp().requestJira(route`/rest/api/3/search/approximate-count`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ jql: `project = "${P()}" AND labels = "${SEED_LABEL}"` }),
    });
    if (count.ok) seedCount = (await count.json()).count ?? 0;
    // Jira's count can miss new issues too (#185).
    if (!seedCount) seedCount = (await demoIssueKeys()).length;
  } catch (err) {
    console.warn('Counting demo issues failed', err);
  }
  // Whether the plant was ever in use: a quiet shift keeps the normal board (#173). Null: Jira didn't say.
  const total = seedCount || (await countIssues(`project = "${P()}"`));
  return { projectExists: true, projectKey: P(), seedCount, used: total === null ? null : total > 0 };
}

// Company-managed templates, so production lines can be Jira components.
const PROJECT_TEMPLATES = [
  { projectTypeKey: 'software', projectTemplateKey: 'com.pyxis.greenhopper.jira:gh-simplified-kanban-classic' },
  { projectTypeKey: 'business', projectTemplateKey: 'com.atlassian.jira-core-project-templates:jira-core-project-management' },
];

async function ensureProject(accountId) {
  const existing = await jira(route`/rest/api/3/project/${P()}`);
  if (existing.ok) return false;
  if (existing.status !== 404) await body(existing, 'Reading the project');
  let lastError;
  // Jira allows each project name once, so the key goes in the name if the plain one is taken (#179).
  let name = DEMO_PROJECT_NAME;
  const create = (template) =>
    jira(route`/rest/api/3/project`, {
      method: 'POST',
      body: JSON.stringify({ key: P(), name, leadAccountId: accountId, assigneeType: 'UNASSIGNED', ...template }),
    });
  for (const template of PROJECT_TEMPLATES) {
    let res = await create(template);
    let text = res.ok ? '' : await res.text();
    // The field is named, not the message: Jira words the message in the site's language.
    if (res.status === 400 && name === DEMO_PROJECT_NAME && text.includes('"projectName"')) {
      name = `${DEMO_PROJECT_NAME} (${P()})`;
      res = await create(template);
      text = res.ok ? '' : await res.text();
    }
    if (res.ok) return true;
    lastError = `Creating the ${P()} project failed (${res.status}): ${text.slice(0, 300)}`;
    console.warn(lastError);
  }
  throw new Error(lastError);
}

async function ensureComponents(names) {
  const existing = new Set(
    ((await body(await jira(route`/rest/api/3/project/${P()}/components`), 'Reading components')) ?? []).map(
      (c) => c.name,
    ),
  );
  for (const name of names) {
    if (existing.has(name)) continue;
    await body(
      await jira(route`/rest/api/3/component`, { method: 'POST', body: JSON.stringify({ name, project: P() }) }),
      `Creating component ${name}`,
    );
  }
}

/** Delete issues from an earlier demo setup, so pressing the button again resets the story. */
async function removeSeededIssues() {
  const found = await body(
    await jira(route`/rest/api/3/search/jql`, {
      method: 'POST',
      body: JSON.stringify({ jql: `project = "${P()}" AND labels = "${SEED_LABEL}"`, fields: ['summary'], maxResults: 100 }),
    }),
    'Finding old demo issues',
  );
  // Plus the ones the app remembers making, which the search can miss (#183, #185).
  const keys = [...new Set([...(found?.issues ?? []).map((i) => i.key), ...(await demoIssueKeys())])];
  for (const key of keys) {
    const res = await jira(route`/rest/api/3/issue/${key}`, { method: 'DELETE' });
    // Already gone: the search can also still list an issue that was deleted.
    if (res.status !== 404) await body(res, `Deleting ${key}`);
  }
  return keys.length;
}

/** Step 1: project, components, and a clean slate. Fixes the shift the story is anchored on. */
export async function setupProject(accountId) {
  const shift = getPreviousShift(new Date());
  const created = await ensureProject(accountId);
  const story = demoStory(shift);
  await ensureComponents([...new Set(story.map((i) => i.line))]);
  const removed = created ? 0 : await removeSeededIssues();
  return { shiftKey: shift.key, total: story.length, projectCreated: created, removed };
}

async function createIssue(item) {
  const send = (withPriority) =>
    jira(route`/rest/api/3/issue`, {
      method: 'POST',
      body: JSON.stringify({ fields: issueFields(item, { projectKey: P(), withPriority }) }),
    });
  let res = await send(true);
  // Some project screens don't include priority; retry without it.
  if (res.status === 400) {
    const text = await res.text();
    if (!text.includes('priority')) throw new Error(`Creating "${item.summary}" failed (400): ${text.slice(0, 300)}`);
    res = await send(false);
  }
  return body(res, `Creating "${item.summary}"`);
}

async function transitionToDone(key) {
  const { transitions } = await body(await jira(route`/rest/api/3/issue/${key}/transitions`), `Reading ${key} transitions`);
  const done = transitions.find((tr) => tr.to?.statusCategory?.key === 'done');
  if (!done) return console.warn(`No "done" transition for ${key}`);
  await body(
    await jira(route`/rest/api/3/issue/${key}/transitions`, { method: 'POST', body: JSON.stringify({ transition: { id: done.id } }) }),
    `Closing ${key}`,
  );
}

/** Step 2 (once per issue): create story item `index`, with its event dates, comments and status. */
export async function setupIssue(shiftKey, index) {
  const shift = getShiftByKey(shiftKey);
  if (!shift) throw new Error(`Unknown shift ${shiftKey}`);
  const item = demoStory(shift)[index];
  if (!item) throw new Error(`No demo issue ${index}`);
  const { key, id } = await createIssue(item);
  await body(
    await jira(route`/rest/api/3/issue/${key}/properties/vicis`, { method: 'PUT', body: JSON.stringify(eventProperty(item)) }),
    `Dating ${key}`,
  );
  for (const c of item.comments) {
    await body(
      await jira(route`/rest/api/3/issue/${key}/comment`, { method: 'POST', body: JSON.stringify({ body: adf(c) }) }),
      `Commenting on ${key}`,
    );
  }
  // Last listed first, so the first listed ends up newest: it leads the item on the board.
  for (const photo of demoPhotos(item.photos ?? []).reverse()) await addDemoPhoto(key, photo);
  if (item.photos?.length) await showPhotos(key);
  if (item.done) await transitionToDone(key);
  return { key, id };
}

/** One of the demo story's made-up photos, as a Jira attachment. Never fails the setup: the story works without it. */
export async function addDemoPhoto(key, photo) {
  try {
    const form = new FormData();
    form.append('file', new Blob([Buffer.from(photo.base64, 'base64')], { type: photo.type }), photo.name);
    const res = await api.asApp().requestJira(route`/rest/api/3/issue/${key}/attachments`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'X-Atlassian-Token': 'no-check' },
      body: form,
    });
    if (!res.ok) console.warn(`Demo photo ${photo.name} not added to ${key} (${res.status}): ${(await res.text()).slice(0, 300)}`);
    return res.ok;
  } catch (err) {
    console.warn(`Demo photo not added to ${key}`, err);
    return false;
  }
}

async function ensureSpace() {
  const found = await body(await wiki(route`/wiki/api/v2/spaces?keys=${S()}`), 'Reading the Confluence space');
  if (found?.results?.[0]) return found.results[0];
  const res = await wiki(route`/wiki/api/v2/spaces`, {
    method: 'POST',
    body: JSON.stringify({ key: S(), name: DEMO_SPACE_NAME, description: { value: 'Shift handovers and plant memory for Vicis Works.', representation: 'plain' } }),
  });
  if (res.ok) return body(res, 'Creating the Confluence space');
  // Older sites: the v1 endpoint.
  console.warn(`v2 space create failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
  return body(
    await wiki(route`/wiki/rest/api/space`, { method: 'POST', body: JSON.stringify({ key: S(), name: DEMO_SPACE_NAME }) }),
    'Creating the Confluence space',
  );
}

/** Step 3: the Confluence space and the labelled plant-memory pages. Never fails the setup. */
export async function setupConfluence() {
  if (!CONFIG.publishToConfluence) return { skipped: true };
  try {
    const space = await ensureSpace();
    const pages = [];
    for (const p of DEMO_PAGES) {
      const found = await body(
        await wiki(route`/wiki/api/v2/pages?space-id=${space.id}&title=${p.title}&status=current`),
        `Finding "${p.title}"`,
      );
      const page =
        found?.results?.[0] ??
        (await body(
          await wiki(route`/wiki/api/v2/pages`, {
            method: 'POST',
            body: JSON.stringify({ spaceId: space.id, status: 'current', title: p.title, body: { representation: 'storage', value: p.body } }),
          }),
          `Creating "${p.title}"`,
        ));
      await body(
        await wiki(route`/wiki/rest/api/content/${page.id}/label`, {
          method: 'POST',
          body: JSON.stringify(p.labels.map((name) => ({ prefix: 'global', name }))),
        }),
        `Labelling "${p.title}"`,
      );
      pages.push(p.title);
    }
    return { pages };
  } catch (err) {
    // The board and Vicis work without Confluence; say what happened instead of failing the setup.
    console.warn('Demo Confluence setup failed', err);
    return { error: String(err.message ?? err) };
  }
}
