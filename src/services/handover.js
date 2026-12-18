import { CONFIG, parseCategoryLabels } from '../lib/config.js';
import { AUTO_PREFIX, buildBrief, limitBrief, normaliseIssue } from '../lib/brief.js';
import { kvs } from '@forge/kvs';
import { getPreviousShift } from '../lib/shifts.js';
import { ISSUE_FIELDS, addComment, countIssues, getSiteUrl, issueTypeNames, projectExists, readIssue, searchIssues, searchPages } from './jira.js';
import { getBrief, getNotes, getTurn, getPublishMark, markPageFailed, markPublished, saveBrief, setAsideOtherShift, setPublished } from './store.js';
import { publishHandoverPage } from './confluence.js';
import { newIssues } from './fresh.js';
import { findSimilar, sameProblem, twoInCommon } from '../lib/similar.js';
import { machineKey, sameSpelling, spellings } from '../lib/match.js';
import { machineName } from '../lib/noteFormat.js';
import { machineLabel } from '../lib/templates.js';
import { takePeople } from '../lib/people.js';

/** Everything that could belong in a handover: recently touched issues plus anything still open. */
function handoverJql() {
  return `project = "${CONFIG.projectKey}" AND (updated >= -${CONFIG.lookbackHours}h OR statusCategory != Done) ORDER BY updated DESC`;
}

// How many issues a handover reads and ranks (#168): 10 Jira calls at most. What it carries is
// capped separately (limitBrief), so reading more does not make the stored handover bigger.
export const SEARCH_MAX = 1000;

/**
 * Every open safety and line-down item, however long since anyone touched it. Asked only when the
 * plant has more items than SEARCH_MAX, because the search above reads the latest updated ones and
 * an old safety issue must still reach the Must know list. A failed search fails the handover:
 * better the last one with its time than a new one that may be missing a hazard.
 */
async function urgentOpen(map) {
  let own = {};
  try {
    own = parseCategoryLabels(CONFIG.categoryLabels);
  } catch {
    own = {};
  }
  const names = ['safety', 'line-down', ...Object.keys(own).filter((k) => ['safety', 'line-down'].includes(own[k]))];
  const list = names.map((n) => `"${n.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`).join(', ');
  const open = `project = "${CONFIG.projectKey}" AND statusCategory != Done AND`;
  const [byLabel, byType] = await Promise.all([
    searchPages(`${open} labels in (${list}) ORDER BY created ASC`, { max: SEARCH_MAX, map }),
    // Jira refuses a search that names an issue type the site doesn't have: look the names up first.
    issueTypeNames().then((types) => {
      const known = types.filter((t) => names.includes(t.toLowerCase()));
      return known.length
        ? searchPages(`${open} issuetype in (${known.map((t) => `"${t.replace(/["\\]/g, '\\$&')}"`).join(', ')}) ORDER BY created ASC`, { max: SEARCH_MAX, map })
        : { issues: [] };
    }),
  ]);
  return [...byLabel.issues, ...byType.issues];
}

/**
 * What Jira has now that the stored handover may miss: every open safety item, and every open item
 * changed since it was built (labelled or reopened, whatever its spelling or issue type). One search.
 * { keys: the open safety items found, more: there was too much to read }.
 */
async function openSafetyNow(brief, now) {
  let own = {};
  try {
    own = parseCategoryLabels(CONFIG.categoryLabels);
  } catch {
    own = {};
  }
  const labels = ['safety', ...Object.keys(own).filter((k) => own[k] === 'safety')];
  const list = labels.map((n) => `"${n.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`).join(', ');
  // Ten minutes extra, for changes Jira's search showed late.
  const minutes = Math.max(0, Math.ceil((now.getTime() - new Date(brief.generatedAt).getTime()) / 60000) || 0) + 10;
  const fresh = await newIssues(ISSUE_FIELDS, now);
  const map = (r) => (fresh.skip(r) ? null : normaliseIssue(r));
  const { issues, more } = await searchPages(
    `project = "${CONFIG.projectKey}" AND statusCategory != Done AND (updated >= -${minutes}m OR labels in (${list})) ORDER BY updated DESC`,
    { max: SEARCH_MAX, map },
  );
  const all = [...fresh.issues.map((r) => normaliseIssue(r)), ...issues.filter(Boolean)];
  return { more, keys: all.filter((i) => !i.done && i.category === 'safety').map((i) => i.key) };
}

/**
 * The latest handover, ready to sign (#262): built again when it is stale, or when Jira has an open
 * safety item that is not on its Must know list. Throws when Jira can't say: nobody signs a list
 * that may be missing a hazard. One already signed comes back as it is.
 */
export async function briefToSign(shift, { now = new Date() } = {}) {
  const kept = await getBrief(shift.key);
  if (kept?.acknowledgement) return kept;
  const build = () => generateHandover(shift, { now, publish: false });
  if (!kept || isStale(kept, now)) return build();
  const { keys, more } = await openSafetyNow(kept, now);
  const missing = (brief) => keys.filter((k) => !brief.mustKnow.some((i) => i.key === k));
  if (!more && !missing(kept).length) return kept;
  const brief = await build();
  // Jira's two answers differ: a change it is still taking in. A minute later they agree.
  if (missing(brief).length) throw new Error(`Safety items not on the new list yet: ${missing(brief).join(', ')}`);
  return brief;
}

const HISTORY_DAYS = 120;

// "Same kind of problem" for plant memory. A breakdown that stopped the line (line-down) and one
// that didn't are the same machine failure; safety and quality holds stay separate.
const KIND = { 'line-down': 'failure', breakdown: 'failure' };
export const sameKind = (a, b) => (KIND[a] ?? a) === (KIND[b] ?? b);

/** A plant search plus the issues Vicis Works just created, which the search can miss (#181, #183). */
export async function searchWithNew(jql, { max, fresh } = {}) {
  // Looking back is still useful without the newest issues; a handover is not, so it passes `fresh` in.
  const newest = () =>
    newIssues(ISSUE_FIELDS).catch((err) => {
      console.warn('New issues could not be read by ID, using the search only', err);
      return { issues: [], skip: () => false };
    });
  const [raw, { issues, skip }] = await Promise.all([searchIssues(jql, { max }), fresh ?? newest()]);
  return [...issues, ...raw.filter((r) => !skip(r))];
}

/** Fixed issues on these machines, newest first (null when Jira can't be searched). */
async function pastFixes(machines, siteUrl, fresh) {
  // Labels come from issues anyone in the project can edit: escape backslashes as well as quotes,
  // or a label ending in \ would end the string early and change the search.
  const labels = [...new Set(machines.flatMap(spellings))].map((m) => `"machine-${m.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`).join(', ');
  try {
    const raw = await searchWithNew(
      `project = "${CONFIG.projectKey}" AND statusCategory = Done AND labels in (${labels}) ORDER BY resolved DESC`,
      { max: 100, fresh },
    );
    const keys = new Set(machines.map(machineKey));
    return raw.map((r) => normaliseIssue(r, siteUrl)).filter((i) => i.done && i.machine && keys.has(machineKey(i.machine)));
  } catch (err) {
    console.warn('Machine history lookup failed', err);
    return null;
  }
}

/**
 * Plant memory on the board: for each open issue on a machine, the earlier fixed issues on the
 * same machine, so "this has happened before, and here is how it was fixed" shows without asking.
 */
async function attachMachineHistory(brief, siteUrl, now, fresh) {
  const machines = [...new Set((brief.open ?? []).map((i) => i.machine).filter(Boolean))];
  if (!machines.length) return brief;
  const past = await pastFixes(machines, siteUrl, fresh);
  if (!past) return brief;
  const memory = (issue) => memoryFor(issue, past, now);
  const withMemory = (list) => list.map((i) => ({ ...i, seenBefore: memory(i) }));
  return { ...brief, open: withMemory(brief.open), mustKnow: withMemory(brief.mustKnow), carryOvers: withMemory(brief.carryOvers) };
}

/** Same machine, same kind and the same problem: a belt jam is no guide to fixing an oil leak. */
const samePast = (p, issue) =>
  !!p.machine &&
  machineKey(p.machine) === machineKey(issue.machine) &&
  sameKind(p.category, issue.category) &&
  sameProblem(p.summary ?? '', issue.summary ?? '', issue.machine);

/** This machine's earlier fixes for the same kind of problem, before this issue was raised. */
export function memoryFor(issue, past, now) {
  if (!issue.machine) return null;
  const cutoff = now.getTime() - HISTORY_DAYS * 24 * 60 * 60 * 1000;
  const before = past
    .filter((p) => p.key !== issue.key && samePast(p, issue))
    .filter((p) => !p.openedAt || new Date(p.openedAt).getTime() >= cutoff)
    .filter((p) => !issue.openedAt || !p.openedAt || new Date(p.openedAt) < new Date(issue.openedAt))
    .sort((a, b) => new Date(b.resolvedAt ?? b.openedAt) - new Date(a.resolvedAt ?? a.openedAt));
  if (!before.length) return null;
  const last = before[0];
  return {
    count: before.length,
    days: HISTORY_DAYS,
    last: { key: last.key, url: last.url, summary: last.summary, openedAt: last.openedAt, fix: last.lastComment, by: last.assignee ?? null, ...(last.noteBy ? { noteBy: last.noteBy } : {}), ...(last.people ? { people: last.people } : {}) },
  };
}

/** Every fixed plant issue in the history window, for "looks like" matching (null if Jira fails). */
async function allPastFixes(siteUrl) {
  try {
    const raw = await searchWithNew(
      `project = "${CONFIG.projectKey}" AND statusCategory = Done AND resolved >= -${HISTORY_DAYS}d ORDER BY resolved DESC`,
      { max: 300 },
    );
    return raw.map((r) => normaliseIssue(r, siteUrl)).filter((i) => i.done);
  } catch (err) {
    console.warn('Past fixes lookup failed', err);
    return null;
  }
}

/**
 * Past fixed issues that look like this one in different words (#107), leaving out the ones the
 * fixed rule (same machine, same kind) already shows. Only a suggestion, never used for ranking.
 */
export async function similarPast(issue, { siteUrl, exclude = [] } = {}) {
  const past = await allPastFixes(siteUrl ?? (await getSiteUrl()));
  if (!past) return [];
  const machines = [...new Set(past.map((p) => p.machine).filter(Boolean))];
  return findSimilar(issue, past, { machines, exclude });
}

/** Open issues a new report may repeat, so the person can comment there instead (#227). Empty when Jira can't say. */
export async function openLike({ title, machine }) {
  const names = spellings(machineLabel(machine).slice('machine-'.length));
  if (!names[0]) return [];
  try {
    const siteUrl = await getSiteUrl();
    const labels = names.map((m) => `"machine-${m.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`).join(', ');
    const raw = await searchWithNew(`project = "${CONFIG.projectKey}" AND statusCategory != Done AND labels in (${labels}) ORDER BY created DESC`, { max: 50 });
    return raw
      .map((r) => normaliseIssue(r, siteUrl))
      .filter((i) => !i.done && twoInCommon({ summary: title, machine: names[0] }, i))
      .slice(0, 3)
      .map((i) => ({ key: i.key, summary: i.summary, url: i.url }));
  } catch (err) {
    console.warn('Looking for an open issue like this one failed', err);
    return [];
  }
}

/** Plant memory for one issue, for the "Happened before" glance on the Jira issue itself. */
export async function issueMemory(issueKey, { now = new Date() } = {}) {
  const none = { inPlant: false, projectKey: CONFIG.projectKey };
  if (!issueKey.startsWith(`${CONFIG.projectKey}-`)) return none;
  const [siteUrl, raw] = await Promise.all([getSiteUrl(), readIssue(issueKey)]);
  // An issue moved out of the plant still answers to its old key.
  if (!raw?.key?.startsWith(`${CONFIG.projectKey}-`)) return none;
  const issue = normaliseIssue(raw, siteUrl);
  const past = issue.machine ? await pastFixes([issue.machine], siteUrl) : [];
  const memory = issue.machine && past ? memoryFor(issue, past, now) : null;
  // Rule matches are shown already: "looks like" adds only the others.
  const ruleKeys = issue.machine && past
    ? past.filter((p) => samePast(p, issue)).map((p) => p.key)
    : [];
  const similar = await similarPast(issue, { siteUrl, exclude: ruleKeys });
  return { inPlant: true, machine: machineName(issue.machine), memory: takePeople(memory).value, lookupFailed: !past, similar };
}

/** Build a brief from live Jira data without storing it (for a shift still in progress). */
export const previewHandover = async (shift, opts) => (await readHandover(shift, opts)).value;

/** { value: the brief, people: whose names it holds }. */
async function readHandover(shift, { now = new Date() } = {}) {
  // First, because the search results are sorted out page by page as they arrive.
  const fresh = await newIssues(ISSUE_FIELDS, now);
  const map = (r) => (fresh.skip(r) ? null : normaliseIssue(r));
  const [{ issues: searched, more }, siteUrl] = await Promise.all([
    searchPages(handoverJql(), { max: SEARCH_MAX, map }),
    getSiteUrl(),
  ]);
  const found = [...fresh.issues.map((r) => normaliseIssue(r)), ...searched.filter(Boolean)];
  if (more) {
    const have = new Set(found.map((i) => i.key));
    for (const i of await urgentOpen(map)) {
      if (!i || have.has(i.key)) continue;
      have.add(i.key);
      found.push(i);
    }
  }
  // Mapped before the site address is known, so each url is still only "/browse/KEY".
  const site = siteUrl.replace(/\/$/, '');
  const issues = sameSpelling(found).map((i) => ({ ...i, url: `${site}${i.url}` }));
  // Past the search limit, ask Jira how many open items were not read, so the handover can say so.
  let unread = 0;
  if (more) {
    const open = await countIssues(`project = "${CONFIG.projectKey}" AND statusCategory != Done`);
    unread = open === null ? null : Math.max(0, open - issues.filter((i) => !i.done).length);
  }
  const brief = limitBrief(buildBrief({ issues, shift, now, siteUrl }), { unread, searched: SEARCH_MAX });
  return takePeople(await attachMachineHistory(brief, siteUrl, now, fresh));
}

/** Stored longer ago than this, a handover nobody has signed yet is built again. A signed one never is (#254). */
export const STALE_MS = 15 * 60 * 1000;
export const isStale = (brief, now) => !brief.acknowledgement && now.getTime() - new Date(brief.generatedAt).getTime() > STALE_MS;

/** Whether this is the last shift that ended: the only one whose handover is still being given. */
export const isLatest = (shift, now) => shift.end.getTime() === getPreviousShift(now).end.getTime();

/**
 * A shift's handover for someone reading it. The latest finished shift's is built when there is none,
 * and again when it is stale, but reading never publishes: no Confluence page, no comments (#253).
 * An older one comes back as it was stored, or null when there is none.
 */
export async function freshBrief(shift, { now = new Date() } = {}) {
  const brief = await getBrief(shift.key);
  if (!isLatest(shift, now) || (brief && !isStale(brief, now))) return brief;
  return generateHandover(shift, { now, publish: false });
}

/**
 * Build and store one shift's handover. With publish (only the 5-minute job, an admin's Check Jira
 * again and the demo setup) it also writes the Confluence record and posts the automatic
 * repeat-failure comments. Once the turn is taken the handover is frozen (#254): it is not built again,
 * and publishing uses it as it was signed.
 */
export async function generateHandover(shift, { now = new Date(), publish = true } = {}) {
  const signed = (brief) => (publish ? publishSigned(shift, brief, now) : brief);
  // The turn first: a tiny read, so a handover that is still open is loaded only once (#170).
  const before = (await getTurn(shift.key)) && (await getBrief(shift.key));
  if (before?.acknowledgement) return signed(before);
  const { value: brief, people } = await readHandover(shift, { now });
  // Read after Jira, which takes seconds: it may have been signed or published meanwhile, and that stays.
  const kept = await getBrief(shift.key);
  if (kept?.acknowledgement) return signed(kept);
  if (publish) {
    Object.assign(brief, await publishPage({ ...brief, notes: await getNotes(shift.key) }, kept, now));
    // Signed while Confluence was saving: the page is written once more, from what they signed.
    const since = (await getTurn(shift.key)) && (await getBrief(shift.key));
    if (since?.acknowledgement) return signed(since);
  } else {
    // A refresh keeps the page published when the shift ended: the record stays as handed over.
    brief.confluenceUrl = kept?.confluenceUrl ?? null;
    brief.publishedAt = kept?.publishedAt ?? null;
  }
  if (!kept) await setAsideOtherShift(shift);
  await saveBrief(brief, people);
  // Signed in the moment before that save: the list goes back to exactly what they signed.
  const turn = await getTurn(shift.key);
  if (turn?.keys && brief.mustKnow.some((i) => !turn.keys.includes(i.key))) {
    await saveBrief({ ...brief, mustKnow: brief.mustKnow.filter((i) => turn.keys.includes(i.key)) }, people);
  }
  if (publish) await afterPublishing(shift, brief, now);
  return getBrief(shift.key);
}

/**
 * Save the Confluence page. { confluenceUrl, publishedAt }: published only when the page was saved, or
 * when saving to Confluence is off (#259). A failure keeps what an earlier save left.
 */
async function publishPage(brief, kept, now) {
  const { saved, url } = await publishHandoverPage(brief);
  return {
    confluenceUrl: url ?? kept?.confluenceUrl ?? null,
    publishedAt: saved || !CONFIG.publishToConfluence ? now.toISOString() : kept?.publishedAt ?? null,
  };
}

/** Tell the 5-minute job it is done, or when to try the page again; then the comments, each posted once. */
async function afterPublishing(shift, brief, now) {
  if (brief.publishedAt) await markPublished(shift);
  else await markPageFailed(shift, now);
  await flagRepeats(brief);
}

/** Publish a signed handover: the page comes from what was signed, with the notes left for it. */
async function publishSigned(shift, brief, now) {
  const page = await publishPage(brief, brief, now);
  if (page.publishedAt !== brief.publishedAt || page.confluenceUrl !== brief.confluenceUrl) await setPublished(brief.shift.key, page);
  await afterPublishing(shift, { ...brief, ...page }, now);
  return getBrief(brief.shift.key);
}

/**
 * Vicis acts on its own at shift end: when a failure raised this shift has happened before on the
 * same machine, it comments on the issue with how it was fixed last time, so whoever works on it
 * sees the fix in Jira, not only on the board. Once per issue.
 */
export async function flagRepeats(brief) {
  const posted = [];
  for (const issue of brief.open ?? []) {
    if (!issue.seenBefore || issue.done || !issue.isNew) continue;
    const key = `flagged:${CONFIG.projectKey}:${issue.key}`;
    if (await kvs.get(key)) continue;
    const { count, days, last } = issue.seenBefore;
    const times = count + 1;
    // Kept before posting, so a try that runs again never posts twice; taken off if Jira refuses it.
    const text = `${AUTO_PREFIX} this is the ${times === 2 ? '2nd' : times === 3 ? '3rd' : `${times}th`} time ${machineName(issue.machine)} has had this in ${days} days. Last time (${last.key}, ${last.summary})${last.fix ? `: ${last.fix}` : '.'}`;
    try {
      await kvs.set(key, new Date().toISOString());
      await addComment(issue.key, text.slice(0, 1000));
      posted.push(issue.key);
    } catch (err) {
      await kvs.delete(key);
      console.warn('Repeat-failure comment failed', issue.key, err);
    }
  }
  return posted;
}

/** Built and published (or built before publishing existed: it has a page). */
export const isPublished = (brief) => !!(brief?.publishedAt || brief?.confluenceUrl);

/**
 * Called every 5 minutes: build and publish the handover of a shift that has just ended, so it is
 * ready before the next supervisor opens the board (#103). Storage is checked first, so most runs
 * make no Jira call at all. A handover the board had to build itself (without its Confluence page)
 * is published here a few minutes later, and a page Confluence refused is tried again here (#259).
 */
export async function runScheduledHandover(now = new Date()) {
  const shift = getPreviousShift(now);
  const sinceEnd = now.getTime() - shift.end.getTime();
  if (sinceEnd > CONFIG.generateWindowHours * 60 * 60 * 1000) return { skipped: 'outside window', shift: shift.key };
  // The small mark first: loading the whole handover every 5 minutes used up Forge's free reads (#170).
  const already = { skipped: 'already generated', shift: shift.key };
  const mark = await getPublishMark(shift);
  if (mark && !mark.next) return already;
  if (mark && new Date(mark.next) > now) return { skipped: 'waiting to try the page again', shift: shift.key };
  if (!mark && isPublished(await getBrief(shift.key))) {
    await markPublished(shift);
    return already;
  }
  // A site that hasn't set up its plant project yet: nothing to do, and nothing to log as an error.
  if (!(await projectExists(CONFIG.projectKey))) return { skipped: 'no project', project: CONFIG.projectKey };
  const brief = await generateHandover(shift, { now });
  return { generated: brief.shift.key, ...(isPublished(brief) ? {} : { page: 'not saved' }) };
}
