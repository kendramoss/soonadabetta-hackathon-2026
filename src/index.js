// Forge entry points. manifest.yml references these exports as index.<name>.
import { handler as resolverHandler } from './resolvers/index.js';
import { runScheduledHandover } from './services/handover.js';
import { loadSettings } from './services/settings.js';
import { runPrivacyReport } from './services/privacy.js';
import { checkAccess, refusal } from './services/permissions.js';
import { leaveNote, takeTurn } from './services/turn.js';
import { writeUpReport } from './services/report.js';
import { draftHandover } from './services/draft.js';
import { standardNote } from './services/notes.js';
import { NOTE_FORMAT } from './lib/noteFormat.js';
import { CONFIG } from './lib/config.js';
import { formatLocal } from './lib/shifts.js';
import { shiftBrief, carryOvers, lineHistory } from './actions/index.js';
import { checkFixRequired, checkSignedBeforeClose } from './services/workflowChecks.js';

export { resolverHandler };

export async function schedulerHandler(_event, context) {
  // Installed in both Jira and Confluence, the app has two installations, each with its own trigger
  // and storage. Only the Jira one (where the plant settings live) builds handovers.
  if (String(context?.installContext ?? '').includes(':confluence:')) {
    return { statusCode: 200, statusText: 'OK', body: JSON.stringify({ skipped: 'confluence installation' }) };
  }
  await loadSettings();
  const result = await runScheduledHandover();
  // Runs every 5 minutes: log only what it did, not every skip.
  if (!result.skipped) console.log('Vicis scheduler:', JSON.stringify(result));
  // Scheduled triggers expect an HTTP-style response.
  return { statusCode: 200, statusText: 'OK', body: JSON.stringify(result) };
}

/** Every hour: Atlassian's weekly report of stored account IDs, and the clean-up it asks for (#176). */
export async function privacyHandler(_event, context) {
  // Only the Jira installation stores anything about people (see schedulerHandler).
  if (String(context?.installContext ?? '').includes(':confluence:')) {
    return { statusCode: 200, statusText: 'OK', body: JSON.stringify({ skipped: 'confluence installation' }) };
  }
  const result = await runPrivacyReport();
  if (!result.skipped) console.log('Vicis privacy report:', JSON.stringify(result));
  return { statusCode: 200, statusText: 'OK', body: JSON.stringify(result) };
}

/** The person talking to Vicis. Forge passes it in the invocation context. */
// Only the platform's own invocation context: never anything in the payload, which a caller fills in.
const accountOf = (_payload, context) => context?.principal?.accountId ?? null;

/** An agent needs names, never account IDs: they are left out of every answer, wherever they are (#256). */
function withoutAccountIds(v) {
  if (Array.isArray(v)) return v.map(withoutAccountIds);
  if (!v || typeof v !== 'object') return v;
  return Object.fromEntries(Object.entries(v).filter(([k]) => k !== 'accountId' && k !== 'people').map(([k, x]) => [k, withoutAccountIds(x)]));
}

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
    // Fail closed, reading too (#195, #252): only a clear yes from Jira opens the handover.
    if (access.checked && access.browse === false) return { error: `This person doesn't have access to the ${CONFIG.projectKey} project in Jira.` };
    const refused = refusal(access);
    if (refused) return { error: refused };
    return withoutAccountIds(await fn(payload ?? {}, accountId, access));
  } catch (err) {
    console.error(err);
    return { error: `Vicis could not complete that request: ${err.message}` };
  }
};

export const actionShiftBrief = safe(shiftBrief);
export const actionCarryOvers = safe(carryOvers);
export const actionLineHistory = safe(lineHistory);

// Write actions: Rovo asks the person to confirm before these run.
const ISSUE_KEY = /^[A-Z][A-Z0-9_]+-\d+$/;
const keyList = (value) =>
  String(value ?? '')
    .split(/[\s,;]+/)
    .map((k) => k.trim().toUpperCase())
    .filter((k) => ISSUE_KEY.test(k));

export const actionTakeTurn = safe(async (payload, accountId) => {
  // Same read-and-sign rule as the board: the person confirms each Must know item first.
  const ack = await takeTurn(accountId, { confirmedRead: keyList(payload.mustKnowRead), via: 'agent' });
  if (ack.needsRead) {
    return {
      done: false,
      message:
        `Not recorded yet. ${ack.tooEarly ? 'The app had not sent this person these items before, so a confirmation sent now does not count. ' : ''}Show the person each Must know item below and ask them to confirm they have read it. ` +
        `Then call take-the-turn again with mustKnowRead set to the keys they confirmed.`,
      shift: ack.shift,
      mustKnowToConfirm: ack.needsRead,
    };
  }
  const turn = { displayName: ack.displayName, at: ack.at, shift: ack.shift, alreadyTaken: ack.alreadyTaken };
  return ack.alreadyTaken
    ? { done: false, message: `${ack.displayName} already took the turn for the ${ack.shift} at ${formatLocal(ack.at)}.`, ...turn }
    : { done: true, message: `Turn taken for the ${ack.shift}.`, ...turn };
}, { write: true });

export const actionLeaveNote = safe(async (payload, accountId, access) =>
  leaveNote(accountId, {
    text: payload.note,
    issueKey: payload.issueKey || undefined,
    drafted: payload.draftedByVicis === true || payload.draftedByVicis === 'true',
    access,
  }),
{ write: true });

// Draft the handover at shift end (#106). Read-only: it returns a draft and saves nothing.
// The agent is an AI itself, so this uses the fixed rules and the agent writes the words: it costs
// the site none of its built-in AI uses (#130).
export const actionDraftHandover = safe(async (_payload, accountId) => {
  const result = await draftHandover({ useAi: false, accountId });
  return {
    ...result,
    format: NOTE_FORMAT,
    message:
      'This is the rule-based draft in the Vicis Works note format. You may reword it in plainer English following format, ' +
      'using only these facts and keeping every issue key and number. Show the person the draft and ask them to edit ' +
      'or confirm it. Nothing is saved yet. Only when they say to post it, call leave-handover-note with their final ' +
      'text as note and draftedByVicis true. Posting it replaces their earlier notes for this shift (replaces says how ' +
      'many); they are in the draft under "My comments:", so tell the person.',
  };
});

// Put a note in the Vicis format (#130). Read-only; the agent rewrites with its own AI.
export const actionFormatNote = safe(async (payload) => {
  const note = String(payload.note ?? '').trim();
  if (!note) return { error: 'Give the note to format.' };
  const key = payload.issueKey ? String(payload.issueKey).trim().toUpperCase() : null;
  return {
    ruleVersion: await standardNote(note, { issueKey: key }),
    format: NOTE_FORMAT,
    message:
      'ruleVersion is the note tidied by fixed rules. Improve its wording if it helps, following format: keep every ' +
      'fact, issue key, number, time and machine, and add nothing. ' +
      (key ? '' : 'No issue was named, so add no issue key and no tag (Safety, Breakdown...), and post it without issueKey. ') +
      'Write it in English. Show it to the person; only when they confirm, call leave-handover-note with it.',
  };
});

// Rough notes into a clear report (#109). Saves only with confirmed true, after the person has read it.
export const actionWriteUpReport = safe(async (payload, accountId) => writeUpReport(accountId, payload), { write: true });

// Workflow checks (#123): settings load first so the project key and own labels apply.
export async function validateFixRequired(args) {
  await loadSettings();
  return checkFixRequired(args);
}

export async function validateSignedBeforeClose(args) {
  await loadSettings();
  return checkSignedBeforeClose(args);
}
