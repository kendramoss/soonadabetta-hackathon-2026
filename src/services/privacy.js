// Atlassian's rule for apps that store personal data (#176): report every stored account ID each
// week, then erase people whose account was closed and update people whose details changed.
// https://developer.atlassian.com/platform/forge/user-privacy-guidelines/
import { privacy } from '@forge/api';
import { kvs, WhereConditions } from '@forge/kvs';
import { changeBrief, changePerson, FORMER, goneKey, noteChange, sameTurn } from '../lib/people.js';
import { getDisplayName } from './jira.js';

const HOUR = 60 * 60 * 1000;
const CYCLE = 7 * 24 * HOUR; // Atlassian's default cycle: never report an account more often
const BUDGET_MS = 15 * 1000; // work per run; a big clean-up carries on in the next run

// One tiny record per person, so the weekly report never reads the handovers themselves (#170).
// `at` is when the oldest stored copy of their name was read from Atlassian, so it is written once.
const PERSON = 'person:';
const NEXT = 'privacy:next';
const JOB = 'privacy:job';
const LISTED = 'privacy:listed';

/** Note that the app now stores something about these people. Called before it is stored. */
export async function rememberPeople(accountIds, at = new Date().toISOString()) {
  const ids = [...new Set(accountIds)].filter((id) => id && id !== 'unknown');
  await Promise.all(
    ids.map(async (id) => {
      if (!(await kvs.get(PERSON + id))) await kvs.set(PERSON + id, { at });
    }),
  );
}

// Who has left a note on an issue, by name: Jira shows the app as its author, so this is how the app
// knows whose name a note starts with (#255). One tiny record per person.
const WRITER = 'writer:';
const WRITERS_LISTED = 'privacy:writers';

/** Note a person's name before it goes in front of their note on an issue. */
export async function rememberWriter(accountId, name) {
  if (!accountId || !name) return;
  await rememberPeople([accountId]);
  if ((await kvs.get(WRITER + accountId))?.by !== name) await kvs.set(WRITER + accountId, { accountId, by: name });
}

/** { accountId: name } of everyone who left a note. Once per site, the people in notes from before #255. */
async function allWriters() {
  const writers = {};
  const read = async (prefix, see) => {
    let cursor;
    do {
      const found = await page(prefix, cursor);
      for (const { value } of found.results) [value].flat().forEach(see);
      cursor = found.nextCursor;
    } while (cursor);
  };
  if (!(await kvs.get(WRITERS_LISTED))) {
    const see = (n) => n?.accountId && n.by && n.by !== FORMER && (writers[n.accountId] = n.by);
    await read('notes:', see);
    await read('note:', see);
    for (const [id, name] of Object.entries(writers)) if (!(await kvs.get(WRITER + id))) await rememberWriter(id, name);
    await kvs.set(WRITERS_LISTED, true);
  }
  await read(WRITER, (w) => (writers[w.accountId] = w.by));
  return writers;
}

/** The people known to have left notes under these names. */
export async function noteWriters(names) {
  return Object.fromEntries(Object.entries(await allWriters()).filter(([, name]) => names.includes(name)));
}

async function page(prefix, cursor, limit = 100) {
  let query = kvs.query().where('key', WhereConditions.beginsWith(prefix)).limit(limit);
  if (cursor) query = query.cursor(cursor);
  return query.getMany();
}

async function storedPeople() {
  const people = [];
  let cursor;
  do {
    const found = await page(PERSON, cursor);
    people.push(...found.results.map((r) => ({ accountId: r.key.slice(PERSON.length), updatedAt: r.value.at })));
    cursor = found.nextCursor;
  } while (cursor);
  return people;
}

/** Once per site: list the people stored before this report existed. */
async function listEarlierPeople() {
  const oldest = {};
  const see = (id, at) => {
    if (!id) return;
    const when = at ?? new Date(0).toISOString(); // no date kept: treat it as old
    if (!oldest[id] || when < oldest[id]) oldest[id] = when;
  };
  const sources = {
    'ack:': (_key, v) => see(v?.accountId, v?.at),
    'note:': (_key, v) => see(v?.accountId, v?.at),
    'notes:': (_key, v) => (v ?? []).forEach((n) => see(n.accountId, n.at)),
    'signoff:': (_key, v) => see(v?.accountId, v?.at),
    // reads:<project>:<shift>:<account ID>, and an account ID can hold a colon itself.
    'reads:': (key) => see(key.split(':').slice(3).join(':')),
    'shown:': (key) => see(key.split(':').slice(3).join(':')),
    'lang:': (key) => see(key.slice('lang:'.length)),
  };
  for (const [prefix, read] of Object.entries(sources)) {
    let cursor;
    do {
      const found = await page(prefix, cursor);
      for (const { key, value } of found.results) read(key, value);
      cursor = found.nextCursor;
    } while (cursor);
  }
  for (const [id, at] of Object.entries(oldest)) {
    const known = await kvs.get(PERSON + id);
    if (id !== 'unknown' && (!known || at < known.at)) await kvs.set(PERSON + id, { at });
  }
}

// Every kind of record that can name a person, in every project the plant has used.
const STEPS = [
  { prefix: 'brief:', change: changeBrief, limit: 10 }, // handovers are big: a few at a time
  { prefix: 'ack:', change: changePerson },
  { prefix: 'note:', change: changePerson },
  {
    prefix: 'notes:', // notes from before #91: one list per shift
    change: (list, changes) => {
      const next = (list ?? []).map((n) => changePerson(n, changes) ?? n);
      return next.some((n, i) => n !== list[i]) ? next : null;
    },
  },
  { prefix: 'signoff:', change: changePerson },
  { prefix: WRITER, change: changePerson, inKey: true }, // gone when closed, renamed when renamed
  { prefix: 'reads:', closedOnly: true }, // the account ID is in the key
  { prefix: 'shown:', closedOnly: true },
];

/**
 * Save a changed name on a turn. Forge can't write only if nothing changed, so look at what this write
 * replaced: a turn someone else took in between is put back, and one given back stays gone (#262).
 */
async function saveTurn(key, next) {
  const before = (await kvs.set(key, next, { keyPolicy: 'OVERRIDE', returnValue: 'PREVIOUS' }))?.value;
  if (before && !sameTurn(before, next)) await kvs.set(key, before);
  else if (await kvs.get(goneKey(key, next))) await kvs.delete(key);
}

/** Carry on with a clean-up until it is done or this run's time is used. */
async function runJob(job, started) {
  const closed = Object.keys(job.changes).filter((id) => job.changes[id].closed);
  while (job.step < STEPS.length) {
    const { prefix, change, limit, closedOnly, inKey } = STEPS[job.step];
    let found = { results: [] };
    if (!closedOnly || closed.length) {
      try {
        found = await page(prefix, job.cursor, limit);
      } catch (err) {
        if (!job.cursor) throw err;
        // The saved place no longer works: start this kind of record again. Doing one twice is safe.
        job.cursor = null;
        await kvs.set(JOB, job);
        return false;
      }
    }
    for (const { key, value } of found.results) {
      if (closedOnly || inKey) {
        if (closed.some((id) => key.endsWith(`:${id}`))) {
          await kvs.delete(key);
          continue;
        }
      }
      if (closedOnly) continue;
      if (change(value, job.changes)) {
        // Read again just before writing, so a turn given back meanwhile doesn't return.
        const now = await kvs.get(key);
        const next = now && change(now, job.changes);
        if (next && prefix === 'ack:') await saveTurn(key, next);
        else if (next) await kvs.set(key, next);
      }
    }
    job.cursor = found.nextCursor ?? null;
    if (!job.cursor) job.step += 1;
    if (job.step < STEPS.length && Date.now() - started > BUDGET_MS) {
      await kvs.set(JOB, job);
      return false;
    }
  }
  for (const [id, change] of Object.entries(job.changes)) {
    if (change.closed) {
      await kvs.delete(`lang:${id}`);
      await kvs.delete(PERSON + id);
    } else {
      await kvs.set(PERSON + id, { at: change.at });
    }
  }
  await kvs.delete(JOB);
  return true;
}

/** Called every hour: finish a clean-up that is under way, or report when a week has passed. */
export async function runPrivacyReport(now = new Date()) {
  const started = Date.now();
  const waiting = await kvs.get(JOB);
  if (waiting) return { resumed: true, done: await runJob(waiting, started) };

  const next = await kvs.get(NEXT);
  if (next && new Date(next) > now) return { skipped: 'not due' };
  if (!(await kvs.get(LISTED))) {
    await listEarlierPeople();
    await kvs.set(LISTED, true);
  }
  const people = await storedPeople();
  if (!people.length) return { skipped: 'nobody stored' };

  const later = (ms) => kvs.set(NEXT, new Date(now.getTime() + ms).toISOString());
  let updates;
  try {
    updates = await privacy.reportPersonalData(people);
  } catch (err) {
    // Forge rejects with the response itself. Wait as long as Atlassian asks, and at least an hour.
    const wait = Number(err?.headers?.get?.('Retry-After')) * 1000 || 0;
    await later(Math.max(err?.status === 429 ? HOUR : 6 * HOUR, wait));
    console.error('Personal data report failed', err?.status ?? err?.message ?? err);
    return { failed: true };
  }

  const changes = {};
  for (const { accountId, status } of updates ?? []) {
    if (status === 'closed') changes[accountId] = { closed: true };
    else if (status === 'updated') {
      const at = new Date().toISOString();
      const name = await getDisplayName(accountId);
      // No answer from Jira: their date stays old, so Atlassian lists them again next week.
      if (name) changes[accountId] = { name, at };
    }
  }
  const result = {
    reported: people.length,
    closed: Object.values(changes).filter((c) => c.closed).length,
    updated: Object.values(changes).filter((c) => c.name).length,
  };
  // The clean-up is saved before the next report is booked, so a crash in between loses nothing.
  const job = { changes, step: 0, cursor: null };
  const work = Object.keys(changes).length > 0;
  if (work) {
    // Their name as it stands in handovers stored before #255.
    const writers = await allWriters();
    for (const [id, change] of Object.entries(changes)) {
      const shared = Object.keys(writers).some((other) => other !== id && writers[other] === writers[id]);
      if (writers[id]) change.note = noteChange(writers[id], change, shared);
    }
  }
  if (work) await kvs.set(JOB, job);
  await later(CYCLE);
  return work ? { ...result, done: await runJob(job, started) } : result;
}
