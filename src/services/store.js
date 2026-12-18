import { kvs, WhereConditions } from '@forge/kvs';
import { CONFIG } from '../lib/config.js';
import { goneKey, noteNames, putNoteNames, sameTurn, takeNoteNames } from '../lib/people.js';
import { getShiftByKey, sameShift } from '../lib/shifts.js';
import { packBrief, unpackBrief } from '../lib/storedBrief.js';
import { noteWriters, rememberPeople } from './privacy.js';

// Keys carry the project, so changing the plant's project in settings never serves the old one's
// handovers, notes or turn records.
const briefKey = (shiftKey) => `brief:${CONFIG.projectKey}:${shiftKey}`;
const ackKey = (shiftKey) => `ack:${CONFIG.projectKey}:${shiftKey}`;
// { key, end } of the handover that ended last. Before #262 only its key was kept, under `latest:`.
const newestKey = () => `newest:${CONFIG.projectKey}`;
const latestKey = () => `latest:${CONFIG.projectKey}`;

/** `people` is { accountId: name } for the names in the brief, so they can be erased later (#176). */
export async function saveBrief(brief, people = {}) {
  const names = noteNames(brief);
  const { value, people: writers } = takeNoteNames(brief, names.length ? await noteWriters(names) : {});
  await rememberPeople([...Object.keys(people), ...Object.keys(writers)], brief.generatedAt);
  // Stored compactly so a busy plant's handover still fits one storage value (#115).
  const stored = packBrief({ ...value, people: { ...people, ...writers } });
  if (stored.storedTrim) console.warn(`Handover ${brief.shift.key} trimmed to fit storage`, JSON.stringify(stored.storedTrim));
  await kvs.set(briefKey(brief.shift.key), stored);
  await moveNewest(brief.shift);
}

/**
 * Only move "latest" forward, so building an old shift again doesn't hide the newest one. By the time
 * the shifts ended, not their keys: a shift that starts after midnight has the latest date but not
 * always the latest letter. After a change of shifts, a pointer to one that no longer exists gives way.
 */
async function moveNewest({ key, end }) {
  const newest = await kvs.get(newestKey());
  const still = newest?.end && getShiftByKey(newest.key)?.end.toISOString() === newest.end;
  if (still && newest.end >= end) return;
  await kvs.set(newestKey(), { key, end: end ?? null });
}

// A tiny mark that a shift's handover was published, for the 5-minute job (#170). Only needed while
// that job still looks at the shift, so it expires by itself. { start, end } say which shift it means;
// when the page could not be saved it also has { tries, next }: how often, and when to try again (#259).
const publishedKey = (shiftKey) => `published:${CONFIG.projectKey}:${shiftKey}`;
const timesOf = ({ start, end }) => ({ start: new Date(start).toISOString(), end: new Date(end).toISOString() });
const setMark = (shift, more) => kvs.set(publishedKey(shift.key), { ...timesOf(shift), ...more }, { ttl: { value: 2, unit: 'DAYS' } });

/** This shift's mark, or null. One from before #259 (just 1) doesn't say which shift it means, so it is null too. */
export async function getPublishMark(shift) {
  const mark = await kvs.get(publishedKey(shift.key));
  const { start, end } = timesOf(shift);
  return mark?.start === start && mark.end === end ? mark : null;
}
export const markPublished = (shift) => setMark(shift, {});

/** Try the page again 5 minutes from now, then 10, 20, 40 and 80: each try reads the whole handover (#170). */
export async function markPageFailed(shift, now) {
  const tries = ((await getPublishMark(shift))?.tries ?? 0) + 1;
  // Half a minute early, so a run that starts a little sooner than the last one still counts.
  const next = new Date(now.getTime() + 5 * 60 * 1000 * 2 ** (tries - 1) - 30 * 1000).toISOString();
  await setMark(shift, { tries, next });
}

/** The stored handover, or null when there is none for the hours this shift has now (#262). */
export async function getBrief(shiftKey) {
  const stored = unpackBrief(await kvs.get(briefKey(shiftKey)));
  if (!stored || !sameShift(stored.shift, getShiftByKey(shiftKey))) return null;
  // Account IDs are only for the privacy clean-up: the board and agents don't get them.
  const { people: _people, ...brief } = putNoteNames(stored);
  const [acknowledgement, notes] = await Promise.all([getTurn(shiftKey, brief.shift), getNotes(shiftKey)]);
  return { ...brief, acknowledgement, notes };
}

/**
 * A turn counts only for the shift it was taken on (#262). One from before its hours were kept with it
 * can't be for a shift that ended after it was taken: nobody signs a shift that is still running.
 */
const turnOn = (ack, shift) =>
  !!ack && (ack.end ? sameShift(ack, shift) : !(ack.at && shift?.end && new Date(ack.at) < new Date(shift.end)));

/** Who holds the turn on a shift, or null: a tiny read, without the handover. */
export async function getTurn(shiftKey, shift = getShiftByKey(shiftKey)) {
  const ack = await kvs.get(ackKey(shiftKey));
  return turnOn(ack, shift) ? ack : null;
}

/**
 * Before a handover is stored under a key that holds another shift's (the hours changed in Plant
 * settings): that one is kept aside, and its turn and read ticks don't pass to the new shift (#262).
 */
export async function setAsideOtherShift(shift) {
  const other = await kvs.get(briefKey(shift.key));
  if (!other || sameShift(other.shift, shift)) return;
  await kvs.set(`${briefKey(shift.key)}:${other.shift.start}`, other);
  const ack = await kvs.get(ackKey(shift.key));
  if (ack && !(ack.end && sameShift(ack, shift))) await removeTurn(shift.key, ack);
  // One per person who ticked or was sent the list: far fewer than 100.
  for (const prefix of [readsKey(shift.key, ''), shownKey(shift.key, '')]) {
    const { results } = await kvs.query().where('key', WhereConditions.beginsWith(prefix)).limit(100).getMany();
    await Promise.all(results.map((r) => kvs.delete(r.key)));
  }
}

/** Note on a stored handover that its Confluence page was saved. Nothing else about it changes. */
export async function setPublished(shiftKey, { confluenceUrl, publishedAt }) {
  const stored = await kvs.get(briefKey(shiftKey));
  if (stored) await kvs.set(briefKey(shiftKey), { ...stored, confluenceUrl, publishedAt });
}

// Handover notes: what the outgoing supervisor writes for the next shift, kept with their shift.
// Each note has its own key, so two notes saved at the same moment can't overwrite each other (#91).
// Keys sort by time, so a prefix query returns them oldest first.
const noteKeyPrefix = (shiftKey) => `note:${CONFIG.projectKey}:${shiftKey}:`;
const noteKey = (shiftKey, at) => `${noteKeyPrefix(shiftKey)}${at}-${Math.random().toString(36).slice(2, 10)}`;
// Before #91 a shift's notes were one list under this key; it is still read so older notes show.
const legacyNotesKey = (shiftKey) => `notes:${CONFIG.projectKey}:${shiftKey}`;
// Plain notes per shift (#146): past this a new note is refused with a message, never dropped
// silently. A posted draft replaces its writer's own notes, so drafts stay allowed.
export const MAX_NOTES = 20;

async function noteEntries(shiftKey) {
  const entries = [];
  let cursor;
  do {
    let query = kvs.query().where('key', WhereConditions.beginsWith(noteKeyPrefix(shiftKey))).limit(100);
    if (cursor) query = query.cursor(cursor);
    const page = await query.getMany();
    entries.push(...page.results);
    cursor = page.nextCursor;
  } while (cursor);
  return entries;
}

export async function getNotes(shiftKey) {
  const [legacy, entries] = await Promise.all([kvs.get(legacyNotesKey(shiftKey)), noteEntries(shiftKey)]);
  return [...(legacy ?? []), ...entries.map((e) => e.value)];
}

/** How many plain (not drafted) notes a shift holds. */
export async function plainNoteCount(shiftKey) {
  return (await getNotes(shiftKey)).filter((n) => !n?.drafted).length;
}

export async function addNote(shiftKey, note) {
  await rememberPeople([note.accountId], note.at);
  await kvs.set(noteKey(shiftKey, note.at ?? new Date().toISOString()), note);
  return getNotes(shiftKey);
}

/**
 * Remove one person's own (not drafted) notes from a shift that a posted draft contains word for
 * word, and their earlier draft: the new draft replaces them. A note it left out or reworded stays.
 */
export async function removeOwnNotes(shiftKey, accountId, draftText, normalize = (t) => t) {
  if (!accountId || !draftText) return 0;
  // Both sides through the same rules, so a note saved before a rule changed still matches.
  const squash = (t) => String(normalize(String(t ?? ''))).replace(/\s+/g, ' ').trim().toLowerCase();
  const posted = squash(draftText);
  // Their earlier posted draft goes too: one handover per person per shift, the latest.
  const inDraft = (n) =>
    n?.accountId === accountId && (n.drafted || (squash(n.text) && posted.includes(squash(n.text))));
  const entries = (await noteEntries(shiftKey)).filter((e) => inDraft(e.value));
  await Promise.all(entries.map((e) => kvs.delete(e.key)));
  return entries.length;
}

/**
 * Remove one person's own note (#172). Not once the next supervisor has signed: what they read
 * stays as they read it. Returns 'removed', 'signed' or 'missing'.
 */
export async function removeNote(shiftKey, accountId, at) {
  const mine = (await noteEntries(shiftKey)).filter((e) => accountId && e.value?.accountId === accountId && e.value.at === at);
  if (!mine.length) return 'missing';
  if (await getTurn(shiftKey)) return 'signed';
  await Promise.all(mine.map((e) => kvs.delete(e.key)));
  return 'removed';
}

/** Replace a shift's notes (used by the demo reset). */
export async function setNotes(shiftKey, notes) {
  const old = await noteEntries(shiftKey);
  await Promise.all([kvs.delete(legacyNotesKey(shiftKey)), ...old.map((e) => kvs.delete(e.key))]);
  // Written one after another so each gets its own time-ordered key in the given order.
  for (const [i, note] of notes.slice(-MAX_NOTES).entries()) {
    const at = note.at ?? new Date().toISOString();
    await kvs.set(`${noteKeyPrefix(shiftKey)}${at}-${String(i).padStart(2, '0')}`, note);
  }
}

/**
 * Remove this exact turn, and never one taken after it (#262). Forge can't delete on a condition, so
 * whoever removes a turn first writes a mark only one caller can write; the other leaves the turn
 * alone. Returns whether this call removed it.
 */
export async function removeTurn(shiftKey, ack) {
  const mark = goneKey(ackKey(shiftKey), ack);
  const ttl = { value: 1, unit: 'DAYS' };
  const at = new Date().toISOString();
  try {
    await kvs.set(mark, at, { keyPolicy: 'FAIL_IF_EXISTS', ttl });
  } catch (err) {
    const marked = await kvs.get(mark);
    if (!marked) throw err;
    // Another call is at it, or stopped halfway: no call lives longer than a minute.
    if (Date.now() - new Date(marked).getTime() < 60 * 1000) return false;
    await kvs.set(mark, at, { ttl });
  }
  if (!sameTurn(await kvs.get(ackKey(shiftKey)), ack)) return false;
  await kvs.delete(ackKey(shiftKey));
  return true;
}

/** The demo reset's: whoever holds the turn. */
export async function clearAcknowledgement(shiftKey) {
  await kvs.delete(ackKey(shiftKey));
}

/**
 * The Must know keys of a stored handover, or null when there is none: one read, without its turn
 * and notes. Read ticks are kept only for these, so one person's list can't grow without limit.
 */
export async function mustKnowKeys(shiftKey) {
  const stored = await kvs.get(briefKey(shiftKey));
  if (!stored || !sameShift(stored.shift, getShiftByKey(shiftKey))) return null;
  return stored.mustKnowKeys ?? (stored.mustKnow ?? []).map((i) => i.key);
}

export async function getLatestBrief() {
  const key = (await kvs.get(newestKey()))?.key ?? (await kvs.get(latestKey()));
  return key ? getBrief(key) : null;
}

// Read-and-sign: which Must know items each person has ticked as read, per shift.
const readsKey = (shiftKey, accountId) => `reads:${CONFIG.projectKey}:${shiftKey}:${accountId}`;

export async function getReads(shiftKey, accountId) {
  if (!accountId) return [];
  return (await kvs.get(readsKey(shiftKey, accountId))) ?? [];
}

/** Mark several items read at once (Must know items confirmed in Rovo or an MCP agent). */
export async function addReads(shiftKey, accountId, issueKeys) {
  const current = await getReads(shiftKey, accountId);
  const next = [...new Set([...current, ...issueKeys])];
  if (!current.length) await rememberPeople([accountId]);
  if (next.length !== current.length) await kvs.set(readsKey(shiftKey, accountId), next);
  return next;
}

// Which Must know items the app has sent this person through an agent, per shift (#223). A
// confirmation counts only for an item on this list, so an agent can't confirm what it never asked for.
const shownKey = (shiftKey, accountId) => `shown:${CONFIG.projectKey}:${shiftKey}:${accountId}`;

export async function getShown(shiftKey, accountId) {
  if (!accountId) return [];
  return (await kvs.get(shownKey(shiftKey, accountId))) ?? [];
}

export async function addShown(shiftKey, accountId, issueKeys) {
  if (!accountId || !issueKeys.length) return;
  const current = await getShown(shiftKey, accountId);
  const next = [...new Set([...current, ...issueKeys])];
  if (next.length === current.length) return;
  if (!current.length) await rememberPeople([accountId]);
  await kvs.set(shownKey(shiftKey, accountId), next);
}

export async function setRead(shiftKey, accountId, issueKey, read) {
  const current = await getReads(shiftKey, accountId);
  if (!current.length) await rememberPeople([accountId]);
  const next = read ? [...new Set([...current, issueKey])] : current.filter((k) => k !== issueKey);
  await kvs.set(readsKey(shiftKey, accountId), next);
  return next;
}

/**
 * Save the turn only if nobody holds it yet. Two people taking the turn at the same moment both
 * pass the read in takeTurn, so the write itself must refuse the second one (#80).
 * Returns { ack, saved }: when saved is false, ack is the turn someone else already holds.
 */
export async function saveAcknowledgement(shiftKey, ack) {
  await rememberPeople([ack.accountId], ack.at);
  try {
    await kvs.set(ackKey(shiftKey), ack, { keyPolicy: 'FAIL_IF_EXISTS' });
    return { ack, saved: true };
  } catch (err) {
    // The failure is a conflict only if a turn is there now; anything else is a real error.
    const held = await kvs.get(ackKey(shiftKey));
    // Ours: it was saved, and only the answer got lost (#262).
    if (ack.id && held?.id === ack.id) return { ack, saved: true };
    if (turnOn(held, ack.end ? ack : getShiftByKey(shiftKey))) return { ack: held, saved: false };
    // A turn left from a shift with other hours: it makes way, once.
    if (!held || !(await removeTurn(shiftKey, held))) throw err;
    await kvs.set(ackKey(shiftKey), ack, { keyPolicy: 'FAIL_IF_EXISTS' });
    return { ack, saved: true };
  }
}

// Sign-off history (#124): one entry per sign-off or give-back, written once. The only later change
// is to the person: a new name, or no name once their Atlassian account is closed (#176). It exists
// so an auditor can see who signed each handover, when, what they confirmed, and from where.
const signoffPrefix = () => `signoff:${CONFIG.projectKey}:`;

export async function addSignoff(entry) {
  await rememberPeople([entry.accountId], entry.at);
  const at = entry.at ?? new Date().toISOString();
  const key = `${signoffPrefix()}${at}-${Math.random().toString(36).slice(2, 8)}`;
  await kvs.set(key, { ...entry, at }, { keyPolicy: 'FAIL_IF_EXISTS' });
}

/** Sign-offs since a time, newest first. */
export async function getSignoffs({ since = new Date(Date.now() - 30 * 24 * 3600 * 1000), max = 500 } = {}) {
  const from = `${signoffPrefix()}${since.toISOString()}`;
  const out = [];
  let cursor;
  do {
    let query = kvs.query().where('key', WhereConditions.beginsWith(signoffPrefix())).limit(100);
    if (cursor) query = query.cursor(cursor);
    const page = await query.getMany();
    out.push(...page.results.filter((e) => e.key >= from).map((e) => e.value));
    cursor = page.nextCursor;
  } while (cursor && out.length < max);
  return out.sort((a, b) => b.at.localeCompare(a.at)).slice(0, max);
}
