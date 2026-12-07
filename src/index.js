// Forge entry points. manifest.yml references these exports as index.<name>.
import { handler as resolverHandler } from './resolvers/index.js';
import { runScheduledHandover } from './services/handover.js';
import { shiftBrief, carryOvers, lineHistory } from './actions/index.js';

export { resolverHandler };

export async function schedulerHandler() {
  const result = await runScheduledHandover();
  console.log('Vicis scheduler:', JSON.stringify(result));
  // Scheduled triggers expect an HTTP-style response.
  return { statusCode: 200, statusText: 'OK', body: JSON.stringify(result) };
}

// Rovo actions receive the action inputs as the first argument.
// Errors become a readable message for the agent instead of a failed call.
const safe = (fn) => async (payload) => {
  try {
    return await fn(payload ?? {});
  } catch (err) {
    console.error(err);
    return { error: `Vicis could not complete that request: ${err.message}` };
  }
};

export const actionShiftBrief = safe(shiftBrief);
export const actionCarryOvers = safe(carryOvers);
export const actionLineHistory = safe(lineHistory);
