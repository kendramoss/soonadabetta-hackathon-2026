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
  const acknowledgement = (await kvs.get(ackKey(shiftKey))) ?? null;
  return { ...brief, acknowledgement };
}

export async function getLatestBrief() {
  const key = await kvs.get(LATEST);
  return key ? getBrief(key) : null;
}

export async function saveAcknowledgement(shiftKey, ack) {
  await kvs.set(ackKey(shiftKey), ack);
  return ack;
}
