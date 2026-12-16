// The demo story: a night shift on a plastics moulding floor, plus the plant's history.
// Used by `npm run seed` and by the in-app "Set up demo data" button, so both create the same data.
import { formatLocal } from './shifts.js';
import { describeItem, templateById } from './templates.js';

export const SEED_LABEL = 'vicis-seed';
export const DEMO_PROJECT_NAME = 'Plant Floor';
export const DEMO_SPACE_NAME = 'Plant';

const H = 60 * 60 * 1000;
const D = 24 * H;

// Outgoing and earlier supervisors (comments are posted by whoever runs the setup, so we sign them).
const RAJ = 'Raj (outgoing supervisor)';
const SITI = 'Siti (previous shift)';
const AHMAD = 'Ahmad (maintenance)';
const MEI = 'Mei Ling (quality)';

/** The demo issues, anchored on `shift` (the shift that just ended). Offsets are from its start. */
export function demoStory(shift) {
  const s = shift.start.getTime();
  const at = (offsetMs) => new Date(s + offsetMs).toISOString();
  const t = (offsetMs) => formatLocal(new Date(s + offsetMs)).split(', ')[1];

  return [
    // ── This shift ──
    {
      summary: 'Moulder-07 overheating, barrel zone 3 alarm',
      line: 'Line 3',
      // Made-up photos (#199): with the oil leak's, more than four, so the board shows "+N more".
      photos: ['moulder-07-barrel-demo.jpg', 'moulder-07-alarm-demo.jpg', 'moulder-07-filter-demo.jpg'],
      // Not line-down: the moulder restarted at 80% speed, so Line 3 is on watch, not stopped (#40).
      labels: ['breakdown', 'machine-moulder-07'],
      priority: 'Highest',
      openedAt: at(4 * H + 10 * 60 * 1000),
      occurredAt: at(5 * H + 40 * 60 * 1000),
      template: 'breakdown',
      machine: 'Moulder-07',
      by: RAJ,
      answers: {
        wrong: `Barrel zone 3 over-temperature alarm. Zone 3 hit 265°C at ${t(4 * H + 10 * 60 * 1000)}.`,
        running: 'Running at reduced speed',
        done: 'Line 3 stopped. Maintenance cleaned the barrel cooling fan filter (half blocked) and restarted at 80% speed.',
        next: `Check thermocouple TC-3 by ${t(shift.end.getTime() - s + 2 * H)}. Keep Moulder-07 at 80% until it passes.`,
      },
      comments: [
        `${RAJ}: Zone 3 hit 265°C at ${t(4 * H + 10 * 60 * 1000)}. Stopped the line, called maintenance.`,
        `${AHMAD}: Cleaned the barrel cooling fan filter, it was half blocked. Restarted at 80% speed as a temporary fix. Thermocouple TC-3 reading looks jumpy. Needs a proper check by ${t(shift.end.getTime() - s + 2 * H)}. Stay at 80% until it passes.`,
      ],
    },
    {
      summary: 'Hydraulic oil leak on walkway beside Conveyor-2',
      line: 'Line 1',
      labels: ['safety', 'machine-conveyor-2'],
      priority: 'High',
      openedAt: at(1 * H + 30 * 60 * 1000),
      occurredAt: at(2 * H),
      template: 'safety',
      machine: 'Conveyor-2',
      by: RAJ,
      answers: {
        hazard: 'Hydraulic oil on the main walkway. Slip hazard.',
        where: 'Line 1, walkway beside Conveyor-2. Source looks like the tensioner hydraulic line.',
        safe: 'Cones and absorbent down, walkway taped off.',
        next: 'Facilities to fix the leak (ticket raised). Check the tape and absorbent at the start of each shift until then.',
      },
      // Made-up photos (#199), so a new board shows what photos for the next shift look like.
      // Listed lead first: the wide shot.
      photos: ['oil-leak-conveyor-2-demo.jpg', 'oil-leak-hose-fitting-demo.jpg', 'oil-leak-pads-demo.jpg'],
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
      template: 'quality-hold',
      machine: 'Moulder-07',
      by: MEI,
      answers: {
        product: 'Cap housing, batch 4471, from Moulder-07.',
        held: '1,200 pcs quarantined in the red cage.',
        defect: 'Short shots in the hourly sample. Likely linked to the zone 3 overheating.',
        next: 'QA to re-inspect. Do not release until QA signs it off.',
      },
      comments: [`${MEI}: 1,200 pcs quarantined in the red cage. Likely linked to the overheating. Parts made since the restart passed first-off approval. Do not release the held ones until QA re-inspects.`],
    },
    {
      summary: 'Resin dryer 2 running low on ABS granules',
      line: 'Line 3',
      labels: ['machine-dryer-2'],
      priority: 'Medium',
      openedAt: at(6 * H + 30 * 60 * 1000),
      occurredAt: at(6 * H + 30 * 60 * 1000),
      template: 'task',
      machine: 'Dryer-2',
      by: RAJ,
      answers: {
        what: 'Top up resin dryer 2 with ABS granules.',
        why: 'About 3 hours of material left at the current rate. Line 3 stops when it runs dry.',
        next: 'Stores, first thing. Top-up requested but not delivered yet: chase stores.',
      },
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
      template: 'breakdown',
      machine: 'Label-printer-2',
      by: RAJ,
      answers: {
        wrong: 'Labels jamming at the peel plate.',
        running: 'Stopped',
        done: 'Cleared the jam and replaced the label roll.',
        next: 'Nothing: running fine since.',
      },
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
      template: 'task',
      by: RAJ,
      answers: {
        what: 'Planned changeover of Line 1 to SKU 88-B.',
        next: 'Production team, this shift. First-off approval by QA after the changeover.',
      },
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
      template: 'breakdown',
      machine: 'Conveyor-2',
      by: AHMAD,
      answers: {
        wrong: 'Belt edge fraying on the drive side. It will get worse.',
        running: 'Running normally',
        done: 'Replacement belt ordered, ETA tomorrow.',
        next: 'Inspect the belt edge at each shift start until the new belt is fitted.',
      },
      comments: [`${AHMAD}: Replacement belt ordered, ETA tomorrow. Inspect at each shift start until then.`],
    },
    {
      summary: 'Robot gripper calibration drifting on Line 2 palletiser',
      line: 'Line 2',
      labels: ['machine-palletiser-2'],
      priority: 'Medium',
      openedAt: at(-8 * H + 2 * H),
      occurredAt: at(-8 * H + 5 * H),
      template: 'task',
      machine: 'Palletiser-2',
      by: SITI,
      answers: {
        what: 'Robot gripper calibration is drifting: pallets stack slightly off-centre.',
        why: 'Off-centre stacks can topple in the warehouse.',
        next: 'Book a vendor visit. Re-teaching position 4 helped but did not fix it.',
      },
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
      template: 'breakdown',
      machine: 'Moulder-05',
      by: SITI,
      answers: {
        wrong: 'False low-level alarms from the hopper level sensor.',
        running: 'Running normally',
        done: 'Sensor lens was dusty. Cleaned it and the alarm cleared.',
        next: 'Nothing.',
      },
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
      template: 'line-down',
      machine: 'Moulder-07',
      by: AHMAD,
      answers: {
        what: 'Moulder-07 stopped on a barrel zone 3 over-temperature alarm.',
        cause: 'Failing thermocouple TC-3 giving bad readings, plus a partly blocked barrel cooling fan filter.',
        done: 'Replaced TC-3 and cleaned the filter.',
        next: 'Restart per the Line 3 start-up SOP.',
      },
      comments: [
        `${AHMAD}: Root cause was a failing thermocouple TC-3 giving bad readings, plus a partly blocked barrel cooling fan filter. Replaced TC-3 and cleaned the filter. See Confluence: "Moulder-07 overheating fix".`,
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
      template: 'breakdown',
      machine: 'Moulder-07',
      by: AHMAD,
      answers: {
        wrong: 'Temperature alarm on Moulder-07.',
        running: 'Stopped',
        done: 'The zone 3 barrel cooling fan had tripped. Reset it; temperatures back to normal.',
        next: 'Nothing.',
      },
      comments: [`${AHMAD}: The zone 3 barrel cooling fan had tripped. Reset it, temperatures back to normal.`],
      done: true,
    },
    {
      summary: 'Conveyor-2 belt edge frayed',
      line: 'Line 1',
      labels: ['breakdown', 'machine-conveyor-2'],
      priority: 'Medium',
      openedAt: at(-20 * D),
      occurredAt: at(-20 * D + 2 * H),
      resolvedAt: at(-20 * D + 2 * H),
      template: 'breakdown',
      machine: 'Conveyor-2',
      by: AHMAD,
      answers: {
        wrong: 'Belt edge fraying on the drive side.',
        running: 'Running normally',
        done: 'Belt was tracking off-centre and rubbing the side guide. Re-tracked it and moved the guide out 5 mm.',
        next: 'Replace the belt if the edge frays again.',
      },
      comments: [`${AHMAD}: Belt was tracking off-centre and rubbing the side guide. Re-tracked it and moved the guide out 5 mm. Replace the belt if the edge frays again.`],
      done: true,
    },
  ];
}

/** Plant-memory pages. Labels let Vicis find a page from a machine or line (see findPlantMemory). */
export const DEMO_PAGES = [
  {
    title: 'Moulder-07 overheating fix',
    labels: ['machine-moulder-07', 'line-3', 'plant-memory'],
    body: '<p>Symptom: barrel zone 3 over-temperature alarm, short shots.</p><p>Check in this order:</p><ol><li>Barrel cooling fan filter: clean if more than a third blocked.</li><li>Thermocouple TC-3: compare against a handheld probe. Replace if off by more than 5°C.</li><li>Zone 3 cooling fan: check it has not tripped.</li></ol><p>Run at 80% speed until TC-3 is verified.</p>',
  },
  {
    title: 'Line 3 SOP: Moulder start-up after a stop',
    labels: ['line-3', 'machine-moulder-07', 'plant-memory'],
    body: '<ol><li>Confirm all zone temperatures are within ±5°C of setpoint.</li><li>Purge 3 shots.</li><li>QA first-off approval before releasing product.</li></ol>',
  },
];

/** Atlassian Document Format for plain paragraphs. */
export const adf = (...paragraphs) => ({
  type: 'doc',
  version: 1,
  content: paragraphs.map((p) => ({ type: 'paragraph', content: [{ type: 'text', text: p }] })),
});

/** Jira create-issue fields for one story item. */
export function issueFields(item, { projectKey, issueType = 'Task', withPriority = true }) {
  return {
    project: { key: projectKey },
    summary: item.summary,
    issuetype: { name: issueType },
    labels: [...item.labels, SEED_LABEL],
    components: [{ name: item.line }],
    description: item.answers
      ? describeItem({ template: templateById(item.template), line: item.line, machine: item.machine, answers: item.answers }, { by: item.by })
      : adf(item.description),
    ...(withPriority ? { priority: { name: item.priority } } : {}),
  };
}

/** The `vicis` issue property: real event dates, since Jira can't back-date an issue. */
export const eventProperty = (item) => ({
  openedAt: item.openedAt,
  occurredAt: item.occurredAt,
  ...(item.resolvedAt ? { resolvedAt: item.resolvedAt } : {}),
  // The story's own comments; any comment after these is real activity (e.g. a note someone adds while trying it).
  seedComments: item.comments?.length ?? 0,
});

/**
 * Notes Raj, the outgoing night supervisor, leaves for the next shift, so a fresh demo shows both
 * sides of the handover. `match` finds the issue in the built brief by its summary.
 */
export function demoNotes(shift) {
  const at = (minsBeforeEnd) => new Date(shift.end.getTime() - minsBeforeEnd * 60 * 1000).toISOString();
  return [
    {
      match: 'Moulder-07 overheating, barrel zone 3',
      by: 'Raj (outgoing supervisor)',
      at: at(25),
      text: 'Moulder-07 is on 80% speed after the zone 3 trip. Keep it there until Ahmad has checked TC-3, even if the alarm stays quiet.',
    },
    {
      match: 'Resin dryer 2',
      by: 'Raj (outgoing supervisor)',
      at: at(15),
      text: 'Stores promised the ABS granules for Dryer 2 in your first hour. If they are not here by then, call them: Line 3 stops when it runs dry.',
    },
  ];
}
