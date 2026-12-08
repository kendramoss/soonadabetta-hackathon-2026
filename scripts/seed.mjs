#!/usr/bin/env node
// Seeds a Jira project with a realistic factory-floor story for the demo.
// The story is anchored on the shift that most recently ended, so the Shift Board
// always has something to show, whenever you run it.
//
//   npm run seed            # create the demo data
//   npm run seed -- --clean # delete previously seeded issues first
//
// Reads JIRA_BASE_URL, JIRA_EMAIL, JIRA_API_TOKEN, PROJECT_KEY, ISSUE_TYPE and
// CONFLUENCE_SPACE_KEY from the environment or a .env file (see .env.example).
import { readFileSync, existsSync } from 'node:fs';
import { getPreviousShift, formatLocal, shiftLabel } from '../src/lib/shifts.js';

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
const SEED_LABEL = 'vicis-seed';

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

const adf = (...paragraphs) => ({
  type: 'doc',
  version: 1,
  content: paragraphs.map((p) => ({ type: 'paragraph', content: [{ type: 'text', text: p }] })),
});

// ── timeline ─────────────────────────────────────────────────────────────────
const H = 60 * 60 * 1000;
const D = 24 * H;
const shift = getPreviousShift(new Date());
const s = shift.start.getTime();
const at = (offsetMs) => new Date(s + offsetMs).toISOString();
const t = (offsetMs) => formatLocal(new Date(s + offsetMs)).split(', ')[1];

// Outgoing and earlier supervisors (comments are posted by the API user, so we sign them).
const RAJ = 'Raj (outgoing supervisor)';
const SITI = 'Siti (previous shift)';
const AHMAD = 'Ahmad (maintenance)';
const MEI = 'Mei Ling (quality)';

/** The demo story. Offsets are relative to the start of the shift that just ended. */
const STORY = [
  // ── This shift ──
  {
    summary: 'Moulder-07 overheating, barrel zone 3 alarm',
    line: 'Line 3',
    // Not line-down: the moulder restarted at 80% speed, so Line 3 is on watch, not stopped (#40).
    labels: ['breakdown', 'machine-moulder-07'],
    priority: 'Highest',
    openedAt: at(4 * H + 10 * 60 * 1000),
    occurredAt: at(5 * H + 40 * 60 * 1000),
    description: 'Barrel zone 3 over-temperature alarm tripped. Line 3 stopped.',
    comments: [
      `${RAJ}: Zone 3 hit 265°C at ${t(4 * H + 10 * 60 * 1000)}. Stopped the line, called maintenance.`,
      `${AHMAD}: Cleaned the cooling water filter, it was half blocked. Restarted at 80% speed as a temporary fix. Thermocouple TC-3 reading looks jumpy. Needs a proper check by ${t(shift.end.getTime() - s + 2 * H)}, do NOT go back to full speed before that.`,
    ],
  },
  {
    summary: 'Hydraulic oil leak on walkway beside Conveyor-2',
    line: 'Line 1',
    labels: ['safety', 'machine-conveyor-2'],
    priority: 'High',
    openedAt: at(1 * H + 30 * 60 * 1000),
    occurredAt: at(2 * H),
    description: 'Oil on the main walkway next to Conveyor-2. Slip hazard.',
    comments: [
      `${RAJ}: Cones and absorbent down, walkway taped off. Source looks like the tensioner hydraulic line. Facilities ticket raised, nobody has fixed the leak yet.`,
    ],
  },
  {
    summary: 'Quality hold: short shots on batch 4471 (cap housing)',
    line: 'Line 3',
    labels: ['quality-hold', 'machine-moulder-07'],
    priority: 'High',
    openedAt: at(5 * H),
    occurredAt: at(6 * H),
    description: 'Short shots found in hourly sample from Moulder-07, batch 4471.',
    comments: [`${MEI}: 1,200 pcs quarantined in the red cage. Likely linked to the overheating. Do not release until QA re-inspects.`],
  },
  {
    summary: 'Resin dryer 2 running low on PP granules',
    line: 'Line 3',
    labels: ['machine-dryer-2'],
    priority: 'Medium',
    openedAt: at(6 * H + 30 * 60 * 1000),
    occurredAt: at(6 * H + 30 * 60 * 1000),
    description: 'About 3 hours of material left at current rate.',
    comments: [`${RAJ}: Requested a top-up from stores, not delivered yet. Chase stores first thing.`],
  },
  {
    summary: 'Label printer jam on Line 2 packing',
    line: 'Line 2',
    labels: ['breakdown', 'machine-label-printer-2'],
    priority: 'Medium',
    openedAt: at(50 * 60 * 1000),
    occurredAt: at(1 * H + 20 * 60 * 1000),
    resolvedAt: at(1 * H + 20 * 60 * 1000),
    description: 'Labels jamming at the peel plate.',
    comments: [`${RAJ}: Cleared the jam and replaced the label roll. Running fine since.`],
    done: true,
  },
  {
    summary: 'Changeover Line 1 to SKU 88-B',
    line: 'Line 1',
    labels: ['changeover'],
    priority: 'Medium',
    openedAt: at(2 * H + 30 * 60 * 1000),
    occurredAt: at(3 * H + 15 * 60 * 1000),
    resolvedAt: at(3 * H + 15 * 60 * 1000),
    description: 'Planned changeover.',
    comments: [`${RAJ}: Done in 45 min, first-off approved.`],
    done: true,
  },
  // ── Carried over from earlier shifts ──
  {
    summary: 'Conveyor-2 belt edge fraying',
    line: 'Line 1',
    labels: ['breakdown', 'machine-conveyor-2'],
    priority: 'Medium',
    openedAt: at(-2 * 8 * H - 3 * H),
    occurredAt: at(3 * H),
    description: 'Belt edge fraying on the drive side. Running, but it will get worse.',
    comments: [`${AHMAD}: Replacement belt ordered, ETA tomorrow. Inspect at each shift start until then.`],
  },
  {
    summary: 'Robot gripper calibration drifting on Line 2 palletiser',
    line: 'Line 2',
    labels: ['machine-palletiser-2'],
    priority: 'Medium',
    openedAt: at(-8 * H + 2 * H),
    occurredAt: at(-8 * H + 5 * H),
    description: 'Pallet stacking slightly off-centre.',
    comments: [`${SITI}: Re-taught position 4, better but still drifting. Vendor visit needed.`],
  },
  // ── Previous shift, resolved ──
  {
    summary: 'Hopper level sensor fault on Moulder-05',
    line: 'Line 3',
    labels: ['breakdown', 'machine-moulder-05'],
    priority: 'Medium',
    openedAt: at(-6 * H),
    occurredAt: at(-5 * H),
    resolvedAt: at(-5 * H),
    description: 'False low-level alarms.',
    comments: [`${SITI}: Sensor lens was dusty. Cleaned and alarm cleared.`],
    done: true,
  },
  // ── History: the plant's memory ──
  {
    summary: 'Moulder-07 overheating, zone 3',
    line: 'Line 3',
    labels: ['breakdown', 'line-down', 'machine-moulder-07'],
    priority: 'High',
    openedAt: at(-41 * D),
    occurredAt: at(-41 * D + 6 * H),
    resolvedAt: at(-41 * D + 6 * H),
    description: 'Over-temperature on barrel zone 3.',
    comments: [
      `${AHMAD}: Root cause was a failing thermocouple TC-3 giving bad readings, plus a partly blocked cooling water filter. Replaced TC-3 and cleaned the filter. See Confluence: "Moulder-07 overheating fix".`,
    ],
    done: true,
  },
  {
    summary: 'Moulder-07 temperature alarm',
    line: 'Line 3',
    labels: ['breakdown', 'machine-moulder-07'],
    priority: 'Medium',
    openedAt: at(-88 * D),
    occurredAt: at(-88 * D + 3 * H),
    resolvedAt: at(-88 * D + 3 * H),
    description: 'Temperature alarm on Moulder-07.',
    comments: [`${AHMAD}: Cooling tower pump had tripped. Reset the pump, temperatures back to normal.`],
    done: true,
  },
  {
    summary: 'Conveyor-2 belt jam at transfer point',
    line: 'Line 1',
    labels: ['breakdown', 'machine-conveyor-2'],
    priority: 'Medium',
    openedAt: at(-20 * D),
    occurredAt: at(-20 * D + 2 * H),
    resolvedAt: at(-20 * D + 2 * H),
    description: 'Product jamming at the transfer plate.',
    comments: [`${AHMAD}: Transfer plate was misaligned. Realigned and tightened the bolts.`],
    done: true,
  },
];

// ── helpers ──────────────────────────────────────────────────────────────────
async function clean() {
  const found = await call('POST', '/rest/api/3/search/jql', {
    jql: `project = "${PROJECT}" AND labels = "${SEED_LABEL}"`,
    fields: ['summary'],
    maxResults: 100,
  });
  for (const issue of found.issues ?? []) {
    await call('DELETE', `/rest/api/3/issue/${issue.key}`);
    console.log(`  deleted ${issue.key}`);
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
  const fields = {
    project: { key: PROJECT },
    summary: item.summary,
    issuetype: { name: ISSUE_TYPE },
    labels: [...item.labels, SEED_LABEL],
    components: [{ name: item.line }],
    description: adf(item.description),
    priority: { name: item.priority },
  };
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
  const pages = [
    {
      title: 'Moulder-07 overheating fix',
      labels: ['machine-moulder-07', 'line-3', 'plant-memory'],
      body: '<p>Symptom: barrel zone 3 over-temperature alarm, short shots.</p><p>Check in this order:</p><ol><li>Cooling water filter: clean if more than a third blocked.</li><li>Thermocouple TC-3: compare against a handheld probe. Replace if off by more than 5°C.</li><li>Cooling tower pump: check it has not tripped.</li></ol><p>Run at 80% speed until TC-3 is verified.</p>',
    },
    {
      title: 'Line 3 SOP: Moulder start-up after a stop',
      labels: ['line-3', 'machine-moulder-07', 'plant-memory'],
      body: '<ol><li>Confirm all zone temperatures are within ±5°C of setpoint.</li><li>Purge 3 shots.</li><li>QA first-off approval before releasing product.</li></ol>',
    },
  ];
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

if (process.argv.includes('--clean')) {
  console.log('Removing previous seed data…');
  await clean();
}

console.log('Components…');
await ensureComponents([...new Set(STORY.map((i) => i.line))]);

console.log('Issues…');
for (const item of STORY) {
  const { key } = await createIssue(item);
  await call('PUT', `/rest/api/3/issue/${key}/properties/vicis`, {
    openedAt: item.openedAt,
    occurredAt: item.occurredAt,
    ...(item.resolvedAt ? { resolvedAt: item.resolvedAt } : {}),
  });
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

console.log('\nDone. Open Apps → Vicis Works · Shift Board and click "Rebuild handover".');
