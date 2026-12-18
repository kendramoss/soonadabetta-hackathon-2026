// Pure handover logic: turns Jira issues into a deterministic shift brief.
// No AI here on purpose, so the Shift Board never depends on a model being available.
import { noteWriter, peopleOf } from './people.js';
import { CONFIG, parseCategoryLabels } from './config.js';
import { shiftLabel } from './shifts.js';
import { nextStepOf } from './templates.js';

const CATEGORY_WEIGHT = {
  safety: 100,
  'line-down': 90,
  'quality-hold': 70,
  breakdown: 60,
  task: 20,
};

const CATEGORY_LABEL = {
  safety: 'Safety',
  'line-down': 'Line down',
  'quality-hold': 'Quality hold',
  breakdown: 'Breakdown',
  task: 'Task',
};

// Big enough that, within one category, a Highest item new this shift outranks an older
// Medium one (age adds at most 25), and still below the 100-point gap between categories.
const PRIORITY_BONUS = { highest: 30, high: 15 };

/** Flatten Atlassian Document Format (or a plain string) to text. */
export function adfToText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (node.type === 'text') return node.text ?? '';
  const children = (node.content ?? []).map(adfToText).join(node.type === 'doc' ? '\n' : '');
  return node.type === 'paragraph' ? `${children}\n` : children;
}

/** Shown for an issue filed without a line. Not "Unassigned": that reads as nobody working on it. */
export const NO_LINE = 'No line';

/** Start of the comments Vicis Works posts by itself (see services/handover.js). */
export const AUTO_PREFIX = 'Vicis Works (automatic):';

function categorise(labels, typeName) {
  const set = new Set(labels.map((l) => l.toLowerCase()));
  const type = (typeName ?? '').toLowerCase();
  // The plant's own labels (Plant settings) count as the built-in ones; the most serious wins.
  let own = {};
  try {
    own = parseCategoryLabels(CONFIG.categoryLabels);
  } catch {
    own = {};
  }
  for (const l of [...set]) if (own[l]) set.add(own[l]);
  if (own[type]) set.add(own[type]);
  if (set.has('safety') || type === 'safety') return 'safety';
  if (set.has('line-down')) return 'line-down';
  if (set.has('quality-hold') || type === 'quality hold') return 'quality-hold';
  if (set.has('breakdown') || type === 'breakdown') return 'breakdown';
  return 'task';
}

/**
 * Normalise a raw Jira issue (REST v3 search result) into the shape the brief uses.
 * The optional `vicis` issue property lets seed data carry realistic timestamps,
 * since Jira does not let you back-date `created`.
 * Comments only some roles or groups may see are left out, because everyone on the project reads the
 * handover (#256); `restricted: true` keeps them, for a check that shows nobody their text.
 */
export function normaliseIssue(raw, siteUrl = '', { restricted = false } = {}) {
  const f = raw.fields ?? {};
  const prop = raw.properties?.vicis ?? {};
  const labels = f.labels ?? [];
  const machineLabel = labels.find((l) => l.toLowerCase().startsWith('machine-'));
  const allComments = (f.comment?.comments ?? []).filter((c) => restricted || !c.visibility);
  // Vicis's own automatic comments (repeat-failure warnings) are not people's notes or fixes.
  const comments = allComments.filter((c) => !adfToText(c.body).startsWith(AUTO_PREFIX));
  // "How it was fixed" is the last real comment: not a bare status message ("Done", "Closed") or Jira Automation.
  const STATUS_ONLY = /^(done|closed|resolved|fixed|ok|completed?|moved to .*|status changed.*|transitioned.*)[.!]?$/i;
  const real = comments.filter(
    (c) => !STATUS_ONLY.test(adfToText(c.body).trim()) && !/^automation for jira$/i.test(c.author?.displayName ?? ''),
  );
  const last = real[real.length - 1];
  // Activity: the story's event time (seed data) or Jira's updated time, plus any real comment
  // (comments after the seed story's own ones).
  const realComments = comments.slice(prop.seedComments ?? 0);
  const activityTimes = [prop.occurredAt ?? f.updated, ...realComments.map((c) => c.created)].filter(Boolean);
  const done = f.status?.statusCategory?.key === 'done';
  return {
    key: raw.key,
    url: siteUrl ? `${siteUrl.replace(/\/$/, '')}/browse/${raw.key}` : `/browse/${raw.key}`,
    summary: f.summary ?? '',
    category: categorise(labels, f.issuetype?.name),
    line: f.components?.[0]?.name ?? NO_LINE,
    machine: machineLabel ? machineLabel.slice('machine-'.length) : null,
    status: f.status?.name ?? 'Unknown',
    done,
    priority: f.priority?.name ?? null,
    assignee: f.assignee?.displayName ?? null,
    openedAt: prop.openedAt ?? f.created ?? null,
    lastActivityAt: activityTimes.reduce((a, t) => (!a || new Date(t) > new Date(a) ? t : a), null),
    activityTimes,
    // Jira keeps only the latest change, so one made after the shift hides any made during it.
    updatedAt: prop.occurredAt ? null : f.updated ?? null,
    resolvedAt: done ? prop.resolvedAt ?? f.resolutiondate ?? f.updated ?? null : null,
    // Capped so a busy plant's brief stays well inside Forge storage limits.
    lastComment: last ? clip(adfToText(last.body).trim(), 500) : null,
    lastCommentBy: last?.author?.displayName ?? null,
    // A note someone left through the app: the app is the author in Jira, and the text starts with the name.
    ...(last?.author?.accountType === 'app' && noteWriter(adfToText(last.body).trim()) ? { noteBy: noteWriter(adfToText(last.body).trim()) } : {}),
    // What the next shift must do, shown on the board as each Must know item is read.
    next: clip(nextStepOf(f.description) ?? '', 200) || null,
    // Someone has commented since it was raised, so the step may be out of date: the board says so.
    nextOld: realComments.length > 0,
    photos: photosOf(f.attachment),
    // Whose names are above: taken off and kept once per handover before it is stored (#176).
    people: peopleOf(f.assignee, last?.author, ...photoFiles(f.attachment).map((a) => a.author)),
  };
}

/** The picture attachments shown for an issue, newest first. */
export const photoFiles = (attachments, max = MAX_PHOTOS) =>
  (attachments ?? [])
    .filter((a) => /^image\//i.test(a?.mimeType ?? '') && a.id)
    .sort((a, b) => String(b.created ?? '').localeCompare(String(a.created ?? '')))
    .slice(0, max);

/** The demo story's photo file names (src/lib/demoPhoto.js); kept here so the brief doesn't load the pictures. */
export const DEMO_PHOTO_NAMES = [
  'oil-leak-conveyor-2-demo.jpg',
  'oil-leak-hose-fitting-demo.jpg',
  'oil-leak-pads-demo.jpg',
  'moulder-07-barrel-demo.jpg',
  'moulder-07-alarm-demo.jpg',
  'moulder-07-filter-demo.jpg',
];
/** Over this, cards show Jira's thumbnail (always 200 px wide) instead of downloading the photo (#233). */
export const BIG_PHOTO = 400 * 1024;
/** Max photos kept per issue: the board shows a few; the rest are on the Jira issue. */
export const MAX_PHOTOS = 4;
/**
 * Image attachments, newest first: only ids and names are kept. The board loads each picture
 * through the person's own Jira session, so Jira's permissions apply to it (#169).
 */
export function photosOf(attachments, max = MAX_PHOTOS) {
  return photoFiles(attachments, max).map((a) => {
    // Added by an app, so by Set up demo data (src/lib/demoPhoto.js): say "Demo photo", not the app's name
    // and the setup time, which would read as if it was taken after the shift it belongs to.
    const demo = a.author?.accountType === 'app' || DEMO_PHOTO_NAMES.includes(a.filename);
    return { id: String(a.id), name: clip(String(a.filename ?? 'photo'), 60), by: demo ? null : (a.author?.displayName ?? null), at: demo ? null : (a.created ?? null), demo, ...(a.size > BIG_PHOTO ? { big: true } : {}) };
  });
}

const ms = (iso) => (iso ? new Date(iso).getTime() : NaN);
const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const activeIn = (issue, start, end) => (issue.activityTimes ?? [issue.lastActivityAt]).some((t) => within(t, start, end));
const within = (iso, start, end) => {
  const t = ms(iso);
  return t >= start && t < end;
};

// Shift length comes from the plant's pattern (8 or 12 hours), via the shift being built.
let shiftLengthMs = 8 * 60 * 60 * 1000;
function shiftsOpen(issue, shiftEnd) {
  const opened = ms(issue.openedAt);
  if (Number.isNaN(opened)) return 1;
  return Math.max(1, Math.ceil((shiftEnd - opened) / shiftLengthMs));
}

// Category dominates (x10 keeps every tier ahead of the max 65 bonus points),
// so a safety issue always outranks a line-down, whatever its priority or age.
function score(issue, start, end) {
  let s = (CATEGORY_WEIGHT[issue.category] ?? 0) * 10;
  s += PRIORITY_BONUS[(issue.priority ?? '').toLowerCase()] ?? 0;
  if (activeIn(issue, start, end) || within(issue.openedAt, start, end)) s += 10;
  s += Math.min(25, (shiftsOpen(issue, end) - 1) * 5);
  return s;
}

function reasonFor(issue, start, end) {
  const parts = [CATEGORY_LABEL[issue.category]];
  if (issue.machine) parts.push(issue.machine);
  const n = shiftsOpen(issue, end);
  if (ms(issue.openedAt) < start) parts.push(`open ${n} shifts`);
  else parts.push('new this shift');
  return parts.join(' · ');
}

// Line state is about production, not hazards: only a line-down issue stops a line.
// A safety issue, breakdown or quality hold puts it on watch; safety is also flagged on its own.
const WATCH = new Set(['safety', 'breakdown', 'quality-hold']);

/** @param rankedOpen open issues, highest score first, so each line's headline is its top issue. */
function lineStatuses(rankedOpen, cfg) {
  const names = [...new Set([...cfg.lines, ...rankedOpen.map((i) => i.line)])].filter(
    (n) => n !== NO_LINE || rankedOpen.some((i) => i.line === NO_LINE),
  );
  // Always in the same place: the plant's own order, then any other lines by name, "No line" last.
  const place = (n) => (n === NO_LINE ? Infinity : cfg.lines.includes(n) ? cfg.lines.indexOf(n) : cfg.lines.length);
  names.sort((a, b) => (place(a) === place(b) ? a.localeCompare(b, 'en', { numeric: true }) : place(a) - place(b)));
  return names.map((line) => {
    const issues = rankedOpen.filter((i) => i.line === line);
    const down = issues.filter((i) => i.category === 'line-down');
    const watch = issues.filter((i) => WATCH.has(i.category));
    const status = down.length ? 'red' : watch.length ? 'amber' : 'green';
    const headline = (down[0] ?? watch[0])?.summary ?? 'Running normally';
    const safety = issues.filter((i) => i.category === 'safety').length;
    return { line, status, headline, openCount: issues.length, safety };
  });
}

/**
 * Build the handover brief for one shift.
 * @param {{ issues: object[], shift: {key,id,name,start,end}, now?: Date, siteUrl?: string, cfg?: object }} args
 */
export function buildBrief({ issues, shift, now = new Date(), siteUrl = '', cfg = CONFIG }) {
  const start = shift.start.getTime();
  const end = shift.end.getTime();
  shiftLengthMs = end - start;
  // Only issues that existed by the end of the shift are part of its story.
  const existed = issues.filter((i) => Number.isNaN(ms(i.openedAt)) || ms(i.openedAt) < end);

  // Open at handover time = not done, or done only after the shift ended.
  const openAtHandover = existed.filter((i) => !i.done || ms(i.resolvedAt) >= end);

  const rank = (list) =>
    [...list]
      .map((i) => ({
        ...i,
        score: score(i, start, end),
        reason: reasonFor(i, start, end),
        shiftsOpen: shiftsOpen(i, end),
        isNew: !(ms(i.openedAt) < start),
        // Gap check: carried in from an earlier shift and nobody touched it during this one. Changed
        // since the shift ended = we can't tell, so it isn't called out.
        quiet: !i.done && ms(i.openedAt) < start && !activeIn(i, start, end) && !(ms(i.updatedAt) >= end),
      }))
      .sort((a, b) => b.score - a.score || ms(a.openedAt) - ms(b.openedAt));

  // A safety issue raised since the shift ended is not part of its story, but whoever takes over now
  // must know it too (#258): also open, also on Must know, and without an age that reads as that shift's.
  const raisedLater = issues.filter((i) => i.category === 'safety' && !i.done && ms(i.openedAt) >= end);
  const later = new Set(raisedLater.map((i) => i.key));
  const atHandover = rank(openAtHandover);
  const ranked = rank([...openAtHandover, ...raisedLater]).map((i) =>
    later.has(i.key)
      ? { ...i, afterShift: true, isNew: null, shiftsOpen: null, reason: [CATEGORY_LABEL.safety, i.machine, 'raised after the shift'].filter(Boolean).join(' · ') }
      : i,
  );
  // Must know (#127): the plant's top N, plus every open item in the always-categories, plus any
  // item open long enough. Safety is always in: the read-and-sign gate must never let a safety
  // issue through unread, whatever the settings say.
  const top = Number.isInteger(cfg.mustKnowTop) ? cfg.mustKnowTop : 3;
  const always = new Set(['safety', ...(cfg.mustKnowAlways ?? ['line-down'])]);
  const after = Number(cfg.mustKnowAfterShifts) || 0;
  // The top N come from what the shift left, so a later safety issue adds to the list and pushes nothing off it.
  const must = new Set(atHandover.filter((i, n) => n < top || always.has(i.category) || (after > 0 && i.shiftsOpen >= after)).map((i) => i.key));
  const mustKnow = ranked.filter((i) => must.has(i.key) || later.has(i.key));
  const carryOvers = ranked
    .filter((i) => ms(i.openedAt) < start)
    .sort((a, b) => b.shiftsOpen - a.shiftsOpen || b.score - a.score);
  const newThisShift = existed.filter((i) => within(i.openedAt, start, end));
  const resolvedThisShift = existed.filter((i) => i.done && within(i.resolvedAt, start, end));

  return {
    version: 1,
    generatedAt: now.toISOString(),
    siteUrl,
    shift: {
      key: shift.key,
      id: shift.id,
      name: shift.name,
      label: shiftLabel(shift, cfg),
      start: shift.start.toISOString(),
      end: shift.end.toISOString(),
    },
    lines: lineStatuses(ranked, cfg),
    // What the handover itself is missing: open items nobody updated during the shift.
    gaps: ranked.filter((i) => i.quiet).map((i) => ({ key: i.key, summary: i.summary, category: i.category, shiftsOpen: shiftsOpen(i, end) })),
    // Everything still open at handover, ranked. mustKnow and carryOvers are views of this.
    open: ranked,
    mustKnow,
    carryOvers,
    newThisShift,
    resolvedThisShift,
    counts: {
      open: ranked.length,
      new: newThisShift.length,
      resolved: resolvedThisShift.length,
      carriedOver: carryOvers.length,
      quiet: ranked.filter((i) => i.quiet).length,
      safety: ranked.filter((i) => i.category === 'safety').length,
      // Counted in open and safety, but not left by this shift.
      ...(later.size ? { afterShift: later.size } : {}),
    },
  };
}

/** The most items one handover carries, and the most raised or fixed items it lists. */
export const MAX_ITEMS = 300;
const MAX_SHIFT_ITEMS = 100;

/**
 * Keep a very busy plant's handover to MAX_ITEMS (#168), so it fits storage and the board stays
 * quick. The lowest-ranked open items go first; Must know is never cut. Line status and counts were
 * worked out from every item read. `unread`: open items past the search limit (null = not known).
 */
export function limitBrief(brief, { unread = 0, searched = 1000, max = MAX_ITEMS } = {}) {
  const resolvedThisShift = brief.resolvedThisShift.slice(0, MAX_SHIFT_ITEMS);
  const newThisShift = brief.newThisShift.slice(0, MAX_SHIFT_ITEMS);
  const must = new Set(brief.mustKnow.map((i) => i.key));
  let room = Math.max(0, max - resolvedThisShift.length - must.size);
  const open = brief.open.filter((i) => must.has(i.key) || room-- > 0);
  const cut = brief.open.length - open.length;
  const limited = cut || unread !== 0 ? { limitNote: limitNote(cut, unread, searched) } : {};
  const kept = new Set(open.map((i) => i.key));
  const keep = (list) => list.filter((i) => kept.has(i.key));
  return { ...brief, open, carryOvers: keep(brief.carryOvers), gaps: keep(brief.gaps), newThisShift, resolvedThisShift, ...limited };
}

/** One line for people: how many open items are not in the handover. */
function limitNote(cut, unread, searched) {
  const n = cut + (unread ?? 0);
  const items = unread === null ? 'Some open items are' : `${n} more open item${n === 1 ? ' is' : 's are'}`;
  return unread === 0
    ? `${items} not in this handover. Every Must know item is.`
    : `${items} not in this handover. Vicis Works reads the ${searched.toLocaleString('en-US')} latest updated items, so check Jira for older ones.`;
}

/** Everything a reader should be told is missing from a handover, or null. */
export const leftOutNote = (brief) =>
  [brief.limitNote, brief.storedTrim?.dropped ? trimNote(brief.storedTrim.dropped) : null].filter(Boolean).join(' ') || null;

/** What to tell people when the stored handover left out its lowest-ranked open items (#115). */
export const trimNote = (n) =>
  `${n} lower-ranked open item${n === 1 ? ' was' : 's were'} left out of this stored handover to fit storage. ` +
  'The Open problems tab on the Shift Board shows them.';

/** Carry-overs, gaps, and raised or fixed items an agent gets in one brief; the rest are counted (#225). */
const AGENT_LIST = 10;

/** For agents: a safety issue that came after the shift this handover is about (#258). */
export const laterMark = (i) => (i.afterShift ? { raisedAfterShift: true } : {});

/** A compact version for Rovo actions, so the agent gets signal, not noise. Must know is never cut. */
export function summariseForAgent(brief) {
  const must = new Set(brief.mustKnow.map((i) => i.key));
  // Most urgent first: by age, old small tasks would push out this week's breakdowns and quality holds.
  const others = brief.carryOvers.filter((i) => !must.has(i.key)).sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  const gaps = brief.gaps ?? [];
  const raised = brief.newThisShift ?? [];
  const short = (i) => ({ key: i.key, summary: i.summary, category: CATEGORY_LABEL[i.category], line: i.line, machine: i.machine, shiftsOpen: i.shiftsOpen, ...laterMark(i) });
  const cut = (list, what) => (list.length > AGENT_LIST ? [`${what}: the first ${AGENT_LIST} of ${list.length}.`] : []);
  const partial = [
    ...(brief.carryOvers.length > others.length ? ['Must know items are also still open; carryOvers does not repeat them.'] : []),
    ...(others.length > AGENT_LIST ? [`carryOvers: the ${AGENT_LIST} most urgent of ${others.length}. For the rest, call get-carry-overs with a line.`] : []),
    ...cut(gaps, 'gaps'),
    ...cut(raised, 'newThisShift'),
    ...cut(brief.resolvedThisShift, 'resolvedThisShift'),
  ];
  const slim = (i) => ({
    key: i.key,
    summary: i.summary,
    category: CATEGORY_LABEL[i.category],
    line: i.line,
    machine: i.machine,
    status: i.status,
    assignee: i.assignee,
    shiftsOpen: i.shiftsOpen,
    ...laterMark(i),
    latestNote: i.lastComment,
    url: i.url,
    ...(i.seenBefore ? { happenedBefore: i.seenBefore } : {}),
    ...(i.quiet ? { noUpdateThisShift: true } : {}),
  });
  return {
    shift: brief.shift.label,
    generatedAt: brief.generatedAt,
    lines: brief.lines,
    mustKnow: brief.mustKnow.map(slim),
    openSafetyIssues: (brief.open ?? brief.mustKnow).filter((i) => i.category === 'safety').map(short),
    carryOvers: others.slice(0, AGENT_LIST).map(slim),
    // Raised during this shift (open or already resolved). Empty means nothing new was logged.
    newThisShift: raised.slice(0, AGENT_LIST).map((i) => ({ key: i.key, summary: i.summary, line: i.line, done: i.done })),
    resolvedThisShift: brief.resolvedThisShift.slice(0, AGENT_LIST).map((i) => ({ key: i.key, summary: i.summary, line: i.line })),
    // Always the full numbers, whatever the lists above leave out.
    counts: brief.counts,
    ...(partial.length ? { partial } : {}),
    // A busy plant's stored handover may leave out its lowest-ranked items (#115): say so.
    ...(leftOutNote(brief) ? { leftOut: leftOutNote(brief) } : {}),
    acknowledgement: brief.acknowledgement ? { displayName: brief.acknowledgement.displayName, at: brief.acknowledgement.at } : null,
    // Open items nobody updated during the shift: ask whether to leave a note on them.
    gaps: gaps.slice(0, AGENT_LIST).map((g) => ({ key: g.key, summary: g.summary, shiftsOpen: g.shiftsOpen })),
    // Written by the outgoing supervisor for this handover (board or Vicis).
    handoverNotes: (brief.notes ?? []).map((n) => ({
      by: n.by,
      at: n.at,
      text: n.text,
      issueKey: n.issueKey,
      ...(n.drafted ? { draftedByVicis: true } : {}),
    })),
    // For a reader in another language (#108): the agent translates, but these stay exactly as written.
    otherLanguages: {
      firstLine: TRANSLATED_FIRST_LINE,
      keepAsWritten: keptNames(brief),
    },
  };
}

/** The line a translated brief starts with, always in English. */
export const TRANSLATED_FIRST_LINE = 'Translated by Ask Vicis. The English in Jira is the record.';

/**
 * Line names in the brief: never translated ("Line 3" stays "Line 3"). Machines are left out: the
 * brief holds them as label ids ("moulder-07"), and agents already keep the names they read.
 */
function keptNames(brief) {
  const names = new Set();
  for (const l of brief.lines ?? []) if (l?.line && l.line !== NO_LINE) names.add(l.line);
  for (const list of [brief.open ?? [], brief.mustKnow ?? [], brief.carryOvers ?? []]) {
    for (const i of list) if (i.line && i.line !== NO_LINE) names.add(i.line);
  }
  return [...names].sort();
}

export { CATEGORY_LABEL };
