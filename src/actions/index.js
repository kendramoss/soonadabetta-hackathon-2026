// Rovo actions. The same functions back the Rovo agent and the MCP tools.
import { CONFIG } from '../lib/config.js';
import { NO_LINE, normaliseIssue, laterMark, summariseForAgent, leftOutNote, CATEGORY_LABEL } from '../lib/brief.js';
import { formatLocal, getPreviousShift, resolveShift, shiftLabel } from '../lib/shifts.js';
import { freshBrief, previewHandover, searchWithNew, similarPast } from '../services/handover.js';
import { getSiteUrl } from '../services/jira.js';
import { addShown } from '../services/store.js';
import { findPlantMemory } from '../services/confluence.js';
import { matchMachines, resolveLine } from '../lib/match.js';

/** "41 days ago", "6 hours ago" — so the agent states dates plainly. */
export function ago(iso, now = Date.now()) {
  const t = iso ? new Date(iso).getTime() : NaN;
  if (Number.isNaN(t)) return null;
  const hours = Math.round((now - t) / 3.6e6);
  if (hours < 1) return 'less than an hour ago';
  if (hours < 48) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  return `${Math.round(hours / 24)} days ago`;
}

const clean = (s) => (typeof s === 'string' ? s.trim() : '');
// JQL string literal: escape backslashes and quotes.
const jqlString = (s) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

export async function shiftBrief(payload = {}, accountId = null) {
  const now = new Date();
  const shift = resolveShift(clean(payload.shift), now);
  if (!shift) {
    return { error: `I don't recognise the shift "${payload.shift}". Use "latest", "current", or a key like 2026-12-07-C.` };
  }
  if (shift.start.getTime() > now.getTime()) return { error: 'That shift has not started yet.' };
  // A shift still in progress gets a live snapshot that is not stored,
  // so the scheduler still builds the real handover when the shift ends.
  const inProgress = shift.end.getTime() > now.getTime();
  const brief = inProgress ? await previewHandover(shift, { now }) : await freshBrief(shift, { now });
  if (!brief) return { error: `No handover is stored for the ${shiftLabel(shift)}.` };
  // The person's agent now has the Must know list, so their confirmations can count (#223).
  if (!inProgress && !brief.acknowledgement) {
    await addShown(shift.key, accountId, (brief.mustKnow ?? []).map((i) => i.key)).catch((err) => console.warn('Noting the sent list failed', err?.message ?? err));
  }
  // Who took the turn (and when), so the agent can say whether the incoming supervisor has signed on.
  const ack = brief.acknowledgement;
  const turn = inProgress
    ? { taken: false, note: 'This shift is still in progress; its handover is not given yet.' }
    : ack
      ? { taken: true, by: ack.displayName, at: formatLocal(ack.at) }
      : { taken: false, note: 'Nobody has taken the turn for this handover yet.' };
  return { ...summariseForAgent(brief), turn, inProgress, now: formatLocal(now) };
}

const knownLines = (issues) => [...new Set([...CONFIG.lines, ...issues.map((i) => i.line)])].filter((l) => l && l !== NO_LINE);

/** Items in one get-carry-overs answer. Safety and line-down are always in, even past this. */
const MAX_CARRY = 15;

/** What is still open at the last handover, longest-open first. Optional line filter. */
export async function carryOvers(payload = {}) {
  const brief = await freshBrief(getPreviousShift());
  // Briefs stored before `open` existed only kept carry-overs.
  const all = brief.open ?? brief.carryOvers;
  const asked = clean(payload.line);
  const line = asked ? resolveLine(asked, knownLines(all)) : null;
  if (asked && !line) {
    return {
      shift: brief.shift.label,
      openItems: [],
      note: `There is no line called "${asked}". Lines: ${knownLines(all).join(', ')}.`,
    };
  }
  const items = all
    .filter((i) => !line || i.line === line)
    .sort((a, b) => b.shiftsOpen - a.shiftsOpen || (b.score ?? 0) - (a.score ?? 0));
  // A line's own list comes whole; the whole plant's is the longest open, with how many each line has (#225).
  const urgent = (i) => i.category === 'safety' || i.category === 'line-down';
  let room = line ? Infinity : MAX_CARRY - items.filter(urgent).length;
  const shown = items.filter((i) => urgent(i) || room-- > 0);
  const perLine = {};
  for (const i of items) perLine[i.line] = (perLine[i.line] ?? 0) + 1;
  return {
    shift: brief.shift.label,
    now: formatLocal(new Date()),
    line,
    total: items.length,
    ...(shown.length < items.length
      ? { openPerLine: perLine, partial: `openItems has ${shown.length} of ${items.length}: every safety and line-down item, and the ones open longest. Say so, and call again with a line for all of that line's.` }
      : {}),
    ...(leftOutNote(brief) ? { leftOut: leftOutNote(brief) } : {}),
    carriedOver: items.filter((i) => i.isNew === false || i.shiftsOpen > 1).length,
    openItems: shown.map((i) => ({
      key: i.key,
      summary: i.summary,
      category: CATEGORY_LABEL[i.category],
      line: i.line,
      machine: i.machine,
      shiftsOpen: i.shiftsOpen,
      carriedOver: i.isNew === false || i.shiftsOpen > 1,
      ...laterMark(i),
      happened: ago(i.openedAt),
      assignee: i.assignee,
      latestNote: i.lastComment,
      url: i.url,
    })),
  };
}

export async function lineHistory(payload = {}) {
  const askedLine = clean(payload.line);
  const askedMachine = clean(payload.machine);
  const problem = clean(payload.problem).slice(0, 300);
  const days = Number.isInteger(payload.days) && payload.days > 0 ? Math.min(payload.days, 365) : 120;
  if (!askedLine && !askedMachine && !problem) {
    return { error: 'Tell me a line (e.g. "Line 3"), a machine (e.g. "moulder-07") or the problem in a few words.' };
  }
  // Only the problem in the person's words: past fixes that look like it anywhere in the plant (#107).
  if (!askedLine && !askedMachine) {
    return {
      query: { problem },
      note: 'Suggestions by matching words and machine names, not certain matches. Say why each one matched.',
      looksLike: await similarPast({ key: null, summary: problem, line: null, machine: null, openedAt: null }),
    };
  }

  // JQL narrows to issues with a machine or line label inside the window; names are then matched
  // in code, so "conveyor", "Moulder 7" or "L3" still work. (created is never earlier than the
  // real event time, so this window never drops an issue that the code filter would keep.)
  const jql = `project = ${jqlString(CONFIG.projectKey)} AND created >= -${days}d AND (labels is not EMPTY OR component is not EMPTY) ORDER BY created DESC`;
  const [raw, siteUrl] = await Promise.all([searchWithNew(jql, { max: 1000 }), getSiteUrl()]);
  const all = raw.map((r) => normaliseIssue(r, siteUrl));

  const allMachines = [...new Set(all.map((i) => i.machine).filter(Boolean))].sort();
  const line = askedLine ? resolveLine(askedLine, knownLines(all)) : null;
  const machines = askedMachine ? matchMachines(askedMachine, allMachines) : [];
  const query = { line: line ?? (askedLine || null), machine: askedMachine || null, matchedMachines: machines, days };

  if (askedLine && !line) {
    return { query, total: 0, history: [], note: `There is no line called "${askedLine}". Lines: ${knownLines(all).join(', ')}.` };
  }
  if (askedMachine && !machines.length) {
    return {
      query,
      total: 0,
      history: [],
      note: `No machine on record matches "${askedMachine}". Machines on record: ${allMachines.join(', ') || 'none'}.`,
    };
  }

  const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
  const issues = all
    .filter((i) => !line || i.line === line)
    .filter((i) => !machines.length || machines.includes(i.machine))
    .filter((i) => !i.openedAt || new Date(i.openedAt).getTime() >= cutoff)
    .sort((a, b) => new Date(b.openedAt) - new Date(a.openedAt));

  const shown = new Set(issues.map((i) => i.key));
  const [relatedPages, looksLike] = await Promise.all([
    findPlantMemory({ machines, line }),
    problem
      ? similarPast({ key: null, summary: problem, line, machine: machines[0] ?? null, openedAt: null }, { siteUrl, exclude: [...shown] })
      : [],
  ]);

  const now = Date.now();
  return {
    query,
    note: 'openedAt / resolvedAt / happened are the real event dates. Jira "created" dates may differ for imported records; ignore them.',
    total: issues.length,
    resolvedBefore: issues.filter((i) => i.done).length,
    relatedPages,
    ...(problem ? { looksLike } : {}),
    history: issues.map((i) => ({
      key: i.key,
      summary: i.summary,
      category: CATEGORY_LABEL[i.category],
      line: i.line,
      machine: i.machine,
      status: i.status,
      happened: ago(i.openedAt, now),
      openedAt: i.openedAt,
      resolvedAt: i.resolvedAt,
      handledBy: i.assignee ?? i.lastCommentBy,
      howItWasFixed: i.done ? i.lastComment : null,
      latestNote: i.done ? null : i.lastComment,
      url: i.url,
    })),
  };
}
