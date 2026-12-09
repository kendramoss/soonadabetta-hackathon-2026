// Forge entry points. manifest.yml references these exports as index.<name>.
import { handler as resolverHandler } from './resolvers/index.js';
import { runScheduledHandover } from './services/handover.js';
import { loadSettings } from './services/settings.js';
import { checkAccess } from './services/permissions.js';
import { leaveNote, takeTurn } from './services/turn.js';
import { CONFIG } from './lib/config.js';
import { formatLocal } from './lib/shifts.js';
import { shiftBrief, carryOvers, lineHistory } from './actions/index.js';

export { resolverHandler };

export async function schedulerHandler(_event, context) {
  // Installed in both Jira and Confluence, the app has two installations, each with its own trigger
  // and storage. Only the Jira one (where the plant settings live) builds handovers.
  if (String(context?.installContext ?? '').includes(':confluence:')) {
    return { statusCode: 200, statusText: 'OK', body: JSON.stringify({ skipped: 'confluence installation' }) };
  }
  await loadSettings();
  const result = await runScheduledHandover();
  console.log('Vicis scheduler:', JSON.stringify(result));
  // Scheduled triggers expect an HTTP-style response.
  return { statusCode: 200, statusText: 'OK', body: JSON.stringify(result) };
}

/** The person talking to Vicis. Forge passes it in the invocation context. */
const accountOf = (payload, context) =>
  context?.principal?.accountId ?? payload?.context?.accountId ?? payload?.context?.principal?.accountId ?? null;

// Rovo actions receive the action inputs as the first argument.
// Each call loads the site's Plant settings and checks that the person can see the plant project
// (the app reads as itself, so it must not show a project to someone Jira would hide it from).
// Errors become a readable message for the agent instead of a failed call.
const safe = (fn, { write = false } = {}) => async (payload, context) => {
  try {
    await loadSettings();
    const accountId = accountOf(payload, context);
    // No caller, no data: the app reads as itself, so it must know whose permissions apply.
    if (!accountId) return { error: 'Vicis could not tell who is asking, so it shows nothing. Try again from Rovo chat.' };
    const access = await checkAccess(accountId);
    if (access.browse === false) return { error: `This person doesn't have access to the ${CONFIG.projectKey} project in Jira.` };
    if (write && !access.checked) return { error: "Jira couldn't confirm this person's access just now, so nothing was changed." };
    return await fn(payload ?? {}, accountId, access);
  } catch (err) {
    console.error(err);
    return { error: `Vicis could not complete that request: ${err.message}` };
  }
};

export const actionShiftBrief = safe(shiftBrief);
export const actionCarryOvers = safe(carryOvers);
export const actionLineHistory = safe(lineHistory);

// Write actions: Rovo asks the person to confirm before these run.
export const actionTakeTurn = safe(async (_payload, accountId) => {
  const ack = await takeTurn(accountId);
  return ack.alreadyTaken
    ? { done: false, message: `${ack.displayName} already took the turn for the ${ack.shift} at ${formatLocal(ack.at)}.`, ...ack }
    : { done: true, message: `Turn taken for the ${ack.shift}.`, ...ack };
}, { write: true });

export const actionLeaveNote = safe(async (payload, accountId, access) =>
  leaveNote(accountId, { text: payload.note, issueKey: payload.issueKey || undefined, access }),
{ write: true });
