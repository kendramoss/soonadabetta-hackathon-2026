import ResolverModule from '@forge/resolver';

// @forge/resolver is CommonJS. With "type": "module" the bundler can hand us the
// whole module object instead of the class, so take .default when it is there.
const Resolver = ResolverModule.default ?? ResolverModule;
import { getNextShift, getPreviousShift, getShiftAt, shiftLabel } from '../lib/shifts.js';
import { generateHandover, getOrCreateBrief } from '../services/handover.js';
import { saveAcknowledgement, getBrief } from '../services/store.js';
import { getMyDisplayName } from '../services/jira.js';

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
  const brief = await getOrCreateBrief(getPreviousShift(now), { now });
  return { brief, clock: clock(now) };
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
    displayName: (await getMyDisplayName()) ?? 'Incoming supervisor',
    at: new Date().toISOString(),
  });
});

export const handler = resolver.getDefinitions();
