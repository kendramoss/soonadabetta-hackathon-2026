#!/usr/bin/env node
// Fills the demo project with a busy plant's worth of made-up issues, to see how the board copes.
// Everything it adds carries the label below and can be taken away again; the demo story is not touched.
//
//   node scripts/factory.mjs          # take away the earlier ones, then add them
//   node scripts/factory.mjs --remove # take them away, with the lines it added
//   node scripts/factory.mjs --dry    # count them, change nothing
//
// Reads JIRA_BASE_URL, JIRA_EMAIL, JIRA_API_TOKEN and PROJECT_KEY from .env (see .env.example).
import { existsSync, readFileSync } from 'node:fs';
import { adf } from '../src/lib/demoStory.js';
import { getPreviousShift } from '../src/lib/shifts.js';
import { describeItem, machineLabel, templateById } from '../src/lib/templates.js';

const LABEL = 'demo-factory';
const OWN_LINES = ['Line 4', 'Line 5', 'Line 6'];
const env = {};
if (existsSync('.env')) {
  for (const line of readFileSync('.env', 'utf8').split('\n')) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
const PROJECT = env.PROJECT_KEY || 'PLANT';

// kind | line | machine | priority | opened (shifts ago) | last touched (shifts ago) | title | latest comment | what next
// An empty "what next" is an issue typed straight into Jira, without a Vicis template.
const OPEN = `
safety|Line 4|Moulder-11|High|2|1|Guard door switch loose on Moulder-11|Tape holding the switch. Do not bypass it.|Maintenance to fit a new switch before the mould change.
safety|Line 6|Case-sealer-1|High|5|3|Hot glue splashing past the cover on Case-sealer-1|Extra gloves at the station.|Fit the taller cover when it arrives.
safety||| |1|1|forklift nearly hit someone at door 3||
line-down|Line 5|Press-3|Highest|1|1|Press-3 will not build pressure, Line 5 stopped|Pump runs, no pressure. Relief valve suspected.|Maintenance to swap the relief valve, part is in stores.
quality-hold|Line 4|Moulder-12|High|1|1|Quality hold: flash on batch 4480, 640 pcs|In the red cage, tag 118.|QA to sort before 12:00.
quality-hold|Line 6|Checkweigher-1|High|3|2|Quality hold: 22 cases underweight, batch 4466|Reweighed 10, 4 still under.|QA to decide on rework.
quality-hold|Line 1|Filler-1|High|2|2|Quality hold: low fill on batch 4475|Held 2 pallets.|Check the first 50 after the nozzle change.
breakdown|Line 1|Filler-1|High|1|1|Nozzle 3 dripping on Filler-1|Seal worn. Wiping every hour for now.|Change the seal at the next stop.
breakdown|Line 1|Capper-1|Medium|4|2|Capper-1 leaves about 1 in 200 caps loose|Torque turned up a little, better.|Check torque at the start of the shift.
breakdown|Line 1|Conveyor-4|Medium|9|6|Conveyor-4 motor noisy|Bearing on order.|Listen each shift, stop it if the noise gets worse.
breakdown|Line 1|Conveyor-2|Medium|1|1|belt on conveyor 2 looks worn at the side||
task|Line 1|Filler-1|Medium|6|5|Vendor visit for the Filler-1 flow meter|Booked for Friday.|Let the vendor in at 10:00.
task|Line 1||Low|21|18|Repaint the walkway lines by Line 1||
breakdown|Line 2|Label-printer-2|Medium|2|1|Faded print on the right edge, Label-printer-2|Cleaned the head, fine for an hour then faded again.|Swap the print head.
breakdown|Line 2|Wrapper-1|High|1|1|Wrapper-1 tears the film on tall pallets|Slowed to 70%.|Keep it at 70% until the tension roller is changed.
task|Line 2||Medium|2|2|Order label rolls, 2 days left|Asked purchasing.|Purchasing, today.
task|Line 2|Palletiser-2|Low|12|12|Grease the Palletiser-2 lift chain||Maintenance, this week.
breakdown|Line 3|Moulder-05|Medium|3|1|Slow ejector on cavity 4, Moulder-05|Cycle is 2 s longer.|Watch the cycle time. Call the tool room if it passes 34 s.
breakdown|Line 3|Moulder-06|Medium|7|5|Moulder-06 hydraulic oil runs 4 degrees hot|Cooler cleaned, no change.|Note the oil temperature each shift.
breakdown|Line 3|Moulder-7|High|1|1|Moulder 7 alarm again zone 3!!||
breakdown|Line 3|Chiller-1|High|2|1|Chiller-1 trips when all four moulders run|Reset twice on nights.|Keep one moulder off it until the contractor has looked.
task|Line 3|Moulder-07|Medium|5|5|Order spare thermocouples for Moulder-07||Stores, this week.
task|Line 3||Medium|30|28|Update the setup sheet for SKU 88-B||
task|Line 3|Moulder-05|Medium|10|10|Send the cavity 4 insert out for polishing|Waiting for a quote.|Tool room, after the quote.
breakdown|Line 4|Moulder-11|Medium|2|2|Moulder-11 robot drops about 1 part an hour|Suction cup changed, better.|Count drops for one shift.
breakdown|Line 4|Moulder-12|High|1|1|Moulder-12 barrel heater band 2 failed|Running with the band off at lower speed.|Fit the new band at the mould change.
breakdown|Line 4|Dryer-3|Medium|4|3|Dryer-3 fan noisy||Check the fan mounting bolts.
task|Line 4||Medium|1|1|Mould change to tool T-209 at 10:00|Tool is warm and ready.|Set-up team, 10:00.
task|Line 4|Moulder-11|Low|15|14|Moulder-11 screen is hard to see, the backlight is weak||
breakdown|Line 5|Robot-4|Medium|3|1|Robot-4 loses its home position after a stop|Homing by hand works.|Home it by hand after every stop.
breakdown|Line 5|Screwdriver-2|Medium|2|2|Screwdriver-2 torque reads low|Swapped with the spare.|Send the old one for calibration.
task|Line 5||Medium|1|1|Two people short on Line 5 this morning|Asked the agency.|Agency to call back by 08:00.
task|Line 5|Press-3|Medium|8|8|Press-3 yearly inspection due next week||Book the inspector.
breakdown|Line 6|Case-sealer-1|Medium|2|1|Case-sealer-1 leaves flaps open on small boxes|Slowed to 80%.|Check every 20th box.
breakdown|Line 6|Wrapper-2|Medium|6|4|Wrapper-2 does not cut the film cleanly every time|Blade turned round.|Fit a new blade.
task|Line 6|Checkweigher-1|Medium|3|3|Checkweigher-1 calibration due Thursday||QA, Thursday.
task|Line 6||Medium|2|2|Cartons for SKU 91-C running low, please check with the warehouse how many pallets are left and whether the Friday delivery is still coming|Half a pallet left.|Warehouse, first hour.
task||Compressor-1|Medium|4|3|Compressor-1 service is overdue|Contractor asked for a date.|Chase the contractor.
task|||Low|26|25|Tidy the spare parts cage||
`;
const FIXED = `
breakdown|Line 1|Capper-1|2|Capper-1 jammed on a broken cap|Removed the broken cap and cleaned the chute.
breakdown|Line 1|Filler-1|3|Filler-1 level sensor false alarm|Wiped the sensor, alarm cleared.
breakdown|Line 2|Wrapper-1|1|Wrapper-1 film roll ran out mid pallet|New roll fitted.
breakdown|Line 2|Label-printer-2|2|Label-printer-2 offline|Restarted the print server.
breakdown|Line 3|Moulder-06|1|Moulder-06 hopper bridged|Cleared the bridge and lowered the dryer temperature by 5 degrees.
breakdown|Line 3|Chiller-1|3|Chiller-1 tripped|Reset the breaker.
quality-hold|Line 3|Moulder-05|2|Quality hold: scratches on batch 4469|QA released all but 40 pcs.
breakdown|Line 4|Moulder-11|1|Moulder-11 ejector pin stuck|Cleaned and greased the pin.
breakdown|Line 4|Moulder-12|2|Moulder-12 heater band 2 alarm|Tightened the terminal.
task|Line 4||1|Mould change to tool T-187|Done in 50 minutes, first parts approved.
line-down|Line 5|Press-3|2|Press-3 stopped on low oil|Topped up 6 litres. Find out where it went.
breakdown|Line 5|Robot-4|1|Robot-4 gripper air leak|Changed the air fitting.
safety|Line 6||2|Broken pallet with nails showing by Line 6|Pallet scrapped, floor swept.
breakdown|Line 6|Case-sealer-1|1|Case-sealer-1 glue too cold|Waited for it to heat up, then restarted.
task|Line 6||3|Carton delivery for SKU 90-A|Received 4 pallets.
`;
const WHO = ['Siti (afternoon supervisor)', 'Raj (night supervisor)', 'Ahmad (maintenance)', 'Mei Ling (quality)', 'Farah (Line 5 lead)'];
const rows = (t) => t.trim().split('\n').map((l) => l.split('|').map((x) => x.trim()));
const shift = getPreviousShift(new Date());
const SHIFT = shift.end - shift.start;
// Spread inside the shift, so cards do not all carry the same minute.
const ago = (shifts, n) => new Date(shift.end.getTime() - shifts * SHIFT + ((n * 37) % 400) * 60000 + 600000).toISOString();

const answersFor = (kind, title, note, next) => {
  const a = { hazard: title, where: 'At the machine.', what: title, wrong: title, product: title, running: 'Running at reduced speed', done: note || 'Nothing yet.', next };
  return Object.fromEntries(templateById(kind).fields.map((f) => [f.id, a[f.id] ?? '']).filter(([, v]) => v));
};
function build(kind, line, machine, priority, title, note, next, n) {
  const by = WHO[n % WHO.length];
  const template = templateById(kind);
  return {
    fields: {
      project: { key: PROJECT },
      summary: title,
      issuetype: { name: env.ISSUE_TYPE || 'Task' },
      labels: [LABEL, kind !== 'task' && kind, machine && machineLabel(machine)].filter(Boolean),
      ...(line ? { components: [{ name: line }] } : {}),
      description: next ? describeItem({ template, line, machine, answers: answersFor(kind, title, note, next) }, { by }) : adf(title),
      priority: { name: priority || 'Medium' },
    },
    comment: note ? `${by}: ${note}` : null,
  };
}
const items = [
  ...rows(OPEN).map(([kind, line, machine, pr, opened, touched, title, note, next], n) => {
    const openedAt = ago(+opened, n);
    const occurredAt = +touched === +opened ? openedAt : ago(+touched, n);
    return { ...build(kind, line, machine, pr, title, note, next, n), prop: { openedAt, occurredAt } };
  }),
  ...rows(FIXED).map(([kind, line, machine, when, title, fix], n) => {
    const resolvedAt = new Date(+new Date(ago(+when, n)) + 40 * 60000).toISOString();
    return { ...build(kind, line, machine, '', title, fix, '', n), done: true, prop: { openedAt: ago(+when, n), occurredAt: resolvedAt, resolvedAt } };
  }),
];
console.log(`${items.length} issues: ${items.filter((i) => !i.done).length} open, ${items.filter((i) => i.done).length} fixed`);
if (process.argv.includes('--dry')) process.exit(0);

const BASE = new URL(env.JIRA_BASE_URL).origin;
const AUTH = `Basic ${Buffer.from(`${env.JIRA_EMAIL}:${env.JIRA_API_TOKEN}`).toString('base64')}`;
async function call(method, path, body) {
  for (let attempt = 0; ; attempt += 1) {
    const res = await fetch(`${BASE}${path}`, {
      method,
      headers: { Authorization: AUTH, Accept: 'application/json', 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (res.status === 429 && attempt < 5) {
      await new Promise((r) => setTimeout(r, (Number(res.headers.get('retry-after')) || 5) * 1000));
      continue;
    }
    const text = await res.text();
    if (!res.ok) throw Object.assign(new Error(`${method} ${path} → ${res.status}: ${text.slice(0, 300)}`), { status: res.status });
    return text ? JSON.parse(text) : null;
  }
}
async function remove() {
  const gone = new Set();
  for (;;) {
    const found = await call('POST', '/rest/api/3/search/jql', { jql: `project = "${PROJECT}" AND labels = "${LABEL}"`, fields: ['labels'], maxResults: 100 });
    // Checked again on the issue itself: only ever delete what this script made.
    const left = (found.issues ?? []).filter((i) => !gone.has(i.key) && i.fields.labels.includes(LABEL));
    if (!left.length) return gone.size;
    for (const i of left) {
      await call('DELETE', `/rest/api/3/issue/${i.key}`).catch((err) => {
        if (err.status !== 404) throw err;
      });
      gone.add(i.key);
    }
  }
}

console.log(`On ${BASE}, project ${PROJECT}. Taken away: ${await remove()}`);
const components = await call('GET', `/rest/api/3/project/${PROJECT}/components`);
if (process.argv.includes('--remove')) {
  for (const c of components.filter((x) => OWN_LINES.includes(x.name) && x.description === LABEL)) await call('DELETE', `/rest/api/3/component/${c.id}`);
  process.exit(0);
}
for (const name of OWN_LINES) {
  if (!components.some((c) => c.name === name)) await call('POST', '/rest/api/3/component', { name, project: PROJECT, description: LABEL });
}
const keys = [];
for (const item of items) {
  const { key } = await call('POST', '/rest/api/3/issue', { fields: item.fields });
  await call('PUT', `/rest/api/3/issue/${key}/properties/vicis`, { ...item.prop, seedComments: item.comment ? 1 : 0 });
  if (item.comment) await call('POST', `/rest/api/3/issue/${key}/comment`, { body: adf(item.comment) });
  if (item.done) {
    const { transitions } = await call('GET', `/rest/api/3/issue/${key}/transitions`);
    const done = transitions.find((t) => t.to?.statusCategory?.key === 'done');
    if (done) await call('POST', `/rest/api/3/issue/${key}/transitions`, { transition: { id: done.id } });
  }
  keys.push(key);
}
console.log(`Added ${keys[0]} to ${keys.at(-1)}`);
