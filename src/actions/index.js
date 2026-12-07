// Rovo actions. The same functions back the Rovo agent and the MCP tools.
import { CONFIG } from '../lib/config.js';
import { normaliseIssue, summariseForAgent, CATEGORY_LABEL } from '../lib/brief.js';
import { getPreviousShift, resolveShift } from '../lib/shifts.js';
import { getOrCreateBrief, previewHandover } from '../services/handover.js';
import { getSiteUrl, searchIssues } from '../services/jira.js';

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

export async function shiftBrief(payload = {}) {
  const now = new Date();
  const shift = resolveShift(clean(payload.shift), now);
  if (!shift) {
    return { error: `I don't recognise the shift "${payload.shift}". Use "latest", "current", or a key like 2026-12-07-C.` };
  }
  if (shift.start.getTime() > now.getTime()) return { error: 'That shift has not started yet.' };
  // A shift still in progress gets a live snapshot that is not stored,
  // so the scheduler still builds the real handover when the shift ends.
  const inProgress = shift.end.getTime() > now.getTime();
  const brief = inProgress ? await previewHandover(shift, { now }) : await getOrCreateBrief(shift, { now });
  return { ...summariseForAgent(brief), inProgress };
}

export async function carryOvers(payload = {}) {
  const brief = await getOrCreateBrief(getPreviousShift());
  const line = clean(payload.line).toLowerCase();
  const items = brief.carryOvers.filter((i) => !line || i.line.toLowerCase() === line);
  return {
    shift: brief.shift.label,
    carryOvers: items.map((i) => ({
      key: i.key,
      summary: i.summary,
      category: CATEGORY_LABEL[i.category],
      line: i.line,
      machine: i.machine,
      shiftsOpen: i.shiftsOpen,
      assignee: i.assignee,
      latestNote: i.lastComment,
      url: i.url,
    })),
  };
}

export async function lineHistory(payload = {}) {
  const line = clean(payload.line);
  const machine = clean(payload.machine).toLowerCase().replace(/\s+/g, '-').replace(/^machine-/, '');
  const days = Number.isInteger(payload.days) && payload.days > 0 ? Math.min(payload.days, 365) : 120;
  if (!line && !machine) return { error: 'Tell me a line (e.g. "Line 3") or a machine (e.g. "moulder-07").' };

  const filters = [`project = ${jqlString(CONFIG.projectKey)}`];
  if (line) filters.push(`component = ${jqlString(line)}`);
  if (machine) filters.push(`labels = ${jqlString(`machine-${machine}`)}`);
  const jql = `${filters.join(' AND ')} ORDER BY created DESC`;

  const [raw, siteUrl] = await Promise.all([searchIssues(jql, { max: 100 }), getSiteUrl()]);
  const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
  const issues = raw
    .map((r) => normaliseIssue(r, siteUrl))
    .filter((i) => !i.openedAt || new Date(i.openedAt).getTime() >= cutoff)
    .sort((a, b) => new Date(b.openedAt) - new Date(a.openedAt));

  const now = Date.now();
  return {
    query: { line: line || null, machine: machine || null, days },
    note: 'openedAt / resolvedAt / happened are the real event dates. Jira "created" dates may differ for imported records; ignore them.',
    total: issues.length,
    resolvedBefore: issues.filter((i) => i.done).length,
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
