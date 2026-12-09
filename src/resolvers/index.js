import ResolverModule from '@forge/resolver';

// @forge/resolver is CommonJS. With "type": "module" the bundler can hand us the
// whole module object instead of the class, so take .default when it is there.
const Resolver = ResolverModule.default ?? ResolverModule;
import { CONFIG, currentSettings } from '../lib/config.js';
import { getNextShift, getPreviousShift, getShiftAt, getShiftByKey, shiftLabel, zoneLabel } from '../lib/shifts.js';
import { freshBrief, generateHandover, issueMemory, previewHandover } from '../services/handover.js';
import { clearAcknowledgement, getBrief, getNotes, getReads, setNotes, setRead } from '../services/store.js';
import { demoNotes } from '../lib/demoStory.js';
import { demoStatus, setupConfluence, setupIssue, setupProject } from '../services/demo.js';
import { checkAccess, requireAdmin, requireBrowse } from '../services/permissions.js';
import { hasSavedSettings, loadSettings, saveSettings } from '../services/settings.js';
import { giveBackTurn, leaveNote, noteShift, takeTurn } from '../services/turn.js';

const resolver = new Resolver();

function clock(now) {
  const current = getShiftAt(now);
  return {
    current: { key: current.key, label: shiftLabel(current) },
    next: { key: getNextShift(now).key, label: shiftLabel(getNextShift(now)) },
    timeZone: CONFIG.timeZone,
    zone: zoneLabel(CONFIG, now),
  };
}

const isEmpty = (brief) =>
  !(brief.open ?? []).length && !brief.resolvedThisShift?.length && !brief.newThisShift?.length;

/** Every handler loads this site's Plant settings first. */
const define = (name, fn) =>
  resolver.define(name, async (req) => {
    await loadSettings();
    return fn(req);
  });

/** The Shift Board: the most recently finished shift's handover. */
define('getBoard', async ({ context }) => {
  const now = new Date();
  const access = await checkAccess(context.accountId);
  const base = { clock: clock(now), access: { admin: access.admin }, settings: currentSettings(), me: context.accountId };
  if (access.browse === false) return { ...base, noAccess: true, projectKey: CONFIG.projectKey };

  let brief;
  try {
    const shift = getPreviousShift(now);
    // Refreshed when stale (board only; the Confluence page stays as it was handed over).
    brief = await freshBrief(shift, { now });
  } catch (err) {
    // A fresh site (a new customer's) has no plant project yet: offer the demo setup instead of an error.
    const status = await demoStatus().catch(() => null);
    if (status && !status.projectExists) return { ...base, needsSetup: true, ...status };
    throw err;
  }
  const setup = isEmpty(brief) || access.admin ? await demoStatus().catch(() => null) : null;
  const writing = noteShift(now);
  const [myNotes, myReads] = await Promise.all([getNotes(writing.key), getReads(brief.shift.key, context.accountId)]);
  // Early in a shift, notes join the handover just given; otherwise the next one.
  const readers = writing.key === getShiftAt(now).key ? getNextShift(now) : getShiftAt(now);
  return { ...base, brief, setup, myNotes, myReads, notesFor: shiftLabel(readers) };
});

/**
 * "Set up demo data" (#41), one step per call: project → each issue → confluence → finish.
 * Jira admins only. The first setup also adopts the browser's time zone for the plant, so the
 * story lands on the admin's own last shift.
 */
define('demoSetup', async ({ payload, context }) => {
  await requireAdmin(context.accountId);
  const { step, shiftKey, index, timeZone } = payload ?? {};
  if (step === 'project') {
    if (timeZone && !(await hasSavedSettings())) {
      await saveSettings({ timeZone }).catch((err) => console.warn('Keeping the default time zone', err));
    }
    return setupProject(context.accountId);
  }
  if (step === 'issue') return setupIssue(shiftKey, Number(index));
  if (step === 'confluence') return setupConfluence();
  if (step === 'finish') {
    const now = new Date();
    // The shift the issues were built around: a click just before a shift change must not put the
    // notes and handover on a different shift from the story.
    const shift = shiftKey ? getShiftByKey(shiftKey) : getPreviousShift(now);
    await clearAcknowledgement(shift.key); // a reset story starts with nobody having taken the turn
    const built = await generateHandover(shift, { now });
    // The night supervisor's notes for the next shift, on the issues they are about.
    const notes = demoNotes(shift).map(({ match, ...note }) => ({
      ...note,
      accountId: null,
      issueKey: (built.open ?? []).find((i) => i.summary.startsWith(match))?.key ?? null,
    }));
    await setNotes(shift.key, notes);
    return { brief: await getBrief(shift.key), clock: clock(now) };
  }
  throw new Error(`Unknown setup step ${step}`);
});

/** Rebuild the latest handover. */
define('regenerate', async ({ context }) => {
  const access = await requireBrowse(context.accountId, { write: true });
  const now = new Date();
  // Only a Jira admin rewrites the Confluence record; anyone else refreshes the board.
  const brief = await generateHandover(getPreviousShift(now), { now, publish: !!access.admin });
  return { brief, clock: clock(now) };
});

/** The outgoing side: the shift in progress, built live from Jira and not stored. */
define('currentShift', async ({ context }) => {
  await requireBrowse(context.accountId);
  const now = new Date();
  const shift = getShiftAt(now);
  const brief = await previewHandover(shift, { now });
  return { current: { ...brief, endsAt: shift.end.toISOString() } };
});

const ISSUE_KEY = /^[A-Z][A-Z0-9_]+-\d+$/;

/** Read-and-sign: tick (or untick) a Must know item as read, for this person and shift. */
define('markRead', async ({ payload, context }) => {
  await requireBrowse(context.accountId, { write: true });
  const { shiftKey, issueKey, read } = payload ?? {};
  if (!shiftKey || !(await getBrief(shiftKey))) throw new Error('Unknown shift');
  if (!ISSUE_KEY.test(String(issueKey ?? ''))) throw new Error(`"${issueKey}" is not an issue key like ${CONFIG.projectKey}-12.`);
  return { myReads: await setRead(shiftKey, context.accountId, issueKey, !!read) };
});

/**
 * "Take the turn": the incoming supervisor signs that they've read the handover. On the board
 * that means ticking every Must know item first.
 */
define('acknowledge', async ({ payload, context }) => {
  await requireBrowse(context.accountId, { write: true });
  const shiftKey = payload?.shiftKey;
  const brief = shiftKey ? await getBrief(shiftKey) : null;
  if (brief && !brief.acknowledgement) {
    const reads = new Set(await getReads(shiftKey, context.accountId));
    const unread = (brief.mustKnow ?? []).map((i) => i.key).filter((k) => !reads.has(k));
    if (unread.length) throw new Error(`Tick each Must know item as read first: ${unread.join(', ')}.`);
  }
  return takeTurn(context.accountId, { shiftKey });
});

/** "Happened before" on the Jira issue itself (issue glance). */
define('issueMemory', async ({ context }) => {
  await requireBrowse(context.accountId);
  const issueKey = context.extension?.issue?.key;
  if (!issueKey) throw new Error('No issue in this view.');
  return issueMemory(issueKey);
});

/** Give back a turn taken by mistake (only the person who took it). */
define('giveBackTurn', async ({ payload, context }) => {
  await requireBrowse(context.accountId, { write: true });
  return giveBackTurn(context.accountId, { shiftKey: payload?.shiftKey });
});

/** The outgoing supervisor leaves a note for the next shift (optionally on an issue). */
define('leaveNote', async ({ payload, context }) => {
  await requireBrowse(context.accountId, { write: true });
  const result = await leaveNote(context.accountId, { text: payload?.text, issueKey: payload?.issueKey || undefined });
  return { ...result, myNotes: await getNotes(noteShift(new Date()).key) };
});

/** Plant settings: time zone, project, Confluence space, lines. Jira admins only. */
define('saveSettings', async ({ payload, context }) => {
  await requireAdmin(context.accountId);
  const settings = await saveSettings(payload ?? {});
  // Rebuild now, so a new project, time zone or line list shows at once rather than from cache.
  const now = new Date();
  const brief = await generateHandover(getPreviousShift(now), { now, publish: false }).catch(() => null);
  return { settings, brief, clock: clock(now) };
});

export const handler = resolver.getDefinitions();
