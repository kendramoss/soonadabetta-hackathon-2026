#!/usr/bin/env node
// Seeds a Jira project with a realistic factory-floor story for the demo.
// The story is anchored on the shift that most recently ended, so the Shift Board
// always has something to show, whenever you run it.
//
//   npm run seed           # delete earlier seed issues, then create the demo story
//   npm run seed -- --keep # add a story without deleting the earlier one (leaves two)
//
// Reads JIRA_BASE_URL, JIRA_EMAIL, JIRA_API_TOKEN, PROJECT_KEY, ISSUE_TYPE and
// CONFLUENCE_SPACE_KEY from the environment or a .env file (see .env.example).
import { readFileSync, existsSync } from 'node:fs';
import { getPreviousShift, shiftLabel } from '../src/lib/shifts.js';
import { DEMO_PAGES, SEED_LABEL, adf, demoStory, eventProperty, issueFields } from '../src/lib/demoStory.js';

// ── env ──────────────────────────────────────────────────────────────────────
if (existsSync('.env')) {
  for (const line of readFileSync('.env', 'utf8').split('\n')) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
const { JIRA_BASE_URL, JIRA_EMAIL, JIRA_API_TOKEN } = process.env;
const PROJECT = process.env.PROJECT_KEY || 'PLANT';
const ISSUE_TYPE = process.env.ISSUE_TYPE || 'Task';
const SPACE = process.env.CONFLUENCE_SPACE_KEY || '';

if (!JIRA_BASE_URL || !JIRA_EMAIL || !JIRA_API_TOKEN) {
  console.error('Set JIRA_BASE_URL, JIRA_EMAIL and JIRA_API_TOKEN (copy .env.example to .env).');
  process.exit(1);
}
// Keep only https://<site>.atlassian.net, even if a full page URL was pasted in.
let BASE;
try {
  BASE = new URL(JIRA_BASE_URL.trim()).origin;
} catch {
  console.error(`JIRA_BASE_URL must look like https://your-site.atlassian.net (got "${JIRA_BASE_URL}").`);
  process.exit(1);
}
const AUTH = `Basic ${Buffer.from(`${JIRA_EMAIL}:${JIRA_API_TOKEN}`).toString('base64')}`;

async function call(method, path, body) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { Authorization: AUTH, Accept: 'application/json', 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status}: ${text.slice(0, 300)}`);
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(
      `${method} ${path} returned a web page, not data. Check JIRA_BASE_URL (${BASE}) and that your email and API token are right.`,
    );
  }
}

// ── story (shared with the in-app setup) ────────────────────────────────────
const shift = getPreviousShift(new Date());
const STORY = demoStory(shift);

// ── helpers ──────────────────────────────────────────────────────────────────
async function clean() {
  // Search again after each batch until none are left, so a big leftover pile is cleared too.
  // Search can lag behind deletes, so stop once a batch holds only issues already deleted.
  const deleted = new Set();
  for (;;) {
    const found = await call('POST', '/rest/api/3/search/jql', {
      jql: `project = "${PROJECT}" AND labels = "${SEED_LABEL}"`,
      fields: ['summary'],
      maxResults: 100,
    });
    const issues = (found.issues ?? []).filter((i) => !deleted.has(i.key));
    if (!issues.length) return;
    for (const issue of issues) {
      await call('DELETE', `/rest/api/3/issue/${issue.key}`);
      deleted.add(issue.key);
      console.log(`  deleted ${issue.key}`);
    }
  }
}

async function ensureComponents(names) {
  const existing = new Set((await call('GET', `/rest/api/3/project/${PROJECT}/components`)).map((c) => c.name));
  for (const name of names) {
    if (!existing.has(name)) {
      await call('POST', '/rest/api/3/component', { name, project: PROJECT });
      console.log(`  created component ${name}`);
    }
  }
}

async function createIssue(item) {
  const fields = issueFields(item, { projectKey: PROJECT, issueType: ISSUE_TYPE });
  try {
    return await call('POST', '/rest/api/3/issue', { fields });
  } catch (err) {
    // Some project screens don't include priority; retry without it.
    if (!String(err.message).includes('priority')) throw err;
    delete fields.priority;
    return call('POST', '/rest/api/3/issue', { fields });
  }
}

async function transitionToDone(key) {
  const { transitions } = await call('GET', `/rest/api/3/issue/${key}/transitions`);
  const done = transitions.find((tr) => tr.to?.statusCategory?.key === 'done');
  if (!done) return console.warn(`  ! no "done" transition for ${key}`);
  await call('POST', `/rest/api/3/issue/${key}/transitions`, { transition: { id: done.id } });
}

async function confluencePages() {
  const space = (await call('GET', `/wiki/api/v2/spaces?keys=${encodeURIComponent(SPACE)}`)).results?.[0];
  if (!space) return console.warn(`  ! Confluence space ${SPACE} not found, skipping pages`);
  const pages = DEMO_PAGES;
  for (const p of pages) {
    try {
      // Reuse the page if an earlier seed made it, so re-seeding just re-applies the labels.
      const found = await call(
        'GET',
        `/wiki/api/v2/pages?space-id=${space.id}&title=${encodeURIComponent(p.title)}&status=current`,
      );
      let page = found.results?.[0];
      if (!page) {
        page = await call('POST', '/wiki/api/v2/pages', {
          spaceId: space.id,
          status: 'current',
          title: p.title,
          body: { representation: 'storage', value: p.body },
        });
      }
      // Labels let Vicis find the page from a machine or line (see findPlantMemory).
      await call(
        'POST',
        `/wiki/rest/api/content/${page.id}/label`,
        p.labels.map((name) => ({ prefix: 'global', name })),
      );
      console.log(`  ${found.results?.[0] ? 'labelled' : 'created'} page "${p.title}"`);
    } catch (err) {
      console.warn(`  ! page "${p.title}": ${err.message}`);
    }
  }
}

// ── run ──────────────────────────────────────────────────────────────────────
console.log(`Seeding ${PROJECT} on ${BASE}`);
console.log(`Story anchored on: ${shiftLabel(shift)} (${shift.key})`);

// Clean by default: running the seed twice must still leave one demo story (#90).
if (process.argv.includes('--keep')) {
  console.log('Keeping earlier seed data (--keep): the site may now show the story twice.');
} else {
  console.log('Removing previous seed data…');
  await clean();
}

console.log('Components…');
await ensureComponents([...new Set(STORY.map((i) => i.line))]);

console.log('Issues…');
for (const item of STORY) {
  const { key } = await createIssue(item);
  await call('PUT', `/rest/api/3/issue/${key}/properties/vicis`, eventProperty(item));
  for (const c of item.comments) {
    await call('POST', `/rest/api/3/issue/${key}/comment`, { body: adf(c) });
  }
  if (item.done) await transitionToDone(key);
  console.log(`  ${key}  ${item.done ? '✓' : '•'} ${item.summary}`);
}

if (SPACE) {
  console.log('Confluence pages…');
  await confluencePages();
}

console.log('\nDone. Open Apps → Vicis Works · Shift Board and open Settings and click "Check Jira again".');
