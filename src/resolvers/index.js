import ResolverModule from '@forge/resolver';

// @forge/resolver is CommonJS. With "type": "module" the bundler can hand us the
// whole module object instead of the class, so take .default when it is there.
const Resolver = ResolverModule.default ?? ResolverModule;
import { getNextShift, getPreviousShift, getShiftAt, shiftLabel } from '../lib/shifts.js';
import { generateHandover, getOrCreateBrief } from '../services/handover.js';
import { saveAcknowledgement, getBrief } from '../services/store.js';
import { getDisplayName } from '../services/jira.js';
import { demoStatus, setupConfluence, setupIssue, setupProject } from '../services/demo.js';

const resolver = new Resolver();

function clock(now) {
  const current = getShiftAt(now);
  return {
    current: { key: current.key, label: shiftLabel(current) },
    next: { key: getNextShift(now).key, label: shiftLabel(getNextShift(now)) },
  };
}

/** The Shift Board: the most recently finished shift's handover. */
resolver.define('getBoard', async () => {
  const now = new Date();
  try {
    const brief = await getOrCreateBrief(getPreviousShift(now), { now });
    // An empty brief may mean there is no project at all (search returns nothing for a missing one).
    const empty = !(brief.open ?? []).length && !brief.resolvedThisShift?.length && !brief.newThisShift?.length;
    const setup = empty ? await demoStatus().catch(() => null) : null;
    return { brief, clock: clock(now), setup };
  } catch (err) {
    // A fresh site (a judge's) has no plant project yet: offer the demo setup instead of an error.
    const status = await demoStatus().catch(() => null);
    if (status && !status.projectExists) return { needsSetup: true, ...status, clock: clock(now) };
    throw err;
  }
});

/**
 * "Set up demo data" (#41), one step per call: project → each issue → confluence → finish.
 * Runs as the person who clicks, so it needs no API token.
 */
resolver.define('demoSetup', async ({ payload, context }) => {
  const { step, shiftKey, index } = payload ?? {};
  if (step === 'project') return setupProject(context.accountId);
  if (step === 'issue') return setupIssue(shiftKey, Number(index));
  if (step === 'confluence') return setupConfluence();
  if (step === 'finish') {
    const now = new Date();
    const brief = await generateHandover(getPreviousShift(now), { now });
    return { brief, clock: clock(now) };
  }
  throw new Error(`Unknown setup step ${step}`);
});

/** Rebuild the latest handover (useful in demos after seeding new data). */
resolver.define('regenerate', async () => {
  const now = new Date();
  const brief = await generateHandover(getPreviousShift(now), { now });
  return { brief, clock: clock(now) };
});

/** "Take the turn": the incoming supervisor signs that they've read the handover. */
resolver.define('acknowledge', async ({ payload, context }) => {
  const shiftKey = payload?.shiftKey;
  if (!shiftKey || !(await getBrief(shiftKey))) throw new Error('Unknown shift');
  const existing = (await getBrief(shiftKey)).acknowledgement;
  if (existing) return existing;
  return saveAcknowledgement(shiftKey, {
    accountId: context.accountId,
    displayName: (await getDisplayName(context.accountId)) ?? 'Incoming supervisor',
    at: new Date().toISOString(),
  });
});

export const handler = resolver.getDefinitions();
