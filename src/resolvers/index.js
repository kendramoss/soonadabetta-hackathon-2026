import ResolverModule from '@forge/resolver';

// @forge/resolver is CommonJS. With "type": "module" the bundler can hand us the
// whole module object instead of the class, so take .default when it is there.
const Resolver = ResolverModule.default ?? ResolverModule;
import { CONFIG, currentSettings } from '../lib/config.js';
import { getNextShift, getPreviousShift, getShiftAt, shiftLabel, zoneLabel } from '../lib/shifts.js';
import { generateHandover, getOrCreateBrief } from '../services/handover.js';
import { clearAcknowledgement, getNotes } from '../services/store.js';
import { demoStatus, setupConfluence, setupIssue, setupProject } from '../services/demo.js';
import { checkAccess, requireAdmin, requireBrowse } from '../services/permissions.js';
import { hasSavedSettings, loadSettings, saveSettings } from '../services/settings.js';
import { leaveNote, takeTurn } from '../services/turn.js';

const resolver = new Resolver();

// A handover is built when its shift ends; when the board is opened later, rebuild it if it is
// older than this, so issues changed since then show their current state.
const STALE_MS = 15 * 60 * 1000;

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
  const base = { clock: clock(now), access: { admin: access.admin }, settings: currentSettings() };
  if (access.browse === false) return { ...base, noAccess: true, projectKey: CONFIG.projectKey };

  let brief;
  try {
    const shift = getPreviousShift(now);
    brief = await getOrCreateBrief(shift, { now });
    if (now.getTime() - new Date(brief.generatedAt).getTime() > STALE_MS) {
      brief = await generateHandover(shift, { now });
    }
  } catch (err) {
    // A fresh site (a judge's) has no plant project yet: offer the demo setup instead of an error.
    const status = await demoStatus().catch(() => null);
    if (status && !status.projectExists) return { ...base, needsSetup: true, ...status };
    throw err;
  }
  const setup = isEmpty(brief) || access.admin ? await demoStatus().catch(() => null) : null;
  const myNotes = await getNotes(getShiftAt(now).key);
  return { ...base, brief, setup, myNotes };
});

/**
 * "Set up demo data" (#41), one step per call: project → each issue → confluence → finish.
 * Jira admins only. The first setup also adopts the browser's time zone for the plant, so the
 * story lands on the judge's own last shift.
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
    const shift = getPreviousShift(now);
    await clearAcknowledgement(shift.key); // a reset story starts with nobody having taken the turn
    const brief = await generateHandover(shift, { now });
    return { brief, clock: clock(now) };
  }
  throw new Error(`Unknown setup step ${step}`);
});

/** Rebuild the latest handover. */
define('regenerate', async ({ context }) => {
  await requireBrowse(context.accountId);
  const now = new Date();
  const brief = await generateHandover(getPreviousShift(now), { now });
  return { brief, clock: clock(now) };
});

/** "Take the turn": the incoming supervisor signs that they've read the handover. */
define('acknowledge', async ({ payload, context }) => {
  await requireBrowse(context.accountId);
  return takeTurn(context.accountId, { shiftKey: payload?.shiftKey });
});

/** The outgoing supervisor leaves a note for the next shift (optionally on an issue). */
define('leaveNote', async ({ payload, context }) => {
  await requireBrowse(context.accountId);
  const result = await leaveNote(context.accountId, { text: payload?.text, issueKey: payload?.issueKey || undefined });
  return { ...result, myNotes: await getNotes(getShiftAt(new Date()).key) };
});

/** Plant settings: time zone, project, Confluence space, lines. Jira admins only. */
define('saveSettings', async ({ payload, context }) => {
  await requireAdmin(context.accountId);
  const settings = await saveSettings(payload ?? {});
  return { settings, clock: clock(new Date()) };
});

export const handler = resolver.getDefinitions();
