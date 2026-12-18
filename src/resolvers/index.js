import ResolverModule from '@forge/resolver';

// @forge/resolver is CommonJS. With "type": "module" the bundler can hand us the
// whole module object instead of the class, so take .default when it is there.
const Resolver = ResolverModule.default ?? ResolverModule;
import { CONFIG, currentSettings } from '../lib/config.js';
import { formatLocal, getNextShift, getPreviousShift, getShiftAt, getShiftByKey, shiftLabel, zoneLabel } from '../lib/shifts.js';
import { STALE_MS, freshBrief, generateHandover, issueMemory, previewHandover } from '../services/handover.js';
import { mustKnowKeys, clearAcknowledgement, getBrief, getNotes, getReads, getSignoffs, setNotes, setRead } from '../services/store.js';
import { signoffsCsv } from '../lib/signoffs.js';
import { demoNotes } from '../lib/demoStory.js';
import { rememberNew } from '../services/fresh.js';
import { demoStatus, setupConfluence, setupIssue, setupProject } from '../services/demo.js';
import { AccessError, UNCHECKED, checkAccess, refusal, requireAdmin, requireBrowse, requireCreate } from '../services/permissions.js';
import { plantLines, createPlantIssue, getDisplayName, getSiteUrl, showPhotos } from '../services/jira.js';
import { itemFields, validateItem } from '../lib/templates.js';
import { hasSavedSettings, loadSettings, saveSettings } from '../services/settings.js';
import { giveBackTurn, leaveNote, noteShift, removeMyNote, takeTurn } from '../services/turn.js';
import { draftHandover } from '../services/draft.js';
import { cachedTranslation, getLanguage, setLanguage, tidyMyNote, translateNotes } from '../services/notes.js';
import { aiUsage } from '../services/ai.js';
import { LANGUAGES } from '../lib/noteFormat.js';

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

const ENDING_SOON_MS = 60 * 60 * 1000;

const isEmpty = (brief) =>
  !(brief.open ?? []).length && !brief.resolvedThisShift?.length && !brief.newThisShift?.length;

/** Every handler loads this site's Plant settings first. */
const define = (name, fn) =>
  resolver.define(name, async (req) => {
    await loadSettings();
    return fn(req);
  });

/**
 * The Shift Board: the most recently finished shift's handover. The stored handover comes back at
 * once; when it is older than STALE_MS it is marked stale and the board asks refreshBoard for a
 * new one, so nobody waits on a Jira search to start reading (#87).
 */
define('getBoard', async ({ context }) => {
  const now = new Date();
  const shift = getPreviousShift(now);
  const writing = noteShift(now);
  // Independent reads together (#86). The brief is only returned once access is confirmed.
  const [access, stored, myNotes, myReads, ai, myLanguage] = await Promise.all([
    checkAccess(context.accountId),
    getBrief(shift.key),
    getNotes(writing.key),
    getReads(shift.key, context.accountId),
    aiUsage(now).catch(() => null),
    getLanguage(context.accountId).catch(() => null),
  ]);
  const base = {
    clock: clock(now),
    access: { admin: access.admin },
    settings: currentSettings(),
    me: context.accountId,
    ai,
    languages: LANGUAGES,
    myLanguage,
  };
  // Jira couldn't say who may see the plant: show nothing, and the board offers Try again (#195).
  if (!access.checked) throw new AccessError(UNCHECKED);
  if (access.browse === false) return { ...base, noAccess: true, projectKey: CONFIG.projectKey };
  // No project: offer the demo setup, and never a handover stored earlier (#252).
  if (access.browse !== true) {
    const status = await demoStatus().catch(() => null);
    if (status && !status.projectExists) return { ...base, needsSetup: true, ...status };
    throw new AccessError(UNCHECKED);
  }

  let brief = stored;
  if (!brief) {
    try {
      // First look at this shift and the scheduler hasn't built it yet: build it now, but leave the
      // Confluence page and repeat comments to the scheduler a few minutes later, so nobody waits on
      // them to start reading (#103).
      brief = await generateHandover(shift, { now, publish: false });
    } catch (err) {
      // The project was just deleted, or a fresh site (a new customer's) has no plant project yet: offer the demo setup instead of an error.
      const status = await demoStatus().catch(() => null);
      if (status && !status.projectExists) return { ...base, needsSetup: true, ...status };
      throw err;
    }
  }
  const stale = now.getTime() - new Date(brief.generatedAt).getTime() > STALE_MS;
  // Only an empty board needs the demo status up front; Settings asks for it when opened (#103).
  const setup = isEmpty(brief) ? await demoStatus().catch(() => null) : null;
  // Early in a shift, notes join the handover just given; otherwise the next one.
  const current = getShiftAt(now);
  const readers = writing.key === current.key ? getNextShift(now) : current;
  // In the last hour of a shift, whoever opens the board is most likely leaving: open on End of
  // shift for them (#89). The rest of the time the incoming side comes first.
  const focus = current.end.getTime() - now.getTime() <= ENDING_SOON_MS ? 'end' : 'start';
  // The reader's language, if this shift's notes were already translated into it (no AI here).
  const notes = brief.notes ?? [];
  const cached = myLanguage && notes.length ? await cachedTranslation(shift.key, myLanguage, notes.map((n) => n.text)).catch(() => null) : null;
  const translation = cached
    ? { language: myLanguage, shiftKey: shift.key, byAt: Object.fromEntries(notes.map((n, i) => [n.at, cached[i]])) }
    : null;
  console.log(`getBoard ${Date.now() - now.getTime()} ms${stored ? '' : ' (built the handover)'}`);
  return { ...base, brief, stale, focus, setup, myNotes, myReads, translation, notesFor: shiftLabel(readers), notesShift: writing.key };
});

/** Sign-off history (#124): who signed each handover in the last 30 days. Jira admins only. */
define('signoffs', async ({ context }) => {
  // It names the plant's issues, so an admin needs access to the project too.
  const refused = refusal(await requireAdmin(context.accountId));
  if (refused) throw new AccessError(refused);
  const signoffs = await getSignoffs();
  return { signoffs, csv: signoffsCsv(signoffs, (iso) => formatLocal(iso).replace(/^\w+ /, '')) };
});

/** For Settings: how many demo issues exist, so Reset demo story shows only where there is one. */
define('setupStatus', async ({ context }) => {
  await requireAdmin(context.accountId);
  return { setup: await demoStatus() };
});

/** The second half of a board load: rebuild a stale handover (board only, not Confluence). */
define('refreshBoard', async ({ payload, context }) => {
  await requireBrowse(context.accountId);
  const now = new Date();
  const shiftKey = payload?.shiftKey;
  const shift = shiftKey ? getShiftByKey(shiftKey) : getPreviousShift(now);
  // Only refresh a handover that exists: this never builds (or publishes) a new one.
  if (!shift || !(await getBrief(shift.key))) throw new Error('Unknown shift');
  // freshBrief rebuilds only if it is still stale, so two people opening the board together
  // don't both search Jira.
  return { brief: await freshBrief(shift, { now }), stale: false, clock: clock(now) };
});

/**
 * "Set up demo data" (#41), one step per call: project → each issue → confluence → finish.
 * Jira admins only. The first setup also adopts the browser's time zone for the plant, so the
 * story lands on the admin's own last shift.
 */
define('demoSetup', async ({ payload, context }) => {
  const access = await requireAdmin(context.accountId);
  const { step, shiftKey, index, timeZone, issueIds } = payload ?? {};
  if (step === 'project') {
    if (timeZone && !(await hasSavedSettings())) {
      await saveSettings({ timeZone }).catch((err) => console.warn('Keeping the default time zone', err));
    }
    return setupProject(context.accountId);
  }
  if (step === 'issue') {
    const made = await setupIssue(shiftKey, Number(index));
    // So that a setup stopped halfway can be cleaned up by the next try.
    await rememberNew([made.id]);
    return made;
  }
  if (step === 'confluence') return setupConfluence();
  if (step === 'finish') {
    const now = new Date();
    // Jira's search may not show the new issues yet: without this the board can be empty (#181).
    await rememberNew(issueIds, { story: true, now });
    // The shift the issues were built around: a click just before a shift change must not put the
    // notes and handover on a different shift from the story.
    const shift = shiftKey ? getShiftByKey(shiftKey) : getPreviousShift(now);
    await clearAcknowledgement(shift.key); // a reset story starts with nobody having taken the turn
    const built = await generateHandover(shift, { now, publish: false });
    // The night supervisor's notes for the next shift, on the issues they are about.
    const notes = demoNotes(shift).map(({ match, ...note }) => ({
      ...note,
      accountId: null,
      issueKey: (built.open ?? []).find((i) => i.summary.startsWith(match))?.key ?? null,
    }));
    await setNotes(shift.key, notes);
    // Published last, so the Confluence page has the notes too.
    await generateHandover(shift, { now });
    return { brief: access.browse === true ? await getBrief(shift.key) : null, clock: clock(now) };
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
  const keys = shiftKey ? await mustKnowKeys(shiftKey) : null;
  if (!keys) throw new Error('Unknown shift');
  if (!ISSUE_KEY.test(String(issueKey ?? ''))) throw new Error(`"${issueKey}" is not an issue key like ${CONFIG.projectKey}-12.`);
  // Only Must know items are ticked; anything else would just grow this person's stored list.
  if (read && !keys.includes(issueKey)) throw new Error(`${issueKey} is not a Must know item in this handover.`);
  return { myReads: await setRead(shiftKey, context.accountId, issueKey, !!read) };
});

/**
 * "Take the turn": the incoming supervisor signs that they've read the handover. On the board
 * that means ticking every Must know item first.
 */
define('acknowledge', async ({ payload, context }) => {
  await requireBrowse(context.accountId, { write: true });
  // The board always names the handover it shows. Without one there is nothing to check the
  // reads against, so nothing is recorded: the read-and-sign check is never skipped (#114).
  const shiftKey = payload?.shiftKey;
  if (!shiftKey) throw new Error('Open the handover on the Shift Board, tick each Must know item, then take the turn.');
  const brief = await getBrief(shiftKey);
  if (!brief) throw new Error('Unknown shift');
  if (!brief.acknowledgement) {
    const reads = new Set(await getReads(shiftKey, context.accountId));
    const unread = (brief.mustKnow ?? []).map((i) => i.key).filter((k) => !reads.has(k));
    if (unread.length) throw new Error(`Tick each Must know item as read first: ${unread.join(', ')}.`);
  }
  return takeTurn(context.accountId, { shiftKey, brief });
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
  const access = await requireBrowse(context.accountId, { write: true });
  const result = await leaveNote(context.accountId, {
    text: payload?.text,
    issueKey: payload?.issueKey || undefined,
    drafted: payload?.drafted === true,
    access,
  });
  return { ...result, myNotes: await getNotes(noteShift(new Date()).key) };
});

/** Remove your own note, until the next supervisor takes the turn (#172). */
define('removeNote', async ({ payload, context }) => {
  await requireBrowse(context.accountId, { write: true });
  const { shiftKey } = await removeMyNote(context.accountId, { at: payload?.at });
  return { myNotes: await getNotes(shiftKey), notesShift: shiftKey };
});

/** The notes this shift has left so far: the board reads them again after Rovo may have added one. */
define('myNotes', async ({ context }) => {
  await requireBrowse(context.accountId);
  return { myNotes: await getNotes(noteShift(new Date()).key) };
});

/** Draft the handover from this shift's Jira work (#106). Saves nothing: the person edits and posts it. */
define('draftHandover', async ({ context }) => {
  await requireBrowse(context.accountId);
  const { draft, draftedBy, shift, capped, replaces } = await draftHandover({ accountId: context.accountId });
  return { draft: { text: draft, by: draftedBy, shift, capped, replaces }, ai: await aiUsage() };
});

/** Tidy my note (#130): the note in the Vicis format. Saves nothing. */
define('tidyNote', async ({ payload, context }) => {
  await requireBrowse(context.accountId);
  const result = await tidyMyNote({ text: payload?.text, issueKey: payload?.issueKey || null });
  return { tidy: { ...result, at: Date.now() }, ai: await aiUsage() };
});

/** Read the handover notes in another language (#108). Nothing is stored but the person's pick. */
define('translateNotes', async ({ payload, context }) => {
  await requireBrowse(context.accountId);
  const language = await setLanguage(context.accountId, payload?.language);
  const shift = getPreviousShift(new Date());
  const brief = await getBrief(shift.key);
  const notes = brief?.notes ?? [];
  if (!language) return { translation: null, myLanguage: null };
  const { translations, capped } = await translateNotes({ texts: notes.map((n) => n.text), language, cacheKey: shift.key });
  return {
    translation: { language, shiftKey: shift.key, byAt: Object.fromEntries(notes.map((n, i) => [n.at, translations[i]])), capped },
    myLanguage: language,
    ai: await aiUsage(),
  };
});

/**
 * Add an item from the board. Only through a template: the template's required questions must be
 * answered, so every item the next shift reads has the same parts in the same place.
 */
define('createItem', async ({ payload, context }) => {
  await requireBrowse(context.accountId, { write: true });
  const item = validateItem(payload, { lines: await plantLines(payload?.line) });
  await requireCreate(context.accountId);
  const by = (await getDisplayName(context.accountId)) ?? undefined;
  const created = await createPlantIssue((opts) => itemFields(item, { projectKey: CONFIG.projectKey, by, ...opts }));
  const siteUrl = await getSiteUrl();
  return { key: created.key, url: `${siteUrl}/browse/${created.key}`, title: item.title, line: item.line };
});

/** After photos were added to a report made on the board: show them in the report itself too. */
define('showPhotos', async ({ payload, context }) => {
  await requireBrowse(context.accountId, { write: true });
  return { shown: await showPhotos(payload?.issueKey) };
});

/** Plant settings: time zone, project, Confluence space, lines. Jira admins only. */
define('saveSettings', async ({ payload, context }) => {
  await requireAdmin(context.accountId);
  const settings = await saveSettings(payload ?? {});
  // Rebuild now, so a new project, time zone or line list shows at once rather than from cache. The
  // board loads it with getBoard, which checks access to the project that is set now.
  const now = new Date();
  await generateHandover(getPreviousShift(now), { now, publish: false }).catch(() => null);
  return { settings, clock: clock(now) };
});

export const handler = resolver.getDefinitions();
