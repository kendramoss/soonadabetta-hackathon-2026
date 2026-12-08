// The two sides of a handover, shared by the Shift Board and Vicis's write actions:
// the outgoing supervisor leaves notes for the next shift; the incoming one takes the turn.
import apiModule, { route } from '@forge/api';
import { CONFIG } from '../lib/config.js';
import { formatLocal, getPreviousShift, getShiftAt, shiftLabel } from '../lib/shifts.js';
import { getOrCreateBrief } from './handover.js';
import { getDisplayName } from './jira.js';
import { addNote, getBrief, saveAcknowledgement } from './store.js';

// CommonJS interop: see src/resolvers/index.js.
const api = apiModule.default ?? apiModule;

const MAX_NOTE = 500;
const ISSUE_KEY = /^[A-Z][A-Z0-9_]+-\d+$/;

/** "Take the turn" on the latest handover. Idempotent: the first person to take it keeps it. */
export async function takeTurn(accountId, { shiftKey, now = new Date() } = {}) {
  if (!accountId) throw new Error('No signed-in user to take the turn.');
  const brief = shiftKey ? await getBrief(shiftKey) : await getOrCreateBrief(getPreviousShift(now), { now });
  if (!brief) throw new Error('Unknown shift');
  if (brief.acknowledgement) return { ...brief.acknowledgement, shift: brief.shift.label, alreadyTaken: true };
  const ack = await saveAcknowledgement(brief.shift.key, {
    accountId,
    displayName: (await getDisplayName(accountId)) ?? 'Incoming supervisor',
    at: now.toISOString(),
  });
  return { ...ack, shift: brief.shift.label, alreadyTaken: false };
}

async function commentOnIssue(issueKey, text) {
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      body: { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] },
    }),
  });
  if (res.status === 404) throw new Error(`There is no issue ${issueKey}.`);
  if (!res.ok) throw new Error(`Adding the note to ${issueKey} failed (${res.status}).`);
}

/**
 * Leave a note for the next shift. With an issue key it also becomes a signed Jira comment on
 * that issue, so it shows up as the issue's latest note in the next handover.
 */
export async function leaveNote(accountId, { text, issueKey, now = new Date() } = {}) {
  const clean = String(text ?? '').trim().replace(/\s+/g, ' ');
  if (!clean) throw new Error('The note is empty.');
  if (clean.length > MAX_NOTE) throw new Error(`Keep the note under ${MAX_NOTE} characters.`);
  const key = issueKey ? String(issueKey).trim().toUpperCase() : null;
  if (key && !ISSUE_KEY.test(key)) throw new Error(`"${issueKey}" is not an issue key like ${CONFIG.projectKey}-12.`);
  if (key && !key.startsWith(`${CONFIG.projectKey}-`)) {
    throw new Error(`Vicis only adds notes to ${CONFIG.projectKey} issues.`);
  }

  const by = (await getDisplayName(accountId)) ?? 'Outgoing supervisor';
  if (key) await commentOnIssue(key, `${by} (handover note): ${clean}`);

  // Notes belong to the shift being worked now; the next shift reads them with its handover.
  const shift = getShiftAt(now);
  const note = { text: clean, by, accountId: accountId ?? null, at: now.toISOString(), issueKey: key };
  await addNote(shift.key, note);
  return { saved: true, shift: shiftLabel(shift), forNextShiftAt: formatLocal(shift.end), note };
}
