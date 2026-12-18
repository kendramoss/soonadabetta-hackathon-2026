// The two sides of a handover, shared by the Shift Board and Vicis's write actions:
// the outgoing supervisor leaves notes for the next shift; the incoming one takes the turn.
import { randomUUID } from 'node:crypto';
import apiModule, { route } from '@forge/api';
import { CONFIG } from '../lib/config.js';
import { laterMark } from '../lib/brief.js';
import { formatLocal, getPreviousShift, getShiftAt, shiftLabel } from '../lib/shifts.js';
import { briefToSign } from './handover.js';
import { getDisplayName } from './jira.js';
import { MAX_NOTES, plainNoteCount, addNote, addReads, addShown, addSignoff, getReads, getShown, removeNote, removeOwnNotes, mustKnowKeys, removeTurn, getBrief, saveAcknowledgement } from './store.js';
import { signNote } from '../lib/people.js';
import { rememberWriter } from './privacy.js';
import { requireComment } from './permissions.js';
import { MAX_DRAFT } from '../lib/draft.js';
import { standardNote } from './notes.js';
import { tidyNote, withoutTag } from '../lib/noteFormat.js';

// CommonJS interop: see src/resolvers/index.js.
const api = apiModule.default ?? apiModule;

const MAX_NOTE = 500;
const ISSUE_KEY = /^[A-Z][A-Z0-9_]+-\d+$/;

/**
 * The handover this person is about to sign, up to date (#262). An earlier one comes back only if it
 * was signed, to say by whom: a tab left open overnight must not sign yesterday's.
 */
async function handoverToSign(shiftKey, now) {
  const latest = getPreviousShift(now);
  if (shiftKey && shiftKey !== latest.key) {
    const brief = await getBrief(shiftKey);
    if (brief && !brief.acknowledgement) throw new Error('A newer handover is ready. Reload the board to read and sign it.');
    return brief;
  }
  try {
    return await briefToSign(latest, { now });
  } catch (err) {
    console.error('Checking the handover before signing failed', err);
    throw new Error("Jira can't be checked for new safety issues right now, so the turn was not taken. Try again in a minute.");
  }
}

/**
 * "Take the turn" on the latest handover. Idempotent: the first person to take it keeps it.
 * With needTicks (the board), every Must know item must be ticked as read, or nothing is recorded.
 * With confirmedRead (Rovo and MCP), the same read-and-sign rule as the board applies: every
 * Must know item must be confirmed as read first, or nothing is recorded and the unread items
 * come back as needsRead for the agent to show. A confirmation counts only for an item the app has
 * already sent this person, here or in get-shift-brief (#223): `tooEarly` says some were not.
 */
export async function takeTurn(accountId, { shiftKey, needTicks = false, confirmedRead, via = 'board', now = new Date() } = {}) {
  if (!accountId) throw new Error('No signed-in user to take the turn.');
  if (!shiftKey) {
    // Asked within half an hour of a shift change: they mean the handover about to be built.
    const current = getShiftAt(now);
    const untilEnd = current.end.getTime() - now.getTime();
    if (untilEnd < 30 * 60 * 1000) {
      throw new Error(`The handover for the ${shiftLabel(current)} is built at ${formatLocal(current.end).split(', ')[1]}. Take the turn after that.`);
    }
  }
  const brief = await handoverToSign(shiftKey, now);
  if (!brief) throw new Error('Unknown shift');
  if (brief.acknowledgement) return { ...brief.acknowledgement, shift: brief.shift.label, alreadyTaken: true };
  const mustKnow = brief.mustKnow ?? [];
  if (needTicks) {
    const ticked = new Set(await getReads(brief.shift.key, accountId));
    const unread = mustKnow.map((i) => i.key).filter((k) => !ticked.has(k));
    if (unread.length) throw new Error(`Tick each Must know item as read first: ${unread.join(', ')}.`);
  }
  if (confirmedRead) {
    const keys = new Set(mustKnow.map((i) => i.key));
    const shown = new Set(confirmedRead.length ? await getShown(brief.shift.key, accountId) : []);
    const reads = new Set(await addReads(brief.shift.key, accountId, confirmedRead.filter((k) => keys.has(k) && shown.has(k))));
    const unread = mustKnow.filter((i) => !reads.has(i.key));
    if (unread.length) {
      await addShown(brief.shift.key, accountId, unread.map((i) => i.key));
      return {
        shift: brief.shift.label,
        alreadyTaken: false,
        tooEarly: unread.some((i) => confirmedRead.includes(i.key)),
        needsRead: unread.map((i) => ({ key: i.key, summary: i.summary, category: i.category, url: i.url, ...laterMark(i) })),
      };
    }
  }
  const { ack, saved } = await saveAcknowledgement(brief.shift.key, {
    id: randomUUID(),
    // What was signed: the shift by its real times, and each Must know item confirmed.
    start: brief.shift.start ?? null,
    end: brief.shift.end ?? null,
    keys: mustKnow.map((i) => i.key),
    accountId,
    displayName: (await getDisplayName(accountId)) ?? 'Incoming supervisor',
    at: now.toISOString(),
  });
  if (saved) {
    // Someone's refresh can add an item between the check above and the save. That item was not
    // signed for: take the turn back and ask again.
    const signed = new Set(ack.keys);
    if (((await mustKnowKeys(brief.shift.key)) ?? []).some((k) => !signed.has(k))) {
      await removeTurn(brief.shift.key, ack);
      return takeTurn(accountId, { shiftKey, needTicks, confirmedRead, via, now });
    }
    // The sign-off history (#124). A failure here must not undo a turn already taken.
    await addSignoff({
      event: 'signed',
      shiftKey: brief.shift.key,
      shift: brief.shift.label,
      accountId,
      displayName: ack.displayName,
      at: ack.at,
      via,
      confirmed: mustKnow.map((i) => ({ key: i.key, summary: i.summary, category: i.category ?? null })),
    }).catch((err) => console.error('Sign-off history: not written', err?.message ?? err));
  }
  return { ...ack, shift: brief.shift.label, alreadyTaken: !saved };
}

/** Undo a turn taken by mistake. Only the person who took it can give it back. */
export async function giveBackTurn(accountId, { shiftKey, now = new Date() } = {}) {
  const key = shiftKey ?? getPreviousShift(now).key;
  const brief = await getBrief(key);
  if (!brief?.acknowledgement) return { undone: false, message: 'Nobody has taken the turn yet.' };
  if (brief.acknowledgement.accountId !== accountId) {
    throw new Error(`Only ${brief.acknowledgement.displayName} can give back the turn they took.`);
  }
  if (!(await removeTurn(key, brief.acknowledgement))) return { undone: false, message: 'This turn was already given back.' };
  // Giving back is part of the record too: the earlier sign-off stays in the history.
  await addSignoff({
    event: 'given back',
    shiftKey: key,
    shift: brief.shift?.label ?? key,
    accountId,
    displayName: brief.acknowledgement.displayName,
    at: now.toISOString(),
    via: 'board',
    confirmed: [],
  }).catch((err) => console.error('Sign-off history: not written', err?.message ?? err));
  return { undone: true };
}

/** Notes written in the first NOTE_GRACE_MIN of a shift still belong to the shift that just ended. */
export const NOTE_GRACE_MIN = 45;
export function noteShift(now) {
  const current = getShiftAt(now);
  return now.getTime() - current.start.getTime() < NOTE_GRACE_MIN * 60 * 1000 ? getPreviousShift(now) : current;
}

/**
 * Take back your own note (#172), until the next supervisor takes the turn. A copy posted as a Jira
 * comment stays in Jira: comments belong to the site.
 */
export async function removeMyNote(accountId, { at, now = new Date() } = {}) {
  const shift = noteShift(now);
  const result = await removeNote(shift.key, accountId, String(at ?? ''));
  if (result === 'signed') throw new Error("The next supervisor has signed, so this note can't be removed. Add a new note to correct it.");
  if (result === 'missing') throw new Error("This note can't be removed: it isn't yours, or it has already gone to the next shift.");
  return { removed: true, shiftKey: shift.key };
}

/** An issue moved to another project still answers to its old key: no note goes there (#256). */
async function checkInPlant(issueKey) {
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}?fields=project`, { headers: { Accept: 'application/json' } });
  if (res.status === 404) throw new Error(`There is no issue ${issueKey}.`);
  if (!res.ok) throw new Error(`Adding the note to ${issueKey} failed (${res.status}).`);
  if (!(await res.json()).key?.startsWith(`${CONFIG.projectKey}-`)) throw new Error(`Vicis Works only adds notes to ${CONFIG.projectKey} issues.`);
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
/**
 * With drafted, the note is a handover Ask Vicis drafted and the person checked and posted (#106):
 * it keeps its line breaks, may be longer, and is labelled as drafted. It is never put on an issue.
 */
export async function leaveNote(accountId, { text, issueKey, access, drafted = false, now = new Date() } = {}) {
  const clean = drafted
    ? String(text ?? '').split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n')
    : String(text ?? '').trim().replace(/\s+/g, ' ');
  if (!clean) throw new Error('The note is empty.');
  const max = drafted ? MAX_DRAFT : MAX_NOTE;
  if (clean.length > max) throw new Error(`Keep the note under ${max} characters.`);
  if (drafted) issueKey = null;
  const key = issueKey ? String(issueKey).trim().toUpperCase() : null;
  if (key && !ISSUE_KEY.test(key)) throw new Error(`"${issueKey}" is not an issue key like ${CONFIG.projectKey}-12.`);
  if (key && !key.startsWith(`${CONFIG.projectKey}-`)) {
    throw new Error(`Vicis Works only adds notes to ${CONFIG.projectKey} issues.`);
  }
  // Every note in the Vicis format (#130), whoever wrote it: the fixed rules, free and always on.
  // Spelled-out shorthand can make it longer; then the person's own text is kept.
  // On the issue itself the tag and key would repeat what the issue says, so the comment has neither.
  const fit = (t) => (t && t.length <= max ? t : clean);
  const saved = fit(await standardNote(clean, { issueKey: key, now }).catch(() => clean));
  const onIssue = key ? fit(withoutTag(await standardNote(clean, { now }).catch(() => clean), key)) : null;

  if (key) {
    await requireComment(accountId, access);
    await checkInPlant(key);
  }

  // Notes belong to the shift being worked now; the next shift reads them with its handover.
  // In the first minutes of a shift the outgoing supervisor is usually still finishing up, so a
  // note written then goes with the handover that was just given, not the next one.
  const shift = noteShift(now);
  // Checked before anything is posted, so a refused note never lands on the issue alone (#146).
  if (!drafted && (await plainNoteCount(shift.key)) >= MAX_NOTES) {
    throw new Error(`This shift already has ${MAX_NOTES} notes. Use Draft the handover to put them into one note.`);
  }

  const name = await getDisplayName(accountId);
  const by = name ?? 'Outgoing supervisor';
  if (key && name) await rememberWriter(accountId, name);
  if (key) await commentOnIssue(key, signNote(by, onIssue));

  const note = { text: saved, by, accountId: accountId ?? null, at: now.toISOString(), issueKey: key, ...(drafted ? { drafted: true } : {}) };
  // A posted draft that still contains this person's earlier notes replaces them, so the next shift
  // reads each thing once (#131). Notes it left out stay. Comments already on Jira issues stay.
  const sameRules = (t) => tidyNote(t, { projectKey: CONFIG.projectKey });
  const replaced = drafted ? await removeOwnNotes(shift.key, accountId, saved, sameRules) : 0;
  await addNote(shift.key, note);
  return { saved: true, shift: shiftLabel(shift), forNextShiftAt: formatLocal(shift.end), note, ...(replaced ? { replaced } : {}) };
}
