import { kvs } from '@forge/kvs';
import { CONFIG } from '../lib/config.js';

// Keys carry the project, so changing the plant's project in settings never serves the old one's
// handovers, notes or turn records.
const briefKey = (shiftKey) => `brief:${CONFIG.projectKey}:${shiftKey}`;
const ackKey = (shiftKey) => `ack:${CONFIG.projectKey}:${shiftKey}`;
const latestKey = () => `latest:${CONFIG.projectKey}`;

export async function saveBrief(brief) {
  await kvs.set(briefKey(brief.shift.key), brief);
  const latest = await kvs.get(latestKey());
  // Only move "latest" forward, so regenerating an old shift doesn't hide the newest one.
  if (!latest || latest < brief.shift.key) await kvs.set(latestKey(), brief.shift.key);
}

export async function getBrief(shiftKey) {
  const brief = await kvs.get(briefKey(shiftKey));
  if (!brief) return null;
  const [acknowledgement, notes] = await Promise.all([kvs.get(ackKey(shiftKey)), getNotes(shiftKey)]);
  return { ...brief, acknowledgement: acknowledgement ?? null, notes };
}

// Handover notes: what the outgoing supervisor writes for the next shift, kept with their shift.
const notesKey = (shiftKey) => `notes:${CONFIG.projectKey}:${shiftKey}`;
const MAX_NOTES = 20;

export async function getNotes(shiftKey) {
  return (await kvs.get(notesKey(shiftKey))) ?? [];
}

export async function addNote(shiftKey, note) {
  const notes = [...(await getNotes(shiftKey)), note].slice(-MAX_NOTES);
  await kvs.set(notesKey(shiftKey), notes);
  return notes;
}

/** Replace a shift's notes (used by the demo reset). */
export async function setNotes(shiftKey, notes) {
  await kvs.set(notesKey(shiftKey), notes.slice(-MAX_NOTES));
}

export async function clearAcknowledgement(shiftKey) {
  await kvs.delete(ackKey(shiftKey));
}

/** Whether a shift has a stored handover: one read, without its turn and notes. */
export async function briefExists(shiftKey) {
  return !!(await kvs.get(briefKey(shiftKey)));
}

export async function getLatestBrief() {
  const key = await kvs.get(latestKey());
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
  if (next.length !== current.length) await kvs.set(readsKey(shiftKey, accountId), next);
  return next;
}

export async function setRead(shiftKey, accountId, issueKey, read) {
  const current = await getReads(shiftKey, accountId);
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
  try {
    await kvs.set(ackKey(shiftKey), ack, { keyPolicy: 'FAIL_IF_EXISTS' });
    return { ack, saved: true };
  } catch (err) {
    // The failure is a conflict only if a turn is there now; anything else is a real error.
    const held = await kvs.get(ackKey(shiftKey));
    if (held) return { ack: held, saved: false };
    throw err;
  }
}
