import { kvs } from '@forge/kvs';

const briefKey = (shiftKey) => `brief:${shiftKey}`;
const ackKey = (shiftKey) => `ack:${shiftKey}`;
const LATEST = 'brief:latest';

export async function saveBrief(brief) {
  await kvs.set(briefKey(brief.shift.key), brief);
  const latest = await kvs.get(LATEST);
  // Only move "latest" forward, so regenerating an old shift doesn't hide the newest one.
  if (!latest || latest < brief.shift.key) await kvs.set(LATEST, brief.shift.key);
}

export async function getBrief(shiftKey) {
  const brief = await kvs.get(briefKey(shiftKey));
  if (!brief) return null;
  const [acknowledgement, notes] = await Promise.all([kvs.get(ackKey(shiftKey)), getNotes(shiftKey)]);
  return { ...brief, acknowledgement: acknowledgement ?? null, notes };
}

// Handover notes: what the outgoing supervisor writes for the next shift, kept with their shift.
const notesKey = (shiftKey) => `notes:${shiftKey}`;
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

export async function getLatestBrief() {
  const key = await kvs.get(LATEST);
  return key ? getBrief(key) : null;
}

export async function saveAcknowledgement(shiftKey, ack) {
  await kvs.set(ackKey(shiftKey), ack);
  return ack;
}
